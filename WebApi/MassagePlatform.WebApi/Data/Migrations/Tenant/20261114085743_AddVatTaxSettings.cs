using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace MassagePlatform.WebApi.Data.Migrations.Tenant
{
    /// <inheritdoc />
    public partial class AddVatTaxSettings : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_sales_amounts",
                table: "Sales");

            migrationBuilder.AddColumn<decimal>(
                name: "TaxAmount",
                table: "Sales",
                type: "numeric(10,2)",
                precision: 10,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<decimal>(
                name: "TaxRate",
                table: "Sales",
                type: "numeric(5,2)",
                precision: 5,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.CreateTable(
                name: "TaxSettings",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    VatEnabled = table.Column<bool>(type: "boolean", nullable: false),
                    VatRate = table.Column<decimal>(type: "numeric(5,2)", precision: 5, scale: 2, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_TaxSettings", x => x.Id);
                    table.CheckConstraint("ck_tenant_tax_settings_singleton", "\"Id\" = 1");
                    table.CheckConstraint("ck_tenant_tax_settings_vat_rate", "\"VatRate\" BETWEEN 0 AND 100");
                });

            migrationBuilder.InsertData(
                table: "TaxSettings",
                columns: new[] { "Id", "VatEnabled", "VatRate" },
                values: new object[] { 1, false, 7m });

            migrationBuilder.AddCheckConstraint(
                name: "ck_sales_amounts",
                table: "Sales",
                sql: "\"Subtotal\" >= 0 AND \"Discount\" >= 0 AND \"TaxRate\" BETWEEN 0 AND 100 AND \"TaxAmount\" >= 0 AND \"Total\" >= 0 AND \"Total\" = \"Subtotal\" - \"Discount\" + \"TaxAmount\"");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "TaxSettings");

            migrationBuilder.DropCheckConstraint(
                name: "ck_sales_amounts",
                table: "Sales");

            migrationBuilder.DropColumn(
                name: "TaxAmount",
                table: "Sales");

            migrationBuilder.DropColumn(
                name: "TaxRate",
                table: "Sales");

            migrationBuilder.AddCheckConstraint(
                name: "ck_sales_amounts",
                table: "Sales",
                sql: "\"Subtotal\" >= 0 AND \"Discount\" >= 0 AND \"Total\" >= 0 AND \"Total\" = \"Subtotal\" - \"Discount\"");
        }
    }
}
