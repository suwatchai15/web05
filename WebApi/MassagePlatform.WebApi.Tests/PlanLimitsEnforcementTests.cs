using System.Security.Claims;
using System.Text.Json;
using MassagePlatform.WebApi.Controllers;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Services;
using MassagePlatform.WebApi.Tenancy;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Xunit;

namespace MassagePlatform.WebApi.Tests;

/// <summary>
/// The plan limits as the shop's controllers enforce them: one more branch, user or bill than the plan allows is
/// refused with a 400 whose Thai `error` the WebClient shows as a toast. Uses EF InMemory, so no PostgreSQL needed.
/// </summary>
public sealed class PlanLimitsEnforcementTests : IDisposable
{
    private readonly Guid tenantId = Guid.NewGuid();
    private readonly PlatformDbContext platformDb;
    private readonly TenantDbContext db;
    private readonly TenantScope scope = new();

    public PlanLimitsEnforcementTests()
    {
        var name = Guid.NewGuid().ToString();
        platformDb = new PlatformDbContext(new DbContextOptionsBuilder<PlatformDbContext>()
            .UseInMemoryDatabase($"platform-{name}").Options);
        db = new TenantDbContext(new DbContextOptionsBuilder<TenantDbContext>()
            .UseInMemoryDatabase($"tenant-{name}")
            .ConfigureWarnings(x => x.Ignore(InMemoryEventId.TransactionIgnoredWarning)).Options);
        scope.Set(tenantId, "tenant_test");
    }

    public void Dispose()
    {
        platformDb.Dispose();
        db.Dispose();
    }

    private PlanLimits Limits => new(platformDb, db, scope);

    private async Task UsePlanAsync(int? maxBranches = null, int? maxUsers = null, int? maxBills = null)
    {
        var plan = new PlatformPlan
        {
            Code = "SMALL", Name = "เล็ก", Price = 100,
            MaxBranches = maxBranches, MaxUsers = maxUsers, MaxBillsPerDay = maxBills
        };
        platformDb.Plans.Add(plan);
        platformDb.Subscriptions.Add(new TenantSubscription { TenantId = tenantId, PlanId = plan.Id, StartsAt = DateTimeOffset.UtcNow });
        await platformDb.SaveChangesAsync();
    }

    private static string ErrorOf(IActionResult result)
    {
        var badRequest = Assert.IsType<BadRequestObjectResult>(result);
        return JsonSerializer.SerializeToElement(badRequest.Value).GetProperty("error").GetString()!;
    }

    private static ControllerContext SignedInAs(string role) => new()
    {
        HttpContext = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(new ClaimsIdentity(
                [new Claim(ClaimTypes.NameIdentifier, Guid.NewGuid().ToString()), new Claim(ClaimTypes.Role, role)], "test"))
        }
    };

    [Fact]
    public async Task Adding_a_branch_beyond_the_plan_is_refused()
    {
        await UsePlanAsync(maxBranches: 1);
        db.Branches.Add(new Branch { Name = "สาขาแรก" });
        await db.SaveChangesAsync();
        var controller = new BranchesController(db, Limits);

        var result = await controller.Create(new BranchRequest("สาขาสอง", null), CancellationToken.None);

        Assert.Contains("สูงสุด 1 สาขา", ErrorOf(result));
        Assert.Equal(1, await db.Branches.CountAsync());
    }

    [Fact]
    public async Task Inactive_branches_do_not_count_toward_the_limit()
    {
        await UsePlanAsync(maxBranches: 1);
        db.Branches.Add(new Branch { Name = "ปิดแล้ว", IsActive = false });
        await db.SaveChangesAsync();
        var controller = new BranchesController(db, Limits);

        var result = await controller.Create(new BranchRequest("สาขาใหม่", null), CancellationToken.None);

        Assert.IsType<CreatedResult>(result);
    }

    [Fact]
    public async Task A_shop_without_a_subscription_has_no_limits()
    {
        db.Branches.AddRange(new Branch { Name = "1" }, new Branch { Name = "2" });
        await db.SaveChangesAsync();

        Assert.Null(await Limits.BranchLimitErrorAsync(CancellationToken.None));
        Assert.Null(await Limits.UserLimitErrorAsync(CancellationToken.None));
        Assert.Null(await Limits.BillLimitErrorAsync(CancellationToken.None));
    }

    [Fact]
    public async Task Adding_a_user_beyond_the_plan_is_refused()
    {
        await UsePlanAsync(maxUsers: 1);
        db.Users.Add(new TenantUser { Email = "owner@shop.test", Role = "Owner" });
        await db.SaveChangesAsync();
        var controller = new UsersController(db, scope, null!, Limits) { ControllerContext = SignedInAs("Owner") };

        var result = await controller.Create(
            new CreateTenantUserRequest("staff@shop.test", "a-long-password", "Staff"), CancellationToken.None);

        Assert.Contains("สูงสุด 1 บัญชี", ErrorOf(result));
        Assert.Equal(1, await db.Users.CountAsync());
    }

    [Fact]
    public async Task Reactivating_a_user_beyond_the_plan_is_refused_but_deactivating_is_not()
    {
        await UsePlanAsync(maxUsers: 1);
        var active = new TenantUser { Email = "staff1@shop.test", Role = "Staff" };
        var inactive = new TenantUser { Email = "staff2@shop.test", Role = "Staff", IsActive = false };
        db.Users.AddRange(active, inactive);
        await db.SaveChangesAsync();
        var controller = new UsersController(db, scope, null!, Limits) { ControllerContext = SignedInAs("Owner") };

        var reactivate = await controller.SetActive(inactive.Id, new SetActiveRequest(true), CancellationToken.None);
        Assert.Contains("สูงสุด 1 บัญชี", ErrorOf(reactivate));
        Assert.False((await db.Users.FindAsync(inactive.Id))!.IsActive);

        var deactivate = await controller.SetActive(active.Id, new SetActiveRequest(false), CancellationToken.None);
        Assert.IsType<NoContentResult>(deactivate);
    }

    [Fact]
    public async Task Opening_a_bill_beyond_the_daily_limit_is_refused()
    {
        await UsePlanAsync(maxBills: 2);
        var branch = new Branch { Name = "สาขา", TimeZone = "Asia/Bangkok" };
        db.Branches.Add(branch);
        db.Sales.AddRange(
            new PosSale { SaleNumber = "S1", BranchId = branch.Id },
            new PosSale { SaleNumber = "S2", BranchId = branch.Id });
        await db.SaveChangesAsync();
        var controller = new SalesController(db, Limits) { ControllerContext = SignedInAs("Staff") };

        var result = await controller.Create(
            new CreateSaleRequest(branch.Id, null, null, null, "Cash", [new SaleItemRequest(Guid.NewGuid(), 1)]),
            CancellationToken.None);

        Assert.Contains("สูงสุด 2 บิลต่อวัน", ErrorOf(result));
        Assert.Equal(2, await db.Sales.CountAsync());
    }

    [Fact]
    public async Task Voided_bills_and_earlier_days_do_not_count_toward_today()
    {
        await UsePlanAsync(maxBills: 2);
        var branchId = Guid.NewGuid();
        var (todayStart, _) = PlanLimits.BusinessDay(DateTimeOffset.UtcNow);
        db.Sales.AddRange(
            new PosSale { SaleNumber = "S1", BranchId = branchId },
            new PosSale { SaleNumber = "S2", BranchId = branchId, Status = "Voided", VoidedAt = DateTimeOffset.UtcNow },
            new PosSale { SaleNumber = "S0", BranchId = branchId, CreatedAt = todayStart.AddMinutes(-1) });
        await db.SaveChangesAsync();

        Assert.Equal(1, await Limits.CountBillsTodayAsync(CancellationToken.None));
        Assert.Null(await Limits.BillLimitErrorAsync(CancellationToken.None));
    }

    [Fact]
    public async Task Status_reports_the_limits_next_to_current_usage()
    {
        await UsePlanAsync(maxBranches: 2, maxUsers: null, maxBills: 10);
        db.Branches.Add(new Branch { Name = "สาขา" });
        db.Users.AddRange(new TenantUser { Email = "a@shop.test" }, new TenantUser { Email = "b@shop.test", IsActive = false });
        db.Sales.Add(new PosSale { SaleNumber = "S1" });
        await db.SaveChangesAsync();

        var status = await Limits.StatusAsync(CancellationToken.None);

        Assert.Equal(new PlanLimitsStatus("เล็ก", 2, null, 10, 1, 1, 1), status);
    }
}
