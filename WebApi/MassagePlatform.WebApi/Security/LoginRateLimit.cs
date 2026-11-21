using MassagePlatform.WebApi.Tenancy;

namespace MassagePlatform.WebApi.Security;

/// <summary>Partition key for the "login" rate-limit policy.</summary>
public static class LoginRateLimit
{
    /// <summary>
    /// Client address plus a canonical scope: "platform" for platform-admin routes, otherwise the shop slug the
    /// host resolves to (or "unknown"). The raw Host header is client-controlled, so keying on it would hand out
    /// a fresh budget per spelling (any value on platform routes, <c>shop.example.com.</c> vs <c>shop.example.com</c>).
    /// </summary>
    public static string PartitionKey(HttpContext context, string baseDomain)
    {
        var address = context.Connection.RemoteIpAddress?.ToString() ?? "unknown";
        var scope = context.Request.Path.StartsWithSegments("/api/platform", StringComparison.OrdinalIgnoreCase)
            ? "platform"
            : TenantHost.SlugFromHost(context.Request.Host.Host, baseDomain) ?? "unknown";
        return $"{address}|{scope}";
    }
}
