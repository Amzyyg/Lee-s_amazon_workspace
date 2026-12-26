using System.Reflection;
using Yfn.Workbench.Api.Modules;
using static Yfn.Workbench.Api.Modules.DailySnapshotHistoryQueries;

namespace Yfn.Workbench.Checks;

// Offline checks for the daily snapshot history endpoints (domestic inventory, FBA age, VOC).
// They exercise the internal validation, scope classification, scope id, coverage and row mapping
// seams of DailySnapshotHistoryQueries only; no database, network or server is used.
public static class DailySnapshotHistoryChecks
{
    public static void Run(Action<bool, string> assert)
    {
        var today = new DateOnly(2026, 3, 31);
        string? Error(string kind, DailySnapshotHistoryRequest query) => Problem(kind, query, today, out _, out _);
        DailySnapshotHistoryRequest Request(string? mode = "rows", string? account = "acct-1", string? scopeId = "scope-1",
            string? start = "2026-03-01", string? end = "2026-03-15", string? sku = null, string? msku = null,
            string? asin = null, string? fnsku = null, string? productId = null, string? warehouseId = null,
            string? marketId = null, int page = 1, int pageSize = 50) =>
            new(mode, account, scopeId, start, end, sku, msku, asin, fnsku, productId, warehouseId, marketId, page, pageSize);

        // Modes, exact account, paging and scope-discovery restrictions.
        foreach (var mode in new string?[] { null, "", "Scopes", "rows ", "scope" })
            assert(Error("domestic", Request(mode: mode)) == "Unknown history mode.", "Unknown history mode is rejected");
        foreach (var account in new string?[] { null, "", "   " })
        {
            assert(Error("domestic", Request(account: account)) == "A source account is required.", "Rows reject a blank source account");
            assert(Error("voc", Request(mode: "scopes", account: account, scopeId: null, start: null, end: null)) == "A source account is required.",
                "Scope discovery rejects a blank source account");
        }
        foreach (var (page, size) in new[] { (0, 50), (100001, 50), (1, 0), (1, 10), (1, 200) })
        {
            assert(Error("domestic", Request(page: page, pageSize: size)) == "Invalid page or page size.", "Rows reject an invalid page or page size");
            assert(Error("fba", Request(mode: "scopes", scopeId: null, start: null, end: null, page: page, pageSize: size)) == "Invalid page or page size.",
                "Scope discovery rejects an invalid page or page size");
        }
        assert(Error("domestic", Request(page: 1, pageSize: 25)) is null && Error("domestic", Request(page: 100000, pageSize: 100)) is null &&
            Error("domestic", Request(page: 7, pageSize: 50)) is null, "Accepted page bounds and page sizes pass");
        assert(Error("domestic", Request(mode: "scopes", scopeId: null, start: null, end: null)) is null,
            "Scope discovery accepts only account and paging");
        foreach (var extra in new[]
        {
            Request(mode: "scopes", scopeId: null, start: "2026-03-01", end: null),
            Request(mode: "scopes", scopeId: null, start: null, end: "2026-03-01"),
            Request(mode: "scopes", scopeId: null, start: null, end: null, sku: "S"),
            Request(mode: "scopes", scopeId: null, start: null, end: null, sku: ""),
            Request(mode: "scopes", scopeId: null, start: null, end: null, marketId: "M"),
            Request(mode: "scopes", scopeId: "", start: null, end: null)
        })
            assert(Error("domestic", extra) == "Scope discovery accepts only account and paging.",
                "Scope discovery rejects scope ids, dates and filters");
        foreach (var scope in new string?[] { null, "", "  " })
            assert(Error("domestic", Request(scopeId: scope)) == "A scope ID is required.", "Rows require a non-blank scope ID");

        // Dates: ISO format, real calendar days, inclusive end through Shanghai today and the 31-day boundary.
        foreach (var (start, end) in new[] { (null, "2026-03-15"), ("2026-03-01", null), ("", "2026-03-15"), ("2026-3-1", "2026-03-15"),
            ("2026/03/01", "2026-03-15"), ("20260301", "2026-03-15"), ("2026-02-30", "2026-03-15"), ("2026-03-10", "2026-03-09"),
            ("2026-03-01", "2026-04-01"), ("2026-02-28", "2026-03-31") })
            assert(Error("domestic", Request(start: start, end: end)) == "Use an inclusive ISO date range of up to 31 Shanghai days through today.",
                "Invalid format, calendar day, order, 31-day or today boundary is rejected");
        assert(Error("domestic", Request(start: "2026-03-01", end: "2026-03-31")) is null &&
            Error("domestic", Request(start: "2026-02-28", end: "2026-03-30")) is null &&
            Error("voc", Request(start: "2026-03-31", end: "2026-03-31")) is null,
            "Inclusive 31-day ranges through Shanghai today (across a month) are accepted");
        assert(Problem("domestic", Request(start: "2026-03-02", end: "2026-03-31"), today, out var dayStart, out var dayEnd) is null &&
            dayStart == new DateOnly(2026, 3, 2) && dayEnd == new DateOnly(2026, 3, 31), "Parsed inclusive range is returned to the caller");

        // Exact product filter kinds per dataset.
        foreach (var blank in new[] { Request(sku: " "), Request(msku: ""), Request(asin: " "), Request(fnsku: " "),
            Request(productId: " "), Request(warehouseId: " "), Request(marketId: " ") })
            assert(Error("domestic", blank) == "Invalid exact filter for this history dataset.", "Blank exact filters are rejected");
        assert(Error("domestic", Request(sku: "S1", msku: "M1", asin: "B0", fnsku: "F1", productId: "7", warehouseId: "38")) is null &&
            Error("fba", Request(sku: "S1", msku: "M1", asin: "B0", fnsku: "F1", productId: "7", warehouseId: "38")) is null &&
            Error("voc", Request(sku: "S1", msku: "M1", asin: "B0", fnsku: "F1", marketId: "M1")) is null,
            "Product, warehouse and market filters pass on the datasets that own them");
        assert(Error("domestic", Request(marketId: "M1")) == "Invalid exact filter for this history dataset." &&
            Error("fba", Request(warehouseId: "38", marketId: "M1")) == "Invalid exact filter for this history dataset." &&
            Error("voc", Request(productId: "7")) == "Invalid exact filter for this history dataset." &&
            Error("voc", Request(warehouseId: "38")) == "Invalid exact filter for this history dataset.",
            "Inventory rejects market_id and VOC rejects product_id and warehouse_id");

        // Scope classification and allow lists for domestic, FBA, conflicting and VOC evidence.
        var domesticOnly = new ScopeEvidence("scope-key-1", true, false, false);
        var fbaOnly = new ScopeEvidence("scope-key-2", false, true, false);
        var conflicting = new ScopeEvidence("scope-key-3", true, true, true);
        var neither = new ScopeEvidence("scope-key-4", false, false, false);
        var flaggedOnly = new ScopeEvidence("scope-key-5", true, false, true);
        assert(AllowsScope("domestic", domesticOnly) && !AllowsScope("fba", domesticOnly) &&
            !AllowsScope("domestic", fbaOnly) && AllowsScope("fba", fbaOnly) &&
            AllowsScope("domestic", conflicting) && AllowsScope("fba", conflicting) &&
            AllowsScope("domestic", neither) && AllowsScope("fba", neither) &&
            new[] { domesticOnly, fbaOnly, conflicting, neither, flaggedOnly }.All(scope => AllowsScope("voc", scope)),
            "Scope allow list keeps pure classes separate, admits conflicting/unknown and all VOC scopes");
        assert(ScopeClass("domestic", domesticOnly) == "domestic" && ScopeClass("fba", domesticOnly) == "domestic" &&
            ScopeClass("domestic", fbaOnly) == "fba" && ScopeClass("fba", fbaOnly) == "fba" &&
            ScopeClass("domestic", conflicting) == "unclassified" && ScopeClass("fba", conflicting) == "unclassified" &&
            ScopeClass("domestic", neither) == "unclassified" && ScopeClass("fba", neither) == "unclassified" &&
            ScopeClass("domestic", flaggedOnly) == "domestic" &&
            new[] { domesticOnly, fbaOnly, conflicting, neither, flaggedOnly }.All(scope => ScopeClass("voc", scope) == "voc"),
            "Scope class keeps both inventory classes, conflicting/unknown evidence and VOC separate");

        // Scope ids separate dataset and exact account without normalization.
        var scopeId = ScopeId("domestic", "acct-1", "scope-key-1");
        assert(scopeId.Length == 64 && scopeId.All(c => c is (>= '0' and <= '9') or (>= 'A' and <= 'F')) &&
            scopeId == ScopeId("domestic", "acct-1", "scope-key-1"), "Scope id is a stable 64-character uppercase hex digest");
        assert(scopeId != ScopeId("fba", "acct-1", "scope-key-1") && scopeId != ScopeId("voc", "acct-1", "scope-key-1") &&
            scopeId != ScopeId("domestic", "acct-2", "scope-key-1") && scopeId != ScopeId("domestic", " acct-1", "scope-key-1") &&
            scopeId != ScopeId("domestic", "ACCT-1", "scope-key-1") && scopeId != ScopeId("domestic", "acct-1", "scope-key-2"),
            "Scope id separates dataset, exact account and scope key");

        // Coverage: published with positive or zero rows, absent days, mismatched or unknown publication class.
        var publishedAt = new DateTime(2026, 3, 1, 8, 0, 0, DateTimeKind.Utc);
        var coverage = ResolveCoverage("domestic", domesticOnly, new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 5),
        [
            new Publication(new DateOnly(2026, 3, 1), 10, publishedAt, 12, "domestic"),
            new Publication(new DateOnly(2026, 3, 2), 11, publishedAt.AddHours(1), 0, "domestic"),
            new Publication(new DateOnly(2026, 3, 4), 12, publishedAt.AddHours(2), 7, "fba"),
            new Publication(new DateOnly(2026, 3, 5), 13, publishedAt.AddHours(3), 9, "unclassified")
        ]);
        assert(coverage.Length == 5 && coverage.Select(day => day.SnapshotDay).SequenceEqual(["2026-03-01", "2026-03-02", "2026-03-03", "2026-03-04", "2026-03-05"]),
            "Coverage enumerates every inclusive day in order");
        assert(coverage[0].Status == "published" && coverage[0].PublishedAt == publishedAt && coverage[0].RowCount == 12,
            "Published positive day keeps its publication time and row count");
        assert(coverage[1].Status == "published" && coverage[1].PublishedAt == publishedAt.AddHours(1) && coverage[1].RowCount == 0,
            "Published zero-row day stays published with zero, not absent");
        assert(coverage[2].Status == "absent" && coverage[2].PublishedAt is null && coverage[2].RowCount is null,
            "Absent day has null time and count");
        assert(coverage[3].Status == "unclassified" && coverage[3].PublishedAt is null && coverage[3].RowCount is null &&
            coverage[4].Status == "unclassified" && coverage[4].PublishedAt is null && coverage[4].RowCount is null,
            "Mismatched class and unknown publication on a day are unclassified without time or count");
        var unknownDays = ResolveCoverage("domestic", conflicting, new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 2), []);
        assert(unknownDays.Length == 2 && unknownDays.All(day => day.Status == "unclassified" && day.PublishedAt is null && day.RowCount is null),
            "Absent days of a conflicting/unknown scope stay unclassified without fabricated values");
        var flaggedDays = ResolveCoverage("domestic", flaggedOnly, new DateOnly(2026, 3, 10), new DateOnly(2026, 3, 10), []);
        assert(flaggedDays.Single().Status == "absent" && flaggedDays.Single().PublishedAt is null && flaggedDays.Single().RowCount is null,
            "Unclassified publication flag alone does not make an absent day unclassified");
        var voiceCoverage = ResolveCoverage("voc", conflicting, new DateOnly(2026, 2, 28), new DateOnly(2026, 3, 2),
        [
            new Publication(new DateOnly(2026, 2, 28), 20, publishedAt, 5, "voc"),
            new Publication(new DateOnly(2026, 3, 1), 21, publishedAt.AddHours(4), 4, "domestic")
        ]);
        assert(voiceCoverage.Length == 3 && voiceCoverage[0].SnapshotDay == "2026-02-28" && voiceCoverage[0].Status == "published" &&
            voiceCoverage[0].RowCount == 5 && voiceCoverage[0].PublishedAt == publishedAt &&
            voiceCoverage[1].Status == "unclassified" && voiceCoverage[1].PublishedAt is null && voiceCoverage[1].RowCount is null &&
            voiceCoverage[2].Status == "absent" && voiceCoverage[2].PublishedAt is null && voiceCoverage[2].RowCount is null,
            "VOC coverage publishes its own class, marks mismatched publication unclassified and missing days absent");
        var monthDays = ResolveCoverage("fba", fbaOnly, new DateOnly(2026, 2, 28), new DateOnly(2026, 3, 30), []);
        assert(monthDays.Length == 31 && monthDays[0].SnapshotDay == "2026-02-28" && monthDays[^1].SnapshotDay == "2026-03-30" &&
            monthDays.All(day => day.Status == "absent"), "A 31-day range across a month enumerates exactly 31 absent days");

        // Row mapping through the private MapRow seam (SQL ordering/filtering runs against the database).
        var mapRow = typeof(DailySnapshotHistoryQueries).GetMethod("MapRow", BindingFlags.NonPublic | BindingFlags.Static)!;
        var sourceRow = new Dictionary<string, object?>
        {
            ["snapshot_day"] = new DateOnly(2026, 3, 1), ["published_at"] = publishedAt,
            ["sku"] = "SKU-1", ["msku"] = "MSKU-1", ["asin"] = "B0TEST", ["fnsku"] = null,
            ["product_id"] = "7", ["warehouse_id"] = "38", ["warehouse_type"] = "fba", ["unit"] = "pcs",
            ["warehouse_country"] = "UK", ["erp_inbound_working"] = "12.5000", ["age_over_180"] = null,
            ["most_common_return_reason_bucket_percent"] = "0.25"
        };
        var originalCount = sourceRow.Count;
        var query = Request();
        var mapped = (Dictionary<string, object?>)mapRow.Invoke(null, [sourceRow, query])!;
        assert(mapped.Count == originalCount + 2 && mapped.Keys.All(key => !key.Contains('_')) &&
            mapped["sourceAccount"] as string == query.SourceAccount && mapped["scopeId"] as string == query.ScopeId,
            "Row mapping adds request account and scope id and camel-cases every column");
        assert(mapped["snapshotDay"] is DateOnly mappedDay && mappedDay == new DateOnly(2026, 3, 1) &&
            mapped["publishedAt"] is DateTime mappedTime && mappedTime == publishedAt &&
            (string?)mapped["productId"] == "7" && (string?)mapped["warehouseType"] == "fba" &&
            (string?)mapped["warehouseCountry"] == "UK" && (string?)mapped["erpInboundWorking"] == "12.5000" &&
            (string?)mapped["mostCommonReturnReasonBucketPercent"] == "0.25" && mapped["sku"] as string == "SKU-1",
            "Row mapping keeps dates, times and text measures while camel-casing multi-word columns");
        assert(mapped.ContainsKey("fnsku") && mapped["fnsku"] is null && mapped.ContainsKey("ageOver180") && mapped["ageOver180"] is null,
            "Nullable row values stay present as null rather than being dropped");
    }
}
