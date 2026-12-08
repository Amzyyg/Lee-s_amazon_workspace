using System.Text.Json;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

// Fixed-capability collection endpoints (approved/collection.ts shape).
//
// The browser sends only a capability key. Dates, windows, commands, task ids, URLs and credentials are
// never accepted from the client. Windows are resolved server-side from the exact scheduler instance
// start, and every action stays blocked unless the live scheduler snapshot (task ids, exact immutable
// commands, Asia/Shanghai runtime timezone, no competing configured task) and the accepted-run store
// allow it. Historical backfill stays paused; it is never reported as complete.
public static class CollectionQueries
{
    private static readonly string[] Keys = CollectionScheduler.CapabilityKeys;

    public static void MapCollectionQueries(this WebApplication app)
    {
        app.MapGet("/api/collection/status", Status);
        app.MapGet("/api/collection/runs", History);
        app.MapPost("/api/collection/runs", Start);
    }

    private static async Task<IResult> Status(CollectionScheduler scheduler, CancellationToken ct)
    {
        var snapshot = await scheduler.GetStatusAsync(ct);
        var result = Envelope(Array.Empty<object>(), 0, 1, 1, new { }, "server collection manager", "run", snapshot.CheckedAt);
        result["item"] = new
        {
            capabilities = snapshot.Capabilities,
            latestRuns = snapshot.LatestRuns,
            backfill = snapshot.Backfill,
            checkedAt = snapshot.CheckedAt
        };
        return Results.Ok(result);
    }

    private static async Task<IResult> History(CollectionScheduler scheduler, int? page, int? pageSize, CancellationToken ct)
    {
        var p = page ?? 1;
        var size = pageSize ?? 25;
        if (p < 1 || p > 100000 || size < 1 || size > 200) return Results.BadRequest();
        try
        {
            // Only accepted fixed-capability runs are listed; paging is unchanged.
            var history = await scheduler.GetHistoryAsync(p, size, ct);
            return Results.Ok(Envelope(history.Rows, history.Count, history.Page, history.PageSize,
                new { page = history.Page, pageSize = history.PageSize }, "fixed collection actions", "run"));
        }
        catch (CollectionScheduler.StoreUnavailableException ex)
        {
            // An unreadable store must never look like an empty, successful history.
            return Results.Json(new { title = ex.SafeMessage }, statusCode: StatusCodes.Status503ServiceUnavailable);
        }
    }

    private static async Task<IResult> Start(CollectionScheduler scheduler, JsonElement request, CancellationToken ct)
    {
        if (request.ValueKind != JsonValueKind.Object
            || request.EnumerateObject().Count() != 1
            || !request.TryGetProperty("capabilityKey", out var key)
            || key.ValueKind != JsonValueKind.String
            || key.GetString() is not { } capabilityKey
            || !Keys.Contains(capabilityKey, StringComparer.Ordinal))
            return Results.BadRequest(new { title = "Only a server-owned collection capability key is accepted" });

        var outcome = await scheduler.StartAsync(capabilityKey, ct);
        if (outcome.Run is null)
            return Results.Json(new { blockCode = outcome.BlockCode, unavailableReason = outcome.Reason }, statusCode: outcome.StatusCode);

        var result = Envelope(Array.Empty<object>(), 0, 1, 1, new { capabilityKey }, "fixed collection actions", "run");
        result["item"] = outcome.Run;
        return Results.Ok(result);
    }
}
