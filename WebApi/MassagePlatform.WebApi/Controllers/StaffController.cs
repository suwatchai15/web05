using System.ComponentModel.DataAnnotations;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Controllers;

[ApiController, Authorize]
[Route("api/staff")]
public sealed class StaffController(TenantDbContext db) : ControllerBase
{
    [HttpGet]
    public Task<List<StaffMember>> List(CancellationToken ct) => db.Staff.AsNoTracking().OrderBy(x => x.Name).ToListAsync(ct);

    [HttpPost]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> Create(StaffRequest request, CancellationToken ct)
    {
        if (!await db.Branches.AnyAsync(x => x.Id == request.BranchId && x.IsActive, ct)) return BadRequest(new { error = "ไม่พบสาขานี้ หรือสาขาถูกปิดใช้งาน" });
        var staff = new StaffMember { BranchId = request.BranchId, Name = request.Name.Trim(), Email = request.Email?.Trim() };
        db.Staff.Add(staff);
        await db.SaveChangesAsync(ct);
        return Created($"/api/staff/{staff.Id}", staff);
    }

    [HttpPut("{id:guid}")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> Update(Guid id, StaffRequest request, CancellationToken ct)
    {
        var staff = await db.Staff.FindAsync([id], ct);
        if (staff is null) return NotFound();
        if (!await db.Branches.AnyAsync(x => x.Id == request.BranchId && x.IsActive, ct)) return BadRequest(new { error = "ไม่พบสาขานี้ หรือสาขาถูกปิดใช้งาน" });
        if (staff.BranchId != request.BranchId && await OpenAppointmentsConflictAsync(id, ct) is { } conflict) return conflict;
        staff.BranchId = request.BranchId; staff.Name = request.Name.Trim(); staff.Email = request.Email?.Trim();
        await db.SaveChangesAsync(ct);
        return Ok(staff);
    }

    [HttpPatch("{id:guid}/active")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> SetActive(Guid id, SetStaffActiveRequest request, CancellationToken ct)
    {
        var staff = await db.Staff.FindAsync([id], ct);
        if (staff is null) return NotFound();
        if (!request.IsActive && staff.IsActive && await OpenAppointmentsConflictAsync(id, ct) is { } conflict) return conflict;
        staff.IsActive = request.IsActive;
        await db.SaveChangesAsync(ct);
        return NoContent();
    }

    [HttpDelete("{id:guid}")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        var staff = await db.Staff.FindAsync([id], ct);
        if (staff is null) return NotFound();
        if (staff.IsActive && await OpenAppointmentsConflictAsync(id, ct) is { } conflict) return conflict;
        staff.IsActive = false;
        await db.SaveChangesAsync(ct);
        return NoContent();
    }

    /// <summary>409 when deactivating or moving this therapist would strand open appointments, otherwise null.</summary>
    private async Task<IActionResult?> OpenAppointmentsConflictAsync(Guid id, CancellationToken ct)
    {
        var count = await db.Appointments.Open().CountAsync(x => x.StaffId == id, ct);
        return count == 0 ? null : Conflict(new { error = $"หมอนวดคนนี้ยังมีคิวนัดที่ยังไม่ปิด {count} รายการ กรุณาย้ายหรือยกเลิกคิวก่อน" });
    }
}

public sealed record StaffRequest(Guid BranchId, [Required, StringLength(160, MinimumLength = 1)] string Name,
    [EmailAddress, StringLength(254)] string? Email);

public sealed record SetStaffActiveRequest(bool IsActive);
