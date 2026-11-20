using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MassagePlatform.WebApi.Data.Migrations.Platform
{
    /// <inheritdoc />
    public partial class AddPlanLimitsAndRenewals : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_platform_plans_monthly_price",
                table: "Plans");

            migrationBuilder.RenameColumn(
                name: "MonthlyPrice",
                table: "Plans",
                newName: "Price");

            migrationBuilder.AddColumn<int>(
                name: "BillingCycleMonths",
                table: "Plans",
                type: "integer",
                nullable: false,
                defaultValue: 1);

            migrationBuilder.AddColumn<int>(
                name: "MaxBillsPerDay",
                table: "Plans",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "MaxBranches",
                table: "Plans",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "MaxUsers",
                table: "Plans",
                type: "integer",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "RenewalRequests",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    TenantId = table.Column<Guid>(type: "uuid", nullable: false),
                    PlanId = table.Column<Guid>(type: "uuid", nullable: true),
                    PlanName = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    UnitPrice = table.Column<decimal>(type: "numeric(10,2)", precision: 10, scale: 2, nullable: false),
                    Cycles = table.Column<int>(type: "integer", nullable: false),
                    Months = table.Column<int>(type: "integer", nullable: false),
                    Amount = table.Column<decimal>(type: "numeric(12,2)", precision: 12, scale: 2, nullable: false),
                    PaymentMethod = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: false),
                    PaymentReference = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: true),
                    Status = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: false),
                    RejectionReason = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    RequestedBy = table.Column<string>(type: "character varying(254)", maxLength: 254, nullable: true),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    ReviewedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    NewEndsAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RenewalRequests", x => x.Id);
                    table.CheckConstraint("ck_renewal_requests_amount", "\"Amount\" >= 0 AND \"UnitPrice\" >= 0");
                    table.CheckConstraint("ck_renewal_requests_cycles", "\"Cycles\" BETWEEN 1 AND 24");
                    table.CheckConstraint("ck_renewal_requests_status", "\"Status\" IN ('Pending', 'Confirmed', 'Rejected')");
                    table.ForeignKey(
                        name: "FK_RenewalRequests_Plans_PlanId",
                        column: x => x.PlanId,
                        principalTable: "Plans",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                    table.ForeignKey(
                        name: "FK_RenewalRequests_Tenants_TenantId",
                        column: x => x.TenantId,
                        principalTable: "Tenants",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.UpdateData(
                table: "Plans",
                keyColumn: "Id",
                keyValue: new Guid("b322eacf-d202-4d86-b0de-bce777f86ec9"),
                columns: new[] { "BillingCycleMonths", "MaxBillsPerDay", "MaxBranches", "MaxUsers" },
                values: new object[] { 1, null, null, null });

            migrationBuilder.AddCheckConstraint(
                name: "ck_platform_plans_billing_cycle",
                table: "Plans",
                sql: "\"BillingCycleMonths\" BETWEEN 1 AND 36");

            migrationBuilder.AddCheckConstraint(
                name: "ck_platform_plans_limits",
                table: "Plans",
                sql: "(\"MaxBranches\" IS NULL OR \"MaxBranches\" >= 1) AND (\"MaxUsers\" IS NULL OR \"MaxUsers\" >= 1) AND (\"MaxBillsPerDay\" IS NULL OR \"MaxBillsPerDay\" >= 1)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_platform_plans_price",
                table: "Plans",
                sql: "\"Price\" >= 0");

            migrationBuilder.CreateIndex(
                name: "IX_RenewalRequests_PlanId",
                table: "RenewalRequests",
                column: "PlanId");

            migrationBuilder.CreateIndex(
                name: "IX_RenewalRequests_Status_CreatedAt",
                table: "RenewalRequests",
                columns: new[] { "Status", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_RenewalRequests_TenantId_CreatedAt",
                table: "RenewalRequests",
                columns: new[] { "TenantId", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "ux_renewal_requests_one_pending_per_tenant",
                table: "RenewalRequests",
                column: "TenantId",
                unique: true,
                filter: "\"Status\" = 'Pending'");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "RenewalRequests");

            migrationBuilder.DropCheckConstraint(
                name: "ck_platform_plans_billing_cycle",
                table: "Plans");

            migrationBuilder.DropCheckConstraint(
                name: "ck_platform_plans_limits",
                table: "Plans");

            migrationBuilder.DropCheckConstraint(
                name: "ck_platform_plans_price",
                table: "Plans");

            migrationBuilder.DropColumn(
                name: "BillingCycleMonths",
                table: "Plans");

            migrationBuilder.DropColumn(
                name: "MaxBillsPerDay",
                table: "Plans");

            migrationBuilder.DropColumn(
                name: "MaxBranches",
                table: "Plans");

            migrationBuilder.DropColumn(
                name: "MaxUsers",
                table: "Plans");

            migrationBuilder.RenameColumn(
                name: "Price",
                table: "Plans",
                newName: "MonthlyPrice");

            migrationBuilder.AddCheckConstraint(
                name: "ck_platform_plans_monthly_price",
                table: "Plans",
                sql: "\"MonthlyPrice\" >= 0");
        }
    }
}
