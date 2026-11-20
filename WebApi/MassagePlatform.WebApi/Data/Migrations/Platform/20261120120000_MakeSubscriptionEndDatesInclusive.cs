using MassagePlatform.WebApi.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MassagePlatform.WebApi.Data.Migrations.Platform
{
    /// <summary>
    /// The platform admin used to save an end date as Bangkok midnight at the start of the picked day, so a shop
    /// lost access on the very day the admin picked. End dates are now inclusive (access ends at the following
    /// midnight); move existing midnight ends one day later so they keep the day the admin chose.
    /// Data-only: the model is unchanged, so there is no designer file or snapshot change.
    /// </summary>
    [DbContext(typeof(PlatformDbContext))]
    [Migration("20261120120000_MakeSubscriptionEndDatesInclusive")]
    public partial class MakeSubscriptionEndDatesInclusive : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                UPDATE "Subscriptions"
                SET "EndsAt" = "EndsAt" + INTERVAL '1 day'
                WHERE "EndsAt" IS NOT NULL
                  AND ("EndsAt" AT TIME ZONE 'Asia/Bangkok')::time = TIME '00:00';
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                UPDATE "Subscriptions"
                SET "EndsAt" = "EndsAt" - INTERVAL '1 day'
                WHERE "EndsAt" IS NOT NULL
                  AND ("EndsAt" AT TIME ZONE 'Asia/Bangkok')::time = TIME '00:00'
                  AND "EndsAt" - INTERVAL '1 day' > "StartsAt";
                """);
        }
    }
}
