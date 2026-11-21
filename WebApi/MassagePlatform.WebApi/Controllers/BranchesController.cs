using System.ComponentModel.DataAnnotations;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Controllers;

[ApiController, Authorize]
[Route("api/branches")]
public sealed class BranchesController(TenantDbContext db, PlanLimits planLimits) : ControllerBase
{
    /// <summary>All branches with their isActive flag (the branches page lists inactive ones too);
    /// <c>?activeOnly=true</c> returns only the open ones.</summary>
    [HttpGet]
    public Task<List<Branch>> List([FromQuery] bool activeOnly, CancellationToken ct)
    {
        var branches = db.Branches.AsNoTracking();
        if (activeOnly) branches = branches.Where(x => x.IsActive);
        return branches.OrderBy(x => x.Name).ToListAsync(ct);
    }

    [HttpPost]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> Create(BranchRequest request, CancellationToken ct)
    {
        if (await planLimits.BranchLimitErrorAsync(ct) is { } limitError) return BadRequest(new { error = limitError });
        var branch = new Branch { Name = request.Name.Trim(), Address = request.Address, TimeZone = request.TimeZone };
        db.Branches.Add(branch);
        await db.SaveChangesAsync(ct);
        return Created($"/api/branches/{branch.Id}", branch);
    }

    [HttpPut("{id:guid}")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> Update(Guid id, BranchRequest request, CancellationToken ct)
    {
        var branch = await db.Branches.FindAsync([id], ct);
        if (branch is null) return NotFound();
        if (branch.TimeZone != request.TimeZone)
        {
            // Bookings were checked against working hours in the old zone; re-reading them in a new one would
            // silently shift every future visit's local time.
            var now = DateTimeOffset.UtcNow;
            var upcoming = await db.Appointments.CountAsync(
                x => x.BranchId == id && x.Status != "Cancelled" && x.StartsAt >= now, ct);
            if (upcoming > 0)
                return Conflict(new { error = $"เปลี่ยนเขตเวลาของสาขาไม่ได้ เพราะยังมีคิวนัดที่จะถึง {upcoming} รายการ กรุณาย้ายหรือยกเลิกคิวก่อน" });
        }
        branch.Name = request.Name.Trim(); branch.Address = request.Address; branch.TimeZone = request.TimeZone;
        await db.SaveChangesAsync(ct);
        return Ok(branch);
    }

    [HttpPatch("{id:guid}/active")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> SetActive(Guid id, SetBranchActiveRequest request, CancellationToken ct)
    {
        var branch = await db.Branches.FindAsync([id], ct);
        if (branch is null) return NotFound();
        if (branch.IsActive == request.IsActive) return NoContent();
        if (request.IsActive)
        {
            if (await planLimits.BranchLimitErrorAsync(ct) is { } limitError) return BadRequest(new { error = limitError });
        }
        else
        {
            if (!await db.Branches.AnyAsync(x => x.Id != id && x.IsActive, ct))
                return Conflict(new { error = "ต้องมีสาขาที่เปิดใช้งานอย่างน้อย 1 สาขา" });
            var open = await db.Appointments.Open().CountAsync(x => x.BranchId == id, ct);
            if (open > 0)
                return Conflict(new { error = $"สาขานี้ยังมีคิวนัดที่ยังไม่ปิด {open} รายการ กรุณาย้ายหรือยกเลิกคิวก่อน" });
        }
        branch.IsActive = request.IsActive;
        await db.SaveChangesAsync(ct);
        return NoContent();
    }

    [HttpDelete("{id:guid}")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        var branch = await db.Branches.FindAsync([id], ct);
        if (branch is null) return NotFound();
        // Same rule as SetActive: a shop must keep at least one open branch.
        if (branch.IsActive && !await db.Branches.AnyAsync(x => x.Id != id && x.IsActive, ct))
            return Conflict(new { error = "ต้องมีสาขาที่เปิดใช้งานอย่างน้อย 1 สาขา" });
        db.Branches.Remove(branch);
        try { await db.SaveChangesAsync(ct); return NoContent(); }
        catch (DbUpdateException) { return Conflict(new { error = "ลบสาขานี้ไม่ได้ เพราะยังมีข้อมูลที่ใช้สาขานี้อยู่" }); }
    }
}

public sealed record SetBranchActiveRequest(bool IsActive);

public sealed record BranchRequest([Required, StringLength(160, MinimumLength = 1)] string Name,
    [StringLength(500)] string? Address, [Required, StringLength(100)] string TimeZone = "UTC");
