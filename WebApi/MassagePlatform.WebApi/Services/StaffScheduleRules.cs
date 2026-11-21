using System.Globalization;

namespace MassagePlatform.WebApi.Services;

public readonly record struct ScheduleTimeRange(TimeOnly Start, TimeOnly End);

public static class StaffScheduleRules
{
    public static bool TryParseTimeRange(string? start, string? end, out ScheduleTimeRange range)
    {
        range = default;
        if (!TimeOnly.TryParseExact(start, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var startTime) ||
            !TimeOnly.TryParseExact(end, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var endTime) ||
            endTime <= startTime)
            return false;

        range = new ScheduleTimeRange(startTime, endTime);
        return true;
    }

    public static bool AreValidShifts(IReadOnlyList<ScheduleTimeRange> shifts)
    {
        for (var i = 0; i < shifts.Count; i++)
        {
            if (shifts[i].End <= shifts[i].Start)
                return false;
            if (i > 0 && shifts[i].Start < shifts[i - 1].End)
                return false;
        }
        return true;
    }

    public static bool IsAvailable(DateTimeOffset startsAtUtc, DateTimeOffset endsAtUtc, TimeZoneInfo timeZone,
        IReadOnlyList<ScheduleTimeRange> shifts, out string? error)
    {
        error = null;
        var localStart = TimeZoneInfo.ConvertTime(startsAtUtc, timeZone);
        var localEnd = TimeZoneInfo.ConvertTime(endsAtUtc, timeZone);
        var startWallTime = localStart.DateTime;
        var endWallTime = localEnd.DateTime;

        if (timeZone.IsAmbiguousTime(startWallTime) || timeZone.IsAmbiguousTime(endWallTime) ||
            localStart.Offset != localEnd.Offset)
        {
            error = "ไม่รองรับคิวนัดในช่วงเปลี่ยนเวลาออมแสง (DST)";
            return false;
        }

        if (DateOnly.FromDateTime(startWallTime) != DateOnly.FromDateTime(endWallTime))
        {
            error = "คิวนัดต้องเริ่มและสิ้นสุดภายในวันเดียวกัน";
            return false;
        }

        var start = TimeOnly.FromDateTime(startWallTime);
        var end = TimeOnly.FromDateTime(endWallTime);
        if (shifts.Any(shift => start >= shift.Start && end <= shift.End))
            return true;

        error = "ช่วงเวลาคิวนัดต้องอยู่ภายในกะทำงานกะเดียวของหมอนวด";
        return false;
    }

    /// <summary>Monday = 1 … Sunday = 7, as stored in <c>WeeklyScheduleShift.DayOfWeek</c>.</summary>
    public static int IsoDayOfWeek(DayOfWeek day) => ((int)day + 6) % 7 + 1;

    /// <summary>
    /// A therapist's shifts on a local date: a per-date exception (empty for a day off) replaces that weekday's
    /// weekly shifts.
    /// </summary>
    public static IReadOnlyList<ScheduleTimeRange> ShiftsOn(DateOnly date, ILookup<int, ScheduleTimeRange> weekly,
        IReadOnlyDictionary<DateOnly, IReadOnlyList<ScheduleTimeRange>> exceptions) =>
        exceptions.TryGetValue(date, out var shifts)
            ? shifts
            : weekly[IsoDayOfWeek(date.DayOfWeek)].OrderBy(x => x.Start).ToList();

    /// <summary>Whether a booking falls inside the given schedule, in the branch's time zone.</summary>
    public static bool Fits(DateTimeOffset startsAtUtc, DateTimeOffset endsAtUtc, TimeZoneInfo timeZone,
        ILookup<int, ScheduleTimeRange> weekly, IReadOnlyDictionary<DateOnly, IReadOnlyList<ScheduleTimeRange>> exceptions)
    {
        var localDate = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(startsAtUtc, timeZone).DateTime);
        return IsAvailable(startsAtUtc, endsAtUtc, timeZone, ShiftsOn(localDate, weekly, exceptions), out _);
    }
}
