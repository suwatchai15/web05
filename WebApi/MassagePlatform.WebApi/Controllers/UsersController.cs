using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Services;
using MassagePlatform.WebApi.Security;
using Microsoft.AspNetCore.Authorization;
using MassagePlatform.WebApi.Tenancy;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Controllers;

[ApiController, Authorize(Roles = "Owner,Manager")]
[Route("api/users")]
public sealed class UsersController(TenantDbContext db, TenantScope tenantScope, TokenService tokens,
    PlanLimits planLimits) : ControllerBase
{
    /// <summary>Owners manage everyone; Managers manage only Staff accounts (and their own, without a role change).</summary>
    private bool CanManage(TenantUser target) =>
        User.IsInRole("Owner") || target.Role == "Staff" || IsCurrentUser(target.Id);

    private bool IsCurrentUser(Guid id) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var currentUserId) && currentUserId == id;

    [HttpGet]
    public async Task<ActionResult<List<TenantUserResponse>>> List(CancellationToken ct) =>
        Ok(await db.Users.AsNoTracking().OrderBy(x => x.Email)
            .Select(x => new TenantUserResponse(x.Id, x.Email, x.Role, x.IsActive, x.FullName, x.PhoneNumber))
            .ToListAsync(ct));

    [HttpPost]
    public async Task<IActionResult> Create(CreateTenantUserRequest request, CancellationToken ct)
    {
        if (request.Role is not ("Manager" or "Staff"))
            return BadRequest(new { error = "บทบาทต้องเป็นผู้จัดการหรือพนักงาน (บัญชีเจ้าของร้านสร้างโดยผู้ดูแลแพลตฟอร์ม)" });
        if (request.Role == "Manager" && !User.IsInRole("Owner"))
            return StatusCode(StatusCodes.Status403Forbidden, new { error = "เฉพาะเจ้าของร้านเท่านั้นที่เพิ่มผู้จัดการได้" });
        var email = request.Email.Trim().ToLowerInvariant();
        if (await db.Users.AnyAsync(x => x.Email == email, ct)) return Conflict(new { error = "อีเมลนี้ถูกใช้แล้ว" });
        if (await planLimits.UserLimitErrorAsync(ct) is { } limitError) return BadRequest(new { error = limitError });
        var user = new TenantUser
        {
            Email = email,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.Password),
            Role = request.Role
        };
        db.Users.Add(user);
        await db.SaveChangesAsync(ct);
        return Created($"/api/users/{user.Id}",
            new TenantUserResponse(user.Id, user.Email, user.Role, user.IsActive, user.FullName, user.PhoneNumber));
    }

    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Update(Guid id, UpdateTenantUserRequest request, CancellationToken ct)
    {
        var user = await db.Users.FindAsync([id], ct);
        if (user is null) return NotFound();
        var isOwner = user.Role == "Owner";
        if (isOwner && !User.IsInRole("Owner")) return Forbid();
        if (isOwner && request.Role != "Owner")
            return BadRequest(new { error = "เปลี่ยนบทบาทเจ้าของร้านจากหน้านี้ไม่ได้" });
        if (!isOwner && request.Role is not ("Manager" or "Staff"))
            return BadRequest(new { error = "บทบาทต้องเป็นผู้จัดการหรือพนักงาน (บัญชีเจ้าของร้านสร้างโดยผู้ดูแลแพลตฟอร์ม)" });
        var isSelf = IsCurrentUser(id);
        if (isSelf && request.Role != user.Role)
            return Conflict(new { error = "เปลี่ยนบทบาทของตัวเองไม่ได้" });
        // Own password goes through POST /api/auth/change-password, which checks the current one; allowing it
        // here would let a hijacked session lock the real user out without knowing their password.
        if (isSelf && !string.IsNullOrWhiteSpace(request.Password))
            return BadRequest(new { error = "เปลี่ยนรหัสผ่านของตัวเองที่เมนู “เปลี่ยนรหัสผ่าน” (ต้องใส่รหัสผ่านปัจจุบัน)" });
        if (!CanManage(user) || (request.Role == "Manager" && !isSelf && !User.IsInRole("Owner")))
            return StatusCode(StatusCodes.Status403Forbidden, new { error = "เฉพาะเจ้าของร้านเท่านั้นที่จัดการบัญชีผู้จัดการได้" });

        var email = request.Email.Trim().ToLowerInvariant();
        if (await db.Users.AnyAsync(x => x.Id != id && x.Email == email, ct))
            return Conflict(new { error = "อีเมลนี้ถูกใช้แล้ว" });

        var credentialsChanged = user.Email != email || user.Role != request.Role ||
                                 !string.IsNullOrWhiteSpace(request.Password);
        user.Email = email;
        user.Role = request.Role;
        if (!string.IsNullOrWhiteSpace(request.Password))
            user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.Password);
        if (credentialsChanged) user.SessionVersion++;
        await db.SaveChangesAsync(ct);
        // Bumping SessionVersion revokes the caller's own token on a self-edit, so hand back a fresh one.
        var accessToken = isSelf && credentialsChanged
            ? tokens.CreateTenantToken(tenantScope.TenantId!.Value, user.Id, user.Email, user.Role,
                user.SessionVersion, user.FullName, user.PhoneNumber)
            : null;
        return Ok(new UpdatedTenantUserResponse(user.Id, user.Email, user.Role, user.IsActive, user.FullName,
            user.PhoneNumber, accessToken));
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        var user = await db.Users.FindAsync([id], ct);
        if (user is null) return NotFound();
        if (user.Role == "Owner") return Conflict(new { error = "ลบบัญชีเจ้าของร้านจากหน้านี้ไม่ได้" });
        if (IsCurrentUser(id))
            return Conflict(new { error = "ลบบัญชีของตัวเองไม่ได้" });
        if (!CanManage(user))
            return StatusCode(StatusCodes.Status403Forbidden, new { error = "เฉพาะเจ้าของร้านเท่านั้นที่จัดการบัญชีผู้จัดการได้" });

        db.Users.Remove(user);
        await db.SaveChangesAsync(ct);
        return NoContent();
    }

    [HttpPatch("{id:guid}/active")]
    public async Task<IActionResult> SetActive(Guid id, SetActiveRequest request, CancellationToken ct)
    {
        var user = await db.Users.FindAsync([id], ct);
        if (user is null) return NotFound();
        if (!TenantUserManagementPolicy.CanSetActive(user, request.IsActive))
            return Conflict(new { error = "ปิดใช้งานบัญชีเจ้าของร้านจากหน้านี้ไม่ได้" });
        if (!request.IsActive && IsCurrentUser(id))
            return Conflict(new { error = "ปิดใช้งานบัญชีของตัวเองไม่ได้" });
        if (!CanManage(user))
            return StatusCode(StatusCodes.Status403Forbidden, new { error = "เฉพาะเจ้าของร้านเท่านั้นที่จัดการบัญชีผู้จัดการได้" });
        if (request.IsActive && !user.IsActive && await planLimits.UserLimitErrorAsync(ct) is { } limitError)
            return BadRequest(new { error = limitError });
        if (user.IsActive != request.IsActive)
        {
            user.IsActive = request.IsActive;
            user.SessionVersion++;
        }
        await db.SaveChangesAsync(ct);
        return NoContent();
    }
}

public sealed record CreateTenantUserRequest([Required, EmailAddress, StringLength(254)] string Email,
    [Required, MinLength(12)] string Password, [Required] string Role);
public sealed record UpdateTenantUserRequest([Required, EmailAddress, StringLength(254)] string Email,
    [Required] string Role, [MinLength(12)] string? Password = null);
public sealed record SetActiveRequest(bool IsActive);
public sealed record TenantUserResponse(Guid Id, string Email, string Role, bool IsActive, string? FullName,
    string? PhoneNumber);
/// <summary>AccessToken is set only when users edited their own credentials, replacing their revoked token.</summary>
public sealed record UpdatedTenantUserResponse(Guid Id, string Email, string Role, bool IsActive, string? FullName,
    string? PhoneNumber, string? AccessToken);
