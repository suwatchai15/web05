using MassagePlatform.WebApi.Security;
using MassagePlatform.WebApi.Tenancy;
using Xunit;

namespace MassagePlatform.WebApi.Tests;

public sealed class TenantHostTests
{
    [Theory]
    [InlineData("baan-sabai.localhost", "localhost", "baan-sabai")]
    [InlineData("Baan-Sabai.LOCALHOST", "localhost", "baan-sabai")]
    [InlineData("baan-sabai.massageflow.co.th", "massageflow.co.th", "baan-sabai")]
    [InlineData("baan-sabai.massageflow.co.th.", ".massageflow.co.th", "baan-sabai")]
    public void Reads_the_shop_slug_from_a_single_subdomain_label(string host, string baseDomain, string expected) =>
        Assert.Equal(expected, TenantHost.SlugFromHost(host, baseDomain));

    [Theory]
    [InlineData("localhost", "localhost")]                      // the base domain itself is the public site
    [InlineData("a.b.localhost", "localhost")]                  // nested subdomains are not shops
    [InlineData("baan-sabai.example.com", "localhost")]         // a different domain
    [InlineData("evil-localhost", "localhost")]                 // suffix match must be on a label boundary
    [InlineData("-bad.localhost", "localhost")]                 // not a valid slug
    [InlineData("127.0.0.1", "localhost")]
    [InlineData("", "localhost")]
    [InlineData("baan-sabai.localhost", "")]                    // no base domain configured
    public void Rejects_hosts_that_are_not_a_shop_subdomain(string host, string baseDomain) =>
        Assert.Null(TenantHost.SlugFromHost(host, baseDomain));

    [Fact]
    public void Stores_handoff_codes_only_as_a_sha256_hash()
    {
        var hash = HandoffCodeService.Hash("code");

        Assert.Matches("^[0-9a-f]{64}$", hash);
        Assert.Equal(hash, HandoffCodeService.Hash("code"));
        Assert.NotEqual(hash, HandoffCodeService.Hash("code2"));
    }
}
