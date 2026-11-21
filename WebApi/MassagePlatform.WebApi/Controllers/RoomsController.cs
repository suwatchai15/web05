using System.ComponentModel.DataAnnotations;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace MassagePlatform.WebApi.Controllers;

[ApiController, Authorize]
[Route("api/rooms")]
public sealed class RoomsController(TenantDbContext db) : ControllerBase
{
    [HttpGet]
    public Task<List<Room>> List([FromQuery] Guid? branchId, CancellationToken ct)
    {
        var rooms = db.Rooms.AsNoTracking();
        if (branchId.HasValue) rooms = rooms.Where(x => x.BranchId == branchId);
        return rooms.OrderBy(x => x.Name).ToListAsync(ct);
    }

    [HttpPost]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> Create(RoomRequest request, CancellationToken ct)
    {
        if (!await db.Branches.AnyAsync(x => x.Id == request.BranchId && x.IsActive, ct)) return BadRequest(new { error = "ไม่พบสาขานี้ หรือสาขาถูกปิดใช้งาน" });
        var name = request.Name.Trim();
        // (BranchId, Name) is unique and deleting only deactivates, so re-adding a deleted room's name brings
        // that room back instead of failing on the index.
        var existing = await db.Rooms.SingleOrDefaultAsync(x => x.BranchId == request.BranchId && x.Name == name, ct);
        if (existing is { IsActive: true }) return Conflict(new { error = DuplicateNameError });
        if (existing is not null)
        {
            existing.IsActive = true;
            await db.SaveChangesAsync(ct);
            return Ok(existing);
        }
        var room = new Room { BranchId = request.BranchId, Name = name };
        db.Rooms.Add(room);
        if (await SaveAsync(ct) is { } conflict) return conflict;
        return Created($"/api/rooms/{room.Id}", room);
    }

    [HttpPut("{id:guid}")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> Update(Guid id, RoomRequest request, CancellationToken ct)
    {
        var room = await db.Rooms.FindAsync([id], ct);
        if (room is null) return NotFound();
        if (!await db.Branches.AnyAsync(x => x.Id == request.BranchId && x.IsActive, ct)) return BadRequest(new { error = "ไม่พบสาขานี้ หรือสาขาถูกปิดใช้งาน" });
        var name = request.Name.Trim();
        // A deleted (inactive) room still holds its name in the unique index.
        if (await db.Rooms.AnyAsync(x => x.Id != id && x.BranchId == request.BranchId && x.Name == name, ct))
            return Conflict(new { error = DuplicateNameError });
        if (room.BranchId != request.BranchId && await OpenAppointmentsConflictAsync(id, ct) is { } openConflict) return openConflict;
        room.BranchId = request.BranchId; room.Name = name;
        if (await SaveAsync(ct) is { } conflict) return conflict;
        return Ok(room);
    }

    [HttpDelete("{id:guid}")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        var room = await db.Rooms.FindAsync([id], ct);
        if (room is null) return NotFound();
        if (room.IsActive && await OpenAppointmentsConflictAsync(id, ct) is { } conflict) return conflict;
        room.IsActive = false;
        await db.SaveChangesAsync(ct);
        return NoContent();
    }

    private const string DuplicateNameError = "มีห้องชื่อนี้ในสาขานี้แล้ว";

    /// <summary>409 when deactivating or moving this room would strand open appointments, otherwise null.</summary>
    private async Task<IActionResult?> OpenAppointmentsConflictAsync(Guid id, CancellationToken ct)
    {
        var count = await db.Appointments.Open().CountAsync(x => x.RoomId == id, ct);
        return count == 0 ? null : Conflict(new { error = $"ห้องนี้ยังมีคิวนัดที่ยังไม่ปิด {count} รายการ กรุณาย้ายหรือยกเลิกคิวก่อน" });
    }

    /// <summary>Saves, turning a concurrent duplicate name (unique index) into the same 409 instead of a 500.</summary>
    private async Task<IActionResult?> SaveAsync(CancellationToken ct)
    {
        try
        {
            await db.SaveChangesAsync(ct);
            return null;
        }
        catch (DbUpdateException exception) when (exception.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            return Conflict(new { error = DuplicateNameError });
        }
    }
}

public sealed record RoomRequest(Guid BranchId, [Required, StringLength(80, MinimumLength = 1)] string Name);
