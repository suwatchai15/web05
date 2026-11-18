namespace MassagePlatform.WebApi.Security;

public static class TenantSubscriptionAccessPolicy
{
    public static bool IsActive(string status, DateTimeOffset startsAt, DateTimeOffset? endsAt,
        DateTimeOffset now) =>
        status == "Active" && startsAt <= now && (!endsAt.HasValue || endsAt.Value > now);
}
