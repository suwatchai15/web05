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

    /// <summary>
    /// Lifetime points earned and used from the ledger's per-reason sums. Void movements net against what they undo
    /// (a clawback against earned, a refund against used), so a voided sale leaves both totals unchanged. Rewards
    /// count as points used.
    /// </summary>
    public static (long Earned, long Used) LedgerTotals(IReadOnlyDictionary<string, long> pointsByReason)
    {
        long Total(string reason) => pointsByReason.GetValueOrDefault(reason);
        var earned = Total("Sale accrual") + Total("Demo opening balance") + Total("Sale void reversal");
        var used = -Total("Sale redemption") - Total("Sale void refund")
            - Total("Reward redemption") - Total("Reward void refund");
        return (earned, used);
    }
}
