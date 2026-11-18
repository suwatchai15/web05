using MassagePlatform.WebApi.Services;
using Xunit;

namespace MassagePlatform.WebApi.Tests;

public sealed class VatCalculatorTests
{
    [Fact]
    public void Adds_vat_to_price_exclusive_subtotal()
    {
        var amounts = VatCalculator.Calculate(1_000m, 0m, true, 7m);

        Assert.Equal(1_000m, amounts.TaxableAmount);
        Assert.Equal(7m, amounts.VatRate);
        Assert.Equal(70m, amounts.TaxAmount);
        Assert.Equal(1_070m, amounts.Total);
    }

    [Fact]
    public void Applies_points_discount_before_calculating_vat()
    {
        var amounts = VatCalculator.Calculate(1_000m, 100m, true, 7m);

        Assert.Equal(900m, amounts.TaxableAmount);
        Assert.Equal(63m, amounts.TaxAmount);
        Assert.Equal(963m, amounts.Total);
    }

    [Fact]
    public void Does_not_add_vat_when_shop_vat_is_disabled()
    {
        var amounts = VatCalculator.Calculate(1_000m, 100m, false, 7m);

        Assert.Equal(0m, amounts.VatRate);
        Assert.Equal(0m, amounts.TaxAmount);
        Assert.Equal(900m, amounts.Total);
    }

    [Fact]
    public void Rounds_tax_to_two_decimal_places_away_from_zero()
    {
        var amounts = VatCalculator.Calculate(0.50m, 0m, true, 7m);

        Assert.Equal(0.04m, amounts.TaxAmount);
    }

    [Theory]
    [InlineData(-1, 0)]
    [InlineData(10, -1)]
    [InlineData(10, 11)]
    public void Rejects_invalid_sale_amounts(decimal subtotal, decimal discount)
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => VatCalculator.Calculate(subtotal, discount, true, 7m));
    }
}
