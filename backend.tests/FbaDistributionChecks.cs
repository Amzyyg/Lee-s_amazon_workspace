using Yfn.Workbench.Api.Modules;
using static Yfn.Workbench.Api.Modules.FbaDistributionCalculator;

namespace Yfn.Workbench.Checks;

public static class FbaDistributionChecks
{
    public static void Run(Action<bool, string> assert)
    {
        var day = new DateOnly(2026, 11, 3);
        var scope = new FbdScope("a", "38", "EU", Day(day), Day(day.AddDays(1)), Day(day.AddDays(1)), Day(day.AddDays(1)), null, null, "v1");
        var query = new FbdQueryEcho("a", "38", "", 1, 25);
        Dictionary<string, object?> Row(int position, string? country = "DE", decimal? end = 60, decimal? start = 50,
            string? state = "SELLABLE", string? sourceMsku = null, string account = "a", string warehouse = "38", DateOnly? date = null) => new()
        {
            ["batch_id"] = 1L, ["page_no"] = 1, ["ordinal"] = position, ["source_account"] = account, ["warehouse_id"] = warehouse,
            ["sku"] = "SKU", ["msku"] = "MSKU", ["asin"] = "ASIN", ["fnsku"] = "FNSKU", ["source_msku"] = sourceMsku,
            ["product_name"] = "Product", ["country"] = country, ["disposition"] = state, ["report_date"] = date ?? day,
            ["ending_balance"] = end, ["starting_balance"] = start, ["in_transit_between_warehouses"] = 7m
        };
        Dictionary<string, object?> Event(int position, decimal? quantity, DateOnly? date = null, string? country = "DE")
        {
            var r = Row(position, country, date: date);
            r["batch_id"] = 2L; r["quantity"] = quantity; r["fulfillment_center"] = "FC";
            return r;
        }
        Dictionary<string, object?> Pub(DateOnly date, string[] warehouses, string account = "a", string dataset = "api_180") => new()
        { ["source_account"] = account, ["warehouse_ids"] = warehouses, ["dataset"] = dataset, ["business_date"] = date };
        var de = Row(1);
        var fr = Row(2, "FR", 40, 40);
        var other = Row(3, "DE", 2, 2, "DEFECTIVE");
        var ledger = new[] { de, fr, other, de, Row(4, end: 999, account: "other"), Row(5, end: 888, warehouse: "37"),
            Row(6, end: 777, date: day.AddDays(-1)) };
        var list = List(scope, query, ledger, true);
        var product = list.Rows.Single();
        assert(product.Sellable == "100" && product.Other == "2" && product.Total == "102", "Exact scope and one day; never add transit to ending stock");
        assert(product.Countries.Single(c => c.Country == "DE").SellableShare == .6m &&
            product.Countries.Single(c => c.Country == "FR").SellableShare == .4m, "100 sellable splits60/40 with backend shares");
        assert(product.Countries.Sum(c => c.LedgerRows) == 3, "Only duplicate source positions deduplicated");
        assert(List(scope, query, [de, Row(9, end: 5)], true).Rows.Single().Sellable == "65", "Distinct real positions with same identity remain additive");
        assert(List(scope, query, [de, Row(8, sourceMsku: "source-2")], true).TotalRows == 2, "sourceMsku is part of product identity");
        var identity = product.Identity;
        assert(ParseKey(product.Key, "a", "38") == identity && ParseKey(product.Key, "b", "38") is null &&
            ParseKey(product.Key, "a", "37") is null, "Opaque key roundtrip cannot change scope");
        assert(ParseKey("[1,2]", "a", "38") is null && ParseKey("bad", "a", "38") is null, "Malformed keys rejected");
        var missing = List(scope, query, [de, Row(2, "FR", null), other], true);
        assert(missing.Rows.Single().Sellable is null && missing.Rows.Single().Total is null && missing.Rows.Single().Other == "2",
            "Missing sellable invalidates related sums without erasing known other stock");
        assert(missing.State == "partial" && missing.Rows.Single().Countries.All(c => c.SellableShare is null), "Incomplete denominator suppresses every country share");
        var zero = List(scope, query, [Row(1, end: 0)], true).Rows.Single();
        assert(zero.Sellable == "0" && zero.Total == "0" && zero.Other is null && zero.Countries.Single().SellableShare is null,
            "True zero, absent category, and undefined ratio differ");
        var unknownCountry = List(scope, query, [Row(1, null, 10, state: null)], true).Rows.Single();
        assert(unknownCountry.Countries.Single().Country is null && unknownCountry.Other == "10" && unknownCountry.Sellable is null,
            "Unknown country/state not guessed or classified sellable");
        assert(List(scope, query, [Row(1, end: -2), Row(2, "FR", 5)], true).Rows.Single().Countries.All(c => c.SellableShare is null),
            "Signed balances retained without misleading negative-stock shares");
        var search = List(scope, query with { Text = "absent" }, ledger, true);
        assert(search.State == "empty" && search.Scope.ReportDate == Day(day) && search.Totals.Sellable is null,
            "Search does not change snapshot date or fabricate zero inventory");
        var paged = List(scope, query, Enumerable.Range(1, 26).Select(i => Row(i, end: 1, sourceMsku: i.ToString())), true);
        assert(paged.Rows.Length == 25 && paged.TotalRows == 26 && paged.Totals.Sellable == "26", "Totals are all search matches, not page");
        assert(List(scope with { ReportDate = null }, query, [], false).State == "unavailable", "No balance date is unavailable, not zero");
        assert(List(scope, query, [de], false).State == "partial", "Unproved ledger coverage stays partial");
        var coverage = Coverage("a", "38", day, day.AddDays(1), [Pub(day, ["38"]), Pub(day.AddDays(1), ["38"])]);
        assert(coverage.ExpectedDays == 2 && coverage.CoveredDays == 2 && coverage.MissingDates.Length == 0, "Exact account and warehouse publication proves empty event day");
        var gap = Coverage("a", "38", day, day.AddDays(1), [Pub(day, []), Pub(day, ["38"], "other"), Pub(day.AddDays(1), ["37"]), Pub(day, ["38"], dataset: "api_177")]);
        assert(gap.CoveredDays == 0 && gap.MissingDates.Length == 2, "Empty warehouse array, another account/warehouse/dataset are not coverage");
        var moves = new[] { Event(1, 4), Event(2, 6), Event(3, -9, day.AddDays(1)) };
        var detail = Detail(scope, identity, product.Key, ledger, moves, coverage);
        assert(detail.Reconciliation.Single(r => r.Country == "DE" && r.Disposition == "SELLABLE").State == "matched",
            "Separate aggregation avoids multiplying balance by movement count");
        assert(detail.Reconciliation.Single(r => r.Country == "FR").MovementNetChange == "0", "Covered empty day is known zero movement");
        assert(detail.Movements.First().Period == "afterSnapshot" && detail.Movements.First().Quantity == "-9" &&
            detail.Ledger.Single(r => r.Country == "DE" && r.Disposition == "SELLABLE").EndingBalance == "60",
            "Newer signed movements are evidence, never applied to confirmed balance");
        assert(Detail(scope, identity, product.Key, ledger, moves, gap).Reconciliation.All(r => r.State == "insufficient" && r.MovementNetChange is null),
            "Uncovered event day cannot establish complete movement net even with observed rows");
        assert(Reconcile([de], [Event(1, null)], Day(day), true).Single().State == "insufficient", "Missing event quantity invalidates reconciliation");
        var diff = Reconcile([de], [Event(1, 3)], Day(day), true).Single();
        assert(diff.State == "difference" && diff.Difference == "7", "Difference is ledger net minus signed event net");
        assert(Reconcile([de], [Event(1, 8, country: "PL")], Day(day), true).Single(r => r.Country == "PL").State == "insufficient",
            "Event-only country does not invent ledger balance");
        var manyEvents = Enumerable.Range(1, 201).Select(i => Event(i, 1)).ToArray();
        var truncated = Detail(scope, identity, product.Key, [Row(1, end: 251)], manyEvents, coverage);
        assert(truncated.Movements.Length == 200 && truncated.TotalMovementRows == 201 && truncated.MovementsTruncated &&
            truncated.Reconciliation.Single().State == "matched", "Reconciliation uses all201 events, not display200");
        var wrongIdentity = Row(99, sourceMsku: "not-this-product"); wrongIdentity["quantity"] = 900m;
        assert(Detail(scope, identity, product.Key, ledger, moves.Append(wrongIdentity), coverage).TotalMovementRows == 3,
            "Detail never widens null sourceMsku to wildcard identity");
    }
}
