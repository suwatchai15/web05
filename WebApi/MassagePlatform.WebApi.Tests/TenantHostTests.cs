using MassagePlatform.WebApi.Security;
using MassagePlatform.WebApi.Tenancy;
using System.Net;
using Microsoft.AspNetCore.Http;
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

    private static string LoginKey(string host, string path)
    {
        var context = new DefaultHttpContext();
        context.Connection.RemoteIpAddress = IPAddress.Parse("203.0.113.7");
        context.Request.Host = new HostString(host);
        context.Request.Path = path;
        return LoginRateLimit.PartitionKey(context, "example.com");
    }

    [Theory]
    [InlineData("shop.example.com")]
    [InlineData("SHOP.example.com.")]
    [InlineData("shop.example.com..")]
    public void Login_rate_limit_keys_spellings_of_a_shop_host_to_one_bucket(string host) =>
        Assert.Equal("203.0.113.7|shop", LoginKey(host, "/api/auth/login"));

    [Theory]
    [InlineData("shop.example.com")]
    [InlineData("anything.invalid")]
    [InlineData("x1.example.com")]
    public void Login_rate_limit_ignores_the_host_on_platform_routes(string host) =>
        Assert.Equal("203.0.113.7|platform", LoginKey(host, "/api/platform/auth/login"));

    [Theory]
    [InlineData("anything.invalid")]
    [InlineData("example.com")]
    [InlineData("a.b.example.com")]
    public void Login_rate_limit_puts_non_shop_hosts_in_one_bucket(string host) =>
        Assert.Equal("203.0.113.7|unknown", LoginKey(host, "/api/auth/login"));
}
