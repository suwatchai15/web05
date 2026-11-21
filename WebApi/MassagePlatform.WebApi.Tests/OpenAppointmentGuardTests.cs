using System.Security.Claims;
using System.Text.Json;
using MassagePlatform.WebApi.Controllers;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Security;
using MassagePlatform.WebApi.Services;
using MassagePlatform.WebApi.Tenancy;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace MassagePlatform.WebApi.Tests;

/// <summary>
/// Controller-level rules that keep bookings payable and shops reachable: no stranding open appointments, room
/// name clashes as 409s, payment of stuck appointments, schedule changes, branch/service toggles, password
/// change and the expired-subscription allowlist. Uses EF InMemory like <see cref="PlanLimitsEnforcementTests"/>.
/// </summary>
public sealed class OpenAppointmentGuardTests : IDisposable
{
    private readonly Guid tenantId = Guid.NewGuid();
    private readonly PlatformDbContext platformDb;
    private readonly TenantDbContext db;
    private readonly TenantScope scope = new();
    private readonly Branch branch = new() { Name = "สาขาหลัก", TimeZone = "Asia/Bangkok" };
    private readonly StaffMember staff;
    private readonly Room room;
    private readonly MassageService service = new() { Name = "นวดไทย", DurationMinutes = 60, Price = 300 };
    private readonly Customer customer = new() { Name = "ลูกค้า" };

    public OpenAppointmentGuardTests()
    {
        var name = Guid.NewGuid().ToString();
        platformDb = new PlatformDbContext(new DbContextOptionsBuilder<PlatformDbContext>()
            .UseInMemoryDatabase($"platform-{name}").Options);
        db = new TenantDbContext(new DbContextOptionsBuilder<TenantDbContext>()
            .UseInMemoryDatabase($"tenant-{name}")
            .ConfigureWarnings(x => x.Ignore(InMemoryEventId.TransactionIgnoredWarning)).Options);
        scope.Set(tenantId, "tenant_test");
        staff = new StaffMember { Name = "หมอนวด", BranchId = branch.Id };
        room = new Room { Name = "ห้อง 1", BranchId = branch.Id };
        db.AddRange(branch, staff, room, service, customer, new TenantTaxSettings());
        db.SaveChanges();
    }

    public void Dispose()
    {
        platformDb.Dispose();
        db.Dispose();
    }

    private PlanLimits Limits => new(platformDb, db, scope);

    private Appointment AddAppointment(string status = "Scheduled", DateTimeOffset? startsAt = null, Guid? paidSaleId = null)
    {
        var start = startsAt ?? DateTimeOffset.UtcNow.AddDays(1);
        var appointment = new Appointment
        {
            BranchId = branch.Id, ServiceId = service.Id, StaffId = staff.Id, CustomerId = customer.Id,
            RoomId = room.Id, StartsAt = start, EndsAt = start.AddHours(1), Status = status, PaidSaleId = paidSaleId
        };
        db.Appointments.Add(appointment);
        db.SaveChanges();
        return appointment;
    }

    private static string ErrorOf(IActionResult result) =>
        JsonSerializer.SerializeToElement(Assert.IsAssignableFrom<ObjectResult>(result).Value).GetProperty("error").GetString()!;

    private static ControllerContext SignedInAs(string role, Guid? userId = null) => new()
    {
        HttpContext = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(new ClaimsIdentity(
                [new Claim(ClaimTypes.NameIdentifier, (userId ?? Guid.NewGuid()).ToString()), new Claim(ClaimTypes.Role, role)], "test"))
        }
    };

    // --- #2 stranding open appointments ---

    [Fact]
    public async Task Staff_with_open_appointments_cannot_be_deactivated_deleted_or_moved()
    {
        AddAppointment();
        AddAppointment("Completed"); // completed but not paid is still open
        var otherBranch = new Branch { Name = "สาขาสอง" };
        db.Branches.Add(otherBranch);
        await db.SaveChangesAsync();
        var controller = new StaffController(db);

        var deactivate = await controller.SetActive(staff.Id, new SetStaffActiveRequest(false), CancellationToken.None);
        var delete = await controller.Delete(staff.Id, CancellationToken.None);
        var move = await controller.Update(staff.Id, new StaffRequest(otherBranch.Id, staff.Name, null), CancellationToken.None);

        Assert.Contains("2 รายการ", ErrorOf(Assert.IsType<ConflictObjectResult>(deactivate)));
        Assert.IsType<ConflictObjectResult>(delete);
        Assert.IsType<ConflictObjectResult>(move);
        Assert.True((await db.Staff.FindAsync(staff.Id))!.IsActive);
    }

    [Fact]
    public async Task Paid_and_cancelled_appointments_do_not_block_deactivation()
    {
        AddAppointment("Completed", paidSaleId: Guid.NewGuid());
        AddAppointment("Cancelled");

        Assert.IsType<NoContentResult>(await new StaffController(db).Delete(staff.Id, CancellationToken.None));
        Assert.IsType<NoContentResult>(await new RoomsController(db).Delete(room.Id, CancellationToken.None));
        Assert.IsType<NoContentResult>(await new ServicesController(db).SetActive(service.Id,
            new SetServiceActiveRequest(false), CancellationToken.None));
    }

    [Fact]
    public async Task Rooms_and_services_with_open_appointments_are_protected()
    {
        AddAppointment("InProgress");

        Assert.Contains("ห้องนี้", ErrorOf(await new RoomsController(db).Delete(room.Id, CancellationToken.None)));
        var services = new ServicesController(db);
        Assert.Contains("1 รายการ", ErrorOf(await services.SetActive(service.Id, new SetServiceActiveRequest(false), CancellationToken.None)));
        Assert.IsType<ConflictObjectResult>(await services.Delete(service.Id, CancellationToken.None));
    }

    // --- #5 room names ---

    [Fact]
    public async Task Creating_a_room_with_a_deleted_rooms_name_reactivates_it()
    {
        room.IsActive = false;
        await db.SaveChangesAsync();
        var controller = new RoomsController(db);

        var result = await controller.Create(new RoomRequest(branch.Id, " ห้อง 1 "), CancellationToken.None);

        Assert.Same(room, Assert.IsType<OkObjectResult>(result).Value);
        Assert.True(room.IsActive);
        Assert.Equal(1, await db.Rooms.CountAsync());
    }

    [Fact]
    public async Task Duplicate_room_names_are_a_conflict_on_create_and_rename()
    {
        var other = new Room { Name = "ห้อง 2", BranchId = branch.Id };
        db.Rooms.Add(other);
        await db.SaveChangesAsync();
        var controller = new RoomsController(db);

        var create = await controller.Create(new RoomRequest(branch.Id, "ห้อง 1"), CancellationToken.None);
        var rename = await controller.Update(other.Id, new RoomRequest(branch.Id, "ห้อง 1"), CancellationToken.None);

        Assert.Equal("มีห้องชื่อนี้ในสาขานี้แล้ว", ErrorOf(Assert.IsType<ConflictObjectResult>(create)));
        Assert.Equal("มีห้องชื่อนี้ในสาขานี้แล้ว", ErrorOf(Assert.IsType<ConflictObjectResult>(rename)));
    }

    // --- #3 paying linked appointments ---

    private CreateSaleRequest SaleFor(Appointment appointment) => new(branch.Id, customer.Id, appointment.StaffId,
        appointment.RoomId, "Cash", [new SaleItemRequest(service.Id, 1)], appointment.Id);

    [Fact]
    public async Task An_appointment_is_payable_after_its_therapist_and_room_were_switched_off()
    {
        var appointment = AddAppointment("InProgress");
        staff.IsActive = false;
        room.IsActive = false;
        await db.SaveChangesAsync();
        var controller = new SalesController(db, Limits) { ControllerContext = SignedInAs("Staff") };

        var result = await controller.Create(SaleFor(appointment), CancellationToken.None);

        Assert.IsType<CreatedAtActionResult>(result);
        Assert.NotNull((await db.Appointments.FindAsync(appointment.Id))!.PaidSaleId);
    }

    [Fact]
    public async Task A_walk_in_still_needs_an_active_therapist()
    {
        staff.IsActive = false;
        await db.SaveChangesAsync();
        var controller = new SalesController(db, Limits) { ControllerContext = SignedInAs("Staff") };

        var result = await controller.Create(new CreateSaleRequest(branch.Id, null, staff.Id, null, "Cash",
            [new SaleItemRequest(service.Id, 1)]), CancellationToken.None);

        Assert.Contains("หมอนวด", ErrorOf(Assert.IsType<BadRequestObjectResult>(result)));
    }

    [Fact]
    public async Task Paying_a_cancelled_appointment_says_it_was_cancelled()
    {
        var appointment = AddAppointment("Cancelled");
        var controller = new SalesController(db, Limits) { ControllerContext = SignedInAs("Staff") };

        var result = await controller.Create(SaleFor(appointment), CancellationToken.None);

        Assert.Equal("คิวนัดนี้ถูกยกเลิกแล้ว", ErrorOf(Assert.IsType<ConflictObjectResult>(result)));
    }

    // --- #7 Completed -> Cancelled ---

    [Fact]
    public async Task An_unpaid_completed_appointment_can_be_cancelled_but_a_paid_one_cannot()
    {
        var unpaid = AddAppointment("Completed");
        var paid = AddAppointment("Completed", DateTimeOffset.UtcNow.AddDays(2), Guid.NewGuid());
        var controller = new AppointmentsController(db);

        Assert.IsType<OkObjectResult>(await controller.SetStatus(unpaid.Id, new AppointmentStatusRequest("Cancelled"), CancellationToken.None));
        Assert.Equal("Cancelled", unpaid.Status);
        Assert.IsType<ConflictObjectResult>(await controller.SetStatus(paid.Id, new AppointmentStatusRequest("Cancelled"), CancellationToken.None));
        Assert.IsType<ConflictObjectResult>(await controller.SetStatus(unpaid.Id, new AppointmentStatusRequest("InProgress"), CancellationToken.None));
    }

    // --- #6 schedule changes ---

    /// <summary>Next Monday 10:00-11:00 Bangkok time, as UTC.</summary>
    private static DateTimeOffset NextMondayTenBangkok()
    {
        var bangkok = TimeZoneInfo.FindSystemTimeZoneById("Asia/Bangkok");
        var today = TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, bangkok).Date;
        var monday = today.AddDays(((int)DayOfWeek.Monday - (int)today.DayOfWeek + 7) % 7 + 7);
        return new DateTimeOffset(monday.AddHours(10), TimeSpan.FromHours(7)).ToUniversalTime();
    }

    private void WorkMondays()
    {
        db.WeeklyScheduleShifts.Add(new WeeklyScheduleShift
        {
            StaffId = staff.Id, DayOfWeek = 1, StartTime = new TimeOnly(9, 0), EndTime = new TimeOnly(18, 0)
        });
        db.SaveChanges();
    }

    [Fact]
    public async Task A_weekly_schedule_that_strands_bookings_is_refused()
    {
        WorkMondays();
        var startsAt = NextMondayTenBangkok();
        AddAppointment(startsAt: startsAt);
        var controller = new StaffScheduleController(db);

        var afternoonsOnly = await controller.PutWeekly(staff.Id, new WeeklyScheduleRequest(
            [new WeeklyScheduleDayRequest(1, [new ScheduleShiftRequest("13:00", "18:00")])]), CancellationToken.None);
        var stillCovered = await controller.PutWeekly(staff.Id, new WeeklyScheduleRequest(
            [new WeeklyScheduleDayRequest(1, [new ScheduleShiftRequest("10:00", "12:00")])]), CancellationToken.None);

        var error = ErrorOf(Assert.IsType<ConflictObjectResult>(afternoonsOnly));
        Assert.Contains("1 รายการ", error);
        Assert.Contains(TimeZoneInfo.ConvertTime(startsAt, TimeZoneInfo.FindSystemTimeZoneById("Asia/Bangkok"))
            .ToString("dd/MM/yyyy HH:mm", System.Globalization.CultureInfo.InvariantCulture), error);
        Assert.IsType<OkObjectResult>(stillCovered);
    }

    [Fact]
    public async Task A_day_off_over_a_booking_is_refused()
    {
        WorkMondays();
        var startsAt = NextMondayTenBangkok();
        AddAppointment(startsAt: startsAt);
        var date = DateOnly.FromDateTime(startsAt.ToOffset(TimeSpan.FromHours(7)).DateTime).ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);

        var result = await new StaffScheduleController(db).CreateException(staff.Id,
            new ScheduleExceptionRequest(date, true, null), CancellationToken.None);

        Assert.IsType<ConflictObjectResult>(result);
        Assert.Empty(db.StaffScheduleExceptions);
    }

    // --- #6 / #8 branches ---

    [Fact]
    public async Task Branch_time_zone_cannot_change_with_upcoming_appointments()
    {
        AddAppointment();
        var controller = new BranchesController(db, Limits);

        var result = await controller.Update(branch.Id, new BranchRequest(branch.Name, null, "UTC"), CancellationToken.None);

        Assert.IsType<ConflictObjectResult>(result);
        Assert.Equal("Asia/Bangkok", branch.TimeZone);
    }

    [Fact]
    public async Task The_last_active_branch_or_one_with_open_appointments_cannot_be_switched_off()
    {
        var controller = new BranchesController(db, Limits);
        Assert.Contains("อย่างน้อย 1 สาขา",
            ErrorOf(await controller.SetActive(branch.Id, new SetBranchActiveRequest(false), CancellationToken.None)));

        db.Branches.Add(new Branch { Name = "สาขาสอง" });
        AddAppointment();
        Assert.Contains("1 รายการ",
            ErrorOf(await controller.SetActive(branch.Id, new SetBranchActiveRequest(false), CancellationToken.None)));
        Assert.True(branch.IsActive);
    }

    [Fact]
    public async Task The_last_active_branch_cannot_be_deleted()
    {
        var controller = new BranchesController(db, Limits);
        Assert.Equal("ต้องมีสาขาที่เปิดใช้งานอย่างน้อย 1 สาขา",
            ErrorOf(Assert.IsType<ConflictObjectResult>(await controller.Delete(branch.Id, CancellationToken.None))));

        var closed = new Branch { Name = "ปิดแล้ว", IsActive = false };
        db.Branches.Add(closed);
        await db.SaveChangesAsync();
        Assert.IsType<ConflictObjectResult>(await controller.Delete(branch.Id, CancellationToken.None));
        Assert.IsType<NoContentResult>(await controller.Delete(closed.Id, CancellationToken.None)); // inactive: fine
        Assert.NotNull(await db.Branches.FindAsync(branch.Id));
    }

    [Fact]
    public async Task Reactivating_a_branch_respects_the_plan_limit()
    {
        var plan = new PlatformPlan { Code = "ONE", Name = "หนึ่งสาขา", Price = 1, MaxBranches = 1 };
        platformDb.Plans.Add(plan);
        platformDb.Subscriptions.Add(new TenantSubscription { TenantId = tenantId, PlanId = plan.Id, StartsAt = DateTimeOffset.UtcNow });
        await platformDb.SaveChangesAsync();
        var closed = new Branch { Name = "ปิดแล้ว", IsActive = false };
        db.Branches.Add(closed);
        await db.SaveChangesAsync();
        var controller = new BranchesController(db, Limits);

        var result = await controller.SetActive(closed.Id, new SetBranchActiveRequest(true), CancellationToken.None);

        Assert.Contains("สูงสุด 1 สาขา", ErrorOf(Assert.IsType<BadRequestObjectResult>(result)));
        Assert.Single(await controller.List(activeOnly: true, CancellationToken.None));
        Assert.Equal(2, (await controller.List(activeOnly: false, CancellationToken.None)).Count);
    }

    // --- #4 customers ---

    [Fact]
    public async Task The_unfiltered_customer_list_is_not_cut_at_200()
    {
        db.Customers.AddRange(Enumerable.Range(0, 250).Select(i => new Customer { Name = $"C{i:D3}" }));
        await db.SaveChangesAsync();
        var controller = new CustomersController(db);

        Assert.Equal(251, (await controller.List(null, CancellationToken.None)).Count);
        Assert.Equal(200, (await controller.List("C", CancellationToken.None)).Count);
    }

    // --- #10 change password ---

    [Fact]
    public async Task Changing_the_password_checks_the_current_one_and_returns_a_fresh_token()
    {
        var user = new TenantUser
        {
            Email = "staff@shop.test", Role = "Staff", PasswordHash = BCrypt.Net.BCrypt.HashPassword("old-password-123")
        };
        db.Users.Add(user);
        await db.SaveChangesAsync();
        var tokens = new TokenService(new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Jwt:SigningKey"] = "a-test-signing-key-that-is-at-least-32-bytes-long",
            ["Jwt:Issuer"] = "test-issuer",
            ["Jwt:Audience"] = "test-audience"
        }).Build());
        var controller = new AuthController(db, scope, tokens, platformDb, null!) { ControllerContext = SignedInAs("Staff", user.Id) };

        var wrong = await controller.ChangePassword(new ChangePasswordRequest("nope", "new-password-456"), CancellationToken.None);
        var tooShort = await controller.ChangePassword(new ChangePasswordRequest("old-password-123", "short"), CancellationToken.None);
        var ok = await controller.ChangePassword(new ChangePasswordRequest("old-password-123", "new-password-456"), CancellationToken.None);

        Assert.Equal("รหัสผ่านปัจจุบันไม่ถูกต้อง", ErrorOf(Assert.IsType<BadRequestObjectResult>(wrong.Result)));
        Assert.IsType<BadRequestObjectResult>(tooShort.Result);
        var token = Assert.IsType<TokenResponse>(Assert.IsType<OkObjectResult>(ok.Result).Value);
        Assert.False(string.IsNullOrEmpty(token.AccessToken));
        Assert.Equal(1, user.SessionVersion);
        Assert.True(BCrypt.Net.BCrypt.Verify("new-password-456", user.PasswordHash));
    }

    [Fact]
    public async Task Users_page_cannot_change_your_own_password_but_can_change_others()
    {
        var manager = new TenantUser
        {
            Email = "manager@shop.test", Role = "Manager", PasswordHash = BCrypt.Net.BCrypt.HashPassword("old-password-123")
        };
        var staffUser = new TenantUser
        {
            Email = "staff@shop.test", Role = "Staff", PasswordHash = BCrypt.Net.BCrypt.HashPassword("old-password-123")
        };
        db.Users.AddRange(manager, staffUser);
        await db.SaveChangesAsync();
        var tokens = new TokenService(new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Jwt:SigningKey"] = "a-test-signing-key-that-is-at-least-32-bytes-long",
            ["Jwt:Issuer"] = "test-issuer",
            ["Jwt:Audience"] = "test-audience"
        }).Build());
        var controller = new UsersController(db, scope, tokens, Limits) { ControllerContext = SignedInAs("Manager", manager.Id) };

        var ownPassword = await controller.Update(manager.Id,
            new UpdateTenantUserRequest(manager.Email, "Manager", "new-password-456"), CancellationToken.None);
        Assert.Contains("เปลี่ยนรหัสผ่าน", ErrorOf(Assert.IsType<BadRequestObjectResult>(ownPassword)));
        Assert.True(BCrypt.Net.BCrypt.Verify("old-password-123", manager.PasswordHash));
        Assert.Equal(0, manager.SessionVersion);

        // Editing your own email without a password still works and re-issues the token.
        var ownEmail = await controller.Update(manager.Id,
            new UpdateTenantUserRequest("boss@shop.test", "Manager"), CancellationToken.None);
        var updated = Assert.IsType<UpdatedTenantUserResponse>(Assert.IsType<OkObjectResult>(ownEmail).Value);
        Assert.Equal("boss@shop.test", updated.Email);
        Assert.False(string.IsNullOrEmpty(updated.AccessToken));

        var otherPassword = await controller.Update(staffUser.Id,
            new UpdateTenantUserRequest(staffUser.Email, "Staff", "new-password-456"), CancellationToken.None);
        Assert.IsType<OkObjectResult>(otherPassword);
        Assert.True(BCrypt.Net.BCrypt.Verify("new-password-456", staffUser.PasswordHash));
    }

    // --- #1 expired subscription ---

    private async Task<int> RunMiddlewareAsync(string path, Guid? tokenTenantId) =>
        (await RunMiddlewareWithBodyAsync(path, tokenTenantId)).Status;

    private async Task<(int Status, string Body)> RunMiddlewareWithBodyAsync(string path, Guid? tokenTenantId)
    {
        var tenant = await platformDb.Tenants.SingleOrDefaultAsync(x => x.Slug == "shop");
        if (tenant is null)
        {
            platformDb.Tenants.Add(new PlatformTenant { Id = tenantId, Slug = "shop", DatabaseName = "tenant_shop" });
            platformDb.Subscriptions.Add(new TenantSubscription
            {
                TenantId = tenantId, PlanId = Guid.NewGuid(), StartsAt = DateTimeOffset.UtcNow.AddMonths(-2),
                EndsAt = DateTimeOffset.UtcNow.AddDays(-1)
            });
            await platformDb.SaveChangesAsync();
        }
        var host = new TenantHost(new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["Tenancy:BaseDomain"] = "localhost" }).Build());
        var middleware = new TenantResolutionMiddleware(platformDb, new TenantScope(), host);
        var context = new DefaultHttpContext();
        var body = new MemoryStream();
        context.Response.Body = body;
        context.Request.Host = new HostString("shop.localhost");
        context.Request.Path = path;
        if (tokenTenantId is { } id)
            context.User = new ClaimsPrincipal(new ClaimsIdentity([new Claim("tenant_id", id.ToString())], "test"));
        var reached = false;
        await middleware.InvokeAsync(context, _ => { reached = true; return Task.CompletedTask; });
        return (reached ? 200 : context.Response.StatusCode, System.Text.Encoding.UTF8.GetString(body.ToArray()));
    }

    [Theory]
    [InlineData("/api/auth/login")]
    [InlineData("/api/auth/me")]
    [InlineData("/api/auth/handoff")]
    [InlineData("/api/subscription")]
    [InlineData("/api/subscription/renewals")]
    public async Task An_expired_shop_can_still_sign_in_and_renew(string path) =>
        Assert.Equal(200, await RunMiddlewareAsync(path, path == "/api/auth/login" ? null : tenantId));

    [Theory]
    [InlineData("/api/appointments")]
    [InlineData("/api/auth/change-password")]
    [InlineData("/api/subscriptionx")]
    public async Task An_expired_shop_is_refused_everything_else(string path) =>
        Assert.Equal(403, await RunMiddlewareAsync(path, tenantId));

    [Fact]
    public async Task Another_shops_token_is_refused_even_on_allowed_routes()
    {
        var (status, body) = await RunMiddlewareWithBodyAsync("/api/subscription", Guid.NewGuid());

        Assert.Equal(403, status);
        Assert.DoesNotContain("subscription_inactive", body); // refused by the token-tenant check, not the plan
    }
}
