using System.ComponentModel.DataAnnotations;
using MassagePlatform.WebApi.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Controllers;

[ApiController, Authorize(Roles = "Owner,Manager,Staff")]
[Route("api/customers")]
public sealed class CustomersController(TenantDbContext db) : ControllerBase
{
    private static readonly string[] CustomerTypes = ["\u0056\u0049\u0050", "\u0e2a\u0e21\u0e32\u0e0a\u0e34\u0e01", "\u0e25\u0e39\u0e01\u0e04\u0e49\u0e32\u0e43\u0e2b\u0e21\u0e48", "\u0e17\u0e31\u0e48\u0e27\u0e44\u0e1b"];

    private static bool IsCustomerTypeValid(string type) => CustomerTypes.Contains(type, StringComparer.Ordinal);
    [HttpGet]
    public Task<List<Customer>> List([FromQuery] string? search, CancellationToken ct)
    {
        var customers = db.Customers.AsNoTracking();
        if (string.IsNullOrWhiteSpace(search))
            // The shop app loads this once and picks customers from it everywhere, so it must hold every
            // customer; the cap only guards against a runaway response.
            return customers.OrderBy(x => x.Name).Take(10_000).ToListAsync(ct);
        customers = customers.Where(x => x.Name.Contains(search) || (x.Email != null && x.Email.Contains(search)) || (x.Phone != null && x.Phone.Contains(search)));
        return customers.OrderBy(x => x.Name).Take(200).ToListAsync(ct);
    }

    /// <summary>Paid-sale totals per customer (voided sales don't count), for the customer list.</summary>
    [HttpGet("stats")]
    public Task<List<CustomerStatsResponse>> Stats(CancellationToken ct) =>
        db.Sales.AsNoTracking()
            .Where(x => x.CustomerId != null && x.Status == "Paid")
            .GroupBy(x => x.CustomerId!.Value)
            .Select(g => new CustomerStatsResponse(g.Key, g.Count(), g.Sum(x => x.Total), g.Max(x => x.CreatedAt)))
            .ToListAsync(ct);

    /// <summary>The customer's most recent sales, newest first (voided ones included and marked).</summary>
    [HttpGet("{id:guid}/sales")]
    public async Task<ActionResult<List<CustomerSaleResponse>>> Sales(Guid id, CancellationToken ct)
    {
        if (!await db.Customers.AnyAsync(x => x.Id == id, ct)) return NotFound();
        var sales = await db.Sales.AsNoTracking().Include(x => x.Items)
            .Where(x => x.CustomerId == id)
            .OrderByDescending(x => x.CreatedAt).Take(50)
            .ToListAsync(ct);
        return sales.Select(x => new CustomerSaleResponse(x.Id, x.SaleNumber, x.Status, x.Total, x.EarnedPoints,
            x.RedeemedPoints, x.CreatedAt, x.Items.Select(i => i.ServiceName).ToList(), x.RewardName)).ToList();
    }

    [HttpPost]
    public async Task<IActionResult> Create(CustomerRequest request, CancellationToken ct)
    {
        if (!IsCustomerTypeValid(request.Type)) return BadRequest(new { error = "ประเภทลูกค้าไม่ถูกต้อง" });
        var customer = new Customer { Name = request.Name.Trim(), Email = request.Email?.Trim(), Phone = request.Phone?.Trim(), Notes = request.Notes, Type = request.Type };
        db.Customers.Add(customer);
        await db.SaveChangesAsync(ct);
        return Created($"/api/customers/{customer.Id}", customer);
    }

    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Update(Guid id, CustomerRequest request, CancellationToken ct)
    {
        var customer = await db.Customers.FindAsync([id], ct);
        if (customer is null) return NotFound();
        if (!IsCustomerTypeValid(request.Type)) return BadRequest(new { error = "ประเภทลูกค้าไม่ถูกต้อง" });
        customer.Name = request.Name.Trim(); customer.Email = request.Email?.Trim(); customer.Phone = request.Phone?.Trim(); customer.Notes = request.Notes; customer.Type = request.Type;
        await db.SaveChangesAsync(ct);
        return Ok(customer);
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        var customer = await db.Customers.FindAsync([id], ct);
        if (customer is null) return NotFound();
        db.Customers.Remove(customer);
        try { await db.SaveChangesAsync(ct); return NoContent(); }
        catch (DbUpdateException) { return Conflict(new { error = "ลบลูกค้านี้ไม่ได้ เพราะมีประวัติคิวนัดหรือคะแนนอยู่" }); }
    }
}

public sealed record CustomerRequest([Required, StringLength(160, MinimumLength = 1)] string Name,
    [EmailAddress, StringLength(254)] string? Email, [StringLength(40)] string? Phone, [StringLength(1000)] string? Notes,
    [StringLength(24)] string Type = "\u0e17\u0e31\u0e48\u0e27\u0e44\u0e1b");

public sealed record CustomerStatsResponse(Guid CustomerId, int SaleCount, decimal TotalSpent, DateTimeOffset LastSaleAt);
public sealed record CustomerSaleResponse(Guid Id, string SaleNumber, string Status, decimal Total, int EarnedPoints,
    int RedeemedPoints, DateTimeOffset CreatedAt, IReadOnlyList<string> ServiceNames, string? RewardName);
