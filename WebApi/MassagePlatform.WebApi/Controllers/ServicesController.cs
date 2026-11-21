using System.ComponentModel.DataAnnotations;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Controllers;

[ApiController, Authorize]
[Route("api/services")]
public sealed class ServicesController(TenantDbContext db) : ControllerBase
{
    /// <summary>All services with their isActive flag (the settings page lists inactive ones too);
    /// <c>?activeOnly=true</c> returns only the ones that can be booked or sold.</summary>
    [HttpGet]
    public Task<List<MassageService>> List([FromQuery] bool activeOnly, CancellationToken ct)
    {
        var services = db.Services.AsNoTracking();
        if (activeOnly) services = services.Where(x => x.IsActive);
        return services.OrderBy(x => x.Name).ToListAsync(ct);
    }

    [HttpPost]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> Create(ServiceRequest request, CancellationToken ct)
    {
        var service = new MassageService { Name = request.Name.Trim(), DurationMinutes = request.DurationMinutes, Price = request.Price };
        db.Services.Add(service);
        await db.SaveChangesAsync(ct);
        return Created($"/api/services/{service.Id}", service);
    }

    [HttpPut("{id:guid}")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> Update(Guid id, ServiceRequest request, CancellationToken ct)
    {
        var service = await db.Services.FindAsync([id], ct);
        if (service is null) return NotFound();
        service.Name = request.Name.Trim(); service.DurationMinutes = request.DurationMinutes; service.Price = request.Price;
        await db.SaveChangesAsync(ct);
        return Ok(service);
    }

    [HttpDelete("{id:guid}")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        var service = await db.Services.FindAsync([id], ct);
        if (service is null) return NotFound();
        if (await OpenAppointmentsConflictAsync(id, ct) is { } conflict) return conflict;
        db.Services.Remove(service);
        try { await db.SaveChangesAsync(ct); return NoContent(); }
        catch (DbUpdateException) { return Conflict(new { error = "ลบบริการนี้ไม่ได้ เพราะยังมีข้อมูลที่ใช้บริการนี้อยู่" }); }
    }

    [HttpPatch("{id:guid}/active")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> SetActive(Guid id, SetServiceActiveRequest request, CancellationToken ct)
    {
        var service = await db.Services.FindAsync([id], ct);
        if (service is null) return NotFound();
        if (!request.IsActive && service.IsActive && await OpenAppointmentsConflictAsync(id, ct) is { } conflict) return conflict;
        service.IsActive = request.IsActive;
        await db.SaveChangesAsync(ct);
        return NoContent();
    }

    /// <summary>409 when removing or switching off this service would strand open appointments, otherwise null.</summary>
    private async Task<IActionResult?> OpenAppointmentsConflictAsync(Guid id, CancellationToken ct)
    {
        var count = await db.Appointments.Open().CountAsync(x => x.ServiceId == id, ct);
        return count == 0 ? null : Conflict(new { error = $"บริการนี้ยังมีคิวนัดที่ยังไม่ปิด {count} รายการ กรุณาย้ายหรือยกเลิกคิวก่อน" });
    }
}

public sealed record SetServiceActiveRequest(bool IsActive);

public sealed record ServiceRequest([Required, StringLength(160, MinimumLength = 1)] string Name,
    [Range(5, 1440)] int DurationMinutes, [Range(typeof(decimal), "0", "99999999")] decimal Price);
