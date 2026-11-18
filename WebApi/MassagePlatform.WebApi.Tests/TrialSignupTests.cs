using System.Reflection;
using MassagePlatform.WebApi.Controllers;
using MassagePlatform.WebApi.Data.Migrations.Platform;
using MassagePlatform.WebApi.Data.Migrations.Tenant;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.EntityFrameworkCore.Migrations.Operations;
using Xunit;

namespace MassagePlatform.WebApi.Tests;

public sealed class TrialSignupTests
{
    [Theory]
    [InlineData("Massage Flow", "massage-flow-")]
    [InlineData("ร้านนวด", "shop-")]
    public void Generates_valid_unique_shop_codes(string businessName, string expectedPrefix)
    {
        var first = TrialSignupSlug.Create(businessName);
        var second = TrialSignupSlug.Create(businessName);

        Assert.StartsWith(expectedPrefix, first);
        Assert.Matches("^[a-z0-9-]{1,63}$", first);
        Assert.InRange(first.Length, 8, 63);
        Assert.NotEqual(first, second);
    }

    [Fact]
    public void Platform_migration_seeds_a_free_trial_plan()
    {
        var migrationBuilder = new MigrationBuilder("Npgsql.EntityFrameworkCore.PostgreSQL");
        var up = typeof(AddTrialSignupPlan).GetMethod("Up", BindingFlags.Instance | BindingFlags.NonPublic)!;
        up.Invoke(new AddTrialSignupPlan(), [migrationBuilder]);

        var seed = Assert.Single(migrationBuilder.Operations.OfType<InsertDataOperation>());
        Assert.Equal("Plans", seed.Table);
        Assert.Contains("TRIAL", seed.Values.Cast<object>());
    }

    [Fact]
    public void Tenant_migration_adds_optional_owner_contact_fields()
    {
        var migrationBuilder = new MigrationBuilder("Npgsql.EntityFrameworkCore.PostgreSQL");
        var up = typeof(AddTenantOwnerContact).GetMethod("Up", BindingFlags.Instance | BindingFlags.NonPublic)!;
        up.Invoke(new AddTenantOwnerContact(), [migrationBuilder]);

        var columns = migrationBuilder.Operations.OfType<AddColumnOperation>().ToList();
        Assert.Contains(columns, column => column.Name == "FullName" && column.Table == "Users" && column.IsNullable);
        Assert.Contains(columns, column => column.Name == "PhoneNumber" && column.Table == "Users" && column.IsNullable);
    }
}
