using MassagePlatform.WebApi.Data;

namespace MassagePlatform.WebApi.Services;

public static class CommissionRuleCalculator
{
    public static CommissionRule? FindMostSpecific(IEnumerable<CommissionRule> rules, Guid branchId,
        Guid serviceId, Guid? staffId) =>
        rules.Where(rule => rule.IsActive &&
                            (!rule.BranchId.HasValue || rule.BranchId == branchId) &&
                            (!rule.ServiceId.HasValue || rule.ServiceId == serviceId) &&
                            (!rule.StaffId.HasValue || rule.StaffId == staffId))
            .OrderByDescending(rule => Specificity(rule))
            .ThenByDescending(rule => rule.Priority)
            .ThenByDescending(rule => rule.CreatedAt)
            .ThenBy(rule => rule.Id)
            .FirstOrDefault();

    public static decimal Calculate(decimal lineTotal, int quantity, CommissionRule? rule)
    {
        if (rule is null) return 0;
        var amount = rule.CalculationType switch
        {
            "Percent" => lineTotal * rule.Value / 100m,
            "Fixed" => rule.Value * quantity,
            _ => throw new InvalidOperationException($"Unsupported commission type: {rule.CalculationType}")
        };
        return decimal.Round(amount, 2, MidpointRounding.AwayFromZero);
    }

    private static int Specificity(CommissionRule rule) =>
        (rule.BranchId.HasValue ? 1 : 0) +
        (rule.ServiceId.HasValue ? 1 : 0) +
        (rule.StaffId.HasValue ? 1 : 0);
}
