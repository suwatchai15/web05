using MassagePlatform.WebApi.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;

namespace MassagePlatform.WebApi.Services;

/// <summary>
/// Appointments still waiting to be served or paid. Paying always sets <see cref="Appointment.PaidSaleId"/> and
/// voiding the sale clears it, so "open" is: not cancelled and no paid sale (a Completed visit not yet paid is open).
/// Deactivating or moving the staff, room, service or branch of an open appointment would strand it.
/// </summary>
public static class OpenAppointments
{
    public static IQueryable<Appointment> Open(this IQueryable<Appointment> appointments) =>
        appointments.Where(x => x.Status != "Cancelled" && x.PaidSaleId == null);
}

public static class TenantLocks
{
    /// <summary>
    /// The advisory lock shared by sale numbering, payment/void and appointment status changes. Skipped on
    /// non-relational providers (EF InMemory in tests), which have no locks and no real transactions.
    /// </summary>
    public static async Task SaleLockAsync(this DatabaseFacade database, CancellationToken ct)
    {
        if (!database.IsRelational()) return;
        await database.ExecuteSqlInterpolatedAsync(
            $"SELECT pg_advisory_xact_lock({Controllers.SalesController.SaleNumberLockKey})", ct);
    }
}
