using System.Text.RegularExpressions;
using MassagePlatform.WebApi.Data;

namespace MassagePlatform.WebApi.Services;

public static partial class FinancialDocumentRules
{
    public static string? ValidateRequest(
        string documentType,
        string buyerType,
        string buyerName,
        string? buyerTaxId,
        string buyerAddress,
        string? buyerBranchCode)
    {
        if (documentType is not ("TaxInvoice" or "ReceiptTaxInvoice"))
            return "Only tax invoices can be issued from this form.";
        if (buyerType is not ("Individual" or "Juristic"))
            return "Buyer type must be Individual or Juristic.";

        var taxId = buyerTaxId?.Trim() ?? "";
        var branchCode = buyerBranchCode?.Trim() ?? "";
        if (string.IsNullOrWhiteSpace(buyerName) || string.IsNullOrWhiteSpace(buyerAddress))
            return "Buyer name and address are required for a tax invoice.";
        if (taxId.Length > 0 && !TaxIdPattern().IsMatch(taxId))
            return "Buyer tax ID must contain 13 digits.";
        if (buyerType == "Juristic" &&
            (taxId.Length == 0 || !BranchCodePattern().IsMatch(branchCode)))
            return "A juristic buyer needs a 13-digit tax ID and five-digit branch code.";
        if (branchCode.Length > 0 && !BranchCodePattern().IsMatch(branchCode))
            return "Buyer branch code must contain five digits.";
        return null;
    }

    public static string? ValidateTaxInvoiceEligibility(PosSale sale, TenantTaxSettings settings)
    {
        if (sale.TaxRate <= 0)
            return "This sale was not charged VAT and cannot receive a tax invoice.";
        if (!settings.VatEnabled)
            return "Enable VAT registration in tax settings before issuing a tax invoice.";
        if (string.IsNullOrWhiteSpace(settings.SellerName) ||
            string.IsNullOrWhiteSpace(settings.SellerAddress) ||
            !TaxIdPattern().IsMatch(settings.SellerTaxId) ||
            !BranchCodePattern().IsMatch(settings.SellerBranchCode))
            return "Complete the seller's legal name, 13-digit tax ID, address, and branch code in tax settings.";
        return null;
    }

    public static string Number(string documentType, string saleNumber, int revision = 0)
    {
        var prefix = documentType switch
        {
            "Receipt" => "RCP",
            "TaxInvoice" => "TI",
            "ReceiptTaxInvoice" => "RTI",
            _ => throw new ArgumentOutOfRangeException(nameof(documentType), documentType, "Unsupported document type.")
        };
        return $"{prefix}-{saleNumber}{(revision > 0 ? $"-R{revision}" : "")}";
    }

    [GeneratedRegex(@"^\d{13}$")]
    private static partial Regex TaxIdPattern();

    [GeneratedRegex(@"^\d{5}$")]
    private static partial Regex BranchCodePattern();
}
