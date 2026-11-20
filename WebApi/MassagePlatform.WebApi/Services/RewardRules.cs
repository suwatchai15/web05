using MassagePlatform.WebApi.Data;

namespace MassagePlatform.WebApi.Services;

/// <summary>Who may redeem a reward and what it takes off the bill. Shared by POS listing and the sale itself.</summary>
public static class RewardRules
{
    /// <summary>
    /// Why <paramref name="member"/> can't redeem <paramref name="reward"/> now, or null when they can.
    /// </summary>
    /// <param name="memberTier">The member's tier; null when the customer isn't a member.</param>
    /// <param name="minimumTier">The reward's minimum tier; null when any member may redeem it.</param>
    /// <param name="service">For a free-service reward: the service, or null when it no longer exists.</param>
    /// <param name="pointsAlreadyUsed">Points the same bill already spends as a discount.</param>
    public static string? Unavailable(Reward reward, CustomerMembership? member, MembershipTier? memberTier,
        MembershipTier? minimumTier, MassageService? service, int pointsAlreadyUsed = 0)
    {
        if (!reward.IsActive) return $"ของรางวัล \"{reward.Name}\" ปิดใช้งานอยู่";
        if (reward.MaxRedemptions > 0 && reward.RedeemedCount >= reward.MaxRedemptions)
            return $"ของรางวัล \"{reward.Name}\" ถูกแลกครบจำนวนแล้ว";
        if (reward.Kind == Reward.FreeService && service is not { IsActive: true })
            return $"บริการของรางวัล \"{reward.Name}\" ถูกปิดหรือถูกลบไปแล้ว";
        if (member is null || memberTier is null) return "ลูกค้าที่เลือกยังไม่ได้เป็นสมาชิก";
        if (!memberTier.IsActive) return "ระดับสมาชิกของลูกค้าไม่พร้อมใช้งาน";
        if (minimumTier is not null && !MeetsTier(memberTier, minimumTier))
            return $"ของรางวัลนี้สำหรับสมาชิกระดับ {minimumTier.Name} ขึ้นไป";
        var needed = (long)reward.PointCost + pointsAlreadyUsed;
        if (member.PointsBalance < needed)
            return pointsAlreadyUsed > 0
                ? $"แต้มไม่พอแลก (ต้องใช้ {reward.PointCost:N0} แต้ม นอกเหนือจากแต้มที่ใช้เป็นส่วนลด {pointsAlreadyUsed:N0} แต้ม)"
                : $"แต้มไม่พอแลก (มี {member.PointsBalance:N0} แต้ม ต้องใช้ {reward.PointCost:N0} แต้ม)";
        return null;
    }

    /// <summary>
    /// Tiers have no explicit order, so they rank by earning rate: a member meets the minimum when their tier earns
    /// at least as fast (or is that tier).
    /// </summary>
    public static bool MeetsTier(MembershipTier memberTier, MembershipTier minimumTier) =>
        memberTier.Id == minimumTier.Id || memberTier.PointsPer100Baht >= minimumTier.PointsPer100Baht;

    /// <summary>Baht the reward takes off: the service's current price, or the fixed discount.</summary>
    public static decimal Value(Reward reward, MassageService? service) =>
        reward.Kind == Reward.FreeService ? service?.Price ?? 0m : reward.DiscountAmount;
}
