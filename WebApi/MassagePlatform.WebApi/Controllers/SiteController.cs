using MassagePlatform.WebApi.Data;
using MassagePlatform.WebApi.Tenancy;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Controllers;

/// <summary>Tells the shop app which site it was opened on: a shop subdomain or the bare base domain.</summary>
[ApiController]
[Route("api/site")]
public sealed class SiteController(PlatformDbContext platformDb, TenantHost tenantHost) : ControllerBase
{
    [HttpGet]
    [AllowAnonymous]
    public async Task<ActionResult<SiteResponse>> Get(CancellationToken cancellationToken)
    {
        var slug = tenantHost.SlugFor(Request);
        var shopName = slug is null
            ? null
            : await platformDb.Tenants.AsNoTracking()
                .Where(t => t.Slug == slug && t.IsActive)
                .Select(t => t.Name)
                .SingleOrDefaultAsync(cancellationToken);
        return Ok(new SiteResponse(tenantHost.BaseDomain, slug, shopName));
    }
}

/// <param name="TenantSlug">Shop slug from the host name, or null on the base domain.</param>
/// <param name="ShopName">Null when there is no slug or no active shop has it.</param>
public sealed record SiteResponse(string BaseDomain, string? TenantSlug, string? ShopName);
