using System.ComponentModel.DataAnnotations;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Controllers;

[ApiController, Authorize(Roles = "Owner,Manager,Staff")]
[Route("api/memberships")]
public sealed class MembershipsController(TenantDbContext db) : ControllerBase
{
    [HttpGet("tiers")]
    public Task<List<MembershipTierResponse>> ListTiers(CancellationToken ct) =>
        db.MembershipTiers.AsNoTracking().OrderBy(x => x.Name)
            .Select(x => new MembershipTierResponse(x.Id, x.Name, x.PointsPer100Baht, x.BahtPerPoint, x.IsActive))
            .ToListAsync(ct);

    [HttpPost("tiers")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> CreateTier(MembershipTierRequest request, CancellationToken ct)
    {
        var tier = new MembershipTier
        {
            Name = request.Name.Trim(),
            PointsPer100Baht = request.PointsPer100Baht,
            BahtPerPoint = request.BahtPerPoint,
            IsActive = request.IsActive
        };
        db.MembershipTiers.Add(tier);
        await db.SaveChangesAsync(ct);
        return Created($"/api/memberships/tiers/{tier.Id}", ToResponse(tier));
    }

    [HttpPut("tiers/{id:guid}")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> UpdateTier(Guid id, MembershipTierRequest request, CancellationToken ct)
    {
        var tier = await db.MembershipTiers.FindAsync([id], ct);
        if (tier is null) return NotFound();
        tier.Name = request.Name.Trim();
        tier.PointsPer100Baht = request.PointsPer100Baht;
        tier.BahtPerPoint = request.BahtPerPoint;
        tier.IsActive = request.IsActive;
        await db.SaveChangesAsync(ct);
        return Ok(ToResponse(tier));
    }

    [HttpGet]
    public Task<List<CustomerMembershipResponse>> ListMemberships(CancellationToken ct) =>
        db.CustomerMemberships.AsNoTracking()
            .Join(db.Customers.AsNoTracking(), membership => membership.CustomerId, customer => customer.Id,
                (membership, customer) => new { membership, customer })
            .Join(db.MembershipTiers.AsNoTracking(), item => item.membership.TierId, tier => tier.Id,
                (item, tier) => new { item.membership, item.customer, tier })
            .OrderBy(x => x.customer.Name)
            .Select(x => new CustomerMembershipResponse(x.customer.Id, x.customer.Name,
                x.tier.Id, x.tier.Name, x.membership.PointsBalance, x.tier.BahtPerPoint, x.tier.IsActive))
            .ToListAsync(ct);

    [HttpPut("customers/{customerId:guid}")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<ActionResult<CustomerMembershipResponse>> AssignTier(
        Guid customerId, AssignMembershipTierRequest request, CancellationToken ct)
    {
        if (!await db.Customers.AnyAsync(x => x.Id == customerId, ct))
            return NotFound(new { error = "ไม่พบลูกค้า" });
        if (!await db.MembershipTiers.AnyAsync(x => x.Id == request.TierId && x.IsActive, ct))
            return BadRequest(new { error = "ไม่พบระดับสมาชิกนี้ หรือระดับสมาชิกถูกปิดใช้งาน" });
        var membership = await db.CustomerMemberships.FindAsync([customerId], ct);
        if (membership is null)
        {
            membership = new CustomerMembership { CustomerId = customerId, TierId = request.TierId };
            db.CustomerMemberships.Add(membership);
        }
        else
        {
            membership.TierId = request.TierId;
        }
        await db.SaveChangesAsync(ct);
        return await GetCustomerMembership(customerId, ct);
    }

    [HttpGet("customers/{customerId:guid}")]
    public async Task<ActionResult<CustomerMembershipResponse>> GetCustomerMembership(Guid customerId, CancellationToken ct)
    {
        var result = await db.CustomerMemberships.AsNoTracking()
            .Where(x => x.CustomerId == customerId)
            .Join(db.Customers.AsNoTracking(), membership => membership.CustomerId, customer => customer.Id,
                (membership, customer) => new { membership, customer })
            .Join(db.MembershipTiers.AsNoTracking(), item => item.membership.TierId, tier => tier.Id,
                (item, tier) => new CustomerMembershipResponse(item.customer.Id, item.customer.Name,
                tier.Id, tier.Name, item.membership.PointsBalance, tier.BahtPerPoint, tier.IsActive))
            .SingleOrDefaultAsync(ct);
        return result is null ? NotFound() : Ok(result);
    }

    /// <summary>
    /// The customer's points ledger: lifetime points earned (accruals and opening balances, less what voids took
    /// back) and used (redemptions, less what voids refunded), and the latest 100 entries, newest first.
    /// </summary>
    [HttpGet("customers/{customerId:guid}/points")]
    public async Task<ActionResult<CustomerPointsResponse>> GetCustomerPoints(Guid customerId, CancellationToken ct)
    {
        if (!await db.Customers.AnyAsync(x => x.Id == customerId, ct)) return NotFound();
        var entries = db.CustomerPointEntries.AsNoTracking().Where(x => x.CustomerId == customerId);
        var totals = await entries.GroupBy(x => x.Reason)
            .Select(g => new { Reason = g.Key, Points = g.Sum(x => (long)x.Points) })
            .ToDictionaryAsync(x => x.Reason, x => x.Points, ct);
        var (earned, used) = MembershipPointsCalculator.LedgerTotals(totals);
        var latest = await entries.OrderByDescending(x => x.CreatedAt).Take(100).ToListAsync(ct);
        var saleIds = latest.Where(x => x.SaleId.HasValue).Select(x => x.SaleId!.Value).Distinct().ToList();
        var saleNumbers = await db.Sales.AsNoTracking().Where(x => saleIds.Contains(x.Id))
            .ToDictionaryAsync(x => x.Id, x => x.SaleNumber, ct);
        var responses = latest.Select(x => new CustomerPointEntryResponse(x.Id, x.Points, x.Reason, x.SaleId,
            x.SaleId.HasValue ? saleNumbers.GetValueOrDefault(x.SaleId.Value) : null, x.CreatedAt)).ToList();
        return new CustomerPointsResponse(earned, used, responses);
    }

    private static MembershipTierResponse ToResponse(MembershipTier tier) =>
        new(tier.Id, tier.Name, tier.PointsPer100Baht, tier.BahtPerPoint, tier.IsActive);
}

public sealed record MembershipTierRequest(
    [Required, StringLength(100, MinimumLength = 1)] string Name,
    [Range(typeof(decimal), "0.0001", "1000")] decimal PointsPer100Baht,
    [Range(typeof(decimal), "0.0001", "1000")] decimal BahtPerPoint,
    bool IsActive = true);
public sealed record MembershipTierResponse(Guid Id, string Name, decimal PointsPer100Baht,
    decimal BahtPerPoint, bool IsActive);
public sealed record AssignMembershipTierRequest(Guid TierId);
public sealed record CustomerMembershipResponse(Guid CustomerId, string CustomerName, Guid TierId,
    string TierName, int PointsBalance, decimal BahtPerPoint, bool TierIsActive);
public sealed record CustomerPointsResponse(long Earned, long Used, IReadOnlyList<CustomerPointEntryResponse> Entries);
public sealed record CustomerPointEntryResponse(Guid Id, int Points, string Reason, Guid? SaleId, string? SaleNumber,
    DateTimeOffset CreatedAt);
