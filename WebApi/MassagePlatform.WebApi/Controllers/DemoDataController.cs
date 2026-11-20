using System.Data;
using MassagePlatform.WebApi.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Controllers;

[ApiController, Authorize(Roles = "Owner,Manager")]
[Route("api/demo-data")]
public sealed class DemoDataController(TenantDbContext db, IHostEnvironment environment) : ControllerBase
{
    private const string SeedVersion = "massage-shop-demo-v1";
    /// <summary>Added after v1, so shops seeded before memberships existed can add just this part.</summary>
    private const string MembershipSeedVersion = "massage-shop-demo-memberships-v1";
    private static readonly string[] DemoCustomerPhones =
        ["0800000101", "0800000102", "0800000103", "0800000104", "0800000105"];
    private static readonly TimeZoneInfo BangkokTimeZone = TimeZoneInfo.FindSystemTimeZoneById("Asia/Bangkok");

    [HttpGet("status")]
    public async Task<DemoDataStatus> GetStatus(CancellationToken ct) =>
        new(environment.IsDevelopment(),
            await db.DemoSeeds.CountAsync(x => x.Version == SeedVersion || x.Version == MembershipSeedVersion, ct) == 2);

    [HttpPost]
    public async Task<IActionResult> Seed(CancellationToken ct)
    {
        if (!environment.IsDevelopment())
            return NotFound();

        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var seeded = await db.DemoSeeds
            .Where(x => x.Version == SeedVersion || x.Version == MembershipSeedVersion)
            .Select(x => x.Version).ToListAsync(ct);
        var hasShopSeed = seeded.Contains(SeedVersion);
        if (hasShopSeed && seeded.Contains(MembershipSeedVersion))
            return Ok(new DemoDataSeedResult(false, "ข้อมูลตัวอย่างถูกเพิ่มไว้แล้ว", 0, 0, 0, 0, 0, 0, 0, 0, 0));

        var now = DateTimeOffset.UtcNow;
        var shop = hasShopSeed ? null : SeedShop(now);
        var demoCustomers = shop?.Customers ?? await db.Customers
            .Where(x => x.Phone != null && DemoCustomerPhones.Contains(x.Phone))
            .ToListAsync(ct);
        if (shop is null)
        {
            // Keep memberships the shop already gave these customers by hand.
            var demoIds = demoCustomers.Select(x => x.Id).ToList();
            var alreadyMembers = await db.CustomerMemberships.Where(x => demoIds.Contains(x.CustomerId))
                .Select(x => x.CustomerId).ToListAsync(ct);
            demoCustomers = demoCustomers.Where(x => !alreadyMembers.Contains(x.Id)).ToList();
        }
        var (tiers, memberships) = SeedMemberships(demoCustomers, now);
        db.DemoSeeds.Add(new TenantDemoSeed { Version = MembershipSeedVersion, CreatedAt = now });
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);

        return Ok(new DemoDataSeedResult(true,
            shop is null ? "เพิ่มข้อมูลตัวอย่างสมาชิกเรียบร้อยแล้ว" : "เพิ่มข้อมูลตัวอย่างเรียบร้อยแล้ว",
            shop is null ? 0 : 1, shop?.Services ?? 0, shop?.Staff ?? 0, shop?.Rooms ?? 0,
            shop?.Customers.Count ?? 0, shop?.Appointments ?? 0, shop?.Sales ?? 0, tiers, memberships));
    }

    /// <summary>
    /// Membership tiers, plus memberships with an opening points balance for the demo customers (the fifth one is
    /// left without a membership so assigning a tier can be tried). Opening balances get a ledger entry so the
    /// balance matches the point history.
    /// </summary>
    private (int Tiers, int Memberships) SeedMemberships(IReadOnlyList<Customer> demoCustomers, DateTimeOffset now)
    {
        var silver = new MembershipTier { Name = "Silver (ตัวอย่าง)", PointsPer100Baht = 2, BahtPerPoint = 0.5m };
        var gold = new MembershipTier { Name = "Gold (ตัวอย่าง)", PointsPer100Baht = 3, BahtPerPoint = 0.5m };
        var platinum = new MembershipTier { Name = "Platinum (ตัวอย่าง)", PointsPer100Baht = 5, BahtPerPoint = 1 };
        var retired = new MembershipTier
        {
            Name = "สมาชิกโปรโมชันเก่า (ปิดใช้งาน)", PointsPer100Baht = 1, BahtPerPoint = 0.25m, IsActive = false
        };
        db.MembershipTiers.AddRange(silver, gold, platinum, retired);

        var plan = new (string Phone, MembershipTier Tier, int Points)[]
        {
            ("0800000101", platinum, 850),
            ("0800000102", gold, 320),
            ("0800000103", silver, 120),
            ("0800000104", silver, 0)
        };
        var memberships = 0;
        foreach (var (phone, tier, points) in plan)
        {
            var customer = demoCustomers.FirstOrDefault(x => x.Phone == phone);
            if (customer is null) continue;
            db.CustomerMemberships.Add(new CustomerMembership
            {
                CustomerId = customer.Id, TierId = tier.Id, PointsBalance = points
            });
            if (points > 0)
                db.CustomerPointEntries.Add(new CustomerPointEntry
                {
                    CustomerId = customer.Id, Points = points, Reason = "Demo opening balance", CreatedAt = now
                });
            memberships++;
        }
        return (4, memberships);
    }

    private ShopSeed SeedShop(DateTimeOffset now)
    {
        var branch = new Branch
        {
            Name = "สาขาตัวอย่าง Sabai Spa",
            Address = "123 ถนนสุขุมวิท เขตวัฒนา กรุงเทพฯ",
            TimeZone = "Asia/Bangkok"
        };
        var services = new List<MassageService>
        {
            new() { Name = "นวดไทย 60 นาที", DurationMinutes = 60, Price = 500 },
            new() { Name = "นวดไทย 90 นาที", DurationMinutes = 90, Price = 700 },
            new() { Name = "นวดอโรมาน้ำมัน 60 นาที", DurationMinutes = 60, Price = 800 },
            new() { Name = "นวดฝ่าเท้า 45 นาที", DurationMinutes = 45, Price = 400 },
            new() { Name = "สครับผิวและประคบสมุนไพร", DurationMinutes = 90, Price = 1_200 }
        };
        var staff = new List<StaffMember>
        {
            new() { BranchId = branch.Id, Name = "มะลิ ใจดี", Email = "mali.demo@example.test" },
            new() { BranchId = branch.Id, Name = "แพรว สุขใจ", Email = "praew.demo@example.test" },
            new() { BranchId = branch.Id, Name = "นิดา แสงทอง", Email = "nida.demo@example.test" }
        };
        var rooms = Enumerable.Range(1, 3)
            .Select(number => new Room { BranchId = branch.Id, Name = $"ห้องนวด {number}" })
            .ToList();
        var customers = new List<Customer>
        {
            new() { Name = "คุณอรทัย วัฒนสุข", Phone = "0800000101", Notes = "ลูกค้าตัวอย่าง" },
            new() { Name = "คุณธนพร ใจเย็น", Phone = "0800000102", Notes = "ลูกค้าตัวอย่าง" },
            new() { Name = "คุณกมลชนก สุขสบาย", Phone = "0800000103", Notes = "ลูกค้าตัวอย่าง" },
            new() { Name = "คุณพิมพ์ชนก แก้วใส", Phone = "0800000104", Notes = "ลูกค้าตัวอย่าง" },
            new() { Name = "คุณศิริพร มณี", Phone = "0800000105", Notes = "ลูกค้าตัวอย่าง" }
        };
        db.Branches.Add(branch);
        db.Services.AddRange(services);
        db.Staff.AddRange(staff);
        db.Rooms.AddRange(rooms);
        db.Customers.AddRange(customers);

        var scheduleShifts = staff.SelectMany(member =>
            Enumerable.Range(1, 7).Select(day => new WeeklyScheduleShift
            {
                StaffId = member.Id,
                DayOfWeek = day,
                StartTime = new TimeOnly(9, 0),
                EndTime = new TimeOnly(18, 0)
            })).ToList();
        db.WeeklyScheduleShifts.AddRange(scheduleShifts);

        var localNow = TimeZoneInfo.ConvertTime(now, BangkokTimeZone);
        var appointments = new List<Appointment>();
        for (var index = 0; index < staff.Count; index++)
        {
            var localStart = NextAppointmentStart(localNow.DateTime, index);
            var startsAt = TimeZoneInfo.ConvertTimeToUtc(localStart, BangkokTimeZone);
            var service = services[index];
            appointments.Add(new Appointment
            {
                BranchId = branch.Id,
                ServiceId = service.Id,
                StaffId = staff[index].Id,
                CustomerId = customers[index].Id,
                RoomId = rooms[index].Id,
                StartsAt = new DateTimeOffset(startsAt, TimeSpan.Zero),
                EndsAt = new DateTimeOffset(startsAt.AddMinutes(service.DurationMinutes), TimeSpan.Zero),
                Notes = "ข้อมูลตัวอย่างสำหรับทดสอบระบบ"
            });
        }
        var yesterday = localNow.Date.AddDays(-1).AddHours(14);
        var completedStart = TimeZoneInfo.ConvertTimeToUtc(yesterday, BangkokTimeZone);
        appointments.Add(new Appointment
        {
            BranchId = branch.Id,
            ServiceId = services[0].Id,
            StaffId = staff[0].Id,
            CustomerId = customers[3].Id,
            RoomId = rooms[0].Id,
            StartsAt = new DateTimeOffset(completedStart, TimeSpan.Zero),
            EndsAt = new DateTimeOffset(completedStart.AddMinutes(services[0].DurationMinutes), TimeSpan.Zero),
            Status = "Completed",
            Notes = "ข้อมูลตัวอย่างสำหรับทดสอบระบบ"
        });
        db.Appointments.AddRange(appointments);

        var sales = Enumerable.Range(0, 3).Select(index =>
        {
            var service = services[index];
            var sale = new PosSale
            {
                SaleNumber = $"DEMO-{now:yyMMdd}-{Guid.NewGuid():N}",
                BranchId = branch.Id,
                CustomerId = customers[index].Id,
                StaffId = staff[index].Id,
                RoomId = rooms[index].Id,
                PaymentMethod = new[] { "Cash", "BankTransfer", "Card" }[index],
                Subtotal = service.Price,
                Total = service.Price,
                CreatedAt = now.AddMinutes(-index * 45),
                Items =
                [
                    new PosSaleItem
                    {
                        ServiceId = service.Id,
                        ServiceName = service.Name,
                        Quantity = 1,
                        UnitPrice = service.Price,
                        LineTotal = service.Price
                    }
                ]
            };
            return sale;
        }).ToList();
        db.Sales.AddRange(sales);
        db.DemoSeeds.Add(new TenantDemoSeed { Version = SeedVersion, CreatedAt = now });
        return new ShopSeed(customers, services.Count, staff.Count, rooms.Count, appointments.Count, sales.Count);
    }

    private sealed record ShopSeed(List<Customer> Customers, int Services, int Staff, int Rooms, int Appointments,
        int Sales);

    private static DateTime NextAppointmentStart(DateTime localNow, int index)
    {
        var start = new DateTime(localNow.Year, localNow.Month, localNow.Day, localNow.Hour, localNow.Minute, 0);
        var remainder = start.Minute % 30;
        if (remainder != 0) start = start.AddMinutes(30 - remainder);
        if (start.TimeOfDay < TimeSpan.FromHours(9)) start = start.Date.AddHours(9);
        start = start.AddMinutes(index * 90);
        if (start.AddMinutes(90).TimeOfDay > TimeSpan.FromHours(18))
            start = start.Date.AddDays(1).AddHours(9).AddMinutes(index * 90);
        return start;
    }
}

public sealed record DemoDataStatus(bool Enabled, bool Seeded);

public sealed record DemoDataSeedResult(
    bool Created,
    string Message,
    int Branches,
    int Services,
    int Staff,
    int Rooms,
    int Customers,
    int Appointments,
    int Sales,
    int MembershipTiers,
    int Memberships);
