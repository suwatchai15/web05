using MassagePlatform.WebApi.Controllers;
using MassagePlatform.WebApi.Data;
using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Services;

public static class CommissionRuleManagement
{
    /// <param name="existing">The rule being updated. Ids it already references only need to exist, not be active,
    /// so a rule for a since-deactivated branch, service or staff member can still be edited or switched off.</param>
    public static async Task<string?> ValidateAsync(TenantDbContext db, CommissionRuleRequest request,
        CancellationToken ct, CommissionRule? existing = null)
    {
        if (request.CalculationType is not ("Percent" or "Fixed"))
            return "รูปแบบการคำนวณต้องเป็นเปอร์เซ็นต์หรือจำนวนเงินคงที่";
        if (request.Value < 0 || (request.CalculationType == "Percent" && request.Value > 100))
            return "ค่าคอมมิชชันต้องไม่ติดลบ และเปอร์เซ็นต์ต้องไม่เกิน 100";
        var keepBranch = existing is not null && request.BranchId == existing.BranchId;
        var keepService = existing is not null && request.ServiceId == existing.ServiceId;
        var keepStaff = existing is not null && request.StaffId == existing.StaffId;
        if (request.BranchId.HasValue &&
            !await db.Branches.AnyAsync(x => x.Id == request.BranchId && (keepBranch || x.IsActive), ct))
            return "ไม่พบสาขานี้ หรือสาขาถูกปิดใช้งาน";
        if (request.ServiceId.HasValue &&
            !await db.Services.AnyAsync(x => x.Id == request.ServiceId && (keepService || x.IsActive), ct))
            return "ไม่พบบริการนี้ หรือบริการถูกปิดใช้งาน";
        if (request.StaffId.HasValue)
        {
            var staff = await db.Staff.AsNoTracking()
                .SingleOrDefaultAsync(x => x.Id == request.StaffId && (keepStaff || x.IsActive), ct);
            if (staff is null) return "ไม่พบหมอนวดนี้ หรือหมอนวดถูกปิดใช้งาน";
            if (request.BranchId.HasValue && staff.BranchId != request.BranchId)
                return "หมอนวดต้องอยู่ในสาขาที่เลือก";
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
