using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Tenancy;
using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Services;

/// <summary>
/// Enforces the current shop's plan limits (branches, active users, bills per day). Limits are read from the
/// platform catalog per request, so a plan change or confirmed renewal applies to the next request.
/// A shop without a subscription row has no limits.
/// </summary>
public sealed class PlanLimits(PlatformDbContext platformDb, TenantDbContext db, TenantScope tenantScope)
{
    public static readonly TimeZoneInfo BusinessTimeZone = TimeZoneInfo.FindSystemTimeZoneById("Asia/Bangkok");

    /// <summary>A Thai message when one more active branch would exceed the plan, otherwise null.</summary>
    public async Task<string?> BranchLimitErrorAsync(CancellationToken ct)
    {
        var plan = await CurrentPlanAsync(ct);
        if (plan?.MaxBranches is not int max) return null;
        var count = await db.Branches.CountAsync(x => x.IsActive, ct);
        return Reached(count, max) ? $"แพ็กเกจ {plan.Name} เปิดได้สูงสุด {max} สาขา กรุณาต่ออายุเป็นแพ็กเกจที่ใหญ่ขึ้นที่หน้าตั้งค่า" : null;
    }

    /// <summary>A Thai message when one more active user would exceed the plan, otherwise null.</summary>
    public async Task<string?> UserLimitErrorAsync(CancellationToken ct)
    {
        var plan = await CurrentPlanAsync(ct);
        if (plan?.MaxUsers is not int max) return null;
        var count = await db.Users.CountAsync(x => x.IsActive, ct);
        return Reached(count, max) ? $"แพ็กเกจ {plan.Name} มีผู้ใช้ได้สูงสุด {max} บัญชี กรุณาต่ออายุเป็นแพ็กเกจที่ใหญ่ขึ้นที่หน้าตั้งค่า" : null;
    }

    /// <summary>A Thai message when one more sale today (Bangkok day, all branches) would exceed the plan.</summary>
    public async Task<string?> BillLimitErrorAsync(CancellationToken ct)
    {
        var plan = await CurrentPlanAsync(ct);
        if (plan?.MaxBillsPerDay is not int max) return null;
        var count = await CountBillsTodayAsync(ct);
        return Reached(count, max) ? $"แพ็กเกจ {plan.Name} เปิดบิลได้สูงสุด {max} บิลต่อวัน วันนี้ครบแล้ว" : null;
    }

    /// <summary>Today's sales (Bangkok day, all branches). A voided sale gives its slot back.</summary>
    public Task<int> CountBillsTodayAsync(CancellationToken ct)
    {
        var (start, end) = BusinessDay(DateTimeOffset.UtcNow);
        return db.Sales.CountAsync(x => x.CreatedAt >= start && x.CreatedAt < end && x.Status != "Voided", ct);
    }

    /// <summary>The current plan's limits next to what the shop uses now, so the UI can disable actions up front.</summary>
    public async Task<PlanLimitsStatus> StatusAsync(CancellationToken ct)
    {
        var plan = await CurrentPlanAsync(ct);
        return new PlanLimitsStatus(
            plan?.Name,
            plan?.MaxBranches,
            plan?.MaxUsers,
            plan?.MaxBillsPerDay,
            await db.Branches.CountAsync(x => x.IsActive, ct),
            await db.Users.CountAsync(x => x.IsActive, ct),
            await CountBillsTodayAsync(ct));
    }

    public async Task<PlatformPlan?> CurrentPlanAsync(CancellationToken ct)
    {
        var tenantId = tenantScope.TenantId ?? throw new InvalidOperationException("Plan limits need a resolved tenant.");
        return await platformDb.Subscriptions.AsNoTracking()
            .Where(x => x.TenantId == tenantId)
            .Join(platformDb.Plans.AsNoTracking(), x => x.PlanId, plan => plan.Id, (_, plan) => plan)
            .SingleOrDefaultAsync(ct);
    }

    public static bool Reached(int count, int? max) => max.HasValue && count >= max.Value;

    /// <summary>
    /// Limits of <paramref name="plan"/> that the shop's active branches and users already exceed, e.g. before
    /// switching a shop to a smaller plan. Bills per day are left out: they start again every day.
    /// </summary>
    public static IReadOnlyList<PlanOverLimit> OverLimits(PlatformPlan plan, int branches, int users)
    {
        var over = new List<PlanOverLimit>();
        if (plan.MaxBranches is int maxBranches && branches > maxBranches) over.Add(new("Branches", branches, maxBranches));
        if (plan.MaxUsers is int maxUsers && users > maxUsers) over.Add(new("Users", users, maxUsers));
        return over;
    }

    /// <summary>UTC bounds of the Bangkok calendar day containing <paramref name="now"/>.</summary>
    public static (DateTimeOffset Start, DateTimeOffset End) BusinessDay(DateTimeOffset now)
    {
        var local = TimeZoneInfo.ConvertTime(now, BusinessTimeZone);
        var start = new DateTimeOffset(local.Date, local.Offset);
        return (start.ToUniversalTime(), start.AddDays(1).ToUniversalTime());
    }
}

/// <summary>GET /api/plan-limits: limits of the shop's plan (null = unlimited) and current usage.</summary>
public sealed record PlanLimitsStatus(
    string? PlanName,
    int? MaxBranches,
    int? MaxUsers,
    int? MaxBillsPerDay,
    int Branches,
    int Users,
    int BillsToday);

/// <summary>A plan limit the shop is already past: <paramref name="Limit"/> is "Branches" or "Users".</summary>
public sealed record PlanOverLimit(string Limit, int Used, int Max);
