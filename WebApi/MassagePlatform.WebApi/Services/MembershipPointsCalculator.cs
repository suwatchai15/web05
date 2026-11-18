using MassagePlatform.WebApi.Data;

namespace MassagePlatform.WebApi.Services;

public static class MembershipPointsCalculator
{
    public static decimal DiscountAmount(int points, MembershipTier tier) =>
        decimal.Round(points * tier.BahtPerPoint, 2, MidpointRounding.ToZero);

    public static int EarnedPoints(decimal paidAmount, MembershipTier tier) =>
        checked((int)decimal.Floor(paidAmount * tier.PointsPer100Baht / 100m));

    /// <summary>
    /// Points movements when a sale is voided: redeemed points are refunded in full, and earned points are taken
    /// back only as far as the balance allows (the customer may already have spent them).
    /// </summary>
    public static (int Refund, int Clawback, long NewBalance) VoidReversal(int balance, int redeemedPoints,
        int earnedPoints)
    {
        var afterRefund = (long)balance + redeemedPoints;
        var clawback = (int)Math.Min(earnedPoints, afterRefund);
        return (redeemedPoints, clawback, afterRefund - clawback);
    }
}
