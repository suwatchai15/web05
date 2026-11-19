using System.Text.RegularExpressions;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Tenancy;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace MassagePlatform.WebApi.Services;

public sealed class TenantProvisioner(
    PlatformDbContext platformDb,
    TenantDatabase tenantDatabase,
    ILogger<TenantProvisioner> logger)
{
    // Shown to users and matched by TrialSignupController.IsSlugCollision; keep both on this constant.
    public const string SlugAlreadyExistsMessage = "รหัสร้านนี้ถูกใช้แล้ว";

    private static readonly Regex SlugPattern = new("^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$", RegexOptions.Compiled);

    public static bool IsValidSlug(string slug) => SlugPattern.IsMatch(slug);

    public async Task<PlatformTenant> ProvisionAsync(string name, string slug, string ownerEmail, string ownerPassword,
        CancellationToken cancellationToken)
        => await ProvisionAsync(name, slug, ownerEmail, ownerPassword, null, null, null, null,
            cancellationToken);

    /// <summary>Creates a shop on the given plan; the subscription is saved with the tenant row.</summary>
    public async Task<PlatformTenant> ProvisionAsync(string name, string slug, string ownerEmail, string ownerPassword,
        TenantSubscription subscription, CancellationToken cancellationToken)
        => await ProvisionAsync(name, slug, ownerEmail, ownerPassword, null, null, null, subscription,
            cancellationToken);

    public async Task<PlatformTenant> ProvisionTrialAsync(string name, string slug, string ownerName,
        string ownerEmail, string ownerPhone, string ownerPassword, PlatformPlan trialPlan,
        DateTimeOffset startsAt, DateTimeOffset endsAt, CancellationToken cancellationToken)
        => await ProvisionAsync(name, slug, ownerEmail, ownerPassword, ownerName, ownerPhone, name,
            new TenantSubscription
            {
                PlanId = trialPlan.Id,
                StartsAt = startsAt,
                EndsAt = endsAt,
                Status = "Active"
            }, cancellationToken);

    private async Task<PlatformTenant> ProvisionAsync(string name, string slug, string ownerEmail,
        string ownerPassword, string? ownerName, string? ownerPhone, string? initialBranchName,
        TenantSubscription? subscription, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(name)) throw new ArgumentException("กรุณาระบุชื่อร้าน");
        if (!IsValidSlug(slug)) throw new ArgumentException("รหัสร้านต้องเป็นตัวอักษรภาษาอังกฤษพิมพ์เล็ก ตัวเลข หรือขีดกลาง ยาว 1-63 ตัว และห้ามขึ้นต้นหรือลงท้ายด้วยขีดกลาง");
        if (await platformDb.Tenants.AnyAsync(t => t.Slug == slug, cancellationToken))
            throw new InvalidOperationException(SlugAlreadyExistsMessage);

        var databaseSuffix = Guid.NewGuid().ToString("N")[..16];
        var databaseSlug = slug.Replace('-', '_');
        if (databaseSlug.Length > 37) databaseSlug = databaseSlug[..37];
        var tenant = new PlatformTenant
        {
            Name = name.Trim(),
            Slug = slug,
            DatabaseName = $"massage_{databaseSlug}_{databaseSuffix}"
        };

        await CreateDatabaseAsync(tenant.DatabaseName, cancellationToken);
        try
        {
            var options = new DbContextOptionsBuilder<TenantDbContext>()
                .UseNpgsql(tenantDatabase.ConnectionString(tenant.DatabaseName)).Options;
            await using (var tenantDb = new TenantDbContext(options))
            {
                await tenantDb.Database.MigrateAsync(cancellationToken);
                tenantDb.Users.Add(new TenantUser
                {
                    Email = ownerEmail.Trim().ToLowerInvariant(),
                    FullName = ownerName?.Trim(),
                    PhoneNumber = ownerPhone?.Trim(),
                    PasswordHash = BCrypt.Net.BCrypt.HashPassword(ownerPassword),
                    Role = "Owner"
                });
                if (initialBranchName is not null)
                    tenantDb.Branches.Add(new Branch
                    {
                        Name = initialBranchName.Trim(),
                        TimeZone = "Asia/Bangkok"
                    });
                await tenantDb.SaveChangesAsync(cancellationToken);
            }
            platformDb.Tenants.Add(tenant);
            if (subscription is not null)
            {
                subscription.TenantId = tenant.Id;
                platformDb.Subscriptions.Add(subscription);
            }
            await platformDb.SaveChangesAsync(cancellationToken);
            return tenant;
        }
        catch
        {
            // Stop the failed rows from being re-saved by a later SaveChanges on this scoped context.
            platformDb.Entry(tenant).State = EntityState.Detached;
            if (subscription is not null) platformDb.Entry(subscription).State = EntityState.Detached;
            // Not the request token: an aborted or timed-out request must still drop the half-made database.
            await DropDatabaseAsync(tenant.DatabaseName, CancellationToken.None);
            throw;
        }
    }

    public async Task MigrateTenantDatabaseAsync(string databaseName, CancellationToken cancellationToken)
    {
        var options = new DbContextOptionsBuilder<TenantDbContext>()
            .UseNpgsql(tenantDatabase.ConnectionString(databaseName)).Options;
        await using var tenantDb = new TenantDbContext(options);
        await tenantDb.Database.MigrateAsync(cancellationToken);
    }

    private async Task CreateDatabaseAsync(string databaseName, CancellationToken cancellationToken)
    {
        await using var connection = new NpgsqlConnection(tenantDatabase.AdminConnectionString());
        await connection.OpenAsync(cancellationToken);
        await using var command = connection.CreateCommand();
        command.CommandText = $"CREATE DATABASE \"{databaseName}\"";
        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private async Task DropDatabaseAsync(string databaseName, CancellationToken cancellationToken)
    {
        try
        {
            var builder = new NpgsqlConnectionStringBuilder(tenantDatabase.AdminConnectionString());
            await using var connection = new NpgsqlConnection(builder.ConnectionString);
            await connection.OpenAsync(cancellationToken);
            await using var command = connection.CreateCommand();
            command.CommandText = "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = @database";
            command.Parameters.AddWithValue("database", databaseName);
            await command.ExecuteNonQueryAsync(cancellationToken);
            command.Parameters.Clear();
            command.CommandText = $"DROP DATABASE IF EXISTS \"{databaseName}\"";
            await command.ExecuteNonQueryAsync(cancellationToken);
        }
        catch (Exception exception)
        {
            logger.LogError(exception, "Failed to clean up tenant database {DatabaseName}", databaseName);
        }
    }
}
