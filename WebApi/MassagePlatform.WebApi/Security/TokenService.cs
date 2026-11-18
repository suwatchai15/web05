using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using System.Globalization;
using Microsoft.IdentityModel.Tokens;

namespace MassagePlatform.WebApi.Security;

public sealed class TokenService(IConfiguration configuration)
{
    public string CreateTenantToken(Guid tenantId, Guid userId, string email, string role, int sessionVersion,
        string? fullName = null, string? phoneNumber = null)
    {
        var claims = new List<Claim>
        {
            new("tenant_id", tenantId.ToString()),
            new(ClaimTypes.NameIdentifier, userId.ToString()),
            new(ClaimTypes.Email, email),
            new(ClaimTypes.Role, role),
            new("user_version", sessionVersion.ToString(CultureInfo.InvariantCulture))
        };
        if (!string.IsNullOrWhiteSpace(fullName)) claims.Add(new Claim("full_name", fullName));
        if (!string.IsNullOrWhiteSpace(phoneNumber)) claims.Add(new Claim("phone_number", phoneNumber));
        return Create(claims);
    }

    public string CreatePlatformToken(string username) =>
        Create([new Claim(ClaimTypes.NameIdentifier, username), new Claim(ClaimTypes.Role, "PlatformAdmin")]);

    private string Create(IEnumerable<Claim> claims)
    {
        var key = configuration["Jwt:SigningKey"]!;
        var credentials = new SigningCredentials(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(key)),
            SecurityAlgorithms.HmacSha256);
        var token = new JwtSecurityToken(configuration["Jwt:Issuer"], configuration["Jwt:Audience"],
            claims, expires: DateTime.UtcNow.AddHours(8), signingCredentials: credentials);
        return new JwtSecurityTokenHandler().WriteToken(token);
    }
}
