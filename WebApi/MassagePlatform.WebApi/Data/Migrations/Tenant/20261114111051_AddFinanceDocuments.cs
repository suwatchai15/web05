using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MassagePlatform.WebApi.Data.Migrations.Tenant
{
    /// <inheritdoc />
    public partial class AddFinanceDocuments : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "SellerAddress",
                table: "TaxSettings",
                type: "character varying(500)",
                maxLength: 500,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "SellerBranchCode",
                table: "TaxSettings",
                type: "character varying(5)",
                maxLength: 5,
                nullable: false,
                defaultValue: "00000");

            migrationBuilder.AddColumn<string>(
                name: "SellerName",
                table: "TaxSettings",
                type: "character varying(200)",
                maxLength: 200,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "SellerPhone",
                table: "TaxSettings",
                type: "character varying(40)",
                maxLength: 40,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "SellerTaxId",
                table: "TaxSettings",
                type: "character varying(13)",
                maxLength: 13,
                nullable: false,
                defaultValue: "");

            migrationBuilder.CreateTable(
                name: "FinancialDocuments",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    SaleId = table.Column<Guid>(type: "uuid", nullable: false),
                    ReplacesDocumentId = table.Column<Guid>(type: "uuid", nullable: true),
                    DocumentNumber = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    DocumentType = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: false),
                    Status = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    IssuedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    SellerName = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    SellerTaxId = table.Column<string>(type: "character varying(13)", maxLength: 13, nullable: false),
                    SellerAddress = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: false),
                    SellerPhone = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
                    SellerBranchCode = table.Column<string>(type: "character varying(5)", maxLength: 5, nullable: false),
                    BuyerType = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    BuyerName = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    BuyerTaxId = table.Column<string>(type: "character varying(13)", maxLength: 13, nullable: true),
                    BuyerAddress = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    BuyerBranchCode = table.Column<string>(type: "character varying(5)", maxLength: 5, nullable: true),
                    CancellationReason = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    CancelledAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    ReissueReason = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_FinancialDocuments", x => x.Id);
                    table.CheckConstraint("ck_financial_documents_buyer_type", "\"BuyerType\" IN ('Individual', 'Juristic')");
                    table.CheckConstraint("ck_financial_documents_status", "\"Status\" IN ('Issued', 'Cancelled')");
                    table.CheckConstraint("ck_financial_documents_type", "\"DocumentType\" IN ('Receipt', 'TaxInvoice', 'ReceiptTaxInvoice')");
                    table.ForeignKey(
                        name: "FK_FinancialDocuments_FinancialDocuments_ReplacesDocumentId",
                        column: x => x.ReplacesDocumentId,
                        principalTable: "FinancialDocuments",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_FinancialDocuments_Sales_SaleId",
                        column: x => x.SaleId,
                        principalTable: "Sales",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.UpdateData(
                table: "TaxSettings",
                keyColumn: "Id",
                keyValue: 1,
                columns: new[] { "SellerAddress", "SellerBranchCode", "SellerName", "SellerPhone", "SellerTaxId" },
                values: new object[] { "", "00000", "", "", "" });

            migrationBuilder.CreateIndex(
                name: "IX_FinancialDocuments_DocumentNumber",
                table: "FinancialDocuments",
                column: "DocumentNumber",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_FinancialDocuments_IssuedAt",
                table: "FinancialDocuments",
                column: "IssuedAt");

            migrationBuilder.CreateIndex(
                name: "IX_FinancialDocuments_ReplacesDocumentId",
                table: "FinancialDocuments",
                column: "ReplacesDocumentId");

            migrationBuilder.CreateIndex(
                name: "IX_FinancialDocuments_SaleId_DocumentType",
                table: "FinancialDocuments",
                columns: new[] { "SaleId", "DocumentType" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "FinancialDocuments");

            migrationBuilder.DropColumn(
                name: "SellerAddress",
                table: "TaxSettings");

            migrationBuilder.DropColumn(
                name: "SellerBranchCode",
                table: "TaxSettings");

            migrationBuilder.DropColumn(
                name: "SellerName",
                table: "TaxSettings");

            migrationBuilder.DropColumn(
                name: "SellerPhone",
                table: "TaxSettings");

            migrationBuilder.DropColumn(
                name: "SellerTaxId",
                table: "TaxSettings");
        }
    }
}
