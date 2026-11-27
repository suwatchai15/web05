using MassagePlatform.WebApi.Controllers;
using MassagePlatform.WebApi.Data;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Abstractions;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace MassagePlatform.WebApi.Tests;

public sealed class AppointmentConcurrencyTests
{
    [Fact]
    public void Appointment_uses_postgres_xmin_as_concurrency_token()
    {
        // Building the model needs no connection; the Npgsql provider decides how xmin is mapped.
        using var db = new TenantDbContext(new DbContextOptionsBuilder<TenantDbContext>()
            .UseNpgsql("Host=localhost;Database=model_only").Options);

        var xmin = db.Model.FindEntityType(typeof(Appointment))!.FindProperty("xmin")!;

        Assert.True(xmin.IsConcurrencyToken);
        Assert.Equal(typeof(uint), xmin.ClrType);
        Assert.Equal("xid", xmin.GetColumnType());
        Assert.True(xmin.IsShadowProperty()); // not serialized in API responses
    }

    [Fact]
    public void Concurrency_failure_becomes_409_with_thai_message()
    {
        var context = CreateContext(new DbUpdateConcurrencyException("stale"));

        new ConcurrencyConflictFilter().OnException(context);

        Assert.True(context.ExceptionHandled);
        var result = Assert.IsType<ConflictObjectResult>(context.Result);
        Assert.Contains("ถูกแก้ไขโดยผู้อื่น", result.Value!.ToString());
    }

    [Fact]
    public void Other_exceptions_are_left_alone()
    {
        var context = CreateContext(new DbUpdateException("other"));

        new ConcurrencyConflictFilter().OnException(context);

        Assert.False(context.ExceptionHandled);
        Assert.Null(context.Result);
    }

    private static ExceptionContext CreateContext(Exception exception) =>
        new(new ActionContext(new DefaultHttpContext(), new RouteData(), new ActionDescriptor()), [])
        {
            Exception = exception
        };
}
