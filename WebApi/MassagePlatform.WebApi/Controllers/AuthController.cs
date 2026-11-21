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
    TokenService tokens, PlatformDbContext platformDb, HandoffCodeService handoffCodes) : ControllerBase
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

    /// <summary>Exchanges the single-use code from signup for a session on this shop's subdomain.</summary>
    [HttpPost("handoff")]
    [AllowAnonymous]
    [EnableRateLimiting("login")]
    public async Task<ActionResult<TokenResponse>> Handoff(HandoffRequest request, CancellationToken cancellationToken)
    {
        var userId = await handoffCodes.RedeemAsync(tenantScope.TenantId!.Value, request.Code, cancellationToken);
        var user = userId is null
            ? null
            : await db.Users.SingleOrDefaultAsync(u => u.Id == userId && u.IsActive, cancellationToken);
        if (user is null)
            return Unauthorized(new { error = "ลิงก์เข้าสู่ร้านหมดอายุหรือถูกใช้ไปแล้ว กรุณาเข้าสู่ระบบด้วยอีเมลและรหัสผ่าน" });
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
            .Select(x => new { x.EndsAt, x.PlanId, x.Status, x.StartsAt })
            .SingleOrDefaultAsync(cancellationToken);
        return Ok(new UserResponse(
            User.FindFirstValue(ClaimTypes.NameIdentifier)!,
            User.FindFirstValue(ClaimTypes.Email)!,
            User.FindFirstValue(ClaimTypes.Role)!,
            User.FindFirstValue("full_name"),
            User.FindFirstValue("phone_number"),
            subscription?.EndsAt,
            subscription?.PlanId == PlatformDbContext.TrialPlanId,
            // Same rule as TenantResolutionMiddleware: no subscription row means no limits.
            subscription is null || TenantSubscriptionAccessPolicy.IsActive(subscription.Status,
                subscription.StartsAt, subscription.EndsAt, DateTimeOffset.UtcNow)));
    }

    /// <summary>
    /// Lets any signed-in shop user change their own password. Bumping SessionVersion signs out their other
    /// devices, so the caller gets a fresh token (same shape as login) to stay signed in here.
    /// </summary>
    [HttpPost("change-password")]
    [Authorize(Roles = "Owner,Manager,Staff")]
    [EnableRateLimiting("login")]
    public async Task<ActionResult<TokenResponse>> ChangePassword(ChangePasswordRequest request,
        CancellationToken cancellationToken)
    {
        // Checked here rather than with [MinLength] so the error is a Thai `{ error }` like the rest of the API.
        if (string.IsNullOrEmpty(request.NewPassword) || request.NewPassword.Length < 12)
            return BadRequest(new { error = "รหัสผ่านใหม่ต้องมีอย่างน้อย 12 ตัวอักษร" });
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Unauthorized();
        var user = await db.Users.SingleOrDefaultAsync(u => u.Id == userId && u.IsActive, cancellationToken);
        if (user is null) return Unauthorized();
        // 400, not 401: a 401 would make the client end the session over a typo.
        if (string.IsNullOrEmpty(request.CurrentPassword) ||
            !BCrypt.Net.BCrypt.Verify(request.CurrentPassword, user.PasswordHash))
            return BadRequest(new { error = "รหัสผ่านปัจจุบันไม่ถูกต้อง" });
        if (request.NewPassword == request.CurrentPassword)
            return BadRequest(new { error = "รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านปัจจุบัน" });

        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.NewPassword);
        user.SessionVersion++;
        await db.SaveChangesAsync(cancellationToken);
        return Ok(new TokenResponse(tokens.CreateTenantToken(tenantScope.TenantId!.Value, user.Id, user.Email,
            user.Role, user.SessionVersion, user.FullName, user.PhoneNumber)));
    }
}

public sealed record ChangePasswordRequest(string? CurrentPassword, string? NewPassword);

public sealed record HandoffRequest([Required, StringLength(128)] string Code);
public sealed record TenantLoginRequest([Required, EmailAddress] string Email, [Required] string Password);
public sealed record UserResponse(string Id, string Email, string Role, string? FullName, string? PhoneNumber,
    DateTimeOffset? SubscriptionEndsAt = null, bool IsTrial = false, bool SubscriptionActive = true);
