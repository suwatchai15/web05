using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Services;
using Xunit;

namespace MassagePlatform.WebApi.Tests;

public sealed class RewardRulesTests
{
    private static readonly MembershipTier Silver = new() { Name = "Silver", PointsPer100Baht = 2, BahtPerPoint = 0.5m };
    private static readonly MembershipTier Gold = new() { Name = "Gold", PointsPer100Baht = 3, BahtPerPoint = 0.5m };
    private static readonly MassageService FootMassage = new() { Name = "นวดฝ่าเท้า", Price = 400 };

    private static CustomerMembership Member(MembershipTier tier, int points) =>
        new() { CustomerId = Guid.NewGuid(), TierId = tier.Id, PointsBalance = points };

    private static Reward Discount(int cost = 100, decimal amount = 50) =>
        new() { Name = "ลด 50", Kind = Reward.Discount, PointCost = cost, DiscountAmount = amount };

    [Fact]
    public void A_member_with_enough_points_can_redeem()
    {
        Assert.Null(RewardRules.Unavailable(Discount(), Member(Silver, 100), Silver, null, null));
    }

    [Fact]
    public void Points_already_spent_as_a_discount_on_the_same_bill_count_against_the_reward()
    {
        var reason = RewardRules.Unavailable(Discount(cost: 100), Member(Silver, 150), Silver, null, null,
            pointsAlreadyUsed: 60);

        Assert.Contains("แต้มไม่พอ", reason);
    }

    [Fact]
    public void A_non_member_cannot_redeem()
    {
        Assert.Contains("ยังไม่ได้เป็นสมาชิก", RewardRules.Unavailable(Discount(), null, null, null, null));
    }

    [Fact]
    public void A_member_on_a_switched_off_tier_cannot_redeem()
    {
        var retired = new MembershipTier { Name = "เก่า", PointsPer100Baht = 5, BahtPerPoint = 1, IsActive = false };

        Assert.Contains("ไม่พร้อมใช้งาน", RewardRules.Unavailable(Discount(), Member(retired, 500), retired, null, null));
    }

    [Fact]
    public void The_minimum_tier_ranks_tiers_by_earning_rate()
    {
        var goldOnly = Discount();

        Assert.Contains("Gold ขึ้นไป", RewardRules.Unavailable(goldOnly, Member(Silver, 500), Silver, Gold, null));
        Assert.Null(RewardRules.Unavailable(goldOnly, Member(Gold, 500), Gold, Gold, null));
        Assert.True(RewardRules.MeetsTier(Gold, Silver));
    }

    [Fact]
    public void A_reward_whose_quota_is_used_up_cannot_be_redeemed()
    {
        var limited = Discount();
        limited.MaxRedemptions = 2;
        limited.RedeemedCount = 2;

        Assert.Contains("ครบจำนวน", RewardRules.Unavailable(limited, Member(Silver, 500), Silver, null, null));
        limited.MaxRedemptions = 0; // unlimited
        Assert.Null(RewardRules.Unavailable(limited, Member(Silver, 500), Silver, null, null));
    }

    [Fact]
    public void A_switched_off_reward_cannot_be_redeemed()
    {
        var reward = Discount();
        reward.IsActive = false;

        Assert.Contains("ปิดใช้งาน", RewardRules.Unavailable(reward, Member(Silver, 500), Silver, null, null));
    }

    [Fact]
    public void A_free_service_is_worth_the_service_price_and_needs_the_service_to_be_on_sale()
    {
        var reward = new Reward { Name = "นวดเท้าฟรี", Kind = Reward.FreeService, PointCost = 300, ServiceId = FootMassage.Id };

        Assert.Equal(400m, RewardRules.Value(reward, FootMassage));
        Assert.Null(RewardRules.Unavailable(reward, Member(Silver, 300), Silver, null, FootMassage));

        var retiredService = new MassageService { Name = "เลิกขาย", Price = 400, IsActive = false };
        Assert.Contains("ถูกปิดหรือถูกลบ", RewardRules.Unavailable(reward, Member(Silver, 300), Silver, null, retiredService));
        Assert.Contains("ถูกปิดหรือถูกลบ", RewardRules.Unavailable(reward, Member(Silver, 300), Silver, null, null));
    }

    [Fact]
    public void A_discount_reward_is_worth_its_amount()
    {
        Assert.Equal(50m, RewardRules.Value(Discount(amount: 50), null));
    }

    [Fact]
    public void Reward_redemptions_count_as_points_used_and_voids_give_them_back()
    {
        var (earned, used) = MembershipPointsCalculator.LedgerTotals(new Dictionary<string, long>
        {
            ["Sale accrual"] = 400,
            ["Reward redemption"] = -300,
            ["Reward void refund"] = 100,
        });

        Assert.Equal(400, earned);
        Assert.Equal(200, used);
    }
}
