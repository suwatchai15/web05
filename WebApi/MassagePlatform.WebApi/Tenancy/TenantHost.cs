using MassagePlatform.WebApi.Services;

namespace MassagePlatform.WebApi.Tenancy;

/// <summary>
/// Maps a request's host name to a shop: each shop is served at <c>&lt;slug&gt;.&lt;Tenancy:BaseDomain&gt;</c>
/// (e.g. <c>baan-sabai.localhost</c> in development). The bare base domain is the public site with no shop.
/// </summary>
public sealed class TenantHost(IConfiguration configuration)
{
    public string BaseDomain { get; } = Normalize(configuration["Tenancy:BaseDomain"] ?? "");

    /// <summary>The shop slug for this request's host, or null when the host is not a shop subdomain.</summary>
    public string? SlugFor(HttpRequest request) => SlugFromHost(request.Host.Host, BaseDomain);

    /// <summary>
    /// Returns the slug when <paramref name="host"/> is exactly one valid slug label under
    /// <paramref name="baseDomain"/>; deeper subdomains, other domains and the base domain itself return null.
    /// </summary>
    public static string? SlugFromHost(string? host, string baseDomain)
    {
        baseDomain = Normalize(baseDomain);
        if (string.IsNullOrEmpty(host) || baseDomain.Length == 0) return null;
        var suffix = "." + baseDomain;
        host = Normalize(host);
        if (!host.EndsWith(suffix, StringComparison.Ordinal)) return null;
        var slug = host[..^suffix.Length];
        return TenantProvisioner.IsValidSlug(slug) ? slug : null;
    }

    private static string Normalize(string value) => value.Trim().Trim('.').ToLowerInvariant();
}
