using System.Security.Claims;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Security;
using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Tenancy;

public sealed class TenantUserStatusMiddleware : IMiddleware
{
    public async Task InvokeAsync(HttpContext context, RequestDelegate next)
    {
        var path = context.Request.Path;
        if (path.StartsWithSegments("/api/platform") || path.StartsWithSegments("/api/health") ||
            path.StartsWithSegments("/openapi") || context.User.Identity?.IsAuthenticated != true)
        {
            await next(context);
            return;
        }

        var userIdValue = context.User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!Guid.TryParse(userIdValue, out var userId))
        {
            await RejectAsync(context);
            return;
        }

        var db = context.RequestServices.GetRequiredService<TenantDbContext>();
        var user = await db.Users.AsNoTracking()
            .SingleOrDefaultAsync(x => x.Id == userId, context.RequestAborted);
        if (!TenantUserTokenPolicy.IsCurrent(user, context.User.FindFirstValue(ClaimTypes.Role),
                context.User.FindFirstValue("user_version")))
        {
            await RejectAsync(context);
            return;
        }

        await next(context);
    }

    private static async Task RejectAsync(HttpContext context)
    {
        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        await context.Response.WriteAsJsonAsync(new { error = "The user account is inactive or its access has changed. Sign in again." });
    }
}
