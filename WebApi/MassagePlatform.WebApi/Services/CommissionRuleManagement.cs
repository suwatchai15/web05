using MassagePlatform.WebApi.Controllers;
using MassagePlatform.WebApi.Data;
using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Services;

public static class CommissionRuleManagement
{
    public static async Task<string?> ValidateAsync(TenantDbContext db, CommissionRuleRequest request,
        CancellationToken ct)
    {
        if (request.CalculationType is not ("Percent" or "Fixed"))
            return "CalculationType must be Percent or Fixed.";
        if (request.Value < 0 || (request.CalculationType == "Percent" && request.Value > 100))
            return "Value must be non-negative and a percentage cannot exceed 100.";
        if (request.BranchId.HasValue &&
            !await db.Branches.AnyAsync(x => x.Id == request.BranchId && x.IsActive, ct))
            return "Active branch not found.";
        if (request.ServiceId.HasValue &&
            !await db.Services.AnyAsync(x => x.Id == request.ServiceId && x.IsActive, ct))
            return "Active service not found.";
        if (request.StaffId.HasValue)
        {
            var staff = await db.Staff.AsNoTracking()
                .SingleOrDefaultAsync(x => x.Id == request.StaffId && x.IsActive, ct);
            if (staff is null) return "Active staff member not found.";
            if (request.BranchId.HasValue && staff.BranchId != request.BranchId)
                return "Staff member must belong to the selected branch.";
        }
        return null;
    }

    public static void Apply(CommissionRule rule, CommissionRuleRequest request)
    {
        rule.Name = request.Name.Trim();
        rule.BranchId = request.BranchId;
        rule.ServiceId = request.ServiceId;
        rule.StaffId = request.StaffId;
        rule.CalculationType = request.CalculationType;
        rule.Value = request.Value;
        rule.Priority = request.Priority;
        rule.IsActive = request.IsActive;
    }

    public static CommissionRuleResponse ToResponse(CommissionRule rule) =>
        new(rule.Id, rule.Name, rule.BranchId, rule.ServiceId, rule.StaffId, rule.CalculationType,
            rule.Value, rule.Priority, rule.IsActive);
}
