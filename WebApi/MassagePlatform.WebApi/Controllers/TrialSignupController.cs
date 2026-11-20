using System.ComponentModel.DataAnnotations;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Security;
using MassagePlatform.WebApi.Services;
using MassagePlatform.WebApi.Tenancy;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace MassagePlatform.WebApi.Controllers;

[ApiController]
[Route("api/signup")]
public sealed class TrialSignupController(
    PlatformDbContext platformDb,
    TenantProvisioner provisioner,
    TenantDatabase tenantDatabase,
    HandoffCodeService handoffCodes,
    ILogger<TrialSignupController> logger) : ControllerBase
{
    [HttpPost]
    [AllowAnonymous]
    [EnableRateLimiting("trial-signup")]
    public async Task<ActionResult<TrialSignupResponse>> Signup(TrialSignupRequest request,
        CancellationToken cancellationToken)
    {
        var plan = await platformDb.Plans.AsNoTracking()
            .SingleOrDefaultAsync(x => x.Id == PlatformDbContext.TrialPlanId && x.IsActive, cancellationToken);
        if (plan is null)
            return StatusCode(StatusCodes.Status503ServiceUnavailable,
                new { error = "ขณะนี้ยังสมัครทดลองใช้ไม่ได้ กรุณาติดต่อฝ่ายสนับสนุน" });

        PlatformTenant? tenant = null;
        for (var attempt = 0; attempt < 5 && tenant is null; attempt++)
        {
            var slug = TrialSignupSlug.Create(request.BusinessName);
            if (await platformDb.Tenants.AnyAsync(x => x.Slug == slug, cancellationToken)) continue;
            try
            {
                var startsAt = DateTimeOffset.UtcNow;
                tenant = await provisioner.ProvisionTrialAsync(
                    request.BusinessName, slug, request.OwnerName, request.Email, request.PhoneNumber,
                    request.Password, plan, startsAt, startsAt.AddDays(14), cancellationToken);
            }
            catch (Exception exception) when (IsSlugCollision(exception))
            {
                logger.LogInformation("Retrying trial signup after a generated shop-code collision.");
            }
        }

        if (tenant is null)
            return Conflict(new { error = "สร้างรหัสร้านไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" });

        var options = new DbContextOptionsBuilder<TenantDbContext>()
            .UseNpgsql(tenantDatabase.ConnectionString(tenant.DatabaseName)).Options;
        await using var tenantDb = new TenantDbContext(options);
        var owner = await tenantDb.Users.AsNoTracking()
            .SingleAsync(x => x.Role == "Owner", cancellationToken);
        // The shop lives on its own subdomain, whose session storage this page can't write to; the client
        // redirects there with this single-use code and exchanges it at /api/auth/handoff for a token.
        var handoffCode = await handoffCodes.IssueAsync(tenant.Id, owner.Id, cancellationToken);
        var trialEndsAt = await platformDb.Subscriptions.AsNoTracking()
            .Where(x => x.TenantId == tenant.Id)
            .Select(x => x.EndsAt)
            .SingleAsync(cancellationToken);

        return Created($"/api/platform/tenants/{tenant.Id}",
            new TrialSignupResponse(tenant.Name, tenant.Slug, owner.Email, handoffCode, trialEndsAt));
    }

    // A concurrent signup can claim the same slug between our check and the insert; that surfaces as a
    // unique-index violation on save, while the provisioner's own pre-check throws InvalidOperationException.
    private static bool IsSlugCollision(Exception exception) => exception switch
    {
        InvalidOperationException { Message: TenantProvisioner.SlugAlreadyExistsMessage } => true,
        DbUpdateException { InnerException: PostgresException { SqlState: PostgresErrorCodes.UniqueViolation } } => true,
        _ => false
    };
}

public sealed record TrialSignupRequest(
    [Required, StringLength(160, MinimumLength = 2)] string BusinessName,
    [Required, StringLength(120, MinimumLength = 2)] string OwnerName,
    [Required, EmailAddress, StringLength(254)] string Email,
    [Required, Phone, StringLength(32)] string PhoneNumber,
    [Required, MinLength(12), StringLength(128)] string Password);

public sealed record TrialSignupResponse(string BusinessName, string TenantSlug, string OwnerEmail,
    string HandoffCode, DateTimeOffset? TrialEndsAt);

public static partial class TrialSignupSlug
{
    [GeneratedRegex("[^a-z0-9]+", RegexOptions.IgnoreCase)]
    private static partial Regex NonAsciiSlugCharacters();

    public static string Create(string businessName)
    {
        var prefix = NonAsciiSlugCharacters().Replace(businessName.Trim().ToLowerInvariant(), "-").Trim('-');
        if (prefix.Length == 0) prefix = "shop";
        if (prefix.Length > 48) prefix = prefix[..48].TrimEnd('-');
        return $"{prefix}-{RandomNumberGenerator.GetHexString(3).ToLowerInvariant()}";
    }
}
