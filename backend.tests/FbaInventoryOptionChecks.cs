using System.Reflection;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Checks;

// Offline contract checks for the single merged /api/inventory/fba/options statement. They exercise only the
// long-format row split that replaces the separate DISTINCT queries: no database, no network, no server.
// The rows below are exactly what OptionsSql returns per kind (kind, id, label, flag).
public static class FbaInventoryOptionChecks
{
    private const BindingFlags Private = BindingFlags.NonPublic | BindingFlags.Static;
    private static readonly Type Queries = typeof(FbaInventoryQueries);
    private static string Sql(string member) => (string)Queries.GetField(member, Private)!.GetValue(null)!;

    public static void Run(Action<bool, string> assert)
    {
        Dictionary<string, object?> Row(string kind, string? id, string? label, bool? flag = null) => new()
        {
            ["kind"] = kind, ["id"] = id, ["label"] = label, ["flag"] = flag
        };

        var merged = FbaInventoryQueries.MergeOptionRows([
            Row("current_region", "EU", "EU"),
            Row("current_region", "EU", "EU"),
            Row("current_region", null, null),
            Row("current_warehouse", "38", "London"),
            Row("current_warehouse", "38", "London"),
            Row("current_warehouse", "37", null),
            Row("current_owner", "u1", "Alice"),
            Row("current_owner", "u2", null),
            Row("daily_warehouse", "38", "London"),
            Row("movement_warehouse", "39", "Paris"),
            Row("ledger_country", "DE", "DE"),
            Row("ledger_disposition", "SELLABLE", "SELLABLE"),
            Row("movement_event_type", "Receipts", "Receipts"),
            Row("movement_reconcilable", null, null, false),
            Row("not_a_kind", "x", "x")
        ]);

        // A repeated DISTINCT row and a null scope value must not add or invent an option.
        assert(merged.CurrentRegions.Count == 2 && merged.CurrentRegions.Distinct().Count() == 1 &&
            merged.CurrentRegions.All(r => r.Id == "EU" && r.Label == "EU"),
            "Repeated region rows stay one distinct option and a null region is not an option");
        assert(merged.CurrentWarehouses.Count == 3 && merged.CurrentWarehouses.Distinct().Count() == 2 &&
            merged.CurrentWarehouses.Select(w => w.Id).Distinct().Count() == 2,
            "Repeated warehouse rows keep the same distinct identity");
        assert(merged.CurrentWarehouses.Single(w => w.Id == "37").Name is null &&
            merged.CurrentWarehouses.First(w => w.Id == "38").Name == "London",
            "A warehouse id without a name keeps a null name instead of borrowing another label");
        assert(merged.CurrentOwners.Count == 2 && merged.CurrentOwners.Single(o => o.Id == "u2").Name is null,
            "A product manager without a name keeps a null name for the id fallback");
        assert(!merged.CurrentWarehouses.Any(w => w.Id == "39") && merged.MovementWarehouses.Single().Id == "39" &&
            merged.DailyWarehouses.Single().Id == "38",
            "Current, daily and movement warehouse scopes stay separate sets and do not leak into each other");
        assert(merged.LedgerCountries.Single().Id == "DE" && merged.LedgerCountries.Single().Label == "DE" &&
            merged.LedgerDispositions.Single().Id == "SELLABLE" && merged.LedgerDispositions.Single().Label == "SELLABLE",
            "Country and disposition labels stay the value itself");
        assert(merged.MovementEventTypes.Single().Id == "Receipts", "Movement event types come from the movement mart only");
        assert(!merged.ReconciliationAvailable, "A movement scope without reconciled quantities stays unavailable");

        // The old count(*)>0 reconciliation check becomes one boolean row: any true row is enough, a false or
        // missing row is not availability.
        var reconcilable = FbaInventoryQueries.MergeOptionRows([Row("movement_reconcilable", null, null, true)]);
        assert(reconcilable.ReconciliationAvailable, "One reconcilable movement row is enough for reconciliation");
        assert(!FbaInventoryQueries.MergeOptionRows([]).ReconciliationAvailable &&
            !FbaInventoryQueries.MergeOptionRows([Row("movement_reconcilable", null, null, null)]).ReconciliationAvailable,
            "A missing or unknown reconciliation row is not availability");

        // No rows is an empty scope, never a fabricated zero-valued option.
        var empty = FbaInventoryQueries.MergeOptionRows([]);
        assert(empty.CurrentRegions.Count == 0 && empty.CurrentWarehouses.Count == 0 && empty.CurrentOwners.Count == 0 &&
            empty.DailyWarehouses.Count == 0 && empty.MovementWarehouses.Count == 0 && empty.LedgerCountries.Count == 0 &&
            empty.LedgerDispositions.Count == 0 && empty.MovementEventTypes.Count == 0,
            "An empty published scope yields empty option sets");

    // Chosen option SQL paths: mode=current reads only the current mart and api_107 publication rows, while no mode
    // or any other value keeps the legacy three-mart statement and the three consumed publication datasets.
    var currentSql = FbaInventoryQueries.OptionsDimensionsSql("current");
    var currentPublications = FbaInventoryQueries.OptionsPublicationSqlFor("current");
    assert(currentSql.Contains("mart.fba_inventory_current", StringComparison.Ordinal) &&
        !currentSql.Contains("mart.fba_daily_ledger", StringComparison.Ordinal) &&
        !currentSql.Contains("mart.fba_movement_event", StringComparison.Ordinal) &&
        currentSql.Contains("'current_region'", StringComparison.Ordinal) &&
        currentSql.Contains("'current_warehouse'", StringComparison.Ordinal) &&
        currentSql.Contains("'current_owner'", StringComparison.Ordinal),
        "The current option path reads only the current mart dimensions");
    assert(currentPublications.Contains("mart.fba_publications", StringComparison.Ordinal) &&
        currentPublications.Contains("'api_107'", StringComparison.Ordinal) &&
        !currentPublications.Contains("api_177", StringComparison.Ordinal) &&
        !currentPublications.Contains("api_180", StringComparison.Ordinal),
        "The current option path reads only the api_107 publication row");
    foreach (var legacyMode in new string?[] { null, "", "daily", "movements", "other" })
    {
        var legacySql = FbaInventoryQueries.OptionsDimensionsSql(legacyMode);
        var legacyPublications = FbaInventoryQueries.OptionsPublicationSqlFor(legacyMode);
        assert(legacySql == Sql("OptionsSql") &&
            legacySql.Contains("mart.fba_inventory_current", StringComparison.Ordinal) &&
            legacySql.Contains("mart.fba_daily_ledger", StringComparison.Ordinal) &&
            legacySql.Contains("mart.fba_movement_event", StringComparison.Ordinal),
            "No mode or other values retain the legacy three-mart option statement");
        assert(legacyPublications == Sql("OptionsPublicationSql") &&
            legacyPublications.Contains("'api_107'", StringComparison.Ordinal) &&
            legacyPublications.Contains("'api_177'", StringComparison.Ordinal) &&
            legacyPublications.Contains("'api_180'", StringComparison.Ordinal),
            "Legacy options read publications only for the three consumed datasets");
    }
    }
}
