using System.Data;
using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

// FBA shipment transit: one observation per FBA shipment, the UK versus the rest of Europe, and the
// three transport modes. The endpoint is read-only and reads only the processed mart tables of
// migration 0015; a database without that processed layer is reported as unavailable instead of being
// presented as an empty result.
public static class FbaTransitQueries
{
    private const string Transit = "mart.fba_transit";
    private const string Publications = "mart.fba_transit_publication";
    private const string Coverage = "observedOnly";
    private const int MaxPage = 100000;

    private static readonly int[] Windows = [30, 60];
    private static readonly int[] PageSizes = [25, 50, 100];
    private static readonly string[] Regions = ["UK", "EU"];
    private static readonly string[] Modes = ["truck", "rail", "sea"];

    public static void MapFbaTransitQueries(this WebApplication app)
    {
        app.MapGet("/api/fba-transit", Get);
    }

    private static async Task<IResult> Get(WorkbenchDbContext db, CancellationToken ct, string? endDate = null,
        string region = "all", string mode = "all", int windowDays = 30, int page = 1, int pageSize = 50)
    {
        var problem = InvalidQuery(endDate, region, mode, windowDays, page, pageSize);
        if (problem is not null) return Results.BadRequest(new { title = problem });

        var end = endDate is null
            ? Yesterday()
            : DateOnly.ParseExact(endDate, "yyyy-MM-dd", CultureInfo.InvariantCulture);
        var args = new Dictionary<string, object?>
        {
            ["end"] = end, ["start30"] = end.AddDays(-29), ["start60"] = end.AddDays(-59),
            ["start"] = end.AddDays(1 - windowDays), ["take"] = pageSize, ["skip"] = (page - 1) * pageSize
        };

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        // Both lookups are cast to text: the read helper returns object values, and an Npgsql regclass value
        // cannot be read as object. A missing table still comes back as NULL, which stays the 503 case.
        var installed = (await Rows(db,
            "SELECT to_regclass('" + Transit + "')::text AS transit, " +
            "to_regclass('" + Publications + "')::text AS publication", null, ct))[0];
        if (installed["transit"] is null || installed["publication"] is null)
            return Results.Problem(
                title: "FBA transit processed data is not available.",
                detail: "The processed FBA transit tables of migration 0015 are not installed in this database.",
                statusCode: StatusCodes.Status503ServiceUnavailable);

        // Both windows are cumulative and overlapping, and they are computed over every valid observation
        // of the requested scope rather than over the detail page.
        var summaryRows = await Rows(db,
            "SELECT f.region, f.mode, " +
            "count(*) FILTER (WHERE f.received_date BETWEEN @start30 AND @end) AS count30, " +
            "avg(f.transit_days) FILTER (WHERE f.received_date BETWEEN @start30 AND @end) AS average30, " +
            "count(*) FILTER (WHERE f.received_date BETWEEN @start60 AND @end) AS count60, " +
            "avg(f.transit_days) FILTER (WHERE f.received_date BETWEEN @start60 AND @end) AS average60 " +
            "FROM " + Transit + " f WHERE f.region IS NOT NULL AND f.exclusion_reason IS NULL " +
            "GROUP BY f.region, f.mode", args, ct);

        var scope = Scope(region, mode, args);
        var quality = (await Rows(db,
            "SELECT count(*) FILTER (WHERE f.received_date BETWEEN @start AND @end) AS received_count, " +
            "count(*) FILTER (WHERE f.received_date BETWEEN @start AND @end AND f.exclusion_reason IS NULL) " +
            "AS valid_count, " +
            "count(*) FILTER (WHERE f.received_date IS NULL) AS missing_received_count " +
            "FROM " + Transit + " f WHERE " + scope, args, ct))[0];

        var detail = scope + " AND f.received_date BETWEEN @start AND @end";
        var total = Convert.ToInt64((await Rows(db, "SELECT count(*) AS count FROM " + Transit + " f WHERE " +
            detail, args, ct))[0]["count"], CultureInfo.InvariantCulture);
        var data = await Rows(db,
            "SELECT f.source_account, f.shipment_id, f.shipment_name, f.country, f.region, f.mode, " +
            "f.delivery_codes, f.transport_name, to_char(f.shipped_date, 'YYYY-MM-DD') AS shipped_date, " +
            "to_char(f.received_date, 'YYYY-MM-DD') AS received_date, f.transit_days, f.exclusion_reason " +
            "FROM " + Transit + " f WHERE " + detail +
            " ORDER BY f.received_date DESC NULLS LAST, f.shipment_id ASC, f.source_account ASC " +
            "LIMIT @take OFFSET @skip", args, ct);

        var publications = await Rows(db,
            "SELECT source_account, processed_at, shipment_source_at, delivery_source_at, shipment_count, " +
            "delivery_count FROM " + Publications, null, ct);
        await tx.CommitAsync(ct);

        var received = Count(quality, "received_count");
        var valid = Count(quality, "valid_count");
        var warnings = publications.Count == 0
            ? new[] { "observedCoverage", "noProcessedData" }
            : new[] { "observedCoverage" };
        object[] rows = data.Select(Row).ToArray();
        return Results.Ok(new
        {
            queryEcho = new
            {
                endDate = end.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                region, mode, windowDays, page, pageSize
            },
            definition = new
            {
                startField = "confirmShipmentDate", endField = "receivingAt", unit = "calendarDays",
                weighting = "shipment", dateBasis = "receivedDate"
            },
            summary = Summary(region, mode, summaryRows),
            rows,
            total,
            quality = new
            {
                receivedCount = received,
                validCount = valid,
                excludedCount = received - valid,
                missingReceivedCount = Count(quality, "missing_received_count")
            },
            freshness = new
            {
                processedAt = Moment(Latest(publications, "processed_at")),
                shipmentSourceAt = Moment(Latest(publications, "shipment_source_at")),
                deliverySourceAt = Moment(Latest(publications, "delivery_source_at")),
                coverage = Coverage
            },
            warnings
        });
    }

    private static string? InvalidQuery(string? endDate, string region, string mode, int windowDays, int page,
        int pageSize)
    {
        if (endDate is not null && !DateOnly.TryParseExact(endDate, "yyyy-MM-dd", CultureInfo.InvariantCulture,
                DateTimeStyles.None, out _))
            return "endDate must be an ISO calendar date (yyyy-MM-dd).";
        if (region is not ("all" or "UK" or "EU")) return "region must be all, UK or EU.";
        if (mode is not ("all" or "truck" or "rail" or "sea")) return "mode must be all, truck, rail or sea.";
        if (!Windows.Contains(windowDays)) return "windowDays must be 30 or 60.";
        if (page is < 1 or > MaxPage) return "page must be between 1 and 100000.";
        if (!PageSizes.Contains(pageSize)) return "pageSize must be 25, 50 or 100.";
        return null;
    }

    // Yesterday in Asia/Shanghai, the project's business-day convention for "up to yesterday" ranges.
    private static DateOnly Yesterday()
    {
        var zone = TimeZoneInfo.FindSystemTimeZoneById("Asia/Shanghai");
        return DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, zone)).AddDays(-1);
    }

    // A known region is required: an observation of a source country outside the UK/Europe lists is stored
    // but never presented as Europe, so it never enters any region selection, including "all".
    private static string Scope(string region, string mode, Dictionary<string, object?> args)
    {
        var regions = region == "all" ? Regions : new[] { region };
        args["regions"] = regions;
        if (mode == "all") return "f.region = ANY(@regions)";
        args["mode"] = mode;
        return "f.region = ANY(@regions) AND f.mode = @mode";
    }

    // Every combination the request allows is reported, and a combination without valid observations
    // reports a zero count with an unknown average instead of a zero average.
    private static object[] Summary(string region, string mode, List<Dictionary<string, object?>> rows)
    {
        var byKey = new Dictionary<string, Dictionary<string, object?>>(StringComparer.Ordinal);
        foreach (var row in rows) byKey[SummaryKey(row.S("region") ?? "", row.S("mode") ?? "")] = row;
        var regions = region == "all" ? Regions : new[] { region };
        var modes = mode == "all" ? Modes : new[] { mode };
        return regions.SelectMany(r => modes.Select(m => SummaryRow(r, m, byKey.GetValueOrDefault(SummaryKey(r, m)))))
            .ToArray();
    }

    private static string SummaryKey(string region, string mode) => region + "\u001f" + mode;

    private static object SummaryRow(string region, string mode, Dictionary<string, object?>? row) => new
    {
        region,
        mode,
        days30 = new
        {
            count = row is null ? 0L : Count(row, "count30"),
            averageDays = row is null ? null : Average(row["average30"])
        },
        days60 = new
        {
            count = row is null ? 0L : Count(row, "count60"),
            averageDays = row is null ? null : Average(row["average60"])
        }
    };

    private static object Row(Dictionary<string, object?> row) => new
    {
        sourceAccount = row.S("source_account"),
        shipmentId = row.S("shipment_id"),
        shipmentName = row.S("shipment_name"),
        country = row.S("country"),
        region = row.S("region"),
        mode = row.S("mode"),
        deliveryCodes = row["delivery_codes"] as string[] ?? [],
        transportName = row.S("transport_name"),
        shippedDate = row.S("shipped_date"),
        receivedDate = row.S("received_date"),
        transitDays = row.N("transit_days") is { } days ? (int)days : (int?)null,
        exclusionReason = row.S("exclusion_reason")
    };

    private static long Count(Dictionary<string, object?> row, string field) =>
        Convert.ToInt64(row[field], CultureInfo.InvariantCulture);

    private static double? Average(object? value) => value is null
        ? null
        : Math.Round((double)Convert.ToDecimal(value, CultureInfo.InvariantCulture), 1,
            MidpointRounding.AwayFromZero);

    // The newest value of one publication timestamp column across the published accounts.
    private static DateTime? Latest(List<Dictionary<string, object?>> publications, string field)
    {
        DateTime? latest = null;
        foreach (var row in publications)
            if (row[field] is DateTime value && (latest is null || value > latest)) latest = value;
        return latest;
    }

    private static string? Moment(DateTime? value) =>
        value?.ToString("yyyy-MM-ddTHH:mm:ssK", CultureInfo.InvariantCulture);
}
