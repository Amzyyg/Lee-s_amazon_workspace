using System.Data;
using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

// Exact drill identity shared by all three FBA tabs. A null or absent field imposes no constraint, a
// supplied field is an exact AND match; text search is never used to stand in for an exact drill.
public sealed class FbaExactIdentity
{
    public string? SourceAccount { get; set; }
    public string? WarehouseId { get; set; }
    public string? Sku { get; set; }
    public string? Msku { get; set; }
    public string? Asin { get; set; }
    public string? Fnsku { get; set; }
    public string? Country { get; set; }
    public string? Disposition { get; set; }
}

public sealed class FbaInventorySort
{
    public string Field { get; set; } = "";
    public string Direction { get; set; } = "asc";
}

// One request shape for the three tabs. Every applied value is echoed back through queryEcho, and a
// filter a mode cannot honour is rejected instead of being silently dropped.
public sealed class FbaInventoryQuery
{
    public FbaExactIdentity ExactIdentity { get; set; } = new();
    public string? SourceAccount { get; set; }
    // Warehouse region (EU/UK) of the current snapshot. Ledger tabs use countryIds instead: a region is
    // never converted into a ledger country.
    public string[] RegionIds { get; set; } = [];
    public string[] CountryIds { get; set; } = [];
    public string[] WarehouseIds { get; set; } = [];
    // Current category selection is a list of category codes from the published dictionary; the server
    // expands each selected code to its published descendants.
    public string[] CategoryIds { get; set; } = [];
    public string[] OwnerIds { get; set; } = [];
    public string[] DispositionIds { get; set; } = [];
    public string Text { get; set; } = "";
    public string StockPresence { get; set; } = "all";
    public string StartDate { get; set; } = "";
    public string EndDate { get; set; } = "";
    public string Preset { get; set; } = "custom";
    public string[] EventTypes { get; set; } = [];
    public string[] ReferenceIds { get; set; } = [];
    public string Reconciliation { get; set; } = "all";
    public FbaInventorySort? Sort { get; set; }
    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 50;
}

public static class FbaInventoryQueries
{
    private const string CurrentMode = "current";
    private const string DailyMode = "daily";
    private const string MovementsMode = "movements";
    private const string CurrentView = "mart.fba_inventory_current";
    private const string DailyView = "mart.fba_daily_ledger";
    private const string MovementsView = "mart.fba_movement_event";
    private const string CurrentDataset = "api_107";
    private const string DailyDataset = "api_177";
    private const string MovementsDataset = "api_180";
    private const int MaxSpanDays = 366;
    private const int MaxPage = 100000;
    private const int MaxFilterValues = 200;
    private const int MaxTextLength = 200;
    private const string CostsUnavailable =
        "The source provides purchaseCost and arrivedCost without a currency, and no landed cost is verified; costs are not shown.";
    private const string HistoricalCategoryUnavailable =
        "Ledger rows carry no category code; today's category is not applied to historical events.";

    private static readonly int[] PageSizes = [25, 50, 100, 200];

    // The quantity fields the "has stock" and "zero or missing" filters cover. A negative value is not
    // stock and is not zero, so it stays visible under "all" only.
    private static readonly string[] StockFields =
        ["available", "inbound", "reserved", "fc_transfer", "erp_awaiting_out", "erp_awaiting_shipment", "on_hand", "unsellable"];

    private static readonly string[] CurrentColumns =
    [
        "image", "brand", "productName", "sku", "asin", "msku", "fnsku", "region", "warehouse",
        "available", "inbound", "reserved", "fcTransfer", "erpAwaitingOut", "erpAwaitingShipment",
        "onHand", "unsellable", "erpInboundShipped", "erpInboundReceiving", "fcProcessing",
        "customerOrders", "goodAvailable",
        "age0To30", "age31To60", "age61To90", "age91To180", "ageOver180",
        "category", "owner", "productState", "sourceCreatedAt", "sourceUpdatedAt"
    ];

    private static readonly string[] DailyColumns =
    [
        "reportDate", "country", "productName", "sku", "asin", "msku", "fnsku", "sourceMsku", "warehouse",
        "disposition", "startingBalance", "endingBalance", "receipts", "customerShipments", "customerReturns",
        "vendorReturns", "warehouseTransfers", "found", "lost", "damaged", "disposed", "otherEvents",
        "unknownEvents", "inTransitBetweenWarehouses", "sourceCreatedAt", "sourceUpdatedAt"
    ];

    private static readonly string[] MovementsColumns =
    [
        "reportDate", "eventType", "productName", "sku", "asin", "msku", "fnsku", "sourceMsku", "country",
        "warehouse", "disposition", "quantity", "reconciledQuantity", "unreconciledQuantity", "reason",
        "referenceId", "fulfillmentCenter", "sourceCreatedAt", "sourceUpdatedAt"
    ];

    private static readonly Dictionary<string, string> CurrentSort = new(StringComparer.Ordinal)
    {
        ["sku"] = "f.sku", ["msku"] = "f.msku", ["asin"] = "f.asin", ["fnsku"] = "f.fnsku",
        ["productName"] = "f.product_name", ["brand"] = "f.brand_name", ["warehouseName"] = "f.warehouse_name",
        ["warehouseId"] = "f.warehouse_id", ["region"] = "f.region", ["category"] = "f.category_code",
        ["owner"] = "f.owner_name", ["productState"] = "f.product_state", ["available"] = "f.available",
        ["inbound"] = "f.inbound", ["reserved"] = "f.reserved", ["fcTransfer"] = "f.fc_transfer",
        ["erpAwaitingOut"] = "f.erp_awaiting_out", ["erpAwaitingShipment"] = "f.erp_awaiting_shipment",
        ["onHand"] = "f.on_hand", ["unsellable"] = "f.unsellable",
        ["erpInboundShipped"] = "f.erp_inbound_shipped", ["erpInboundReceiving"] = "f.erp_inbound_receiving",
        ["fcProcessing"] = "f.fc_processing", ["customerOrders"] = "f.customer_orders",
        ["goodAvailable"] = "f.good_available", ["sourceUpdatedAt"] = "f.source_updated_at",
        ["age0To30"] = "f.age_0_30", ["age31To60"] = "f.age_31_60", ["age61To90"] = "f.age_61_90",
        ["age91To180"] = "f.age_91_180", ["ageOver180"] = "f.age_over_180"
    };

    private static readonly Dictionary<string, string> DailySort = new(StringComparer.Ordinal)
    {
        ["reportDate"] = "f.report_date", ["country"] = "f.country", ["warehouseName"] = "f.warehouse_name",
        ["warehouseId"] = "f.warehouse_id", ["disposition"] = "f.disposition", ["sku"] = "f.sku",
        ["asin"] = "f.asin", ["msku"] = "f.msku", ["fnsku"] = "f.fnsku", ["productName"] = "f.product_name",
        ["startingBalance"] = "f.starting_balance", ["endingBalance"] = "f.ending_balance", ["receipts"] = "f.receipts",
        ["customerShipments"] = "f.customer_shipments", ["customerReturns"] = "f.customer_returns",
        ["vendorReturns"] = "f.vendor_returns", ["warehouseTransfers"] = "f.warehouse_transfers",
        ["found"] = "f.found", ["lost"] = "f.lost", ["damaged"] = "f.damaged", ["disposed"] = "f.disposed",
        ["otherEvents"] = "f.other_events", ["unknownEvents"] = "f.unknown_events",
        ["inTransitBetweenWarehouses"] = "f.in_transit_between_warehouses", ["sourceUpdatedAt"] = "f.source_updated_at"
    };

    private static readonly Dictionary<string, string> MovementsSort = new(StringComparer.Ordinal)
    {
        ["reportDate"] = "f.report_date", ["eventType"] = "f.event_type", ["country"] = "f.country",
        ["warehouseName"] = "f.warehouse_name", ["warehouseId"] = "f.warehouse_id", ["disposition"] = "f.disposition",
        ["sku"] = "f.sku", ["asin"] = "f.asin", ["msku"] = "f.msku", ["fnsku"] = "f.fnsku",
        ["productName"] = "f.product_name", ["quantity"] = "f.quantity", ["reconciledQuantity"] = "f.reconciled_quantity",
        ["unreconciledQuantity"] = "f.unreconciled_quantity", ["reason"] = "f.reason",
        ["referenceId"] = "f.reference_id", ["fulfillmentCenter"] = "f.fulfillment_center",
        ["sourceUpdatedAt"] = "f.source_updated_at"
    };

    public static void MapFbaInventoryQueries(this WebApplication app)
    {
        app.MapGet("/api/inventory/fba/options", Options);
        app.MapPost("/api/inventory/fba/{mode}/query", Query);
        app.MapGet("/api/inventory/fba/{mode}/row", Row);
    }

    private static bool ValidMode(string mode) => mode is CurrentMode or DailyMode or MovementsMode;

    private static string ViewName(string mode) => mode switch
    {
        CurrentMode => CurrentView,
        DailyMode => DailyView,
        _ => MovementsView
    };

    private static string DatasetName(string mode) => mode switch
    {
        CurrentMode => CurrentDataset,
        DailyMode => DailyDataset,
        _ => MovementsDataset
    };

    private static string GrainName(string mode) => mode switch
    {
        CurrentMode => "current",
        DailyMode => "daily",
        _ => "movement"
    };

    private static string[] Columns(string mode) => mode switch
    {
        CurrentMode => CurrentColumns,
        DailyMode => DailyColumns,
        _ => MovementsColumns
    };

    private static Dictionary<string, string> SortColumns(string mode) => mode switch
    {
        CurrentMode => CurrentSort,
        DailyMode => DailySort,
        _ => MovementsSort
    };

    private static string DefaultSort(string mode) => mode switch
    {
        CurrentMode => "f.sku asc",
        DailyMode => "f.report_date desc, f.country asc, f.warehouse_id asc, f.sku asc",
        _ => "f.report_date desc, f.event_type asc, f.warehouse_id asc, f.sku asc"
    };

    private static DateOnly BusinessToday() =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeBySystemTimeZoneId(DateTime.UtcNow, "Asia/Shanghai"));

    private static string? Iso(DateTime? value) =>
        value?.ToString("yyyy-MM-ddTHH:mm:ssK", CultureInfo.InvariantCulture);

    private static string? IsoDate(object? value) =>
        value is DateOnly day ? day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) : null;

    private static void Normalize(FbaInventoryQuery q)
    {
        q.ExactIdentity ??= new FbaExactIdentity();
        q.RegionIds ??= [];
        q.CountryIds ??= [];
        q.WarehouseIds ??= [];
        q.CategoryIds ??= [];
        q.OwnerIds ??= [];
        q.DispositionIds ??= [];
        q.EventTypes ??= [];
        q.ReferenceIds ??= [];
        q.Text ??= "";
        q.StartDate ??= "";
        q.EndDate ??= "";
        q.Preset ??= "custom";
        q.StockPresence ??= "all";
        q.Reconciliation ??= "all";
    }

    // One statement for every option set derived from the three inventory marts. Each mart is read once and
    // materialized before its distinct dimension sets are produced, so /options cannot scan the same mart
    // several times for several DISTINCT projections. Columns are long-format (kind, id, label, flag) and no
    // client value participates, so there is nothing to parameterize. The category dictionary and the
    // publication pointers stay separate small metadata reads: they keep their own SQL ordering and text[]
    // column, and neither of them is an inventory mart.
    private const string OptionsSql = """
        WITH current_scan AS MATERIALIZED (
            SELECT region, warehouse_id, warehouse_name, owner_id, owner_name
            FROM mart.fba_inventory_current
        ),
        daily_scan AS MATERIALIZED (
            SELECT warehouse_id, warehouse_name, country, disposition
            FROM mart.fba_daily_ledger
        ),
        movement_scan AS MATERIALIZED (
            SELECT warehouse_id, warehouse_name, country, disposition, event_type,
                   (reconciled_quantity IS NOT NULL OR unreconciled_quantity IS NOT NULL) AS reconcilable
            FROM mart.fba_movement_event
        ),
        ledger_pairs AS MATERIALIZED (
            SELECT country, disposition FROM daily_scan
            UNION
            SELECT country, disposition FROM movement_scan
        )
        SELECT kind, id, label, flag FROM (
            SELECT 'current_region'::text AS kind, region AS id, region AS label, NULL::boolean AS flag
            FROM current_scan WHERE region IS NOT NULL GROUP BY region
            UNION ALL
            SELECT 'current_warehouse', warehouse_id, warehouse_name, NULL::boolean
            FROM current_scan WHERE warehouse_id IS NOT NULL GROUP BY warehouse_id, warehouse_name
            UNION ALL
            SELECT 'current_owner', owner_id, owner_name, NULL::boolean
            FROM current_scan WHERE owner_id IS NOT NULL GROUP BY owner_id, owner_name
            UNION ALL
            SELECT 'daily_warehouse', warehouse_id, warehouse_name, NULL::boolean
            FROM daily_scan WHERE warehouse_id IS NOT NULL GROUP BY warehouse_id, warehouse_name
            UNION ALL
            SELECT 'movement_warehouse', warehouse_id, warehouse_name, NULL::boolean
            FROM movement_scan WHERE warehouse_id IS NOT NULL GROUP BY warehouse_id, warehouse_name
            UNION ALL
            SELECT 'ledger_country', country, country, NULL::boolean
            FROM ledger_pairs WHERE country IS NOT NULL GROUP BY country
            UNION ALL
            SELECT 'ledger_disposition', disposition, disposition, NULL::boolean
            FROM ledger_pairs WHERE disposition IS NOT NULL GROUP BY disposition
            UNION ALL
            SELECT 'movement_event_type', event_type, event_type, NULL::boolean
            FROM movement_scan WHERE event_type IS NOT NULL GROUP BY event_type
            UNION ALL
            SELECT 'movement_reconcilable', NULL::text, NULL::text,
                   EXISTS (SELECT 1 FROM movement_scan m WHERE m.reconcilable)
        ) merged
        ORDER BY kind, id
        """;
    // The statements the /options endpoint chooses between. mode=current reads only the current mart and the
    // api_107 publication rows; no mode or any other value keeps the legacy three-mart, three-dataset path.
    private const string OptionsCurrentSql = """
        WITH current_scan AS MATERIALIZED (
            SELECT region, warehouse_id, warehouse_name, owner_id, owner_name
            FROM mart.fba_inventory_current
        )
        SELECT kind, id, label, flag FROM (
            SELECT 'current_region'::text AS kind, region AS id, region AS label, NULL::boolean AS flag
            FROM current_scan WHERE region IS NOT NULL GROUP BY region
            UNION ALL
            SELECT 'current_warehouse', warehouse_id, warehouse_name, NULL::boolean
            FROM current_scan WHERE warehouse_id IS NOT NULL GROUP BY warehouse_id, warehouse_name
            UNION ALL
            SELECT 'current_owner', owner_id, owner_name, NULL::boolean
            FROM current_scan WHERE owner_id IS NOT NULL GROUP BY owner_id, owner_name
        ) merged
        ORDER BY kind, id
        """;

    private const string OptionsPublicationSql =
        "SELECT dataset, source_account, batch_id, published_at, business_date, warehouse_ids FROM mart.fba_publications WHERE dataset IN ('api_107', 'api_177', 'api_180')";

    private const string OptionsCurrentPublicationSql =
        "SELECT dataset, source_account, batch_id, published_at, business_date, warehouse_ids FROM mart.fba_publications WHERE dataset = 'api_107'";

    // Chosen statements for the requested options call: exact "current" takes the fast path; no mode or any other
    // value preserves the legacy contract.
    public static string OptionsDimensionsSql(string? mode) =>
        string.Equals(mode, CurrentMode, StringComparison.Ordinal) ? OptionsCurrentSql : OptionsSql;

    public static string OptionsPublicationSqlFor(string? mode) =>
        string.Equals(mode, CurrentMode, StringComparison.Ordinal) ? OptionsCurrentPublicationSql : OptionsPublicationSql;

    // The exact per-mode option sets the options payload is built from. A supplied name is kept as the source
    // gave it, including a missing name: the label rules stay in the payload builder, not here.
    public sealed class FbaOptionRows
    {
        public List<(string Id, string Label)> CurrentRegions { get; } = [];
        public List<(string Id, string? Name)> CurrentWarehouses { get; } = [];
        public List<(string Id, string? Name)> CurrentOwners { get; } = [];
        public List<(string Id, string? Name)> DailyWarehouses { get; } = [];
        public List<(string Id, string? Name)> MovementWarehouses { get; } = [];
        public List<(string Id, string Label)> LedgerCountries { get; } = [];
        public List<(string Id, string Label)> LedgerDispositions { get; } = [];
        public List<(string Id, string Label)> MovementEventTypes { get; } = [];
        public bool ReconciliationAvailable { get; set; }
    }

    // Splits OptionsSql back into one set per kind. A null id is never an option; a duplicate row is kept here
    // and still collapses where the payload builder deduplicates, exactly as the separate DISTINCT queries did.
    public static FbaOptionRows MergeOptionRows(List<Dictionary<string, object?>> rows)
    {
        var options = new FbaOptionRows();
        foreach (var row in rows)
        {
            var id = row.S("id");
            var label = row.S("label");
            switch (row.S("kind"))
            {
                case "current_region":
                    if (id is not null) options.CurrentRegions.Add((id, label ?? id));
                    break;
                case "current_warehouse":
                    if (id is not null) options.CurrentWarehouses.Add((id, label));
                    break;
                case "current_owner":
                    if (id is not null) options.CurrentOwners.Add((id, label));
                    break;
                case "daily_warehouse":
                    if (id is not null) options.DailyWarehouses.Add((id, label));
                    break;
                case "movement_warehouse":
                    if (id is not null) options.MovementWarehouses.Add((id, label));
                    break;
                case "ledger_country":
                    if (id is not null) options.LedgerCountries.Add((id, label ?? id));
                    break;
                case "ledger_disposition":
                    if (id is not null) options.LedgerDispositions.Add((id, label ?? id));
                    break;
                case "movement_event_type":
                    if (id is not null) options.MovementEventTypes.Add((id, label ?? id));
                    break;
                case "movement_reconcilable":
                    if (row["flag"] is true) options.ReconciliationAvailable = true;
                    break;
            }
        }
        return options;
    }

    private static async Task<IResult> Options(string? mode, WorkbenchDbContext db, CancellationToken ct)
    {
        var currentOnly = string.Equals(mode, CurrentMode, StringComparison.Ordinal);
        var today = BusinessToday();
        var agingInstalled = await InventoryAgingQueries.IsInstalled(db, ct);
        var merged = MergeOptionRows(await Rows(db, OptionsDimensionsSql(mode), null, ct));
        var categories = await Rows(db,
            "SELECT category_code, category_name, parent_code, state FROM mart.product_categories ORDER BY category_code", null, ct);
        var publications = await Rows(db, OptionsPublicationSqlFor(mode), null, ct);

        var currentPublished = publications.Any(p => p.S("dataset") == CurrentDataset);
        var dailyPublished = publications.Any(p => p.S("dataset") == DailyDataset);
        var movementsPublished = publications.Any(p => p.S("dataset") == MovementsDataset);
        var ledgerPublished = dailyPublished || movementsPublished;
        var dictionaryPublished = categories.Count > 0;
        var reconciliationAvailable = merged.ReconciliationAvailable;

        var regions = merged.CurrentRegions;
        var owners = merged.CurrentOwners.Select(owner => (owner.Id, owner.Name ?? owner.Id));
        var countries = merged.LedgerCountries;
        var dispositions = merged.LedgerDispositions;
        var eventTypeOptions = merged.MovementEventTypes;

        var dateLimits = new
        {
            maxSpanDays = MaxSpanDays,
            today = today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            endExclusiveDate = today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            defaultStartDate = today.AddDays(-30).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            defaultEndDate = today.AddDays(-1).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)
        };

        object CurrentPayload() => new
        {
            asOf = Iso(MaxPublished(publications, CurrentDataset)),
            regions = OptionValues(regions, CurrentView, currentPublished, "No published FBA current snapshot."),
            warehouses = WarehouseValues(merged.CurrentWarehouses, currentPublished,
                PublishedWarehouseIds(publications, CurrentDataset), CurrentView, "No published FBA current snapshot."),
            owners = OptionValues(owners, CurrentView, currentPublished, "No published FBA current snapshot."),
            categories = CategoryValues(categories),
            columns = CurrentColumns,
            sortableFields = SortColumns(CurrentMode).Keys
                .Where(field => agingInstalled || !field.StartsWith("age", StringComparison.Ordinal)).ToArray(),
            capabilities = new object[]
            {
                Capability("category", dictionaryPublished,
                    "No published category dictionary for this source account."),
                Capability("owner", merged.CurrentOwners.Count > 0, "Published current rows carry no product manager ID."),
                Capability("costs", false, "Unit costs belong to the inventory aging valuation, not this quantity table.")
            }
        };

        if (currentOnly)
            return Results.Ok(new
            {
                mode = CurrentMode,
                scoped = true,
                modes = new { current = CurrentPayload() },
                dateLimits,
                paging = new { sizes = PageSizes, defaultSize = 50 },
                asOf = Iso(MaxPublished(publications, CurrentDataset))
            });

        return Results.Ok(new
        {
            modes = new
            {
                current = CurrentPayload(),
                daily = new
                {
                    asOf = Iso(MaxPublished(publications, DailyDataset)),
                    countries = OptionValues(countries, DailyView + " + " + MovementsView, ledgerPublished, "No published ledger scope."),
                    warehouses = WarehouseValues(merged.DailyWarehouses, dailyPublished,
                        PublishedWarehouseIds(publications, DailyDataset), DailyView, "No published ledger scope."),
                    dispositions = OptionValues(dispositions, DailyView + " + " + MovementsView, ledgerPublished, "No published ledger scope."),
                    columns = DailyColumns,
                    sortableFields = SortColumns(DailyMode).Keys.ToArray(),
                    capabilities = new object[]
                    {
                        Capability("category", false, HistoricalCategoryUnavailable),
                        Capability("owner", false, "Ledger rows carry no product manager."),
                        Capability("costs", false, CostsUnavailable)
                    }
                },
                movements = new
                {
                    asOf = Iso(MaxPublished(publications, MovementsDataset)),
                    countries = OptionValues(countries, DailyView + " + " + MovementsView, ledgerPublished, "No published ledger scope."),
                    warehouses = WarehouseValues(merged.MovementWarehouses, movementsPublished,
                        PublishedWarehouseIds(publications, MovementsDataset), MovementsView, "No published ledger scope."),
                    dispositions = OptionValues(dispositions, DailyView + " + " + MovementsView, ledgerPublished, "No published ledger scope."),
                    eventTypes = OptionValues(eventTypeOptions, MovementsView, movementsPublished, "No published ledger scope."),
                    columns = MovementsColumns,
                    sortableFields = SortColumns(MovementsMode).Keys.ToArray(),
                    capabilities = new object[]
                    {
                        Capability("category", false, HistoricalCategoryUnavailable),
                        Capability("owner", false, "Ledger rows carry no product manager."),
                        Capability("costs", false, CostsUnavailable),
                        Capability("reconciliation", reconciliationAvailable,
                            "Published movement rows carry no reconciled or unreconciled quantity.")
                    }
                }
            },
            dateLimits,
            paging = new { sizes = PageSizes, defaultSize = 50 },
            asOf = Iso(MaxPublished(publications, CurrentDataset))
        });
    }

    private static DateTime? MaxPublished(List<Dictionary<string, object?>> publications, string dataset)
    {
        var values = publications.Where(p => p.S("dataset") == dataset)
            .Select(p => p["published_at"] as DateTime?).Where(v => v is not null).Select(v => v!.Value).ToArray();
        return values.Length == 0 ? null : values.Max();
    }

    private static string[] PublishedWarehouseIds(List<Dictionary<string, object?>> publications, string dataset) =>
        publications.Where(p => p.S("dataset") == dataset)
            .SelectMany(p => p["warehouse_ids"] as string[] ?? [])
            .Where(id => !string.IsNullOrEmpty(id))
            .Distinct(StringComparer.Ordinal)
            .Order(StringComparer.Ordinal)
            .ToArray();

    private static object Capability(string key, bool available, string reason) =>
        new { key, available, unavailableReason = available ? null : reason };

    private static object OptionValues(IEnumerable<(string Id, string Label)> values, string source, bool published, string reason)
    {
        var options = values.Distinct()
            .OrderBy(v => v.Label, StringComparer.Ordinal).ThenBy(v => v.Id, StringComparer.Ordinal)
            .Select(v => new { id = v.Id, label = v.Label, source })
            .ToArray();
        string? unavailable = options.Length > 0 || published ? null : reason;
        return new
        {
            state = options.Length > 0 ? "available" : published ? "empty" : "unavailable",
            options,
            unavailableReason = unavailable
        };
    }

    // Warehouses come from published rows and from the publication scope itself, so a warehouse that was
    // collected on a day with zero ledger rows is still offered. An id without a published name is
    // labelled with the id rather than hidden.
    private static object WarehouseValues(IEnumerable<(string Id, string? Name)> warehouses, bool published,
        string[] publishedIds, string source, string reason)
    {
        var labels = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var (id, name) in warehouses) labels[id] = name ?? id;
        foreach (var id in publishedIds)
            labels.TryAdd(id, id);
        return OptionValues(labels.Select(pair => (pair.Key, pair.Value == pair.Key ? pair.Key : pair.Value + " (" + pair.Key + ")")),
            source, published, reason);
    }

    private static object CategoryValues(List<Dictionary<string, object?>> rows)
    {
        var options = rows.Where(r => r.S("category_code") is not null)
            .Select(r => new
            {
                id = r.S("category_code")!,
                label = r.S("category_name") is { } name ? r.S("category_code") + "-" + name : r.S("category_code")!,
                source = "mart.product_categories",
                parentCode = r.S("parent_code"),
                state = r.S("state") ?? "unknown"
            })
            .ToArray();
        return new
        {
            state = options.Length > 0 ? "available" : "unavailable",
            options,
            unavailableReason = options.Length > 0 ? null : "No published category dictionary for this source account."
        };
    }

    private static async Task<IResult> Query(string mode, FbaInventoryQuery q, WorkbenchDbContext db, CancellationToken ct)
    {
        Normalize(q);
        var problem = Problem(mode, q, out var start, out var end);
        if (problem is not null) return Results.BadRequest(new { title = problem });
        if (mode == CurrentMode && q.Sort?.Field.StartsWith("age", StringComparison.Ordinal) == true
            && !await InventoryAgingQueries.IsInstalled(db, ct)) return InventoryAgingQueries.NotInstalled();

        var account = string.IsNullOrEmpty(q.SourceAccount) ? q.ExactIdentity.SourceAccount : q.SourceAccount;
        var requestedWarehouses = q.WarehouseIds.Where(id => !string.IsNullOrEmpty(id))
            .Concat(string.IsNullOrEmpty(q.ExactIdentity.WarehouseId) ? [] : [q.ExactIdentity.WarehouseId!])
            .Distinct(StringComparer.Ordinal).ToArray();

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var view = ViewName(mode);
        var args = new Dictionary<string, object?>
        {
            ["take"] = q.PageSize, ["skip"] = (q.Page - 1) * q.PageSize
        };
        if (mode != CurrentMode) { args["startDate"] = start; args["endDate"] = end; }
        var where = " WHERE " + Where(mode, q, args, start, end);
        var order = string.Join(", ", SortExpression(mode, q), "f.batch_id asc, f.page_no asc, f.ordinal asc");
        // One expansion of the raw-JSON-backed view yields both the page and the exact filtered row count (see PageSql).
        var data = await Rows(db, PageSql(view, where, order), args, ct);
        var total = PageTotal(data, (q.Page - 1) * q.PageSize)
            ?? Convert.ToInt64((await Rows(db, "SELECT count(*) AS count FROM " + view + " f" + where, args, ct))[0]["count"], CultureInfo.InvariantCulture);
        var publications = await Rows(db,
            "SELECT dataset, source_account, batch_id, published_at, business_date, warehouse_ids FROM mart.fba_publications WHERE dataset = @dataset",
            new Dictionary<string, object?> { ["dataset"] = DatasetName(mode) }, ct);
        await tx.CommitAsync(ct);

        var batches = BatchIds(publications, mode, start, end, account, requestedWarehouses);
        var dataVersion = mode + ":" + DatasetName(mode) + ":" + string.Join(",", batches.Select(FormatBatch));
        var rows = data.Select(row => MapRow(mode, row)).ToArray();

        string state;
        object? coverage;
        string? unavailableReason = null;
        DateTime? asOf;
        string[] warnings = [];
        if (mode == CurrentMode)
        {
            asOf = MaxPublished(publications, CurrentDataset);
            coverage = null;
            state = publications.Count > 0 ? "complete" : "unavailable";
            if (state == "unavailable") unavailableReason = "No published FBA current snapshot.";
        }
        else
        {
            var (value, coverageState, coverageAsOf, missing) = LedgerCoverage(publications, start, end, account, requestedWarehouses, view);
            coverage = value;
            state = coverageState;
            asOf = coverageAsOf;
            if (state == "unavailable")
                unavailableReason = "No published ledger scope covers the requested dates.";
            if (missing.Length > 0)
                warnings = ["Some dates in the range have no published scope. They are shown as gaps, not as zero rows."];
        }

        var response = Envelope(rows, total, q.Page, q.PageSize,
            Echo(mode, q), view, GrainName(mode), asOf, state, warnings);
        response["coverage"] = coverage;
        response["dataVersion"] = dataVersion;
        response["batchIds"] = batches.Select(FormatBatch).ToArray();
        response["columns"] = Columns(mode);
        if (unavailableReason is not null) response["unavailableReason"] = unavailableReason;
        return Results.Ok(response);
    }

    // The list views are built over raw JSON pages at request time, so every separate statement re-expands them. The page
    // statement now also returns count(*) OVER (): window functions are evaluated over every row the WHERE keeps, before
    // ORDER BY/LIMIT/OFFSET, so the value is exactly the separate count(*) of the same filter in the same snapshot, and
    // the page rows, their order and their columns are unchanged (MapRow reads named fields only).
    public const string PageTotalColumn = "inventory_query_total_rows";
    public static string PageSql(string view, string where, string order) =>
        "SELECT f.*, count(*) OVER () AS " + PageTotalColumn + " FROM " + view + " f" + where +
        " ORDER BY " + order + " LIMIT @take OFFSET @skip";

    // The exact filtered count carried by the page rows. An empty first page proves a count of zero; an empty later page
    // carries no count (the offset is past the end), so null tells the caller to run the separate count statement.
    public static long? PageTotal(IReadOnlyList<Dictionary<string, object?>> page, int skip)
    {
        if (page.Count > 0)
            return Convert.ToInt64(page[0][PageTotalColumn], CultureInfo.InvariantCulture);
        return skip == 0 ? 0L : null;
    }

    private static string? Problem(string mode, FbaInventoryQuery q, out DateOnly start, out DateOnly end)
    {
        start = default;
        end = default;
        if (!ValidMode(mode)) return "Unknown FBA mode.";
        var lists = new[] { q.RegionIds, q.CountryIds, q.WarehouseIds, q.CategoryIds, q.OwnerIds, q.DispositionIds, q.EventTypes, q.ReferenceIds };
        if (lists.Any(list => list.Length > MaxFilterValues)) return "Too many filter values.";
        if (lists.Any(list => list.Any(value => value.Length > MaxTextLength))) return "A filter value is too long.";
        if (q.Text.Length > MaxTextLength) return "Search text is too long.";
        if (q.Page is < 1 or > MaxPage || !PageSizes.Contains(q.PageSize)) return "Invalid page or page size.";
        if (q.Sort is not null && q.Sort.Direction is not ("asc" or "desc")) return "Invalid sort direction.";
        if (q.Sort is not null && (q.Sort.Field is null || !SortColumns(mode).ContainsKey(q.Sort.Field)))
            return "Unknown sort field for this mode.";
        var identity = q.ExactIdentity;
        var identityValues = new[]
        {
            identity.SourceAccount, identity.WarehouseId, identity.Sku, identity.Msku,
            identity.Asin, identity.Fnsku, identity.Country, identity.Disposition
        };
        if (identityValues.Any(value => value is { Length: > MaxTextLength })) return "An exact identity value is too long.";
        if (q.SourceAccount is { Length: > MaxTextLength }) return "Source account is too long.";
        if (q.Preset.Length > 64) return "Invalid date preset.";
        if (q.StockPresence is not ("all" or "hasStock" or "zeroOrMissing")) return "Unknown stock presence filter.";
        if (q.Reconciliation is not ("all" or "unreconciled")) return "Unknown reconciliation filter.";
        if (!string.IsNullOrEmpty(q.SourceAccount) && !string.IsNullOrEmpty(identity.SourceAccount) &&
            q.SourceAccount != identity.SourceAccount) return "Conflicting source accounts.";

        switch (mode)
        {
            case CurrentMode:
                if (q.CountryIds.Length > 0) return "Current stock has no ledger country filter.";
                if (q.DispositionIds.Length > 0) return "Current stock rows carry no disposition.";
                if (q.EventTypes.Length > 0 || q.ReferenceIds.Length > 0) return "Current stock has no movement event filter.";
                if (q.Reconciliation != "all") return "Current stock has no reconciliation filter.";
                if (q.StartDate.Length > 0 || q.EndDate.Length > 0)
                    return "Current stock is one published snapshot and takes no date range.";
                if (!string.IsNullOrEmpty(identity.Country) || !string.IsNullOrEmpty(identity.Disposition))
                    return "Current stock rows carry no country or disposition.";
                // The applied single-snapshot version ignores the ledger date fields entirely.
                start = default;
                end = default;
                break;
            case DailyMode:
                if (q.RegionIds.Length > 0) return "Ledger rows carry no warehouse region; filter by country instead.";
                if (q.CategoryIds.Length > 0) return HistoricalCategoryUnavailable;
                if (q.OwnerIds.Length > 0) return "Ledger rows carry no product manager.";
                if (q.EventTypes.Length > 0 || q.ReferenceIds.Length > 0) return "The daily ledger has no movement event filter.";
                if (q.Reconciliation != "all") return "The daily ledger has no reconciliation filter.";
                if (q.StockPresence != "all") return "The daily ledger has no stock presence filter.";
                if (!Dates(q.StartDate, q.EndDate, out start, out end, out var dailyError)) return dailyError;
                break;
            default:
                if (q.RegionIds.Length > 0) return "Ledger rows carry no warehouse region; filter by country instead.";
                if (q.CategoryIds.Length > 0) return HistoricalCategoryUnavailable;
                if (q.OwnerIds.Length > 0) return "Ledger rows carry no product manager.";
                if (q.StockPresence != "all") return "Movements have no stock presence filter; use the reconciliation filter.";
                if (!Dates(q.StartDate, q.EndDate, out start, out end, out var movementError)) return movementError;
                break;
        }
        return null;
    }

    private static bool Dates(string startText, string endText, out DateOnly start, out DateOnly end, out string error)
    {
        start = default;
        end = default;
        error = "";
        if (!DateOnly.TryParseExact(startText, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out start) ||
            !DateOnly.TryParseExact(endText, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out end))
        {
            error = "startDate and endDate must be ISO dates.";
            return false;
        }
        var today = BusinessToday();
        if (end >= today)
        {
            error = "The ledger range must end before today (Asia/Shanghai).";
            return false;
        }
        if (start > end)
        {
            error = "startDate is after endDate.";
            return false;
        }
        if (end.DayNumber - start.DayNumber + 1 > MaxSpanDays)
        {
            error = $"The ledger range is limited to {MaxSpanDays} days.";
            return false;
        }
        return true;
    }

    private static string Where(string mode, FbaInventoryQuery q, Dictionary<string, object?> args, DateOnly start, DateOnly end)
    {
        var parts = new List<string>();
        args["regions"] = q.RegionIds;
        args["countries"] = q.CountryIds;
        args["warehouses"] = q.WarehouseIds;
        args["categories"] = q.CategoryIds;
        args["owners"] = q.OwnerIds;
        args["dispositions"] = q.DispositionIds;
        args["eventTypes"] = q.EventTypes;
        args["references"] = q.ReferenceIds;
        args["text"] = q.Text;

        var account = string.IsNullOrEmpty(q.SourceAccount) ? q.ExactIdentity.SourceAccount : q.SourceAccount;
        if (!string.IsNullOrEmpty(account))
        {
            parts.Add("f.source_account = @account");
            args["account"] = account;
        }
        parts.Add("(@text = '' OR concat_ws(' ', f.sku, f.msku, f.asin, f.fnsku) ILIKE '%' || @text || '%')");

        if (mode == CurrentMode)
        {
            AddSet(parts, "regions", "f.region");
            AddSet(parts, "warehouses", "f.warehouse_id");
            AddSet(parts, "owners", "f.owner_id");
            parts.Add("(cardinality(@categories::text[]) = 0 OR EXISTS (SELECT 1 FROM mart.sales_category_descendants d " +
                      "JOIN mart.product_categories ancestor ON ancestor.source_account = d.source_account AND ancestor.category = d.selected_category " +
                      "JOIN mart.product_categories member ON member.source_account = d.source_account AND member.category = d.member_category " +
                      "WHERE d.source_account = f.source_account AND ancestor.category_code = ANY(@categories) " +
                      "AND member.category_code = f.category_code))");
            parts.Add(StockPresence(q.StockPresence));
        }
        else
        {
            AddSet(parts, "countries", "f.country");
            AddSet(parts, "warehouses", "f.warehouse_id");
            AddSet(parts, "dispositions", "f.disposition");
            parts.Add("f.report_date BETWEEN @startDate AND @endDate");
            args["startDate"] = start;
            args["endDate"] = end;
        }

        if (mode == MovementsMode)
        {
            AddSet(parts, "eventTypes", "f.event_type");
            AddSet(parts, "references", "f.reference_id");
            if (q.Reconciliation == "unreconciled") parts.Add("COALESCE(f.unreconciled_quantity, 0) <> 0");
        }

        var identity = q.ExactIdentity;
        AddExact(parts, args, "source_account", "exactAccount", identity.SourceAccount);
        AddExact(parts, args, "warehouse_id", "exactWarehouse", identity.WarehouseId);
        AddExact(parts, args, "sku", "exactSku", identity.Sku);
        AddExact(parts, args, "msku", "exactMsku", identity.Msku);
        AddExact(parts, args, "asin", "exactAsin", identity.Asin);
        AddExact(parts, args, "fnsku", "exactFnsku", identity.Fnsku);
        if (mode != CurrentMode)
        {
            AddExact(parts, args, "country", "exactCountry", identity.Country);
            AddExact(parts, args, "disposition", "exactDisposition", identity.Disposition);
        }
        return string.Join(" AND ", parts);
    }

    private static void AddSet(List<string> parts, string key, string column) =>
        parts.Add($"(cardinality(@{key}::text[]) = 0 OR {column} = ANY(@{key}))");

    private static void AddExact(List<string> parts, Dictionary<string, object?> args, string column, string key, string? value)
    {
        if (string.IsNullOrEmpty(value)) return;
        parts.Add($"f.{column} = @{key}");
        args[key] = value;
    }

    private static string StockPresence(string presence) => presence switch
    {
        "hasStock" => "(" + string.Join(" OR ", StockFields.Select(field => $"COALESCE(f.{field}, 0) > 0")) + ")",
        "zeroOrMissing" => "(" + string.Join(" AND ", StockFields.Select(field => $"COALESCE(f.{field}, 0) = 0")) + ")",
        _ => "TRUE"
    };

    private static string SortExpression(string mode, FbaInventoryQuery q)
    {
        if (q.Sort is null) return DefaultSort(mode);
        return SortColumns(mode)[q.Sort.Field] + " " + q.Sort.Direction + " NULLS LAST";
    }

    private static object Echo(string mode, FbaInventoryQuery q)
    {
        var sort = q.Sort ?? DefaultSortField(mode);
        return new
        {
            exactIdentity = new
            {
                sourceAccount = q.ExactIdentity.SourceAccount,
                warehouseId = q.ExactIdentity.WarehouseId,
                sku = q.ExactIdentity.Sku,
                msku = q.ExactIdentity.Msku,
                asin = q.ExactIdentity.Asin,
                fnsku = q.ExactIdentity.Fnsku,
                country = q.ExactIdentity.Country,
                disposition = q.ExactIdentity.Disposition
            },
            sourceAccount = q.SourceAccount,
            regionIds = q.RegionIds,
            countryIds = q.CountryIds,
            warehouseIds = q.WarehouseIds,
            categoryIds = q.CategoryIds,
            ownerIds = q.OwnerIds,
            dispositionIds = q.DispositionIds,
            text = q.Text,
            stockPresence = q.StockPresence,
            startDate = q.StartDate,
            endDate = q.EndDate,
            preset = q.Preset,
            eventTypes = q.EventTypes,
            referenceIds = q.ReferenceIds,
            reconciliation = q.Reconciliation,
            sort = new { field = sort.Field, direction = sort.Direction },
            page = q.Page,
            pageSize = q.PageSize
        };
    }

    private static FbaInventorySort DefaultSortField(string mode) => mode switch
    {
        CurrentMode => new FbaInventorySort { Field = "sku", Direction = "asc" },
        DailyMode => new FbaInventorySort { Field = "reportDate", Direction = "desc" },
        _ => new FbaInventorySort { Field = "reportDate", Direction = "desc" }
    };

    private static string FormatBatch(long batchId) => batchId.ToString(CultureInfo.InvariantCulture);

    // Ordered published batch ids for the requested scope. Page and page size are excluded: a new page of
    // the same publication keeps the version, a newly published batch changes it.
    private static long[] BatchIds(List<Dictionary<string, object?>> publications, string mode, DateOnly start,
        DateOnly end, string? account, string[] requestedWarehouses)
    {
        IEnumerable<Dictionary<string, object?>> scoped = publications;
        if (!string.IsNullOrEmpty(account)) scoped = scoped.Where(p => p.S("source_account") == account);
        if (mode != CurrentMode)
        {
            scoped = scoped.Where(p => p["business_date"] is DateOnly day && day >= start && day <= end);
            if (requestedWarehouses.Length > 0)
                scoped = scoped.Where(p => (p["warehouse_ids"] as string[] ?? [])
                    .Any(id => requestedWarehouses.Contains(id, StringComparer.Ordinal)));
        }
        return scoped.Select(p => Convert.ToInt64(p["batch_id"], CultureInfo.InvariantCulture))
            .Distinct().Order().ToArray();
    }

    // Coverage is decided from publication metadata: per date and source account the published scopes are
    // unioned, and the date is covered only when that union holds the requested warehouses (or, with no
    // warehouse selection, every warehouse the dataset has ever been published for). A date with a
    // published scope and zero rows is covered, not missing.
    private static (object Coverage, string State, DateTime? AsOf, string[] Missing) LedgerCoverage(
        List<Dictionary<string, object?>> publications, DateOnly start, DateOnly end, string? account,
        string[] requestedWarehouses, string source)
    {
        var scoped = publications.Where(p => string.IsNullOrEmpty(account) || p.S("source_account") == account).ToList();
        var accounts = scoped.Select(p => p.S("source_account")).Where(a => !string.IsNullOrEmpty(a))
            .Select(a => a!).Distinct(StringComparer.Ordinal).ToArray();
        var expected = new Dictionary<string, string[]>(StringComparer.Ordinal);
        foreach (var name in accounts)
        {
            expected[name] = requestedWarehouses.Length > 0
                ? requestedWarehouses
                : scoped.Where(p => p.S("source_account") == name)
                    .SelectMany(p => p["warehouse_ids"] as string[] ?? [])
                    .Where(id => !string.IsNullOrEmpty(id))
                    .Distinct(StringComparer.Ordinal).ToArray();
        }

        var missing = new List<string>();
        var coveredDays = 0;
        var expectedDays = end.DayNumber - start.DayNumber + 1;
        for (var day = start; day <= end; day = day.AddDays(1))
        {
            var covered = accounts.Length > 0 && accounts.All(name =>
            {
                var scopes = scoped.Where(p => p.S("source_account") == name &&
                    p["business_date"] is DateOnly published && published == day).ToList();
                if (scopes.Count == 0) return false;
                var warehouses = scopes.SelectMany(p => p["warehouse_ids"] as string[] ?? [])
                    .ToHashSet(StringComparer.Ordinal);
                return expected[name].All(warehouses.Contains);
            });
            if (covered) coveredDays++;
            else missing.Add(day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture));
        }

        var asOf = scoped.Where(p => p["business_date"] is DateOnly published && published >= start && published <= end)
            .Select(p => p["published_at"] as DateTime?).Where(v => v is not null)
            .Select(v => v!.Value).DefaultIfEmpty().Max();
        DateTime? publishedAt = asOf == default ? null : asOf;
        var missingDates = missing.ToArray();
        var state = coveredDays == 0 ? "unavailable" : missingDates.Length == 0 ? "complete" : "partial";
        var note = state == "complete"
            ? "Coverage comes from published scope metadata, so a covered date with zero rows is empty rather than missing."
            : "Coverage comes from published scope metadata, not from matching rows.";
        var coverage = new
        {
            expected = new
            {
                start = start.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                end = end.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)
            },
            coveredDays,
            expectedDays,
            missingDates,
            sources = new[]
            {
                new { source, coveredDays, expectedDays, missingDates, asOf = Iso(publishedAt), note }
            }
        };
        return (coverage, state, publishedAt, missingDates);
    }

    private static object MapRow(string mode, Dictionary<string, object?> r)
    {
        if (mode == CurrentMode)
            return new
            {
                rowKey = RowKey(mode, r),
                batchId = r.S("batch_id"),
                identity = new
                {
                    sourceAccount = r.S("source_account"),
                    warehouseId = r.S("warehouse_id"),
                    warehouseName = r.S("warehouse_name"),
                    region = r.S("region"),
                    sku = r.S("sku"),
                    msku = r.S("msku"),
                    asin = r.S("asin"),
                    fnsku = r.S("fnsku"),
                    productId = r.S("product_id"),
                    productName = r.S("product_name"),
                    imageUrl = r.S("image_url"),
                    brandName = r.S("brand_name"),
                    categoryCode = r.S("category_code"),
                    categoryName = r.S("category_name") ?? r.S("source_category_name"),
                    categoryMatched = r["category_matched"] is true,
                    categoryState = r.S("category_state"),
                    ownerId = r.S("owner_id"),
                    ownerName = r.S("owner_name"),
                    productState = r.S("product_state"),
                    unit = r.S("unit")
                },
                quantities = new
                {
                    available = Decimal(r.N("available")),
                    inbound = Decimal(r.N("inbound")),
                    reserved = Decimal(r.N("reserved")),
                    fcTransfer = Decimal(r.N("fc_transfer")),
                    erpAwaitingOut = Decimal(r.N("erp_awaiting_out")),
                    erpAwaitingShipment = Decimal(r.N("erp_awaiting_shipment")),
                    onHand = Decimal(r.N("on_hand")),
                    unsellable = Decimal(r.N("unsellable")),
                    erpInboundShipped = Decimal(r.N("erp_inbound_shipped")),
                    erpInboundReceiving = Decimal(r.N("erp_inbound_receiving")),
                    fcProcessing = Decimal(r.N("fc_processing")),
                    customerOrders = Decimal(r.N("customer_orders")),
                    goodAvailable = Decimal(r.N("good_available")),
                    age0To30 = Decimal(r.N("age_0_30")),
                    age31To60 = Decimal(r.N("age_31_60")),
                    age61To90 = Decimal(r.N("age_61_90")),
                    age91To180 = Decimal(r.N("age_91_180")),
                    ageOver180 = Decimal(r.N("age_over_180"))
                },
                sourceCreatedAt = r.S("source_created_at"),
                sourceUpdatedAt = r.S("source_updated_at"),
                snapshotPublishedAt = Iso(r["published_at"] as DateTime?)
            };

        if (mode == DailyMode)
            return new
            {
                rowKey = RowKey(mode, r),
                batchId = r.S("batch_id"),
                identity = LedgerIdentity(r),
                quantities = new
                {
                    startingBalance = Decimal(r.N("starting_balance")),
                    endingBalance = Decimal(r.N("ending_balance")),
                    receipts = Decimal(r.N("receipts")),
                    customerShipments = Decimal(r.N("customer_shipments")),
                    customerReturns = Decimal(r.N("customer_returns")),
                    vendorReturns = Decimal(r.N("vendor_returns")),
                    warehouseTransfers = Decimal(r.N("warehouse_transfers")),
                    found = Decimal(r.N("found")),
                    lost = Decimal(r.N("lost")),
                    damaged = Decimal(r.N("damaged")),
                    disposed = Decimal(r.N("disposed")),
                    otherEvents = Decimal(r.N("other_events")),
                    unknownEvents = Decimal(r.N("unknown_events")),
                    inTransitBetweenWarehouses = Decimal(r.N("in_transit_between_warehouses"))
                },
                reportDate = IsoDate(r["report_date"]),
                sourceCreatedAt = r.S("source_created_at"),
                sourceUpdatedAt = r.S("source_updated_at")
            };

        return new
        {
            rowKey = RowKey(mode, r),
            batchId = r.S("batch_id"),
            identity = LedgerIdentity(r),
            quantities = new
            {
                quantity = Decimal(r.N("quantity")),
                reconciledQuantity = Decimal(r.N("reconciled_quantity")),
                unreconciledQuantity = Decimal(r.N("unreconciled_quantity"))
            },
            reportDate = IsoDate(r["report_date"]),
            eventType = r.S("event_type"),
            reason = r.S("reason"),
            referenceId = r.S("reference_id"),
            fulfillmentCenter = r.S("fulfillment_center"),
            sourceCreatedAt = r.S("source_created_at"),
            sourceUpdatedAt = r.S("source_updated_at")
        };
    }

    private static object LedgerIdentity(Dictionary<string, object?> r) => new
    {
        sourceAccount = r.S("source_account"),
        warehouseId = r.S("warehouse_id"),
        warehouseName = r.S("warehouse_name"),
        country = r.S("country"),
        sku = r.S("sku"),
        msku = r.S("msku"),
        asin = r.S("asin"),
        fnsku = r.S("fnsku"),
        productName = r.S("product_name"),
        sourceMsku = r.S("source_msku"),
        disposition = r.S("disposition")
    };

    private static string RowKey(string mode, Dictionary<string, object?> r) =>
        mode + ":" + Convert.ToInt64(r["batch_id"], CultureInfo.InvariantCulture).ToString(CultureInfo.InvariantCulture)
             + ":" + Convert.ToInt32(r["page_no"], CultureInfo.InvariantCulture).ToString(CultureInfo.InvariantCulture)
             + ":" + Convert.ToInt32(r["ordinal"], CultureInfo.InvariantCulture).ToString(CultureInfo.InvariantCulture);

    private static async Task<IResult> Row(string mode, string? rowKey, string? dataVersion,
        WorkbenchDbContext db, CancellationToken ct)
    {
        if (!ValidMode(mode)) return Results.BadRequest(new { title = "Unknown FBA mode." });
        if (rowKey is null || rowKey.Length > 128) return Results.BadRequest(new { title = "rowKey is required." });
        var parts = rowKey.Split(':');
        if (parts.Length != 4 || parts[0] != mode ||
            !long.TryParse(parts[1], NumberStyles.None, CultureInfo.InvariantCulture, out var batchId) ||
            !int.TryParse(parts[2], NumberStyles.None, CultureInfo.InvariantCulture, out var pageNo) ||
            !int.TryParse(parts[3], NumberStyles.None, CultureInfo.InvariantCulture, out var ordinal))
            return Results.BadRequest(new { title = "rowKey does not belong to this mode." });
        if (!TryParseVersion(dataVersion, mode, out var versionBatchIds))
            return Results.BadRequest(new { title = "dataVersion is not a version of this mode." });
        // The row must belong to the publication set the caller's list response was built from; a row from
        // a previous publication is not silently substituted with a different row.
        if (!versionBatchIds.Contains(batchId)) return StaleRow();

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var args = new Dictionary<string, object?> { ["dataset"] = DatasetName(mode), ["batch"] = batchId };
        var published = await Rows(db,
            "SELECT batch_id, published_at FROM mart.fba_publications WHERE dataset = @dataset AND batch_id = @batch", args, ct);
        if (published.Count == 0) return StaleRow();
        args["page"] = pageNo;
        args["ordinal"] = ordinal;
        var rows = await Rows(db,
            "SELECT * FROM " + ViewName(mode) + " WHERE batch_id = @batch AND page_no = @page AND ordinal = @ordinal", args, ct);
        if (rows.Count == 0) return StaleRow();
        await tx.CommitAsync(ct);

        var response = Envelope(Array.Empty<object>(), 1, 1, 1, new { rowKey, dataVersion }, ViewName(mode),
            GrainName(mode), published[0]["published_at"]);
        response["item"] = MapRow(mode, rows[0]);
        response["columns"] = Columns(mode);
        response["dataVersion"] = dataVersion;
        return Results.Ok(response);
    }

    private static IResult StaleRow() => Results.Json(new
    {
        title = "This row is no longer in the published data.",
        unavailableReason = "The publication that produced this row has been replaced or is no longer current."
    }, statusCode: StatusCodes.Status404NotFound);

    private static bool TryParseVersion(string? version, string mode, out long[] batchIds)
    {
        batchIds = [];
        if (string.IsNullOrEmpty(version)) return false;
        var parts = version.Split(':');
        if (parts.Length != 3 || parts[0] != mode || parts[1] != DatasetName(mode)) return false;
        if (parts[2].Length == 0) return true;
        var ids = new List<long>();
        foreach (var token in parts[2].Split(','))
        {
            if (!long.TryParse(token, NumberStyles.None, CultureInfo.InvariantCulture, out var id)) return false;
            ids.Add(id);
        }
        batchIds = ids.ToArray();
        return true;
    }
}
