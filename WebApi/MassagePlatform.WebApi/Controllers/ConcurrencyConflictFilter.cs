using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.EntityFrameworkCore;

namespace MassagePlatform.WebApi.Controllers;

/// <summary>
/// Turns a failed optimistic-concurrency check (e.g. an appointment's xmin changed since it was read)
/// into a 409 with a Thai message, so the client reloads instead of silently overwriting someone else's change.
/// </summary>
public sealed class ConcurrencyConflictFilter : IExceptionFilter
{
    public void OnException(ExceptionContext context)
    {
        if (context.Exception is not DbUpdateConcurrencyException) return;
        context.Result = new ConflictObjectResult(new { error = "ข้อมูลนี้ถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดข้อมูลใหม่แล้วลองอีกครั้ง" });
        context.ExceptionHandled = true;
    }
}
