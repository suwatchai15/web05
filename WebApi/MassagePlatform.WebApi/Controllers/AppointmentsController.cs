using System.ComponentModel.DataAnnotations;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace MassagePlatform.WebApi.Controllers;

[ApiController, Authorize(Roles = "Owner,Manager,Staff")]
[Route("api/appointments")]
public sealed class AppointmentsController(TenantDbContext db) : ControllerBase
{
    [HttpGet]
    public Task<List<Appointment>> List(
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] Guid? branchId,
        CancellationToken ct)
    {
        var query = db.Appointments.AsNoTracking();
        if (from.HasValue) query = query.Where(x => x.StartsAt >= from);
        if (to.HasValue) query = query.Where(x => x.StartsAt < to);
        if (branchId.HasValue) query = query.Where(x => x.BranchId == branchId.Value);
        return query.OrderBy(x => x.StartsAt).Take(500).ToListAsync(ct);
    }

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<Appointment>> Get(Guid id, CancellationToken ct)
    {
        var appointment = await db.Appointments.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id, ct);
        return appointment is null ? NotFound() : Ok(appointment);
    }

    [HttpPost]
    public async Task<IActionResult> Create(AppointmentRequest request, CancellationToken ct)
    {
        var validation = await ValidateAsync(request, ct);
        if (validation is not null) return BadRequest(new { error = validation });
        var service = await db.Services.SingleAsync(x => x.Id == request.ServiceId, ct);
        var appointment = new Appointment
        {
            BranchId = request.BranchId, ServiceId = request.ServiceId, StaffId = request.StaffId,
            CustomerId = request.CustomerId, RoomId = request.RoomId, StartsAt = request.StartsAt,
            EndsAt = request.StartsAt.AddMinutes(service.DurationMinutes), Notes = request.Notes?.Trim()
        };
        db.Appointments.Add(appointment);
        return await SaveWithOverlapResponse(appointment, created: true, ct);
    }

    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Update(Guid id, AppointmentRequest request, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        // Same lock as paying: otherwise an edit read before a payment could overwrite the paid appointment's
        // staff/room/service after the sale was checked against them.
        await db.Database.SaleLockAsync(ct);
        var appointment = await db.Appointments.FindAsync([id], ct);
        if (appointment is null) return NotFound();
        if (appointment.Status == "Cancelled" || appointment.Status == "Completed")
            return Conflict(new { error = "คิวนัดที่เสร็จสิ้นหรือยกเลิกแล้วเลื่อนเวลาไม่ได้" });
        if (appointment.PaidSaleId.HasValue)
            return Conflict(new { error = "คิวนัดที่ชำระเงินแล้วเลื่อนเวลาไม่ได้" });
        var validation = await ValidateAsync(request, ct);
        if (validation is not null) return BadRequest(new { error = validation });
        var service = await db.Services.SingleAsync(x => x.Id == request.ServiceId, ct);
        appointment.BranchId = request.BranchId; appointment.ServiceId = request.ServiceId;
        appointment.StaffId = request.StaffId; appointment.CustomerId = request.CustomerId;
        appointment.RoomId = request.RoomId; appointment.StartsAt = request.StartsAt;
        appointment.EndsAt = request.StartsAt.AddMinutes(service.DurationMinutes); appointment.Notes = request.Notes?.Trim();
        var result = await SaveWithOverlapResponse(appointment, created: false, ct);
        if (result is OkObjectResult) await transaction.CommitAsync(ct);
        return result;
    }

    [HttpPatch("{id:guid}/status")]
    public async Task<IActionResult> SetStatus(Guid id, AppointmentStatusRequest request, CancellationToken ct)
    {
        if (request.Status is not ("InProgress" or "Completed" or "Cancelled"))
            return BadRequest(new { error = "สถานะต้องเป็นกำลังให้บริการ เสร็จสิ้น หรือยกเลิก" });
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        // Same lock as paying and voiding, so a status change can't race a payment of this appointment.
        await db.Database.SaleLockAsync(ct);
        var appointment = await db.Appointments.FindAsync([id], ct);
        if (appointment is null) return NotFound();
        // Completed -> Cancelled is the only way out of an unpaid completed visit (e.g. a no-pay walk-out);
        // a paid one must have its bill voided first.
        if (appointment.Status == "Cancelled" ||
            (appointment.Status == "Completed" && request.Status != "Cancelled"))
            return Conflict(new { error = "คิวนัดที่เสร็จสิ้นหรือยกเลิกแล้วเปลี่ยนสถานะไม่ได้" });
        if (appointment.Status == "Completed" && appointment.PaidSaleId.HasValue)
            return Conflict(new { error = "คิวนัดที่ชำระเงินแล้วยกเลิกไม่ได้ กรุณายกเลิกบิลก่อน" });
        if (appointment.PaidSaleId.HasValue && request.Status != "Completed")
            return Conflict(new { error = "คิวนัดที่ชำระเงินแล้วเปลี่ยนสถานะได้เป็นเสร็จสิ้นเท่านั้น" });
        if (request.Status == "InProgress" && appointment.Status != "Scheduled")
            return Conflict(new { error = "เริ่มให้บริการได้เฉพาะคิวนัดที่ยังไม่เริ่มเท่านั้น" });
        appointment.Status = request.Status;
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return Ok(appointment);
    }

    private async Task<string?> ValidateAsync(AppointmentRequest request, CancellationToken ct)
    {
        if (request.StartsAt.Offset != TimeSpan.Zero)
            return "เวลาเริ่มต้องเป็นเวลา UTC รูปแบบ ISO-8601 (ลงท้ายด้วย Z)";
        var service = await db.Services.SingleOrDefaultAsync(x => x.Id == request.ServiceId && x.IsActive, ct);
        if (service is null) return "ไม่พบบริการนี้ หรือบริการถูกปิดใช้งาน";
        if (!await db.Staff.AnyAsync(x => x.Id == request.StaffId && x.BranchId == request.BranchId && x.IsActive, ct)) return "ไม่พบหมอนวดนี้ในสาขาที่เลือก หรือหมอนวดถูกปิดใช้งาน";
        if (!await db.Rooms.AnyAsync(x => x.Id == request.RoomId && x.BranchId == request.BranchId && x.IsActive, ct)) return "ไม่พบห้องนี้ในสาขาที่เลือก หรือห้องถูกปิดใช้งาน";
        var branch = await db.Branches.SingleOrDefaultAsync(x => x.Id == request.BranchId && x.IsActive, ct);
        if (branch is null) return "ไม่พบสาขานี้ หรือสาขาถูกปิดใช้งาน";
        if (!await db.Customers.AnyAsync(x => x.Id == request.CustomerId, ct)) return "ไม่พบลูกค้า";

        TimeZoneInfo timeZone;
        try
        {
            timeZone = TimeZoneInfo.FindSystemTimeZoneById(branch.TimeZone);
        }
        catch (TimeZoneNotFoundException)
        {
            return $"เขตเวลาของสาขา '{branch.TimeZone}' ไม่ถูกต้องหรือระบบไม่รองรับ";
        }
        catch (InvalidTimeZoneException)
        {
            return $"ข้อมูลเขตเวลาของสาขา '{branch.TimeZone}' ไม่ถูกต้อง";
        }

        var endsAt = request.StartsAt.AddMinutes(service.DurationMinutes);
        var localStart = TimeZoneInfo.ConvertTime(request.StartsAt, timeZone);
        var localDate = DateOnly.FromDateTime(localStart.DateTime);
        var exception = await db.StaffScheduleExceptions.AsNoTracking().Include(x => x.Shifts)
            .SingleOrDefaultAsync(x => x.StaffId == request.StaffId && x.Date == localDate, ct);
        if (exception?.IsDayOff == true)
            return "หมอนวดหยุดงานในวันนี้";

        IReadOnlyList<ScheduleTimeRange> shifts;
        if (exception is not null)
        {
            shifts = exception.Shifts.Select(x => new ScheduleTimeRange(x.StartTime, x.EndTime)).ToList();
        }
        else
        {
            var dayOfWeek = ((int)localStart.DayOfWeek + 6) % 7 + 1;
            shifts = await db.WeeklyScheduleShifts.AsNoTracking()
                .Where(x => x.StaffId == request.StaffId && x.DayOfWeek == dayOfWeek)
                .Select(x => new ScheduleTimeRange(x.StartTime, x.EndTime)).ToListAsync(ct);
        }

        if (!StaffScheduleRules.IsAvailable(request.StartsAt, endsAt, timeZone, shifts, out var availabilityError))
            return availabilityError;
        return null;
    }

    private async Task<IActionResult> SaveWithOverlapResponse(Appointment appointment, bool created, CancellationToken ct)
    {
        try
        {
            await db.SaveChangesAsync(ct);
            return created ? Created($"/api/appointments/{appointment.Id}", appointment) : Ok(appointment);
        }
        catch (DbUpdateException exception) when (exception.InnerException is PostgresException { SqlState: PostgresErrorCodes.ExclusionViolation })
        {
            return Conflict(new { error = "ห้องหรือหมอนวดมีคิวนัดอื่นในช่วงเวลานี้แล้ว" });
        }
    }
}

public sealed record AppointmentRequest(Guid BranchId, Guid ServiceId, Guid StaffId, Guid CustomerId,
    Guid RoomId, DateTimeOffset StartsAt, [StringLength(1000)] string? Notes);
public sealed record AppointmentStatusRequest(string Status);
