using System.Globalization;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace MassagePlatform.WebApi.Controllers;

[ApiController, Authorize(Roles = "Owner,Manager,Staff")]
[Route("api/staff/{id:guid}/schedule")]
public sealed class StaffScheduleController(TenantDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> GetWeekly(Guid id, CancellationToken ct)
    {
        if (!await db.Staff.AnyAsync(x => x.Id == id, ct)) return NotFound();
        var shifts = await db.WeeklyScheduleShifts.AsNoTracking()
            .Where(x => x.StaffId == id).OrderBy(x => x.DayOfWeek).ThenBy(x => x.StartTime).ToListAsync(ct);
        return Ok(new WeeklyScheduleResponse(Enumerable.Range(1, 7)
            .Select(day => new WeeklyScheduleDayResponse(day, shifts.Where(x => x.DayOfWeek == day)
                .Select(FormatShift).ToList())).ToList()));
    }

    [HttpPut]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> PutWeekly(Guid id, WeeklyScheduleRequest request, CancellationToken ct)
    {
        if (!await db.Staff.AnyAsync(x => x.Id == id, ct)) return NotFound();
        if (request.Days is null) return BadRequest(new { error = "กรุณาระบุตารางงานรายวัน" });
        if (request.Days.Any(x => x.DayOfWeek is < 1 or > 7) ||
            request.Days.Select(x => x.DayOfWeek).Distinct().Count() != request.Days.Count)
            return BadRequest(new { error = "วันในตารางงานต้องเป็น 1 (จันทร์) ถึง 7 (อาทิตย์) และห้ามซ้ำกัน" });

        var parsed = new List<(int Day, List<ScheduleTimeRange> Shifts)>();
        foreach (var day in request.Days)
        {
            if (day.Shifts is null)
                return BadRequest(new { error = $"กรุณาระบุกะทำงานของวันลำดับที่ {day.DayOfWeek} (1 = จันทร์)" });
            var ranges = ParseShifts(day.Shifts);
            if (ranges is null || !StaffScheduleRules.AreValidShifts(ranges))
                return BadRequest(new { error = $"กะทำงานของวันลำดับที่ {day.DayOfWeek} ต้องใช้เวลารูปแบบ HH:mm เวลาสิ้นสุดต้องอยู่หลังเวลาเริ่ม และห้ามซ้อนกัน" });
            parsed.Add((day.DayOfWeek, ranges));
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        if (await StrandedAppointmentsConflictAsync(id, parsed, null, ct) is { } conflict) return conflict;
        var existing = await db.WeeklyScheduleShifts.Where(x => x.StaffId == id).ToListAsync(ct);
        db.WeeklyScheduleShifts.RemoveRange(existing);
        await db.SaveChangesAsync(ct);
        db.WeeklyScheduleShifts.AddRange(parsed.SelectMany(day => day.Shifts.Select(shift =>
            new WeeklyScheduleShift
            {
                StaffId = id, DayOfWeek = day.Day,
                StartTime = shift.Start, EndTime = shift.End
            })));
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return await GetWeekly(id, ct);
    }

    [HttpGet("exceptions")]
    public async Task<IActionResult> GetExceptions(Guid id, CancellationToken ct)
    {
        if (!await db.Staff.AnyAsync(x => x.Id == id, ct)) return NotFound();
        var exceptions = await db.StaffScheduleExceptions.AsNoTracking().Include(x => x.Shifts)
            .Where(x => x.StaffId == id).OrderBy(x => x.Date).ToListAsync(ct);
        return Ok(exceptions.Select(ToResponse));
    }

    [HttpPost("exceptions")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> CreateException(Guid id, ScheduleExceptionRequest request, CancellationToken ct)
    {
        if (!await db.Staff.AnyAsync(x => x.Id == id, ct)) return NotFound();
        if (!DateOnly.TryParseExact(request.Date, "yyyy-MM-dd", CultureInfo.InvariantCulture,
                DateTimeStyles.None, out var date))
            return BadRequest(new { error = "วันที่ต้องอยู่ในรูปแบบ YYYY-MM-DD" });

        var ranges = request.Shifts is null ? null : ParseShifts(request.Shifts);
        if (request.IsDayOff)
        {
            if (request.Shifts is { Count: > 0 })
                return BadRequest(new { error = "วันหยุดพิเศษต้องไม่มีกะทำงาน" });
            ranges = [];
        }
        else if (ranges is null || ranges.Count == 0 || !StaffScheduleRules.AreValidShifts(ranges))
        {
            return BadRequest(new { error = "เวลาทำงานพิเศษต้องมีกะทำงานรูปแบบ HH:mm ที่ถูกต้องและไม่ซ้อนกัน" });
        }

        if (await db.StaffScheduleExceptions.AnyAsync(x => x.StaffId == id && x.Date == date, ct))
            return Conflict(new { error = "วันที่นี้มีตารางงานพิเศษอยู่แล้ว" });
        if (await StrandedAppointmentsConflictAsync(id, null, (date, ranges), ct) is { } conflict) return conflict;

        var exception = new StaffScheduleException
        {
            StaffId = id, Date = date, IsDayOff = request.IsDayOff,
            Shifts = ranges.Select(x => new ScheduleExceptionShift { StartTime = x.Start, EndTime = x.End }).ToList()
        };
        db.StaffScheduleExceptions.Add(exception);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            return Conflict(new { error = "วันที่นี้มีตารางงานพิเศษอยู่แล้ว" });
        }
        var response = ToResponse(exception);
        return Created($"/api/staff/{id}/schedule/exceptions/{exception.Id}", response);
    }

    [HttpDelete("exceptions/{exceptionId:guid}")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<IActionResult> DeleteException(Guid id, Guid exceptionId, CancellationToken ct)
    {
        var exception = await db.StaffScheduleExceptions
            .SingleOrDefaultAsync(x => x.Id == exceptionId && x.StaffId == id, ct);
        if (exception is null) return NotFound();
        // Removing an exception puts the weekly hours back on that date, which can strand bookings too.
        if (await StrandedAppointmentsConflictAsync(id, null, (exception.Date, null), ct) is { } conflict) return conflict;
        db.StaffScheduleExceptions.Remove(exception);
        await db.SaveChangesAsync(ct);
        return NoContent();
    }

    /// <summary>
    /// 409 when the proposed schedule would push this therapist's future open (unpaid, not cancelled) bookings
    /// outside working hours, otherwise null. <paramref name="weekly"/> replaces the weekly shifts;
    /// <paramref name="exception"/> sets one date's exception shifts (empty = day off, null shifts = removed).
    /// </summary>
    private async Task<IActionResult?> StrandedAppointmentsConflictAsync(Guid staffId,
        IReadOnlyList<(int Day, List<ScheduleTimeRange> Shifts)>? weekly,
        (DateOnly Date, IReadOnlyList<ScheduleTimeRange>? Shifts)? exception, CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        var appointments = await db.Appointments.AsNoTracking().Open()
            .Where(x => x.StaffId == staffId && x.StartsAt >= now)
            .OrderBy(x => x.StartsAt).ToListAsync(ct);
        if (appointments.Count == 0) return null;

        var branchIds = appointments.Select(x => x.BranchId).Distinct().ToList();
        var zoneIds = await db.Branches.AsNoTracking().Where(x => branchIds.Contains(x.Id))
            .ToDictionaryAsync(x => x.Id, x => x.TimeZone, ct);
        var currentWeekly = (await db.WeeklyScheduleShifts.AsNoTracking().Where(x => x.StaffId == staffId).ToListAsync(ct))
            .ToLookup(x => x.DayOfWeek, x => new ScheduleTimeRange(x.StartTime, x.EndTime));
        var currentExceptions = (await db.StaffScheduleExceptions.AsNoTracking().Include(x => x.Shifts)
                .Where(x => x.StaffId == staffId).ToListAsync(ct))
            .ToDictionary(x => x.Date, x => (IReadOnlyList<ScheduleTimeRange>)(x.IsDayOff
                ? []
                : x.Shifts.OrderBy(s => s.StartTime).Select(s => new ScheduleTimeRange(s.StartTime, s.EndTime)).ToList()));
        var proposedWeekly = weekly is null
            ? currentWeekly
            : weekly.SelectMany(day => day.Shifts.Select(shift => (day.Day, shift))).ToLookup(x => x.Day, x => x.shift);
        var proposedExceptions = new Dictionary<DateOnly, IReadOnlyList<ScheduleTimeRange>>(currentExceptions);
        if (exception is { } change)
        {
            if (change.Shifts is null) proposedExceptions.Remove(change.Date);
            else proposedExceptions[change.Date] = change.Shifts;
        }

        var count = 0;
        DateTimeOffset? first = null;
        foreach (var appointment in appointments)
        {
            if (!zoneIds.TryGetValue(appointment.BranchId, out var zoneId) || FindTimeZone(zoneId) is not { } zone)
                continue;
            // Only bookings this change pushes out of hours: one already outside them isn't made worse, and
            // counting it would block every unrelated edit until it is fixed.
            if (!StaffScheduleRules.Fits(appointment.StartsAt, appointment.EndsAt, zone, currentWeekly, currentExceptions) ||
                StaffScheduleRules.Fits(appointment.StartsAt, appointment.EndsAt, zone, proposedWeekly, proposedExceptions))
                continue;
            count++;
            first ??= TimeZoneInfo.ConvertTime(appointment.StartsAt, zone);
        }

        return count == 0
            ? null
            : Conflict(new
            {
                error = $"ตารางงานใหม่ทำให้คิวนัดที่ยังไม่ปิด {count} รายการอยู่นอกเวลาทำงาน " +
                        $"(คิวแรก {first!.Value.ToString("dd/MM/yyyy HH:mm", CultureInfo.InvariantCulture)}) กรุณาย้ายหรือยกเลิกคิวก่อน"
            });
    }

    private static TimeZoneInfo? FindTimeZone(string id)
    {
        try { return TimeZoneInfo.FindSystemTimeZoneById(id); }
        catch (Exception exception) when (exception is TimeZoneNotFoundException or InvalidTimeZoneException) { return null; }
    }

    private static List<ScheduleTimeRange>? ParseShifts(IReadOnlyList<ScheduleShiftRequest> shifts)
    {
        var ranges = new List<ScheduleTimeRange>();
        foreach (var shift in shifts)
        {
            if (!StaffScheduleRules.TryParseTimeRange(shift.StartTime, shift.EndTime, out var range)) return null;
            ranges.Add(range);
        }
        return ranges.OrderBy(x => x.Start).ToList();
    }

    private static ScheduleShiftResponse FormatShift(WeeklyScheduleShift shift) =>
        new(shift.StartTime.ToString("HH:mm", CultureInfo.InvariantCulture),
            shift.EndTime.ToString("HH:mm", CultureInfo.InvariantCulture));

    private static ScheduleShiftResponse FormatShift(ScheduleExceptionShift shift) =>
        new(shift.StartTime.ToString("HH:mm", CultureInfo.InvariantCulture),
            shift.EndTime.ToString("HH:mm", CultureInfo.InvariantCulture));

    private static ScheduleExceptionResponse ToResponse(StaffScheduleException exception) =>
        new(exception.Id, exception.Date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), exception.IsDayOff,
            exception.Shifts.OrderBy(x => x.StartTime).Select(FormatShift).ToList());
}

public sealed record ScheduleShiftRequest(string? StartTime, string? EndTime);
public sealed record ScheduleShiftResponse(string StartTime, string EndTime);
public sealed record WeeklyScheduleDayRequest(int DayOfWeek, List<ScheduleShiftRequest>? Shifts);
public sealed record WeeklyScheduleRequest(List<WeeklyScheduleDayRequest>? Days);
public sealed record WeeklyScheduleDayResponse(int DayOfWeek, List<ScheduleShiftResponse> Shifts);
public sealed record WeeklyScheduleResponse(List<WeeklyScheduleDayResponse> Days);
public sealed record ScheduleExceptionRequest(string? Date, bool IsDayOff, List<ScheduleShiftRequest>? Shifts);
public sealed record ScheduleExceptionResponse(Guid Id, string Date, bool IsDayOff, List<ScheduleShiftResponse> Shifts);
