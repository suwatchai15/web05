namespace MassagePlatform.WebApi.Services;

public static class RenewalPeriods
{
    /// <summary>
    /// Subscription end after renewing for <paramref name="months"/>. Time left on an unexpired subscription is
    /// kept: the months are added to its end. An expired (or undated) one starts again from today, through the
    /// end of today's date that many months later — stored as the next Bangkok midnight, the inclusive
    /// end-date convention the admin's date picker uses.
    /// </summary>
    public static DateTimeOffset NewEnd(DateTimeOffset? currentEnd, int months, DateTimeOffset now)
    {
        if (currentEnd is { } end && end > now) return end.AddMonths(months);
        var (_, tomorrow) = PlanLimits.BusinessDay(now);
        var local = TimeZoneInfo.ConvertTime(tomorrow, PlanLimits.BusinessTimeZone).AddMonths(months);
        // Re-read the offset for the new date; Bangkok has no DST, but keep the conversion honest.
        var offset = PlanLimits.BusinessTimeZone.GetUtcOffset(local.DateTime);
        return new DateTimeOffset(local.DateTime, offset).ToUniversalTime();
    }
}
