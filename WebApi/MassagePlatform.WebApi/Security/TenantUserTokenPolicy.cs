using MassagePlatform.WebApi.Data;
using System.Globalization;

namespace MassagePlatform.WebApi.Security;

public static class TenantUserTokenPolicy
{
    public static bool IsCurrent(TenantUser? user, string? tokenRole, string? tokenVersion) =>
        user is { IsActive: true } &&
        string.Equals(user.Role, tokenRole, StringComparison.Ordinal) &&
        int.TryParse(tokenVersion, NumberStyles.None, CultureInfo.InvariantCulture, out var version) &&
        user.SessionVersion == version;
}
