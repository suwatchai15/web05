using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Data;

public sealed class PlatformDbContext(DbContextOptions<PlatformDbContext> options) : DbContext(options)
{
    public static readonly Guid TrialPlanId = Guid.Parse("b322eacf-d202-4d86-b0de-bce777f86ec9");

    public DbSet<PlatformTenant> Tenants => Set<PlatformTenant>();
    public DbSet<PlatformPlan> Plans => Set<PlatformPlan>();
    public DbSet<TenantSubscription> Subscriptions => Set<TenantSubscription>();
    public DbSet<TenantHandoffCode> HandoffCodes => Set<TenantHandoffCode>();
    public DbSet<RenewalRequest> RenewalRequests => Set<RenewalRequest>();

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
            entity.Property(x => x.Price).HasPrecision(10, 2);
            entity.Property(x => x.BillingCycleMonths).HasDefaultValue(1);
            entity.HasIndex(x => x.Code).IsUnique();
            entity.HasData(new PlatformPlan
            {
                Id = TrialPlanId,
                Code = "TRIAL",
                Name = "ทดลองใช้ฟรี 14 วัน",
                Description = "ทดลองใช้ฟีเจอร์ทั้งหมด ไม่มีค่าใช้จ่าย",
                Price = 0,
                BillingCycleMonths = 1,
                IsActive = true
            });
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("ck_platform_plans_price", "\"Price\" >= 0");
                table.HasCheckConstraint("ck_platform_plans_billing_cycle", "\"BillingCycleMonths\" BETWEEN 1 AND 36");
                table.HasCheckConstraint("ck_platform_plans_limits",
                    "(\"MaxBranches\" IS NULL OR \"MaxBranches\" >= 1) AND (\"MaxUsers\" IS NULL OR \"MaxUsers\" >= 1) " +
                    "AND (\"MaxBillsPerDay\" IS NULL OR \"MaxBillsPerDay\" >= 1)");
            });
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
        modelBuilder.Entity<RenewalRequest>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.PlanName).HasMaxLength(120).IsRequired();
            entity.Property(x => x.UnitPrice).HasPrecision(10, 2);
            entity.Property(x => x.Amount).HasPrecision(12, 2);
            entity.Property(x => x.PaymentMethod).HasMaxLength(24).IsRequired();
            entity.Property(x => x.PaymentReference).HasMaxLength(120);
            entity.Property(x => x.Status).HasMaxLength(24).IsRequired();
            entity.Property(x => x.RejectionReason).HasMaxLength(500);
            entity.Property(x => x.RequestedBy).HasMaxLength(254);
            entity.HasOne<PlatformTenant>().WithMany().HasForeignKey(x => x.TenantId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne<PlatformPlan>().WithMany().HasForeignKey(x => x.PlanId)
                .OnDelete(DeleteBehavior.SetNull);
            entity.HasIndex(x => new { x.TenantId, x.CreatedAt });
            entity.HasIndex(x => new { x.Status, x.CreatedAt });
            // At most one request awaiting review per shop, even when the button is pressed twice at once.
            entity.HasIndex(x => x.TenantId).IsUnique().HasFilter("\"Status\" = 'Pending'")
                .HasDatabaseName("ux_renewal_requests_one_pending_per_tenant");
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("ck_renewal_requests_cycles", "\"Cycles\" BETWEEN 1 AND 24");
                table.HasCheckConstraint("ck_renewal_requests_amount", "\"Amount\" >= 0 AND \"UnitPrice\" >= 0");
                table.HasCheckConstraint("ck_renewal_requests_status", "\"Status\" IN ('Pending', 'Confirmed', 'Rejected')");
            });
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
    /// <summary>Price of one billing cycle (<see cref="BillingCycleMonths"/> months).</summary>
    public decimal Price { get; set; }
    public int BillingCycleMonths { get; set; } = 1;
    /// <summary>Plan limits the API enforces; null means unlimited.</summary>
    public int? MaxBranches { get; set; }
    public int? MaxUsers { get; set; }
    /// <summary>Sales a shop may record per Bangkok calendar day, across all its branches.</summary>
    public int? MaxBillsPerDay { get; set; }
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

/// <summary>
/// A shop's request to renew (and optionally switch) its plan, sent from its settings page.
/// Creating one never extends the subscription: there is no payment gateway, so only the platform admin's
/// confirmation, after checking the payment, extends <see cref="TenantSubscription.EndsAt"/>.
/// Plan name and price are copied so the request still shows what was agreed after the plan is edited.
/// </summary>
public sealed class RenewalRequest
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid? PlanId { get; set; }
    public string PlanName { get; set; } = "";
    public decimal UnitPrice { get; set; }
    /// <summary>Billing cycles bought; the subscription grows by Cycles × the plan's cycle length.</summary>
    public int Cycles { get; set; } = 1;
    public int Months { get; set; }
    public decimal Amount { get; set; }
    /// <summary>QrPromptPay or BankTransfer.</summary>
    public string PaymentMethod { get; set; } = "QrPromptPay";
    /// <summary>Slip or transfer reference the shop typed, for the admin to reconcile.</summary>
    public string? PaymentReference { get; set; }
    /// <summary>Pending, Confirmed or Rejected.</summary>
    public string Status { get; set; } = "Pending";
    public string? RejectionReason { get; set; }
    /// <summary>Email of the shop user who sent it (users live in the shop's own database).</summary>
    public string? RequestedBy { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? ReviewedAt { get; set; }
    /// <summary>The subscription's end after confirmation.</summary>
    public DateTimeOffset? NewEndsAt { get; set; }
}
