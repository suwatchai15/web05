using MassagePlatform.WebApi.Data;

namespace MassagePlatform.WebApi.Security;

public static class TenantUserManagementPolicy
{
    public static bool CanSetActive(TenantUser user, bool isActive) =>
        user.Role != "Owner" || isActive;
}
