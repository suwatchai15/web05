using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MassagePlatform.WebApi.Data.Migrations.Tenant
{
    /// <inheritdoc />
    public partial class AddSaleVoid : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Sales_AppointmentId",
                table: "Sales");

            migrationBuilder.DropCheckConstraint(
                name: "ck_sales_status",
                table: "Sales");

            migrationBuilder.AddColumn<string>(
                name: "VoidReason",
                table: "Sales",
                type: "character varying(500)",
                maxLength: 500,
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "VoidedAt",
                table: "Sales",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Sales_AppointmentId",
                table: "Sales",
                column: "AppointmentId",
                unique: true,
                filter: "\"Status\" = 'Paid'");

            migrationBuilder.AddCheckConstraint(
                name: "ck_sales_status",
                table: "Sales",
                sql: "\"Status\" IN ('Paid', 'Voided')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_sales_void",
                table: "Sales",
                sql: "(\"Status\" = 'Voided') = (\"VoidedAt\" IS NOT NULL AND \"VoidReason\" IS NOT NULL)");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Sales_AppointmentId",
                table: "Sales");

            migrationBuilder.DropCheckConstraint(
                name: "ck_sales_status",
                table: "Sales");

            migrationBuilder.DropCheckConstraint(
                name: "ck_sales_void",
                table: "Sales");

            migrationBuilder.DropColumn(
                name: "VoidReason",
                table: "Sales");

            migrationBuilder.DropColumn(
                name: "VoidedAt",
                table: "Sales");

            migrationBuilder.CreateIndex(
                name: "IX_Sales_AppointmentId",
                table: "Sales",
                column: "AppointmentId",
                unique: true);

            migrationBuilder.AddCheckConstraint(
                name: "ck_sales_status",
                table: "Sales",
                sql: "\"Status\" = 'Paid'");
        }
    }
}
