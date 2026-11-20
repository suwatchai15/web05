using System.Security.Cryptography;
using System.Text;
using MassagePlatform.WebApi.Data;
using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Security;

/// <summary>Issues and redeems the single-use codes that carry a sign-in from the main domain to a shop subdomain.</summary>
public sealed class HandoffCodeService(PlatformDbContext platformDb)
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(5);

    public async Task<string> IssueAsync(Guid tenantId, Guid userId, CancellationToken cancellationToken)
    {
        var now = DateTimeOffset.UtcNow;
        await platformDb.HandoffCodes.Where(x => x.ExpiresAt <= now).ExecuteDeleteAsync(cancellationToken);

        var code = Base64UrlEncode(RandomNumberGenerator.GetBytes(32));
        platformDb.HandoffCodes.Add(new TenantHandoffCode
        {
            CodeHash = Hash(code),
            TenantId = tenantId,
            UserId = userId,
            ExpiresAt = now.Add(Lifetime)
        });
        await platformDb.SaveChangesAsync(cancellationToken);
        return code;
    }

    /// <summary>
    /// Consumes the code if it is unexpired and belongs to <paramref name="tenantId"/>; returns its user, or null.
    /// The delete decides the winner, so two concurrent redemptions of one code can't both succeed.
    /// </summary>
    public async Task<Guid?> RedeemAsync(Guid tenantId, string code, CancellationToken cancellationToken)
    {
        var hash = Hash(code);
        var now = DateTimeOffset.UtcNow;
        var handoff = await platformDb.HandoffCodes.AsNoTracking()
            .SingleOrDefaultAsync(x => x.CodeHash == hash && x.TenantId == tenantId && x.ExpiresAt > now,
                cancellationToken);
        if (handoff is null) return null;

        var deleted = await platformDb.HandoffCodes.Where(x => x.CodeHash == hash).ExecuteDeleteAsync(cancellationToken);
        return deleted == 1 ? handoff.UserId : null;
    }

    public static string Hash(string code) =>
        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(code)));

    private static string Base64UrlEncode(byte[] bytes) =>
        Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
}
