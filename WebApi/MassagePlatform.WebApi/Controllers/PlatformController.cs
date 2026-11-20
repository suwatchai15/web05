using System.ComponentModel.DataAnnotations;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Security;
using MassagePlatform.WebApi.Services;
using MassagePlatform.WebApi.Tenancy;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace MassagePlatform.WebApi.Controllers;

[ApiController]
[Route("api/platform")]
public sealed class PlatformController(
    IConfiguration configuration,
    TokenService tokens,
    TenantProvisioner provisioner,
    PlatformDbContext platformDb,
    TenantDatabase tenantDatabase,
    IPasswordHasher<PlatformCredential> passwordHasher) : ControllerBase
{
    [HttpPost("auth/login")]
    [AllowAnonymous]
    [EnableRateLimiting("login")]
    public ActionResult<TokenResponse> Login(PlatformLoginRequest request)
    {
        var username = configuration["Platform:AdminUsername"];
        var hash = configuration["Platform:AdminPasswordHash"];
        if (string.IsNullOrWhiteSpace(username) || string.IsNullOrWhiteSpace(hash))
            return StatusCode(StatusCodes.Status503ServiceUnavailable,
                new { error = "ยังไม่ได้ตั้งค่าบัญชีผู้ดูแลแพลตฟอร์ม" });
        if (!string.Equals(username, request.Username, StringComparison.Ordinal) ||
            passwordHasher.VerifyHashedPassword(new PlatformCredential(), hash, request.Password) == PasswordVerificationResult.Failed)
            return Unauthorized();
        return Ok(new TokenResponse(tokens.CreatePlatformToken(username)));
    }

    [HttpPost("tenants")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<IActionResult> CreateTenant(CreateTenantRequest request, CancellationToken cancellationToken)
    {
        // Every admin-created shop starts on a plan, so it is never left with unlimited free access.
        var plan = await platformDb.Plans.AsNoTracking()
            .SingleOrDefaultAsync(x => x.Id == request.PlanId && x.IsActive, cancellationToken);
        if (plan is null) return BadRequest(new { error = "กรุณาเลือกแพ็กเกจที่เปิดใช้งานอยู่" });
        if (request.EndsAt.HasValue && request.EndsAt.Value <= request.StartsAt)
            return BadRequest(new { error = "วันสิ้นสุดต้องอยู่หลังวันเริ่มต้น" });
        try
        {
            var tenant = await provisioner.ProvisionAsync(request.Name, request.Slug, request.OwnerEmail,
                request.OwnerPassword, new TenantSubscription
                {
                    PlanId = plan.Id,
                    StartsAt = request.StartsAt.ToUniversalTime(),
                    EndsAt = request.EndsAt?.ToUniversalTime(),
                    Status = "Active"
                }, cancellationToken);
            return Created($"/api/platform/tenants/{tenant.Id}", new TenantResponse(tenant.Id, tenant.Name, tenant.Slug,
                tenant.IsActive, plan.Name, "Active", request.StartsAt.ToUniversalTime(), request.EndsAt?.ToUniversalTime(),
                plan.Id));
        }
        catch (ArgumentException exception) { return BadRequest(new { error = exception.Message }); }
        catch (InvalidOperationException exception) { return Conflict(new { error = exception.Message }); }
        catch (DbUpdateException exception) when (exception.InnerException is PostgresException
                   { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            // Two creates with the same slug raced past the provisioner's pre-check.
            return Conflict(new { error = "รหัสร้านนี้ถูกใช้แล้ว" });
        }
    }

    [HttpPatch("tenants/{tenantId:guid}/active")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<ActionResult<TenantResponse>> SetTenantActive(Guid tenantId, SetTenantActiveRequest request,
        CancellationToken cancellationToken)
    {
        var tenant = await platformDb.Tenants.SingleOrDefaultAsync(x => x.Id == tenantId, cancellationToken);
        if (tenant is null) return NotFound(new { error = "ไม่พบร้าน" });
        if (request.IsActive && !tenant.IsActive)
        {
            // Startup migrates only active tenants, so a reactivated shop may have missed migrations.
            try
            {
                await provisioner.MigrateTenantDatabaseAsync(tenant.DatabaseName, cancellationToken);
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                return StatusCode(StatusCodes.Status503ServiceUnavailable,
                    new { error = "เปิดใช้งานร้านไม่สำเร็จ: อัปเดตฐานข้อมูลของร้านไม่ได้" });
            }
        }
        tenant.IsActive = request.IsActive;
        await platformDb.SaveChangesAsync(cancellationToken);
        return Ok(new TenantResponse(tenant.Id, tenant.Name, tenant.Slug, tenant.IsActive));
    }

    /// <summary>
    /// Renames a shop. The slug is deliberately not editable: it is both the shop's subdomain and
    /// the source of its database name, so changing it would break every bookmarked URL and orphan
    /// the database. There is no delete endpoint either — suspending is the strongest action.
    /// </summary>
    [HttpPut("tenants/{tenantId:guid}")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<ActionResult<TenantResponse>> UpdateTenant(Guid tenantId, UpdateTenantRequest request,
        CancellationToken cancellationToken)
    {
        var name = request.Name.Trim();
        if (name.Length < 2) return BadRequest(new { error = "ชื่อร้านต้องยาวอย่างน้อย 2 ตัวอักษร" });
        var tenant = await platformDb.Tenants.SingleOrDefaultAsync(x => x.Id == tenantId, cancellationToken);
        if (tenant is null) return NotFound(new { error = "ไม่พบร้าน" });
        tenant.Name = name;
        await platformDb.SaveChangesAsync(cancellationToken);
        return Ok(await ToResponseAsync(tenant, cancellationToken));
    }

    [HttpGet("tenants")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<ActionResult<IReadOnlyList<TenantResponse>>> ListTenants(CancellationToken cancellationToken)
    {
        // Few rows per table: load them and join in memory rather than rely on a left-join translation.
        var tenantRows = await platformDb.Tenants.AsNoTracking().OrderBy(t => t.Name).ToListAsync(cancellationToken);
        var subscriptions = await platformDb.Subscriptions.AsNoTracking()
            .ToDictionaryAsync(x => x.TenantId, cancellationToken);
        var planNames = await platformDb.Plans.AsNoTracking()
            .ToDictionaryAsync(x => x.Id, x => x.Name, cancellationToken);
        var tenants = tenantRows.Select(tenant =>
        {
            var subscription = subscriptions.GetValueOrDefault(tenant.Id);
            return new TenantResponse(tenant.Id, tenant.Name, tenant.Slug, tenant.IsActive,
                subscription is null ? null : planNames.GetValueOrDefault(subscription.PlanId),
                subscription?.Status, subscription?.StartsAt, subscription?.EndsAt, subscription?.PlanId);
        }).ToList();
        return Ok(tenants);
    }

    [HttpGet("plans")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<ActionResult<IReadOnlyList<PlatformPlanResponse>>> ListPlans(CancellationToken cancellationToken)
    {
        var plans = await platformDb.Plans.AsNoTracking().OrderBy(x => x.Name)
            .Select(x => new PlatformPlanResponse(x.Id, x.Code, x.Name, x.Description, x.Price, x.BillingCycleMonths,
                x.MaxBranches, x.MaxUsers, x.MaxBillsPerDay, x.IsActive))
            .ToListAsync(cancellationToken);
        return Ok(plans);
    }

    [HttpPost("plans")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<IActionResult> CreatePlan(PlatformPlanRequest request, CancellationToken cancellationToken)
    {
        if (!IsValidPlanCode(request.Code))
            return BadRequest(new { error = "รหัสแพ็กเกจต้องเป็นตัวอักษรภาษาอังกฤษพิมพ์ใหญ่ ตัวเลข หรือขีดกลาง ยาว 1-32 ตัว" });
        var code = request.Code.Trim();
        if (await platformDb.Plans.AnyAsync(x => x.Code == code, cancellationToken))
            return Conflict(new { error = "รหัสแพ็กเกจนี้ถูกใช้แล้ว" });

        var plan = new PlatformPlan
        {
            Code = code,
            Name = request.Name.Trim(),
            Description = request.Description?.Trim(),
            Price = request.Price,
            BillingCycleMonths = request.BillingCycleMonths,
            MaxBranches = request.MaxBranches,
            MaxUsers = request.MaxUsers,
            MaxBillsPerDay = request.MaxBillsPerDay,
            IsActive = request.IsActive
        };
        platformDb.Plans.Add(plan);
        await platformDb.SaveChangesAsync(cancellationToken);
        return Created($"/api/platform/plans/{plan.Id}", ToResponse(plan));
    }

    [HttpPut("plans/{id:guid}")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<IActionResult> UpdatePlan(Guid id, PlatformPlanRequest request, CancellationToken cancellationToken)
    {
        if (!IsValidPlanCode(request.Code))
            return BadRequest(new { error = "รหัสแพ็กเกจต้องเป็นตัวอักษรภาษาอังกฤษพิมพ์ใหญ่ ตัวเลข หรือขีดกลาง ยาว 1-32 ตัว" });
        var plan = await platformDb.Plans.FindAsync([id], cancellationToken);
        if (plan is null) return NotFound();
        if (id == PlatformDbContext.TrialPlanId)
            return Conflict(new { error = "แก้ไขแพ็กเกจทดลองใช้ของระบบไม่ได้" });
        var code = request.Code.Trim();
        if (await platformDb.Plans.AnyAsync(x => x.Id != id && x.Code == code, cancellationToken))
            return Conflict(new { error = "รหัสแพ็กเกจนี้ถูกใช้แล้ว" });

        plan.Code = code;
        plan.Name = request.Name.Trim();
        plan.Description = request.Description?.Trim();
        plan.Price = request.Price;
        plan.BillingCycleMonths = request.BillingCycleMonths;
        plan.MaxBranches = request.MaxBranches;
        plan.MaxUsers = request.MaxUsers;
        plan.MaxBillsPerDay = request.MaxBillsPerDay;
        plan.IsActive = request.IsActive;
        await platformDb.SaveChangesAsync(cancellationToken);
        return Ok(ToResponse(plan));
    }

    /// <summary>
    /// Deletes a plan nobody references. A plan any shop's subscription points at (even a cancelled
    /// one) is kept so that history stays readable; deactivating it hides it from new assignments.
    /// </summary>
    [HttpDelete("plans/{id:guid}")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<IActionResult> DeletePlan(Guid id, CancellationToken cancellationToken)
    {
        if (id == PlatformDbContext.TrialPlanId)
            return Conflict(new { error = "ลบแพ็กเกจทดลองใช้ของระบบไม่ได้" });
        var plan = await platformDb.Plans.FindAsync([id], cancellationToken);
        if (plan is null) return NotFound(new { error = "ไม่พบแพ็กเกจ" });
        var shops = await platformDb.Subscriptions.CountAsync(x => x.PlanId == id, cancellationToken);
        if (shops > 0)
            return Conflict(new { error = $"มีร้านใช้แพ็กเกจนี้อยู่ {shops} ร้าน ลบไม่ได้ — ปิดใช้งานแพ็กเกจแทน" });
        var pendingRenewals = await platformDb.RenewalRequests
            .CountAsync(x => x.PlanId == id && x.Status == "Pending", cancellationToken);
        if (pendingRenewals > 0)
            return Conflict(new { error = $"มีคำขอต่ออายุที่รอยืนยันใช้แพ็กเกจนี้อยู่ {pendingRenewals} รายการ ลบไม่ได้จนกว่าจะยืนยันหรือปฏิเสธคำขอ" });
        platformDb.Plans.Remove(plan);
        await platformDb.SaveChangesAsync(cancellationToken);
        return NoContent();
    }

    /// <summary>
    /// The shop's current usage against plan limits: active branches, active users and today's bills
    /// (Bangkok day). Reads the shop's own database, so suspended shops get 404.
    /// </summary>
    [HttpGet("tenants/{tenantId:guid}/usage")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<ActionResult<SubscriptionUsage>> GetUsage(Guid tenantId, CancellationToken cancellationToken)
    {
        await using var tenantDb = await OpenTenantDbAsync(tenantId, cancellationToken);
        if (tenantDb is null) return NotFound(new { error = "ไม่พบร้านนี้ หรือร้านถูกปิดใช้งาน" });
        var (start, end) = PlanLimits.BusinessDay(DateTimeOffset.UtcNow);
        return Ok(new SubscriptionUsage(
            await tenantDb.Branches.CountAsync(x => x.IsActive, cancellationToken),
            await tenantDb.Users.CountAsync(x => x.IsActive, cancellationToken),
            await tenantDb.Sales.CountAsync(x => x.CreatedAt >= start && x.CreatedAt < end, cancellationToken)));
    }

    [HttpGet("tenants/{tenantId:guid}/subscription")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<ActionResult<TenantSubscriptionResponse>> GetSubscription(Guid tenantId, CancellationToken cancellationToken)
    {
        var subscription = await platformDb.Subscriptions.AsNoTracking()
            .Where(x => x.TenantId == tenantId)
            .Join(platformDb.Plans.AsNoTracking(), x => x.PlanId, p => p.Id,
                (x, plan) => new TenantSubscriptionResponse(x.TenantId, plan.Id, plan.Code, plan.Name,
                    plan.Price, x.StartsAt, x.EndsAt, x.Status))
            .SingleOrDefaultAsync(cancellationToken);
        return subscription is null ? NotFound() : Ok(subscription);
    }

    [HttpPut("tenants/{tenantId:guid}/subscription")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<IActionResult> AssignSubscription(Guid tenantId, AssignSubscriptionRequest request,
        CancellationToken cancellationToken)
    {
        if (request.EndsAt.HasValue && request.EndsAt.Value <= request.StartsAt)
            return BadRequest(new { error = "วันสิ้นสุดต้องอยู่หลังวันเริ่มต้น" });
        if (request.Status is not ("Active" or "Cancelled"))
            return BadRequest(new { error = "สถานะต้องเป็นใช้งานอยู่หรือยกเลิก" });
        if (!await platformDb.Tenants.AnyAsync(x => x.Id == tenantId, cancellationToken))
            return NotFound(new { error = "ไม่พบร้าน" });
        var subscription = await platformDb.Subscriptions.FindAsync([tenantId], cancellationToken);
        var keepsCurrentPlan = subscription?.PlanId == request.PlanId;
        var plan = await platformDb.Plans.SingleOrDefaultAsync(
            x => x.Id == request.PlanId && (x.IsActive || keepsCurrentPlan), cancellationToken);
        if (plan is null)
            return BadRequest(new { error = "ไม่พบแพ็กเกจนี้ หรือแพ็กเกจถูกปิดใช้งาน" });

        if (subscription is null)
        {
            subscription = new TenantSubscription { TenantId = tenantId };
            platformDb.Subscriptions.Add(subscription);
        }
        subscription.PlanId = plan.Id;
        subscription.StartsAt = request.StartsAt.ToUniversalTime();
        subscription.EndsAt = request.EndsAt?.ToUniversalTime();
        subscription.Status = request.Status;
        await platformDb.SaveChangesAsync(cancellationToken);
        return Ok(new TenantSubscriptionResponse(tenantId, plan.Id, plan.Code, plan.Name,
            plan.Price, subscription.StartsAt, subscription.EndsAt, subscription.Status));
    }

    [HttpGet("tenants/{tenantId:guid}/users")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<ActionResult<IReadOnlyList<TenantUserResponse>>> ListTenantUsers(Guid tenantId,
        CancellationToken cancellationToken)
    {
        await using var tenantDb = await OpenTenantDbAsync(tenantId, cancellationToken);
        if (tenantDb is null) return NotFound(new { error = "ไม่พบร้านนี้ หรือร้านถูกปิดใช้งาน" });
        var users = await tenantDb.Users.AsNoTracking().OrderBy(x => x.Email)
            .Select(x => new TenantUserResponse(x.Id, x.Email, x.Role, x.IsActive, x.FullName, x.PhoneNumber))
            .ToListAsync(cancellationToken);
        return Ok(users);
    }

    [HttpPost("tenants/{tenantId:guid}/users")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<IActionResult> CreateTenantUser(Guid tenantId, CreateTenantUserRequest request,
        CancellationToken cancellationToken)
    {
        if (request.Role is not ("Manager" or "Staff"))
            return BadRequest(new { error = "บทบาทต้องเป็นผู้จัดการหรือพนักงาน (บัญชีเจ้าของร้านสร้างพร้อมกับร้าน)" });
        await using var tenantDb = await OpenTenantDbAsync(tenantId, cancellationToken);
        if (tenantDb is null) return NotFound(new { error = "ไม่พบร้านนี้ หรือร้านถูกปิดใช้งาน" });
        var email = request.Email.Trim().ToLowerInvariant();
        if (await tenantDb.Users.AnyAsync(x => x.Email == email, cancellationToken))
            return Conflict(new { error = "อีเมลนี้ถูกใช้ในร้านนี้แล้ว" });
        var user = new TenantUser
        {
            Email = email,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.Password),
            Role = request.Role
        };
        tenantDb.Users.Add(user);
        await tenantDb.SaveChangesAsync(cancellationToken);
        return Created($"/api/platform/tenants/{tenantId}/users/{user.Id}",
            new TenantUserResponse(user.Id, user.Email, user.Role, user.IsActive, user.FullName, user.PhoneNumber));
    }

    [HttpPut("tenants/{tenantId:guid}/users/{userId:guid}")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<IActionResult> UpdateTenantUser(Guid tenantId, Guid userId,
        UpdateTenantUserRequest request, CancellationToken cancellationToken)
    {
        await using var tenantDb = await OpenTenantDbAsync(tenantId, cancellationToken);
        if (tenantDb is null) return NotFound(new { error = "ไม่พบร้านนี้ หรือร้านถูกปิดใช้งาน" });
        var user = await tenantDb.Users.FindAsync([userId], cancellationToken);
        if (user is null) return NotFound(new { error = "ไม่พบผู้ใช้" });
        if ((user.Role == "Owner" && request.Role != "Owner") ||
            (user.Role != "Owner" && request.Role is not ("Manager" or "Staff")))
            return BadRequest(new { error = "เปลี่ยนบทบาทเจ้าของร้านไม่ได้ และผู้ใช้อื่นเป็นได้เฉพาะผู้จัดการหรือพนักงาน" });

        var email = request.Email.Trim().ToLowerInvariant();
        if (await tenantDb.Users.AnyAsync(x => x.Id != userId && x.Email == email, cancellationToken))
            return Conflict(new { error = "อีเมลนี้ถูกใช้ในร้านนี้แล้ว" });
        var credentialsChanged = user.Email != email || user.Role != request.Role ||
                                 !string.IsNullOrWhiteSpace(request.Password);
        user.Email = email;
        if (!string.IsNullOrWhiteSpace(request.Password))
            user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.Password);
        user.Role = request.Role;
        if (credentialsChanged) user.SessionVersion++;
        await tenantDb.SaveChangesAsync(cancellationToken);
        return Ok(new TenantUserResponse(user.Id, user.Email, user.Role, user.IsActive, user.FullName, user.PhoneNumber));
    }

    [HttpPatch("tenants/{tenantId:guid}/users/{userId:guid}/active")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<IActionResult> SetTenantUserActive(Guid tenantId, Guid userId,
        SetTenantUserActiveRequest request, CancellationToken cancellationToken)
    {
        await using var tenantDb = await OpenTenantDbAsync(tenantId, cancellationToken);
        if (tenantDb is null) return NotFound(new { error = "ไม่พบร้านนี้ หรือร้านถูกปิดใช้งาน" });
        var user = await tenantDb.Users.FindAsync([userId], cancellationToken);
        if (user is null) return NotFound(new { error = "ไม่พบผู้ใช้" });
        if (user.Role == "Owner" && !request.IsActive)
            return Conflict(new { error = "ปิดใช้งานบัญชีเจ้าของร้านจากหน้านี้ไม่ได้" });
        if (user.IsActive != request.IsActive)
        {
            user.IsActive = request.IsActive;
            user.SessionVersion++;
        }
        await tenantDb.SaveChangesAsync(cancellationToken);
        return NoContent();
    }

    [HttpGet("tenants/{tenantId:guid}/membership-tiers")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<ActionResult<IReadOnlyList<MembershipTierResponse>>> ListMembershipTiers(Guid tenantId,
        CancellationToken cancellationToken)
    {
        await using var tenantDb = await OpenTenantDbAsync(tenantId, cancellationToken);
        if (tenantDb is null) return NotFound(new { error = "ไม่พบร้านนี้ หรือร้านถูกปิดใช้งาน" });
        var tiers = await tenantDb.MembershipTiers.AsNoTracking().OrderBy(x => x.Name)
            .Select(x => new MembershipTierResponse(x.Id, x.Name, x.PointsPer100Baht, x.BahtPerPoint, x.IsActive))
            .ToListAsync(cancellationToken);
        return Ok(tiers);
    }

    [HttpPost("tenants/{tenantId:guid}/membership-tiers")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<IActionResult> CreateMembershipTier(Guid tenantId, MembershipTierRequest request,
        CancellationToken cancellationToken)
    {
        await using var tenantDb = await OpenTenantDbAsync(tenantId, cancellationToken);
        if (tenantDb is null) return NotFound(new { error = "ไม่พบร้านนี้ หรือร้านถูกปิดใช้งาน" });
        var tier = new MembershipTier
        {
            Name = request.Name.Trim(), PointsPer100Baht = request.PointsPer100Baht,
            BahtPerPoint = request.BahtPerPoint, IsActive = request.IsActive
        };
        tenantDb.MembershipTiers.Add(tier);
        await tenantDb.SaveChangesAsync(cancellationToken);
        return Created($"/api/platform/tenants/{tenantId}/membership-tiers/{tier.Id}",
            new MembershipTierResponse(tier.Id, tier.Name, tier.PointsPer100Baht, tier.BahtPerPoint, tier.IsActive));
    }

    [HttpPut("tenants/{tenantId:guid}/membership-tiers/{tierId:guid}")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<IActionResult> UpdateMembershipTier(Guid tenantId, Guid tierId, MembershipTierRequest request,
        CancellationToken cancellationToken)
    {
        await using var tenantDb = await OpenTenantDbAsync(tenantId, cancellationToken);
        if (tenantDb is null) return NotFound(new { error = "ไม่พบร้านนี้ หรือร้านถูกปิดใช้งาน" });
        var tier = await tenantDb.MembershipTiers.FindAsync([tierId], cancellationToken);
        if (tier is null) return NotFound(new { error = "ไม่พบระดับสมาชิก" });
        tier.Name = request.Name.Trim();
        tier.PointsPer100Baht = request.PointsPer100Baht;
        tier.BahtPerPoint = request.BahtPerPoint;
        tier.IsActive = request.IsActive;
        await tenantDb.SaveChangesAsync(cancellationToken);
        return Ok(new MembershipTierResponse(tier.Id, tier.Name, tier.PointsPer100Baht,
            tier.BahtPerPoint, tier.IsActive));
    }

    [HttpGet("tenants/{tenantId:guid}/commission-options")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<ActionResult<PlatformCommissionOptionsResponse>> GetCommissionOptions(Guid tenantId,
        CancellationToken cancellationToken)
    {
        await using var tenantDb = await OpenTenantDbAsync(tenantId, cancellationToken);
        if (tenantDb is null) return NotFound(new { error = "ไม่พบร้านนี้ หรือร้านถูกปิดใช้งาน" });
        var branches = await tenantDb.Branches.AsNoTracking().Where(x => x.IsActive)
            .OrderBy(x => x.Name).Select(x => new CommissionOption(x.Id, x.Name)).ToListAsync(cancellationToken);
        var services = await tenantDb.Services.AsNoTracking().Where(x => x.IsActive)
            .OrderBy(x => x.Name).Select(x => new CommissionOption(x.Id, x.Name)).ToListAsync(cancellationToken);
        var staff = await tenantDb.Staff.AsNoTracking().Where(x => x.IsActive)
            .OrderBy(x => x.Name).Select(x => new CommissionOption(x.Id, x.Name, x.BranchId)).ToListAsync(cancellationToken);
        return Ok(new PlatformCommissionOptionsResponse(branches, services, staff));
    }

    [HttpGet("tenants/{tenantId:guid}/commission-rules")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<ActionResult<IReadOnlyList<CommissionRuleResponse>>> ListTenantCommissionRules(Guid tenantId,
        CancellationToken cancellationToken)
    {
        await using var tenantDb = await OpenTenantDbAsync(tenantId, cancellationToken);
        if (tenantDb is null) return NotFound(new { error = "ไม่พบร้านนี้ หรือร้านถูกปิดใช้งาน" });
        var rules = await tenantDb.CommissionRules.AsNoTracking().OrderByDescending(x => x.Priority).ThenBy(x => x.Name)
            .Select(x => new CommissionRuleResponse(x.Id, x.Name, x.BranchId, x.ServiceId, x.StaffId,
                x.CalculationType, x.Value, x.Priority, x.IsActive))
            .ToListAsync(cancellationToken);
        return Ok(rules);
    }

    [HttpPost("tenants/{tenantId:guid}/commission-rules")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<IActionResult> CreateTenantCommissionRule(Guid tenantId, CommissionRuleRequest request,
        CancellationToken cancellationToken)
    {
        await using var tenantDb = await OpenTenantDbAsync(tenantId, cancellationToken);
        if (tenantDb is null) return NotFound(new { error = "ไม่พบร้านนี้ หรือร้านถูกปิดใช้งาน" });
        var validation = await CommissionRuleManagement.ValidateAsync(tenantDb, request, cancellationToken);
        if (validation is not null) return BadRequest(new { error = validation });
        var rule = new CommissionRule();
        CommissionRuleManagement.Apply(rule, request);
        tenantDb.CommissionRules.Add(rule);
        await tenantDb.SaveChangesAsync(cancellationToken);
        return Created($"/api/platform/tenants/{tenantId}/commission-rules/{rule.Id}",
            CommissionRuleManagement.ToResponse(rule));
    }

    [HttpPut("tenants/{tenantId:guid}/commission-rules/{ruleId:guid}")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<IActionResult> UpdateTenantCommissionRule(Guid tenantId, Guid ruleId,
        CommissionRuleRequest request, CancellationToken cancellationToken)
    {
        await using var tenantDb = await OpenTenantDbAsync(tenantId, cancellationToken);
        if (tenantDb is null) return NotFound(new { error = "ไม่พบร้านนี้ หรือร้านถูกปิดใช้งาน" });
        var rule = await tenantDb.CommissionRules.FindAsync([ruleId], cancellationToken);
        if (rule is null) return NotFound(new { error = "ไม่พบกฎค่าคอมมิชชัน" });
        var validation = await CommissionRuleManagement.ValidateAsync(tenantDb, request, cancellationToken, rule);
        if (validation is not null) return BadRequest(new { error = validation });
        CommissionRuleManagement.Apply(rule, request);
        await tenantDb.SaveChangesAsync(cancellationToken);
        return Ok(CommissionRuleManagement.ToResponse(rule));
    }

    [HttpDelete("tenants/{tenantId:guid}/commission-rules/{ruleId:guid}")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<IActionResult> DeleteTenantCommissionRule(Guid tenantId, Guid ruleId,
        CancellationToken cancellationToken)
    {
        await using var tenantDb = await OpenTenantDbAsync(tenantId, cancellationToken);
        if (tenantDb is null) return NotFound(new { error = "ไม่พบร้านนี้ หรือร้านถูกปิดใช้งาน" });
        var rule = await tenantDb.CommissionRules.FindAsync([ruleId], cancellationToken);
        if (rule is null) return NotFound(new { error = "ไม่พบกฎค่าคอมมิชชัน" });
        tenantDb.CommissionRules.Remove(rule);
        await tenantDb.SaveChangesAsync(cancellationToken);
        return NoContent();
    }

    private async Task<TenantDbContext?> OpenTenantDbAsync(Guid tenantId, CancellationToken cancellationToken)
    {
        var databaseName = await platformDb.Tenants.AsNoTracking()
            .Where(x => x.Id == tenantId && x.IsActive)
            .Select(x => x.DatabaseName)
            .SingleOrDefaultAsync(cancellationToken);
        if (databaseName is null) return null;
        var options = new DbContextOptionsBuilder<TenantDbContext>()
            .UseNpgsql(tenantDatabase.ConnectionString(databaseName)).Options;
        return new TenantDbContext(options);
    }

    /// <summary>Same shape as one row of <see cref="ListTenants"/>, so the client can swap it in place.</summary>
    private async Task<TenantResponse> ToResponseAsync(PlatformTenant tenant, CancellationToken cancellationToken)
    {
        var subscription = await platformDb.Subscriptions.AsNoTracking()
            .SingleOrDefaultAsync(x => x.TenantId == tenant.Id, cancellationToken);
        var planName = subscription is null
            ? null
            : await platformDb.Plans.AsNoTracking().Where(x => x.Id == subscription.PlanId)
                .Select(x => x.Name).SingleOrDefaultAsync(cancellationToken);
        return new TenantResponse(tenant.Id, tenant.Name, tenant.Slug, tenant.IsActive, planName,
            subscription?.Status, subscription?.StartsAt, subscription?.EndsAt, subscription?.PlanId);
    }

    private static bool IsValidPlanCode(string code) =>
        !string.IsNullOrWhiteSpace(code) && code.Length <= 32 &&
        code.All(character => character is >= 'A' and <= 'Z' or >= '0' and <= '9' or '-');

    private static PlatformPlanResponse ToResponse(PlatformPlan plan) =>
        new(plan.Id, plan.Code, plan.Name, plan.Description, plan.Price, plan.BillingCycleMonths,
            plan.MaxBranches, plan.MaxUsers, plan.MaxBillsPerDay, plan.IsActive);
}

public sealed class PlatformCredential { }
public sealed record PlatformLoginRequest([Required] string Username, [Required] string Password);
public sealed record CreateTenantRequest([Required, StringLength(160, MinimumLength = 2)] string Name,
    [Required, StringLength(63)] string Slug, [Required, EmailAddress, StringLength(254)] string OwnerEmail,
    [Required, MinLength(12)] string OwnerPassword, Guid PlanId, DateTimeOffset StartsAt, DateTimeOffset? EndsAt = null);
/// <summary>Plan/subscription fields are null for a shop that has never been given a subscription.</summary>
public sealed record TenantResponse(Guid Id, string Name, string Slug, bool IsActive, string? PlanName = null,
    string? SubscriptionStatus = null, DateTimeOffset? SubscriptionStartsAt = null,
    DateTimeOffset? SubscriptionEndsAt = null, Guid? PlanId = null);
public sealed record SetTenantActiveRequest(bool IsActive);
public sealed record UpdateTenantRequest([Required, StringLength(160, MinimumLength = 2)] string Name);
public sealed record TokenResponse(string AccessToken);
public sealed record PlatformPlanRequest([Required, StringLength(32, MinimumLength = 1)] string Code,
    [Required, StringLength(120, MinimumLength = 1)] string Name, [StringLength(1000)] string? Description,
    [Range(typeof(decimal), "0", "99999999.99")] decimal Price,
    [Range(1, 36)] int BillingCycleMonths = 1,
    [Range(1, 100000)] int? MaxBranches = null,
    [Range(1, 100000)] int? MaxUsers = null,
    [Range(1, 1000000)] int? MaxBillsPerDay = null,
    bool IsActive = true);
/// <param name="Price">Price of one billing cycle of <paramref name="BillingCycleMonths"/> months.</param>
/// <param name="MaxBranches">Null = unlimited, as for the other limits.</param>
public sealed record PlatformPlanResponse(Guid Id, string Code, string Name, string? Description,
    decimal Price, int BillingCycleMonths, int? MaxBranches, int? MaxUsers, int? MaxBillsPerDay, bool IsActive);
public sealed record AssignSubscriptionRequest(Guid PlanId, DateTimeOffset StartsAt, DateTimeOffset? EndsAt,
    [Required] string Status = "Active");
public sealed record TenantSubscriptionResponse(Guid TenantId, Guid PlanId, string PlanCode, string PlanName,
    decimal Price, DateTimeOffset StartsAt, DateTimeOffset? EndsAt, string Status);
public sealed record SetTenantUserActiveRequest(bool IsActive);
/// <summary>BranchId is set for staff options so the admin form can offer only the chosen branch's staff.</summary>
public sealed record CommissionOption(Guid Id, string Name, Guid? BranchId = null);
public sealed record PlatformCommissionOptionsResponse(IReadOnlyList<CommissionOption> Branches,
    IReadOnlyList<CommissionOption> Services, IReadOnlyList<CommissionOption> Staff);
