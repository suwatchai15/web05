using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Services;
using Xunit;

namespace MassagePlatform.WebApi.Tests;

public sealed class FinancialDocumentRulesTests
{
    [Fact]
    public void Tax_invoice_requires_vat_registration_and_complete_seller_details()
    {
        var sale = new PosSale { TaxRate = 7 };
        var settings = new TenantTaxSettings
        {
            SellerName = "ร้านตัวอย่าง",
            SellerTaxId = "1234567890123",
            SellerAddress = "กรุงเทพฯ",
            SellerBranchCode = "00000"
        };

        Assert.Contains("Enable VAT registration",
            FinancialDocumentRules.ValidateTaxInvoiceEligibility(sale, settings) ?? "");
        settings.VatEnabled = true;
        Assert.Null(FinancialDocumentRules.ValidateTaxInvoiceEligibility(sale, settings));

        settings.SellerTaxId = "123";
        Assert.Contains("Complete the seller's legal name",
            FinancialDocumentRules.ValidateTaxInvoiceEligibility(sale, settings) ?? "");
    }

    [Fact]
    public void Juristic_buyer_must_have_a_tax_id_and_branch_code()
    {
        var error = FinancialDocumentRules.ValidateRequest(
            "TaxInvoice", "Juristic", "บริษัท ตัวอย่าง จำกัด", "", "กรุงเทพฯ", "00000");

        Assert.Contains("13-digit tax ID", error ?? "");
        Assert.Null(FinancialDocumentRules.ValidateRequest(
            "TaxInvoice", "Juristic", "บริษัท ตัวอย่าง จำกัด", "1234567890123", "กรุงเทพฯ", "00000"));
    }

    [Theory]
    [InlineData("Receipt", "S-261114-0001", 0, "RCP-S-261114-0001")]
    [InlineData("TaxInvoice", "S-261114-0001", 0, "TI-S-261114-0001")]
    [InlineData("ReceiptTaxInvoice", "S-261114-0001", 2, "RTI-S-261114-0001-R2")]
    public void Document_numbers_are_deterministic(
        string type,
        string saleNumber,
        int revision,
        string expected)
    {
        Assert.Equal(expected, FinancialDocumentRules.Number(type, saleNumber, revision));
    }
}
