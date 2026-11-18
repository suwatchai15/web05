using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MassagePlatform.WebApi.Data.Migrations.Platform
{
    /// <inheritdoc />
    public partial class AddTrialSignupPlan : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.InsertData(
                table: "Plans",
                columns: new[] { "Id", "Code", "Description", "IsActive", "MonthlyPrice", "Name" },
                values: new object[] { new Guid("b322eacf-d202-4d86-b0de-bce777f86ec9"), "TRIAL", "ทดลองใช้ฟีเจอร์ทั้งหมด ไม่มีค่าใช้จ่าย", true, 0m, "ทดลองใช้ฟรี 14 วัน" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DeleteData(
                table: "Plans",
                keyColumn: "Id",
                keyValue: new Guid("b322eacf-d202-4d86-b0de-bce777f86ec9"));
        }
    }
}
