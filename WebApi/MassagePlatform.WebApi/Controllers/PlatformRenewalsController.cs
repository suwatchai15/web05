using System.ComponentModel.DataAnnotations;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Services;
using MassagePlatform.WebApi.Tenancy;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Controllers;

/// <summary>
/// Platform admin's queue of shop renewal requests. Confirming is the only way a renewal extends a
/// subscription: it switches the shop to the requested plan and moves the end date forward.
/// </summary>
[ApiController, Authorize(Roles = "PlatformAdmin")]
[Route("api/platform/renewals")]
public sealed class PlatformRenewalsController(
    PlatformDbContext platformDb,
    RenewalSlipStore slips,
    TenantDatabase tenantDatabase) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<PlatformRenewalResponse>>> List(
        [FromQuery] string? status, [FromQuery] Guid? tenantId, CancellationToken ct)
    {
        var query = platformDb.RenewalRequests.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(status)) query = query.Where(x => x.Status == status);
        if (tenantId is { } shop) query = query.Where(x => x.TenantId == shop);
        var rows = await query
            .Join(platformDb.Tenants.AsNoTracking(), x => x.TenantId, t => t.Id, (renewal, tenant) => new { renewal, tenant })
            .GroupJoin(platformDb.Subscriptions.AsNoTracking(), x => x.renewal.TenantId, s => s.TenantId,
                (x, subscriptions) => new { x.renewal, x.tenant, subscriptions })
            .SelectMany(x => x.subscriptions.DefaultIfEmpty(), (x, subscription) => new
            {
                x.renewal, x.tenant.Name, x.tenant.Slug, EndsAt = subscription == null ? null : subscription.EndsAt
            })
            .OrderBy(x => x.renewal.Status == "Pending" ? 0 : 1)
            .ThenByDescending(x => x.renewal.CreatedAt)
            .Take(500)
            .ToListAsync(ct);
        var now = DateTimeOffset.UtcNow;
        return Ok(rows.Select(x => new PlatformRenewalResponse(
            x.renewal.TenantId, x.Name, x.Slug, x.EndsAt,
            SubscriptionController.ToResponse(x.renewal, slips.Exists(x.renewal.Id)),
            x.renewal.Status == "Pending" ? RenewalPeriods.NewEnd(x.EndsAt, x.renewal.Months, now) : null)).ToList());
    }

    /// <summary>The payment slip the shop attached, to check against the money received before confirming.</summary>
    [HttpGet("{id:guid}/slip")]
    public async Task<IActionResult> GetSlip(Guid id, CancellationToken ct)
    {
        if (!await platformDb.RenewalRequests.AnyAsync(x => x.Id == id, ct)) return NotFound(new { error = "ไม่พบคำขอนี้" });
        return slips.Find(id) is { } slip ? PhysicalFile(slip.Path, slip.ContentType) : NotFound(new { error = "คำขอนี้ยังไม่ได้แนบสลิป" });
    }

    /// <summary>
    /// What the shop already uses beyond the requested plan's limits, shown in the confirm dialog so the admin
    /// knows a downgrade leaves the shop unable to add branches or users. Confirming is still allowed.
    /// <c>Checked</c> is false when the shop's database can't be read (suspended shop or database unreachable).
    /// </summary>
    [HttpGet("{id:guid}/limit-check")]
    public async Task<ActionResult<RenewalLimitCheck>> LimitCheck(Guid id, CancellationToken ct)
    {
        var renewal = await platformDb.RenewalRequests.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id, ct);
        if (renewal is null) return NotFound(new { error = "ไม่พบคำขอนี้" });
        var plan = renewal.PlanId is { } planId
            ? await platformDb.Plans.AsNoTracking().SingleOrDefaultAsync(x => x.Id == planId, ct)
            : null;
        if (plan is null) return Ok(new RenewalLimitCheck(false, []));
        var databaseName = await platformDb.Tenants.AsNoTracking()
            .Where(x => x.Id == renewal.TenantId && x.IsActive)
            .Select(x => x.DatabaseName)
            .SingleOrDefaultAsync(ct);
        if (databaseName is null) return Ok(new RenewalLimitCheck(false, []));

        try
        {
            await using var tenantDb = new TenantDbContext(new DbContextOptionsBuilder<TenantDbContext>()
                .UseNpgsql(tenantDatabase.ConnectionString(databaseName)).Options);
            var branches = await tenantDb.Branches.CountAsync(x => x.IsActive, ct);
            var users = await tenantDb.Users.CountAsync(x => x.IsActive, ct);
            return Ok(new RenewalLimitCheck(true, PlanLimits.OverLimits(plan, branches, users)));
        }
        catch (Npgsql.NpgsqlException)
        {
            // Only a warning: an unreachable shop database must not block checking the payment.
            return Ok(new RenewalLimitCheck(false, []));
        }
    }

    [HttpPost("{id:guid}/confirm")]
    public async Task<IActionResult> Confirm(Guid id, CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        await using var transaction = await platformDb.Database.BeginTransactionAsync(ct);
        // Claim the request first so two admins confirming at once can't both extend the subscription.
        var claimed = await platformDb.RenewalRequests
            .Where(x => x.Id == id && x.Status == "Pending")
            .ExecuteUpdateAsync(x => x.SetProperty(r => r.Status, "Confirmed").SetProperty(r => r.ReviewedAt, now), ct);
        if (claimed == 0)
            return await platformDb.RenewalRequests.AnyAsync(x => x.Id == id, ct)
                ? Conflict(new { error = "คำขอนี้ถูกตรวจสอบไปแล้ว" })
                : NotFound(new { error = "ไม่พบคำขอนี้" });

        var renewal = await platformDb.RenewalRequests.SingleAsync(x => x.Id == id, ct);
        var plan = renewal.PlanId is { } planId ? await platformDb.Plans.FindAsync([planId], ct) : null;
        if (plan is null)
            return Conflict(new { error = "ไม่พบแพ็กเกจของคำขอนี้ กรุณาปฏิเสธคำขอแล้วให้ร้านยื่นใหม่" });

        var subscription = await platformDb.Subscriptions.FindAsync([renewal.TenantId], ct);
        if (subscription is null)
        {
            subscription = new TenantSubscription { TenantId = renewal.TenantId, StartsAt = now };
            platformDb.Subscriptions.Add(subscription);
        }
        var newEndsAt = RenewalPeriods.NewEnd(subscription.EndsAt, renewal.Months, now);
        subscription.PlanId = plan.Id;
        subscription.EndsAt = newEndsAt;
        subscription.Status = "Active";
        renewal.NewEndsAt = newEndsAt;
        await platformDb.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return Ok(SubscriptionController.ToResponse(renewal, slips.Exists(renewal.Id)));
    }

    [HttpPost("{id:guid}/reject")]
    public async Task<IActionResult> Reject(Guid id, RejectRenewalRequest request, CancellationToken ct)
    {
        var reason = string.IsNullOrWhiteSpace(request.Reason) ? null : request.Reason.Trim();
        var updated = await platformDb.RenewalRequests
            .Where(x => x.Id == id && x.Status == "Pending")
            .ExecuteUpdateAsync(x => x
                .SetProperty(r => r.Status, "Rejected")
                .SetProperty(r => r.RejectionReason, reason)
                .SetProperty(r => r.ReviewedAt, DateTimeOffset.UtcNow), ct);
        if (updated == 0)
            return await platformDb.RenewalRequests.AnyAsync(x => x.Id == id, ct)
                ? Conflict(new { error = "คำขอนี้ถูกตรวจสอบไปแล้ว" })
                : NotFound(new { error = "ไม่พบคำขอนี้" });
        var renewal = await platformDb.RenewalRequests.AsNoTracking().SingleAsync(x => x.Id == id, ct);
        return Ok(SubscriptionController.ToResponse(renewal, slips.Exists(renewal.Id)));
    }
}

public sealed record RenewalLimitCheck(bool Checked, IReadOnlyList<PlanOverLimit> OverLimits);

public sealed record RejectRenewalRequest([StringLength(500)] string? Reason);

/// <param name="CurrentEndsAt">The shop's subscription end now, so the admin sees what confirming extends.</param>
/// <param name="ConfirmEndsAt">For a pending request, the end confirming it now would set (null otherwise).
/// A shop with no end date gets one, which the admin should know before confirming.</param>
public sealed record PlatformRenewalResponse(Guid TenantId, string TenantName, string TenantSlug,
    DateTimeOffset? CurrentEndsAt, RenewalResponse Renewal, DateTimeOffset? ConfirmEndsAt = null);
