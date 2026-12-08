using System.Text.Json;
using Yfn.Workbench.Api.Infrastructure;

namespace Yfn.Workbench.Api.Modules;

public sealed record TranslationAutomationCounts(int Total, int Cached, int Pending, int Failed, int Excluded);

// Readiness, population counts, worker run status and manual dispatch of the search-term translation automation.
//
// GET is a read-only view: no provider call, no synchronization and no dispatch writes. Its counts are measured, never
// defaulted: the translatable population comes from mart.reporting_ad_daily on the reader connection and is intersected
// with the exact cache rows on the configuration connection, so a missing migration or an unreachable database is a 503
// instead of a fabricated zero. POST dispatches the EXISTING fixed Qinglong task of the mapped capability; it never
// creates a cron entry and never retries an unknown dispatch outcome.
public static class TranslationAutomationQueries
{
    public const int IntervalMinutes = 10;

    public static void MapTranslationAutomationQueries(this WebApplication app)
    {
        app.MapGet("/api/translations/automation", Read);
        app.MapPost("/api/translations/automation/run", Run);
    }

    // The frozen sync shape, shared by GET and by POST /api/model-settings/sync.
    public static object SyncDto(TranslationAutomationState state) => new
    {
        state = state.SyncState,
        desiredRevision = state.DesiredRevision,
        appliedRevision = state.AppliedRevision,
        lastSyncedAt = state.LastSyncedAt,
        errorCode = state.ErrorCode,
    };

    // Exact set arithmetic, no folding: a cached value counts only for the identical trimmed source text, and a term is
    // failed only while it is still uncached and has a recorded provider failure.
    public static TranslationAutomationCounts ComposeCounts(TranslationSourceScan scan,
        IEnumerable<string> cachedTexts, IEnumerable<TranslationAutomationFailure> failures)
    {
        var cachedSet = new HashSet<string>(cachedTexts, StringComparer.Ordinal);
        var failedSet = new HashSet<string>(failures.Select(item => item.SourceText), StringComparer.Ordinal);
        var cached = scan.Valid.Count(term => cachedSet.Contains(term.Text));
        var pending = scan.Valid.Length - cached;
        var failed = scan.Valid.Count(term => !cachedSet.Contains(term.Text) && failedSet.Contains(term.Text));
        return new TranslationAutomationCounts(scan.Valid.Length, cached, pending, failed, scan.Excluded);
    }

    private static async Task<IResult> Read(TranslationAutomationService automation,
        ITranslationAutomationStore store, TranslationCandidateReader candidates, CollectionScheduler scheduler,
        CancellationToken ct)
    {
        try
        {
            var state = await automation.ReadStateAsync(ct);
            var scan = await candidates.ReadAsync(ct);
            var counts = ComposeCounts(scan, await store.ReadCachedTextsAsync(ct), await store.ReadFailuresAsync(ct));

            // Only an activated automation has run records to report; before activation this stays null instead of
            // reading a table the deployment has not been asked to create yet.
            var run = automation.Enabled ? await store.ReadLastRunAsync(ct) : null;
            var schedule = await scheduler.ReadTranslationAutomationScheduleAsync(ct);
            return Results.Ok(new
            {
                enabled = automation.Enabled,
                intervalMinutes = IntervalMinutes,
                sync = SyncDto(state),
                counts = new
                {
                    total = counts.Total,
                    cached = counts.Cached,
                    pending = counts.Pending,
                    failed = counts.Failed,
                    excluded = counts.Excluded,
                },
                lastRun = RunDto(run),
                schedule = new
                {
                    configured = schedule.Configured,
                    enabled = schedule.Enabled,
                    cron = schedule.Cron,
                    reason = schedule.Reason,
                },
            });
        }
        catch (TranslationAutomationUnavailableException error) { return Unavailable(error.Code, error.Reason); }
        catch (TranslationUnavailableException error) { return Unavailable(error.Code, error.Reason); }
    }

    private static async Task<IResult> Run(TranslationAutomationService automation, CollectionScheduler scheduler,
        CancellationToken ct)
    {
        if (!automation.Enabled)
            return Results.Json(new
            {
                code = "translationAutomationNotConfigured",
                reason = "翻译自动化未启用（TranslationAutomation:Enabled 为 false），未派发任何任务。",
            }, statusCode: StatusCodes.Status409Conflict);

        var dispatch = await scheduler.DispatchTranslationRunAsync(ct);
        if (dispatch.Accepted || dispatch.AlreadyRunning)
            return Results.Ok(new
            {
                accepted = dispatch.Accepted,
                alreadyRunning = dispatch.AlreadyRunning,
                requestId = dispatch.RequestId,
            });
        return Results.Json(new { code = dispatch.Code, reason = dispatch.Reason },
            statusCode: dispatch.StatusCode);
    }

    // The worker ledger is reported as stored. A status outside the frozen set is reported as failed instead of being
    // silently relabelled, and channel rows that cannot be read are dropped rather than invented.
    private static object? RunDto(TranslationAutomationRun? run)
    {
        if (run is null) return null;
        var status = run.Status is "running" or "completed" or "partial" or "failed" ? run.Status : "failed";
        var channels = new List<object>();
        try
        {
            using var document = JsonDocument.Parse(run.ChannelsJson);
            if (document.RootElement.ValueKind == JsonValueKind.Array)
            {
                foreach (var entry in document.RootElement.EnumerateArray())
                {
                    if (entry.ValueKind != JsonValueKind.Object) continue;
                    if (!entry.TryGetProperty("channel", out var channel) ||
                        channel.ValueKind != JsonValueKind.String) continue;
                    var model = entry.TryGetProperty("model", out var rawModel) &&
                                rawModel.ValueKind == JsonValueKind.String
                        ? rawModel.GetString()
                        : null;
                    var translated = entry.TryGetProperty("translated", out var rawTranslated) &&
                                     rawTranslated.TryGetInt32(out var translatedValue) ? translatedValue : 0;
                    var failed = entry.TryGetProperty("failed", out var rawFailed) &&
                                 rawFailed.TryGetInt32(out var failedValue) ? failedValue : 0;
                    var errorCode = entry.TryGetProperty("errorCode", out var rawError) &&
                                    rawError.ValueKind == JsonValueKind.String
                        ? rawError.GetString()
                        : null;
                    channels.Add(new
                    {
                        channel = channel.GetString() ?? "",
                        model,
                        translated,
                        failed,
                        errorCode,
                    });
                }
            }
        }
        catch (JsonException) { channels.Clear(); }

        return new
        {
            startedAt = run.StartedAt,
            finishedAt = run.FinishedAt,
            status,
            translated = run.Translated,
            failed = run.Failed,
            channels = channels.ToArray(),
        };
    }

    private static IResult Unavailable(string code, string reason) =>
        Results.Json(new { code, reason }, statusCode: StatusCodes.Status503ServiceUnavailable);
}
