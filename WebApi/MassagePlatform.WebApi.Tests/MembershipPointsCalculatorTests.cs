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

    [Fact]
    public void Voiding_refunds_redeemed_points_and_takes_back_earned_points()
    {
        var (refund, clawback, balance) = MembershipPointsCalculator.VoidReversal(
            balance: 50, redeemedPoints: 20, earnedPoints: 10);

        Assert.Equal(20, refund);
        Assert.Equal(10, clawback);
        Assert.Equal(60, balance);
    }

    [Fact]
    public void Voiding_never_takes_back_more_points_than_the_customer_has_left()
    {
        // Earned 30 on the sale, already spent all but 5 of them elsewhere.
        var (refund, clawback, balance) = MembershipPointsCalculator.VoidReversal(
            balance: 5, redeemedPoints: 0, earnedPoints: 30);

        Assert.Equal(0, refund);
        Assert.Equal(5, clawback);
        Assert.Equal(0, balance);
    }

    [Fact]
    public void Ledger_totals_leave_out_a_voided_sale()
    {
        // Opening 100; sale A earned 30 and redeemed 50; sale B earned 20, then B was voided (20 taken back);
        // sale C redeemed 40, then C was voided (40 refunded).
        var totals = new Dictionary<string, long>
        {
            ["Demo opening balance"] = 100,
            ["Sale accrual"] = 50,
            ["Sale redemption"] = -90,
            ["Sale void reversal"] = -20,
            ["Sale void refund"] = 40
        };

        var (earned, used) = MembershipPointsCalculator.LedgerTotals(totals);

        Assert.Equal(130, earned);
        Assert.Equal(50, used);
    }

    [Fact]
    public void Ledger_totals_are_zero_without_entries()
    {
        Assert.Equal((0L, 0L), MembershipPointsCalculator.LedgerTotals(new Dictionary<string, long>()));
    }
}
