using System.Globalization;
using System.Text.Json.Nodes;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

// Read-only 经营分析 board: every tab is one published JSONB pack per site and window, read without recomputing.
public static class BusinessAnalysisQueries
{
    public static void MapBusinessAnalysisQueries(this WebApplication app)
    {
        app.MapGet("/api/business-analysis/pareto", (string? site, string? window, WorkbenchDbContext db, CancellationToken ct)
            => Read("pareto", site, window, null, db, ct));
        app.MapGet("/api/business-analysis/quadrant", (string? site, string? window, WorkbenchDbContext db, CancellationToken ct)
            => Read("quadrant", site, window, null, db, ct));
        app.MapGet("/api/business-analysis/decomp", (string? site, string? window, WorkbenchDbContext db, CancellationToken ct)
            => Read("decomp", site, window, null, db, ct));
        app.MapGet("/api/business-analysis/breakeven", (string? site, string? window, WorkbenchDbContext db, CancellationToken ct)
            => Read("breakeven", site, window, null, db, ct));
        app.MapGet("/api/business-analysis/profit",
            (string? site, string? window, string? grain, WorkbenchDbContext db, CancellationToken ct)
            => Read("profit", site, window, grain, db, ct));
        app.MapGet("/api/business-analysis/season", (string? site, string? window, WorkbenchDbContext db, CancellationToken ct)
            => Read("season", site, window, null, db, ct));
    }

    // The pack payloads are already the YFN.data arrays of the draft, so each is parsed and echoed as-is: numbers keep
    // their published form, nulls stay null, dates and months stay strings and the pack's own row order survives.
    private static async Task<IResult> Read(string tab, string? site, string? window, string? grain,
        WorkbenchDbContext db, CancellationToken ct)
    {
        if (!BusinessAnalysisContract.TryRequest(tab, site, window, grain, out var request, out var detail))
            return Results.BadRequest(new { title = "Invalid business analysis query", code = "invalidQuery", detail });
        var (dataAsOf, payloads) = await ReadPacks(db, BusinessAnalysisContract.PackKeys(tab, request), ct);
        if (dataAsOf is null)
            return Results.NotFound(new
            {
                title = "Business analysis packs not published", code = "notPublished",
                detail = "No mart.ba_pack publication exists yet for this account; run the business analysis projector first."
            });
        var response = new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["meta"] = BusinessAnalysisContract.BuildMeta(tab, request.Window, dataAsOf.Value,
                payloads.GetValueOrDefault(BusinessAnalysisContract.FinanceMonths))
        };
        foreach (var key in BusinessAnalysisContract.ResponseKeys(tab))
            response[key] = JsonNode.Parse(payloads.GetValueOrDefault(key) ?? "[]");
        return Results.Ok(response);
    }

    // One parameterized read for the whole tab: the newest publication of a single account, joined to exactly the
    // requested (dataset, site, window_key, grain) keys, so rows from two publications or two accounts never mix.
    private static async Task<(DateOnly? DataAsOf, Dictionary<string, string> Payloads)> ReadPacks(
        WorkbenchDbContext db, BaPackKey[] keys, CancellationToken ct)
    {
        var rows = await Rows(db, """
            WITH pick AS (
                SELECT source_account, data_as_of FROM mart.ba_pack
                ORDER BY data_as_of DESC, source_account LIMIT 1
            )
            SELECT to_char(pick.data_as_of,'YYYY-MM-DD') AS data_as_of,
                   keys.dataset, p.payload::text AS payload
            FROM pick
            CROSS JOIN unnest(@datasets::text[], @sites::text[], @windows::text[], @grains::text[])
                AS keys(dataset, site, window_key, grain)
            LEFT JOIN mart.ba_pack p
                ON p.source_account = pick.source_account AND p.data_as_of = pick.data_as_of
               AND p.dataset = keys.dataset AND p.site = keys.site
               AND p.window_key = keys.window_key AND p.grain = keys.grain
            """, new Dictionary<string, object?>
        {
            ["datasets"] = keys.Select(key => key.Dataset).ToArray(),
            ["sites"] = keys.Select(key => key.Site).ToArray(),
            ["windows"] = keys.Select(key => key.Window).ToArray(),
            ["grains"] = keys.Select(key => key.Grain).ToArray()
        }, ct);
        DateOnly? dataAsOf = null;
        var payloads = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var row in rows)
        {
            dataAsOf ??= DateOnly.ParseExact(row.S("data_as_of")!, "yyyy-MM-dd", CultureInfo.InvariantCulture);
            if (row.S("dataset") is { } dataset && row.S("payload") is { } payload)
                payloads[dataset] = payload;
        }
        return (dataAsOf, payloads);
    }
}
