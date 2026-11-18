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
                new { error = "Platform admin credentials are not configured." });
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
            return BadRequest(new { error = "EndsAt must be later than StartsAt." });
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
                tenant.IsActive, plan.Name, "Active", request.StartsAt.ToUniversalTime(), request.EndsAt?.ToUniversalTime()));
        }
        catch (ArgumentException exception) { return BadRequest(new { error = exception.Message }); }
        catch (InvalidOperationException exception) { return Conflict(new { error = exception.Message }); }
        catch (DbUpdateException exception) when (exception.InnerException is PostgresException
                   { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            // Two creates with the same slug raced past the provisioner's pre-check.
            return Conflict(new { error = "A tenant with this slug already exists." });
        }
    }

    [HttpPatch("tenants/{tenantId:guid}/active")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<ActionResult<TenantResponse>> SetTenantActive(Guid tenantId, SetTenantActiveRequest request,
        CancellationToken cancellationToken)
    {
        var tenant = await platformDb.Tenants.SingleOrDefaultAsync(x => x.Id == tenantId, cancellationToken);
        if (tenant is null) return NotFound(new { error = "Tenant not found." });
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
                subscription?.Status, subscription?.StartsAt, subscription?.EndsAt);
        }).ToList();
        return Ok(tenants);
    }

    [HttpGet("plans")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<ActionResult<IReadOnlyList<PlatformPlanResponse>>> ListPlans(CancellationToken cancellationToken)
    {
        var plans = await platformDb.Plans.AsNoTracking().OrderBy(x => x.Name)
            .Select(x => new PlatformPlanResponse(x.Id, x.Code, x.Name, x.Description, x.MonthlyPrice, x.IsActive))
            .ToListAsync(cancellationToken);
        return Ok(plans);
    }

    [HttpPost("plans")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<IActionResult> CreatePlan(PlatformPlanRequest request, CancellationToken cancellationToken)
    {
        if (!IsValidPlanCode(request.Code))
            return BadRequest(new { error = "Code must contain 1-32 uppercase letters, digits, or hyphens." });
        var code = request.Code.Trim();
        if (await platformDb.Plans.AnyAsync(x => x.Code == code, cancellationToken))
            return Conflict(new { error = "A plan with this code already exists." });

        var plan = new PlatformPlan
        {
            Code = code,
            Name = request.Name.Trim(),
            Description = request.Description?.Trim(),
            MonthlyPrice = request.MonthlyPrice,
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
            return BadRequest(new { error = "Code must contain 1-32 uppercase letters, digits, or hyphens." });
        var plan = await platformDb.Plans.FindAsync([id], cancellationToken);
        if (plan is null) return NotFound();
        if (id == PlatformDbContext.TrialPlanId)
            return Conflict(new { error = "The built-in trial plan cannot be changed." });
        var code = request.Code.Trim();
        if (await platformDb.Plans.AnyAsync(x => x.Id != id && x.Code == code, cancellationToken))
            return Conflict(new { error = "A plan with this code already exists." });

        plan.Code = code;
        plan.Name = request.Name.Trim();
        plan.Description = request.Description?.Trim();
        plan.MonthlyPrice = request.MonthlyPrice;
        plan.IsActive = request.IsActive;
        await platformDb.SaveChangesAsync(cancellationToken);
        return Ok(ToResponse(plan));
    }

    [HttpGet("tenants/{tenantId:guid}/subscription")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<ActionResult<TenantSubscriptionResponse>> GetSubscription(Guid tenantId, CancellationToken cancellationToken)
    {
        var subscription = await platformDb.Subscriptions.AsNoTracking()
            .Where(x => x.TenantId == tenantId)
            .Join(platformDb.Plans.AsNoTracking(), x => x.PlanId, p => p.Id,
                (x, plan) => new TenantSubscriptionResponse(x.TenantId, plan.Id, plan.Code, plan.Name,
                    plan.MonthlyPrice, x.StartsAt, x.EndsAt, x.Status))
            .SingleOrDefaultAsync(cancellationToken);
        return subscription is null ? NotFound() : Ok(subscription);
    }

    [HttpPut("tenants/{tenantId:guid}/subscription")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<IActionResult> AssignSubscription(Guid tenantId, AssignSubscriptionRequest request,
        CancellationToken cancellationToken)
    {
        if (request.EndsAt.HasValue && request.EndsAt.Value <= request.StartsAt)
            return BadRequest(new { error = "EndsAt must be later than StartsAt." });
        if (request.Status is not ("Active" or "Cancelled"))
            return BadRequest(new { error = "Status must be Active or Cancelled." });
        if (!await platformDb.Tenants.AnyAsync(x => x.Id == tenantId, cancellationToken))
            return NotFound(new { error = "Tenant not found." });
        var plan = await platformDb.Plans.SingleOrDefaultAsync(
            x => x.Id == request.PlanId && x.IsActive, cancellationToken);
        if (plan is null)
            return BadRequest(new { error = "Active plan not found." });

        var subscription = await platformDb.Subscriptions.FindAsync([tenantId], cancellationToken);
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
            plan.MonthlyPrice, subscription.StartsAt, subscription.EndsAt, subscription.Status));
    }

    [HttpGet("tenants/{tenantId:guid}/users")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<ActionResult<IReadOnlyList<TenantUserResponse>>> ListTenantUsers(Guid tenantId,
        CancellationToken cancellationToken)
    {
        await using var tenantDb = await OpenTenantDbAsync(tenantId, cancellationToken);
        if (tenantDb is null) return NotFound(new { error = "Active tenant not found." });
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
            return BadRequest(new { error = "Role must be Manager or Staff. Owner accounts are created with the tenant." });
        await using var tenantDb = await OpenTenantDbAsync(tenantId, cancellationToken);
        if (tenantDb is null) return NotFound(new { error = "Active tenant not found." });
        var email = request.Email.Trim().ToLowerInvariant();
        if (await tenantDb.Users.AnyAsync(x => x.Email == email, cancellationToken))
            return Conflict(new { error = "Email is already in use for this tenant." });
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
        if (tenantDb is null) return NotFound(new { error = "Active tenant not found." });
        var user = await tenantDb.Users.FindAsync([userId], cancellationToken);
        if (user is null) return NotFound(new { error = "User not found." });
        if ((user.Role == "Owner" && request.Role != "Owner") ||
            (user.Role != "Owner" && request.Role is not ("Manager" or "Staff")))
            return BadRequest(new { error = "Owner roles are fixed; other users can only be Managers or Staff." });

        var email = request.Email.Trim().ToLowerInvariant();
        if (await tenantDb.Users.AnyAsync(x => x.Id != userId && x.Email == email, cancellationToken))
            return Conflict(new { error = "Email is already in use for this tenant." });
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
        if (tenantDb is null) return NotFound(new { error = "Active tenant not found." });
        var user = await tenantDb.Users.FindAsync([userId], cancellationToken);
        if (user is null) return NotFound(new { error = "User not found." });
        if (user.Role == "Owner" && !request.IsActive)
            return Conflict(new { error = "Owner accounts cannot be deactivated here." });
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
        if (tenantDb is null) return NotFound(new { error = "Active tenant not found." });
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
        if (tenantDb is null) return NotFound(new { error = "Active tenant not found." });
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
        if (tenantDb is null) return NotFound(new { error = "Active tenant not found." });
        var tier = await tenantDb.MembershipTiers.FindAsync([tierId], cancellationToken);
        if (tier is null) return NotFound(new { error = "Membership tier not found." });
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
        if (tenantDb is null) return NotFound(new { error = "Active tenant not found." });
        var branches = await tenantDb.Branches.AsNoTracking().Where(x => x.IsActive)
            .OrderBy(x => x.Name).Select(x => new CommissionOption(x.Id, x.Name)).ToListAsync(cancellationToken);
        var services = await tenantDb.Services.AsNoTracking().Where(x => x.IsActive)
            .OrderBy(x => x.Name).Select(x => new CommissionOption(x.Id, x.Name)).ToListAsync(cancellationToken);
        var staff = await tenantDb.Staff.AsNoTracking().Where(x => x.IsActive)
            .OrderBy(x => x.Name).Select(x => new CommissionOption(x.Id, x.Name)).ToListAsync(cancellationToken);
        return Ok(new PlatformCommissionOptionsResponse(branches, services, staff));
    }

    [HttpGet("tenants/{tenantId:guid}/commission-rules")]
    [Authorize(Roles = "PlatformAdmin")]
    public async Task<ActionResult<IReadOnlyList<CommissionRuleResponse>>> ListTenantCommissionRules(Guid tenantId,
        CancellationToken cancellationToken)
    {
        await using var tenantDb = await OpenTenantDbAsync(tenantId, cancellationToken);
        if (tenantDb is null) return NotFound(new { error = "Active tenant not found." });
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
        if (tenantDb is null) return NotFound(new { error = "Active tenant not found." });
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
        if (tenantDb is null) return NotFound(new { error = "Active tenant not found." });
        var rule = await tenantDb.CommissionRules.FindAsync([ruleId], cancellationToken);
        if (rule is null) return NotFound(new { error = "Commission rule not found." });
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
        if (tenantDb is null) return NotFound(new { error = "Active tenant not found." });
        var rule = await tenantDb.CommissionRules.FindAsync([ruleId], cancellationToken);
        if (rule is null) return NotFound(new { error = "Commission rule not found." });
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

    private static bool IsValidPlanCode(string code) =>
        !string.IsNullOrWhiteSpace(code) && code.Length <= 32 &&
        code.All(character => character is >= 'A' and <= 'Z' or >= '0' and <= '9' or '-');

    private static PlatformPlanResponse ToResponse(PlatformPlan plan) =>
        new(plan.Id, plan.Code, plan.Name, plan.Description, plan.MonthlyPrice, plan.IsActive);
}

public sealed class PlatformCredential { }
public sealed record PlatformLoginRequest([Required] string Username, [Required] string Password);
public sealed record CreateTenantRequest([Required, StringLength(160, MinimumLength = 2)] string Name,
    [Required, StringLength(63)] string Slug, [Required, EmailAddress, StringLength(254)] string OwnerEmail,
    [Required, MinLength(12)] string OwnerPassword, Guid PlanId, DateTimeOffset StartsAt, DateTimeOffset? EndsAt = null);
/// <summary>Plan/subscription fields are null for a shop that has never been given a subscription.</summary>
public sealed record TenantResponse(Guid Id, string Name, string Slug, bool IsActive, string? PlanName = null,
    string? SubscriptionStatus = null, DateTimeOffset? SubscriptionStartsAt = null,
    DateTimeOffset? SubscriptionEndsAt = null);
public sealed record SetTenantActiveRequest(bool IsActive);
public sealed record TokenResponse(string AccessToken);
public sealed record PlatformPlanRequest([Required, StringLength(32, MinimumLength = 1)] string Code,
    [Required, StringLength(120, MinimumLength = 1)] string Name, [StringLength(1000)] string? Description,
    [Range(typeof(decimal), "0", "99999999.99")] decimal MonthlyPrice, bool IsActive = true);
public sealed record PlatformPlanResponse(Guid Id, string Code, string Name, string? Description,
    decimal MonthlyPrice, bool IsActive);
public sealed record AssignSubscriptionRequest(Guid PlanId, DateTimeOffset StartsAt, DateTimeOffset? EndsAt,
    [Required] string Status = "Active");
public sealed record TenantSubscriptionResponse(Guid TenantId, Guid PlanId, string PlanCode, string PlanName,
    decimal MonthlyPrice, DateTimeOffset StartsAt, DateTimeOffset? EndsAt, string Status);
public sealed record SetTenantUserActiveRequest(bool IsActive);
public sealed record CommissionOption(Guid Id, string Name);
public sealed record PlatformCommissionOptionsResponse(IReadOnlyList<CommissionOption> Branches,
    IReadOnlyList<CommissionOption> Services, IReadOnlyList<CommissionOption> Staff);
