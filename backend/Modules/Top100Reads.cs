using System.Data;
using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

// Read model of the Top100 module. It reads only the published mart views of migrations 0020 and 0021 through the existing
// reader connection: no raw payload is projected at query time, no provider is contacted and no scheduler is touched.
//
// A snapshot is published only after a complete validated response, and its category provenance is the immutable
// value captured at collection, so editing or deleting the configuration never rewrites history. The default query
// is TODAY's snapshots in the Asia/Shanghai business date; a date or an inclusive range reads history.
public static class Top100Reads
{
    private const string SnapshotView = "mart.top100_snapshot";
    private const string ProductView = "mart.top100_product";
    public const string InstalledReasonText =
        "Top100 数据层尚未安装：database/migrations/0020_top100_bestseller_snapshots.sql 未应用。";

    // A published snapshot carries its own immutable provenance: `RunId`, `ConfigId`, `CategoryNodeId`,
    // `CategoryPath` and `LabelAtCollection` are the values captured when the run was accepted and published, so no
    // second read of ops.top100_run is needed to explain which category a historical snapshot really collected.
    public sealed record SnapshotRow(string SnapshotId, string RunId, string RequestId, string ProjectId,
        string SiteCode, string BusinessDate, string ConfigId, string LabelAtCollection, string ProviderId,
        string InterfaceId, string CategoryNodeId, string? CategoryPath, string RankKind, long ExpectedCount,
        long ProductCount, long PageCount, string? CollectedAt, string? PublishedAt, string Completeness);

    public sealed record ProductRow(int Position, long? Rank, long? MajorCategoryRank, long? MinorCategoryRank,
        string? MinorCategoryName, string? ImageUrl, string? Asin, string? Brand, string? Price, string? Currency,
        string? Rating, long? ReviewCount, string? ListedAt, long? ListingDays, string? Fulfillment, bool? HasAPlus,
        bool? HasVideo, long RawProductIndex, long? SourceResponseId,
        string? ParentAsin, string? ParentMonthlySales, string? ChildSales30d);

    public sealed record SnapshotQuery(string? ProjectId, string? SiteCode, string? CategoryConfigId,
        string? ProviderId, string? Date, string? From, string? To, int Limit, int Offset);

    public static async Task<bool> InstalledAsync(WorkbenchDbContext db, CancellationToken ct)
    {
        var installed = (await Rows(db,
            "SELECT to_regclass('" + SnapshotView + "')::text AS snapshot_view, " +
            "to_regclass('" + ProductView + "')::text AS product_view", null, ct))[0];
        return installed["snapshot_view"] is not null && installed["product_view"] is not null;
    }

    public static bool IsInstalledException(Exception exception) =>
        exception is Npgsql.PostgresException { SqlState: "42P01" or "42501" or "3F000" };

    // One page of published snapshots. `HasMore` is derived from one extra row, never guessed.
    //
    // Every expression that is decoded by name carries its alias: `to_char(date, ...)` without `AS business_date`
    // yields a column named `to_char`, so DecodeSnapshot found no value and every date came back empty.
    //
    // EVERY published snapshot is returned: a snapshot is immutable, so a second collection of the same scope+day is
    // a second row of its own run and is never collapsed, hidden or replaced. The order is newest business date first,
    // then the most recently published snapshot, then the snapshot id as a stable tie-break, which makes the keyset of
    // (limit, offset) deterministic. The UI already offers a snapshot selector, so no "latest per day" rule is decided
    // here; a single DISTINCT ON(...) with a differing ORDER BY expression is exactly what produced the wrong rows.
    public static async Task<(SnapshotRow[] Rows, bool HasMore)> QueryAsync(WorkbenchDbContext db,
        SnapshotQuery query, CancellationToken ct)
    {
        var sql =
            "SELECT snapshot_id, run_id, request_id, project_id, site_code, " +
            "to_char(business_date, 'YYYY-MM-DD') AS business_date, " +
            "config_id, label_at_collection, provider_id, interface_id, category_node_id, category_path, rank_kind, " +
            "expected_count, product_count, page_count, collected_at, published_at, completeness " +
            "FROM " + SnapshotView + " WHERE true";
        var args = new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["take"] = query.Limit + 1,
            ["skip"] = query.Offset,
        };
        if (query.ProjectId is not null) { sql += " AND project_id = @project"; args["project"] = query.ProjectId; }
        if (query.SiteCode is not null) { sql += " AND site_code = @site"; args["site"] = query.SiteCode; }
        if (query.CategoryConfigId is not null) { sql += " AND config_id = @config"; args["config"] = query.CategoryConfigId; }
        if (query.ProviderId is not null) { sql += " AND provider_id = @provider"; args["provider"] = query.ProviderId; }
        if (query.Date is not null) { sql += " AND business_date = @date::date"; args["date"] = query.Date; }
        if (query.From is not null) { sql += " AND business_date >= @from::date"; args["from"] = query.From; }
        if (query.To is not null) { sql += " AND business_date <= @to::date"; args["to"] = query.To; }
        sql += " ORDER BY business_date DESC, published_at DESC, snapshot_id DESC LIMIT @take OFFSET @skip";

        var rows = (await Rows(db, sql, args, ct)).Select(DecodeSnapshot).ToList();
        var hasMore = rows.Count > query.Limit;
        return (hasMore ? [.. rows.Take(query.Limit)] : [.. rows], hasMore);
    }

    public static async Task<SnapshotRow?> FindAsync(WorkbenchDbContext db, string snapshotId, CancellationToken ct)
    {
        var rows = await Rows(db,
            "SELECT snapshot_id, run_id, request_id, project_id, site_code, " +
            "to_char(business_date, 'YYYY-MM-DD') AS business_date, " +
            "config_id, label_at_collection, provider_id, interface_id, category_node_id, category_path, rank_kind, " +
            "expected_count, product_count, page_count, collected_at, published_at, completeness " +
            "FROM " + SnapshotView + " WHERE snapshot_id = @id",
            new Dictionary<string, object?>(StringComparer.Ordinal) { ["id"] = snapshotId }, ct);
        return rows.Count == 0 ? null : DecodeSnapshot(rows[0]);
    }

    // Snapshot of exactly one run (the run's own immutable publication), or null while it published nothing.
    public static async Task<SnapshotRow?> FindByRunAsync(WorkbenchDbContext db, string runId, CancellationToken ct)
    {
        var rows = await Rows(db,
            "SELECT snapshot_id, run_id, request_id, project_id, site_code, " +
            "to_char(business_date, 'YYYY-MM-DD') AS business_date, " +
            "config_id, label_at_collection, provider_id, interface_id, category_node_id, category_path, rank_kind, " +
            "expected_count, product_count, page_count, collected_at, published_at, completeness " +
            "FROM " + SnapshotView + " WHERE run_id = @run LIMIT 1",
            new Dictionary<string, object?>(StringComparer.Ordinal) { ["run"] = runId }, ct);
        return rows.Count == 0 ? null : DecodeSnapshot(rows[0]);
    }

    // The immutable category identity of a run is already stored with its snapshot rows; this reader never needs the
    // ops.top100_run table (which the read role cannot and should not select from).

    public static async Task<ProductRow[]> ReadProductsAsync(WorkbenchDbContext db, string snapshotId,
        DateOnly today, CancellationToken ct)
    {
        var rows = await Rows(db,
            "SELECT position, rank, major_category_rank, minor_category_rank, minor_category_name, image_url, asin, " +
            "brand, price::text, currency, rating::text, review_count, to_char(listed_at, 'YYYY-MM-DD') AS listed_at, " +
            "fulfillment, has_a_plus, has_video, raw_product_index, source_response_id, " +
            // Three allowlisted values of the immutable SellerSprite evidence (migration 0021). The view already
            // returns NULL for every other provider and for an unverifiable evidence link, so they are decoded as
            // plain optional text and never re-derived here.
            "parent_asin, parent_monthly_sales, child_sales_30d " +
            "FROM " + ProductView + " WHERE snapshot_id = @id ORDER BY position ASC, ordinal ASC",
            new Dictionary<string, object?>(StringComparer.Ordinal) { ["id"] = snapshotId }, ct);
        return [.. rows.Select(row => DecodeProduct(row, today))];
    }

    // Row decoding is public so its NULL/boolean handling can be checked offline without a database.
    public static SnapshotRow DecodeSnapshot(Dictionary<string, object?> row) => new(
        row.S("snapshot_id") ?? "", row.S("run_id") ?? "", row.S("request_id") ?? "", row.S("project_id") ?? "",
        row.S("site_code") ?? "", row.S("business_date") ?? "", row.S("config_id") ?? "",
        row.S("label_at_collection") ?? "", row.S("provider_id") ?? "", row.S("interface_id") ?? "",
        row.S("category_node_id") ?? "", row.S("category_path"), row.S("rank_kind") ?? "bestSellers",
        Count(row, "expected_count"), Count(row, "product_count"), Count(row, "page_count"),
        Moment(row["collected_at"]), Moment(row["published_at"]), row.S("completeness") ?? "complete");

    public static ProductRow DecodeProduct(Dictionary<string, object?> row) => DecodeProduct(row, null);

    // listing_days is the age of the listing as of TODAY (Asia/Shanghai), not as of the snapshot's business date: the
    // user reads a historical snapshot and still wants the current age of each ASIN. It is therefore computed here on
    // read, from the immutable listed_at, and never taken from the stored column (which froze the snapshot day).
    public static ProductRow DecodeProduct(Dictionary<string, object?> row, DateOnly? today)
    {
        var listedAt = row.S("listed_at");
        return new((int)Count(row, "position"), Nullable(row, "rank"), Nullable(row, "major_category_rank"),
            Nullable(row, "minor_category_rank"), row.S("minor_category_name"), row.S("image_url"), row.S("asin"),
            row.S("brand"), row.S("price"), row.S("currency"), row.S("rating"), Nullable(row, "review_count"),
            listedAt, ListingDays(today, listedAt), row.S("fulfillment"), Flag(row, "has_a_plus"),
            Flag(row, "has_video"), Count(row, "raw_product_index"), Nullable(row, "source_response_id"),
            row.S("parent_asin"), row.S("parent_monthly_sales"), row.S("child_sales_30d"));
    }

    // Age in days as of `today`; NULL when the listing date is unknown or later than today (never negative, never 0
    // invented for an unknown date).
    public static long? ListingDays(DateOnly? today, string? listedAt)
    {
        if (today is not { } reference || listedAt is null
            || !DateOnly.TryParseExact(listedAt, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None,
                out var listed)) return null;
        var days = reference.DayNumber - listed.DayNumber;
        return days >= 0 ? days : null;
    }

    private static long Count(Dictionary<string, object?> row, string field) =>
        row.TryGetValue(field, out var value) && value is not null
            ? Convert.ToInt64(value, CultureInfo.InvariantCulture) : 0;

    private static long? Nullable(Dictionary<string, object?> row, string field) =>
        row.TryGetValue(field, out var value) && value is not null
            ? Convert.ToInt64(value, CultureInfo.InvariantCulture) : null;

    // A boolean that the provider did not state stays NULL; it is never defaulted to false.
    private static bool? Flag(Dictionary<string, object?> row, string field) =>
        row.TryGetValue(field, out var value) && value is bool flag ? flag : null;

    // The reader returns an Npgsql timestamp (`DateTime`) for the UTC columns and a `DateTimeOffset` for a moment that
    // already carries its offset; both are rendered in UTC so the API never re-localizes a stored instants.
    private static string? Moment(object? value) => value switch
    {
        DateTimeOffset moment => moment.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssK", CultureInfo.InvariantCulture),
        DateTime moment => DateTime.SpecifyKind(moment, DateTimeKind.Utc)
            .ToString("yyyy-MM-ddTHH:mm:ssK", CultureInfo.InvariantCulture),
        _ => null
    };

    public static string IsoDate(DateOnly value) => value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
}
