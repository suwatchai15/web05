using System.Reflection;
using MassagePlatform.WebApi.Data.Migrations.Tenant;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.EntityFrameworkCore.Migrations.Operations;
using Xunit;

namespace MassagePlatform.WebApi.Tests;

public sealed class TenantSchemaMigrationTests
{
    [Fact]
    public void Tenant_migration_enforces_staff_and_room_overlap_constraints()
    {
        var migrationBuilder = new MigrationBuilder("Npgsql.EntityFrameworkCore.PostgreSQL");
        var up = typeof(InitialTenantSchema).GetMethod("Up", BindingFlags.Instance | BindingFlags.NonPublic)!;
        up.Invoke(new InitialTenantSchema(), [migrationBuilder]);

        var sql = string.Join(Environment.NewLine,
            migrationBuilder.Operations.OfType<SqlOperation>().Select(operation => operation.Sql));

        Assert.Contains("ex_appointments_staff_schedule", sql);
        Assert.Contains("ex_appointments_room_schedule", sql);
        Assert.Contains("tstzrange", sql);
        Assert.Contains("Status\" <> 'Cancelled'", sql);
    }

    [Fact]
    public void Staff_schedule_migration_stores_weekly_shifts_and_date_overrides()
    {
        var migrationBuilder = new MigrationBuilder("Npgsql.EntityFrameworkCore.PostgreSQL");
        var up = typeof(AddStaffSchedules).GetMethod("Up", BindingFlags.Instance | BindingFlags.NonPublic)!;
        up.Invoke(new AddStaffSchedules(), [migrationBuilder]);

        var sql = string.Join(Environment.NewLine,
            migrationBuilder.Operations.OfType<SqlOperation>().Select(operation => operation.Sql));

        Assert.Contains("\"WeeklyScheduleShifts\"", sql);
        Assert.Contains("\"DayOfWeek\" BETWEEN 1 AND 7", sql);
        Assert.Contains("time without time zone", sql);
        Assert.Contains("\"StaffScheduleExceptions\"", sql);
        Assert.Contains("\"Date\" date NOT NULL", sql);
        Assert.Contains("\"IsDayOff\" boolean NOT NULL", sql);
        Assert.Contains("\"ScheduleExceptionShifts\"", sql);
        Assert.Contains("ON DELETE CASCADE", sql);
        Assert.Contains("UNIQUE INDEX \"IX_StaffScheduleExceptions_StaffId_Date\"", sql);
    }

    [Fact]
    public void Pos_sales_migration_persists_sales_and_historical_service_prices()
    {
        var migrationBuilder = new MigrationBuilder("Npgsql.EntityFrameworkCore.PostgreSQL");
        var up = typeof(AddPosSales).GetMethod("Up", BindingFlags.Instance | BindingFlags.NonPublic)!;
        up.Invoke(new AddPosSales(), [migrationBuilder]);

        var tables = migrationBuilder.Operations.OfType<CreateTableOperation>().ToDictionary(x => x.Name);
        var sales = tables["Sales"];
        var saleItems = tables["SaleItems"];

        Assert.Contains(sales.Columns, column => column.Name == "PaymentMethod");
        Assert.Contains(sales.Columns, column => column.Name == "Total");
        Assert.Contains(sales.CheckConstraints, constraint => constraint.Name == "ck_sales_payment_method");
        Assert.Contains(sales.CheckConstraints, constraint => constraint.Name == "ck_sales_amounts");
        Assert.Contains(saleItems.Columns, column => column.Name == "ServiceName");
        Assert.Contains(saleItems.Columns, column => column.Name == "UnitPrice");
        Assert.Contains(saleItems.Columns, column => column.Name == "Quantity");
        Assert.Contains(saleItems.CheckConstraints, constraint => constraint.Name == "ck_sale_items_quantity");
    }

    [Fact]
    public void Vat_migration_seeds_disabled_settings_and_preserves_historical_sale_totals()
    {
        var migrationBuilder = new MigrationBuilder("Npgsql.EntityFrameworkCore.PostgreSQL");
        var up = typeof(AddVatTaxSettings).GetMethod("Up", BindingFlags.Instance | BindingFlags.NonPublic)!;
        up.Invoke(new AddVatTaxSettings(), [migrationBuilder]);

        var taxSettings = Assert.Single(migrationBuilder.Operations.OfType<CreateTableOperation>(),
            operation => operation.Name == "TaxSettings");
        Assert.Contains(taxSettings.Columns, column => column.Name == "Id");
        Assert.Contains(taxSettings.CheckConstraints,
            constraint => constraint.Name == "ck_tenant_tax_settings_singleton");

        var taxColumns = migrationBuilder.Operations.OfType<AddColumnOperation>()
            .Where(operation => operation.Table == "Sales")
            .ToDictionary(operation => operation.Name);
        Assert.Equal(0m, taxColumns["TaxAmount"].DefaultValue);
        Assert.Equal(0m, taxColumns["TaxRate"].DefaultValue);

        var seed = Assert.Single(migrationBuilder.Operations.OfType<InsertDataOperation>(),
            operation => operation.Table == "TaxSettings");
        Assert.Equal(1, seed.Values[0, 0]);
        Assert.Equal(false, seed.Values[0, 1]);
        Assert.Equal(7m, seed.Values[0, 2]);

        var amountConstraint = Assert.Single(migrationBuilder.Operations.OfType<AddCheckConstraintOperation>(),
            operation => operation.Name == "ck_sales_amounts");
        Assert.Contains("\"Total\" = \"Subtotal\" - \"Discount\" + \"TaxAmount\"", amountConstraint.Sql);
    }

    [Fact]
    public void Finance_migration_persists_document_snapshots_and_audit_links()
    {
        var migrationBuilder = new MigrationBuilder("Npgsql.EntityFrameworkCore.PostgreSQL");
        var up = typeof(AddFinanceDocuments).GetMethod("Up", BindingFlags.Instance | BindingFlags.NonPublic)!;
        up.Invoke(new AddFinanceDocuments(), [migrationBuilder]);

        var documents = Assert.Single(migrationBuilder.Operations.OfType<CreateTableOperation>(),
            operation => operation.Name == "FinancialDocuments");
        var columns = documents.Columns.Select(column => column.Name).ToHashSet();
        Assert.Contains("DocumentNumber", columns);
        Assert.Contains("DocumentType", columns);
        Assert.Contains("SaleId", columns);
        Assert.Contains("SellerTaxId", columns);
        Assert.Contains("BuyerName", columns);
        Assert.Contains("CancellationReason", columns);
        Assert.Contains("ReissueReason", columns);
        Assert.Contains(documents.CheckConstraints,
            constraint => constraint.Name == "ck_financial_documents_status");
        Assert.Contains(documents.CheckConstraints,
            constraint => constraint.Name == "ck_financial_documents_type");

        var documentNumbers = Assert.Single(migrationBuilder.Operations.OfType<CreateIndexOperation>(),
            operation => operation.Name == "IX_FinancialDocuments_DocumentNumber");
        Assert.True(documentNumbers.IsUnique);
        var sellerTaxId = Assert.Single(migrationBuilder.Operations.OfType<AddColumnOperation>(),
            operation => operation.Table == "TaxSettings" && operation.Name == "SellerTaxId");
        Assert.Equal("", sellerTaxId.DefaultValue);
    }

    [Fact]
    public void Demo_seed_migration_adds_an_idempotency_marker_table()
    {
        var migrationBuilder = new MigrationBuilder("Npgsql.EntityFrameworkCore.PostgreSQL");
        var up = typeof(AddTenantDemoSeed).GetMethod("Up", BindingFlags.Instance | BindingFlags.NonPublic)!;
        up.Invoke(new AddTenantDemoSeed(), [migrationBuilder]);

        var table = Assert.Single(migrationBuilder.Operations.OfType<CreateTableOperation>());
        Assert.Equal("DemoSeeds", table.Name);
        Assert.Contains(table.Columns, column => column.Name == "Version");
        Assert.Contains(table.Columns, column => column.Name == "CreatedAt");
    }

    [Fact]
    public void Sale_void_migration_allows_voided_sales_and_repaying_their_appointment()
    {
        var migrationBuilder = new MigrationBuilder("Npgsql.EntityFrameworkCore.PostgreSQL");
        var up = typeof(AddSaleVoid).GetMethod("Up", BindingFlags.Instance | BindingFlags.NonPublic)!;
        up.Invoke(new AddSaleVoid(), [migrationBuilder]);

        var columns = migrationBuilder.Operations.OfType<AddColumnOperation>()
            .Where(operation => operation.Table == "Sales").Select(operation => operation.Name).ToHashSet();
        Assert.Contains("VoidedAt", columns);
        Assert.Contains("VoidReason", columns);

        var checks = migrationBuilder.Operations.OfType<AddCheckConstraintOperation>().ToDictionary(x => x.Name);
        Assert.Contains("'Voided'", checks["ck_sales_status"].Sql);
        Assert.Contains("\"VoidedAt\" IS NOT NULL", checks["ck_sales_void"].Sql);

        // Only a paid sale may hold an appointment, so a voided booking can be paid again.
        var appointmentIndex = Assert.Single(migrationBuilder.Operations.OfType<CreateIndexOperation>(),
            operation => operation.Name == "IX_Sales_AppointmentId");
        Assert.True(appointmentIndex.IsUnique);
        Assert.Equal("\"Status\" = 'Paid'", appointmentIndex.Filter);
    }
}
