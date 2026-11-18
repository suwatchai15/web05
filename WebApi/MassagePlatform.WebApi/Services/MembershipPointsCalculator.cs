using MassagePlatform.WebApi.Data;

namespace MassagePlatform.WebApi.Services;

public static class MembershipPointsCalculator
{
    public static decimal DiscountAmount(int points, MembershipTier tier) =>
        decimal.Round(points * tier.BahtPerPoint, 2, MidpointRounding.ToZero);

    public static int EarnedPoints(decimal paidAmount, MembershipTier tier) =>
        checked((int)decimal.Floor(paidAmount * tier.PointsPer100Baht / 100m));
}
