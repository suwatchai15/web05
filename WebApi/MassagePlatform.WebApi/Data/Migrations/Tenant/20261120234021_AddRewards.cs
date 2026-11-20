using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MassagePlatform.WebApi.Data.Migrations.Tenant
{
    /// <inheritdoc />
    public partial class AddRewards : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<decimal>(
                name: "RewardDiscount",
                table: "Sales",
                type: "numeric(10,2)",
                precision: 10,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<Guid>(
                name: "RewardId",
                table: "Sales",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "RewardName",
                table: "Sales",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "RewardPoints",
                table: "Sales",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.CreateTable(
                name: "Rewards",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    Description = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: false),
                    Kind = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: false),
                    PointCost = table.Column<int>(type: "integer", nullable: false),
                    DiscountAmount = table.Column<decimal>(type: "numeric(10,2)", precision: 10, scale: 2, nullable: false),
                    ServiceId = table.Column<Guid>(type: "uuid", nullable: true),
                    MaxRedemptions = table.Column<int>(type: "integer", nullable: false),
                    RedeemedCount = table.Column<int>(type: "integer", nullable: false),
                    MinimumTierId = table.Column<Guid>(type: "uuid", nullable: true),
                    IsActive = table.Column<bool>(type: "boolean", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Rewards", x => x.Id);
                    table.CheckConstraint("ck_rewards_counts", "\"PointCost\" > 0 AND \"MaxRedemptions\" >= 0 AND \"RedeemedCount\" >= 0");
                    table.CheckConstraint("ck_rewards_kind", "\"Kind\" IN ('FreeService', 'Discount')");
                    table.CheckConstraint("ck_rewards_value", "(\"Kind\" = 'FreeService' AND \"ServiceId\" IS NOT NULL AND \"DiscountAmount\" = 0) OR (\"Kind\" = 'Discount' AND \"ServiceId\" IS NULL AND \"DiscountAmount\" > 0)");
                    table.ForeignKey(
                        name: "FK_Rewards_MembershipTiers_MinimumTierId",
                        column: x => x.MinimumTierId,
                        principalTable: "MembershipTiers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_Rewards_Services_ServiceId",
                        column: x => x.ServiceId,
                        principalTable: "Services",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Sales_RewardId",
                table: "Sales",
                column: "RewardId");

            migrationBuilder.AddCheckConstraint(
                name: "ck_sales_reward",
                table: "Sales",
                sql: "\"RewardDiscount\" >= 0 AND \"RewardPoints\" >= 0 AND \"RewardDiscount\" <= \"Discount\" AND (\"RewardId\" IS NULL) = (\"RewardName\" IS NULL) AND (\"RewardId\" IS NOT NULL OR (\"RewardDiscount\" = 0 AND \"RewardPoints\" = 0))");

            migrationBuilder.CreateIndex(
                name: "IX_Rewards_MinimumTierId",
                table: "Rewards",
                column: "MinimumTierId");

            migrationBuilder.CreateIndex(
                name: "IX_Rewards_ServiceId",
                table: "Rewards",
                column: "ServiceId");

            migrationBuilder.AddForeignKey(
                name: "FK_Sales_Rewards_RewardId",
                table: "Sales",
                column: "RewardId",
                principalTable: "Rewards",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Sales_Rewards_RewardId",
                table: "Sales");

            migrationBuilder.DropTable(
                name: "Rewards");

            migrationBuilder.DropIndex(
                name: "IX_Sales_RewardId",
                table: "Sales");

            migrationBuilder.DropCheckConstraint(
                name: "ck_sales_reward",
                table: "Sales");

            migrationBuilder.DropColumn(
                name: "RewardDiscount",
                table: "Sales");

            migrationBuilder.DropColumn(
                name: "RewardId",
                table: "Sales");

            migrationBuilder.DropColumn(
                name: "RewardName",
                table: "Sales");

            migrationBuilder.DropColumn(
                name: "RewardPoints",
                table: "Sales");
        }
    }
}
