using System.Security.Claims;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Security;
using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Tenancy;

public sealed class TenantResolutionMiddleware(
    PlatformDbContext platformDb,
    TenantScope tenantScope,
    TenantHost tenantHost) : IMiddleware
{
    public async Task InvokeAsync(HttpContext context, RequestDelegate next)
    {
        var path = context.Request.Path;
        if (path.StartsWithSegments("/api/platform") || path.StartsWithSegments("/api/health") ||
            path.StartsWithSegments("/openapi") || path.StartsWithSegments("/api/signup") ||
            path.StartsWithSegments("/api/site"))
        {
            await next(context);
            return;
        }

        // The shop comes from the host name (<slug>.<base domain>), never from anything the client chooses.
        var slug = tenantHost.SlugFor(context.Request);
        if (slug is null)
        {
            context.Response.StatusCode = StatusCodes.Status400BadRequest;
            await context.Response.WriteAsJsonAsync(new
            {
                code = "tenant_host_required",
                error = $"กรุณาเข้าใช้งานผ่านที่อยู่ของร้าน เช่น ชื่อร้าน.{tenantHost.BaseDomain}"
            });
            return;
        }

        var tenant = await platformDb.Tenants.AsNoTracking()
            .SingleOrDefaultAsync(t => t.Slug == slug && t.IsActive, context.RequestAborted);
        if (tenant is null)
        {
            context.Response.StatusCode = StatusCodes.Status404NotFound;
            await context.Response.WriteAsJsonAsync(new
            {
                // Lets a signed-in client end its session when the shop is deactivated.
                code = "tenant_unavailable",
                error = "ไม่พบร้านนี้หรือร้านถูกปิดใช้งาน"
            });
            return;
        }

        var tokenTenantId = context.User.FindFirstValue("tenant_id");
        if (context.User.Identity?.IsAuthenticated == true &&
            !string.Equals(tokenTenantId, tenant.Id.ToString(), StringComparison.OrdinalIgnoreCase))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            await context.Response.WriteAsJsonAsync(new { error = "บัญชีนี้ไม่ได้อยู่ในร้านนี้ กรุณาเข้าสู่ระบบใหม่" });
            return;
        }

        var subscription = await platformDb.Subscriptions.AsNoTracking()
            .Where(x => x.TenantId == tenant.Id)
            .Select(x => new { x.Status, x.StartsAt, x.EndsAt })
            .SingleOrDefaultAsync(context.RequestAborted);
        // Runs after the token-tenant check, so the routes let through below never serve another shop's token.
        if (subscription is not null && !IsAllowedWithoutSubscription(path) &&
            !TenantSubscriptionAccessPolicy.IsActive(subscription.Status, subscription.StartsAt,
                subscription.EndsAt, DateTimeOffset.UtcNow))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            await context.Response.WriteAsJsonAsync(new
            {
                code = "subscription_inactive",
                error = "ช่วงทดลองหรือ subscription ไม่ได้ใช้งานแล้ว กรุณาติดต่อผู้ดูแลแพลตฟอร์มเพื่อใช้งานต่อ"
            });
            return;
        }

        tenantScope.Set(tenant.Id, tenant.DatabaseName);
        await next(context);
    }

    /// <summary>
    /// What a shop with an expired trial/plan can still reach: signing in, reading its session and the renewal
    /// pages (SubscriptionController is Owner/Manager only), so it can renew instead of being locked out.
    /// </summary>
    public static bool IsAllowedWithoutSubscription(PathString path) =>
        path.Equals("/api/auth/login", StringComparison.OrdinalIgnoreCase) ||
        path.Equals("/api/auth/me", StringComparison.OrdinalIgnoreCase) ||
        path.Equals("/api/auth/handoff", StringComparison.OrdinalIgnoreCase) ||
        path.StartsWithSegments("/api/subscription", StringComparison.OrdinalIgnoreCase);
}
