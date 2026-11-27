using System.Text;
using MassagePlatform.WebApi.Controllers;
using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Security;
using MassagePlatform.WebApi.Services;
using MassagePlatform.WebApi.Tenancy;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.IdentityModel.Tokens;
using System.Threading.RateLimiting;

var builder = WebApplication.CreateBuilder(args);

var platformConnection = Required(builder.Configuration, "ConnectionStrings:Platform");
Required(builder.Configuration, "TenantDatabase:AdminConnectionString");
var signingKey = Required(builder.Configuration, "Jwt:SigningKey");
var issuer = Required(builder.Configuration, "Jwt:Issuer");
var audience = Required(builder.Configuration, "Jwt:Audience");
Required(builder.Configuration, "Platform:AdminUsername");
Required(builder.Configuration, "Platform:AdminPasswordHash");
Required(builder.Configuration, "Tenancy:BaseDomain");
if (Encoding.UTF8.GetByteCount(signingKey) < 32)
    throw new InvalidOperationException("Jwt:SigningKey must contain at least 32 UTF-8 bytes.");

builder.Services.AddControllers(options => options.Filters.Add<ConcurrencyConflictFilter>());
builder.Services.AddOpenApi();
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    // Shop and platform-admin logins: slows password guessing from one address. Partitioned per address *and*
    // shop (or "platform"), so devices of different shops behind one NAT don't share a single budget.
    options.AddPolicy("login", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            LoginRateLimit.PartitionKey(context, context.RequestServices.GetRequiredService<TenantHost>().BaseDomain),
            _ => new FixedWindowRateLimiterOptions
            {
                AutoReplenishment = true,
                PermitLimit = 10,
                QueueLimit = 0,
                Window = TimeSpan.FromMinutes(5)
            }));
    options.AddPolicy("trial-signup", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                AutoReplenishment = true,
                PermitLimit = 5,
                QueueLimit = 0,
                Window = TimeSpan.FromHours(1)
            }));
});
builder.Services.AddDbContext<PlatformDbContext>(options => options.UseNpgsql(platformConnection));
builder.Services.AddDbContext<TenantDbContext>((services, options) =>
{
    var scope = services.GetRequiredService<TenantScope>();
    if (scope.DatabaseName is null)
        throw new InvalidOperationException("Tenant database requested before tenant resolution.");
    var database = services.GetRequiredService<TenantDatabase>();
    options.UseNpgsql(database.ConnectionString(scope.DatabaseName));
});
builder.Services.AddScoped<TenantScope>();
builder.Services.AddSingleton<TenantDatabase>();
builder.Services.AddSingleton<TenantHost>();
builder.Services.AddScoped<HandoffCodeService>();
builder.Services.AddScoped<PlanLimits>();
builder.Services.AddSingleton<RenewalSlipStore>();
builder.Services.AddScoped<TenantResolutionMiddleware>();
builder.Services.AddScoped<TenantUserStatusMiddleware>();
builder.Services.AddScoped<TenantProvisioner>();
builder.Services.AddScoped<TokenService>();
builder.Services.AddScoped<IPasswordHasher<PlatformCredential>, PasswordHasher<PlatformCredential>>();
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(options =>
{
    options.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true, ValidIssuer = issuer,
        ValidateAudience = true, ValidAudience = audience,
        ValidateIssuerSigningKey = true,
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(signingKey)),
        ValidateLifetime = true, ClockSkew = TimeSpan.FromSeconds(30),
        RoleClaimType = System.Security.Claims.ClaimTypes.Role,
        NameClaimType = System.Security.Claims.ClaimTypes.NameIdentifier
    };
});
builder.Services.AddAuthorization();

// Behind a reverse proxy, take the client IP from X-Forwarded-For so per-IP rate limits apply per visitor,
// and the original host from X-Forwarded-Host, since the shop is resolved from the host name.
// Only loopback proxies are trusted by default; list others under ForwardedHeaders:KnownProxies.
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto |
        ForwardedHeaders.XForwardedHost;
    foreach (var proxy in builder.Configuration.GetSection("ForwardedHeaders:KnownProxies").Get<string[]>() ?? [])
        options.KnownProxies.Add(System.Net.IPAddress.Parse(proxy));
});

var app = builder.Build();

await using (var scope = app.Services.CreateAsyncScope())
{
    var platformDb = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
    await platformDb.Database.MigrateAsync();
    var tenantDatabase = scope.ServiceProvider.GetRequiredService<TenantDatabase>();
    var tenants = await platformDb.Tenants.AsNoTracking().Where(t => t.IsActive).ToListAsync();
    foreach (var tenant in tenants)
    {
        // One broken shop database must not keep the API down for every other shop and the platform admin.
        try
        {
            var options = new DbContextOptionsBuilder<TenantDbContext>()
                .UseNpgsql(tenantDatabase.ConnectionString(tenant.DatabaseName)).Options;
            await using var tenantDb = new TenantDbContext(options);
            await tenantDb.Database.MigrateAsync();
        }
        catch (Exception exception)
        {
            app.Logger.LogError(exception,
                "Migrating tenant database {DatabaseName} for tenant {TenantSlug} failed; its requests will fail until it is fixed.",
                tenant.DatabaseName, tenant.Slug);
        }
    }
}

if (app.Environment.IsDevelopment()) app.MapOpenApi();

app.UseForwardedHeaders();
app.UseAuthentication();
app.UseRateLimiter();
app.UseMiddleware<TenantResolutionMiddleware>();
app.UseMiddleware<TenantUserStatusMiddleware>();
app.UseAuthorization();
app.MapControllers();
app.Run();

static string Required(IConfiguration configuration, string key)
{
    var value = configuration[key];
    if (string.IsNullOrWhiteSpace(value))
        throw new InvalidOperationException($"Missing required configuration: {key}");
    return value;
}

public partial class Program;
