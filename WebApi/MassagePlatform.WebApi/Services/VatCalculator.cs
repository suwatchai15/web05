namespace MassagePlatform.WebApi.Services;

public sealed record VatAmounts(decimal TaxableAmount, decimal VatRate, decimal TaxAmount, decimal Total);

public static class VatCalculator
{
    public static VatAmounts Calculate(decimal subtotal, decimal discount, bool vatEnabled, decimal vatRate)
    {
        if (subtotal < 0) throw new ArgumentOutOfRangeException(nameof(subtotal));
        if (discount < 0 || discount > subtotal) throw new ArgumentOutOfRangeException(nameof(discount));
        if (vatRate < 0 || vatRate > 100) throw new ArgumentOutOfRangeException(nameof(vatRate));

        var taxableAmount = subtotal - discount;
        var appliedRate = vatEnabled ? vatRate : 0m;
        var taxAmount = decimal.Round(taxableAmount * appliedRate / 100m, 2, MidpointRounding.AwayFromZero);
        return new VatAmounts(taxableAmount, appliedRate, taxAmount, taxableAmount + taxAmount);
    }
}
