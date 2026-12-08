using System.Globalization;

namespace Yfn.Workbench.Api.Modules;

// B2: GET /api/shared-services/usage/monthly-summary
//
// The current-Shanghai-month consumption summary of the shared services. Always the three catalogued providers, in
// catalogue order, covering ALL project/site/module/interface ledger entries of the current Asia/Shanghai natural
// month through today, independent of every usage-detail filter. The facts are read directly from the append-only
// ledger grain: no paginated detail page, no notes expansion (which would multiply counts and quantities) and no
// cross-provider or cross-unit grand total. A quantity is an exact decimal string or null when nothing was recorded;
// a null quantity is never rendered as zero and an unknown charge is never counted as a confirmed one.
//
// Nothing here contacts a provider, the scheduler or Qinglong, and no balance is fabricated: an unavailable
// configuration/ledger connection answers 503 instead of an empty card set.
public static class UsageMonthlySummary
{
    public sealed record ProviderUnit(string Unit, string UnitLabel, string? ConfirmedQuantity, string? EstimatedQuantity,
        long UnknownAttempts, long NotChargedAttempts);

    public sealed record Provider(string ProviderId, string Name, long Attempts, long SentRequests, long FailedSends,
        long NotSentAttempts, ProviderUnit[] Units);

    public sealed record Response(string From, string To, string BusinessDate, string BusinessTimeZone, string? AsOf,
        Provider[] Providers);

    public static void MapUsageMonthlySummary(this WebApplication app) =>
        app.MapGet("/api/shared-services/usage/monthly-summary", MonthlySummary);

    private static async Task<IResult> MonthlySummary(OperationsStore store, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        var now = DateTimeOffset.UtcNow;
        var businessDate = OperationsCatalog.BusinessDate(now);
        var from = new DateOnly(businessDate.Year, businessDate.Month, 1);
        try
        {
            var rows = await store.MonthlyUsageAsync(from, businessDate, ct);
            return Results.Ok(Build(from, businessDate, rows, now));
        }
        catch (OperationsStore.StoreUnavailableException ex)
        {
            // An unreadable ledger must never look like an empty, successful month.
            return Results.Json(new
            {
                title = "usageLedgerUnavailable",
                unavailableReason = ex.SafeMessage,
                detail = ex.SafeMessage,
            }, statusCode: StatusCodes.Status503ServiceUnavailable);
        }
    }

    // Pure and offline-checkable: no database, provider or scheduler is touched.
    public static Response Build(DateOnly from, DateOnly to, IReadOnlyList<MonthlyUsageRecord> rows, DateTimeOffset now)
    {
        DateTimeOffset? asOf = null;
        foreach (var row in rows)
            if (row.AsOf is { } stamp && (asOf is null || stamp > asOf)) asOf = stamp;

        // The response is exactly the three catalogue providers, in catalogue order. No extra card is invented for an
        // uncatalogued provider id: the frontend enum accepts these three ids only, and the ledger is written only for
        // catalogued consumers, so an unknown id is a data defect for the store owner, not a fourth card.
        var cards = OperationsCatalog.Providers
            .Select(catalogued => Card(catalogued.ProviderId, catalogued.Name, catalogued.Unit, rows))
            .ToArray();

        return new Response(Text(from), Text(to), Text(to), OperationsCatalog.BusinessTimeZone,
            asOf?.ToOffset(TimeSpan.FromHours(8)).ToString("yyyy-MM-ddTHH:mm:sszzz", CultureInfo.InvariantCulture),
            cards);
    }

    private static Provider Card(string providerId, string name, string? catalogueUnit,
        IReadOnlyList<MonthlyUsageRecord> rows)
    {
        var facts = rows.Where(row => string.Equals(row.ProviderId, providerId, StringComparison.Ordinal)).ToArray();
        var units = new List<ProviderUnit>();
        foreach (var unit in facts.Select(row => row.Unit).Distinct(StringComparer.Ordinal)
                     .OrderBy(unit => unit == catalogueUnit ? 0 : 1).ThenBy(unit => unit, StringComparer.Ordinal))
        {
            var factsOfUnit = facts.Where(row => string.Equals(row.Unit, unit, StringComparison.Ordinal)).ToArray();
            units.Add(new ProviderUnit(unit, Label(unit),
                factsOfUnit.Select(row => row.ConfirmedQuantity).FirstOrDefault(value => value is not null),
                factsOfUnit.Select(row => row.EstimatedQuantity).FirstOrDefault(value => value is not null),
                factsOfUnit.Sum(row => row.UnknownAttempts), factsOfUnit.Sum(row => row.NotChargedAttempts)));
        }
        // No recorded usage for a catalogue provider: its native unit is still shown with null quantities and zero
        // request counters, because "no recorded usage" is not "unknown charge" and not a paid zero either.
        if (units.Count == 0 && catalogueUnit is not null)
            units.Add(new ProviderUnit(catalogueUnit, Label(catalogueUnit), null, null, 0, 0));
        return new Provider(providerId, name, facts.Sum(row => row.Attempts), facts.Sum(row => row.SentRequests),
            facts.Sum(row => row.FailedSends), facts.Sum(row => row.NotSentAttempts), units.ToArray());
    }

    private static string Label(string unit) => unit switch
    {
        "credits" => "积分 (Credits)",
        "request" => "次请求",
        "callConsumption" => "调用消耗",
        _ => unit,
    };

    private static string Text(DateOnly value) => value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static IResult Unavailable(OperationsStore store) => Unavailable(store.Problem ?? "消耗账本连接不可用。");

    private static IResult Unavailable(string reason) =>
        Results.Json(new { title = "usageLedgerUnavailable", unavailableReason = reason, detail = reason },
            statusCode: StatusCodes.Status503ServiceUnavailable);
}
