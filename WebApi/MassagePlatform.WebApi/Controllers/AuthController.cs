using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Controllers;

[ApiController]
[Route("api/auth")]
public sealed class AuthController(TenantDbContext db, MassagePlatform.WebApi.Tenancy.TenantScope tenantScope,
    TokenService tokens, PlatformDbContext platformDb) : ControllerBase
{
    [HttpPost("login")]
    [AllowAnonymous]
    [EnableRateLimiting("login")]
    public async Task<ActionResult<TokenResponse>> Login(TenantLoginRequest request, CancellationToken cancellationToken)
    {
        var email = request.Email.Trim().ToLowerInvariant();
        var user = await db.Users.SingleOrDefaultAsync(u => u.Email == email && u.IsActive, cancellationToken);
        if (user is null || !BCrypt.Net.BCrypt.Verify(request.Password, user.PasswordHash)) return Unauthorized();
        return Ok(new TokenResponse(tokens.CreateTenantToken(tenantScope.TenantId!.Value, user.Id, user.Email,
            user.Role, user.SessionVersion, user.FullName, user.PhoneNumber)));
    }

    [HttpGet("me")]
    [Authorize]
    public async Task<ActionResult<UserResponse>> Me(CancellationToken cancellationToken)
    {
        // Lets the shop app warn before the trial/plan ends instead of cutting users off mid-sale.
        var subscription = await platformDb.Subscriptions.AsNoTracking()
            .Where(x => x.TenantId == tenantScope.TenantId)
            .Select(x => new { x.EndsAt, x.PlanId })
            .SingleOrDefaultAsync(cancellationToken);
        return Ok(new UserResponse(
            User.FindFirstValue(ClaimTypes.NameIdentifier)!,
            User.FindFirstValue(ClaimTypes.Email)!,
            User.FindFirstValue(ClaimTypes.Role)!,
            User.FindFirstValue("full_name"),
            User.FindFirstValue("phone_number"),
            subscription?.EndsAt,
            subscription?.PlanId == PlatformDbContext.TrialPlanId));
    }
}

public sealed record TenantLoginRequest([Required, EmailAddress] string Email, [Required] string Password);
public sealed record UserResponse(string Id, string Email, string Role, string? FullName, string? PhoneNumber,
    DateTimeOffset? SubscriptionEndsAt = null, bool IsTrial = false);
