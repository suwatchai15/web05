using System.ComponentModel.DataAnnotations;
using System.Globalization;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace MassagePlatform.WebApi.Controllers;

[ApiController, Authorize(Roles = "Owner,Manager,Staff")]
[Route("api/sales")]
public sealed class SalesController(TenantDbContext db, PlanLimits planLimits) : ControllerBase
{
    private static readonly HashSet<string> PaymentMethods = ["Cash", "BankTransfer", "Card"];
    /// <summary>Serializes sale numbering, payment/void and appointment status changes.</summary>
    internal const long SaleNumberLockKey = 0x53414c4553455249L;

    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<SaleResponse>>> List(
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] Guid? branchId,
        CancellationToken ct)
    {
        if (from.HasValue && to.HasValue && from >= to)
            return BadRequest(new { error = "วันที่เริ่มต้นต้องอยู่ก่อนวันที่สิ้นสุด" });

        var query = db.Sales.AsNoTracking().Include(x => x.Items).AsQueryable();
        if (from.HasValue) query = query.Where(x => x.CreatedAt >= from.Value);
        if (to.HasValue) query = query.Where(x => x.CreatedAt < to.Value);
        if (branchId.HasValue) query = query.Where(x => x.BranchId == branchId.Value);
        var sales = await query.OrderByDescending(x => x.CreatedAt).Take(500).ToListAsync(ct);
        return Ok(sales.Select(sale => ToResponse(sale)).ToList());
    }

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<SaleResponse>> Get(Guid id, CancellationToken ct)
    {
        var sale = await db.Sales.AsNoTracking().Include(x => x.Items).SingleOrDefaultAsync(x => x.Id == id, ct);
        if (sale is null) return NotFound();
        var receipt = await db.FinancialDocuments.AsNoTracking()
            .Where(x => x.SaleId == id && x.DocumentType == "Receipt" && x.Status == "Issued")
            .OrderByDescending(x => x.IssuedAt)
            .FirstOrDefaultAsync(ct);
        return Ok(ToResponse(sale, receipt));
    }

    [HttpPost]
    public async Task<IActionResult> Create(CreateSaleRequest request, CancellationToken ct)
    {
        if (request.Items.Select(x => x.ServiceId).Distinct().Count() != request.Items.Count)
            return BadRequest(new { error = "บริการเดียวกันใส่ในบิลได้ครั้งเดียว กรุณาปรับจำนวนแทน" });
        if (!PaymentMethods.Contains(request.PaymentMethod))
            return BadRequest(new { error = "วิธีชำระเงินต้องเป็นเงินสด โอนเงิน หรือบัตร" });

        var branch = await db.Branches.AsNoTracking()
            .Where(x => x.Id == request.BranchId && x.IsActive)
            .Select(x => new { x.TimeZone, x.Name, x.Address })
            .SingleOrDefaultAsync(ct);
        if (branch is null)
            return BadRequest(new { error = "ไม่พบสาขานี้ หรือสาขาถูกปิดใช้งาน" });
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await db.Database.SaleLockAsync(ct);
        // Counted under the lock, so two concurrent sales can't both take the day's last bill.
        if (await planLimits.BillLimitErrorAsync(ct) is { } limitError) return BadRequest(new { error = limitError });

        // Read the appointment under the lock: AppointmentsController.SetStatus takes it too, so a cancel can't
        // slip in between this check and the payment.
        Appointment? appointment = null;
        if (request.AppointmentId.HasValue)
        {
            appointment = await db.Appointments.SingleOrDefaultAsync(x => x.Id == request.AppointmentId.Value, ct);
            if (appointment is null)
                return BadRequest(new { error = "ไม่พบคิวนัด" });
            if (appointment.Status is "Cancelled")
                return Conflict(new { code = "appointment_cancelled", error = "คิวนัดนี้ถูกยกเลิกแล้ว" });
            if (appointment.PaidSaleId.HasValue)
                return Conflict(new { code = "appointment_paid", error = "คิวนัดนี้ชำระเงินซ้ำไม่ได้" });
            if (appointment.Status is not ("InProgress" or "Completed"))
                return Conflict(new { error = "กรุณาเริ่มให้บริการคิวนัดนี้ก่อนรับชำระเงิน" });
        }

        var buyerName = "ลูกค้าทั่วไป";
        if (request.CustomerId.HasValue)
        {
            var customerName = await db.Customers.AsNoTracking()
                .Where(x => x.Id == request.CustomerId.Value)
                .Select(x => x.Name)
                .SingleOrDefaultAsync(ct);
            if (customerName is null)
                return BadRequest(new { error = "ไม่พบลูกค้า" });
            buyerName = customerName;
        }

        if (appointment is not null)
        {
            // A booked visit is paid with its own therapist and room even if they were switched off or moved to
            // another branch since booking; otherwise the appointment could never be paid.
            if (appointment.BranchId != request.BranchId
                || appointment.CustomerId != request.CustomerId
                || appointment.StaffId != request.StaffId
                || appointment.RoomId != request.RoomId
                || !request.Items.Any(x => x.ServiceId == appointment.ServiceId))
                return BadRequest(new { error = "รายละเอียดบิลต้องตรงกับคิวนัดที่เชื่อมไว้" });
        }
        else
        {
            // Walk-in lines need a therapist and room that are active in this branch.
            if (request.StaffId.HasValue &&
                !await db.Staff.AnyAsync(x => x.Id == request.StaffId.Value && x.BranchId == request.BranchId && x.IsActive, ct))
                return BadRequest(new { error = "ไม่พบหมอนวดนี้ในสาขาที่เลือก หรือหมอนวดถูกปิดใช้งาน" });
            if (request.RoomId.HasValue &&
                !await db.Rooms.AnyAsync(x => x.Id == request.RoomId.Value && x.BranchId == request.BranchId && x.IsActive, ct))
                return BadRequest(new { error = "ไม่พบห้องนี้ในสาขาที่เลือก หรือห้องถูกปิดใช้งาน" });
        }

        var serviceIds = request.Items.Select(x => x.ServiceId).ToArray();
        // Likewise the booked service stays payable if it was switched off after booking.
        var appointmentServiceId = appointment?.ServiceId;
        var services = await db.Services.AsNoTracking()
            .Where(x => serviceIds.Contains(x.Id) && (x.IsActive || x.Id == appointmentServiceId))
            .ToDictionaryAsync(x => x.Id, ct);
        if (services.Count != serviceIds.Length)
            return BadRequest(new { error = "ไม่พบบริการบางรายการ หรือบริการถูกปิดใช้งาน" });

        var items = request.Items.Select(item =>
        {
            var service = services[item.ServiceId];
            return new PosSaleItem
            {
                ServiceId = service.Id,
                ServiceName = service.Name,
                Quantity = item.Quantity,
                UnitPrice = service.Price,
                LineTotal = service.Price * item.Quantity
            };
        }).ToList();
        var subtotal = items.Sum(x => x.LineTotal);
        if (subtotal > 99_999_999.99m)
            return BadRequest(new { error = "ยอดรวมของบิลเกินจำนวนที่ระบบรองรับ" });
        CustomerMembership? membership = null;
        MembershipTier? membershipTier = null;
        var discount = 0m;
        if (request.RedeemPoints > 0)
        {
            if (!request.CustomerId.HasValue)
                return BadRequest(new { error = "กรุณาเลือกลูกค้าก่อนใช้คะแนนสมาชิก" });
            membership = await db.CustomerMemberships.SingleOrDefaultAsync(
                x => x.CustomerId == request.CustomerId.Value, ct);
            if (membership is null)
                return BadRequest(new { error = "ลูกค้าที่เลือกยังไม่ได้เป็นสมาชิก" });
            if (membership.PointsBalance < request.RedeemPoints)
                return Conflict(new { error = "คะแนนของลูกค้าไม่พอ" });
            membershipTier = await db.MembershipTiers.SingleOrDefaultAsync(x => x.Id == membership.TierId && x.IsActive, ct);
            if (membershipTier is null)
                return Conflict(new { error = "ระดับสมาชิกของลูกค้าไม่พร้อมใช้งาน" });
            discount = MembershipPointsCalculator.DiscountAmount(request.RedeemPoints, membershipTier);
            if (discount <= 0)
                return BadRequest(new { error = "คะแนนที่เลือกมีมูลค่าต่ำกว่า 1 สตางค์" });
            if (discount > subtotal)
                return BadRequest(new { error = "ส่วนลดจากคะแนนต้องไม่เกินยอดรวมก่อนหักส่วนลด" });
        }
        else if (request.CustomerId.HasValue)
        {
            membership = await db.CustomerMemberships.SingleOrDefaultAsync(
                x => x.CustomerId == request.CustomerId.Value, ct);
            if (membership is not null)
                membershipTier = await db.MembershipTiers.SingleOrDefaultAsync(x => x.Id == membership.TierId && x.IsActive, ct);
        }

        // One reward per bill, checked under the sales lock so its quota and the member's points can't be overrun.
        Reward? reward = null;
        var rewardDiscount = 0m;
        if (request.RewardId.HasValue)
        {
            if (!request.CustomerId.HasValue)
                return BadRequest(new { error = "กรุณาเลือกลูกค้าก่อนแลกของรางวัล" });
            reward = await db.Rewards.SingleOrDefaultAsync(x => x.Id == request.RewardId.Value, ct);
            if (reward is null)
                return BadRequest(new { error = "ไม่พบของรางวัล" });
            membership ??= await db.CustomerMemberships.SingleOrDefaultAsync(
                x => x.CustomerId == request.CustomerId.Value, ct);
            var memberTier = membership is null
                ? null
                : await db.MembershipTiers.AsNoTracking().SingleOrDefaultAsync(x => x.Id == membership.TierId, ct);
            var minimumTier = reward.MinimumTierId is { } minimumTierId
                ? await db.MembershipTiers.AsNoTracking().SingleOrDefaultAsync(x => x.Id == minimumTierId, ct)
                : null;
            var freeService = reward.ServiceId is { } freeServiceId
                ? await db.Services.AsNoTracking().SingleOrDefaultAsync(x => x.Id == freeServiceId, ct)
                : null;
            if (RewardRules.Unavailable(reward, membership, memberTier, minimumTier, freeService, request.RedeemPoints)
                is { } unavailable)
                return Conflict(new { error = unavailable });
            // The free service is sold on the bill at its price and taken off again, so commission and VAT see the
            // real service; the cashier must add it to the cart.
            if (freeService is not null && !serviceIds.Contains(freeService.Id))
                return BadRequest(new { error = $"กรุณาเพิ่มบริการ \"{freeService.Name}\" ลงในบิลก่อนแลกของรางวัลนี้" });
            rewardDiscount = RewardRules.Value(reward, freeService);
            if (discount + rewardDiscount > subtotal)
                return BadRequest(new { error = "ส่วนลดจากของรางวัลและคะแนนรวมกันต้องไม่เกินยอดรวมก่อนหักส่วนลด" });
            membershipTier = memberTier;
            discount += rewardDiscount;
        }
        var rewardPoints = reward?.PointCost ?? 0;

        var taxSettings = await db.TaxSettings.AsNoTracking().SingleAsync(x => x.Id == 1, ct);
        var amounts = VatCalculator.Calculate(subtotal, discount, taxSettings.VatEnabled, taxSettings.VatRate);
        if (amounts.Total > 99_999_999.99m)
            return BadRequest(new { error = "ยอดรวมของบิลเกินจำนวนที่ระบบรองรับ" });
        var total = amounts.Total;
        var earnedPoints = membershipTier is null
            ? 0
            : MembershipPointsCalculator.EarnedPoints(amounts.TaxableAmount, membershipTier);
        if (membership is not null &&
            (long)membership.PointsBalance - request.RedeemPoints - rewardPoints + earnedPoints > int.MaxValue)
            return BadRequest(new { error = "คะแนนสะสมของลูกค้าเกินจำนวนที่ระบบรองรับ" });

        var commissionRules = await db.CommissionRules.AsNoTracking()
            .Where(x => x.IsActive &&
                        (!x.BranchId.HasValue || x.BranchId == request.BranchId) &&
                        (!x.ServiceId.HasValue || serviceIds.Contains(x.ServiceId.Value)) &&
                        (!x.StaffId.HasValue || x.StaffId == request.StaffId))
            .ToListAsync(ct);
        foreach (var item in items)
        {
            var rule = CommissionRuleCalculator.FindMostSpecific(
                commissionRules, request.BranchId, item.ServiceId!.Value, request.StaffId);
            var commissionBase = subtotal == 0 ? 0 : decimal.Round(
                item.LineTotal * amounts.TaxableAmount / subtotal, 2, MidpointRounding.ToZero);
            item.CommissionAmount = CommissionRuleCalculator.Calculate(commissionBase, item.Quantity, rule);
        }

        var createdAt = DateTimeOffset.UtcNow;
        var businessDate = TimeZoneInfo.ConvertTime(createdAt, ResolveTimeZone(branch.TimeZone)).ToString("yyMMdd", CultureInfo.InvariantCulture);
        var saleNumberPrefix = $"S-{businessDate}-";
        var sale = new PosSale
        {
            CreatedAt = createdAt,
            BranchId = request.BranchId,
            CustomerId = request.CustomerId,
            StaffId = request.StaffId,
            RoomId = request.RoomId,
            AppointmentId = request.AppointmentId,
            PaymentMethod = request.PaymentMethod,
            Subtotal = subtotal,
            Discount = discount,
            TaxRate = amounts.VatRate,
            TaxAmount = amounts.TaxAmount,
            Total = total,
            RedeemedPoints = request.RedeemPoints,
            EarnedPoints = earnedPoints,
            RewardId = reward?.Id,
            RewardName = reward?.Name,
            RewardDiscount = rewardDiscount,
            RewardPoints = rewardPoints,
            Items = items
        };
        if (appointment is not null)
        {
            appointment.PaidSaleId = sale.Id;
            // Payment closes the visit; otherwise it would stay InProgress forever.
            appointment.Status = "Completed";
        }
        var existingNumbers = await db.Sales.AsNoTracking()
            .Where(x => x.SaleNumber.StartsWith(saleNumberPrefix))
            .Select(x => x.SaleNumber)
            .ToListAsync(ct);
        var nextNumber = existingNumbers
            .Select(number => int.TryParse(number.AsSpan(saleNumberPrefix.Length), NumberStyles.None,
                CultureInfo.InvariantCulture, out var sequence) ? sequence : 0)
            .DefaultIfEmpty(0)
            .Max() + 1;
        sale.SaleNumber = $"{saleNumberPrefix}{nextNumber:D4}";
        db.Sales.Add(sale);
        var receipt = new FinancialDocument
        {
            SaleId = sale.Id,
            DocumentNumber = FinancialDocumentRules.Number("Receipt", sale.SaleNumber),
            DocumentType = "Receipt",
            Status = "Issued",
            IssuedAt = createdAt,
            SellerName = string.IsNullOrWhiteSpace(taxSettings.SellerName) ? branch.Name : taxSettings.SellerName,
            SellerTaxId = taxSettings.SellerTaxId,
            SellerAddress = string.IsNullOrWhiteSpace(taxSettings.SellerAddress)
                ? branch.Address ?? ""
                : taxSettings.SellerAddress,
            SellerPhone = taxSettings.SellerPhone,
            SellerBranchCode = taxSettings.SellerBranchCode,
            BuyerType = "Individual",
            BuyerName = buyerName
        };
        db.FinancialDocuments.Add(receipt);
        if (membership is not null)
        {
            membership.PointsBalance = membership.PointsBalance - request.RedeemPoints - rewardPoints + earnedPoints;
            if (reward is not null)
            {
                reward.RedeemedCount++;
                db.CustomerPointEntries.Add(new CustomerPointEntry
                {
                    CustomerId = membership.CustomerId, SaleId = sale.Id,
                    Points = -rewardPoints, Reason = "Reward redemption"
                });
            }
            if (request.RedeemPoints > 0)
                db.CustomerPointEntries.Add(new CustomerPointEntry
                {
                    CustomerId = membership.CustomerId, SaleId = sale.Id,
                    Points = -request.RedeemPoints, Reason = "Sale redemption"
                });
            if (earnedPoints > 0)
                db.CustomerPointEntries.Add(new CustomerPointEntry
                {
                    CustomerId = membership.CustomerId, SaleId = sale.Id,
                    Points = earnedPoints, Reason = "Sale accrual"
                });
        }

        try
        {
            await db.SaveChangesAsync(ct);
            await transaction.CommitAsync(ct);
        }
        catch (DbUpdateException exception) when (
            exception.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "IX_Sales_AppointmentId" })
        {
            return Conflict(new { error = "คิวนัดนี้ชำระเงินแล้ว" });
        }
        return CreatedAtAction(nameof(Get), new { id = sale.Id }, ToResponse(sale, receipt));
    }

    /// <summary>
    /// Voids a paid sale: cancels its documents, reverses its membership points, frees its appointment for a new
    /// payment and drops it from sales totals. The sale row itself is kept for audit.
    /// </summary>
    [HttpPost("{id:guid}/void")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<ActionResult<SaleResponse>> Void(Guid id, VoidSaleRequest request, CancellationToken ct)
    {
        var reason = request.Reason.Trim();
        if (reason.Length < 3)
            return BadRequest(new { error = "กรุณาระบุเหตุผลการยกเลิกบิลอย่างน้อย 3 ตัวอักษร" });

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        // Same key as sale creation and document issuing, so none of them interleave with a void.
        await db.Database.SaleLockAsync(ct);
        var sale = await db.Sales.Include(x => x.Items).SingleOrDefaultAsync(x => x.Id == id, ct);
        if (sale is null) return NotFound();
        if (sale.Status != "Paid") return Conflict(new { error = "บิลนี้ถูกยกเลิกไปแล้ว" });

        var now = DateTimeOffset.UtcNow;
        sale.Status = "Voided";
        sale.VoidedAt = now;
        sale.VoidReason = reason;

        var documents = await db.FinancialDocuments
            .Where(x => x.SaleId == id && x.Status == "Issued")
            .ToListAsync(ct);
        foreach (var document in documents)
        {
            document.Status = "Cancelled";
            document.CancelledAt = now;
            document.CancellationReason = $"ยกเลิกบิล: {reason}";
        }

        // The reward goes back on the shelf whether or not the customer is still a member.
        if (sale.RewardId is { } rewardId &&
            await db.Rewards.SingleOrDefaultAsync(x => x.Id == rewardId, ct) is { } reward)
            reward.RedeemedCount = Math.Max(reward.RedeemedCount - 1, 0);

        if (sale.CustomerId.HasValue && (sale.RedeemedPoints > 0 || sale.RewardPoints > 0 || sale.EarnedPoints > 0))
        {
            var membership = await db.CustomerMemberships
                .SingleOrDefaultAsync(x => x.CustomerId == sale.CustomerId.Value, ct);
            if (membership is not null)
            {
                // Points spent on the discount and on the reward both come back in full.
                var (_, clawback, newBalance) = MembershipPointsCalculator.VoidReversal(
                    membership.PointsBalance, sale.RedeemedPoints + sale.RewardPoints, sale.EarnedPoints);
                if (sale.RedeemedPoints > 0)
                    db.CustomerPointEntries.Add(new CustomerPointEntry
                    {
                        CustomerId = membership.CustomerId, SaleId = sale.Id,
                        Points = sale.RedeemedPoints, Reason = "Sale void refund"
                    });
                if (sale.RewardPoints > 0)
                    db.CustomerPointEntries.Add(new CustomerPointEntry
                    {
                        CustomerId = membership.CustomerId, SaleId = sale.Id,
                        Points = sale.RewardPoints, Reason = "Reward void refund"
                    });
                if (clawback > 0)
                    db.CustomerPointEntries.Add(new CustomerPointEntry
                    {
                        CustomerId = membership.CustomerId, SaleId = sale.Id,
                        Points = -clawback, Reason = "Sale void reversal"
                    });
                if (newBalance > int.MaxValue)
                    return BadRequest(new { error = "คะแนนสะสมของลูกค้าเกินจำนวนที่ระบบรองรับ" });
                membership.PointsBalance = (int)newBalance;
            }
        }

        var appointment = await db.Appointments.SingleOrDefaultAsync(x => x.PaidSaleId == sale.Id, ct);
        if (appointment is not null) appointment.PaidSaleId = null;

        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return Ok(ToResponse(sale));
    }

    private static TimeZoneInfo ResolveTimeZone(string timeZoneId)
    {
        try
        {
            return TimeZoneInfo.FindSystemTimeZoneById(timeZoneId);
        }
        catch (TimeZoneNotFoundException)
        {
            return TimeZoneInfo.Utc;
        }
        catch (InvalidTimeZoneException)
        {
            return TimeZoneInfo.Utc;
        }
    }

    private static SaleResponse ToResponse(PosSale sale, FinancialDocument? receipt = null) => new(
        sale.Id,
        sale.SaleNumber,
        sale.BranchId,
        sale.CustomerId,
        sale.StaffId,
        sale.RoomId,
        sale.PaymentMethod,
        sale.Status,
        sale.Subtotal,
        sale.Discount,
        sale.TaxRate,
        sale.TaxAmount,
        sale.Total,
        sale.RedeemedPoints,
        sale.EarnedPoints,
        sale.CreatedAt,
        sale.Items.OrderBy(x => x.ServiceName)
            .Select(x => new SaleItemResponse(x.Id, x.ServiceId, x.ServiceName, x.Quantity, x.UnitPrice,
                x.LineTotal, x.CommissionAmount))
            .ToList(),
        receipt is null
            ? null
            : new SaleReceiptResponse(receipt.DocumentNumber, receipt.SellerName, receipt.SellerTaxId,
                receipt.SellerAddress, receipt.SellerPhone, receipt.SellerBranchCode),
        sale.VoidedAt,
        sale.VoidReason,
        sale.RewardId,
        sale.RewardName,
        sale.RewardDiscount,
        sale.RewardPoints);
}

public sealed record CreateSaleRequest(
    Guid BranchId,
    Guid? CustomerId,
    Guid? StaffId,
    Guid? RoomId,
    [Required, StringLength(24)] string PaymentMethod,
    [Required, MinLength(1), MaxLength(50)] IReadOnlyList<SaleItemRequest> Items,
    Guid? AppointmentId = null,
    [Range(0, 100000000)] int RedeemPoints = 0,
    Guid? RewardId = null);

public sealed record SaleItemRequest(Guid ServiceId, [Range(1, 99)] int Quantity);

public sealed record SaleResponse(
    Guid Id,
    string SaleNumber,
    Guid BranchId,
    Guid? CustomerId,
    Guid? StaffId,
    Guid? RoomId,
    string PaymentMethod,
    string Status,
    decimal Subtotal,
    decimal Discount,
    decimal TaxRate,
    decimal TaxAmount,
    decimal Total,
    int RedeemedPoints,
    int EarnedPoints,
    DateTimeOffset CreatedAt,
    IReadOnlyList<SaleItemResponse> Items,
    SaleReceiptResponse? Receipt = null,
    DateTimeOffset? VoidedAt = null,
    string? VoidReason = null,
    Guid? RewardId = null,
    string? RewardName = null,
    decimal RewardDiscount = 0,
    int RewardPoints = 0);

public sealed record VoidSaleRequest([Required, StringLength(500)] string Reason);

/// <summary>The stored receipt document: its number and the seller details snapshotted when it was issued.</summary>
public sealed record SaleReceiptResponse(
    string DocumentNumber,
    string SellerName,
    string? SellerTaxId,
    string SellerAddress,
    string? SellerPhone,
    string? SellerBranchCode);

public sealed record SaleItemResponse(
    Guid Id,
    Guid? ServiceId,
    string ServiceName,
    int Quantity,
    decimal UnitPrice,
    decimal LineTotal,
    decimal CommissionAmount);
