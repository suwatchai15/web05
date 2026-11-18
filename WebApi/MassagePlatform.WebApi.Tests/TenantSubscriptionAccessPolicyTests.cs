using MassagePlatform.WebApi.Security;
using Xunit;

namespace MassagePlatform.WebApi.Tests;

public sealed class TenantSubscriptionAccessPolicyTests
{
    [Fact]
    public void Allows_access_before_expiration_and_denies_at_expiration()
    {
        var startsAt = DateTimeOffset.Parse("2026-11-13T00:00:00Z");
        var endsAt = startsAt.AddDays(14);

        Assert.True(TenantSubscriptionAccessPolicy.IsActive("Active", startsAt, endsAt, endsAt.AddTicks(-1)));
        Assert.False(TenantSubscriptionAccessPolicy.IsActive("Active", startsAt, endsAt, endsAt));
    }

    [Fact]
    public void Denies_cancelled_or_not_yet_started_subscriptions()
    {
        var now = DateTimeOffset.Parse("2026-11-13T00:00:00Z");

        Assert.False(TenantSubscriptionAccessPolicy.IsActive("Cancelled", now.AddDays(-1), null, now));
        Assert.False(TenantSubscriptionAccessPolicy.IsActive("Active", now.AddMinutes(1), null, now));
    }
}
