using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Data;

public sealed class PlatformDbContext(DbContextOptions<PlatformDbContext> options) : DbContext(options)
{
    public static readonly Guid TrialPlanId = Guid.Parse("b322eacf-d202-4d86-b0de-bce777f86ec9");

    public DbSet<PlatformTenant> Tenants => Set<PlatformTenant>();
    public DbSet<PlatformPlan> Plans => Set<PlatformPlan>();
    public DbSet<TenantSubscription> Subscriptions => Set<TenantSubscription>();
    public DbSet<TenantHandoffCode> HandoffCodes => Set<TenantHandoffCode>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<PlatformTenant>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Slug).HasMaxLength(63).IsRequired();
            entity.Property(x => x.Name).HasMaxLength(160).IsRequired();
            entity.Property(x => x.DatabaseName).HasMaxLength(63).IsRequired();
            entity.HasIndex(x => x.Slug).IsUnique();
            entity.HasIndex(x => x.DatabaseName).IsUnique();
        });
        modelBuilder.Entity<PlatformPlan>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Code).HasMaxLength(32).IsRequired();
            entity.Property(x => x.Name).HasMaxLength(120).IsRequired();
            entity.Property(x => x.Description).HasMaxLength(1000);
            entity.Property(x => x.MonthlyPrice).HasPrecision(10, 2);
            entity.HasIndex(x => x.Code).IsUnique();
            entity.HasData(new PlatformPlan
            {
                Id = TrialPlanId,
                Code = "TRIAL",
                Name = "ทดลองใช้ฟรี 14 วัน",
                Description = "ทดลองใช้ฟีเจอร์ทั้งหมด ไม่มีค่าใช้จ่าย",
                MonthlyPrice = 0,
                IsActive = true
            });
            entity.ToTable(table => table.HasCheckConstraint("ck_platform_plans_monthly_price", "\"MonthlyPrice\" >= 0"));
        });
        modelBuilder.Entity<TenantSubscription>(entity =>
        {
            entity.HasKey(x => x.TenantId);
            entity.Property(x => x.Status).HasMaxLength(24).IsRequired();
            entity.HasOne<PlatformTenant>().WithOne().HasForeignKey<TenantSubscription>(x => x.TenantId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne<PlatformPlan>().WithMany().HasForeignKey(x => x.PlanId)
                .OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(table => table.HasCheckConstraint(
                "ck_tenant_subscriptions_dates", "\"EndsAt\" IS NULL OR \"EndsAt\" > \"StartsAt\""));
        });
        modelBuilder.Entity<TenantHandoffCode>(entity =>
        {
            entity.HasKey(x => x.CodeHash);
            entity.Property(x => x.CodeHash).HasMaxLength(64);
            entity.HasIndex(x => x.ExpiresAt);
            entity.HasOne<PlatformTenant>().WithMany().HasForeignKey(x => x.TenantId)
                .OnDelete(DeleteBehavior.Cascade);
        });
    }
}

/// <summary>
/// Single-use code that signs a user in on their shop's subdomain after signup on the main domain,
/// where the browser's session storage can't be shared. Only the SHA-256 hash of the code is stored.
/// </summary>
public sealed class TenantHandoffCode
{
    public string CodeHash { get; set; } = "";
    public Guid TenantId { get; set; }
    public Guid UserId { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
}

public sealed class PlatformTenant
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Slug { get; set; } = "";
    public string Name { get; set; } = "";
    public string DatabaseName { get; set; } = "";
    public bool IsActive { get; set; } = true;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class PlatformPlan
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public string? Description { get; set; }
    public decimal MonthlyPrice { get; set; }
    public bool IsActive { get; set; } = true;
}

public sealed class TenantSubscription
{
    public Guid TenantId { get; set; }
    public Guid PlanId { get; set; }
    public DateTimeOffset StartsAt { get; set; }
    public DateTimeOffset? EndsAt { get; set; }
    public string Status { get; set; } = "Active";
}
