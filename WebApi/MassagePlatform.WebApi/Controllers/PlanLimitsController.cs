using MassagePlatform.WebApi.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace MassagePlatform.WebApi.Controllers;

/// <summary>
/// The shop's plan limits and usage for every signed-in role (POS staff included), so the client can disable
/// adding branches, users or bills before the API refuses them. The API still enforces the limits itself.
/// </summary>
[ApiController, Authorize(Roles = "Owner,Manager,Staff")]
[Route("api/plan-limits")]
public sealed class PlanLimitsController(PlanLimits planLimits) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<PlanLimitsStatus>> Get(CancellationToken ct) => Ok(await planLimits.StatusAsync(ct));
}
