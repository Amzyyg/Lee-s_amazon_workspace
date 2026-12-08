using System.Globalization;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

// B3: GET /api/collection/health  (read-only evidence report)
//
// This endpoint reports PUBLISHED-EVIDENCE status per SCOPE and per TASK. It never calls /api/collection/status, never
// runs the old reconcile path and never contacts Qinglong on its own initiative. Two read-only evidence layers plus one
// optional metadata enrichment are used:
//
//   source 'erp' -> the 0034 metadata view mart.collection_health_interface: every catalog interface with the LATEST
//                   attempt of each exact (source_account, scope_key) - any status - the current publish pointer and the
//                   projection state of that batch. A latest attempt that failed or is still running is therefore
//                   visible, and no history is pulled into memory.
//   source 'mcp' -> the published evidence (mart.market_traffic_publication, mart.top100_snapshot,
//                   mart.keyword_rank_daily, mart.competitor_snapshot_daily), the latest recorded attempt per
//                   PROJECT+SITE+MODULE from ops.refresh_request, and the CURRENT watchlist expectation of the keyword
//                   and competitor monitors from their own configuration (counts/booleans only). SELECT-only metadata on
//                   the already authorised operations connection: no credential, no message body, no payload, no write.
//   scheduler    -> read-only Qinglong cron list plus the newest instance of every task (see CollectionScheduler).
//
// Binding rules (why a row is green, partial, failed or unknown):
//   * ERP: the newest attempt of one scope is compared with the START of the newest instance of the task(s) that own
//     that interface. A batch that started before that run belongs to an earlier run and never condemns today's clean
//     task, while a long-ago failure cannot be hidden behind an unrelated publication. If the run produced no new
//     batch (an already-published scope is skipped) the data verdict is UNKNOWN, not failed.
//   * ERP green requires the latest batch to be published AND the current pointer, with no recorded projection
//     warning, a projected row count (when a projection exists) equal to the batch row count and a recorded row count.
//     A complete but EMPTY publication (row count 0) is a success: the raw publisher only publishes a complete
//     pagination. A NULL row count is unknown, never assumed empty. A dataset without a projection record is not read
//     as a failed projection.
//   * MCP top100/market traffic keep their exact request/pointer correspondence rules. Keyword and competitor are
//     judged by the collector's own completion state plus its CURRENT expectation: the collector marks a request
//     completed only after its expected pairs/ASINs are done, so completion with a non-empty expectation and freshly
//     collected content is a success, and completion with an empty expectation (nothing enabled) is a complete empty
//     success. A request that failed/stopped stays visible per scope.
//   * Scheduler task outcome is derived ONLY from the latest instance (settled + integer exit code). Exit code 0 is a
//     successful process, never proof of a complete data window; task `state` and row `dataState` are reported
//     separately.
//
// No expected set, refresh cadence, staleness or Qinglong task count is invented. Unconfigured interfaces are excluded
// from active-collection claims; never-run configured interfaces remain unknown rows with an explicit reason.
public static class CollectionHealthQueries
{
    public const string BusinessTimeZone = OperationsCatalog.BusinessTimeZone;

    public sealed record Summary(long? TaskCount, int InterfaceCount, int Succeeded, int Running, int Partial,
        int Failed, int Stale, int Unknown, int Paused);

    public sealed record Row(string Key, string Source, string InterfaceId, string Label, string? Dataset,
        long? TaskCount, string State, string? LastRunAt, string? LastSuccessAt, string? DataThrough, string? Reason);

    public sealed record Response(string CheckedAt, string BusinessDate, string BusinessTimeZone, Summary Summary,
        Row[] Rows, SchedulerBlock Scheduler);

    // One published-evidence fact WITH its scope identity. ProjectId/SiteCode are empty only for the ERP evidence,
    // which the reader sees per interface_code only. ProviderId/RequestId stay null when the view does not expose
    // them (that limitation is reported, never guessed). ProjectionWarnings/ProjectionMismatch only ever come from a
    // batch that really has a projection record. Complete/ProductCount/ExpectedCount are the source's own
    // completeness evidence (Top100), otherwise null.
    public sealed record Evidence(string Source, string InterfaceId, string Label, string? Dataset,
        string ProjectId, string SiteCode, string? ProviderId, string? RequestId, DateTimeOffset? PublishedAt,
        DateOnly? DataThrough, long RowCount, int ProjectionWarnings, int ProjectionMismatch, bool? Complete,
        long? ProductCount, long? ExpectedCount);

    // The five published-evidence result sets, kept as rows so the mapping is offline-checkable.
    public sealed record SourceRows(IReadOnlyList<Dictionary<string, object?>> Coverage,
        IReadOnlyList<Dictionary<string, object?>> MarketTraffic, IReadOnlyList<Dictionary<string, object?>> Top100,
        IReadOnlyList<Dictionary<string, object?>> Keyword, IReadOnlyList<Dictionary<string, object?>> Competitor);

    // One row of mart.collection_health_interface (0034): catalog identity + the LATEST attempt of one exact
    // (interface, source_account, scope_key), the current publish pointer and the projection state of that batch.
    // This is real attempt evidence - including failed/running/captured and never-published attempts. Null fields mean
    // "no such attempt/pointer/projection".
    public sealed record ErpScopeEvidence(string InterfaceCode, string? InterfaceName, string? Dataset,
        string? UpdatePolicy, string? SourceAccount, string? ScopeKey, string? MarketId, DateOnly? BusinessDate,
        string? LatestStatus, DateTimeOffset? LatestStartedAt, DateTimeOffset? LatestFinishedAt, long? LatestRowCount,
        string? LatestErrorCode, DateTimeOffset? PublishedAt, bool LatestIsPublished, DateTimeOffset? ProjectedAt,
        long? ProjectedRowCount, int? ProjectionWarningCount);

    // The additive scheduler block. `readable=false` means the scheduler evidence could not be obtained, so taskCount is
    // null and no row is inferred from it (never "all green").
    public sealed record SchedulerBlock(bool Readable, string? CheckedAt, string? Source, string? Reason,
        long? TaskCount, int UnmappedInterfaces, string? Timezone, IReadOnlyList<SchedulerTaskView> Tasks,
        IReadOnlyList<SchedulerInstanceView> Instances);

    // One scheduler task of the additive block. `state` is the TASK OUTCOME of the latest instance only
    // (succeeded|failed|running|paused|unknown). `dataState` is the publication verdict of the interface that task
    // collects (the same enum as a health row), or null when the task owns no health row. `interfaceIds` is always an
    // array, `interfaceId` is its single health-row identity (or null).
    public sealed record SchedulerTaskView(string TaskId, string? Name, string Command, string Kind,
        string? InterfaceId, IReadOnlyList<string> InterfaceIds, string? Module, string Schedule, string ScheduleKind,
        bool? Disabled, int? Status, string State, string? DataState, string? InstancePhase, bool InstanceSettled,
        long? ExitCode, DateTimeOffset? StartedAt, DateTimeOffset? FinishedAt, string? Reason, string? Problem);

    public sealed record SchedulerInstanceView(string TaskId, long? InstanceId, string State,
        DateTimeOffset? StartedAt, DateTimeOffset? FinishedAt, long? ExitCode);

    // One (project+site) verdict of one MCP module. AttemptEnd is the recorded attempt's own time; the publication
    // time is carried separately and only when it was shown to correspond to that scope's current attempt.
    public sealed record ScopeState(string ProjectId, string SiteCode, string Module, string State, string? RequestId,
        string? ProviderId, DateTimeOffset? AttemptEnd, DateTimeOffset? CorrespondedPublicationAt,
        DateOnly? DataThrough, string Note);

    public sealed record McpModuleDef(string Module, string InterfaceId, string Label);

    // The four MCP collection contents this installation really collects, in the order the rows are emitted.
    public static readonly McpModuleDef[] McpModules =
    [
        new(MarketTrafficModule, "market_traffic_publication", "市场流量（MCP 已发布周数据）"),
        new(Top100Module, "top100_snapshot", "Top100 榜单快照"),
        new(KeywordMonitoringModule, "keyword_rank_daily", "关键词排名监控"),
        new(CompetitorMonitoringModule, "competitor_snapshot_daily", "竞品监控快照"),
    ];

    public static readonly string[] AttemptModuleKeys =
        [.. McpModules.Select(module => module.Module)];

    private const string MarketTrafficModule = "marketTraffic";
    private const string Top100Module = "top100";
    private const string KeywordMonitoringModule = "keywordMonitoring";
    private const string CompetitorMonitoringModule = "competitorMonitoring";

    // Aggregation priority, lowest to highest: any scope above 'succeeded' keeps the module from being green.
    private static readonly string[] StatePriority =
        ["succeeded", "unknown", "running", "paused", "partial", "failed"];

    public static void MapCollectionHealthQueries(this WebApplication app) =>
        app.MapGet("/api/collection/health", Health);

    private static async Task<IResult> Health(WorkbenchDbContext db, OperationsStore store,
        CollectionScheduler scheduler, CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        var businessDate = OperationsCatalog.BusinessDate(now);
        SourceRows rows;
        IReadOnlyList<ErpScopeEvidence> erpView;
        try
        {
            rows = await ReadPublishedAsync(db, ct);
        }
        catch (Exception error) when (error is Npgsql.NpgsqlException or TimeoutException or InvalidOperationException)
        {
            // An unreadable evidence layer must never look like an all-green or an empty collection. The exception
            // type is enough for an operator; a raw message can carry connection or SQL detail, so it is not exposed.
            var reason = "只读发布证据视图不可读（" + error.GetType().Name + "）。请核对只读连接与已发布的视图。";
            return Results.Json(new { title = "collectionEvidenceUnavailable", unavailableReason = reason, detail = reason },
                statusCode: StatusCodes.Status503ServiceUnavailable);
        }
        // The 0034 metadata view is the ONLY place the reader can see failed/running/captured attempts. A missing view
        // is a real deployment gap and is reported as such instead of silently degrading to publication-only evidence.
        try
        {
            erpView = await ReadErpViewAsync(db, ct);
        }
        catch (Exception error) when (error is Npgsql.NpgsqlException or TimeoutException or InvalidOperationException)
        {
            var reason = "采集健康视图 mart.collection_health_interface 不可读（" + error.GetType().Name
                + "）：ERP 采集尝试状态无法判定。请核对迁移 0034 是否已应用以及只读连接权限。";
            return Results.Json(new { title = "collectionHealthViewUnavailable", unavailableReason = reason, detail = reason },
                statusCode: StatusCodes.Status503ServiceUnavailable);
        }

        // The attempt metadata and the watchlist expectation are enrichments, never preconditions: without them the
        // affected MCP scopes stay unknown instead of being called green.
        IReadOnlyList<CollectionAttemptRecord> attempts = [];
        string? attemptsProblem = null;
        try
        {
            attempts = await store.LatestCollectionAttemptsAsync(AttemptModuleKeys, ct);
        }
        catch (OperationsStore.StoreUnavailableException error)
        {
            attemptsProblem = "采集尝试记录暂不可读：" + error.SafeMessage;
        }
        IReadOnlyList<ScopeExpectation> expectations = [];
        string? expectationsProblem = null;
        try
        {
            expectations = await store.CollectionExpectationsAsync(ct);
        }
        catch (OperationsStore.StoreUnavailableException error)
        {
            expectationsProblem = "监控配置暂不可读：" + error.SafeMessage;
        }

        // Read-only scheduler facts (no dispatch, no cron change): used for the task table and to bind each interface's
        // data verdict to its newest run. Unavailable scheduler evidence is reported, never treated as healthy.
        CollectionScheduler.SchedulerHealthSnapshot? snapshot = null;
        string? schedulerProblem = null;
        try
        {
            snapshot = await scheduler.ReadHealthSnapshotAsync(null, ct);
            if (snapshot.BlockCode is not null) schedulerProblem = snapshot.Reason ?? snapshot.BlockCode;
        }
        catch (Exception error) when (error is CollectionScheduler.QinglongException or HttpRequestException
                                          or TaskCanceledException)
        {
            schedulerProblem = "调度器快照不可读：" + error.GetType().Name;
        }

        return Results.Ok(Build(now, businessDate, EvidenceFrom(rows), attempts, attemptsProblem, erpView, snapshot,
            schedulerProblem, expectations, expectationsProblem));
    }

    private static async Task<IReadOnlyList<ErpScopeEvidence>> ReadErpViewAsync(WorkbenchDbContext db, CancellationToken ct)
    {
        var rows = await Rows(db, ErpViewSql, null, ct);
        return rows.Select(row => new ErpScopeEvidence(
            row.S("interface_code") ?? "", row.S("interface_name"), row.S("dataset"), row.S("update_policy"),
            row.S("source_account"), row.S("scope_key"), row.S("market_id"), AsDay(Raw(row, "business_date")),
            row.S("latest_status"), AsMoment(Raw(row, "latest_started_at")), AsMoment(Raw(row, "latest_finished_at")),
            NullableLong(Raw(row, "latest_row_count")), row.S("latest_error_code"),
            AsMoment(Raw(row, "published_at")),
            Raw(row, "latest_is_published") is bool published && published,
            AsMoment(Raw(row, "projected_at")), NullableLong(Raw(row, "projected_row_count")),
            Raw(row, "projection_warning_count") is null ? null : (int)NullableLong(Raw(row, "projection_warning_count"))!.Value))
            .Where(item => item.InterfaceCode.Length > 0).ToArray();
    }

    private static async Task<SourceRows> ReadPublishedAsync(WorkbenchDbContext db, CancellationToken ct) =>
        new(await Rows(db, CoverageSql, null, ct),
            await Rows(db, MarketTrafficSql, null, ct),
            await Rows(db, Top100Sql, null, ct),
            await Rows(db, KeywordSql, null, ct),
            await Rows(db, CompetitorSql, null, ct));

    // ---------------------------------------------------------------- published evidence read

    // Fixed statements, public so the offline check can prove that collection health reads published mart views and the
    // attempt table only: no raw/core table at query time, no reconcile path and no Qinglong call is involved.
    // coverage is pointer-bounded (raw.current_batch), the market-traffic pointer has one row per scope+provider,
    // Top100 keeps one row per exact config/source/rank identity and the two snapshot sources are aggregated per
    // scope in SQL, so no statement pulls history into memory.
    public const string CoverageSql =
        "SELECT interface_code, interface_name, dataset, published_at, business_date, row_count, projected_at," +
        " projected_rows, warnings::text AS warnings FROM mart.reporting_coverage";
    public const string MarketTrafficSql =
        "SELECT project_id, site_code, provider_id, latest_period_to, week_count, updated_at" +
        " FROM mart.market_traffic_publication";
    // 0034 metadata view: the latest attempt per scope (any status), the current pointer and the projection of that
    // batch. Pointer-bounded and status-complete, so no history is pulled into memory and a newer failure stays visible.
    public const string ErpViewSql =
        "SELECT interface_code, interface_name, dataset, update_policy, source_account, scope_key, market_id," +
        " business_date, latest_batch_id, latest_status, latest_started_at, latest_finished_at, latest_row_count," +
        " latest_error_code, published_batch_id, published_at, latest_is_published, projected_at, projected_row_count," +
        " projection_warning_count FROM mart.collection_health_interface";
    public const string Top100Sql =
        "SELECT DISTINCT ON (project_id, site_code, provider_id, config_id, rank_kind, category_node_id)" +
        " project_id, site_code, provider_id, request_id, business_date, published_at, completeness, product_count," +
        " expected_count" +
        " FROM mart.top100_snapshot" +
        " ORDER BY project_id, site_code, provider_id, config_id, rank_kind, category_node_id," +
        " published_at DESC NULLS LAST, snapshot_id DESC";
    // The keyword and competitor views expose no request_id, so their rows cannot be linked to one attempt; the
    // collected_at maximum per scope is all that can honestly be compared. The row count is aggregated in SQL.
    public const string KeywordSql =
        "SELECT project_id, site_code, count(*)::bigint AS evidence_rows, max(source_date) AS data_through," +
        " max(collected_at) AS collected_at FROM mart.keyword_rank_daily GROUP BY project_id, site_code";
    public const string CompetitorSql =
        "SELECT project_id, site_code, count(*)::bigint AS evidence_rows, max(business_date) AS data_through," +
        " max(collected_at) AS collected_at FROM mart.competitor_snapshot_daily GROUP BY project_id, site_code";
    public static readonly string[] EvidenceStatements = [CoverageSql, MarketTrafficSql, Top100Sql, KeywordSql, CompetitorSql];

    // ---------------------------------------------------------------- exact value mapping

    // Npgsql returns a `date` as DateOnly and a `timestamptz` as DateTime (UTC kind) or DateTimeOffset depending on
    // how it is read, so the mapping is explicit per shape instead of a blind Convert.ToDateTime.
    public static DateOnly? AsDay(object? value) => value switch
    {
        DateOnly day => day,
        DateTime moment => DateOnly.FromDateTime(moment),
        DateTimeOffset offset => DateOnly.FromDateTime(offset.UtcDateTime),
        _ => null,
    };

    public static DateTimeOffset? AsMoment(object? value) => value switch
    {
        DateTimeOffset offset => offset.ToUniversalTime(),
        DateTime moment => new DateTimeOffset(DateTime.SpecifyKind(moment, DateTimeKind.Utc)),
        _ => null,
    };

    private static object? Raw(Dictionary<string, object?> row, string field) =>
        row.TryGetValue(field, out var value) ? value : null;

    private static long Long(object? value) =>
        value is null ? 0L : Convert.ToInt64(value, CultureInfo.InvariantCulture);

    private static long? NullableLong(object? value) =>
        value is null ? null : Convert.ToInt64(value, CultureInfo.InvariantCulture);

    private static DateTimeOffset? LatestMoment(IEnumerable<Dictionary<string, object?>> rows, string field)
    {
        DateTimeOffset? latest = null;
        foreach (var row in rows)
            if (AsMoment(Raw(row, field)) is { } stamp && (latest is null || stamp > latest)) latest = stamp;
        return latest;
    }

    private static DateOnly? LatestDay(IEnumerable<Dictionary<string, object?>> rows, string field)
    {
        DateOnly? latest = null;
        foreach (var row in rows)
            if (AsDay(Raw(row, field)) is { } day && (latest is null || day > latest)) latest = day;
        return latest;
    }

    private static DateTimeOffset? MaxMoment(IEnumerable<Evidence> items, Func<Evidence, DateTimeOffset?> select)
    {
        DateTimeOffset? latest = null;
        foreach (var item in items)
            if (select(item) is { } stamp && (latest is null || stamp > latest)) latest = stamp;
        return latest;
    }

    private static DateOnly? MaxDay(IEnumerable<Evidence> items, Func<Evidence, DateOnly?> select)
    {
        DateOnly? latest = null;
        foreach (var item in items)
            if (select(item) is { } day && (latest is null || day > latest)) latest = day;
        return latest;
    }

    // Pure and offline-checkable: builds the published-evidence facts from the raw result sets, keeping the scope.
    public static List<Evidence> EvidenceFrom(SourceRows rows)
    {
        var evidence = new List<Evidence>();
        foreach (var group in rows.Coverage.GroupBy(row => row.S("interface_code") ?? "", StringComparer.Ordinal))
        {
            if (group.Key.Length == 0) continue;
            var first = group.First();
            // A projection record exists only for a projected dataset, so a null projected_at proves nothing about a
            // dataset that was never projected. Only a RECORDED mismatch (projected_at present but the projected row
            // count differs from the batch row count) or a RECORDED warning is treated as a defect.
            var projectedMismatch = group.Count(row =>
            {
                var projectedRows = Raw(row, "projected_rows");
                var rowCount = Raw(row, "row_count");
                return AsMoment(Raw(row, "projected_at")) is not null && projectedRows is not null && rowCount is not null &&
                       Convert.ToInt64(projectedRows, CultureInfo.InvariantCulture) !=
                       Convert.ToInt64(rowCount, CultureInfo.InvariantCulture);
            });
            // warnings stays '{}' when empty, so a longer text is a recorded warning for that published batch.
            var warnings = group.Count(row => row.S("warnings") is { Length: > 2 });
            evidence.Add(new Evidence("erp", group.Key, first.S("interface_name") ?? group.Key, first.S("dataset"),
                "", "", null, null, LatestMoment(group, "published_at"), LatestDay(group, "business_date"),
                group.Sum(row => Long(Raw(row, "row_count"))), warnings, projectedMismatch, null, null, null));
        }

        // One fact per scope+provider: the market-traffic pointer row is already per (project, site, provider).
        foreach (var group in rows.MarketTraffic.GroupBy(row =>
                     (Project: row.S("project_id") ?? "", Site: row.S("site_code") ?? "", Provider: row.S("provider_id"))))
        {
            if (group.Key.Project.Length == 0 || group.Key.Site.Length == 0) continue;
            evidence.Add(new Evidence("mcp", "market_traffic_publication", "市场流量（MCP 已发布周数据）",
                MarketTrafficModule, group.Key.Project, group.Key.Site, group.Key.Provider, null,
                LatestMoment(group, "updated_at"), LatestDay(group, "latest_period_to"),
                group.Sum(row => Long(Raw(row, "week_count"))), 0, 0, null, null, null));
        }

        // One fact per exact Top100 snapshot identity: the request_id is what links a snapshot to one attempt.
        foreach (var row in rows.Top100)
        {
            var project = row.S("project_id") ?? "";
            var site = row.S("site_code") ?? "";
            if (project.Length == 0 || site.Length == 0) continue;
            var productCount = NullableLong(Raw(row, "product_count"));
            evidence.Add(new Evidence("mcp", "top100_snapshot", "Top100 榜单快照", Top100Module, project, site,
                row.S("provider_id"), row.S("request_id"), AsMoment(Raw(row, "published_at")),
                AsDay(Raw(row, "business_date")), productCount ?? 0L, 0, 0,
                string.Equals(row.S("completeness"), "complete", StringComparison.Ordinal), productCount,
                NullableLong(Raw(row, "expected_count"))));
        }

        foreach (var row in rows.Keyword)
        {
            var project = row.S("project_id") ?? "";
            var site = row.S("site_code") ?? "";
            if (project.Length == 0 || site.Length == 0) continue;
            evidence.Add(new Evidence("mcp", "keyword_rank_daily", "关键词排名监控", KeywordMonitoringModule, project,
                site, null, null, AsMoment(Raw(row, "collected_at")), AsDay(Raw(row, "data_through")),
                Long(Raw(row, "evidence_rows")), 0, 0, null, null, null));
        }

        foreach (var row in rows.Competitor)
        {
            var project = row.S("project_id") ?? "";
            var site = row.S("site_code") ?? "";
            if (project.Length == 0 || site.Length == 0) continue;
            evidence.Add(new Evidence("mcp", "competitor_snapshot_daily", "竞品监控快照", CompetitorMonitoringModule,
                project, site, null, null, AsMoment(Raw(row, "collected_at")), AsDay(Raw(row, "data_through")),
                Long(Raw(row, "evidence_rows")), 0, 0, null, null, null));
        }

        return evidence;
    }

    // ---------------------------------------------------------------- state derivation (pure)

    // One interface's newest run: the start of the newest instance of its tasks and the authoritative task. A task with
    // no recorded instance yields no start, so its scopes can only be judged as unknown (or running).
    public sealed record TaskWindow(DateTimeOffset? Start, DateTimeOffset? End, CollectionHealthScheduler.MappedTask? Primary);

    // Pure and offline-checkable: no database, Qinglong or provider is touched. `erpView` is the 0034 metadata evidence
    // (null keeps the publication-only fallback); `scheduler` is the read-only scheduler snapshot. Scheduler evidence can
    // make a row worse or transient, it can never make a row green. `expectations` is the current watchlist expectation
    // of the monitored MCP modules (null/empty plus a problem string means it could not be read).
    public static Response Build(DateTimeOffset now, DateOnly businessDate, IReadOnlyList<Evidence> evidence,
        IReadOnlyList<CollectionAttemptRecord> attempts, string? attemptsProblem = null,
        IReadOnlyList<ErpScopeEvidence>? erpView = null,
        CollectionScheduler.SchedulerHealthSnapshot? scheduler = null, string? schedulerProblem = null,
        IReadOnlyList<ScopeExpectation>? expectations = null, string? expectationsProblem = null)
    {
        var readable = scheduler is { BlockCode: null };
        var mapped = readable
            ? scheduler!.Tasks.Select(CollectionHealthScheduler.Map).ToArray()
            : Array.Empty<CollectionHealthScheduler.MappedTask>();
        // The publication verdict of each interface BEFORE the scheduler verdict is applied, so a task's dataState stays
        // the data verdict even when the task itself failed.
        var dataStates = new Dictionary<string, string>(StringComparer.Ordinal);

        var erpRows = erpView is null
            ? ErpRowsFromEvidence(evidence, dataStates)
            : ErpRowsFromView(erpView, mapped, readable, dataStates);

        // MCP: one row per module/interface, aggregating EVERY visible project+site scope of that module.
        var mcpRows = new List<Row>();
        foreach (var module in McpModules)
        {
            var scopes = McpScopes(module, evidence, attempts, attemptsProblem, expectations, expectationsProblem);
            if (scopes.Count == 0) continue;
            var state = WorstState(scopes);
            var attemptEnd = MaxOf(scopes.Select(scope => scope.AttemptEnd));
            var corresponded = MaxOf(scopes.Select(scope => scope.CorrespondedPublicationAt));
            var dataThrough = MaxDay(scopes.Select(scope => scope.DataThrough));
            dataStates[module.InterfaceId] = state;
            mcpRows.Add(new Row("mcp:" + module.InterfaceId, "mcp", module.InterfaceId, module.Label, module.Module, null,
                state, attemptEnd is null ? null : Moment(attemptEnd.Value),
                corresponded is null ? null : Moment(corresponded.Value),
                dataThrough?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), McpReason(scopes)));
        }

        // Every mapped collector that no evidence row covers is emitted as an unknown row, so a configured task that
        // never published is still visible. Declared fixed-window capabilities, projection and translation tasks have
        // no health interface at all, so they stay in the scheduler block only.
        var covered = erpRows.Concat(mcpRows).Select(row => row.InterfaceId).ToHashSet(StringComparer.Ordinal);
        foreach (var task in mapped
                     .Where(task => task.InterfaceId is { Length: > 0 } id &&
                                    !id.StartsWith("fixedWindow:", StringComparison.Ordinal))
                     .GroupBy(task => task.InterfaceId!, StringComparer.Ordinal))
        {
            if (!covered.Add(task.Key)) continue;
            var first = task.First();
            var definition = McpModules.FirstOrDefault(module => module.InterfaceId == task.Key);
            var consumer = OperationsCatalog.Consumers.FirstOrDefault(item => item.InterfaceId == task.Key);
            var source = definition is not null ||
                         (first.Module is not null && McpModules.Any(module => module.Module == first.Module))
                ? "mcp"
                : "erp";
            dataStates[task.Key] = "unknown";
            erpRows.Add(new Row((source == "erp" ? "erp:" : "mcp:") + task.Key, source, task.Key,
                definition?.Label ?? consumer?.Label ?? first.Name ?? task.Key, definition?.Module ?? first.Module,
                null, "unknown", null, null, null,
                "调度器中有该采集任务，但没有可见的数据库发布证据或采集尝试记录；不判定为成功。"));
        }

        var rows = erpRows.Concat(mcpRows).Select(row => ApplyScheduler(row, mapped, readable)).ToList();
        rows = rows.OrderBy(row => row.Source == "erp" ? 0 : 1)
            .ThenBy(row => row.InterfaceId, StringComparer.Ordinal).ToList();
        var block = SchedulerBlockOf(scheduler, schedulerProblem, dataStates);
        // Actual mapping only: the block's own distinct task count, and null (never "no tasks") when unreadable. Tasks
        // that own no health interface (fixed window, projection, translation, unknown one-shots) are counted here.
        var taskCount = readable ? (long?)CollectionHealthScheduler.Counts(mapped).TaskCount : null;
        return new Response(
            Moment(now), businessDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), BusinessTimeZone,
            new Summary(taskCount, rows.Count,
                rows.Count(row => row.State == "succeeded"), rows.Count(row => row.State == "running"),
                rows.Count(row => row.State == "partial"), rows.Count(row => row.State == "failed"),
                rows.Count(row => row.State == "stale"), rows.Count(row => row.State == "unknown"),
                rows.Count(row => row.State == "paused")),
            rows.ToArray(), block);
    }

    // ---------------------------------------------------------------- scheduler mapping & ERP view rows

    // The additive scheduler block. `readable=false` means the scheduler evidence could not be obtained: the task
    // count stays null and no row is inferred from it. Every task the scheduler really returned is listed with its own
    // outcome, its schedule facts and the latest instance, so a collector that never published is still visible and the
    // UI can show a real task table instead of one huge interface rollup.
    private static SchedulerBlock SchedulerBlockOf(CollectionScheduler.SchedulerHealthSnapshot? snapshot,
        string? schedulerProblem, IReadOnlyDictionary<string, string> dataStates)
    {
        if (snapshot is not { BlockCode: null })
        {
            var unavailable = schedulerProblem ?? snapshot?.Reason ?? "调度器快照不可读。";
            return new SchedulerBlock(false, snapshot?.CheckedAt, null, unavailable, null, 0, snapshot?.Timezone, [], []);
        }
        var mapped = snapshot.Tasks.Select(CollectionHealthScheduler.Map).ToArray();
        var (count, unmapped) = CollectionHealthScheduler.Counts(mapped);
        var tasks = mapped.Select(task =>
        {
            var state = CollectionHealthScheduler.TaskState(task, out var reason);
            var dataState = task.InterfaceId is { Length: > 0 } id && dataStates.TryGetValue(id, out var verdict)
                ? verdict
                : null;
            return new SchedulerTaskView(task.TaskId, task.Name, task.Command, task.Kind, task.InterfaceId,
                task.InterfaceIds, task.Module, task.Source.Schedule ?? "",
                CollectionHealthScheduler.ScheduleKind(task.Source.Schedule), task.Disabled, task.Status, state,
                dataState, task.Source.InstancePhase, task.Source.Settled, task.Source.ExitCode,
                task.Source.StartedAt, task.Source.FinishedAt, reason, task.Source.Problem);
        }).ToArray();
        var instances = mapped.Where(task => task.Source.InstanceId is not null)
            .Select(task => new SchedulerInstanceView(task.TaskId, task.Source.InstanceId, InstanceState(task.Source),
                task.Source.StartedAt, task.Source.FinishedAt, task.Source.ExitCode)).ToArray();
        // The count is real: tasks that own no health interface (translation, projection, fixed-window, other one-shots)
        // produce no data-verdict row. The wording must not imply those tasks are unrecognised or broken - the shape of the
        // block is unchanged, only the misleading explanation is corrected.
        var problem = unmapped == 0
            ? null
            : $"{unmapped} 个调度任务没有对应的数据判定行（翻译、投影、固定窗口等任务不计入接口行，"
              + "表示这些任务本身没有接口级数据判定，不代表任务异常或无法识别）。";
        return new SchedulerBlock(true, snapshot.CheckedAt, "qinglong", problem, count, unmapped,
            snapshot.Timezone, tasks, instances);
    }

    private static string InstanceState(CollectionScheduler.SchedulerHealthTask task) =>
        !task.Settled ? "running"
        : task.ExitCode is null ? "unknown"
        : task.ExitCode == 0 ? "success" : "failed";

    // Apply the scheduler verdict to one row. A settled non-zero exit is a failure, a live instance is running, an
    // all-disabled set without usable database evidence is paused. Exit code 0 returns the database verdict unchanged,
    // because "the process ended" is not "the source published a complete window".
    private static Row ApplyScheduler(Row row, IReadOnlyList<CollectionHealthScheduler.MappedTask> mapped,
        bool readable)
    {
        if (!readable) return row;
        var tasks = mapped.Where(task =>
                string.Equals(task.InterfaceId, row.InterfaceId, StringComparison.Ordinal) ||
                (row.Source == "mcp" && row.Dataset is { Length: > 0 } module &&
                 string.Equals(task.Module, module, StringComparison.Ordinal)))
            .ToArray();
        var count = tasks.Select(task => task.TaskId).Distinct(StringComparer.Ordinal).Count();
        var state = CollectionHealthScheduler.Verdict(row.State, tasks, out var schedulerReason);
        var reason = schedulerReason is null
            ? row.Reason
            : row.Reason is null ? schedulerReason : row.Reason + " " + schedulerReason;
        return row with { State = state, Reason = reason, TaskCount = count };
    }

    // Publication-only fallback (used when the 0034 view is not present): the reader sees the published pointer per
    // interface only, so the honest state is unknown, or partial for a recorded projection defect.
    private static List<Row> ErpRowsFromEvidence(IReadOnlyList<Evidence> evidence,
        Dictionary<string, string> dataStates)
    {
        var rows = new List<Row>();
        foreach (var group in evidence.Where(item => item.Source == "erp")
                     .GroupBy(item => item.InterfaceId, StringComparer.Ordinal))
        {
            var items = group.ToArray();
            var published = MaxMoment(items, item => item.PublishedAt);
            var dataThrough = MaxDay(items, item => item.DataThrough);
            var state = ErpState(items, published, out var reason);
            dataStates[group.Key] = state;
            rows.Add(new Row("erp:" + group.Key, "erp", group.Key, items[0].Label, items[0].Dataset, null, state,
                null, published is null ? null : Moment(published.Value),
                dataThrough?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), reason));
        }
        return rows;
    }

    // 0034 view rows: one row per catalog interface, evaluated per exact account/scope against the newest run of the
    // tasks that own that interface. An interface without a configured task is not part of the active collection: it is
    // skipped unless a batch is running right now (or, when the scheduler itself is unreadable, unless it has any batch
    // evidence - then the latest attempt is reported without a run binding and the reason says so).
    private static List<Row> ErpRowsFromView(IReadOnlyList<ErpScopeEvidence> view,
        IReadOnlyList<CollectionHealthScheduler.MappedTask> mapped, bool schedulerReadable,
        Dictionary<string, string> dataStates)
    {
        var tasksByInterface = mapped.Where(task => task.InterfaceId is { Length: > 0 })
            .GroupBy(task => task.InterfaceId!, StringComparer.Ordinal)
            .ToDictionary(group => group.Key, group => group.ToArray(), StringComparer.Ordinal);
        var rows = new List<Row>();
        foreach (var group in view.GroupBy(item => item.InterfaceCode, StringComparer.Ordinal))
        {
            if (group.Key.Length == 0) continue;
            var scopes = group.ToArray();
            var tasks = tasksByInterface.TryGetValue(group.Key, out var found)
                ? found
                : Array.Empty<CollectionHealthScheduler.MappedTask>();
            var known = scopes.Where(scope => scope.LatestStatus is { Length: > 0 }).ToArray();
            var running = known.Any(scope => scope.LatestStatus == "running");
            // Unconfigured interface while the scheduler is readable: not part of the active collection. A live batch and
            // the degraded (scheduler-unreadable) mode stay visible, with the reason saying the attempt is unbound.
            if (tasks.Length == 0 && !running && schedulerReadable) continue;
            var window = tasks.Length == 0 ? new TaskWindow(null, null, null) : WindowOf(tasks);
            var (state, reason) = ErpInterfaceVerdict(scopes, window, tasks, schedulerReadable);
            dataStates[group.Key] = state;
            var lastRun = tasks.Length > 0
                ? MaxOf(tasks.Select(task => task.Source.FinishedAt ?? task.Source.StartedAt))
                : MaxOf(known.Select(scope => scope.LatestFinishedAt ?? scope.LatestStartedAt));
            var lastSuccess = MaxOf(known.Where(scope => scope.LatestIsPublished).Select(scope => scope.PublishedAt));
            var dataThrough = MaxDay(known.Where(scope => scope.LatestIsPublished).Select(scope => scope.BusinessDate))
                              ?? MaxDay(known.Select(scope => scope.BusinessDate));
            rows.Add(new Row("erp:" + group.Key, "erp", group.Key, scopes[0].InterfaceName ?? group.Key,
                scopes[0].Dataset, null, state,
                lastRun is null ? null : Moment(lastRun.Value),
                lastSuccess is null ? null : Moment(lastSuccess.Value),
                dataThrough?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), reason));
        }
        return rows;
    }

    private static TaskWindow WindowOf(IReadOnlyList<CollectionHealthScheduler.MappedTask> tasks)
    {
        var starts = tasks.Select(task => task.Source.StartedAt).Where(value => value is not null)
            .Select(value => value!.Value).ToArray();
        var ends = tasks.Select(task => task.Source.FinishedAt).Where(value => value is not null)
            .Select(value => value!.Value).ToArray();
        return new TaskWindow(starts.Length == 0 ? null : starts.Min(), ends.Length == 0 ? null : ends.Max(),
            CollectionHealthScheduler.Primary(tasks));
    }

    // One interface against its newest run. Scopes whose newest attempt started before that run are history and are
    // never counted; a run that produced no new batch (an already-published scope skipped by the collector) is unknown,
    // not failed. Without scheduler evidence the newest attempts are reported unbound, and the reason says so.
    private static (string State, string Reason) ErpInterfaceVerdict(ErpScopeEvidence[] scopes, TaskWindow window,
        IReadOnlyList<CollectionHealthScheduler.MappedTask> tasks, bool schedulerReadable)
    {
        var known = scopes.Where(scope => scope.LatestStatus is { Length: > 0 }).ToArray();
        if (known.Length == 0)
            return ("unknown", "该接口在采集批次表中没有任何记录（可能尚未运行）。");
        var verdicts = known.Select(scope =>
        {
            var state = ErpScopeState(scope, out var text);
            return (State: state, Text: text ?? "");
        }).ToArray();
        if (!schedulerReadable)
        {
            var unbound = Worst(verdicts);
            return (unbound.State,
                "未取得调度实例时间，最新批次记录无法绑定到本次运行：" + Describe(verdicts) + "；重点：" + unbound.Text);
        }
        if (window.Start is not { } start)
        {
            if (known.Any(scope => scope.LatestStatus == "running"))
                return ("running", "该接口最近一次采集批次仍在运行（调度任务没有可用的实例开始时间）。");
            var latest = Worst(verdicts);
            return ("unknown",
                (tasks.Count == 0
                    ? "该接口当前没有调度任务，最新批次记录不构成正在进行的采集："
                    : "调度任务存在，但没有可用的实例开始时间，无法把最新批次记录绑定到本次运行：")
                + Describe(verdicts) + "；重点：" + latest.Text);
        }
        var inWindow = known.Where(scope => scope.LatestStartedAt is { } started && started >= start).ToArray();
        if (inWindow.Length == 0)
        {
            if (known.Any(scope => scope.LatestStatus == "running"))
                return ("running", "该接口有仍在运行的采集批次。");
            var pointer = MaxOf(known.Where(scope => scope.LatestIsPublished).Select(scope => scope.PublishedAt));
            var task = window.Primary is { } primary ? "任务 " + primary.TaskId + " " : "";
            return ("unknown",
                "调度" + task + "实例于 " + Moment(start) + " 之后没有产生新的采集批次（该范围可能已发布或被跳过，因此不代表失败）；"
                + (pointer is { } at
                    ? "当前发布指针停在 " + Moment(at) + "，本次运行的覆盖范围无法仅由调度证据确认。"
                    : "也没有可用的发布指针。")
                + "历史批次状态不计入本次运行。");
        }
        var current = inWindow.Select(scope =>
        {
            var state = ErpScopeState(scope, out var text);
            return (State: state, Text: text ?? "");
        }).ToArray();
        var worst = Worst(current);
        var skipped = known.Length - inWindow.Length;
        return (worst.State,
            $"本次运行（{Moment(start)} 之后）可见 {current.Length} 个范围：{Describe(current)}"
            + (skipped > 0 ? $"；另有 {skipped} 个范围本次没有新批次（历史状态不计入）" : "")
            + "；重点：" + worst.Text);
    }

    // One exact account/scope of one interface. Green requires ALL of: a published latest batch, that batch being the
    // current publish pointer, a RECORDED row count, no recorded projection warning and - when a projection record
    // exists - a matching projected row count. A complete but empty publication (row count 0) is a success: the raw
    // publisher only publishes a complete pagination. A running/failed/captured latest batch, a missing row count, or a
    // newer published batch that is not the pointer is never green.
    public static string ErpScopeState(ErpScopeEvidence scope, out string? reason)
    {
        if (scope.LatestStatus is not { Length: > 0 })
        {
            reason = "该接口的这个范围在采集批次表中没有任何记录（可能尚未运行）。";
            return "unknown";
        }
        switch (scope.LatestStatus)
        {
            case "running":
                reason = "该范围最近一次采集批次仍在运行。";
                return "running";
            case "failed":
                reason = scope.LatestErrorCode is { Length: > 0 }
                    ? $"该范围最近一次采集批次失败（错误码 {scope.LatestErrorCode}）。"
                    : "该范围最近一次采集批次失败，未记录错误码。";
                return "failed";
            case "captured":
                reason = "该范围最近一次采集已抓取但尚未发布；抓取成功不等于发布成功。";
                return "partial";
            case "published":
                break;
            default:
                reason = "该范围最近一次采集批次的状态无法识别：" + scope.LatestStatus + "。";
                return "unknown";
        }
        if (!scope.LatestIsPublished)
        {
            reason = scope.PublishedAt is { } pointer
                ? $"该范围最新批次已发布，但当前发布指针停在 {Moment(pointer)}，最新批次不是当前发布指针。"
                : "该范围最新批次已发布，但没有匹配的当前发布指针。";
            return "partial";
        }
        if (scope.ProjectionWarningCount is > 0)
        {
            reason = $"已发布批次带有 {scope.ProjectionWarningCount} 条投影告警，需要人工核对后才能判定成功。";
            return "partial";
        }
        if (scope.ProjectedAt is not null && scope.ProjectedRowCount is { } projected &&
            scope.LatestRowCount is { } rows && projected != rows)
        {
            reason = $"已发布批次的投影行数 {projected} 与批次行数 {rows} 不一致，需要人工核对后才能判定成功。";
            return "partial";
        }
        if (scope.LatestRowCount is not { } count)
        {
            reason = "最近一次已发布批次已经是指针，但没有记录行数；无法证明该批次完整，因此不判定为成功。";
            return "unknown";
        }
        var finished = scope.LatestFinishedAt ?? scope.LatestStartedAt;
        reason = (finished is { } at ? $"该范围最近一次采集批次已于 {Moment(at)} 发布" : "该范围最近一次采集批次已发布")
            + (count == 0
                ? "（空结果，发布器已确认完整分页），当前发布指针指向该批次，未记录投影告警。"
                : $"（{count} 行），当前发布指针指向该批次，未记录投影告警。");
        return "succeeded";
    }

    private static DateTimeOffset? MaxOf(IEnumerable<DateTimeOffset?> values)
    {
        DateTimeOffset? latest = null;
        foreach (var value in values)
            if (value is { } stamp && (latest is null || stamp > latest)) latest = stamp;
        return latest;
    }

    private static DateOnly? MaxDay(IEnumerable<DateOnly?> values)
    {
        DateOnly? latest = null;
        foreach (var value in values)
            if (value is { } day && (latest is null || day > latest)) latest = day;
        return latest;
    }

    private static (string State, string Text) Worst(IReadOnlyList<(string State, string Text)> verdicts) =>
        verdicts.OrderByDescending(verdict => StateRank(verdict.State))
            .ThenBy(verdict => verdict.Text, StringComparer.Ordinal)
            .First();

    private static string Describe(IReadOnlyList<(string State, string Text)> verdicts) =>
        string.Join("、", verdicts.GroupBy(verdict => verdict.State)
            .OrderByDescending(group => StateRank(group.Key))
            .ThenBy(group => group.Key, StringComparer.Ordinal)
            .Select(group => StateLabel(group.Key) + " " + group.Count()));

    // Every visible scope of one module: the union of the scopes that have published evidence, the scopes that have a
    // recorded attempt, and the scopes the CURRENT configuration still expects. The third part keeps a newly configured,
    // enabled project+site visible before its first run: without it a never-run scope would disappear and another
    // scope's success could turn the whole module green. Only an active project+site with an enabled, non-empty
    // expectation is required - a soft-removed project/site (ops.project / ops.project_site) or a paused configuration
    // contributes no scope here, so a retired scope cannot degrade the active set for ever. An inactive scope that still
    // has a recorded attempt or published evidence stays visible, because a recorded outcome is never hidden.
    private static List<ScopeState> McpScopes(McpModuleDef module, IReadOnlyList<Evidence> evidence,
        IReadOnlyList<CollectionAttemptRecord> attempts, string? attemptsProblem,
        IReadOnlyList<ScopeExpectation>? expectations, string? expectationsProblem)
    {
        var scopeEvidence = evidence
            .Where(item => item.Source == "mcp" && string.Equals(item.Dataset, module.Module, StringComparison.Ordinal))
            .ToArray();
        var scopeAttempts = attempts
            .Where(attempt => string.Equals(attempt.ModuleKey, module.Module, StringComparison.Ordinal)
                              && attempt.ProjectId.Length > 0 && attempt.SiteCode.Length > 0)
            .ToArray();
        var requiredScopes = (expectations ?? [])
            .Where(item => string.Equals(item.ModuleKey, module.Module, StringComparison.Ordinal)
                           && item.Active && item.Enabled && item.Expected > 0
                           && item.ProjectId.Length > 0 && item.SiteCode.Length > 0)
            .ToArray();
        var keys = scopeEvidence.Select(item => (item.ProjectId, item.SiteCode))
            .Concat(scopeAttempts.Select(attempt => (attempt.ProjectId, attempt.SiteCode)))
            .Concat(requiredScopes.Select(item => (item.ProjectId, item.SiteCode)))
            .Distinct()
            .OrderBy(key => key.ProjectId, StringComparer.Ordinal)
            .ThenBy(key => key.SiteCode, StringComparer.Ordinal);
        var scopes = new List<ScopeState>();
        foreach (var (project, site) in keys)
        {
            var items = scopeEvidence
                .Where(item => item.ProjectId == project && item.SiteCode == site).ToArray();
            var attempt = LatestScopeAttempt(scopeAttempts, project, site);
            var expectation = expectations?.FirstOrDefault(item =>
                string.Equals(item.ModuleKey, module.Module, StringComparison.Ordinal) &&
                item.ProjectId == project && item.SiteCode == site);
            scopes.Add(McpScopeState(module, project, site, items, attempt, attemptsProblem, expectation,
                expectationsProblem));
        }
        return scopes;
    }

    // The single most recent recorded request of one project+site+module. Manual and scheduled requests share the
    // scope on purpose: the newest recorded attempt is the one that decides the verdict, so an older manual success
    // can never mask a newer scheduled failure.
    private static CollectionAttemptRecord? LatestScopeAttempt(IReadOnlyList<CollectionAttemptRecord> attempts,
        string project, string site)
    {
        CollectionAttemptRecord? latest = null;
        foreach (var attempt in attempts)
        {
            if (attempt.ProjectId != project || attempt.SiteCode != site) continue;
            if (latest is null) { latest = attempt; continue; }
            var candidateStart = AttemptStart(attempt);
            var latestStart = AttemptStart(latest);
            if (candidateStart > latestStart) { latest = attempt; continue; }
            if (candidateStart == latestStart && string.CompareOrdinal(attempt.RequestId, latest.RequestId) > 0)
                latest = attempt;
        }
        return latest;
    }

    private static ScopeState McpScopeState(McpModuleDef module, string project, string site, Evidence[] items,
        CollectionAttemptRecord? attempt, string? attemptsProblem, ScopeExpectation? expectation,
        string? expectationsProblem)
    {
        var dataThrough = MaxDay(items, item => item.DataThrough);
        ScopeState Scope(string state, DateTimeOffset? corresponded, string note) =>
            new(project, site, module.Module, state, attempt?.RequestId, attempt?.ProviderId,
                attempt is null ? null : AttemptEnd(attempt), corresponded, dataThrough, note);

        if (attemptsProblem is not null)
            return Scope("unknown", null, attemptsProblem + "该范围最近一次采集无法判定。");
        // A scope that is only known from the CURRENT configuration (a newly configured, enabled project+site) has no
        // recorded attempt yet. It stays an explicit unknown scope that names the configured expectation, so "never run"
        // can never be absorbed into another scope's green.
        var required = expectation is { Active: true, Enabled: true } && expectation.Expected > 0
            ? expectation
            : null;
        if (attempt is null)
            return Scope("unknown", null, required is not null
                ? items.Length == 0
                    ? $"该范围已启用 {required.Expected} 个预期监控对象"
                      + (module.Module == KeywordMonitoringModule ? "（ASIN+关键词组合）" : "（竞品 ASIN）")
                      + "，但没有采集尝试记录，也没有发布证据：该范围从未运行过，不判定为成功。"
                    : $"只有 {items.Length} 条发布证据，没有可读的采集尝试记录；该范围已启用 {required.Expected} 个预期监控对象，"
                      + "发布证据不等于最近一次采集成功。"
                : items.Length == 0
                    ? "没有该范围的采集尝试记录，也没有发布证据。"
                    : $"只有 {items.Length} 条发布证据，没有可读的采集尝试记录；发布证据不等于最近一次采集成功。");
        switch (attempt.State)
        {
            case "pending":
            case "processing":
                return Scope("running", null, "本范围最近一次采集尝试仍在进行中"
                    + (attempt.Progress is { } progress
                        ? $"（采集器记录的进度 {progress.ToString("0.###", CultureInfo.InvariantCulture)}）"
                        : "（未记录进度）")
                    + "。");
            case "stopped":
                return Scope("paused", null, "本范围最近一次采集尝试被停止，未完成。");
            case "failed":
                return Scope("failed", null, attempt.ErrorCode is { Length: > 0 }
                    ? $"本范围最近一次采集尝试失败（错误码 {attempt.ErrorCode}）。"
                    : "本范围最近一次采集尝试失败，未记录错误码。");
            case "completed":
                break;
            default:
                return Scope("unknown", null, "本范围最近一次采集尝试的状态无法识别：" + attempt.State + "。");
        }
        return module.Module switch
        {
            MarketTrafficModule => MarketTrafficCompleted(project, site, items, attempt, Scope),
            Top100Module => Top100Completed(project, site, items, attempt, Scope),
            KeywordMonitoringModule or CompetitorMonitoringModule =>
                MonitoredCompleted(module, project, site, items, attempt, expectation, expectationsProblem, Scope),
            _ => Scope("unknown", null, "该模块没有可用的完整覆盖证据，因此不判定为成功。"),
        };
    }

    // Market traffic: the pointer names its provider, so the publication counts only for the same provider and only
    // when it was updated after this attempt started.
    private static ScopeState MarketTrafficCompleted(string project, string site, Evidence[] items,
        CollectionAttemptRecord attempt, Func<string, DateTimeOffset?, string, ScopeState> scope)
    {
        if (attempt.ProviderId is not { Length: > 0 })
            return scope("partial", null,
                "本范围最近一次尝试已完成，但尝试记录没有数据源标识，无法证明发布指针与本次尝试属于同一数据源。");
        var candidates = items
            .Where(item => string.Equals(item.ProviderId, attempt.ProviderId, StringComparison.Ordinal)).ToArray();
        if (candidates.Length == 0)
            return scope("partial", null,
                $"本范围最近一次尝试（{attempt.ProviderId}）已完成，但没有该范围内的对应发布指针。");
        var published = MaxMoment(candidates, item => item.PublishedAt);
        var start = AttemptStart(attempt);
        if (published is null || start is null)
            return scope("unknown", null, "发布指针或尝试的时间缺失，无法证明该发布对应当前尝试。");
        if (published < start)
            return scope("partial", null,
                $"该范围最新发布指针停在 {Moment(published.Value)}，早于本范围最近一次尝试（{Moment(start.Value)}）；当前尝试没有可见的发布。");
        // A resolved window of this attempt is real scope evidence: when it is known, the published pointer must
        // reach it. A pointer without a latest week date cannot prove that, so it stays unknown instead of green.
        if (attempt.ResolvedWindowTo is { } windowTo)
        {
            if (MaxDay(candidates, item => item.DataThrough) is not { } periodTo)
                return scope("unknown", null,
                    $"本次尝试已解析窗口结束 {windowTo:yyyy-MM-dd}，但发布指针没有最新周日期，无法证明覆盖该窗口。");
            if (periodTo < windowTo)
                return scope("partial", null,
                    $"该范围最新发布周 {periodTo:yyyy-MM-dd} 早于本次尝试已解析的窗口结束 {windowTo:yyyy-MM-dd}，覆盖不完整。");
        }
        var weeks = candidates.Sum(item => item.RowCount);
        if (weeks == 0)
            return scope("partial", null, "发布指针对应本次尝试，但该范围已存储周数为 0；空结果无法证明为完整发布。");
        return scope("succeeded", published,
            $"该范围（{project}/{site}，{attempt.ProviderId}）最近一次尝试已完成，发布指针 {Moment(published.Value)} 晚于尝试开始，已存储 {weeks} 周。");
    }

    // Top100: the snapshot carries the request_id, which is an exact link to one attempt; completeness and the
    // expected vs actual product count qualify that exact run. Without the link nothing is claimed as green.
    private static ScopeState Top100Completed(string project, string site, Evidence[] items,
        CollectionAttemptRecord attempt, Func<string, DateTimeOffset?, string, ScopeState> scope)
    {
        var linked = items
            .Where(item => attempt.RequestId.Length > 0 &&
                           string.Equals(item.RequestId, attempt.RequestId, StringComparison.Ordinal)).ToArray();
        if (linked.Length > 0)
        {
            var published = MaxMoment(linked, item => item.PublishedAt);
            if (linked.Any(item => item.Complete != true))
            {
                return scope("partial", null,
                    $"本范围最近一次请求（{attempt.RequestId}）的快照完整性标记不是 complete，不能判定成功。");
            }
            if (linked.Any(item => item.ProductCount is { } product && item.ExpectedCount is { } expected &&
                                   product != expected))
            {
                return scope("partial", null,
                    $"本范围最近一次请求（{attempt.RequestId}）的快照实际数量与预期数量不一致，覆盖不完整。");
            }
            return scope("succeeded", published,
                $"该范围（{project}/{site}）最近一次请求 {attempt.RequestId} 已有对应发布快照，完整性为 complete 且实际数量等于预期数量。");
        }
        if (items.Length == 0)
            return scope("partial", null, "本范围最近一次尝试已完成，但没有该范围的发布快照。");
        var latest = MaxMoment(items, item => item.PublishedAt);
        var start = AttemptStart(attempt);
        if (latest is null || start is null)
            return scope("unknown", null, "快照发布时间或尝试开始时间缺失，无法证明与本范围当前尝试的对应关系。");
        if (latest < start)
            return scope("partial", null,
                $"该范围最新快照停在 {Moment(latest.Value)}，早于本范围最近一次尝试（{Moment(start.Value)}）；当前尝试没有可见的发布。");
        return scope("partial", null,
            "有发布时间晚于本次尝试开始的快照，但没有 request_id 关联到本次请求，无法证明该发布属于当前范围，完整性未被证明。");
    }

    // Keyword and competitor monitoring: the collector marks its request completed only after its expected pairs /
    // enabled ASINs are done, so its own completed state (with the CURRENT configuration) is the completeness proof.
    // An empty expectation is a complete empty success; a changed configuration or a completed request without any
    // fresh content is not green.
    private static ScopeState MonitoredCompleted(McpModuleDef module, string project, string site, Evidence[] items,
        CollectionAttemptRecord attempt, ScopeExpectation? expectation, string? expectationsProblem,
        Func<string, DateTimeOffset?, string, ScopeState> scope)
    {
        if (expectationsProblem is not null)
            return scope("unknown", null, expectationsProblem + "无法确认该范围的预期监控集合。");
        if (expectation is null)
            return scope("unknown", null,
                "没有该范围的监控配置记录，无法确认预期监控集合，因此不判定为成功。");
        var start = AttemptStart(attempt);
        if (start is null)
            return scope("unknown", null, "本范围最近一次尝试没有开始时间，无法把当前配置与本次采集对齐。");
        if (expectation.UpdatedAt is { } updated && updated > start.Value)
            return scope("partial", null,
                $"监控配置在本次尝试开始（{Moment(start.Value)}）之后变更（{Moment(updated)}），当前预期集合可能与本次采集不同，不判定为成功。");
        if (expectation.Expected == 0)
            return scope("succeeded", AttemptEnd(attempt),
                "该范围当前没有启用的监控对象（"
                + (module.Module == KeywordMonitoringModule ? "启用的 ASIN+关键词组合为 0" : "启用的竞品 ASIN 为 0")
                + "），本次采集器已完成且结果为空，属于完整的空结果，不是失败。");
        var rows = items.Sum(item => item.RowCount);
        if (rows == 0)
            return scope("partial", null,
                $"本次尝试已完成，预期 {expectation.Expected} 个监控对象，但该范围没有可见的已采集内容。");
        var latest = MaxMoment(items, item => item.PublishedAt);
        if (latest is null || latest < start)
            return scope("partial", null,
                latest is null
                    ? "该范围的已采集内容没有采集时间，无法证明属于本次尝试。"
                    : $"该范围只有 {Moment(latest.Value)} 的旧内容，早于本范围最近一次尝试（{Moment(start.Value)}）；当前尝试没有可见内容。");
        var through = MaxDay(items, item => item.DataThrough);
        return scope("succeeded", latest,
            $"该范围（{project}/{site}）最近一次尝试已完成；采集器只有在完成全部 {expectation.Expected} 个预期监控对象后才标记 completed，"
            + $"范围内有 {rows} 行已采集内容（最近采集 {Moment(latest.Value)}"
            + (through is { } day ? $"，数据日期至 {day:yyyy-MM-dd}" : "") + "）。");
    }

    private static string WorstState(IReadOnlyList<ScopeState> scopes) =>
        scopes.OrderByDescending(scope => StateRank(scope.State))
            .ThenBy(scope => scope.ProjectId, StringComparer.Ordinal)
            .ThenBy(scope => scope.SiteCode, StringComparer.Ordinal)
            .First().State;

    private static int StateRank(string state)
    {
        var index = Array.IndexOf(StatePriority, state);
        return index < 0 ? Array.IndexOf(StatePriority, "unknown") : index;
    }

    private static string McpReason(IReadOnlyList<ScopeState> scopes)
    {
        var counts = string.Join("、", scopes.GroupBy(scope => scope.State)
            .OrderByDescending(group => StateRank(group.Key))
            .ThenBy(group => group.Key, StringComparer.Ordinal)
            .Select(group => StateLabel(group.Key) + " " + group.Count()));
        var text = $"按 project+site 可见范围 {scopes.Count} 个：{counts}；只汇总可见范围，不代表无法枚举的配置范围。";
        // Non-green scopes explain the verdict; a fully green module names its first scope so the green itself is
        // explained instead of being an unexplained label.
        var notes = scopes.Where(scope => scope.State != "succeeded")
            .OrderByDescending(scope => StateRank(scope.State))
            .ThenBy(scope => scope.ProjectId, StringComparer.Ordinal)
            .ThenBy(scope => scope.SiteCode, StringComparer.Ordinal)
            .Take(2)
            .Select(scope => scope.ProjectId + "/" + scope.SiteCode + "：" + scope.Note)
            .ToArray();
        if (notes.Length == 0 && scopes.Count > 0)
            notes = [scopes[0].ProjectId + "/" + scopes[0].SiteCode + "：" + scopes[0].Note];
        return notes.Length == 0 ? text : text + " 重点：" + string.Join("；", notes);
    }

    private static string StateLabel(string state) => state switch
    {
        "succeeded" => "成功",
        "running" => "进行中",
        "partial" => "不完整",
        "failed" => "失败",
        "paused" => "已停止",
        _ => "未知",
    };

    private static DateTimeOffset? AttemptStart(CollectionAttemptRecord attempt) =>
        attempt.RequestedAt ?? attempt.StartedAt ?? attempt.FinishedAt;

    private static DateTimeOffset? AttemptEnd(CollectionAttemptRecord attempt) =>
        attempt.FinishedAt ?? attempt.StartedAt ?? attempt.RequestedAt;

    // ERP: the published pointer is real evidence of a publication, never of the latest attempt. Without the 0034 view
    // the honest state is 'unknown' with a reason, or 'partial' for a provable projection defect of the published batch.
    private static string ErpState(Evidence[] items, DateTimeOffset? published, out string? reason)
    {
        if (published is null)
        {
            reason = "只读发布证据中没有该接口的发布指针：可能尚未运行，或最近一次没有发布成功；当前权限无法读取该接口的采集尝试，无法在此判定。";
            return "unknown";
        }
        if (items.Any(item => item.ProjectionWarnings > 0))
        {
            reason = "已发布批次带有投影告警（例如行数不一致），需要人工核对后才能判定成功。";
            return "partial";
        }
        if (items.Any(item => item.ProjectionMismatch > 0))
        {
            reason = "已发布批次的投影行数与批次行数不一致，需要人工核对后才能判定成功。";
            return "partial";
        }
        reason = $"只读发布证据显示最近一次发布在 {Moment(published.Value)}（可见发布范围 {items.Length} 个）；"
            + "当前权限读不到 ERP 采集尝试记录，因此这是发布证据状态，不代表最近一次采集已成功，也不代表覆盖完整。";
        return "unknown";
    }

    private static string Moment(DateTimeOffset value) =>
        value.ToOffset(TimeSpan.FromHours(8)).ToString("yyyy-MM-ddTHH:mm:sszzz", CultureInfo.InvariantCulture);
}
