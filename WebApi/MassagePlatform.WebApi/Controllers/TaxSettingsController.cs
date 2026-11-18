using System.ComponentModel.DataAnnotations;
using MassagePlatform.WebApi.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Text.RegularExpressions;

namespace MassagePlatform.WebApi.Controllers;

[ApiController, Authorize(Roles = "Owner,Manager,Staff")]
[Route("api/tax-settings")]
public sealed class TaxSettingsController(TenantDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<TaxSettingsResponse> Get(CancellationToken ct)
    {
        var settings = await db.TaxSettings.AsNoTracking().SingleAsync(x => x.Id == 1, ct);
        return ToResponse(settings);
    }

    [HttpPut]
    [Authorize(Roles = "Owner,Manager")]
    public async Task<ActionResult<TaxSettingsResponse>> Update(TaxSettingsRequest request, CancellationToken ct)
    {
        if (request.VatEnabled && request.VatRate <= 0)
            return BadRequest(new { error = "VAT rate must be greater than zero when VAT is enabled." });
        if (!string.IsNullOrWhiteSpace(request.SellerTaxId) && !Regex.IsMatch(request.SellerTaxId, @"^\d{13}$"))
            return BadRequest(new { error = "Seller tax ID must contain 13 digits." });
        if (!Regex.IsMatch(request.SellerBranchCode ?? "", @"^\d{5}$"))
            return BadRequest(new { error = "Seller branch code must contain five digits." });

        var settings = await db.TaxSettings.SingleAsync(x => x.Id == 1, ct);
        settings.VatEnabled = request.VatEnabled;
        settings.VatRate = request.VatRate;
        settings.SellerName = request.SellerName.Trim();
        settings.SellerTaxId = request.SellerTaxId?.Trim() ?? "";
        settings.SellerAddress = request.SellerAddress.Trim();
        settings.SellerPhone = request.SellerPhone.Trim();
        settings.SellerBranchCode = request.SellerBranchCode!.Trim();
        await db.SaveChangesAsync(ct);
        return Ok(ToResponse(settings));
    }

    private static TaxSettingsResponse ToResponse(TenantTaxSettings settings) =>
        new(settings.VatEnabled, settings.VatRate, settings.SellerName, settings.SellerTaxId,
            settings.SellerAddress, settings.SellerPhone, settings.SellerBranchCode);
}

public sealed record TaxSettingsRequest(bool VatEnabled,
    [Range(typeof(decimal), "0", "100")] decimal VatRate,
    [StringLength(200)] string SellerName = "",
    [StringLength(13)] string SellerTaxId = "",
    [StringLength(500)] string SellerAddress = "",
    [StringLength(40)] string SellerPhone = "",
    [StringLength(5)] string SellerBranchCode = "00000");

public sealed record TaxSettingsResponse(bool VatEnabled, decimal VatRate, string SellerName,
    string SellerTaxId, string SellerAddress, string SellerPhone, string SellerBranchCode);
