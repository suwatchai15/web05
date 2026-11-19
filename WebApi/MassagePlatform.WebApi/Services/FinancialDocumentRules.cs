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
            return "แบบฟอร์มนี้ใช้ออกใบกำกับภาษีเท่านั้น";
        if (buyerType is not ("Individual" or "Juristic"))
            return "ประเภทผู้ซื้อต้องเป็นบุคคลธรรมดาหรือนิติบุคคล";

        var taxId = buyerTaxId?.Trim() ?? "";
        var branchCode = buyerBranchCode?.Trim() ?? "";
        if (string.IsNullOrWhiteSpace(buyerName) || string.IsNullOrWhiteSpace(buyerAddress))
            return "ใบกำกับภาษีต้องระบุชื่อและที่อยู่ของผู้ซื้อ";
        if (taxId.Length > 0 && !TaxIdPattern().IsMatch(taxId))
            return "เลขประจำตัวผู้เสียภาษีของผู้ซื้อต้องเป็นตัวเลข 13 หลัก";
        if (buyerType == "Juristic" &&
            (taxId.Length == 0 || !BranchCodePattern().IsMatch(branchCode)))
            return "ผู้ซื้อนิติบุคคลต้องระบุเลขประจำตัวผู้เสียภาษี 13 หลักและรหัสสาขา 5 หลัก";
        if (branchCode.Length > 0 && !BranchCodePattern().IsMatch(branchCode))
            return "รหัสสาขาของผู้ซื้อต้องเป็นตัวเลข 5 หลัก";
        return null;
    }

    public static string? ValidateTaxInvoiceEligibility(PosSale sale, TenantTaxSettings settings)
    {
        if (sale.TaxRate <= 0)
            return "บิลนี้ไม่ได้คิด VAT จึงออกใบกำกับภาษีไม่ได้";
        if (!settings.VatEnabled)
            return "กรุณาเปิดใช้การจดทะเบียน VAT ในหน้าตั้งค่าภาษีก่อนออกใบกำกับภาษี";
        if (string.IsNullOrWhiteSpace(settings.SellerName) ||
            string.IsNullOrWhiteSpace(settings.SellerAddress) ||
            !TaxIdPattern().IsMatch(settings.SellerTaxId) ||
            !BranchCodePattern().IsMatch(settings.SellerBranchCode))
            return "กรุณากรอกชื่อผู้ขายตามทะเบียน เลขประจำตัวผู้เสียภาษี 13 หลัก ที่อยู่ และรหัสสาขาในหน้าตั้งค่าภาษีให้ครบ";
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
