using System.ComponentModel.DataAnnotations;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Controllers;

/// <summary>
/// The catalog of rewards members exchange points for. Redeeming is not here: it is part of creating the sale
/// (<c>POST /api/sales</c> with <c>rewardId</c>), so the points, the quota and the bill change together.
/// </summary>
[ApiController, Authorize(Roles = "Owner,Manager,Staff")]
[Route("api/rewards")]
public sealed class RewardsController(TenantDbContext db) : ControllerBase
{
    /// <summary>
    /// Rewards, cheapest first. Without <c>includeInactive</c> only switched-on ones. With <c>customerId</c> each one
    /// says why that customer can't redeem it (<c>unavailableReason</c>), so POS can show it greyed out.
    /// </summary>
    [HttpGet]
    public async Task<ActionResult<List<RewardResponse>>> List([FromQuery] bool includeInactive,
        [FromQuery] Guid? customerId, CancellationToken ct)
    {
        var query = db.Rewards.AsNoTracking();
        if (!includeInactive) query = query.Where(x => x.IsActive);
        var rewards = await query.OrderBy(x => x.PointCost).ThenBy(x => x.Name).ToListAsync(ct);
        var services = await db.Services.AsNoTracking().ToDictionaryAsync(x => x.Id, ct);
        var tiers = await db.MembershipTiers.AsNoTracking().ToDictionaryAsync(x => x.Id, ct);

        CustomerMembership? member = null;
        if (customerId.HasValue)
            member = await db.CustomerMemberships.AsNoTracking().SingleOrDefaultAsync(x => x.CustomerId == customerId, ct);
        var memberTier = member is null ? null : tiers.GetValueOrDefault(member.TierId);

        return rewards.Select(reward =>
        {
            var service = reward.ServiceId is { } serviceId ? services.GetValueOrDefault(serviceId) : null;
            var minimumTier = reward.MinimumTierId is { } tierId ? tiers.GetValueOrDefault(tierId) : null;
            var reason = customerId.HasValue
                ? RewardRules.Unavailable(reward, member, memberTier, minimumTier, service)
                : null;
            return ToResponse(reward, service, minimumTier, reason);
        }).ToList();
    }

    [HttpPost]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> Create(RewardRequest request, CancellationToken ct)
    {
        var reward = new Reward();
        if (await ApplyAsync(reward, request, ct) is { } error) return BadRequest(new { error });
        db.Rewards.Add(reward);
        await db.SaveChangesAsync(ct);
        return Created($"/api/rewards/{reward.Id}", await LoadResponseAsync(reward, ct));
    }

    [HttpPut("{id:guid}")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> Update(Guid id, RewardRequest request, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        // Same lock as sales: the quota check below must see the redeemed count a concurrent sale is changing.
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock({SalesController.SaleNumberLockKey})", ct);
        var reward = await db.Rewards.FindAsync([id], ct);
        if (reward is null) return NotFound(new { error = "ไม่พบของรางวัล" });
        if (await ApplyAsync(reward, request, ct) is { } error) return BadRequest(new { error });
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return Ok(await LoadResponseAsync(reward, ct));
    }

    /// <summary>A reward that was ever redeemed can't be deleted (bills point at it); switch it off instead.</summary>
    [HttpDelete("{id:guid}")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        // Same lock as sales: a sale redeeming this reward either commits first (and is seen below) or waits until
        // the reward is gone (and is refused as "not found") — it can't fail on the foreign key mid-payment.
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock({SalesController.SaleNumberLockKey})", ct);
        var reward = await db.Rewards.FindAsync([id], ct);
        if (reward is null) return NotFound(new { error = "ไม่พบของรางวัล" });
        if (await db.Sales.AnyAsync(x => x.RewardId == id, ct))
            return Conflict(new { error = $"\"{reward.Name}\" เคยถูกแลกแล้ว ลบไม่ได้ ให้ปิดใช้งานแทน" });
        db.Rewards.Remove(reward);
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return NoContent();
    }

    /// <summary>Validates the request and copies it onto the reward; returns the error message when invalid.</summary>
    private async Task<string?> ApplyAsync(Reward reward, RewardRequest request, CancellationToken ct)
    {
        var name = request.Name.Trim();
        if (name.Length == 0) return "กรุณาระบุชื่อของรางวัล";
        if (request.Kind is not (Reward.FreeService or Reward.Discount)) return "ประเภทของรางวัลไม่ถูกต้อง";
        if (request.Kind == Reward.Discount && request.DiscountAmount is not > 0)
            return "ส่วนลดต้องมากกว่า 0 บาท";
        if (request.Kind == Reward.FreeService)
        {
            // A free service must name a real service, or the member would spend points on a ฿0 reward.
            if (request.ServiceId is not { } serviceId) return "ของรางวัลแบบบริการฟรีต้องเลือกบริการ";
            if (!await db.Services.AnyAsync(x => x.Id == serviceId, ct)) return "ไม่พบบริการที่เลือก";
        }
        if (request.MinimumTierId is { } tierId && !await db.MembershipTiers.AnyAsync(x => x.Id == tierId, ct))
            return "ไม่พบระดับสมาชิกที่เลือก";
        if (request.MaxRedemptions > 0 && request.MaxRedemptions < reward.RedeemedCount)
            return $"ของรางวัลนี้ถูกแลกไปแล้ว {reward.RedeemedCount:N0} ครั้ง จำนวนทั้งหมดต้องไม่น้อยกว่านี้ (หรือใส่ 0 = ไม่จำกัด)";

        reward.Name = name;
        reward.Description = request.Description?.Trim() ?? "";
        reward.Kind = request.Kind;
        reward.PointCost = request.PointCost;
        // Keep only the kind's own value, so switching kind doesn't leave the old one behind.
        reward.DiscountAmount = request.Kind == Reward.Discount ? request.DiscountAmount ?? 0 : 0;
        reward.ServiceId = request.Kind == Reward.FreeService ? request.ServiceId : null;
        reward.MaxRedemptions = request.MaxRedemptions;
        reward.MinimumTierId = request.MinimumTierId;
        reward.IsActive = request.IsActive;
        reward.UpdatedAt = DateTimeOffset.UtcNow;
        return null;
    }

    private async Task<RewardResponse> LoadResponseAsync(Reward reward, CancellationToken ct)
    {
        var service = reward.ServiceId is { } serviceId
            ? await db.Services.AsNoTracking().SingleOrDefaultAsync(x => x.Id == serviceId, ct)
            : null;
        var tier = reward.MinimumTierId is { } tierId
            ? await db.MembershipTiers.AsNoTracking().SingleOrDefaultAsync(x => x.Id == tierId, ct)
            : null;
        return ToResponse(reward, service, tier, null);
    }

    private static RewardResponse ToResponse(Reward reward, MassageService? service, MembershipTier? minimumTier,
        string? unavailableReason) => new(
        reward.Id, reward.Name, reward.Description, reward.Kind, reward.PointCost, reward.DiscountAmount,
        reward.ServiceId, service?.Name, RewardRules.Value(reward, service),
        reward.MaxRedemptions, reward.RedeemedCount,
        reward.MaxRedemptions > 0 ? Math.Max(reward.MaxRedemptions - reward.RedeemedCount, 0) : null,
        reward.MinimumTierId, minimumTier?.Name, reward.IsActive, unavailableReason);
}

public sealed record RewardRequest(
    [Required, StringLength(100, MinimumLength = 1)] string Name,
    [StringLength(300)] string? Description,
    [Required, StringLength(24)] string Kind,
    [Range(1, 10_000_000)] int PointCost,
    [Range(typeof(decimal), "0", "99999999.99")] decimal? DiscountAmount,
    Guid? ServiceId,
    [Range(0, 1_000_000)] int MaxRedemptions,
    Guid? MinimumTierId,
    bool IsActive = true);

/// <param name="Value">Baht it takes off: the service's current price, or the fixed discount.</param>
/// <param name="Remaining">Left to redeem; null when unlimited.</param>
/// <param name="UnavailableReason">Only when listed for a customer: why they can't redeem it, null if they can.</param>
public sealed record RewardResponse(Guid Id, string Name, string Description, string Kind, int PointCost,
    decimal DiscountAmount, Guid? ServiceId, string? ServiceName, decimal Value, int MaxRedemptions,
    int RedeemedCount, int? Remaining, Guid? MinimumTierId, string? MinimumTierName, bool IsActive,
    string? UnavailableReason);
