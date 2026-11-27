using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Data;

public sealed class TenantDbContext(DbContextOptions<TenantDbContext> options) : DbContext(options)
{
    public DbSet<TenantUser> Users => Set<TenantUser>();
    public DbSet<Branch> Branches => Set<Branch>();
    public DbSet<MassageService> Services => Set<MassageService>();
    public DbSet<StaffMember> Staff => Set<StaffMember>();
    public DbSet<Customer> Customers => Set<Customer>();
    public DbSet<MembershipTier> MembershipTiers => Set<MembershipTier>();
    public DbSet<CustomerMembership> CustomerMemberships => Set<CustomerMembership>();
    public DbSet<CustomerPointEntry> CustomerPointEntries => Set<CustomerPointEntry>();
    public DbSet<Reward> Rewards => Set<Reward>();
    public DbSet<TenantTaxSettings> TaxSettings => Set<TenantTaxSettings>();
    public DbSet<FinancialDocument> FinancialDocuments => Set<FinancialDocument>();
    public DbSet<Room> Rooms => Set<Room>();
    public DbSet<Appointment> Appointments => Set<Appointment>();
    public DbSet<PosSale> Sales => Set<PosSale>();
    public DbSet<PosSaleItem> SaleItems => Set<PosSaleItem>();
    public DbSet<CommissionRule> CommissionRules => Set<CommissionRule>();
    public DbSet<WeeklyScheduleShift> WeeklyScheduleShifts => Set<WeeklyScheduleShift>();
    public DbSet<StaffScheduleException> StaffScheduleExceptions => Set<StaffScheduleException>();
    public DbSet<ScheduleExceptionShift> ScheduleExceptionShifts => Set<ScheduleExceptionShift>();
    public DbSet<TenantDemoSeed> DemoSeeds => Set<TenantDemoSeed>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<TenantUser>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Email).HasMaxLength(254).IsRequired();
            e.Property(x => x.FullName).HasMaxLength(120);
            e.Property(x => x.PhoneNumber).HasMaxLength(32);
            e.Property(x => x.PasswordHash).IsRequired();
            e.Property(x => x.Role).HasMaxLength(32).IsRequired();
            e.Property(x => x.SessionVersion).HasDefaultValue(0);
            e.HasIndex(x => x.Email).IsUnique();
        });
        modelBuilder.Entity<Branch>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Name).HasMaxLength(160).IsRequired();
            e.Property(x => x.Address).HasMaxLength(500);
        });
        modelBuilder.Entity<MassageService>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Name).HasMaxLength(160).IsRequired();
            e.Property(x => x.Price).HasPrecision(10, 2);
            e.ToTable(t => t.HasCheckConstraint("ck_services_duration", "\"DurationMinutes\" BETWEEN 5 AND 1440"));
            e.ToTable(t => t.HasCheckConstraint("ck_services_price", "\"Price\" >= 0"));
        });
        modelBuilder.Entity<StaffMember>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Name).HasMaxLength(160).IsRequired();
            e.Property(x => x.Email).HasMaxLength(254);
            e.HasOne<Branch>().WithMany().HasForeignKey(x => x.BranchId).OnDelete(DeleteBehavior.Restrict);
        });
        modelBuilder.Entity<Customer>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Name).HasMaxLength(160).IsRequired();
            e.Property(x => x.Email).HasMaxLength(254);
            e.Property(x => x.Phone).HasMaxLength(40);
            e.Property(x => x.Type).HasMaxLength(24).HasDefaultValue("\u0e17\u0e31\u0e48\u0e27\u0e44\u0e1b").IsRequired();
        });
        modelBuilder.Entity<MembershipTier>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Name).HasMaxLength(100).IsRequired();
            e.Property(x => x.PointsPer100Baht).HasPrecision(10, 4);
            e.Property(x => x.BahtPerPoint).HasPrecision(10, 4);
            e.ToTable(t => t.HasCheckConstraint("ck_membership_tiers_point_rates",
                "\"PointsPer100Baht\" > 0 AND \"BahtPerPoint\" > 0"));
        });
        modelBuilder.Entity<CustomerMembership>(e =>
        {
            e.HasKey(x => x.CustomerId);
            e.ToTable(t => t.HasCheckConstraint("ck_customer_membership_balance", "\"PointsBalance\" >= 0"));
            e.HasOne<Customer>().WithOne().HasForeignKey<CustomerMembership>(x => x.CustomerId)
                .OnDelete(DeleteBehavior.Cascade);
            e.HasOne<MembershipTier>().WithMany().HasForeignKey(x => x.TierId)
                .OnDelete(DeleteBehavior.Restrict);
        });
        modelBuilder.Entity<CustomerPointEntry>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Reason).HasMaxLength(120).IsRequired();
            e.HasIndex(x => new { x.CustomerId, x.CreatedAt });
            e.HasOne<Customer>().WithMany().HasForeignKey(x => x.CustomerId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<PosSale>().WithMany().HasForeignKey(x => x.SaleId).OnDelete(DeleteBehavior.Restrict);
            e.ToTable(t => t.HasCheckConstraint("ck_customer_point_entries_nonzero", "\"Points\" <> 0"));
        });
        modelBuilder.Entity<TenantTaxSettings>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.VatRate).HasPrecision(5, 2);
            e.Property(x => x.SellerName).HasMaxLength(200).HasDefaultValue("");
            e.Property(x => x.SellerTaxId).HasMaxLength(13).HasDefaultValue("");
            e.Property(x => x.SellerAddress).HasMaxLength(500).HasDefaultValue("");
            e.Property(x => x.SellerPhone).HasMaxLength(40).HasDefaultValue("");
            e.Property(x => x.SellerBranchCode).HasMaxLength(5).HasDefaultValue("00000");
            e.HasData(new TenantTaxSettings { Id = 1, VatEnabled = false, VatRate = 7m });
            e.ToTable(t =>
            {
            t.HasCheckConstraint("ck_tenant_tax_settings_singleton", "\"Id\" = 1");
            t.HasCheckConstraint("ck_tenant_tax_settings_vat_rate", "\"VatRate\" BETWEEN 0 AND 100");
            });
        });
        modelBuilder.Entity<FinancialDocument>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.DocumentNumber).HasMaxLength(64).IsRequired();
            e.Property(x => x.DocumentType).HasMaxLength(24).IsRequired();
            e.Property(x => x.Status).HasMaxLength(16).IsRequired();
            e.Property(x => x.SellerName).HasMaxLength(200).IsRequired();
            e.Property(x => x.SellerTaxId).HasMaxLength(13).IsRequired();
            e.Property(x => x.SellerAddress).HasMaxLength(500).IsRequired();
            e.Property(x => x.SellerPhone).HasMaxLength(40).IsRequired();
            e.Property(x => x.SellerBranchCode).HasMaxLength(5).IsRequired();
            e.Property(x => x.BuyerType).HasMaxLength(16).IsRequired();
            e.Property(x => x.BuyerName).HasMaxLength(200).IsRequired();
            e.Property(x => x.BuyerTaxId).HasMaxLength(13);
            e.Property(x => x.BuyerAddress).HasMaxLength(500);
            e.Property(x => x.BuyerBranchCode).HasMaxLength(5);
            e.Property(x => x.CancellationReason).HasMaxLength(500);
            e.Property(x => x.ReissueReason).HasMaxLength(500);
            e.HasIndex(x => x.DocumentNumber).IsUnique();
            e.HasIndex(x => new { x.SaleId, x.DocumentType });
            e.HasIndex(x => x.IssuedAt);
            e.HasOne<PosSale>().WithMany().HasForeignKey(x => x.SaleId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<FinancialDocument>().WithMany().HasForeignKey(x => x.ReplacesDocumentId)
                .OnDelete(DeleteBehavior.Restrict);
            e.ToTable(t =>
            {
                t.HasCheckConstraint("ck_financial_documents_type",
                    "\"DocumentType\" IN ('Receipt', 'TaxInvoice', 'ReceiptTaxInvoice')");
                t.HasCheckConstraint("ck_financial_documents_status",
                    "\"Status\" IN ('Issued', 'Cancelled')");
                t.HasCheckConstraint("ck_financial_documents_buyer_type",
                    "\"BuyerType\" IN ('Individual', 'Juristic')");
            });
        });
        modelBuilder.Entity<Room>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Name).HasMaxLength(80).IsRequired();
            e.HasIndex(x => new { x.BranchId, x.Name }).IsUnique();
            e.HasOne<Branch>().WithMany().HasForeignKey(x => x.BranchId).OnDelete(DeleteBehavior.Restrict);
        });
        modelBuilder.Entity<Appointment>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Status).HasMaxLength(24).IsRequired();
            e.Property(x => x.Notes).HasMaxLength(1000);
            e.HasOne<PosSale>().WithMany().HasForeignKey(x => x.PaidSaleId).OnDelete(DeleteBehavior.SetNull);
            e.HasOne<Branch>().WithMany().HasForeignKey(x => x.BranchId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<MassageService>().WithMany().HasForeignKey(x => x.ServiceId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<StaffMember>().WithMany().HasForeignKey(x => x.StaffId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Customer>().WithMany().HasForeignKey(x => x.CustomerId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Room>().WithMany().HasForeignKey(x => x.RoomId).OnDelete(DeleteBehavior.Restrict);
            e.HasIndex(x => x.StartsAt);
            // PostgreSQL's xmin system column as a concurrency token: a save based on a stale read fails with
            // DbUpdateConcurrencyException (409) instead of overwriting, even where a write misses the sale lock.
            e.Property<uint>("xmin").IsRowVersion();
        });
        modelBuilder.Entity<Reward>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Name).HasMaxLength(100).IsRequired();
            e.Property(x => x.Description).HasMaxLength(300).IsRequired();
            e.Property(x => x.Kind).HasMaxLength(24).IsRequired();
            e.Property(x => x.DiscountAmount).HasPrecision(10, 2);
            e.HasOne<MassageService>().WithMany().HasForeignKey(x => x.ServiceId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<MembershipTier>().WithMany().HasForeignKey(x => x.MinimumTierId).OnDelete(DeleteBehavior.Restrict);
            e.ToTable(t =>
            {
                t.HasCheckConstraint("ck_rewards_kind", "\"Kind\" IN ('FreeService', 'Discount')");
                // Each kind keeps only its own value: a free service names the service, a discount has an amount.
                t.HasCheckConstraint("ck_rewards_value",
                    "(\"Kind\" = 'FreeService' AND \"ServiceId\" IS NOT NULL AND \"DiscountAmount\" = 0) OR " +
                    "(\"Kind\" = 'Discount' AND \"ServiceId\" IS NULL AND \"DiscountAmount\" > 0)");
                t.HasCheckConstraint("ck_rewards_counts",
                    "\"PointCost\" > 0 AND \"MaxRedemptions\" >= 0 AND \"RedeemedCount\" >= 0");
            });
        });
        modelBuilder.Entity<PosSale>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.SaleNumber).HasMaxLength(48).IsRequired();
            e.Property(x => x.PaymentMethod).HasMaxLength(24).IsRequired();
            e.Property(x => x.Status).HasMaxLength(24).IsRequired();
            e.Property(x => x.Subtotal).HasPrecision(10, 2);
            e.Property(x => x.Discount).HasPrecision(10, 2);
            e.Property(x => x.TaxRate).HasPrecision(5, 2);
            e.Property(x => x.TaxAmount).HasPrecision(10, 2);
            e.Property(x => x.Total).HasPrecision(10, 2);
            e.HasIndex(x => x.SaleNumber).IsUnique();
            e.HasIndex(x => x.CreatedAt);
            // A voided sale keeps its appointment link for history; only one *paid* sale may hold it.
            e.HasIndex(x => x.AppointmentId).IsUnique().HasFilter("\"Status\" = 'Paid'");
            e.Property(x => x.VoidReason).HasMaxLength(500);
            e.Property(x => x.RewardName).HasMaxLength(100);
            e.Property(x => x.RewardDiscount).HasPrecision(10, 2);
            e.HasOne<Reward>().WithMany().HasForeignKey(x => x.RewardId).OnDelete(DeleteBehavior.Restrict);
            e.ToTable(t =>
            {
                t.HasCheckConstraint("ck_sales_amounts", "\"Subtotal\" >= 0 AND \"Discount\" >= 0 AND \"TaxRate\" BETWEEN 0 AND 100 AND \"TaxAmount\" >= 0 AND \"Total\" >= 0 AND \"Total\" = \"Subtotal\" - \"Discount\" + \"TaxAmount\"");
                t.HasCheckConstraint("ck_sales_payment_method", "\"PaymentMethod\" IN ('Cash', 'BankTransfer', 'Card')");
                t.HasCheckConstraint("ck_sales_status", "\"Status\" IN ('Paid', 'Voided')");
                // Discount is the bill's whole discount; the reward's part of it is recorded separately.
                t.HasCheckConstraint("ck_sales_reward",
                    "\"RewardDiscount\" >= 0 AND \"RewardPoints\" >= 0 AND \"RewardDiscount\" <= \"Discount\" AND " +
                    "(\"RewardId\" IS NULL) = (\"RewardName\" IS NULL) AND " +
                    "(\"RewardId\" IS NOT NULL OR (\"RewardDiscount\" = 0 AND \"RewardPoints\" = 0))");
                t.HasCheckConstraint("ck_sales_void",
                    "(\"Status\" = 'Voided') = (\"VoidedAt\" IS NOT NULL AND \"VoidReason\" IS NOT NULL)");
            });
            e.HasOne<Branch>().WithMany().HasForeignKey(x => x.BranchId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Customer>().WithMany().HasForeignKey(x => x.CustomerId).OnDelete(DeleteBehavior.SetNull);
            e.HasOne<StaffMember>().WithMany().HasForeignKey(x => x.StaffId).OnDelete(DeleteBehavior.SetNull);
            e.HasOne<Room>().WithMany().HasForeignKey(x => x.RoomId).OnDelete(DeleteBehavior.SetNull);
            e.HasOne<Appointment>().WithMany().HasForeignKey(x => x.AppointmentId).OnDelete(DeleteBehavior.SetNull);
        });
        modelBuilder.Entity<PosSaleItem>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.ServiceName).HasMaxLength(160).IsRequired();
            e.Property(x => x.UnitPrice).HasPrecision(10, 2);
            e.Property(x => x.LineTotal).HasPrecision(10, 2);
            e.Property(x => x.CommissionAmount).HasPrecision(10, 2);
            e.ToTable(t =>
            {
                t.HasCheckConstraint("ck_sale_items_quantity", "\"Quantity\" BETWEEN 1 AND 99");
                t.HasCheckConstraint("ck_sale_items_amounts", "\"UnitPrice\" >= 0 AND \"LineTotal\" = \"UnitPrice\" * \"Quantity\" AND \"CommissionAmount\" >= 0");
            });
            e.HasOne<PosSale>().WithMany(x => x.Items).HasForeignKey(x => x.SaleId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<MassageService>().WithMany().HasForeignKey(x => x.ServiceId).OnDelete(DeleteBehavior.SetNull);
        });
        modelBuilder.Entity<CommissionRule>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Name).HasMaxLength(120).IsRequired();
            e.Property(x => x.CalculationType).HasMaxLength(16).IsRequired();
            e.Property(x => x.Value).HasPrecision(10, 2);
            e.HasOne<Branch>().WithMany().HasForeignKey(x => x.BranchId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<MassageService>().WithMany().HasForeignKey(x => x.ServiceId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<StaffMember>().WithMany().HasForeignKey(x => x.StaffId).OnDelete(DeleteBehavior.Restrict);
            e.ToTable(t =>
            {
                t.HasCheckConstraint("ck_commission_rules_value", "\"Value\" >= 0");
                t.HasCheckConstraint("ck_commission_rules_type", "\"CalculationType\" IN ('Percent', 'Fixed')");
                t.HasCheckConstraint("ck_commission_rules_percent", "\"CalculationType\" <> 'Percent' OR \"Value\" <= 100");
            });
        });
        modelBuilder.Entity<WeeklyScheduleShift>(e =>
        {
            e.HasKey(x => x.Id);
            e.HasIndex(x => new { x.StaffId, x.DayOfWeek, x.StartTime }).IsUnique();
            e.ToTable(t =>
            {
                t.HasCheckConstraint("ck_staff_schedule_weekday", "\"DayOfWeek\" BETWEEN 1 AND 7");
                t.HasCheckConstraint("ck_staff_schedule_times", "\"EndTime\" > \"StartTime\"");
            });
            e.HasOne<StaffMember>().WithMany().HasForeignKey(x => x.StaffId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<StaffScheduleException>(e =>
        {
            e.HasKey(x => x.Id);
            e.HasIndex(x => new { x.StaffId, x.Date }).IsUnique();
            e.HasOne<StaffMember>().WithMany().HasForeignKey(x => x.StaffId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<ScheduleExceptionShift>(e =>
        {
            e.HasKey(x => x.Id);
            e.ToTable(t => t.HasCheckConstraint("ck_staff_schedule_exception_times", "\"EndTime\" > \"StartTime\""));
            e.HasOne<StaffScheduleException>().WithMany(x => x.Shifts).HasForeignKey(x => x.ScheduleExceptionId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<TenantDemoSeed>(e =>
        {
            e.HasKey(x => x.Version);
            e.Property(x => x.Version).HasMaxLength(64);
        });
    }
}

public sealed class TenantUser
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Email { get; set; } = "";
    public string? FullName { get; set; }
    public string? PhoneNumber { get; set; }
    public string PasswordHash { get; set; } = "";
    public string Role { get; set; } = "Staff";
    public bool IsActive { get; set; } = true;
    public int SessionVersion { get; set; }
}

public sealed class Branch
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Name { get; set; } = "";
    public string? Address { get; set; }
    public string TimeZone { get; set; } = "UTC";
    public bool IsActive { get; set; } = true;
}

public sealed class MassageService
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Name { get; set; } = "";
    public int DurationMinutes { get; set; }
    public decimal Price { get; set; }
    public bool IsActive { get; set; } = true;
}

public sealed class StaffMember
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid BranchId { get; set; }
    public string Name { get; set; } = "";
    public string? Email { get; set; }
    public bool IsActive { get; set; } = true;
}

public sealed class Customer
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Name { get; set; } = "";
    public string? Email { get; set; }
    public string? Phone { get; set; }
    public string? Notes { get; set; }
    public string Type { get; set; } = "\u0e17\u0e31\u0e48\u0e27\u0e44\u0e1b";
}

public sealed class MembershipTier
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Name { get; set; } = "";
    public decimal PointsPer100Baht { get; set; } = 1;
    public decimal BahtPerPoint { get; set; } = 1;
    public bool IsActive { get; set; } = true;
}

public sealed class CustomerMembership
{
    public Guid CustomerId { get; set; }
    public Guid TierId { get; set; }
    public int PointsBalance { get; set; }
}

public sealed class CustomerPointEntry
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid CustomerId { get; set; }
    public Guid? SaleId { get; set; }
    public int Points { get; set; }
    public string Reason { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

/// <summary>
/// A reward members exchange points for at POS: a free service (worth the service's price on the day it is
/// redeemed) or a baht discount. Redeeming happens with the sale (<c>POST /api/sales</c>), one per bill.
/// </summary>
public sealed class Reward
{
    public const string FreeService = "FreeService";
    public const string Discount = "Discount";

    public Guid Id { get; set; } = Guid.NewGuid();
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public string Kind { get; set; } = Discount;
    public int PointCost { get; set; }
    /// <summary>Baht off, for <see cref="Discount"/> rewards only.</summary>
    public decimal DiscountAmount { get; set; }
    /// <summary>The service given free, for <see cref="FreeService"/> rewards only.</summary>
    public Guid? ServiceId { get; set; }
    /// <summary>How many may be redeemed in total; 0 = unlimited.</summary>
    public int MaxRedemptions { get; set; }
    /// <summary>
    /// Redemptions so far, net of voided bills. Kept as a counter (updated under the sales lock) so the quota can't
    /// be overrun by two sales at once.
    /// </summary>
    public int RedeemedCount { get; set; }
    /// <summary>Lowest tier that may redeem (tiers rank by their earning rate); null = every member.</summary>
    public Guid? MinimumTierId { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class TenantTaxSettings
{
    public int Id { get; set; } = 1;
    public bool VatEnabled { get; set; }
    public decimal VatRate { get; set; } = 7m;
    public string SellerName { get; set; } = "";
    public string SellerTaxId { get; set; } = "";
    public string SellerAddress { get; set; } = "";
    public string SellerPhone { get; set; } = "";
    public string SellerBranchCode { get; set; } = "00000";
}

public sealed class FinancialDocument
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid SaleId { get; set; }
    public Guid? ReplacesDocumentId { get; set; }
    public string DocumentNumber { get; set; } = "";
    public string DocumentType { get; set; } = "Receipt";
    public string Status { get; set; } = "Issued";
    public DateTimeOffset IssuedAt { get; set; } = DateTimeOffset.UtcNow;
    public string SellerName { get; set; } = "";
    public string SellerTaxId { get; set; } = "";
    public string SellerAddress { get; set; } = "";
    public string SellerPhone { get; set; } = "";
    public string SellerBranchCode { get; set; } = "00000";
    public string BuyerType { get; set; } = "Individual";
    public string BuyerName { get; set; } = "";
    public string? BuyerTaxId { get; set; }
    public string? BuyerAddress { get; set; }
    public string? BuyerBranchCode { get; set; }
    public string? CancellationReason { get; set; }
    public DateTimeOffset? CancelledAt { get; set; }
    public string? ReissueReason { get; set; }
}

public sealed class Room
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid BranchId { get; set; }
    public string Name { get; set; } = "";
    public bool IsActive { get; set; } = true;
}

public sealed class Appointment
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid BranchId { get; set; }
    public Guid ServiceId { get; set; }
    public Guid StaffId { get; set; }
    public Guid CustomerId { get; set; }
    public Guid RoomId { get; set; }
    public DateTimeOffset StartsAt { get; set; }
    public DateTimeOffset EndsAt { get; set; }
    public string Status { get; set; } = "Scheduled";
    public Guid? PaidSaleId { get; set; }
    public string? Notes { get; set; }
}

public sealed class PosSale
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string SaleNumber { get; set; } = "";
    public Guid BranchId { get; set; }
    public Guid? CustomerId { get; set; }
    public Guid? StaffId { get; set; }
    public Guid? RoomId { get; set; }
    public Guid? AppointmentId { get; set; }
    public string PaymentMethod { get; set; } = "Cash";
    public string Status { get; set; } = "Paid";
    public decimal Subtotal { get; set; }
    public decimal Discount { get; set; }
    public decimal TaxRate { get; set; }
    public decimal TaxAmount { get; set; }
    public decimal Total { get; set; }
    public int RedeemedPoints { get; set; }
    public int EarnedPoints { get; set; }
    /// <summary>The reward redeemed on this bill (at most one), its name then, and what it took off and cost.</summary>
    public Guid? RewardId { get; set; }
    public string? RewardName { get; set; }
    public decimal RewardDiscount { get; set; }
    public int RewardPoints { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? VoidedAt { get; set; }
    public string? VoidReason { get; set; }
    public List<PosSaleItem> Items { get; set; } = [];
}

public sealed class PosSaleItem
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid SaleId { get; set; }
    public Guid? ServiceId { get; set; }
    public string ServiceName { get; set; } = "";
    public int Quantity { get; set; }
    public decimal UnitPrice { get; set; }
    public decimal LineTotal { get; set; }
    public decimal CommissionAmount { get; set; }
}

public sealed class CommissionRule
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Name { get; set; } = "";
    public Guid? BranchId { get; set; }
    public Guid? ServiceId { get; set; }
    public Guid? StaffId { get; set; }
    public string CalculationType { get; set; } = "Percent";
    public decimal Value { get; set; }
    public int Priority { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class WeeklyScheduleShift
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid StaffId { get; set; }
    public int DayOfWeek { get; set; }
    public TimeOnly StartTime { get; set; }
    public TimeOnly EndTime { get; set; }
}

public sealed class StaffScheduleException
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid StaffId { get; set; }
    public DateOnly Date { get; set; }
    public bool IsDayOff { get; set; }
    public List<ScheduleExceptionShift> Shifts { get; set; } = [];
}

public sealed class ScheduleExceptionShift
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid ScheduleExceptionId { get; set; }
    public TimeOnly StartTime { get; set; }
    public TimeOnly EndTime { get; set; }
}

public sealed class TenantDemoSeed
{
    public string Version { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
