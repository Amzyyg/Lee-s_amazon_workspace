using System.Text.Json;
using Current = Yfn.Workbench.Api.Modules.PerformanceCurrentListingRead;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Checks;

// Offline checks of the actual new parser, SQL parameters and JSON mapping; no database or application startup.
public static class ReferenceMigrationChecks
{
    public static void Run(Action<bool, string> assert)
    {
        void Rejected(Action action, string label)
        {
            var rejected = false;
            try { action(); } catch (Exception ex) when (ex.Message == "INVALID_REQUEST") { rejected = true; }
            assert(rejected, label);
        }
        JsonElement Json(object value) => JsonSerializer.SerializeToElement(value);
        var identity = ProductCatalogQueries.EncodeIdentity("账户A", "DE", "listing/1");
        assert(ProductCatalogQueries.DecodeIdentity(identity, 3).SequenceEqual(new[] { "账户A", "DE", "listing/1" }), "Exact Unicode account+market+listing identity round-trips");
        Rejected(() => ProductCatalogQueries.DecodeIdentity(identity + "=", 3), "Noncanonical identity rejected");
        Rejected(() => ProductCatalogQueries.DecodeIdentity(identity, 2), "Listing identity cannot become a filter identity");
        Rejected(() => ProductCatalogQueries.DecodeIdentity(ProductCatalogQueries.EncodeIdentity("a", ""), 2), "Empty identity part rejected");
        var category = ProductCatalogQueries.EncodeIdentity("a", "root");
        var child = ProductCatalogQueries.EncodeIdentity("b", "child");
        Rejected(() => ProductCatalogQueries.ParseFilters(new Dictionary<string, string?> { ["categoryL1"] = category, ["categoryL2"] = child }), "Category account mismatch rejected");
        Rejected(() => ProductCatalogQueries.ParseFilters(new Dictionary<string, string?> { ["page"] = "0" }), "Nonpositive page rejected");
        Rejected(() => ProductCatalogQueries.ParseFilters(new Dictionary<string, string?> { ["pageSize"] = "200" }), "Only reference page sizes accepted");
        Rejected(() => ProductCatalogQueries.ParseFilters(new Dictionary<string, string?> { ["status"] = "enabled" }), "Unmapped status filter rejected");
        var filter = ProductCatalogQueries.ParseFilters(new Dictionary<string, string?>
        {
            ["shop"] = ProductCatalogQueries.EncodeIdentity("a", "name' OR true --"), ["page"] = "2", ["pageSize"] = "20", ["status"] = "onsale",
        });
        var parameters = ProductCatalogQueries.Parameters(filter);
        assert(filter.Offset == 20 && (string)parameters["p2"]! == "a" && (string)parameters["p3"]! == "name' OR true --", "Shop is an exact bound value and pagination remains server-side");
        assert(((string[])parameters["p13"]!).SequenceEqual(new[] { "0" }) && parameters["p8"] is null, "Status codes and omitted category parameters are exact");
        assert(ProductCatalogQueries.MapStatus("0").Status == "onsale" && new[] { "2", "3", "4" }.All(s => ProductCatalogQueries.MapStatus(s).Status == "offsale") && ProductCatalogQueries.MapStatus("1").Status == "unknown", "Only confirmed raw status mappings are used");

        var row = new Dictionary<string, object?>
        {
            ["valid"] = true, ["total"] = "41", ["published_at"] = new DateTime(2026, 12, 1, 0, 0, 0, DateTimeKind.Utc), ["has_unknown_status"] = true,
            ["rows"] = """[{"source_account":"a","market_id":"de","listing_id":"x","rawStatus":"1","salePrice":"9007199254740993.01","fbaQuantity":"0","ratingCount":null}]""",
        };
        var listing = Json(ProductCatalogQueries.MapListings(row, filter));
        var one = listing.GetProperty("rows")[0];
        assert(listing.GetProperty("total").GetInt64() == 41 && listing.GetProperty("rows").GetArrayLength() == 1, "Full result count is not recomputed from one page");
        assert(one.GetProperty("salePrice").GetString() == "9007199254740993.01" && one.GetProperty("fbaQuantity").GetString() == "0" && one.GetProperty("ratingCount").ValueKind == JsonValueKind.Null, "Decimal text, true zero and missing fields remain distinct");
        assert(one.GetProperty("status").GetString() == "unknown" && listing.GetProperty("status").GetString() == "partial" && !one.TryGetProperty("source_account", out _), "Unknown state is honest and raw identity is replaced by the opaque tuple");

        var detailRow = new Dictionary<string, object?>
        {
            ["published_at"] = row["published_at"], ["attributes_projected_at"] = null,
            ["fee"] = "1.20", ["feeCurrency"] = "EUR", ["feeSource"] = "source-fee",
            ["length"] = "25.4", ["width"] = null, ["height"] = null, ["dimensionUnit"] = "centimeters", ["weight"] = "1", ["weightUnit"] = "kilograms",
        };
        var detail = Json(ProductCatalogQueries.MapDetail(detailRow, ["a", "de", "x"]));
        assert(detail.GetProperty("feeCurrency").GetString() == "EUR" && detail.GetProperty("lengthInches").ValueKind == JsonValueKind.Null && detail.GetProperty("weightPounds").ValueKind == JsonValueKind.Null && detail.GetProperty("dimensionUnit").GetString() == "centimeters", "Fee currency and original units are not relabelled");
        detailRow["dimensionUnit"] = "inches"; detailRow["weightUnit"] = "pounds";
        var imperial = Json(ProductCatalogQueries.MapDetail(detailRow, ["a", "de", "x"]));
        assert(imperial.GetProperty("lengthInches").GetString() == "25.4" && imperial.GetProperty("weightPounds").GetString() == "1", "Only matching source units populate inches/pounds");

        var overviewRow = new Dictionary<string, object?>
        {
            ["listing_total"] = "3", ["asin_total"] = "2", ["on_sale_total"] = "1", ["off_sale_total"] = "1", ["sku_total"] = "2", ["missing_sku_rows"] = "0",
            ["published_at"] = row["published_at"], ["inventory_published_at"] = row["published_at"], ["inventory_total"] = "5", ["sales_total"] = null,
            ["start_date"] = "2026-11-03", ["end_date"] = "2026-12-02", ["missing_sales_dates"] = new[] { "2026-11-04" }, ["missing_units"] = false, ["has_unknown_status"] = true,
            ["categories"] = "[]", ["operators"] = "[]", ["sites"] = "[]",
        };
        var overview = Json(ProductCatalogQueries.MapOverview(overviewRow));
        assert(overview.GetProperty("fbaSellableTotal").GetString() == "5" && overview.GetProperty("sales30dTotal").ValueKind == JsonValueKind.Null && overview.GetProperty("salesRange").GetProperty("missingDates").GetArrayLength() == 1, "Warehouse stock and unavailable 30-day sales remain separate");
        assert(overview.GetProperty("status").GetString() == "partial" && overview.GetProperty("listingTotal").GetString() == "3", "Coverage/status warnings do not erase published counts");

        var today = new DateOnly(2026, 12, 3);
        assert(OperationsOverviewQueries.TryPeriod("2024-01-01", "2026-12-03", null, null, today, out var period) && period!.Category == "all", "Reference custom multi-year range and defaults remain accepted");
        assert(!OperationsOverviewQueries.TryPeriod("2026-02-29", "2026-12-03", "all", "01", today, out _)
            && !OperationsOverviewQueries.TryPeriod("2026-12-03", "2026-12-04", "all", "01", today, out _)
            && !OperationsOverviewQueries.TryPeriod("2026-12-03", "2026-12-02", "all", "01", today, out _), "Impossible, future and reversed dates rejected");
        assert(!OperationsOverviewQueries.TryPeriod("2026-12-01", "2026-12-03", "unknown", "01", today, out _)
            && !OperationsOverviewQueries.TryPeriod("2026-12-01", "2026-12-03", "all", "02", today, out _), "Only reference shop/category scopes accepted");
        var periodRow = new Dictionary<string, object?>
        {
            ["quality"] = """{"hasFacts":true,"missingFx":true,"missingSourceValues":false,"shopGap":false}""",
            ["coverage"] = """{"startDate":"2026-12-01","endDate":"2026-12-02","missingDates":["2026-12-03"]}""",
            ["summary"] = """{"sales":null,"netProfit":null,"netProfitRate":null,"units":"0","adSpend":null,"tacos":null}""",
            ["trend"] = "[]", ["sites"] = "[]", ["categories"] = "[]",
        };
        var periodResult = JsonSerializer.SerializeToElement(OperationsOverviewQueries.MapPeriod(periodRow, period!), new JsonSerializerOptions(JsonSerializerDefaults.Web));
        assert(periodResult.GetProperty("filters").GetProperty("startDate").GetString() == "2024-01-01" && periodResult.GetProperty("currency").GetString() == "CNY", "Period filter echo and monetary currency match the response contract");
        assert(periodResult.GetProperty("dataStatus").GetString() == "partial" && periodResult.GetProperty("warnings").GetArrayLength() == 2
            && periodResult.GetProperty("summary").GetProperty("sales").ValueKind == JsonValueKind.Null && periodResult.GetProperty("summary").GetProperty("units").GetString() == "0", "Missing FX/coverage stays partial without fabricating money or discarding observed zero units");
    }

    public static void RunMonthly(Action<bool, string> assert)
    {
        var today = new DateOnly(2026, 12, 2);
        assert(OperationsMonthlyOverview.TryFilter("2026-12", null, null, today, out var filter, out var scope)
            && scope!.ActualTo == new DateOnly(2026, 12, 1), "Monthly actuals stop at Shanghai yesterday");
        assert(!OperationsMonthlyOverview.TryFilter("2027-01", "all", "all", today, out _, out _)
            && !OperationsMonthlyOverview.TryFilter("2026-2", "all", "all", today, out _, out _)
            && !OperationsMonthlyOverview.TryFilter("2026-12", "all", "02", today, out _, out _), "Future/malformed month and unknown shop rejected");
        var at = new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero);
        GoalPersonRow[] people = [new("p1", "现姓名", "active", 1, at, at)];
        GoalPlanRow[] plans = [new(2026, "p1", [12], 1, at)];
        GoalTargetRow[] targets = [new(2026, 12, "p1", 1000m, 200m, "active", null, null)];
        GoalIdentityRow[] identities = [new("m1", "p1", "a", "历史姓名", new(2026, 1, 1), null)];
        OperationsMonthlyFact[] facts = [new("a", "历史姓名", "CNY", new(2026, 12, 1), true, 100m, 20m, 4m, -10m)];
        var coverage = GoalCoverage.ForAccounts(["a"], [new(2026, 12, 1)]);
        var book = new Yfn.Workbench.Api.Infrastructure.RateBook();
        JsonElement Json(object value) => JsonSerializer.SerializeToElement(value, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        JsonElement Metrics(JsonElement result) => result.GetProperty("operators")[0].GetProperty("metrics");
        var current = Json(OperationsMonthlyOverview.Build(filter!, scope!, people, plans, targets, identities, facts, book, coverage));
        var metrics = Metrics(current);
        assert(current.GetProperty("operators")[0].GetProperty("id").GetString() == "p1" && metrics.GetProperty("sales").GetString() == "100"
            && metrics.GetProperty("salesCompletionRate").GetString() == "0.1", "Existing explicit historical identity remains authoritative over current display name");
        assert(metrics.GetProperty("units").GetString() == "4" && metrics.GetProperty("adSpend").GetString() == "10"
            && metrics.GetProperty("netProfit").GetString() == "20", "Units, absolute ad spend and net profit are independent; no second ad deduction");

        var missingFx = Json(OperationsMonthlyOverview.Build(filter!, scope!, people, plans, targets, identities,
            [facts[0] with { Currency = "EUR" }], book, coverage));
        assert(Metrics(missingFx).GetProperty("sales").ValueKind == JsonValueKind.Null && Metrics(missingFx).GetProperty("units").GetString() == "4"
            && Metrics(missingFx).GetProperty("adSpend").ValueKind == JsonValueKind.Null, "Missing FX does not erase known units or relabel foreign money CNY");
        var unassignedFx = Json(OperationsMonthlyOverview.Build(filter!, scope!, [], [], [], [],
            [facts[0] with { Currency = "EUR" }], book, coverage));
        assert(unassignedFx.GetProperty("operators")[0].GetProperty("actualState").GetString() == "unknown", "Synthetic unassigned bucket cannot call missing-FX amounts complete");
        var unrelated = Json(OperationsMonthlyOverview.Build(filter!, scope!,
            [people[0], people[0] with { PersonId = "p2", DisplayName = "其他一" }, people[0] with { PersonId = "p3", DisplayName = "其他二" }],
            plans, targets, [identities[0], identities[0] with { PersonId = "p2", SourceAccount = "b", OwnerName = "其他" }, identities[0] with { PersonId = "p3", SourceAccount = "b", OwnerName = "其他" }], facts, book, coverage));
        assert(unrelated.GetProperty("personnelStatus").GetString() == "available", "Unrelated nonparticipating identity conflicts do not contaminate the current scope");
        OperationsMonthlyOverview.TryFilter("2026-12", null, null, new(2026, 12, 3), out _, out var partialScope);
        var partial = Json(OperationsMonthlyOverview.Build(filter!, partialScope!, people, plans, targets, identities, facts, book, coverage));
        assert(Metrics(partial).GetProperty("sales").ValueKind == JsonValueKind.Null
            && partial.GetProperty("operators")[0].GetProperty("knownActuals").GetProperty("sales").GetString() == "100"
            && partial.GetProperty("overall").GetProperty("salesCompletionRate").ValueKind == JsonValueKind.Null, "Incomplete account coverage exposes labelled known subtotal but no full actual/completion");
        assert(partial.GetProperty("coverage").GetProperty("missingDates")[0].GetString() == "2026-12-02", "Missing elapsed day is exact and today is excluded");

        var outside = Json(OperationsMonthlyOverview.Build(filter!, scope!, people, plans, targets, identities,
            [facts[0], facts[0] with { InScope = false, Sales = 50m }], book, coverage));
        assert(Metrics(outside).GetProperty("sales").GetString() == "100" && Metrics(outside).GetProperty("salesTarget").ValueKind == JsonValueKind.Null
            && outside.GetProperty("targetsStatus").GetString() == "not_applicable", "Facts outside the four-store operating scope prevent comparison with full personal targets");
        var unknownScope = Json(OperationsMonthlyOverview.Build(filter!, scope!, people, plans, targets, identities,
            [facts[0] with { InScope = false, ScopeKnown = false }], book, coverage));
        assert(unknownScope.GetProperty("dataStatus").GetString() == "partial"
            && Metrics(unknownScope).GetProperty("sales").ValueKind == JsonValueKind.Null
            && Metrics(unknownScope).GetProperty("units").ValueKind == JsonValueKind.Null
            && unknownScope.GetProperty("operators")[0].GetProperty("knownActuals").GetProperty("sales").ValueKind == JsonValueKind.Null
            && unknownScope.GetProperty("overall").GetProperty("sales").ValueKind == JsonValueKind.Null, "Missing or conflicting shop membership is unknown, never a covered zero or an empty result");
        var partlyMapped = Json(OperationsMonthlyOverview.Build(filter!, scope!, people, plans, targets, identities,
            [facts[0], facts[0] with { InScope = false, ScopeKnown = false, Sales = 50m }], book, coverage));
        assert(Metrics(partlyMapped).GetProperty("sales").ValueKind == JsonValueKind.Null
            && partlyMapped.GetProperty("operators")[0].GetProperty("knownActuals").GetProperty("sales").GetString() == "100"
            && partlyMapped.GetProperty("operators")[0].GetProperty("actualState").GetString() == "unknown"
            && partlyMapped.GetProperty("overall").GetProperty("salesCompletionRate").ValueKind == JsonValueKind.Null, "Confirmed scoped subtotal is retained without promoting incomplete shop mapping to full actual/completion");
        var filtered = Json(OperationsMonthlyOverview.Build(filter! with { Category = "hose" }, scope!, people, plans, targets, identities, facts, book, coverage));
        assert(Metrics(filtered).GetProperty("salesTarget").ValueKind == JsonValueKind.Null
            && filtered.GetProperty("operators")[0].GetProperty("hasMonthlyTarget").GetBoolean(), "Subset filters suppress target comparison without pretending the saved target is absent");
        var zero = Json(OperationsMonthlyOverview.Build(filter!, scope!, people, plans,
            [targets[0] with { SalesTarget = 0m }], identities, facts, book, coverage));
        assert(Metrics(zero).GetProperty("salesTarget").GetString() == "0.00"
            && Metrics(zero).GetProperty("salesCompletionRate").ValueKind == JsonValueKind.Null, "Explicit zero target remains zero and cannot produce a completion rate");

        GoalPersonRow[] pair = [people[0] with { DisplayName = "同名" }, people[0] with { PersonId = "p2", DisplayName = "同名" }];
        GoalPlanRow[] pairPlans = [plans[0], plans[0] with { PersonId = "p2" }];
        GoalTargetRow[] pairTargets = [targets[0], targets[0] with { PersonId = "p2" }];
        var conflict = Json(OperationsMonthlyOverview.Build(filter!, scope!, pair, pairPlans, pairTargets, [],
            [facts[0] with { Owner = "同名" }], book, coverage));
        assert(conflict.GetProperty("operators").GetArrayLength() == 3 && conflict.GetProperty("overall").GetProperty("sales").GetString() == "100"
            && Metrics(conflict).GetProperty("sales").ValueKind == JsonValueKind.Null && conflict.GetProperty("targetsStatus").GetString() == "not_applicable", "Same-name claim conflict is shown once, never split or double counted");
        pair[0] = people[0]; pair[1] = pair[1] with { DisplayName = "无匹配" };
        var missingPerson = Json(OperationsMonthlyOverview.Build(filter!, scope!, pair, pairPlans, pairTargets, identities, facts, book, coverage));
        assert(missingPerson.GetProperty("overall").GetProperty("sales").GetString() == "100"
            && missingPerson.GetProperty("overall").GetProperty("salesCompletionRate").ValueKind == JsonValueKind.Null, "Known operating total cannot stand in for one target person's unknown actuals");

        var transferred = Json(OperationsMonthlyOverview.Build(filter!, scope!, pair,
            [plans[0] with { Months = [] }, pairPlans[1]],
            [targets[0] with { State = "transferred", TransferId = "t1", TransferredToPersonId = "p2" }, pairTargets[1]],
            [identities[0] with { PersonId = "p2" }], facts, book, coverage));
        assert(transferred.GetProperty("operators").GetArrayLength() == 1
            && transferred.GetProperty("overall").GetProperty("salesTarget").GetString() == "1000.00", "Transferred history and nonparticipating source person do not inflate active targets");
        OperationsMonthlyOverview.TryFilter("2026-12", null, null, new(2026, 12, 1), out _, out var firstDay);
        var notStarted = Json(OperationsMonthlyOverview.Build(filter!, firstDay!, people, plans, targets, identities, [], book, GoalCoverage.Unavailable));
        assert(notStarted.GetProperty("actualRange").ValueKind == JsonValueKind.Null
            && notStarted.GetProperty("comparisonState").GetString() == "notStarted"
            && Metrics(notStarted).GetProperty("salesTarget").GetString() == "1000.00"
            && Metrics(notStarted).GetProperty("sales").ValueKind == JsonValueKind.Null, "Month-first-day has saved goals but no fabricated actual range or zero sales");

        var shop = new Current.Shop("a", "eu", "AZ01EU", "DE", at, 1, 1);
        var secondShop = shop with { Market = "uk", Store = "AZ12UK", Site = "UK" };
        var listing = new Current.Listing("a", "eu", "listing", "sku", "asin", "Item", "0", "现姓名", at, 1, 1);
        var otherListing = listing with { Id = "listing-two", Sku = "other", Asin = "other", Owner = "缺目标" };
        var secondShopListing = listing with { Market = "uk" };
        var day = new DateOnly(2026, 12, 1);
        var fact = new Current.Fact("a", "eu", "sku", "asin", day, "CNY", 100m, 20m, 4m, -10m, IsHose: true);
        var toolsFact = fact with { Sku = "lost", Asin = "lost", Sales = 25m, Profit = -5m, IsHose = false };
        var newFacts = Current.Attribute([listing, otherListing, secondShopListing], [fact, toolsFact]);
        var source = new Current.Data([listing, otherListing], [shop], newFacts, ["a"], [new("a", "scope", day, true)], book, []);
        var home = Json(OperationsMonthlyOverview.BuildCurrent(filter!, scope!, people, plans, targets, source));
        var homeTotals = home.GetProperty("overall");
        assert(home.GetProperty("targetsStatus").GetString() == "partial" && homeTotals.GetProperty("sales").GetString() == "125"
            && homeTotals.GetProperty("salesTarget").GetString() == "1000.00" && homeTotals.GetProperty("salesCompletionRate").GetString() == "0.125"
            && homeTotals.GetProperty("netProfitTarget").GetString() == "200.00" && homeTotals.GetProperty("netProfitCompletionRate").GetString() == "0.075",
            "Current Home non-blocking targets and rates include all scoped realized actuals, even when some sales/owners lack assigned targets");
        assert(home.GetProperty("operators").EnumerateArray().Any(o => o.GetProperty("name").GetString() == "现姓名"
            && o.GetProperty("metrics").GetProperty("sales").GetString() == "100")
            && home.GetProperty("operators").EnumerateArray().Any(o => o.GetProperty("id").GetString() == "__unassigned__"
                && o.GetProperty("metrics").GetProperty("sales").GetString() == "25"), "Home assigns by current listing and preserves a separate unmatched bucket");
        const string directoryId = "pgp_00000000000000000000000000000001";
        var collisionSource = source with
        {
            Listings = [listing with { Owner = "张三" }, otherListing with { Owner = directoryId },
                listing with { Id = "listing-unassigned", Owner = null }],
            Facts = [],
        };
        var collision = Json(OperationsMonthlyOverview.BuildCurrent(filter!, scope!,
            [people[0] with { PersonId = directoryId, DisplayName = "张三" }],
            [plans[0] with { PersonId = directoryId }], [targets[0] with { PersonId = directoryId }], collisionSource));
        var operatorIds = collision.GetProperty("operators").EnumerateArray()
            .ToDictionary(o => o.GetProperty("name").GetString()!, o => o.GetProperty("id").GetString(), StringComparer.Ordinal);
        assert(operatorIds.Count == 3 && operatorIds.Values.Distinct(StringComparer.Ordinal).Count() == 3
            && operatorIds["张三"] == directoryId && operatorIds[directoryId] == "op:" + directoryId
            && operatorIds["未分配"] == "__unassigned__", "Home keeps directory, listing-only and unassigned IDs disjoint");
        assert(home.EnumerateObject().Select(p => p.Name).Order().SequenceEqual(current.EnumerateObject().Select(p => p.Name).Order())
            && homeTotals.EnumerateObject().Select(p => p.Name).Order().SequenceEqual(current.GetProperty("overall").EnumerateObject().Select(p => p.Name).Order()),
            "Home current-owner response preserves every previous JSON envelope and metric key");
        var configured = Json(OperationsMonthlyOverview.BuildCurrent(filter!, scope!, people, plans, targets,
            source with { Listings = [listing], Facts = [newFacts[0]] }));
        var notConfigured = Json(OperationsMonthlyOverview.BuildCurrent(filter!, scope!, people, plans, [], source));
        assert(configured.GetProperty("targetsStatus").GetString() == "configured"
            && notConfigured.GetProperty("targetsStatus").GetString() == "not_configured"
            && notConfigured.GetProperty("overall").GetProperty("salesTarget").ValueKind == JsonValueKind.Null,
            "Current Home distinguishes all configured goals from no configured goals");
        var subsetFilter = filter! with { Shop = "01", Category = "hose" };
        var subsetStores = Current.HomeStores(subsetFilter.Shop);
        var subsetMembership = new[] { shop, secondShop }.ToDictionary(s => (s.Account, s.Market), s => (bool?)subsetStores.Contains(s.Store));
        var candidateFacts = Current.Attribute([listing, otherListing, secondShopListing], [fact, toolsFact, fact with { Market = "uk", Sales = 300m }]);
        var (subsetFacts, unknown, outsideOwners) = Current.FilterHomeFacts(candidateFacts, subsetMembership, subsetFilter.Category);
        var subset = Json(OperationsMonthlyOverview.BuildCurrent(subsetFilter, scope!, people, plans, targets,
            source with { Facts = subsetFacts, UnknownShops = unknown, OutsideOwners = outsideOwners }));
        var subsetTotals = subset.GetProperty("overall");
        assert(subset.GetProperty("targetsStatus").GetString() == "not_applicable"
            && subsetTotals.GetProperty("sales").GetString() == "100"
            && subsetTotals.GetProperty("salesTarget").ValueKind == JsonValueKind.Null
            && subsetTotals.GetProperty("salesCompletionRate").ValueKind == JsonValueKind.Null
            && subset.GetProperty("operators").EnumerateArray().Single(o => o.GetProperty("name").GetString() == "现姓名")
                .GetProperty("metrics").GetProperty("sales").GetString() == "100"
            && unknown == 0 && outsideOwners.SequenceEqual(["现姓名"]),
            "Current Home shop 01/hose excludes other categories and shops, attributes by current listing and suppresses target comparisons");
        var (subsetTools, _, _) = Current.FilterHomeFacts(candidateFacts, subsetMembership, "tools");
        assert(subsetTools.Length == 1 && subsetTools[0].Fact == toolsFact, "Current Home tools is the complement of hose in the selected shop");
        var duplicate = Json(OperationsMonthlyOverview.BuildCurrent(filter!, scope!, [people[0], people[0] with { PersonId = "p2" }],
            [plans[0], plans[0] with { PersonId = "p2" }], [targets[0], targets[0] with { PersonId = "p2", ProfitTarget = null }], source));
        assert(duplicate.GetProperty("overall").GetProperty("salesTarget").ValueKind == JsonValueKind.Null
            && duplicate.GetProperty("overall").GetProperty("netProfitTarget").GetString() == "200.00"
            && duplicate.GetProperty("warnings").EnumerateArray().Any(w => w.GetString()!.Contains("同名目标冲突")),
            "Home suppresses only the conflicted team metric and emits the same-name warning");
        var crossScope = Json(OperationsMonthlyOverview.BuildCurrent(filter!, scope!, people, plans, targets,
            source with { OutsideOwners = ["现姓名"] }));
        assert(crossScope.GetProperty("overall").GetProperty("sales").GetString() == "125"
            && crossScope.GetProperty("targetsStatus").GetString() == "not_applicable",
            "Current Home reports scoped actuals but does not compare a target whose owner also has outside-store facts");
        var unsafeShop = Json(OperationsMonthlyOverview.BuildCurrent(filter!, scope!, people, plans, targets, source with { UnknownShops = 1 }));
        assert(unsafeShop.GetProperty("overall").GetProperty("sales").ValueKind == JsonValueKind.Null
            && unsafeShop.GetProperty("targetsStatus").GetString() == "not_applicable", "Unknown Home shop membership never manufactures an actual or comparable rate");
    }
}
