using System.ComponentModel.DataAnnotations;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Controllers;

[ApiController, Authorize(Roles = "Owner,Manager")]
[Route("api/commission-rules")]
public sealed class CommissionRulesController(TenantDbContext db) : ControllerBase
{
    [HttpGet]
    public Task<List<CommissionRuleResponse>> List(CancellationToken ct) =>
        db.CommissionRules.AsNoTracking().OrderByDescending(x => x.Priority).ThenBy(x => x.Name)
            .Select(x => new CommissionRuleResponse(x.Id, x.Name, x.BranchId, x.ServiceId, x.StaffId,
                x.CalculationType, x.Value, x.Priority, x.IsActive))
            .ToListAsync(ct);

    [HttpPost]
    public async Task<IActionResult> Create(CommissionRuleRequest request, CancellationToken ct)
    {
        var validation = await CommissionRuleManagement.ValidateAsync(db, request, ct);
        if (validation is not null) return BadRequest(new { error = validation });
        var rule = new CommissionRule();
        CommissionRuleManagement.Apply(rule, request);
        db.CommissionRules.Add(rule);
        await db.SaveChangesAsync(ct);
        return Created($"/api/commission-rules/{rule.Id}", CommissionRuleManagement.ToResponse(rule));
    }

    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Update(Guid id, CommissionRuleRequest request, CancellationToken ct)
    {
        var rule = await db.CommissionRules.FindAsync([id], ct);
        if (rule is null) return NotFound();
        var validation = await CommissionRuleManagement.ValidateAsync(db, request, ct, rule);
        if (validation is not null) return BadRequest(new { error = validation });
        CommissionRuleManagement.Apply(rule, request);
        await db.SaveChangesAsync(ct);
        return Ok(CommissionRuleManagement.ToResponse(rule));
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        var rule = await db.CommissionRules.FindAsync([id], ct);
        if (rule is null) return NotFound();
        db.CommissionRules.Remove(rule);
        await db.SaveChangesAsync(ct);
        return NoContent();
    }

}

public sealed record CommissionRuleRequest(
    [Required, StringLength(120, MinimumLength = 1)] string Name,
    Guid? BranchId,
    Guid? ServiceId,
    Guid? StaffId,
    [Required, StringLength(16)] string CalculationType,
    [Range(typeof(decimal), "0", "99999999.99")] decimal Value,
    [Range(-10000, 10000)] int Priority,
    bool IsActive = true);
public sealed record CommissionRuleResponse(Guid Id, string Name, Guid? BranchId, Guid? ServiceId,
    Guid? StaffId, string CalculationType, decimal Value, int Priority, bool IsActive);
