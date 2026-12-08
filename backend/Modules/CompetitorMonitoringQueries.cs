using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

// Competitor monitoring: one independent watchlist per project+site, a daily snapshot of every watched ASIN.
//
// Configuration is written through the dedicated ops connection (`OperationsConfig`) and the snapshots are read from
// mart through the reader connection (`Workbench`). NO endpoint here contacts a provider: adding an ASIN, enabling or
// disabling it, removing it and reading any saved date are local operations only. The daily 09:10 Asia/Shanghai
// collection is owned by the Qinglong task (collectors/competitor_monitoring.py).
//
// Snapshot rows are addressed by the collection business day, never by "the latest row": a saved date shows only what
// was stored for that date, so yesterday's price or rank is never presented as today's. A disabled or not yet
// collected ASIN keeps its card with status `disabled`/`noData` and null daily metrics — today's card of a disabled
// target shows nothing even if it was collected earlier today — while any saved past date stays readable because the
// snapshot tables are append-only and never filtered by the current watchlist.
public static class CompetitorMonitoringQueries
{
    public const string ModuleKey = "competitorMonitoring";
    public const string Schedule = "10 9 * * *";

    private const string SnapshotView = "mart.competitor_snapshot_daily";

    public static void MapCompetitorMonitoringQueries(this WebApplication app)
    {
        app.MapGet("/api/operations/competitor-monitoring/config/{projectId}/{siteCode}", ReadConfig);
        app.MapPut("/api/operations/competitor-monitoring/config/{projectId}/{siteCode}", SaveConfig);
        app.MapGet("/api/operations/competitor-monitoring/products", QueryProducts);
        // One immediate, operator-confirmed snapshot of the saved enabled targets of this scope. It writes a durable
        // request row and asks the scheduler for exactly one manual run; it never creates scheduled work.
        app.MapPost("/api/operations/competitor-monitoring/refresh", Refresh);
        // Read-only status of one accepted request; never starts or repeats a collection.
        app.MapGet("/api/operations/competitor-monitoring/runs/{requestId}", ReadRun);
    }

    // ------------------------------------------------------------------ request bodies
    public sealed record ItemWrite(string? Asin, bool? Enabled);

    public sealed record ConfigurationWrite(ItemWrite[]? Items);

    public sealed record Item(string Asin, bool Enabled);

    public sealed record Configuration(string ProjectId, string SiteCode, Item[] Items, DateTimeOffset? UpdatedAt);

    // One watched ASIN of the requested collection day; `status` says whether the card has a stored snapshot.
    public sealed record Product(string Asin, bool Enabled, string Status, string? DataDate, string? ImageUrl,
        string? Title, string? Price, string? PriceBasis, string Currency, string? Coupon, JsonElement SubcategoryRanks,
        string? ProviderId, string? SourceUpdatedAt, string? CollectedAt);

    public sealed record RefreshWrite(string? ProjectId, string? SiteCode);

    // The two interfaces this module attributes a snapshot to; the request row of a manual collection names the same
    // primary interface the collector resolves, taken from the single catalog so it can never drift.
    private const string PrimaryProvider = "sellersprite";
    private const string FallbackProvider = "sorftime-legacy";

    private static string InterfaceOf(string providerId) =>
        OperationsCatalog.CompetitorProviders.First(provider => provider.ProviderId == providerId).InterfaceId;

    // A manual request whose scheduler instance never appeared cannot be proven finished. The bounded policy itself is
    // shared with the keyword monitor (MonitoringManualRuns), so both modules close a never-started request the same way.
    private const string UnstartedMessage =
        "手动刷新已受理，但调度器未出现任何对应的运行实例；未自动重试，请检查手动竞品监控任务。";

    private static IResult Error(int status, string code, string message) => Results.Json(new { code, message }, statusCode: status);

    // 0023 not applied (or applied without the grants this role needs) is a deployment condition, not a server fault.
    private static bool DataError(Exception ex) => ex is PostgresException { SqlState: "42P01" or "42703" or "42501" or "3F000" };

    private static IResult Unavailable() => Error(503, "competitorMonitoringUnavailable",
        "竞品监控数据层尚未启用：请应用 database/migrations/0023_competitor_monitoring.sql 迁移并配置每日 09:10 青龙任务。");

    private static DateOnly Today() => OperationsCatalog.BusinessDate(DateTimeOffset.UtcNow);

    // ------------------------------------------------------------------ scope

    // Every read and every write resolves the real scope first: UK/DE/FR/IT/ES only, an existing project, and a site
    // that belongs to that project and was not removed from it.
    private static async Task<IResult?> Scope(OperationsStore store, string projectId, string siteCode, CancellationToken ct)
    {
        if (!OperationsCatalog.IsSite(siteCode)) return Error(400, "invalidSite", "站点只能是 UK/DE/FR/IT/ES。");
        var project = await store.FindProjectAsync(projectId, ct);
        if (project is null || !project.Sites.Contains(siteCode, StringComparer.Ordinal))
            return Error(404, "scopeNotFound", "项目或站点不存在。");
        return null;
    }

    // ------------------------------------------------------------------ configuration

    private static async Task<Configuration> Load(NpgsqlConnection conn, string projectId, string siteCode,
        CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand(
            "SELECT asin, enabled, updated_at FROM ops.competitor_monitor_configuration " +
            "WHERE project_id=@project AND site_code=@site ORDER BY position ASC, asin ASC", conn);
        cmd.Parameters.AddWithValue("project", projectId);
        cmd.Parameters.AddWithValue("site", siteCode);
        var items = new List<Item>();
        DateTimeOffset? updatedAt = null;
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            items.Add(new Item(reader.GetString(0), reader.GetBoolean(1)));
            var moment = reader.GetFieldValue<DateTimeOffset>(2);
            if (updatedAt is null || moment > updatedAt) updatedAt = moment;
        }
        return new Configuration(projectId, siteCode, [.. items], updatedAt);
    }

    private static async Task<IResult> ReadConfig(OperationsStore store, string projectId, string siteCode,
        CancellationToken ct)
    {
        try
        {
            var error = await Scope(store, projectId, siteCode, ct);
            if (error is not null) return error;
            await using var conn = await store.OpenAsync(ct);
            var config = await Load(conn, projectId, siteCode, ct);
            await using var cmd = new NpgsqlCommand(
                "SELECT request_id, state, error_code, finished_at, requested_at FROM ops.refresh_request " +
                "WHERE project_id=@project AND site_code=@site AND module_key=@module " +
                "ORDER BY requested_at DESC LIMIT 1", conn);
            cmd.Parameters.AddWithValue("project", projectId);
            cmd.Parameters.AddWithValue("site", siteCode);
            cmd.Parameters.AddWithValue("module", ModuleKey);
            // The latest run of the scope is only a summary: an accepted one-off request is identified by its own
            // requestId, so the client can follow that exact run instead of guessing which run is open.
            object? lastRun = null;
            await using (var reader = await cmd.ExecuteReaderAsync(ct))
                if (await reader.ReadAsync(ct))
                    lastRun = new
                    {
                        requestId = reader.GetString(0),
                        state = reader.GetString(1),
                        errorCode = reader.IsDBNull(2) ? null : reader.GetString(2),
                        finishedAt = reader.IsDBNull(3) ? (DateTimeOffset?)null : reader.GetFieldValue<DateTimeOffset>(3),
                        requestedAt = reader.GetFieldValue<DateTimeOffset>(4),
                    };
            return Results.Ok(new
            {
                config,
                businessDate = IsoDate(Today()),
                schedule = Schedule,
                timeZone = OperationsCatalog.BusinessTimeZone,
                lastRun,
            });
        }
        catch (OperationsStore.StoreUnavailableException) { return Unavailable(); }
        catch (Exception ex) when (DataError(ex)) { return Unavailable(); }
    }

    // ASINs are uppercase and exactly ten alphanumerics; a repeated ASIN is refused instead of silently merged, so the
    // stored position and the user's list order stay one-to-one. An omitted `enabled` is false: a new entry never
    // starts a paid collection without an explicit true.
    public static Item[] Normalize(ConfigurationWrite body)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var items = new List<Item>();
        foreach (var write in body.Items ?? [])
        {
            var asin = (write.Asin ?? "").Trim().ToUpperInvariant();
            if (asin.Length == 0) throw new ArgumentException("ASIN 不能为空，一行一个。");
            if (!Regex.IsMatch(asin, "^[A-Z0-9]{10}$")) throw new ArgumentException("ASIN 必须是 10 位英文字母或数字。");
            if (!seen.Add(asin)) throw new ArgumentException("同一 ASIN 不能重复出现：" + asin);
            items.Add(new Item(asin, write.Enabled ?? false));
        }
        return [.. items];
    }

    private static async Task<IResult> SaveConfig(OperationsStore store, string projectId, string siteCode,
        ConfigurationWrite? body, CancellationToken ct)
    {
        if (body is null) return Error(400, "invalidBody", "保存竞品监控设置需要一个 JSON 请求体。");
        try
        {
            var error = await Scope(store, projectId, siteCode, ct);
            if (error is not null) return error;
            var items = Normalize(body);
            await using var conn = await store.OpenAsync(ct);
            await using var transaction = await conn.BeginTransactionAsync(ct);
            // The watchlist is the submitted list: an absent ASIN removes its monitoring configuration only. The raw
            // response and the normalized snapshots of that ASIN are in other schemas and are never touched here.
            await using (var delete = new NpgsqlCommand(
                "DELETE FROM ops.competitor_monitor_configuration " +
                "WHERE project_id=@project AND site_code=@site AND NOT (asin = ANY(@asins))", conn, transaction))
            {
                delete.Parameters.AddWithValue("project", projectId);
                delete.Parameters.AddWithValue("site", siteCode);
                delete.Parameters.AddWithValue("asins", items.Select(item => item.Asin).ToArray());
                await delete.ExecuteNonQueryAsync(ct);
            }
            for (var position = 0; position < items.Length; position++)
            {
                await using var upsert = new NpgsqlCommand(
                    "INSERT INTO ops.competitor_monitor_configuration " +
                    "(project_id, site_code, asin, enabled, position) VALUES (@project, @site, @asin, @enabled, @position) " +
                    "ON CONFLICT (project_id, site_code, asin) DO UPDATE SET enabled=EXCLUDED.enabled, " +
                    "position=EXCLUDED.position, updated_at=now()", conn, transaction);
                upsert.Parameters.AddWithValue("project", projectId);
                upsert.Parameters.AddWithValue("site", siteCode);
                upsert.Parameters.AddWithValue("asin", items[position].Asin);
                upsert.Parameters.AddWithValue("enabled", items[position].Enabled);
                upsert.Parameters.AddWithValue("position", position);
                await upsert.ExecuteNonQueryAsync(ct);
            }
            await transaction.CommitAsync(ct);
            return Results.Ok(new { config = await Load(conn, projectId, siteCode, ct) });
        }
        catch (ArgumentException ex) { return Error(400, "invalidConfiguration", ex.Message); }
        catch (OperationsStore.StoreUnavailableException) { return Unavailable(); }
        catch (Exception ex) when (DataError(ex)) { return Unavailable(); }
    }

    // ------------------------------------------------------------------ immediate manual collection

    // One immediate snapshot of this exact scope. The watchlist (saved enabled targets), the credential ring and the
    // open run of the scope are validated here; the scheduler gate then answers whether the manual entry can be started
    // exactly once. Every refusal happens BEFORE the request row and before any billable provider call.
    private static async Task<IResult> Refresh(OperationsStore store, CollectionScheduler scheduler, RefreshWrite? body,
        CancellationToken ct)
    {
        var projectId = body?.ProjectId;
        var siteCode = body?.SiteCode;
        if (string.IsNullOrWhiteSpace(projectId) || siteCode is null)
            return Error(400, "invalidBody", "请求必须包含 projectId 与 siteCode。");
        try
        {
            var error = await Scope(store, projectId, siteCode, ct);
            if (error is not null) return error;
            // The configuration is read and the connection released BEFORE any remote call.
            Configuration config;
            await using (var conn = await store.OpenAsync(ct))
                config = await Load(conn, projectId, siteCode, ct);

            // Either source may serve the snapshot, exactly like the collector's primary-then-fallback policy; a scope
            // with no usable key in either ring would only produce a guaranteed failed run.
            var credentials = await store.ListCredentialsAsync(ct);
            var usable = credentials.Any(credential => credential.State == "active" &&
                (credential.ProviderId == PrimaryProvider || credential.ProviderId == FallbackProvider));
            // The partial unique index already refuses a second open request of this scope+module, so a manual start can
            // never overlap the same day's scheduled run and two concurrent starts cannot both win.
            var openRun = await store.FindOpenRequestAsync(projectId, siteCode, ModuleKey, ct) is not null;
            if (RefreshRefusal(config, usable, openRun) is { } refusal) return Error(409, refusal.Code, refusal.Message);

            var gate = await scheduler.CheckCompetitorManualAsync(ct);
            if (!gate.Pass) return Error(409, gate.BlockCode ?? "other", gate.Reason ?? "刷新被拒绝。");

            // The baseline instance list is captured and persisted WITH the request row, i.e. before the single run
            // request, so a later reconciliation never treats a default empty baseline as if an old instance could
            // belong to this request.
            var prepared = await scheduler.PrepareCompetitorLaunchAsync(gate, ct);
            if (prepared.StatusCode != 200)
                return Error(prepared.StatusCode == 0 ? 409 : prepared.StatusCode, prepared.BlockCode ?? "other",
                    prepared.Reason ?? "刷新被拒绝。");

            var requestId = "cmq_" + Guid.NewGuid().ToString("N");
            try
            {
                await store.InsertRequestAsync(new RequestInsert(requestId, projectId, siteCode, ModuleKey, "manual",
                    PrimaryProvider, InterfaceOf(PrimaryProvider), DateTimeOffset.UtcNow, 1, prepared.TaskId,
                    prepared.BaselineInstanceIds), ct);
            }
            catch (OperationsStore.RequestConflictException)
            {
                return Error(409, "activeRun", "此范围已有进行中的竞品监控运行（手动或每日）。");
            }

            // From here the intent is durable: the launch and its binding are not tied to the caller's cancellation.
            var launch = await scheduler.LaunchCompetitorManualAsync(prepared, CancellationToken.None);
            if (launch.StatusCode != 200)
            {
                await store.FinalizeRequestAsync(new RequestFinal(requestId, "failed", DateTimeOffset.UtcNow, null, null,
                    null, launch.BlockCode ?? "other", launch.Reason ?? "刷新被拒绝。",
                    [launch.BlockCode ?? "dispatchRefused"], "[]", null), CancellationToken.None);
                return Error(409, launch.BlockCode ?? "other", launch.Reason ?? "刷新被拒绝。");
            }

            await store.RecordLaunchAsync(requestId, prepared.BaselineInstanceIds, launch.InstanceId, CancellationToken.None);
            var stored = await store.FindRequestAsync(requestId, ct) ?? throw new OperationsStore.StoreUnavailableException(
                "竞品监控请求写入后无法读取。");
            return Results.Ok(new { projectId, siteCode, run = RunDto(stored), warnings = launch.Warnings });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Error(503, "competitorMonitoringUnavailable", ex.SafeMessage); }
        catch (Exception ex) when (DataError(ex)) { return Unavailable(); }
    }

    // The refusal ladder of an immediate manual snapshot, in the order it is applied. Every step refuses BEFORE the
    // scheduler gate, the request row and any paid provider call. Pure, so the order and the codes are checked offline.
    public static (string Code, string Message)? RefreshRefusal(Configuration config, bool usableCredential, bool openRun)
    {
        if (config.Items.Length == 0)
            return ("noConfiguration", "此范围尚未保存竞品 ASIN 名单：刷新会在任何计费调用前被拒绝。");
        if (!config.Items.Any(item => item.Enabled))
            return ("noEnabledTargets", "此范围没有已启用的竞品 ASIN：刷新会在任何计费调用前被拒绝。");
        if (!usableCredential)
            return ("credentialsMissing", "卖家精灵与 Sorftime 在共享服务中都没有可用密钥：刷新会在任何计费调用前被拒绝。");
        if (openRun) return ("activeRun", "此范围已有进行中的竞品监控运行（手动或每日）。");
        return null;
    }

    // Status of ONE accepted request. It reads the local request row and only reconciles it with existing scheduler
    // evidence (the bound instance and its single completion record): no timer, no new run and no provider call.
    private static async Task<IResult> ReadRun(OperationsStore store, CollectionScheduler scheduler, string requestId,
        string? projectId, string? siteCode, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(projectId) || siteCode is null)
            return Error(400, "invalidBody", "必须提供 projectId 与 siteCode。");
        try
        {
            var error = await Scope(store, projectId, siteCode, ct);
            if (error is not null) return error;
            var run = await store.FindRequestAsync(requestId, ct);
            if (run is null || !string.Equals(run.ModuleKey, ModuleKey, StringComparison.Ordinal) ||
                !string.Equals(run.ProjectId, projectId, StringComparison.Ordinal) ||
                !string.Equals(run.SiteCode, siteCode, StringComparison.Ordinal))
                return Error(404, "runNotFound", "竞品监控运行不存在或不属于该项目站点。");
            var warnings = new List<string>();
            if (run.IsOpen) run = await ReconcileRunAsync(store, scheduler, run, warnings, ct);
            return Results.Ok(new { projectId, siteCode, run = RunDto(run), warnings });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Error(503, "competitorMonitoringUnavailable", ex.SafeMessage); }
        catch (Exception ex) when (DataError(ex)) { return Unavailable(); }
    }

    // Open requests are reconciled on read. Terminal evidence of the exact bound instance closes one, and the store
    // refuses that write unless the row is still open, so a row the collector terminalized meanwhile keeps its facts.
    // The bounded non-start policy is the ONLY time-based transition and it applies only to a request that provably
    // never started; ambiguous, unreadable, unbound-active or claimed evidence keeps the request open. Nothing is
    // resubmitted and no provider call is made here.
    private static async Task<RequestRecord> ReconcileRunAsync(OperationsStore store, CollectionScheduler scheduler,
        RequestRecord run, List<string> warnings, CancellationToken ct)
    {
        var inspection = await scheduler.InspectCompetitorRequestAsync(run.TaskId, run.BaselineInstanceIds,
            run.InstanceId, run.RequestId, run.ProjectId, run.SiteCode, run.RequestedAt, ct);
        if (inspection is null)
        {
            warnings.Add("调度器状态暂时无法读取；运行状态保持本地记录，未做任何重试。");
            return run;
        }
        warnings.AddRange(inspection.Warnings);
        if (inspection.InstanceId is { } bound && run.InstanceId != bound)
            await store.RecordLaunchAsync(run.RequestId, run.BaselineInstanceIds, bound, ct);

        if (inspection.Terminal)
        {
            await store.FinalizeRequestAsync(new RequestFinal(run.RequestId, inspection.Verified ? "completed" : "failed",
                MonitoringManualRuns.Moment(inspection.FinishedAt) ?? DateTimeOffset.UtcNow,
                MonitoringManualRuns.Moment(inspection.StartedAt), null, null,
                inspection.Verified ? null : inspection.ErrorCode ?? "competitorNotVerified",
                inspection.Verified ? null : inspection.Problem, inspection.Notes, "[]", inspection.Progress), ct);
            return await store.FindRequestAsync(run.RequestId, ct) ?? run;
        }

        var stored = await store.FindRequestAsync(run.RequestId, ct) ?? run;
        if (MonitoringManualRuns.CanCloseAsNeverStarted(stored, inspection.NoInstanceObserved,
                DateTimeOffset.UtcNow - stored.RequestedAt))
        {
            if (await MonitoringManualRuns.CloseUnstartedAsync(store, stored.RequestId, "competitorNotStarted",
                    UnstartedMessage, ct))
                warnings.Add("受理后未出现任何调度实例，已按“未开始”明确失败；未重试。");
            return await store.FindRequestAsync(stored.RequestId, ct) ?? stored;
        }
        return stored;
    }

    private static object RunDto(RequestRecord run) => new
    {
        requestId = run.RequestId,
        channel = run.Channel,
        state = run.State,
        requestedAt = run.RequestedAt,
        startedAt = run.StartedAt,
        finishedAt = run.FinishedAt,
        errorCode = run.ErrorCode,
        errorMessage = run.ErrorMessage,
        progress = run.Progress,
        notes = run.Notes,
        window = run.WindowFrom is { } from && run.WindowTo is { } to ? new { start = from, end = to } : null,
    };

    // ------------------------------------------------------------------ daily snapshots

    private static async Task<IResult> QueryProducts(OperationsStore store, WorkbenchDbContext db, string? projectId,
        string? siteCode, string? date, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(projectId)) return Error(400, "invalidProject", "查询需要 projectId。");
        if (siteCode is null) return Error(400, "invalidSite", "查询需要 siteCode。");
        if (!OperationsCatalog.IsSite(siteCode)) return Error(400, "invalidSite", "站点只能是 UK/DE/FR/IT/ES。");
        var today = Today();
        var day = today;
        if (date is not null && !DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture,
                DateTimeStyles.None, out day))
            return Error(400, "invalidDate", "日期无效，请使用 YYYY-MM-DD。");

        try
        {
            var error = await Scope(store, projectId, siteCode, ct);
            if (error is not null) return error;
            await using var conn = await store.OpenAsync(ct);
            var config = await Load(conn, projectId, siteCode, ct);

            // Exactly the requested collection day. No neighbouring day is read and no "latest available" row is
            // substituted, so an unsaved date is honestly empty instead of showing an older price as that day's.
            var rows = config.Items.Length == 0
                ? []
                : await Rows(db,
                    "SELECT asin, to_char(data_date, 'YYYY-MM-DD') AS data_date, provider_id, price::text AS price, " +
                    "price_basis, currency, coupon, image_url, title, subcategory_ranks::text AS subcategory_ranks, " +
                    "source_updated_at, collected_at FROM " + SnapshotView + " " +
                    "WHERE project_id=@project AND site_code=@site AND business_date=@date::date AND asin=ANY(@asins)",
                    new Dictionary<string, object?>(StringComparer.Ordinal)
                    {
                        ["project"] = projectId,
                        ["site"] = siteCode,
                        ["date"] = IsoDate(day),
                        ["asins"] = config.Items.Select(item => item.Asin).ToArray(),
                    }, ct);

            var byAsin = rows.ToDictionary(row => row.S("asin") ?? "", StringComparer.Ordinal);
            var siteCurrency = OperationsCatalog.SiteCurrency(siteCode);
            var items = config.Items
                .Select(item => Card(item, byAsin.GetValueOrDefault(item.Asin), siteCurrency, day, today))
                .ToArray();
            return Results.Ok(new
            {
                projectId,
                siteCode,
                date = IsoDate(day),
                businessDate = IsoDate(today),
                items,
            });
        }
        catch (OperationsStore.StoreUnavailableException) { return Unavailable(); }
        catch (Exception ex) when (DataError(ex)) { return Unavailable(); }
    }

    // A card always exists for a current watchlist entry. `available` means the requested day has a stored snapshot
    // that this card may show; a past day stays readable after the ASIN was disabled, because it really was collected
    // while the target was monitored. A target that is disabled TODAY shows no daily metrics at all, even when a row
    // was collected earlier today: the card must never present the data of a target that is not monitored as current.
    // The non-available states carry null metrics, never a zero price and never an older day's numbers.
    private static Product Card(Item item, Dictionary<string, object?>? row, string siteCurrency, DateOnly day,
        DateOnly today)
    {
        var status = CardStatus(row is not null, item.Enabled, day, today);
        var visible = status == "available" ? row : null;
        return new Product(
            item.Asin,
            item.Enabled,
            status,
            Field(visible, "data_date"),
            Field(visible, "image_url"),
            Field(visible, "title"),
            Field(visible, "price"),
            Field(visible, "price_basis"),
            Field(visible, "currency") ?? siteCurrency,
            Field(visible, "coupon"),
            Ranks(visible),
            Field(visible, "provider_id"),
            Moment(visible, "source_updated_at"),
            Moment(visible, "collected_at"));
    }

    // Pure status rule: a stored row is shown only while the target is enabled or for a day other than today.
    // Kept public and free of I/O so it can be checked offline without a database.
    public static string CardStatus(bool stored, bool enabled, DateOnly day, DateOnly today) =>
        stored && (enabled || day != today) ? "available" : enabled ? "noData" : "disabled";

    private static string? Field(Dictionary<string, object?>? row, string field) => row is null ? null : row.S(field);

    // Sub-category ranks are stored as the normalized JSON array of {name, code, rank}; the stored shape is returned
    // as-is so an unknown rank stays null instead of becoming a number the provider never reported.
    private static JsonElement Ranks(Dictionary<string, object?>? row)
    {
        var stored = Field(row, "subcategory_ranks");
        if (string.IsNullOrWhiteSpace(stored)) return JsonDocument.Parse("[]").RootElement.Clone();
        try { using var document = JsonDocument.Parse(stored); return document.RootElement.Clone(); }
        catch (JsonException) { return JsonDocument.Parse("[]").RootElement.Clone(); }
    }

    // The reader returns a `DateTime` for a UTC column and a `DateTimeOffset` for a moment that already carries its
    // offset; both are rendered in UTC so the API never re-localizes a stored instant.
    private static string? Moment(Dictionary<string, object?>? row, string field)
    {
        if (row is null || !row.TryGetValue(field, out var value)) return null;
        return value switch
        {
            DateTimeOffset moment => moment.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssK", CultureInfo.InvariantCulture),
            DateTime moment => DateTime.SpecifyKind(moment, DateTimeKind.Utc)
                .ToString("yyyy-MM-ddTHH:mm:ssK", CultureInfo.InvariantCulture),
            _ => null
        };
    }

    private static string IsoDate(DateOnly value) => value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
}
