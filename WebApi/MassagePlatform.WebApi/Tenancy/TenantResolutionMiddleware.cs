using System.Security.Claims;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Security;
using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Tenancy;

public sealed class TenantResolutionMiddleware(
    PlatformDbContext platformDb,
    TenantScope tenantScope) : IMiddleware
{
    public async Task InvokeAsync(HttpContext context, RequestDelegate next)
    {
        var path = context.Request.Path;
        if (path.StartsWithSegments("/api/platform") || path.StartsWithSegments("/api/health") ||
            path.StartsWithSegments("/openapi") || path.StartsWithSegments("/api/signup"))
        {
            await next(context);
            return;
        }

        var slug = context.Request.Headers["X-Tenant"].FirstOrDefault();
        if (string.IsNullOrWhiteSpace(slug))
        {
            context.Response.StatusCode = StatusCodes.Status400BadRequest;
            await context.Response.WriteAsJsonAsync(new { error = "The X-Tenant header is required." });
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

        var subscription = await platformDb.Subscriptions.AsNoTracking()
            .Where(x => x.TenantId == tenant.Id)
            .Select(x => new { x.Status, x.StartsAt, x.EndsAt })
            .SingleOrDefaultAsync(context.RequestAborted);
        if (subscription is not null &&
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

        var tokenTenantId = context.User.FindFirstValue("tenant_id");
        if (context.User.Identity?.IsAuthenticated == true &&
            !string.Equals(tokenTenantId, tenant.Id.ToString(), StringComparison.OrdinalIgnoreCase))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            await context.Response.WriteAsJsonAsync(new { error = "The token does not belong to this tenant." });
            return;
        }

        tenantScope.Set(tenant.Id, tenant.DatabaseName);
        await next(context);
    }
}
