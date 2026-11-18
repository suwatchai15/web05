using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MassagePlatform.WebApi.Data.Migrations.Tenant
{
    /// <inheritdoc />
    public partial class AddMembershipPointsAndCommissionRules : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_sale_items_amounts",
                table: "SaleItems");

            migrationBuilder.AddColumn<int>(
                name: "EarnedPoints",
                table: "Sales",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "RedeemedPoints",
                table: "Sales",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<decimal>(
                name: "CommissionAmount",
                table: "SaleItems",
                type: "numeric(10,2)",
                precision: 10,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.CreateTable(
                name: "CommissionRules",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Name = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    BranchId = table.Column<Guid>(type: "uuid", nullable: true),
                    ServiceId = table.Column<Guid>(type: "uuid", nullable: true),
                    StaffId = table.Column<Guid>(type: "uuid", nullable: true),
                    CalculationType = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    Value = table.Column<decimal>(type: "numeric(10,2)", precision: 10, scale: 2, nullable: false),
                    Priority = table.Column<int>(type: "integer", nullable: false),
                    IsActive = table.Column<bool>(type: "boolean", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_CommissionRules", x => x.Id);
                    table.CheckConstraint("ck_commission_rules_percent", "\"CalculationType\" <> 'Percent' OR \"Value\" <= 100");
                    table.CheckConstraint("ck_commission_rules_type", "\"CalculationType\" IN ('Percent', 'Fixed')");
                    table.CheckConstraint("ck_commission_rules_value", "\"Value\" >= 0");
                    table.ForeignKey(
                        name: "FK_CommissionRules_Branches_BranchId",
                        column: x => x.BranchId,
                        principalTable: "Branches",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_CommissionRules_Services_ServiceId",
                        column: x => x.ServiceId,
                        principalTable: "Services",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_CommissionRules_Staff_StaffId",
                        column: x => x.StaffId,
                        principalTable: "Staff",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "CustomerPointEntries",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    CustomerId = table.Column<Guid>(type: "uuid", nullable: false),
                    SaleId = table.Column<Guid>(type: "uuid", nullable: true),
                    Points = table.Column<int>(type: "integer", nullable: false),
                    Reason = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_CustomerPointEntries", x => x.Id);
                    table.CheckConstraint("ck_customer_point_entries_nonzero", "\"Points\" <> 0");
                    table.ForeignKey(
                        name: "FK_CustomerPointEntries_Customers_CustomerId",
                        column: x => x.CustomerId,
                        principalTable: "Customers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_CustomerPointEntries_Sales_SaleId",
                        column: x => x.SaleId,
                        principalTable: "Sales",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "MembershipTiers",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    PointsPer100Baht = table.Column<decimal>(type: "numeric(10,4)", precision: 10, scale: 4, nullable: false),
                    BahtPerPoint = table.Column<decimal>(type: "numeric(10,4)", precision: 10, scale: 4, nullable: false),
                    IsActive = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_MembershipTiers", x => x.Id);
                    table.CheckConstraint("ck_membership_tiers_point_rates", "\"PointsPer100Baht\" > 0 AND \"BahtPerPoint\" > 0");
                });

            migrationBuilder.CreateTable(
                name: "CustomerMemberships",
                columns: table => new
                {
                    CustomerId = table.Column<Guid>(type: "uuid", nullable: false),
                    TierId = table.Column<Guid>(type: "uuid", nullable: false),
                    PointsBalance = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_CustomerMemberships", x => x.CustomerId);
                    table.CheckConstraint("ck_customer_membership_balance", "\"PointsBalance\" >= 0");
                    table.ForeignKey(
                        name: "FK_CustomerMemberships_Customers_CustomerId",
                        column: x => x.CustomerId,
                        principalTable: "Customers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_CustomerMemberships_MembershipTiers_TierId",
                        column: x => x.TierId,
                        principalTable: "MembershipTiers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.AddCheckConstraint(
                name: "ck_sale_items_amounts",
                table: "SaleItems",
                sql: "\"UnitPrice\" >= 0 AND \"LineTotal\" = \"UnitPrice\" * \"Quantity\" AND \"CommissionAmount\" >= 0");

            migrationBuilder.CreateIndex(
                name: "IX_CommissionRules_BranchId",
                table: "CommissionRules",
                column: "BranchId");

            migrationBuilder.CreateIndex(
                name: "IX_CommissionRules_ServiceId",
                table: "CommissionRules",
                column: "ServiceId");

            migrationBuilder.CreateIndex(
                name: "IX_CommissionRules_StaffId",
                table: "CommissionRules",
                column: "StaffId");

            migrationBuilder.CreateIndex(
                name: "IX_CustomerMemberships_TierId",
                table: "CustomerMemberships",
                column: "TierId");

            migrationBuilder.CreateIndex(
                name: "IX_CustomerPointEntries_CustomerId_CreatedAt",
                table: "CustomerPointEntries",
                columns: new[] { "CustomerId", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_CustomerPointEntries_SaleId",
                table: "CustomerPointEntries",
                column: "SaleId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "CommissionRules");

            migrationBuilder.DropTable(
                name: "CustomerMemberships");

            migrationBuilder.DropTable(
                name: "CustomerPointEntries");

            migrationBuilder.DropTable(
                name: "MembershipTiers");

            migrationBuilder.DropCheckConstraint(
                name: "ck_sale_items_amounts",
                table: "SaleItems");

            migrationBuilder.DropColumn(
                name: "EarnedPoints",
                table: "Sales");

            migrationBuilder.DropColumn(
                name: "RedeemedPoints",
                table: "Sales");

            migrationBuilder.DropColumn(
                name: "CommissionAmount",
                table: "SaleItems");

            migrationBuilder.AddCheckConstraint(
                name: "ck_sale_items_amounts",
                table: "SaleItems",
                sql: "\"UnitPrice\" >= 0 AND \"LineTotal\" = \"UnitPrice\" * \"Quantity\"");
        }
    }
}
