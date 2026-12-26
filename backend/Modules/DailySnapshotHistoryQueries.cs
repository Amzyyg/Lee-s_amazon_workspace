using System.Data;
using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record DailySnapshotHistoryRequest(
    string? Mode, string? SourceAccount, string? ScopeId, string? StartDate, string? EndDate,
    string? Sku, string? Msku, string? Asin, string? Fnsku, string? ProductId,
    string? WarehouseId, string? MarketId, int Page = 1, int PageSize = 50);

public static class DailySnapshotHistoryQueries
{
    private const string Domestic = "domestic";
    private const string Fba = "fba";
    private const string Voice = "voc";
    private const string Unknown = "unclassified";
    private const string Grain = "One retained source row per publication and Shanghai day.";
    private const string PublicationView = "mart.daily_snapshot_publication";
    private static readonly int[] PageSizes = [25, 50, 100];

    private sealed record Dataset(string Kind, string SourceDataset, string View, string[] Dimensions, string[] Measures);
    internal sealed record ScopeEvidence(string Key, bool Domestic, bool Fba, bool Unclassified);
    internal sealed record Publication(DateOnly Day, long BatchId, DateTime PublishedAt, int RowCount, string Kind);
    internal sealed record DayCoverage(string SnapshotDay, string Status, DateTime? PublishedAt, int? RowCount);

    private static readonly string[] ProductFields = ["sku", "msku", "asin", "fnsku"];
    private static readonly string[] WarehouseFields = ["product_id", "warehouse_id", "warehouse_type", "unit"];
    private static readonly Dataset DomesticDataset = new(Domestic, "api_107", "mart.domestic_inventory_daily",
        [.. ProductFields, .. WarehouseFields, "warehouse_country"],
        ["available_quantity", "inbound_quantity", "reserved_quantity", "reserved_fc_transfer",
         "erp_inbound_working", "erp_inbound_wait_shipped", "inventory_quantity", "defective_quantity",
         "po_quantity", "purchase_quantity", "pl_quantity"]);
    private static readonly Dataset FbaDataset = new(Fba, "api_107", "mart.fba_inventory_age_daily",
        [.. ProductFields, .. WarehouseFields, "region"],
        ["available", "inbound", "reserved", "fc_transfer", "erp_awaiting_out", "erp_awaiting_shipment",
         "on_hand", "unsellable", "erp_inbound_shipped", "erp_inbound_receiving", "fc_processing",
         "customer_orders", "good_available", "age_0_30", "age_31_60", "age_61_90", "age_91_180", "age_over_180"]);
    private static readonly Dataset VoiceDataset = new(Voice, "api_057", "mart.buyer_voice_daily",
        [.. ProductFields, "market_id", "market_name", "pcx_health", "last_update_day", "most_common_return_reason_bucket"],
        ["ncx_rate", "ncx_count", "order_count", "most_common_return_reason_bucket_count",
         "most_common_return_reason_bucket_percent"]);

    public static void MapDailySnapshotHistoryQueries(this WebApplication app)
    {
        app.MapPost("/api/inventory/domestic/history",
            (DailySnapshotHistoryRequest q, WorkbenchDbContext db, CancellationToken ct) => Query(DomesticDataset, q, db, ct));
        app.MapPost("/api/inventory/fba/age-history",
            (DailySnapshotHistoryRequest q, WorkbenchDbContext db, CancellationToken ct) => Query(FbaDataset, q, db, ct));
        app.MapPost("/api/product-reviews/voc/history",
            (DailySnapshotHistoryRequest q, WorkbenchDbContext db, CancellationToken ct) => Query(VoiceDataset, q, db, ct));
    }

    internal static string? Problem(string kind, DailySnapshotHistoryRequest q, DateOnly today,
        out DateOnly start, out DateOnly end)
    {
        start = default;
        end = default;
        if (q.Mode is not ("scopes" or "rows")) return "Unknown history mode.";
        if (string.IsNullOrWhiteSpace(q.SourceAccount)) return "A source account is required.";
        if (q.Page is < 1 or > 100000 || !PageSizes.Contains(q.PageSize)) return "Invalid page or page size.";
        var productFilters = new[] { q.Sku, q.Msku, q.Asin, q.Fnsku, q.ProductId, q.WarehouseId, q.MarketId };
        if (q.Mode == "scopes")
        {
            if (q.ScopeId is not null || q.StartDate is not null || q.EndDate is not null ||
                productFilters.Any(value => value is not null)) return "Scope discovery accepts only account and paging.";
            return null;
        }

        if (string.IsNullOrWhiteSpace(q.ScopeId)) return "A scope ID is required.";
        if (productFilters.Any(value => value is not null && string.IsNullOrWhiteSpace(value)) ||
            (kind == Voice ? q.ProductId is not null || q.WarehouseId is not null : q.MarketId is not null))
            return "Invalid exact filter for this history dataset.";
        if (!DateOnly.TryParseExact(q.StartDate, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out start) ||
            !DateOnly.TryParseExact(q.EndDate, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out end) ||
            end < start || end > today || end.DayNumber - start.DayNumber >= 31)
            return "Use an inclusive ISO date range of up to 31 Shanghai days through today.";
        return null;
    }

    private const string InventoryPointers = """
        SELECT d.scope_key, d.batch_id, 'domestic' AS kind
        FROM mart.domestic_inventory_publications d
        WHERE d.dataset = @dataset AND d.source_account = @account
        UNION ALL
        SELECT h.scope_key, f.batch_id, 'fba' AS kind
        FROM mart.fba_publications f
        JOIN mart.collection_health_interface h
          ON h.dataset = f.dataset AND h.source_account = f.source_account AND h.published_batch_id = f.batch_id
        WHERE f.dataset = @dataset AND f.source_account = @account
        """;
    private const string VoicePointers = """
        SELECT h.scope_key, h.published_batch_id AS batch_id, 'voc' AS kind
        FROM mart.collection_health_interface h
        WHERE h.dataset = @dataset AND h.source_account = @account AND h.published_batch_id IS NOT NULL
        """;

    private static string PublicationSql(string kind, string scopeFilter)
    {
        var pointers = kind == Voice ? VoicePointers : InventoryPointers;
        var classification = kind == Voice ? "'voc'" : """
            CASE
                WHEN p.row_count > 0 AND d.present AND NOT f.present AND NOT m.fba THEN 'domestic'
                WHEN p.row_count > 0 AND f.present AND NOT d.present AND NOT m.domestic THEN 'fba'
                WHEN p.row_count = 0 AND NOT d.present AND NOT f.present AND m.domestic AND NOT m.fba THEN 'domestic'
                WHEN p.row_count = 0 AND NOT d.present AND NOT f.present AND m.fba AND NOT m.domestic THEN 'fba'
                ELSE 'unclassified'
            END
            """;
        var evidence = kind == Voice ? "" : """
            CROSS JOIN LATERAL (SELECT EXISTS (
                SELECT 1 FROM mart.domestic_inventory_daily d
                WHERE d.batch_id = p.batch_id AND d.source_account = p.source_account
                  AND d.scope_key = p.scope_key AND d.snapshot_day = p.snapshot_day
            ) AS present) d
            CROSS JOIN LATERAL (SELECT EXISTS (
                SELECT 1 FROM mart.fba_inventory_age_daily f
                WHERE f.batch_id = p.batch_id AND f.source_account = p.source_account
                  AND f.scope_key = p.scope_key AND f.snapshot_day = p.snapshot_day
            ) AS present) f
            CROSS JOIN LATERAL (
                SELECT COALESCE(bool_or(m.kind = 'domestic'), false) AS domestic,
                       COALESCE(bool_or(m.kind = 'fba'), false) AS fba
                FROM pointers m WHERE m.batch_id = p.batch_id AND m.scope_key = p.scope_key
            ) m
            """;
        return $"""
            WITH pointers AS ({pointers}),
            publications AS (
                SELECT p.scope_key, p.snapshot_day, p.batch_id, p.published_at, p.row_count,
                       {classification} AS kind
                FROM {PublicationView} p
                {evidence}
                WHERE p.dataset = @dataset AND p.source_account = @account {scopeFilter}
            )
            """;
    }

    private static async Task<IResult> Query(Dataset dataset, DailySnapshotHistoryRequest q, WorkbenchDbContext db,
        CancellationToken ct)
    {
        var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeBySystemTimeZoneId(DateTime.UtcNow, "Asia/Shanghai"));
        if (Problem(dataset.Kind, q, today, out var start, out var end) is { } problem)
            return Results.BadRequest(new { title = problem });

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var args = new Dictionary<string, object?> { ["dataset"] = dataset.SourceDataset, ["account"] = q.SourceAccount };
        var candidates = await ReadScopes(db, dataset.Kind, args, ct);
        if (candidates.Length == 0) return Results.BadRequest(new { title = "Unknown source account for this history dataset." });
        var scopes = candidates.Where(scope => AllowsScope(dataset.Kind, scope))
            .Select(scope => (Evidence: scope, Id: ScopeId(dataset.Kind, q.SourceAccount!, scope.Key)))
            .OrderBy(scope => scope.Id, StringComparer.Ordinal).ToArray();
        if (q.Mode == "scopes")
        {
            var options = scopes.Skip((q.Page - 1) * q.PageSize).Take(q.PageSize).Select(scope => new
            {
                scopeId = scope.Id,
                sourceAccount = q.SourceAccount,
                classification = ScopeClass(dataset.Kind, scope.Evidence),
                hasUnclassifiedPublications = scope.Evidence.Unclassified,
                warehouseIds = dataset.Kind == Voice ? Array.Empty<string>() : ScopeMembers(scope.Evidence.Key, "warehouseIds"),
                marketIds = dataset.Kind == Voice ? ScopeMembers(scope.Evidence.Key, "marketIds") : Array.Empty<string>()
            }).ToArray();
            await tx.CommitAsync(ct);
            var scopeCompleteness = scopes.Any(scope => scope.Evidence.Unclassified ||
                ScopeClass(dataset.Kind, scope.Evidence) == Unknown) ? "partial" : "complete";
            return Results.Ok(Envelope(options, scopes.Length, q.Page, q.PageSize, q, PublicationView,
                "One collection request scope for the selected account.", completeness: scopeCompleteness));
        }

        var selected = scopes.SingleOrDefault(scope => scope.Id == q.ScopeId);
        if (selected.Evidence is null) return Results.BadRequest(new { title = "Unknown scope for this account and history dataset." });
        args["scope"] = selected.Evidence.Key;
        args["start"] = start;
        args["end"] = end;
        var publications = await ReadPublications(db, dataset.Kind, args, ct);
        var coverage = ResolveCoverage(dataset.Kind, selected.Evidence, start, end, publications);
        var batches = publications.Where(p => p.Kind == dataset.Kind).ToArray();
        var (rows, total) = await ReadPage(db, dataset, q, args, batches, ct);
        await tx.CommitAsync(ct);

        var asOf = batches.Length == 0 ? (DateTime?)null : batches.Max(p => p.PublishedAt);
        var completeness = coverage.All(day => day.Status == "published") ? "complete" : asOf is null ? "unavailable" : "partial";
        var warnings = coverage.Any(day => day.Status == Unknown) ? new[] { "Inventory publication class could not be established for every day." } : [];
        var response = Envelope(rows, total, q.Page, q.PageSize, q, dataset.View, Grain, asOf, completeness, warnings);
        response["coverage"] = coverage;
        if (asOf is null) response["unavailableReason"] = "No classified publication for this scope and date range.";
        return Results.Ok(response);
    }

    private static async Task<ScopeEvidence[]> ReadScopes(WorkbenchDbContext db, string kind,
        Dictionary<string, object?> args, CancellationToken ct)
    {
        var rows = await Rows(db, PublicationSql(kind, "") + """

            , scope_evidence AS (
                SELECT scope_key, kind FROM pointers
                UNION ALL
                SELECT scope_key, kind FROM publications
            )
            SELECT scope_key, bool_or(kind = 'domestic') AS domestic, bool_or(kind = 'fba') AS fba,
                   bool_or(kind = 'unclassified') AS unclassified
            FROM scope_evidence
            GROUP BY scope_key
            """, args, ct);
        return rows.Select(row => new ScopeEvidence(row.S("scope_key")!, (bool)row["domestic"]!,
            (bool)row["fba"]!, (bool)row["unclassified"]!)).ToArray();
    }

    internal static bool AllowsScope(string kind, ScopeEvidence scope) =>
        kind == Voice || (kind == Domestic ? scope.Domestic || !scope.Fba : scope.Fba || !scope.Domestic);

    internal static string ScopeClass(string kind, ScopeEvidence scope) =>
        kind == Voice ? Voice : scope.Domestic == scope.Fba ? Unknown : scope.Domestic ? Domestic : Fba;

    internal static string ScopeId(string kind, string account, string scopeKey) =>
        Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(new[] { kind, account, scopeKey })));

    private static string[] ScopeMembers(string scopeKey, string name)
    {
        // Request identity is internal. Only the integer warehouse or market IDs are public.
        var separator = scopeKey.IndexOf(':');
        if (separator < 0) return [];
        var json = scopeKey[(separator + 1)..];
        using var document = JsonDocument.Parse(json);
        if (!document.RootElement.TryGetProperty(name, out var ids)) return [];
        return ids.EnumerateArray().Select(id => id.GetInt64().ToString(CultureInfo.InvariantCulture)).ToArray();
    }

    private static async Task<Publication[]> ReadPublications(WorkbenchDbContext db, string kind,
        Dictionary<string, object?> args, CancellationToken ct)
    {
        var rows = await Rows(db, PublicationSql(kind, "AND p.scope_key = @scope AND p.snapshot_day BETWEEN @start AND @end") +
            " SELECT snapshot_day, batch_id, published_at, row_count, kind FROM publications", args, ct);
        return rows.Select(row => new Publication((DateOnly)row["snapshot_day"]!, (long)row["batch_id"]!,
            (DateTime)row["published_at"]!, (int)row["row_count"]!, row.S("kind")!)).ToArray();
    }

    internal static DayCoverage[] ResolveCoverage(string kind, ScopeEvidence scope, DateOnly start, DateOnly end,
        IReadOnlyList<Publication> publications)
    {
        var byDay = publications.ToDictionary(p => p.Day);
        var days = new List<DayCoverage>();
        for (var index = start.DayNumber; index <= end.DayNumber; index++)
        {
            var day = DateOnly.FromDayNumber(index);
            var label = DayLabel(day);
            if (byDay.TryGetValue(day, out var publication))
            {
                days.Add(publication.Kind == kind
                    ? new DayCoverage(label, "published", publication.PublishedAt, publication.RowCount)
                    : new DayCoverage(label, Unknown, null, null));
            }
            else
            {
                var status = ScopeClass(kind, scope) == Unknown ? Unknown : "absent";
                days.Add(new DayCoverage(label, status, null, null));
            }
        }
        return days.ToArray();
    }

    private static string DayLabel(DateOnly day) => day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static async Task<(object[] Rows, long Total)> ReadPage(WorkbenchDbContext db, Dataset dataset,
        DailySnapshotHistoryRequest q, Dictionary<string, object?> args, IReadOnlyList<Publication> batches,
        CancellationToken ct)
    {
        var batchIds = batches.Where(p => p.RowCount > 0).Select(p => p.BatchId).ToArray();
        if (batchIds.Length == 0) return ([], 0);

        args["batches"] = batchIds;
        args["take"] = q.PageSize;
        args["skip"] = (q.Page - 1) * q.PageSize;
        var where = new List<string>
        {
            "batch_id = ANY(@batches)", "source_account = @account", "scope_key = @scope",
            "snapshot_day BETWEEN @start AND @end"
        };
        (string Column, string? Value)[] filters =
        [
            ("sku", q.Sku), ("msku", q.Msku), ("asin", q.Asin), ("fnsku", q.Fnsku),
            ("product_id", q.ProductId), ("warehouse_id", q.WarehouseId), ("market_id", q.MarketId)
        ];
        foreach (var (column, value) in filters)
        {
            if (value is null) continue;
            args[column] = value;
            where.Add($"{column} = @{column}");
        }

        var from = $" FROM {dataset.View} WHERE {string.Join(" AND ", where)}";
        var count = await Rows(db, "SELECT count(*) AS total" + from, args, ct);
        var columns = dataset.Dimensions.Concat(dataset.Measures.Select(column => $"{column}::text AS {column}"));
        var rows = await Rows(db, "SELECT snapshot_day, published_at, " + string.Join(", ", columns) + from +
            " ORDER BY snapshot_day DESC, batch_id, page_no, ordinal LIMIT @take OFFSET @skip", args, ct);
        return (rows.Select(row => MapRow(row, q)).ToArray(), (long)count[0]["total"]!);
    }

    private static object MapRow(Dictionary<string, object?> row, DailySnapshotHistoryRequest q)
    {
        row["source_account"] = q.SourceAccount;
        row["scope_id"] = q.ScopeId;
        return row.ToDictionary(field => FieldName(field.Key), field => field.Value, StringComparer.Ordinal);
    }

    private static string FieldName(string column)
    {
        var parts = column.Split('_');
        return parts[0] + string.Concat(parts.Skip(1).Select(part => char.ToUpperInvariant(part[0]) + part[1..]));
    }
}
