using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Services;
using MassagePlatform.WebApi.Tenancy;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace MassagePlatform.WebApi.Controllers;

/// <summary>
/// The shop's own view of its plan and renewals (settings page). Plans and subscriptions live in the platform
/// catalog, so a shop can read them and ask for a renewal, but only the platform admin's confirmation
/// (<see cref="PlatformRenewalsController"/>) changes the subscription.
/// </summary>
[ApiController, Authorize(Roles = "Owner,Manager")]
[Route("api/subscription")]
public sealed class SubscriptionController(
    PlatformDbContext platformDb,
    TenantDbContext db,
    TenantScope tenantScope,
    PlanLimits planLimits,
    RenewalSlipStore slips) : ControllerBase
{
    public static readonly string[] PaymentMethods = ["QrPromptPay", "BankTransfer"];

    [HttpGet]
    public async Task<ActionResult<SubscriptionOverview>> Get(CancellationToken ct)
    {
        var tenantId = tenantScope.TenantId!.Value;
        var subscription = await platformDb.Subscriptions.AsNoTracking().SingleOrDefaultAsync(x => x.TenantId == tenantId, ct);
        var currentPlanId = subscription?.PlanId;
        var plans = await platformDb.Plans.AsNoTracking()
            .Where(x => x.Id != PlatformDbContext.TrialPlanId && (x.IsActive || x.Id == currentPlanId))
            .OrderBy(x => x.Price / x.BillingCycleMonths).ThenBy(x => x.Name)
            .ToListAsync(ct);
        // The trial is never offered for renewal, so it isn't in `plans`; read it on its own.
        var current = currentPlanId is null
            ? null
            : plans.FirstOrDefault(x => x.Id == currentPlanId)
              ?? await platformDb.Plans.AsNoTracking().SingleOrDefaultAsync(x => x.Id == currentPlanId, ct);
        var renewals = await platformDb.RenewalRequests.AsNoTracking()
            .Where(x => x.TenantId == tenantId)
            .OrderByDescending(x => x.CreatedAt)
            .Take(20)
            .ToListAsync(ct);
        var usage = new SubscriptionUsage(
            await db.Branches.CountAsync(x => x.IsActive, ct),
            await db.Users.CountAsync(x => x.IsActive, ct),
            await planLimits.CountBillsTodayAsync(ct));

        return Ok(new SubscriptionOverview(
            current is null ? null : ToPlan(current, currentPlanId),
            current?.Id == PlatformDbContext.TrialPlanId,
            subscription?.StartsAt,
            subscription?.EndsAt,
            subscription?.Status,
            usage,
            plans.Select(x => ToPlan(x, currentPlanId)).ToList(),
            renewals.Select(x => ToResponse(x, slips.Exists(x.Id))).ToList()));
    }

    /// <summary>Asks to renew; the subscription is extended only when the platform admin confirms the payment.</summary>
    [HttpPost("renewals")]
    public async Task<IActionResult> CreateRenewal(CreateRenewalRequest request, CancellationToken ct)
    {
        if (!PaymentMethods.Contains(request.PaymentMethod))
            return BadRequest(new { error = "วิธีชำระเงินต้องเป็น QR พร้อมเพย์หรือโอนผ่านธนาคาร" });
        var tenantId = tenantScope.TenantId!.Value;
        var currentPlanId = await platformDb.Subscriptions.AsNoTracking()
            .Where(x => x.TenantId == tenantId).Select(x => (Guid?)x.PlanId).SingleOrDefaultAsync(ct);
        var plan = await platformDb.Plans.AsNoTracking().SingleOrDefaultAsync(x => x.Id == request.PlanId, ct);
        if (plan is null || plan.Id == PlatformDbContext.TrialPlanId)
            return BadRequest(new { error = "ไม่พบแพ็กเกจนี้" });
        // A plan closed to new shops can still be renewed by a shop already on it.
        if (!plan.IsActive && plan.Id != currentPlanId)
            return BadRequest(new { error = "แพ็กเกจนี้ปิดรับสมัครแล้ว" });
        if (await platformDb.RenewalRequests.AnyAsync(x => x.TenantId == tenantId && x.Status == "Pending", ct))
            return Conflict(new { error = "มีคำขอต่ออายุที่รอผู้ดูแลยืนยันอยู่แล้ว" });

        var renewal = new RenewalRequest
        {
            TenantId = tenantId,
            PlanId = plan.Id,
            PlanName = plan.Name,
            UnitPrice = plan.Price,
            Cycles = request.Cycles,
            Months = plan.BillingCycleMonths * request.Cycles,
            Amount = plan.Price * request.Cycles,
            PaymentMethod = request.PaymentMethod,
            PaymentReference = string.IsNullOrWhiteSpace(request.PaymentReference) ? null : request.PaymentReference.Trim(),
            RequestedBy = User.FindFirstValue(ClaimTypes.Email)
        };
        platformDb.RenewalRequests.Add(renewal);
        try
        {
            await platformDb.SaveChangesAsync(ct);
        }
        catch (DbUpdateException exception) when (exception.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            // Two submissions at once: the one-pending-per-shop index let only the first through.
            return Conflict(new { error = "มีคำขอต่ออายุที่รอผู้ดูแลยืนยันอยู่แล้ว" });
        }
        return Created($"/api/subscription/renewals/{renewal.Id}", ToResponse(renewal, false));
    }

    /// <summary>Attaches (or replaces) the payment slip of the shop's own request while it awaits review.</summary>
    [HttpPost("renewals/{id:guid}/slip")]
    [RequestSizeLimit(RenewalSlipStore.MaxBytes + 1024 * 1024)]
    public async Task<IActionResult> UploadSlip(Guid id, IFormFile? file, CancellationToken ct)
    {
        var tenantId = tenantScope.TenantId!.Value;
        var renewal = await platformDb.RenewalRequests.AsNoTracking()
            .SingleOrDefaultAsync(x => x.Id == id && x.TenantId == tenantId, ct);
        if (renewal is null) return NotFound(new { error = "ไม่พบคำขอนี้" });
        if (renewal.Status != "Pending") return Conflict(new { error = "คำขอนี้ถูกตรวจสอบแล้ว เปลี่ยนสลิปไม่ได้" });
        if (file is null) return BadRequest(new { error = "กรุณาเลือกไฟล์สลิป" });
        if (await slips.SaveAsync(id, file, ct) is { } error) return BadRequest(new { error });
        return Ok(ToResponse(renewal, true));
    }

    [HttpGet("renewals/{id:guid}/slip")]
    public async Task<IActionResult> GetSlip(Guid id, CancellationToken ct)
    {
        var tenantId = tenantScope.TenantId!.Value;
        if (!await platformDb.RenewalRequests.AnyAsync(x => x.Id == id && x.TenantId == tenantId, ct))
            return NotFound(new { error = "ไม่พบคำขอนี้" });
        return slips.Find(id) is { } slip ? PhysicalFile(slip.Path, slip.ContentType) : NotFound(new { error = "คำขอนี้ยังไม่ได้แนบสลิป" });
    }

    /// <summary>Withdraws the shop's own request while the admin hasn't reviewed it.</summary>
    [HttpDelete("renewals/{id:guid}")]
    public async Task<IActionResult> CancelRenewal(Guid id, CancellationToken ct)
    {
        var tenantId = tenantScope.TenantId!.Value;
        var renewal = await platformDb.RenewalRequests.SingleOrDefaultAsync(x => x.Id == id && x.TenantId == tenantId, ct);
        if (renewal is null) return NotFound(new { error = "ไม่พบคำขอนี้" });
        var deleted = await platformDb.RenewalRequests
            .Where(x => x.Id == id && x.Status == "Pending").ExecuteDeleteAsync(ct);
        if (deleted != 1) return Conflict(new { error = "คำขอนี้ถูกตรวจสอบแล้ว ยกเลิกไม่ได้" });
        slips.Delete(id);
        return NoContent();
    }

    private static SubscriptionPlan ToPlan(PlatformPlan plan, Guid? currentPlanId) => new(
        plan.Id, plan.Code, plan.Name, plan.Description, plan.Price, plan.BillingCycleMonths,
        plan.MaxBranches, plan.MaxUsers, plan.MaxBillsPerDay, plan.Id == currentPlanId);

    public static RenewalResponse ToResponse(RenewalRequest x, bool hasSlip) => new(
        x.Id, x.PlanId, x.PlanName, x.UnitPrice, x.Cycles, x.Months, x.Amount, x.PaymentMethod,
        x.PaymentReference, x.Status, x.RejectionReason, x.RequestedBy, x.CreatedAt, x.ReviewedAt, x.NewEndsAt, hasSlip);
}

public sealed record CreateRenewalRequest(Guid PlanId, [Range(1, 24)] int Cycles,
    [Required, StringLength(24)] string PaymentMethod, [StringLength(120)] string? PaymentReference);

/// <param name="Plan">Null for a shop that has no subscription.</param>
/// <param name="Plans">Plans a renewal may pick: active ones plus the current one; never the trial.</param>
public sealed record SubscriptionOverview(SubscriptionPlan? Plan, bool IsTrial, DateTimeOffset? StartsAt,
    DateTimeOffset? EndsAt, string? Status, SubscriptionUsage Usage, IReadOnlyList<SubscriptionPlan> Plans,
    IReadOnlyList<RenewalResponse> Renewals);

/// <param name="MaxBranches">Null = unlimited, as for the other limits.</param>
public sealed record SubscriptionPlan(Guid Id, string Code, string Name, string? Description, decimal Price,
    int BillingCycleMonths, int? MaxBranches, int? MaxUsers, int? MaxBillsPerDay, bool IsCurrent);

/// <param name="BillsToday">Sales recorded today (Bangkok day), across all branches.</param>
public sealed record SubscriptionUsage(int Branches, int Users, int BillsToday);

public sealed record RenewalResponse(Guid Id, Guid? PlanId, string PlanName, decimal UnitPrice, int Cycles, int Months,
    decimal Amount, string PaymentMethod, string? PaymentReference, string Status, string? RejectionReason,
    string? RequestedBy, DateTimeOffset CreatedAt, DateTimeOffset? ReviewedAt, DateTimeOffset? NewEndsAt, bool HasSlip);
