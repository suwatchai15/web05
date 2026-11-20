using System.ComponentModel.DataAnnotations;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Controllers;

[ApiController, Authorize(Roles = "Owner,Manager")]
[Route("api/finance")]
public sealed class FinanceDocumentsController(TenantDbContext db) : ControllerBase
{
    private const long DocumentLockKey = 0x53414c4553455249L;
    private static readonly HashSet<string> TaxDocumentTypes = ["TaxInvoice", "ReceiptTaxInvoice"];

    [HttpGet("documents")]
    public async Task<ActionResult<IReadOnlyList<FinancialDocumentResponse>>> List(
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] Guid? branchId,
        [FromQuery] string? type,
        [FromQuery] string? status,
        [FromQuery] string? search,
        CancellationToken ct)
    {
        if (from.HasValue && to.HasValue && from >= to)
            return BadRequest(new { error = "วันที่เริ่มต้นต้องอยู่ก่อนวันที่สิ้นสุด" });
        if (!string.IsNullOrWhiteSpace(type) &&
            type is not ("Receipt" or "TaxInvoice" or "ReceiptTaxInvoice"))
            return BadRequest(new { error = "ไม่รองรับประเภทเอกสารนี้" });
        if (!string.IsNullOrWhiteSpace(status) && status is not ("Issued" or "Cancelled"))
            return BadRequest(new { error = "ไม่รองรับสถานะเอกสารนี้" });

        var query = db.FinancialDocuments.AsNoTracking();
        if (from.HasValue) query = query.Where(x => x.IssuedAt >= from.Value);
        if (to.HasValue) query = query.Where(x => x.IssuedAt < to.Value);
        if (!string.IsNullOrWhiteSpace(type)) query = query.Where(x => x.DocumentType == type);
        if (!string.IsNullOrWhiteSpace(status)) query = query.Where(x => x.Status == status);
        if (branchId.HasValue)
            query = query.Where(document => db.Sales.Any(sale =>
                sale.Id == document.SaleId && sale.BranchId == branchId.Value));
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            query = query.Where(document =>
                document.DocumentNumber.Contains(term) ||
                document.BuyerName.Contains(term) ||
                db.Sales.Any(sale => sale.Id == document.SaleId && sale.SaleNumber.Contains(term)));
        }

        var documents = await query.OrderByDescending(x => x.IssuedAt).Take(500).ToListAsync(ct);
        return Ok(await ToResponses(documents, ct));
    }

    [HttpGet("documents/{id:guid}")]
    public async Task<ActionResult<FinancialDocumentResponse>> Get(Guid id, CancellationToken ct)
    {
        var document = await db.FinancialDocuments.AsNoTracking()
            .SingleOrDefaultAsync(x => x.Id == id, ct);
        if (document is null) return NotFound();
        var responses = await ToResponses([document], ct);
        return Ok(responses[0]);
    }

    [HttpPost("sales/{saleId:guid}/documents")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<ActionResult<FinancialDocumentResponse>> Issue(
        Guid saleId,
        IssueFinancialDocumentRequest request,
        CancellationToken ct)
    {
        var requestError = FinancialDocumentRules.ValidateRequest(
            request.DocumentType, request.BuyerType, request.BuyerName, request.BuyerTaxId,
            request.BuyerAddress, request.BuyerBranchCode);
        if (requestError is not null) return BadRequest(new { error = requestError });

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock({DocumentLockKey})", ct);
        var sale = await db.Sales.AsNoTracking().Include(x => x.Items)
            .SingleOrDefaultAsync(x => x.Id == saleId, ct);
        if (sale is null) return NotFound();
        if (sale.Status != "Paid")
            return Conflict(new { error = "บิลนี้ถูกยกเลิกแล้ว ออกเอกสารเพิ่มไม่ได้" });
        if (await db.FinancialDocuments.AnyAsync(x =>
                x.SaleId == saleId && TaxDocumentTypes.Contains(x.DocumentType) && x.Status == "Issued", ct))
            return Conflict(new { error = "บิลนี้มีใบกำกับภาษีแล้ว หากต้องการแก้ไขให้ใช้ “แก้ไข / ออกฉบับแทน”" });

        var settings = await db.TaxSettings.AsNoTracking().SingleAsync(x => x.Id == 1, ct);
        var eligibilityError = FinancialDocumentRules.ValidateTaxInvoiceEligibility(sale, settings);
        if (eligibilityError is not null) return Conflict(new { error = eligibilityError });

        var document = new FinancialDocument
        {
            SaleId = sale.Id,
            // Cancelled documents keep their numbers, so a re-issue after cancellation needs a new revision.
            DocumentNumber = FinancialDocumentRules.Number(request.DocumentType, sale.SaleNumber,
                await db.FinancialDocuments.CountAsync(x =>
                    x.SaleId == sale.Id && x.DocumentType == request.DocumentType, ct)),
            DocumentType = request.DocumentType,
            Status = "Issued",
            IssuedAt = DateTimeOffset.UtcNow,
            SellerName = settings.SellerName,
            SellerTaxId = settings.SellerTaxId,
            SellerAddress = settings.SellerAddress,
            SellerPhone = settings.SellerPhone,
            SellerBranchCode = settings.SellerBranchCode,
            BuyerType = request.BuyerType,
            BuyerName = request.BuyerName.Trim(),
            BuyerTaxId = string.IsNullOrWhiteSpace(request.BuyerTaxId) ? null : request.BuyerTaxId.Trim(),
            BuyerAddress = request.BuyerAddress.Trim(),
            BuyerBranchCode = string.IsNullOrWhiteSpace(request.BuyerBranchCode)
                ? null
                : request.BuyerBranchCode.Trim()
        };
        if (request.DocumentType == "ReceiptTaxInvoice")
        {
            // A receipt/tax invoice is itself the receipt: retire the plain receipt so one payment has one receipt.
            var receipt = await db.FinancialDocuments.SingleOrDefaultAsync(x =>
                x.SaleId == sale.Id && x.DocumentType == "Receipt" && x.Status == "Issued", ct);
            if (receipt is not null)
            {
                receipt.Status = "Cancelled";
                receipt.CancelledAt = document.IssuedAt;
                receipt.CancellationReason = $"แทนที่ด้วยใบเสร็จรับเงิน/ใบกำกับภาษี {document.DocumentNumber}";
                document.ReplacesDocumentId = receipt.Id;
            }
        }
        db.FinancialDocuments.Add(document);
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return CreatedAtAction(nameof(Get), new { id = document.Id },
            (await ToResponses([document], ct))[0]);
    }

    [HttpPost("documents/{id:guid}/cancel")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<ActionResult<FinancialDocumentResponse>> Cancel(
        Guid id,
        CancelFinancialDocumentRequest request,
        CancellationToken ct)
    {
        if (request.Reason.Trim().Length < 3)
            return BadRequest(new { error = "กรุณาระบุเหตุผลการยกเลิกอย่างน้อย 3 ตัวอักษร" });

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock({DocumentLockKey})", ct);
        var document = await db.FinancialDocuments.SingleOrDefaultAsync(x => x.Id == id, ct);
        if (document is null) return NotFound();
        if (document.Status != "Issued")
            return Conflict(new { error = "ยกเลิกได้เฉพาะเอกสารที่ยังมีผลอยู่เท่านั้น" });
        if (document.DocumentType is "Receipt" or "ReceiptTaxInvoice")
            return Conflict(new { error = "ยกเลิกใบเสร็จโดยตรงไม่ได้ ให้ยกเลิกบิลที่หน้า Order หรือใช้ “แก้ไข / ออกฉบับแทน”" });

        document.Status = "Cancelled";
        document.CancellationReason = request.Reason.Trim();
        document.CancelledAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        var responses = await ToResponses([document], ct);
        return Ok(responses[0]);
    }

    [HttpPost("documents/{id:guid}/reissue")]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<ActionResult<FinancialDocumentResponse>> Reissue(
        Guid id,
        ReissueFinancialDocumentRequest request,
        CancellationToken ct)
    {
        if (request.Reason.Trim().Length < 3)
            return BadRequest(new { error = "กรุณาระบุเหตุผลการออกฉบับแทนอย่างน้อย 3 ตัวอักษร" });

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock({DocumentLockKey})", ct);
        var source = await db.FinancialDocuments
            .SingleOrDefaultAsync(x => x.Id == id, ct);
        if (source is null) return NotFound();
        if (source.Status != "Issued")
            return Conflict(new { error = "แก้ไขหรือออกฉบับแทนได้เฉพาะเอกสารที่ยังมีผลอยู่เท่านั้น" });

        var sale = await db.Sales.AsNoTracking().Include(x => x.Items)
            .SingleOrDefaultAsync(x => x.Id == source.SaleId, ct);
        if (sale is null) return NotFound();
        if (sale.Status != "Paid")
            return Conflict(new { error = "บิลนี้ถูกยกเลิกแล้ว ออกเอกสารเพิ่มไม่ได้" });

        var buyerType = request.BuyerType ?? source.BuyerType;
        var buyerName = request.BuyerName?.Trim() ?? source.BuyerName;
        var buyerTaxId = request.BuyerTaxId is null
            ? source.BuyerTaxId
            : NormalizeOptional(request.BuyerTaxId);
        var buyerAddress = request.BuyerAddress is null
            ? source.BuyerAddress
            : NormalizeOptional(request.BuyerAddress);
        var buyerBranchCode = request.BuyerBranchCode is null
            ? source.BuyerBranchCode
            : NormalizeOptional(request.BuyerBranchCode);

        if (source.DocumentType is "TaxInvoice" or "ReceiptTaxInvoice")
        {
            var requestError = FinancialDocumentRules.ValidateRequest(
                source.DocumentType, buyerType, buyerName, buyerTaxId, buyerAddress ?? "", buyerBranchCode);
            if (requestError is not null) return BadRequest(new { error = requestError });
        }
        else if (buyerType is not ("Individual" or "Juristic") || string.IsNullOrWhiteSpace(buyerName))
        {
            return BadRequest(new { error = "กรุณาระบุชื่อผู้ซื้อและเลือกประเภทผู้ซื้อให้ถูกต้อง" });
        }

        var existingDocuments = await db.FinancialDocuments.CountAsync(x =>
            x.SaleId == source.SaleId && x.DocumentType == source.DocumentType, ct);
        var now = DateTimeOffset.UtcNow;
        source.Status = "Cancelled";
        source.CancellationReason = request.Reason.Trim();
        source.CancelledAt = now;
        var replacement = new FinancialDocument
        {
            SaleId = source.SaleId,
            ReplacesDocumentId = source.Id,
            DocumentNumber = FinancialDocumentRules.Number(source.DocumentType, sale.SaleNumber, existingDocuments),
            DocumentType = source.DocumentType,
            Status = "Issued",
            IssuedAt = now,
            SellerName = source.SellerName,
            SellerTaxId = source.SellerTaxId,
            SellerAddress = source.SellerAddress,
            SellerPhone = source.SellerPhone,
            SellerBranchCode = source.SellerBranchCode,
            BuyerType = buyerType,
            BuyerName = buyerName,
            BuyerTaxId = buyerTaxId,
            BuyerAddress = buyerAddress,
            BuyerBranchCode = buyerBranchCode,
            ReissueReason = request.Reason.Trim()
        };
        db.FinancialDocuments.Add(replacement);
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return CreatedAtAction(nameof(Get), new { id = replacement.Id },
            (await ToResponses([replacement], ct))[0]);
    }

    private static string? NormalizeOptional(string value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private async Task<IReadOnlyList<FinancialDocumentResponse>> ToResponses(
        IReadOnlyList<FinancialDocument> documents,
        CancellationToken ct)
    {
        var saleIds = documents.Select(x => x.SaleId).Distinct().ToArray();
        var sales = await db.Sales.AsNoTracking().Include(x => x.Items)
            .Where(x => saleIds.Contains(x.Id))
            .ToDictionaryAsync(x => x.Id, ct);
        return documents.Where(x => sales.ContainsKey(x.SaleId))
            .Select(document => new FinancialDocumentResponse(
                document.Id,
                document.SaleId,
                document.ReplacesDocumentId,
                document.DocumentNumber,
                document.DocumentType,
                document.Status,
                document.IssuedAt,
                document.SellerName,
                document.SellerTaxId,
                document.SellerAddress,
                document.SellerPhone,
                document.SellerBranchCode,
                document.BuyerType,
                document.BuyerName,
                document.BuyerTaxId,
                document.BuyerAddress,
                document.BuyerBranchCode,
                document.CancellationReason,
                document.CancelledAt,
                document.ReissueReason,
                ToSaleResponse(sales[document.SaleId])))
            .ToList();
    }

    private static SaleResponse ToSaleResponse(PosSale sale) => new(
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
            .Select(x => new SaleItemResponse(x.Id, x.ServiceId, x.ServiceName, x.Quantity,
                x.UnitPrice, x.LineTotal, x.CommissionAmount))
            .ToList(),
        VoidedAt: sale.VoidedAt,
        VoidReason: sale.VoidReason,
        RewardId: sale.RewardId,
        RewardName: sale.RewardName,
        RewardDiscount: sale.RewardDiscount,
        RewardPoints: sale.RewardPoints);
}

public sealed record IssueFinancialDocumentRequest(
    [Required, StringLength(24)] string DocumentType,
    [Required, StringLength(16)] string BuyerType,
    [Required, StringLength(200)] string BuyerName,
    [StringLength(13)] string? BuyerTaxId,
    [Required, StringLength(500)] string BuyerAddress,
    [StringLength(5)] string? BuyerBranchCode);

public sealed record CancelFinancialDocumentRequest(
    [Required, StringLength(500), MinLength(3)] string Reason);

public sealed record ReissueFinancialDocumentRequest(
    [Required, StringLength(500), MinLength(3)] string Reason,
    [StringLength(16)] string? BuyerType,
    [StringLength(200)] string? BuyerName,
    [StringLength(13)] string? BuyerTaxId,
    [StringLength(500)] string? BuyerAddress,
    [StringLength(5)] string? BuyerBranchCode);

public sealed record FinancialDocumentResponse(
    Guid Id,
    Guid SaleId,
    Guid? ReplacesDocumentId,
    string DocumentNumber,
    string DocumentType,
    string Status,
    DateTimeOffset IssuedAt,
    string SellerName,
    string SellerTaxId,
    string SellerAddress,
    string SellerPhone,
    string SellerBranchCode,
    string BuyerType,
    string BuyerName,
    string? BuyerTaxId,
    string? BuyerAddress,
    string? BuyerBranchCode,
    string? CancellationReason,
    DateTimeOffset? CancelledAt,
    string? ReissueReason,
    SaleResponse Sale);
