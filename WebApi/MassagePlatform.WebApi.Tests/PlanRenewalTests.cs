using MassagePlatform.WebApi.Services;
using Xunit;

namespace MassagePlatform.WebApi.Tests;

public sealed class PlanRenewalTests
{
    private static readonly TimeSpan Bangkok = TimeSpan.FromHours(7);

    [Theory]
    [InlineData(0, null, false)]
    [InlineData(1000, null, false)]
    [InlineData(2, 3, false)]
    [InlineData(3, 3, true)]
    [InlineData(4, 3, true)]
    public void A_limit_is_reached_once_the_count_meets_it(int count, int? max, bool reached) =>
        Assert.Equal(reached, PlanLimits.Reached(count, max));

    [Fact]
    public void The_business_day_is_the_Bangkok_calendar_day()
    {
        // 23:30 UTC on Nov 20 is already 06:30 on Nov 21 in Bangkok.
        var (start, end) = PlanLimits.BusinessDay(new DateTimeOffset(2026, 11, 20, 23, 30, 0, TimeSpan.Zero));

        Assert.Equal(new DateTimeOffset(2026, 11, 21, 0, 0, 0, Bangkok), start);
        Assert.Equal(new DateTimeOffset(2026, 11, 22, 0, 0, 0, Bangkok), end);
    }

    [Fact]
    public void Renewing_before_expiry_keeps_the_time_left()
    {
        var now = new DateTimeOffset(2026, 11, 21, 10, 0, 0, Bangkok);
        var currentEnd = new DateTimeOffset(2026, 12, 15, 0, 0, 0, Bangkok);

        Assert.Equal(new DateTimeOffset(2027, 12, 15, 0, 0, 0, Bangkok), RenewalPeriods.NewEnd(currentEnd, 12, now));
    }

    [Fact]
    public void Renewing_after_expiry_runs_through_the_same_date_months_later()
    {
        var now = new DateTimeOffset(2026, 11, 21, 10, 0, 0, Bangkok);
        var expired = new DateTimeOffset(2026, 11, 1, 0, 0, 0, Bangkok);

        // Through the end of Dec 21, stored as Bangkok midnight starting Dec 22.
        Assert.Equal(new DateTimeOffset(2026, 12, 22, 0, 0, 0, Bangkok), RenewalPeriods.NewEnd(expired, 1, now));
        Assert.Equal(new DateTimeOffset(2026, 12, 22, 0, 0, 0, Bangkok), RenewalPeriods.NewEnd(null, 1, now));
    }

    [Fact]
    public void A_smaller_plan_reports_the_branches_and_users_already_past_it()
    {
        var plan = new MassagePlatform.WebApi.Data.PlatformPlan { MaxBranches = 1, MaxUsers = 5, MaxBillsPerDay = 1 };

        Assert.Equal(
            [new PlanOverLimit("Branches", 3, 1)],
            PlanLimits.OverLimits(plan, branches: 3, users: 5));
        Assert.Equal(
            [new PlanOverLimit("Branches", 2, 1), new PlanOverLimit("Users", 6, 5)],
            PlanLimits.OverLimits(plan, branches: 2, users: 6));
    }

    [Fact]
    public void Usage_within_or_without_limits_is_not_over()
    {
        Assert.Empty(PlanLimits.OverLimits(new MassagePlatform.WebApi.Data.PlatformPlan { MaxBranches = 3, MaxUsers = 3 }, 3, 3));
        Assert.Empty(PlanLimits.OverLimits(new MassagePlatform.WebApi.Data.PlatformPlan(), 100, 100));
    }
}
