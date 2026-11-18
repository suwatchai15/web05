using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Security;
using Xunit;

namespace MassagePlatform.WebApi.Tests;

public sealed class TenantUserTokenPolicyTests
{
    [Fact]
    public void Allows_active_user_when_token_role_matches()
    {
        var user = new TenantUser { Role = "Manager", IsActive = true };

        Assert.True(TenantUserTokenPolicy.IsCurrent(user, "Manager", "0"));
    }

    [Theory]
    [InlineData(false, "Manager", "0")]
    [InlineData(true, "Staff", "0")]
    [InlineData(true, null, "0")]
    [InlineData(true, "Manager", "1")]
    [InlineData(true, "Manager", "invalid")]
    public void Rejects_inactive_or_changed_user_access(bool isActive, string? tokenRole, string? tokenVersion)
    {
        var user = new TenantUser { Role = "Manager", IsActive = isActive };

        Assert.False(TenantUserTokenPolicy.IsCurrent(user, tokenRole, tokenVersion));
    }

    [Fact]
    public void Rejects_missing_user()
    {
        Assert.False(TenantUserTokenPolicy.IsCurrent(null, "Manager", "0"));
    }

    [Theory]
    [InlineData("Owner", false, false)]
    [InlineData("Owner", true, true)]
    [InlineData("Manager", false, true)]
    [InlineData("Staff", false, true)]
    public void Protects_owner_from_deactivation(string role, bool isActive, bool expected)
    {
        Assert.Equal(expected, TenantUserManagementPolicy.CanSetActive(new TenantUser { Role = role }, isActive));
    }
}
