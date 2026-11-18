using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Services;
using Xunit;

namespace MassagePlatform.WebApi.Tests;

public sealed class CommissionRuleCalculatorTests
{
    [Fact]
    public void Prefers_most_specific_rule_before_priority()
    {
        var branchId = Guid.NewGuid();
        var serviceId = Guid.NewGuid();
        var staffId = Guid.NewGuid();
        var global = new CommissionRule { Priority = 100 };
        var branchAndService = new CommissionRule
        {
            BranchId = branchId, ServiceId = serviceId, Priority = 0
        };

        var selected = CommissionRuleCalculator.FindMostSpecific(
            [global, branchAndService], branchId, serviceId, staffId);

        Assert.Same(branchAndService, selected);
    }

    [Fact]
    public void Uses_priority_to_break_equal_specificity()
    {
        var branchId = Guid.NewGuid();
        var preferred = new CommissionRule { BranchId = branchId, Priority = 5 };
        var other = new CommissionRule { BranchId = branchId, Priority = 1 };

        Assert.Same(preferred, CommissionRuleCalculator.FindMostSpecific(
            [other, preferred], branchId, Guid.NewGuid(), null));
    }

    [Theory]
    [InlineData("Percent", 10, 100, 2, 10)]
    [InlineData("Fixed", 25, 100, 2, 50)]
    public void Calculates_percentage_on_line_total_or_fixed_amount_per_quantity(
        string type, decimal value, decimal lineTotal, int quantity, decimal expected)
    {
        var rule = new CommissionRule { CalculationType = type, Value = value };

        Assert.Equal(expected, CommissionRuleCalculator.Calculate(lineTotal, quantity, rule));
    }
}
