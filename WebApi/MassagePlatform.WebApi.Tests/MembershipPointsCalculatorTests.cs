using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Services;
using Xunit;

namespace MassagePlatform.WebApi.Tests;

public sealed class MembershipPointsCalculatorTests
{
    [Fact]
    public void Calculates_redemption_discount_without_rounding_up()
    {
        var tier = new MembershipTier { BahtPerPoint = 0.3333m };

        Assert.Equal(0.33m, MembershipPointsCalculator.DiscountAmount(1, tier));
    }

    [Fact]
    public void Earns_whole_points_on_paid_amount()
    {
        var tier = new MembershipTier { PointsPer100Baht = 2.5m };

        Assert.Equal(3, MembershipPointsCalculator.EarnedPoints(120m, tier));
    }
}
