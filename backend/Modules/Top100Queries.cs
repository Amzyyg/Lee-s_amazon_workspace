using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;

namespace Yfn.Workbench.Api.Modules;

// Top100 module API: the single current category configuration of one project+site scope, its pause/resume,
// its soft deletion, the manual refresh, the cooperative stop and the published daily snapshots.
//
// Isolation: every route names a project and a site that is validated against the sites of that project. Nothing is
// inherited from another scope, and the market traffic primary provider is NOT reused: the Top100 provider is chosen
// and stored on this screen. Every route except the refresh and the stop is a pure read that contacts neither a
// provider nor the scheduler.
//
// Fail-closed rules: a provider whose catalogued category-BestSeller contract is not confirmed (sellersprite) is
// refused with 409 before any billable call; a paused or deleted configuration refuses a refresh; a stop is a
// cooperative request the collector observes between outbound calls, never a mid-request abort that loses evidence.
public static class Top100Queries
{
    public static void MapTop100Queries(this WebApplication app)
    {
        app.MapGet("/api/operations/top100/config/{projectId}/{siteCode}", ReadConfiguration);
        app.MapPut("/api/operations/top100/config/{projectId}/{siteCode}", SaveConfiguration);
        app.MapDelete("/api/operations/top100/config/{projectId}/{siteCode}", DeleteConfiguration);
        app.MapPost("/api/operations/top100/refresh", Refresh);
        app.MapPost("/api/operations/top100/runs/{runId}/stop", StopRun);
        app.MapGet("/api/operations/top100/snapshots", QuerySnapshots);
        app.MapGet("/api/operations/top100/snapshots/{snapshotId}", ReadSnapshot);
    }

    // ------------------------------------------------------------------ request bodies

    public sealed record ConfigurationWrite(string? Label, string? ProviderId, string? CategoryNodeId,
        string? CategoryPath, bool? Enabled);

    public sealed record Top100RefreshWrite(string? ProjectId, string? SiteCode);

    // 0020 not applied (or applied without the grants this role needs) is a deployment condition, not a server fault.
    // Every ops.* statement of this module would otherwise surface as an unhandled PostgresException and a 500 page;
    // `IsInstalledException` already covers the reader views, and this covers the ops side of the same migration.
    private static bool IsDataLayerException(Exception exception) =>
        Top100Reads.IsInstalledException(exception)
        || exception is Npgsql.PostgresException { SqlState: "42P01" or "42703" or "42501" or "3F000" or "42P17" };

    // ------------------------------------------------------------------ configuration

    private static async Task<IResult> ReadConfiguration(Top100Store store, OperationsStore operations, CollectionScheduler scheduler,
        WorkbenchDbContext db, string projectId, string siteCode, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(operations);
        try
        {
            var (project, scopeError) = await ResolveScopeAsync(operations, projectId, siteCode, ct);
            if (scopeError is not null) return scopeError;
            var config = await store.FindConfigurationAsync(projectId, siteCode, ct);
            if (config is null) return Results.Ok(new { config = (object?)null });

            // Only an open run of this scope is reconciled here, which bounds the scheduler traffic of one read.
            var open = await store.FindOpenRunAsync(projectId, siteCode, ct);
            if (open is not null)
            {
                await ReconcileAsync(store, scheduler, [open], ct);
                open = await store.FindOpenRunAsync(projectId, siteCode, ct);
            }

            var lastRun = (await store.ListRunsAsync(projectId, siteCode, 1, ct)).FirstOrDefault();
            var installed = await Top100Reads.InstalledAsync(db, ct);
            var lastSnapshot = installed
                ? (await Top100Reads.QueryAsync(db, new Top100Reads.SnapshotQuery(projectId, siteCode, config.ConfigId,
                    null, null, null, null, 1, 0), ct)).Rows.FirstOrDefault()
                : null;
            // The snapshot of a finished run is not joined in the ops query; it is read from the published mart row.
            var openSnapshot = installed && open is not null ? await Top100Reads.FindByRunAsync(db, open.RunId, ct) : null;
            var lastRunSnapshot = installed && lastRun is not null && lastRun.RunId != open?.RunId
                ? await Top100Reads.FindByRunAsync(db, lastRun.RunId, ct)
                : null;

            // The daily schedule as the scheduler reports it (read-only, the SEPARATE `--scheduled` task). `null` only on
            // the PUT echo, which does not inspect the scheduler; GET always carries it. The same facts also fill the
            // existing `dispatchBlock` below, which is what the UI already reads, so an unavailable daily schedule is
            // never presented as one that collects at 09:00.
            var schedule = await scheduler.ReadTop100ScheduleReadinessAsync(ct);
            var block = BlockFor(config, await ActiveCredentialCountAsync(operations, config.ProviderId, ct), open, schedule);

            return Results.Ok(new
            {
                config = ConfigurationDto(config, project!.Name, open, lastRun, lastSnapshot, block,
                    installed, openSnapshot, lastRunSnapshot, schedule),
            });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
        catch (Exception ex) when (IsDataLayerException(ex)) { return DataLayerUnavailable(); }
    }

    private static async Task<IResult> SaveConfiguration(Top100Store store, OperationsStore operations, string projectId, string siteCode,
        ConfigurationWrite? body, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(operations);
        if (body is null) return BadRequest("invalidBody", "保存 Top100 配置需要一个 JSON 请求体。");
        // The label is NOT taken from the client any more: this screen configures one project+site scope, so the name it
        // shows is the CURRENT project name. `Label` stays accepted in the body for backward compatibility and is
        // ignored, which keeps an old client working while making the server authoritative on saves.
        if (!OperationsCatalog.IsTop100Provider(body.ProviderId))
            return BadRequest("invalidProvider", "Top100 数据源只能是 sellersprite 或 sorftime-legacy。");
        var providerId = body.ProviderId!;

        var nodeId = (body.CategoryNodeId ?? "").Trim();
        if (!IsValidCategoryNodeId(nodeId))
            return BadRequest("invalidCategoryNodeId",
                $"类目 ID 必须是 1 到 {OperationsCatalog.MaxCategoryNodeIdLength} 个字符，且不含空格或冒号。");
        string? categoryPath = body.CategoryPath;
        if (categoryPath is not null)
        {
            categoryPath = categoryPath.Trim();
            if (categoryPath.Length == 0) categoryPath = null;
            else if (categoryPath.Length > OperationsCatalog.MaxCategoryPathLength || categoryPath.Any(char.IsWhiteSpace))
                return BadRequest("invalidCategoryPath",
                    $"类目路径必须是不超过 {OperationsCatalog.MaxCategoryPathLength} 个字符的非空字符串且不含空白。");
        }

        try
        {
            var (project, scopeError) = await ResolveScopeAsync(operations, projectId, siteCode, ct);
            if (scopeError is not null) return scopeError;
            var label = ConfigurationLabelFor(project!.Name);
            var existing = await store.FindConfigurationAsync(projectId, siteCode, ct);
            // Changing the provider or the category while a collection of this scope is running would make the stored
            // provenance disagree with the collection in flight, so it waits for that run to end. A pure pause or a
            // label-only change is accepted at any time.
            var changesTarget = existing is not null &&
                (!string.Equals(existing.ProviderId, providerId, StringComparison.Ordinal)
                 || !string.Equals(existing.CategoryNodeId, nodeId, StringComparison.Ordinal)
                 || !string.Equals(existing.CategoryPath, categoryPath, StringComparison.Ordinal));
            if (changesTarget && await store.FindOpenRunAsync(projectId, siteCode, ct) is not null)
                return Conflict("activeRun", "此范围有进行中的采集，结束后才能更换数据源或类目。");

            // Only an explicit `enabled: true` resumes; an absent flag keeps a running configuration as it is and an
            // edit never silently starts a paused one.
            var enabled = body.Enabled ?? existing?.Enabled ?? false;
            var config = await store.SaveConfigurationAsync(projectId, siteCode,
                new Top100ConfigurationWrite(label, providerId, nodeId, categoryPath, enabled), ct);

            // The check above and the upsert are two statements, so a refresh accepted in between could have started a
            // run of the OLD target. The target is then already overwritten; restore the previous target (keeping the
            // pause/resume flag the user just asked for) so the stored provenance matches the collection in flight.
            if (changesTarget && await store.FindOpenRunAsync(projectId, siteCode, ct) is not null)
            {
                var reverted = await store.SaveConfigurationAsync(projectId, siteCode,
                    new Top100ConfigurationWrite(existing!.Label, existing.ProviderId, existing.CategoryNodeId,
                        existing.CategoryPath, enabled), ct);
                return Conflict("activeRun", "此范围在此期间开始了采集，数据源与类目保持不变；暂停/恢复状态已保存。");
            }

            if (!enabled && existing is not null)
                await store.RequestStopAsync(config.ConfigId, DateTimeOffset.UtcNow, ct);

            var open = await store.FindOpenRunAsync(projectId, siteCode, ct);
            return Results.Ok(new
            {
                config = ConfigurationDto(config, project!.Name, open, null, null,
                    BlockFor(config, await ActiveCredentialCountAsync(operations, config.ProviderId, ct), open), true,
                    schedule: null),
            });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
        catch (Exception ex) when (IsDataLayerException(ex)) { return DataLayerUnavailable(); }
    }

    private static async Task<IResult> DeleteConfiguration(Top100Store store, OperationsStore operations, string projectId, string siteCode,
        CancellationToken ct)
    {
        if (!store.Available) return Unavailable(operations);
        try
        {
            var (_, scopeError) = await ResolveScopeAsync(operations, projectId, siteCode, ct);
            if (scopeError is not null) return scopeError;
            var existing = await store.FindConfigurationAsync(projectId, siteCode, ct);
            if (existing is null) return NotFound("configNotFound", "此范围没有 Top100 类目配置。");

            var removed = await store.RemoveConfigurationAsync(existing.ConfigId, DateTimeOffset.UtcNow, ct);
            if (removed is null) return NotFound("configNotFound", "此范围没有 Top100 类目配置。");
            // Deletion suspends future refresh and cooperatively stops an active collection; the published history of
            // this configuration stays readable because every snapshot kept its own provenance.
            await store.RequestStopAsync(existing.ConfigId, DateTimeOffset.UtcNow, ct);
            return Results.Ok(new { removed = true, configId = existing.ConfigId });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
        catch (Exception ex) when (IsDataLayerException(ex)) { return DataLayerUnavailable(); }
    }

    // ------------------------------------------------------------------ refresh dispatch

    private static async Task<IResult> Refresh(Top100Store store, OperationsStore operations, CollectionScheduler scheduler,
        Top100RefreshWrite? body, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(operations);
        var projectId = body?.ProjectId;
        var siteCode = body?.SiteCode;
        if (string.IsNullOrWhiteSpace(projectId) || siteCode is null)
            return BadRequest("invalidBody", "请求必须包含 projectId 与 siteCode。");
        try
        {
            var (_, scopeError) = await ResolveScopeAsync(operations, projectId, siteCode, ct);
            if (scopeError is not null) return scopeError;

            var config = await store.FindConfigurationAsync(projectId, siteCode, ct);
            if (config is null) return Conflict("noTop100Config", "此范围尚未配置 Top100 类目：刷新会在任何计费调用前被拒绝。");
            if (!config.Enabled) return Conflict("top100Paused", "此范围的 Top100 采集已暂停：恢复后才能刷新。");
            var provider = OperationsCatalog.FindTop100Provider(config.ProviderId);
            if (provider is null)
                return Conflict("invalidProviderForTop100", "该配置的数据源不提供已确认的类目 BestSeller 接口。");
            if (!string.Equals(provider.ContractState, "documented", StringComparison.Ordinal))
                return Conflict("categoryUnconfirmed",
                    provider.UnavailableReason ?? "数据源类目 BestSeller 接口契约未确认，已在计费调用前拒绝。");
            if (await ActiveCredentialCountAsync(operations, provider.ProviderId, ct) == 0)
                return Conflict("credentialsMissing", "该数据源在共享服务中没有可用密钥：刷新会在任何计费调用前被拒绝。");

            var open = await store.FindOpenRunAsync(projectId, siteCode, ct);
            if (open is not null) return Conflict("activeRun", "此范围已有进行中的 Top100 运行。");

            // Gate first: a refused dispatch writes no request row and performs no billable call.
            var gate = await scheduler.CheckTop100Async(ct);
            if (!gate.Pass) return Conflict(gate.BlockCode ?? "other", gate.Reason ?? "刷新被拒绝。");

            var businessDate = OperationsCatalog.BusinessDate(DateTimeOffset.UtcNow);
            var requestedAt = DateTimeOffset.UtcNow;
            var runId = "ttr_" + Guid.NewGuid().ToString("N");
            var requestId = "ttq_" + Guid.NewGuid().ToString("N");
            Top100RunRecord run;
            try
            {
                run = await store.InsertRunAsync(new Top100RunInsert(runId, requestId, projectId, siteCode, "manual",
                    provider.ProviderId, provider.InterfaceId, config.ConfigId, config.Label, config.CategoryNodeId,
                    config.CategoryPath, businessDate, requestedAt, scheduler.Top100TaskId, []), ct);
            }
            catch (OperationsStore.RequestConflictException)
            {
                return Conflict("activeRun", "此范围已有进行中的 Top100 运行。");
            }

            var launch = await scheduler.LaunchTop100Async(ct);
            if (launch.StatusCode != 200)
            {
                await store.FinalizeRunAsync(new Top100RunFinal(runId, requestId, "failed", DateTimeOffset.UtcNow,
                    null, launch.BlockCode ?? "other", launch.Reason ?? "刷新被拒绝。",
                    [launch.BlockCode ?? "dispatchRefused"], null, false), ct);
                return Conflict(launch.BlockCode ?? "other", launch.Reason ?? "刷新被拒绝。");
            }

            await store.RecordLaunchAsync(requestId, launch.BaselineInstanceIds, launch.InstanceId, ct);
            var stored = await store.FindRunAsync(runId, ct) ?? run;
            return Results.Ok(new { run = RunDto(stored), warnings = launch.Warnings });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
        catch (Exception ex) when (IsDataLayerException(ex)) { return DataLayerUnavailable(); }
    }

    private static async Task<IResult> StopRun(Top100Store store, OperationsStore operations,
        CollectionScheduler scheduler, string runId, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(operations);
        try
        {
            var run = await store.FindRunAsync(runId, ct);
            if (run is null) return NotFound("runNotFound", "Top100 运行不存在。");
            if (!run.IsOpen)
            {
                // A row that looks open may already be finished; reconcile once before refusing.
                await ReconcileAsync(store, scheduler, [run], ct);
                run = await store.FindRunAsync(runId, ct) ?? run;
                if (!run.IsOpen) return Conflict("runNotStoppable", "该运行已经结束，无法停止。");
            }

            // A stop is COOPERATIVE: it writes the stop flag that the collector re-reads between two outbound calls and
            // once more immediately before it publishes, so nothing is published afterwards. It does not abort a call
            // already in flight, and it does not undo work that has already completed. The flag is written whenever the
            // run looks open, and once written it is never cleared.
            await store.RequestStopRunAsync(runId, DateTimeOffset.UtcNow, ct);
            var stopped = await store.FindRunAsync(runId, ct) ?? run;
            return Results.Ok(new
            {
                run = RunDto(stopped),
                stopRequestedAt = stopped.StopRequestedAt is { } stopRequested ? Moment(stopRequested) : null,
            });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
        catch (Exception ex) when (IsDataLayerException(ex)) { return DataLayerUnavailable(); }
    }

    // Open runs are reconciled on read (never by a timer). Only evidence that proves this exact run ends it: the
    // bound instance's single completion record. A request without a bound instance is never closed by a schedule
    // search, because a manual dispatch that raced another start could otherwise be attributed to another run.
    private static async Task ReconcileAsync(Top100Store store, CollectionScheduler scheduler,
        IReadOnlyList<Top100RunRecord> openRuns, CancellationToken ct)
    {
        foreach (var run in openRuns)
        {
            if (!run.IsOpen || run.BoundInstanceId is not { } instanceId) continue;
            var evidence = await scheduler.ReadTop100EvidenceAsync(instanceId, run.RunId, run.RequestId,
                run.ProjectId, run.SiteCode, ct);
            if (!evidence.Terminal) continue;

            var stopped = evidence.Stopped;
            await store.FinalizeRunAsync(new Top100RunFinal(run.RunId, run.RequestId,
                stopped ? "stopped" : evidence.Verified ? "completed" : "failed",
                ParseMoment(evidence.FinishedAt) ?? DateTimeOffset.UtcNow,
                ParseMoment(evidence.StartedAt),
                stopped ? "STOPPED_BY_USER" : evidence.Verified ? null : "top100NotVerified",
                evidence.Verified ? null : evidence.Problem,
                evidence.Notes, evidence.Progress, stopped), ct);
        }
    }

    // ------------------------------------------------------------------ snapshots

    private static async Task<IResult> QuerySnapshots(WorkbenchDbContext db, string? projectId, string? siteCode,
        string? categoryConfigId, string? providerId, string? date, string? from, string? to, int? limit, int? offset,
        CancellationToken ct)
    {
        var take = limit ?? OperationsCatalog.Top100DefaultPageSize;
        if (take is < 1 or > OperationsCatalog.Top100MaxPageSize)
            return BadRequest("invalidLimit", $"limit 必须在 1 到 {OperationsCatalog.Top100MaxPageSize} 之间。");
        var skip = offset ?? 0;
        if (skip < 0) return BadRequest("invalidOffset", "offset 不能为负数。");
        if (string.IsNullOrWhiteSpace(projectId))
            return BadRequest("invalidBody", "查询必须包含 projectId。");
        if (siteCode is not null && !OperationsCatalog.IsSite(siteCode))
            return BadRequest("invalidSite", "站点只能是 UK/DE/FR/IT/ES。");
        if (providerId is not null && !OperationsCatalog.IsTop100Provider(providerId))
            return BadRequest("invalidProvider", "Top100 数据源只能是 sellersprite 或 sorftime-legacy。");

        // TODAY is the default window; an explicit date or an inclusive range selects history. Mixing them is refused
        // instead of being silently reinterpreted.
        var today = OperationsCatalog.BusinessDate(DateTimeOffset.UtcNow);
        string? effectiveDate = null;
        string? effectiveFrom = null;
        string? effectiveTo = null;
        if (date is not null && (from is not null || to is not null))
            return BadRequest("invalidRange", "date 不能与 from/to 同时使用。");
        if (date is not null)
        {
            if (!TryDate(date, out var exact)) return BadRequest("invalidDate", "date 必须是 yyyy-MM-dd。");
            effectiveDate = Top100Reads.IsoDate(exact);
        }
        else if (from is not null || to is not null)
        {
            if (!TryDate(from, out var startDate)) return BadRequest("invalidDate", "from 必须是 yyyy-MM-dd。");
            if (!TryDate(to, out var endDate)) return BadRequest("invalidDate", "to 必须是 yyyy-MM-dd。");
            if (endDate < startDate) return BadRequest("invalidRange", "to 不能早于 from。");
            if (endDate.DayNumber - startDate.DayNumber + 1 > OperationsCatalog.Top100MaxRangeDays)
                return BadRequest("invalidRange", $"日期区间最多 {OperationsCatalog.Top100MaxRangeDays} 天。");
            effectiveFrom = Top100Reads.IsoDate(startDate);
            effectiveTo = Top100Reads.IsoDate(endDate);
        }
        else
        {
            effectiveDate = Top100Reads.IsoDate(today);
        }

        var query = new Top100Reads.SnapshotQuery(projectId, siteCode, categoryConfigId, providerId, effectiveDate,
            effectiveFrom, effectiveTo, take, skip);
        try
        {
            if (!await Top100Reads.InstalledAsync(db, ct))
                return DataLayerUnavailable();
            var (rows, hasMore) = await Top100Reads.QueryAsync(db, query, ct);
            return Results.Ok(new
            {
                snapshots = rows.Select(SnapshotDto).ToArray(),
                limit = take,
                offset = skip,
                hasMore,
                queryEcho = new
                {
                    projectId, siteCode, categoryConfigId, providerId,
                    date = effectiveDate, from = effectiveFrom, to = effectiveTo,
                },
                businessTimeZone = OperationsCatalog.BusinessTimeZone,
                businessDate = Top100Reads.IsoDate(today),
                asOf = Moment(DateTimeOffset.UtcNow),
            });
        }
        catch (Exception ex) when (Top100Reads.IsInstalledException(ex)) { return DataLayerUnavailable(); }
    }

    private static async Task<IResult> ReadSnapshot(WorkbenchDbContext db, string snapshotId,
        CancellationToken ct)
    {
        try
        {
            if (!await Top100Reads.InstalledAsync(db, ct)) return DataLayerUnavailable();
            var snapshot = await Top100Reads.FindAsync(db, snapshotId, ct);
            if (snapshot is null) return NotFound("snapshotNotFound", "Top100 快照不存在。");
            // listingDays is TODAY (Asia/Shanghai) minus listed_at, also when a historical snapshot is read.
            var today = OperationsCatalog.BusinessDate(DateTimeOffset.UtcNow);
            var products = await Top100Reads.ReadProductsAsync(db, snapshotId, today, ct);
            // The published row ALREADY holds the immutable identity of the run that published it (config_id,
            // category_node_id, category_path, label_at_collection, run_id, and per-product source linkage), so history
            // stays truthful after the configuration was edited or deleted without a second read of ops.top100_run.
            return Results.Ok(new { snapshot = SnapshotDetailDto(snapshot, products) });
        }
        catch (Exception ex) when (Top100Reads.IsInstalledException(ex)) { return DataLayerUnavailable(); }
    }

    // The ONE construction of the snapshot detail payload. It is the object the endpoint really returns (serialised by
    // the framework's camelCase web defaults), extracted (public for the offline check, not an API route) so that check
    // can serialise THAT object instead of a hand-copied payload: a duplicated JSON property name is a runtime 500
    // under minimal-API response writing, so the check must see the exact shapes, and this builder must stay the only
    // place they are spelled out.
    public static object SnapshotDetailDto(Top100Reads.SnapshotRow snapshot, Top100Reads.ProductRow[] products) => new
    {
        snapshotId = snapshot.SnapshotId,
        projectId = snapshot.ProjectId,
        siteCode = snapshot.SiteCode,
        siteLabel = OperationsCatalog.SiteLabel(snapshot.SiteCode),
        businessDate = snapshot.BusinessDate,
        // The category identity of the run at collection: the immutable values stored with the snapshot itself.
        configId = snapshot.ConfigId,
        categoryLabelAtCollection = snapshot.LabelAtCollection,
        providerId = snapshot.ProviderId,
        providerName = OperationsCatalog.FindTop100Provider(snapshot.ProviderId)?.ProviderName,
        interfaceId = snapshot.InterfaceId,
        categoryNodeId = snapshot.CategoryNodeId,
        categoryPath = snapshot.CategoryPath,
        rankKind = snapshot.RankKind,
        rankKindLabel = OperationsCatalog.Top100RankKindLabel(snapshot.ProviderId),
        currency = OperationsCatalog.SiteCurrency(snapshot.SiteCode),
        expectedCount = snapshot.ExpectedCount,
        productCount = snapshot.ProductCount,
        pageCount = snapshot.PageCount,
        collectedAt = snapshot.CollectedAt,
        publishedAt = snapshot.PublishedAt,
        completeness = snapshot.Completeness,
        runId = snapshot.RunId,
        // Raw evidence linkage: the exact stored response of every product row (never exposed elsewhere).
        rawResponseIds = products.Select(product => product.SourceResponseId).OfType<long>().Distinct().Order().ToArray(),
        products = products.Select(product => ProductDto(snapshot, product)).ToArray(),
    };

    // ------------------------------------------------------------------ helpers

    private static async Task<(ProjectRecord? Project, IResult? Error)> ResolveScopeAsync(OperationsStore store,
        string? projectId, string siteCode, CancellationToken ct)
    {
        var project = projectId is null ? null : await store.FindProjectAsync(projectId, ct);
        if (project is null) return (null, NotFound("projectNotFound", "项目不存在或已删除。"));
        if (!OperationsCatalog.IsSite(siteCode)) return (null, BadRequest("invalidSite", "站点只能是 UK/DE/FR/IT/ES。"));
        if (!project.Sites.Contains(siteCode, StringComparer.Ordinal))
            return (null, BadRequest("siteNotInProject", $"站点 {siteCode} 不属于项目「{project.Name}」。"));
        var scope = await store.FindScopeAsync(project.ProjectId, siteCode, ct);
        if (scope is null || scope.Removed) return (null, NotFound("scopeNotFound", "该站点已从项目移除。"));
        return (project, null);
    }

    private static async Task<int> ActiveCredentialCountAsync(OperationsStore operations, string? providerId,
        CancellationToken ct)
    {
        if (providerId is null) return 0;
        var credentials = await operations.ListCredentialsAsync(ct);
        return credentials.Count(credential =>
            string.Equals(credential.ProviderId, providerId, StringComparison.Ordinal) && credential.State == "active");
    }

    // A block is reported before any dispatch; the refresh endpoint repeats the same checks itself. The scheduler
    // readiness of the daily `--scheduled` task is one of those checks on the READ path only (it is null on the PUT
    // echo): a scope whose daily task is missing, ambiguous, drifted, disabled or in another time zone is reported as
    // blocked with that exact reason instead of looking ready.
    private static object? BlockFor(Top100ConfigurationRecord config, int activeCredentials, Top100RunRecord? openRun,
        CollectionScheduler.Top100ScheduleReadiness? schedule = null)
    {
        if (!config.Enabled) return Block("top100Paused", "此范围的 Top100 采集已暂停。");
        var provider = OperationsCatalog.FindTop100Provider(config.ProviderId);
        if (provider is null) return Block("invalidProviderForTop100", "该配置的数据源不提供已确认的类目 BestSeller 接口。");
        if (!string.Equals(provider.ContractState, "documented", StringComparison.Ordinal))
            return Block("categoryUnconfirmed",
                provider.UnavailableReason ?? "数据源类目 BestSeller 接口契约未确认，已在计费调用前拒绝。");
        if (activeCredentials == 0) return Block("credentialsMissing", "该数据源在共享服务中没有可用密钥。");
        if (openRun is not null) return Block("activeRun", "此范围已有进行中的 Top100 运行。");
        if (schedule is { Ready: false })
            return Block(schedule.BlockCode ?? "notConfigured", schedule.Reason ?? "每日更新调度尚未就绪。");
        return null;
    }

    private static object ConfigurationDto(Top100ConfigurationRecord config, string projectName,
        Top100RunRecord? openRun, Top100RunRecord? lastRun, Top100Reads.SnapshotRow? lastSnapshot, object? block,
        bool installed, Top100Reads.SnapshotRow? openSnapshot = null, Top100Reads.SnapshotRow? lastRunSnapshot = null,
        CollectionScheduler.Top100ScheduleReadiness? schedule = null)
    {
        var provider = OperationsCatalog.FindTop100Provider(config.ProviderId);
        return new
        {
            configId = config.ConfigId,
            projectId = config.ProjectId,
            projectName,
            siteCode = config.SiteCode,
            siteLabel = OperationsCatalog.SiteLabel(config.SiteCode),
            // The name of a configuration IS the current project name (the stored label is only the value captured when
            // the row was last saved), so a project rename is reflected on the next read without rewriting history.
            label = projectName,
            providerId = config.ProviderId,
            providerName = provider?.ProviderName,
            interfaceId = provider?.InterfaceId,
            categoryNodeId = config.CategoryNodeId,
            categoryPath = config.CategoryPath,
            categoryIdentity = OperationsCatalog.CategoryIdentity(config.CategoryNodeId, config.CategoryPath),
            enabled = config.Enabled,
            state = config.State,
            createdAt = Moment(config.CreatedAt),
            updatedAt = Moment(config.UpdatedAt),
            openRun = openRun is null ? null : RunDto(openRun, openSnapshot),
            lastRun = lastRun is null ? null : RunDto(lastRun, lastRunSnapshot),
            lastSnapshot = lastSnapshot is null ? null : SnapshotDto(lastSnapshot),
            dispatchBlock = block,
            categoryConfirmation = new
            {
                state = string.Equals(provider?.ContractState, "documented", StringComparison.Ordinal)
                    ? "confirmed" : "unconfirmed",
                unavailableReason = string.Equals(provider?.ContractState, "documented", StringComparison.Ordinal)
                    ? null : provider?.UnavailableReason,
            },
            interfaceState = provider?.ContractState,
            dataLayer = installed ? "installed" : "unavailable",
            // The daily schedule as the scheduler reports it (read-only). `null` only on the PUT echo, which does not
            // inspect the scheduler; GET always carries it so a scope is never called ready on credentials alone.
            schedule = schedule is null ? null : new
            {
                ready = schedule.Ready,
                blockCode = schedule.BlockCode,
                unavailableReason = schedule.Reason,
                taskId = schedule.TaskId,
                taskName = schedule.TaskName,
                cron = schedule.Cron,
                taskTimeZone = schedule.TaskTimeZone,
                runtimeTimeZone = schedule.RuntimeTimeZone,
                scheduleKind = schedule.ScheduleKind,
                taskCommand = CollectionScheduler.Top100ScheduledCommand,
                businessTimeZone = OperationsCatalog.BusinessTimeZone,
            },
            businessTimeZone = OperationsCatalog.BusinessTimeZone,
            businessDate = Top100Reads.IsoDate(OperationsCatalog.BusinessDate(DateTimeOffset.UtcNow)),
            asOf = Moment(DateTimeOffset.UtcNow),
        };
    }

    // `snapshot` is the run's own immutable publication, resolved from the read model (mart, yfn_reader). The ops run
    // shell holds no privilege on core/mart, so the id is passed in instead of being joined into the run query.
    private static object RunDto(Top100RunRecord run, Top100Reads.SnapshotRow? snapshot = null) => new
    {
        runId = run.RunId,
        requestId = run.RequestId,
        moduleKey = OperationsCatalog.Top100Module,
        projectId = run.ProjectId,
        siteCode = run.SiteCode,
        siteLabel = OperationsCatalog.SiteLabel(run.SiteCode),
        channel = run.Channel,
        providerId = run.ProviderId,
        interfaceId = run.InterfaceId,
        categoryConfigId = run.ConfigId,
        categoryLabel = run.Label,
        categoryNodeId = run.CategoryNodeId,
        categoryPath = run.CategoryPath,
        state = run.State,
        requestedAt = Moment(run.RequestedAt),
        startedAt = run.StartedAt is { } started ? Moment(started) : null,
        finishedAt = run.FinishedAt is { } finished ? Moment(finished) : null,
        progress = run.Progress,
        businessDate = run.BusinessDate is { } date ? Top100Reads.IsoDate(date) : null,
        snapshotId = run.SnapshotId ?? snapshot?.SnapshotId,
        stopRequestedAt = run.StopRequestedAt is { } stop ? Moment(stop) : null,
        errorCode = run.ErrorCode,
        errorMessage = run.ErrorMessage,
        notes = run.Notes,
        warnings = Array.Empty<string>(),
        businessTimeZone = OperationsCatalog.BusinessTimeZone,
    };

    private static object SnapshotDto(Top100Reads.SnapshotRow snapshot) => new
    {
        snapshotId = snapshot.SnapshotId,
        projectId = snapshot.ProjectId,
        siteCode = snapshot.SiteCode,
        siteLabel = OperationsCatalog.SiteLabel(snapshot.SiteCode),
        businessDate = snapshot.BusinessDate,
        categoryConfigId = snapshot.ConfigId,
        categoryLabelAtCollection = snapshot.LabelAtCollection,
        providerId = snapshot.ProviderId,
        providerName = OperationsCatalog.FindTop100Provider(snapshot.ProviderId)?.ProviderName,
        interfaceId = snapshot.InterfaceId,
        categoryNodeIdAtCollection = snapshot.CategoryNodeId,
        categoryPathAtCollection = snapshot.CategoryPath,
        rankKind = snapshot.RankKind,
        expectedCount = snapshot.ExpectedCount,
        productCount = snapshot.ProductCount,
        pageCount = snapshot.PageCount,
        collectedAt = snapshot.CollectedAt,
        publishedAt = snapshot.PublishedAt,
        runId = snapshot.RunId,
        completeness = snapshot.Completeness,
    };

    private static object ProductDto(Top100Reads.SnapshotRow snapshot, Top100Reads.ProductRow product) => new
    {
        position = product.Position,
        rank = product.Rank,
        majorCategoryRank = product.MajorCategoryRank,
        minorCategoryRank = product.MinorCategoryRank,
        minorCategoryName = product.MinorCategoryName,
        imageUrl = product.ImageUrl,
        asin = product.Asin,
        // Derived here, never taken from upstream: a fixed site domain and an ASIN shaped like a real ASIN only.
        asinUrl = OperationsCatalog.AsinUrl(snapshot.SiteCode, product.Asin),
        brand = product.Brand,
        price = product.Price,
        currency = product.Currency ?? OperationsCatalog.SiteCurrency(snapshot.SiteCode),
        rating = product.Rating,
        reviewCount = product.ReviewCount,
        listedAt = product.ListedAt,
        listingDays = product.ListingDays,
        fulfillment = product.Fulfillment,
        hasAPlus = product.HasAPlus,
        hasVideo = product.HasVideo,
        rawProductIndex = product.RawProductIndex,
        // SellerSprite parent ASIN and unit sales, projected by migration 0021 out of the stored raw evidence. They stay
        // null for any other provider, for a fractional/invalid value and for an evidence row that does not match
        // exactly; no value is ever guessed from revenue, from the parent figure or from another snapshot. Units are
        // integral decimal STRINGS, so nothing is rounded and no int/float overflow is possible on the wire.
        parentAsin = product.ParentAsin,
        parentMonthlySales = product.ParentMonthlySales,
        childSales30d = product.ChildSales30d,
    };

    // One spelling of the naming rule: a saved Top100 configuration is named after the project it belongs to, so the
    // name shown on this screen can never disagree with the current project name. Project names are already validated
    // at 1..120 characters where a project is created or renamed — the same bound as `MaxTop100LabelLength` — so this
    // derivation neither truncates a name nor introduces a restriction of its own.
    public static string ConfigurationLabelFor(string projectName) => projectName.Trim();

    private static bool IsValidCategoryNodeId(string value) =>
        value.Length is >= 1 and <= OperationsCatalog.MaxCategoryNodeIdLength
        && !value.Any(character => char.IsWhiteSpace(character) || character == ':');

    private static object Block(string blockCode, string reason) => new { blockCode, unavailableReason = reason };

    private static string Moment(DateTimeOffset value) =>
        value.ToOffset(TimeSpan.FromHours(8)).ToString("yyyy-MM-ddTHH:mm:sszzz", CultureInfo.InvariantCulture);

    private static DateTimeOffset? ParseMoment(string? value) =>
        value is not null && DateTimeOffset.TryParse(value, CultureInfo.InvariantCulture,
            DateTimeStyles.AssumeUniversal, out var parsed) ? parsed : null;

    private static bool TryDate(string? value, out DateOnly date) =>
        DateOnly.TryParseExact(value, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out date)
        && value is { Length: 10 };

    private static IResult BadRequest(string code, string detail) =>
        Results.Json(new { title = code, detail }, statusCode: StatusCodes.Status400BadRequest);

    private static IResult NotFound(string code, string detail) =>
        Results.Json(new { title = code, detail }, statusCode: StatusCodes.Status404NotFound);

    private static IResult Conflict(string blockCode, string reason) =>
        Results.Json(new { blockCode, title = blockCode, unavailableReason = reason },
            statusCode: StatusCodes.Status409Conflict);

    private static IResult Unavailable(OperationsStore store) => Unavailable(store.Problem ?? "配置数据层不可用。");

    private static IResult Unavailable(string reason) =>
        Results.Json(new { title = "operationsDataLayerUnavailable", unavailableReason = reason, detail = reason },
            statusCode: StatusCodes.Status503ServiceUnavailable);

    private static IResult DataLayerUnavailable() =>
        Results.Json(new
        {
            title = "top100DataLayerUnavailable",
            unavailableReason = Top100Reads.InstalledReasonText,
            detail = Top100Reads.InstalledReasonText,
        }, statusCode: StatusCodes.Status503ServiceUnavailable);
}
