using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Checks;

// Offline checks of the Top100 module: provider catalogue attribution, safe product links, the read-row decoder
// (unknown values and booleans stay null) and the configuration validators. No database, network or scheduler.
public static class Top100Checks
{
    public static void Run(Action<bool, string> assert)
    {
        // Implemented consumers: Top100 is attributed ONLY to its own category-BestSeller interfaces, never to an ABA
        // interface, and xydc is absent because it has no confirmed category BestSeller tool.
        var top100 = OperationsCatalog.Consumers
            .Where(consumer => consumer.ModuleKey == "top100")
            .Select(consumer => consumer.ProviderId + "|" + consumer.InterfaceId)
            .OrderBy(value => value, StringComparer.Ordinal)
            .ToArray();
        assert(top100.SequenceEqual([
            "sellersprite|sellersprite:asin_list",
            "sorftime-legacy|sorftime-legacy:category_products"]),
            "Top100 consumers are its own category-rank interfaces");
        assert(OperationsCatalog.Consumers.Any(consumer =>
                consumer.ModuleKey == "marketTraffic" && consumer.ProviderId == "sellersprite" &&
                consumer.InterfaceId == "sellersprite:keyword_aba_trend") &&
            OperationsCatalog.Consumers.Any(consumer =>
                consumer.ModuleKey == "competitorMonitoring" && consumer.ProviderId == "sellersprite" &&
                consumer.InterfaceId == "sellersprite:asin_detail") &&
            OperationsCatalog.Consumers.Any(consumer =>
                consumer.ModuleKey == "top100" && consumer.ProviderId == "sellersprite" &&
                consumer.InterfaceId == "sellersprite:asin_list"),
            "The three SellerSprite V2 consumer IDs are exposed through the module-to-provider assignments");
        assert(!OperationsCatalog.Consumers.Any(consumer =>
                consumer.InterfaceId is "sellersprite:aba_research_trend" or "sellersprite:asin_detail_with_coupon_trend"
                    or "sellersprite:product_research"),
            "Retired SellerSprite V1 interface ids are no longer attributed to any module");
        assert(OperationsCatalog.Consumers.All(consumer =>
                consumer.ModuleKey != "top100" || !consumer.InterfaceId.Contains("aba", StringComparison.Ordinal)),
            "No ABA interface is attributed to Top100");
        assert(OperationsCatalog.Consumers.Any(consumer =>
                consumer.ModuleKey == "top100" && consumer.ProviderId == "sorftime-legacy"),
            "Top100 usage can be filtered by its provider in the central ledger");
        assert(OperationsCatalog.ConsumersOf("sorftime-legacy").Any(consumer => consumer.ModuleKey == "top100") &&
            OperationsCatalog.ConsumersOf("sorftime-legacy").Any(consumer => consumer.ModuleKey == "marketTraffic"),
            "One provider ring serves both modules");
        assert(OperationsCatalog.FindModule("top100").State == "implemented", "Top100 module is reported implemented");
        assert(OperationsCatalog.FindModule("competitorMonitoring").State == "implemented",
            "Competitor monitoring is reported implemented");
        assert(OperationsCatalog.FindModule("ownedAsin").State == "notImplemented",
            "The placeholder module keeps its not-implemented state");
        // Both adapters now rest on a documented official interface; the catalogue no longer hides either behind an
        // "unconfirmed" marker, and it states WHICH rank each one really is.
        var sellerspriteAba = OperationsCatalog.FindProvider("sellersprite")!;
        assert(sellerspriteAba.InterfaceId == "sellersprite:keyword_aba_trend" &&
            sellerspriteAba.Endpoint == "https://mcp.sellersprite.com/v2/mcp" &&
            sellerspriteAba.Unit == "request" &&
            sellerspriteAba.CountingRule.Contains("非空成功", StringComparison.Ordinal) &&
            sellerspriteAba.CountingRule.Contains("参数错误", StringComparison.Ordinal) &&
            sellerspriteAba.CountingRule.Contains("空结果", StringComparison.Ordinal),
            "SellerSprite uses the V2 endpoint and bills one request unit per nonempty success, zero for rejected arguments or empty results");
        var sellerspriteCompetitor = OperationsCatalog.CompetitorProviders.Single(provider => provider.ProviderId == "sellersprite");
        assert(sellerspriteCompetitor.InterfaceId == "sellersprite:asin_detail" &&
            sellerspriteCompetitor.Unit == "request" &&
            sellerspriteCompetitor.CountingRule.Contains("1 次", StringComparison.Ordinal) &&
            sellerspriteCompetitor.CountingRule.Contains("空结果", StringComparison.Ordinal),
            "SellerSprite competitor detail is asin_detail with one request unit per successful call");
        var sellerspriteTop100 = OperationsCatalog.FindTop100Provider("sellersprite")!;
        assert(sellerspriteTop100.InterfaceId == "sellersprite:asin_list" &&
            sellerspriteTop100.ContractState == "documented" &&
            sellerspriteTop100.Unit == "request" &&
            sellerspriteTop100.CountingRule.Contains("每页", StringComparison.Ordinal) &&
            sellerspriteTop100.CountingRule.Contains("空结果", StringComparison.Ordinal),
            "SellerSprite asin_list is a documented interface billed one request unit per page, zero for rejected arguments or empty results");
        assert(OperationsCatalog.FindTop100Provider("sorftime-legacy")!.ContractState == "documented",
            "Sorftime category_products contract is documented");
        var sellerspriteRankLabel = OperationsCatalog.Top100RankKindLabel("sellersprite");
        assert(OperationsCatalog.Top100RankKind("sellersprite") == "subCategoryBsrRank" &&
            sellerspriteRankLabel.Contains("BSR", StringComparison.Ordinal) &&
            sellerspriteRankLabel.Contains("categoryId", StringComparison.Ordinal) &&
            sellerspriteRankLabel.Contains("filterSub", StringComparison.Ordinal) &&
            sellerspriteRankLabel.Contains("subBsr 1–100", StringComparison.Ordinal) &&
            sellerspriteRankLabel.Contains("子类目 BSR", StringComparison.Ordinal),
            "SellerSprite is labelled as a sub-category BSR rank over the exact category, filterSub and subBsr 1–100 window");
        assert(OperationsCatalog.Top100RankKind("sorftime-legacy") == "bestSellers",
            "Sorftime category_products is the documented BestSeller Top100");
        assert(!OperationsCatalog.Consumers.Any(consumer =>
                consumer.InterfaceId.Contains("bsr_category_best_seller", StringComparison.Ordinal)),
            "The invented bsr_category_best_seller tool name is gone from the catalogue");
        assert(!OperationsCatalog.IsTop100Provider("xydc") && !OperationsCatalog.IsTop100Provider(null),
            "xydc is not a Top100 provider");
        assert(OperationsCatalog.IsAnyProvider("sorftime-legacy") && OperationsCatalog.IsAnyProvider("xydc") &&
            !OperationsCatalog.IsAnyProvider("nope"), "Run/usage filters accept every catalogued provider id");

        // Safe, site-specific Amazon links: the domain comes from the site table, never from upstream text.
        assert(OperationsCatalog.AsinUrl("UK", "B0CB1FW5FC") == "https://www.amazon.co.uk/dp/B0CB1FW5FC", "UK link domain");
        assert(OperationsCatalog.AsinUrl("DE", "B0CB1FW5FC") == "https://www.amazon.de/dp/B0CB1FW5FC", "DE link domain");
        assert(OperationsCatalog.AsinUrl("FR", "b0cB1fW5fC") == "https://www.amazon.fr/dp/b0cB1fW5fC", "FR link keeps the ASIN");
        assert(OperationsCatalog.AsinUrl("IT", "B0CB1FW5FC") == "https://www.amazon.it/dp/B0CB1FW5FC", "IT link domain");
        assert(OperationsCatalog.AsinUrl("ES", "B0CB1FW5FC") == "https://www.amazon.es/dp/B0CB1FW5FC", "ES link domain");
        assert(OperationsCatalog.AsinUrl("DE", null) is null && OperationsCatalog.AsinUrl("DE", "") is null,
            "No ASIN means no link");
        assert(OperationsCatalog.AsinUrl("DE", "../../etc/passwd") is null &&
            OperationsCatalog.AsinUrl("DE", "B0CB1FW5F") is null &&
            OperationsCatalog.AsinUrl("DE", "B0CB1FW5FC?x=1") is null, "Malformed ASIN builds no link");
        assert(OperationsCatalog.AsinUrl("US", "B0CB1FW5FC") is null, "Unsupported site builds no link");
        assert(OperationsCatalog.SiteCurrency("UK") == "GBP" && OperationsCatalog.SiteCurrency("ES") == "EUR",
            "Site currency is the marketplace currency");

        // Read-row decoding: an unknown value stays null, a stated false stays false.
        var product = Top100Reads.DecodeProduct(new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["position"] = 1, ["rank"] = null, ["major_category_rank"] = null, ["minor_category_rank"] = 3_000_000_000L,
            ["minor_category_name"] = "Portable Power Banks", ["image_url"] = null, ["asin"] = "B0CB1FW5FC",
            ["brand"] = null, ["price"] = "21.9900", ["currency"] = "EUR", ["rating"] = "4.40",
            ["review_count"] = 87_750L, ["listed_at"] = "2024-06-14", ["listing_days"] = 500L,
            ["fulfillment"] = "FBA", ["has_a_plus"] = false, ["has_video"] = null, ["raw_product_index"] = 0,
        });
        assert(product.Position == 1 && product.Rank is null && product.MajorCategoryRank is null,
            "Absent ranks decode to null");
        assert(product.MinorCategoryRank == 3_000_000_000L, "Large category rank decodes exactly");
        assert(product.Price == "21.9900" && product.Rating == "4.40" && product.Currency == "EUR",
            "Decimal values decode as invariant strings");
        assert(product.HasAPlus is false, "A stated false stays false");
        assert(product.HasVideo is null, "An unstated boolean stays null, never false");
        assert(product.ListedAt == "2024-06-14" && product.ListingDays is null,
            "A row decoded without a read date reports no age rather than a stored one");
        assert(Top100Reads.ListingDays(new DateOnly(2026, 10, 28), "2024-06-14") ==
            new DateOnly(2026, 10, 28).DayNumber - new DateOnly(2024, 6, 14).DayNumber,
            "Listing date and days are derived from the read date");

        // The current age is re-derived on every read from the Asia/Shanghai TODAY, so a historical snapshot shows
        // today's age instead of the age it was collected at.
        var aged = Top100Reads.DecodeProduct(new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["position"] = 1, ["rank"] = 1, ["major_category_rank"] = null, ["minor_category_rank"] = 1,
            ["minor_category_name"] = null, ["image_url"] = null, ["asin"] = "B0CB1FW5FC", ["brand"] = null,
            ["price"] = null, ["currency"] = null, ["rating"] = null, ["review_count"] = null,
            ["listed_at"] = "2024-06-14", ["listing_days"] = 500L, ["fulfillment"] = null, ["has_a_plus"] = null,
            ["has_video"] = null, ["raw_product_index"] = 0,
        }, new DateOnly(2026, 10, 28));
        assert(aged.ListingDays == new DateOnly(2026, 10, 28).DayNumber - new DateOnly(2024, 6, 14).DayNumber,
            "A historical snapshot reports TODAY's listing age, not the stored one");
        var future = Top100Reads.DecodeProduct(new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["position"] = 1, ["rank"] = 1, ["major_category_rank"] = null, ["minor_category_rank"] = 1,
            ["minor_category_name"] = null, ["image_url"] = null, ["asin"] = "B0CB1FW5FC", ["brand"] = null,
            ["price"] = null, ["currency"] = null, ["rating"] = null, ["review_count"] = null,
            ["listed_at"] = "2027-01-01", ["listing_days"] = 500L, ["fulfillment"] = null, ["has_a_plus"] = null,
            ["has_video"] = null, ["raw_product_index"] = 0,
        }, new DateOnly(2026, 10, 28));
        assert(future.ListingDays is null, "A future listing date reports no age instead of a negative one");

        var empty = Top100Reads.DecodeProduct(new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["position"] = 2, ["rank"] = null, ["major_category_rank"] = null, ["minor_category_rank"] = null,
            ["minor_category_name"] = null, ["image_url"] = null, ["asin"] = null, ["brand"] = null, ["price"] = null,
            ["currency"] = null, ["rating"] = null, ["review_count"] = null, ["listed_at"] = null,
            ["listing_days"] = null, ["fulfillment"] = null, ["has_a_plus"] = null, ["has_video"] = null,
            ["raw_product_index"] = 1,
        });
        assert(empty.Asin is null && empty.Price is null && empty.HasAPlus is null && empty.HasVideo is null &&
            empty.ListingDays is null, "An all-unknown row decodes without inventing a value");

        var snapshot = Top100Reads.DecodeSnapshot(new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["snapshot_id"] = "ts_1", ["run_id"] = "ttr_1", ["request_id"] = "ttq_1", ["project_id"] = "prj_1",
            ["site_code"] = "DE", ["business_date"] = "2026-10-28", ["config_id"] = "top100cfg_1",
            ["label_at_collection"] = "充电宝 Top100", ["provider_id"] = "sorftime-legacy",
            ["interface_id"] = "sorftime-legacy:category_products", ["category_node_id"] = "7073960011",
            ["category_path"] = null, ["rank_kind"] = "bestSellers", ["expected_count"] = 100L,
            ["product_count"] = 100L, ["page_count"] = 1L, ["collected_at"] = new DateTimeOffset(2026, 10, 28, 9, 2, 11, TimeSpan.Zero),
            ["published_at"] = new DateTimeOffset(2026, 10, 28, 9, 2, 12, TimeSpan.Zero), ["completeness"] = "complete",
        });
        assert(snapshot.BusinessDate == "2026-10-28" && snapshot.ProductCount == 100L, "Snapshot summary decodes");
        assert(snapshot.CollectedAt == "2026-10-28T09:02:11+00:00", "CollectedAt keeps the stored moment");
        assert(snapshot.LabelAtCollection == "充电宝 Top100", "Immutable label at collection is preserved");

        assert(OperationsCatalog.CategoryIdentity("7073960011", null) == "7073960011" &&
            OperationsCatalog.CategoryIdentity(null, "A:B") == "A:B", "Category identity prefers the node id");

        // The catalogue is exercised in the order the API really touches it: the lazy Consumers list must be readable
        // from a cold start (the first-pass static-initialisation defect was exactly a Consumers built too early).
        var smoke = Top100ProviderCatalogSmoke.Check();
        assert(smoke.Length == 0, "Provider catalogue smoke check: " + string.Join("; ", smoke));

        // A not-yet-migrated database must answer a documented "unavailable" payload instead of a 500 page.
        assert(Top100Reads.IsInstalledException(Postgres("42P01")) &&
            Top100Reads.IsInstalledException(Postgres("42501")) &&
            Top100Reads.IsInstalledException(Postgres("3F000")) &&
            !Top100Reads.IsInstalledException(Postgres("23505")),
            "Data-layer failures are recognised and unrelated errors are not swallowed");
        assert(OperationsCatalog.BusinessDate(new DateTimeOffset(2026, 10, 28, 15, 59, 0, TimeSpan.Zero)) ==
            new DateOnly(2026, 10, 28) &&
            OperationsCatalog.BusinessDate(new DateTimeOffset(2026, 10, 28, 16, 0, 0, TimeSpan.Zero)) ==
            new DateOnly(2026, 10, 29), "Business date rolls over at 16:00 UTC (00:00 Asia/Shanghai)");

        // A published row names the response and the page-local index it came from; both are decoded, never inferred.
        var evidenced = Top100Reads.DecodeProduct(new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["position"] = 3, ["rank"] = 3, ["major_category_rank"] = null, ["minor_category_rank"] = 3,
            ["minor_category_name"] = null, ["image_url"] = null, ["asin"] = "B0CB1FW5FC", ["brand"] = null,
            ["price"] = null, ["currency"] = null, ["rating"] = null, ["review_count"] = null, ["listed_at"] = null,
            ["listing_days"] = null, ["fulfillment"] = null, ["has_a_plus"] = null, ["has_video"] = null,
            ["raw_product_index"] = 2, ["source_response_id"] = 41L,
        });
        assert(evidenced.SourceResponseId == 41L, "The per-row evidence link is decoded");
        var unevidenced = Top100Reads.DecodeProduct(new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["position"] = 3, ["rank"] = 3, ["major_category_rank"] = null, ["minor_category_rank"] = 3,
            ["minor_category_name"] = null, ["image_url"] = null, ["asin"] = "B0CB1FW5FC", ["brand"] = null,
            ["price"] = null, ["currency"] = null, ["rating"] = null, ["review_count"] = null, ["listed_at"] = null,
            ["listing_days"] = null, ["fulfillment"] = null, ["has_a_plus"] = null, ["has_video"] = null,
            ["raw_product_index"] = 2,
        });
        assert(unevidenced.SourceResponseId is null, "A row with no stored response decodes as unevidenced");

        // The run keeps the category it was accepted for inside the SNAPSHOT row itself: no second read of
        // ops.top100_run is needed (or granted) to explain a historical snapshot.
        var runSnapshot = Top100Reads.DecodeSnapshot(new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["snapshot_id"] = "ts_2", ["run_id"] = "ttr_2", ["request_id"] = "ttq_2", ["project_id"] = "prj_1",
            ["site_code"] = "DE", ["business_date"] = "2026-10-28", ["config_id"] = "top100cfg_1",
            ["label_at_collection"] = "充电宝 Top100", ["provider_id"] = "sellersprite",
            ["interface_id"] = "sellersprite:product_research", ["category_node_id"] = "3741281",
            ["category_path"] = "A:B:C", ["rank_kind"] = "subCategoryBsrRank", ["expected_count"] = 100L,
            ["product_count"] = 100L, ["page_count"] = 1L, ["collected_at"] = null, ["published_at"] = null,
            ["completeness"] = "complete",
        });
        assert(runSnapshot.CategoryNodeId == "3741281" && runSnapshot.CategoryPath == "A:B:C" &&
            runSnapshot.RunId == "ttr_2" && runSnapshot.ConfigId == "top100cfg_1",
            "The snapshot row itself carries the run id and the immutable category it was collected for");
        assert(runSnapshot.InterfaceId == "sellersprite:product_research" &&
            !OperationsCatalog.Consumers.Any(consumer => consumer.InterfaceId == "sellersprite:product_research"),
            "A historical snapshot keeps its original interface id while current Top100 runs use sellersprite:asin_list");
        assert(CollectionScheduler.Top100ScheduledCommand == "yfn_new/yfn_top100.py --capability top100 --scheduled",
            "The scheduled definition differs from the manual one only by the documented flag");

        SnapshotDetailSerialization(assert);
        ParentSalesProjection(assert);
        ConfigurationName(assert);
        RunStateFilter(assert);
        ScheduleReadiness(assert);
    }

    // The snapshot detail payload is the object the endpoint really returns, so it is serialised HERE with the same
    // web defaults (camelCase) minimal APIs use. A duplicated JSON property name is not a compile error: it fails at
    // request time, which is exactly how the colliding `runCategoryNodeId`/`RunCategoryNodeId` pair escaped a build.
    private static void SnapshotDetailSerialization(Action<bool, string> assert)
    {
        var web = new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web);
        var row = Top100Reads.DecodeSnapshot(new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["snapshot_id"] = "ts_9", ["run_id"] = "ttr_9", ["request_id"] = "ttq_9", ["project_id"] = "prj_1",
            ["site_code"] = "DE", ["business_date"] = "2026-10-28", ["config_id"] = "top100cfg_1",
            ["label_at_collection"] = "充电宝 Top100", ["provider_id"] = "sorftime-legacy",
            ["interface_id"] = "sorftime-legacy:category_products", ["category_node_id"] = "7073960011",
            ["category_path"] = "A:B", ["rank_kind"] = "bestSellers", ["expected_count"] = 100L,
            ["product_count"] = 2L, ["page_count"] = 1L, ["collected_at"] = null, ["published_at"] = null,
            ["completeness"] = "complete",
        });
        var products = new[]
        {
            Top100Reads.DecodeProduct(new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["position"] = 1, ["rank"] = 1, ["major_category_rank"] = null, ["minor_category_rank"] = 1,
                ["minor_category_name"] = null, ["image_url"] = null, ["asin"] = "B0CB1FW5FC", ["brand"] = null,
                ["price"] = "21.99", ["currency"] = null, ["rating"] = null, ["review_count"] = null,
                ["listed_at"] = null, ["listing_days"] = null, ["fulfillment"] = null, ["has_a_plus"] = null,
                ["has_video"] = null, ["raw_product_index"] = 0, ["source_response_id"] = 41L,
            }, new DateOnly(2026, 10, 28)),
            Top100Reads.DecodeProduct(new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["position"] = 2, ["rank"] = 2, ["major_category_rank"] = null, ["minor_category_rank"] = 2,
                ["minor_category_name"] = null, ["image_url"] = null, ["asin"] = null, ["brand"] = null,
                ["price"] = null, ["currency"] = "EUR", ["rating"] = null, ["review_count"] = null,
                ["listed_at"] = null, ["listing_days"] = null, ["fulfillment"] = null, ["has_a_plus"] = null,
                ["has_video"] = null, ["raw_product_index"] = 1, ["source_response_id"] = 42L,
            }, new DateOnly(2026, 10, 28)),
        };

        // The three SellerSprite sales fields travel on the SAME product object under their fixed names.
        products[0] = products[0] with
        {
            ParentAsin = "B081RGNL17", ParentMonthlySales = "0", ChildSales30d = "4000",
        };

        string json;
        var payload = Top100Queries.SnapshotDetailDto(row, products);
        try { json = System.Text.Json.JsonSerializer.Serialize(payload, web); }
        catch (Exception ex) { assert(false, "Snapshot detail DTO serialises: " + ex.GetType().Name); return; }

        var root = System.Text.Json.JsonDocument.Parse(json).RootElement;
        // A JSON object cannot carry the same name twice: the collision fails exactly at the object that holds both
        // spellings, so every object of the payload is checked (array siblings legitimately repeat the same names).
        var duplicates = DuplicateNames(root).Distinct(StringComparer.Ordinal).ToArray();
        assert(duplicates.Length == 0,
            "Snapshot detail JSON has exactly one occurrence per property name in every object (duplicates: " +
            string.Join(",", duplicates) + ")");
        var names = ObjectNames(root).ToArray();
        // No PascalCase twin of a camelCase field survives (the collision's root cause).
        assert(!names.Any(name => name.Length > 0 && char.IsUpper(name[0])),
            "Snapshot detail JSON names are camelCase only, with no PascalCase twin");
        assert(!names.Contains("runCategoryNodeId", StringComparer.Ordinal) &&
            !names.Contains("provenanceIntact", StringComparer.Ordinal) &&
            !names.Contains("runCategoryPath", StringComparer.Ordinal),
            "Snapshot detail carries no redundant run-category field");

        var detail = root;
        assert(detail.GetProperty("snapshotId").GetString() == "ts_9", "detail snapshotId is present once");
        assert(detail.GetProperty("configId").GetString() == "top100cfg_1" &&
            detail.GetProperty("categoryLabelAtCollection").GetString() == "充电宝 Top100" &&
            detail.GetProperty("categoryNodeId").GetString() == "7073960011" &&
            detail.GetProperty("categoryPath").GetString() == "A:B" && detail.GetProperty("runId").GetString() == "ttr_9",
            "The stable detail fields consumed by the frontend are unchanged");
        var evidence = detail.GetProperty("rawResponseIds").EnumerateArray().Select(value => value.GetInt64()).ToArray();
        assert(evidence.SequenceEqual([41L, 42L]), "Per-row raw evidence linkage is still listed once, ordered");
        assert(detail.GetProperty("products").GetArrayLength() == 2 &&
            detail.GetProperty("products")[0].TryGetProperty("asin", out _),
            "Products are serialised beside the snapshot identity");
        var firstProduct = detail.GetProperty("products")[0];
        assert(firstProduct.GetProperty("parentAsin").GetString() == "B081RGNL17" &&
            firstProduct.GetProperty("parentMonthlySales").GetString() == "0" &&
            firstProduct.GetProperty("childSales30d").GetString() == "4000",
            "Parent ASIN and both unit counts are serialised as strings, with a real zero preserved");
        var secondProduct = detail.GetProperty("products")[1];
        assert(secondProduct.GetProperty("parentAsin").ValueKind == System.Text.Json.JsonValueKind.Null &&
            secondProduct.GetProperty("parentMonthlySales").ValueKind == System.Text.Json.JsonValueKind.Null &&
            secondProduct.GetProperty("childSales30d").ValueKind == System.Text.Json.JsonValueKind.Null,
            "A product without verified evidence carries the sales fields as null, never as 0");
    }

    // Every JSON object of the payload; a name repeated INSIDE one object is the runtime failure being guarded.
    private static IEnumerable<string> DuplicateNames(System.Text.Json.JsonElement element)
    {
        switch (element.ValueKind)
        {
            case System.Text.Json.JsonValueKind.Object:
                foreach (var group in element.EnumerateObject().GroupBy(property => property.Name, StringComparer.Ordinal))
                    if (group.Count() > 1) yield return group.Key;
                foreach (var property in element.EnumerateObject())
                    foreach (var name in DuplicateNames(property.Value)) yield return name;
                break;
            case System.Text.Json.JsonValueKind.Array:
                foreach (var item in element.EnumerateArray())
                    foreach (var name in DuplicateNames(item)) yield return name;
                break;
        }
    }

    // Every property name of every object, at any depth (used for the "no PascalCase twin" rule).
    private static IEnumerable<string> ObjectNames(System.Text.Json.JsonElement element)
    {
        switch (element.ValueKind)
        {
            case System.Text.Json.JsonValueKind.Object:
                foreach (var property in element.EnumerateObject())
                {
                    yield return property.Name;
                    foreach (var name in ObjectNames(property.Value)) yield return name;
                }
                break;
            case System.Text.Json.JsonValueKind.Array:
                foreach (var item in element.EnumerateArray())
                    foreach (var name in ObjectNames(item)) yield return name;
                break;
        }
    }

    // The central run filter accepts every state the table really stores, including the cooperatively stopped run.
    private static void RunStateFilter(Action<bool, string> assert)
    {
        var stopped = OperationsQueries.ParseRunFilter(null, null, null, null, null, "stopped", null, 50, 0);
        assert(stopped.Error is null && stopped.Value!.States!.SequenceEqual(["stopped"]),
            "The run filter accepts the stopped state");
        assert(OperationsQueries.ParseRunFilter(null, null, null, null, null, "stopped,failed", null, 50, 0).Value!
                .States!.SequenceEqual(["stopped", "failed"]),
            "The run filter accepts stopped inside a comma list");
        foreach (var legacy in new[] { "pending", "processing", "completed", "failed" })
            assert(OperationsQueries.ParseRunFilter(null, null, null, null, null, legacy, null, 50, 0).Error is null,
                "The run filter still accepts the legacy state " + legacy);
        foreach (var unknown in new[] { "cancelled", "Stopped", "stoppedx", "", ",", "partial" })
        {
            var rejected = OperationsQueries.ParseRunFilter(null, null, null, null, null, unknown, null, 50, 0);
            assert(rejected.Error is { Code: "invalidState" } && rejected.Error.Value.Detail.Contains("stopped"),
                "The run filter rejects the unknown state '" + unknown + "' and names the accepted states");
        }
        var options = OperationsQueries.RunStateOptions;
        assert(options.Contains("stopped") && options.Contains("pending") && options.Contains("completed") &&
            options.Contains("processing") && options.Contains("failed") && options.Length == 5,
            "The shared options advertise exactly the five accepted run states");
    }

    // Readiness of the DAILY entry is derived from the scheduler's task inventory (the mapped task is the MANUAL one),
    // so a missing, ambiguous, wrong-cron or wrong-time-zone daily task is reported instead of assumed ready.
    private static void ScheduleReadiness(Action<bool, string> assert)
    {
        assert(CollectionScheduler.Top100Command == "yfn_new/yfn_top100.py --capability top100",
            "The API mapping stays bound to the MANUAL command");
        assert(CollectionScheduler.Top100ScheduledCommand == "yfn_new/yfn_top100.py --capability top100 --scheduled",
            "The daily task command is the separate --scheduled entry");
        assert(CollectionScheduler.DailyScheduleCron == "0 9 * * *" &&
            CollectionScheduler.BusinessTimeZone == "Asia/Shanghai",
            "The documented daily schedule is 09:00 Asia/Shanghai");
    }

    // The three SellerSprite sales fields arrive already gated by the view (migration 0021): integral decimal strings,
    // a real zero kept as "0", every unknown NULL. The decoder must pass them through unchanged and must never fall
    // back to the parent figure, to revenue or to another snapshot's row.
    private static void ParentSalesProjection(Action<bool, string> assert)
    {
        var evidenced = Top100Reads.DecodeProduct(new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["position"] = 1, ["rank"] = 1, ["major_category_rank"] = null, ["minor_category_rank"] = 1,
            ["minor_category_name"] = null, ["image_url"] = null, ["asin"] = "B0CB1FW5FC", ["brand"] = null,
            ["price"] = null, ["currency"] = null, ["rating"] = null, ["review_count"] = null, ["listed_at"] = null,
            ["listing_days"] = null, ["fulfillment"] = null, ["has_a_plus"] = null, ["has_video"] = null,
            ["raw_product_index"] = 0, ["source_response_id"] = 41L,
            ["parent_asin"] = "B081RGNL17", ["parent_monthly_sales"] = "26289", ["child_sales_30d"] = "0",
        });
        assert(evidenced.ParentAsin == "B081RGNL17" && evidenced.ParentMonthlySales == "26289" &&
            evidenced.ChildSales30d == "0",
            "Parent ASIN and both unit counts decode as published, with a zero child count kept as 0");

        // Very large unit counts stay exact text: no int overflow and no float rounding on the read path.
        var huge = Top100Reads.DecodeProduct(new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["position"] = 2, ["rank"] = 2, ["major_category_rank"] = null, ["minor_category_rank"] = 2,
            ["minor_category_name"] = null, ["image_url"] = null, ["asin"] = "B0CB1FW5FC", ["brand"] = null,
            ["price"] = null, ["currency"] = null, ["rating"] = null, ["review_count"] = null, ["listed_at"] = null,
            ["listing_days"] = null, ["fulfillment"] = null, ["has_a_plus"] = null, ["has_video"] = null,
            ["raw_product_index"] = 1, ["source_response_id"] = 42L,
            ["parent_asin"] = null, ["parent_monthly_sales"] = "123456789012345678901234567890", ["child_sales_30d"] = null,
        });
        assert(huge.ParentAsin is null && huge.ParentMonthlySales == "123456789012345678901234567890" && huge.ChildSales30d is null,
            "A unit count larger than int64 survives as exact text and a missing field stays null");

        // A row of another provider, or one whose evidence did not match, simply has no sales fields: the columns are
        // absent (the view returns NULL) and nothing is invented, while every pre-existing field still decodes.
        var unevidenced = Top100Reads.DecodeProduct(new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["position"] = 3, ["rank"] = 3, ["major_category_rank"] = null, ["minor_category_rank"] = 3,
            ["minor_category_name"] = null, ["image_url"] = null, ["asin"] = "B0CB1FW5FC", ["brand"] = null,
            ["price"] = null, ["currency"] = null, ["rating"] = null, ["review_count"] = null, ["listed_at"] = null,
            ["listing_days"] = null, ["fulfillment"] = null, ["has_a_plus"] = null, ["has_video"] = null,
            ["raw_product_index"] = 2, ["source_response_id"] = 43L,
            ["parent_asin"] = null, ["parent_monthly_sales"] = null, ["child_sales_30d"] = null,
        });
        assert(unevidenced.ParentAsin is null && unevidenced.ParentMonthlySales is null &&
            unevidenced.ChildSales30d is null && unevidenced.Asin == "B0CB1FW5FC" &&
            unevidenced.SourceResponseId == 43L,
            "Unverified evidence yields null sales fields without disturbing the existing product fields");
    }

    // The name of a Top100 configuration is the CURRENT project name, decided by the server: the client label is still
    // accepted (optional, backward compatible) but the saved value is derived from the project after scope resolution.
    private static void ConfigurationName(Action<bool, string> assert)
    {
        var legacyClient = new Top100Queries.ConfigurationWrite(null, "sellersprite", "4464877031", null, true);
        assert(legacyClient.Label is null && legacyClient.ProviderId == "sellersprite",
            "The client label stays optional, so an existing client keeps working");
        var relabelled = new Top100Queries.ConfigurationWrite("旧名称", "sellersprite", "4464877031", null, true);
        assert(relabelled.Label == "旧名称" && Top100Queries.ConfigurationLabelFor("新项目") == "新项目",
            "A client label is parsed but the persisted name comes from the current project name");
        assert(Top100Queries.ConfigurationLabelFor("  项目 A  ") == "项目 A",
            "The derived name is the project name without surrounding whitespace");
        assert(Top100Queries.ConfigurationLabelFor(new string('x', 120)).Length == OperationsCatalog.MaxTop100LabelLength,
            "A project name at the documented 120-character bound is accepted unchanged, never truncated");
    }

    // A PostgresException with a chosen SQLSTATE, to prove the data-layer classification without a database.
    private static Npgsql.PostgresException Postgres(string sqlState) =>
        new("msg", "ERROR", "ERROR", sqlState);
}
