using System.Globalization;
using System.Text.Json;
using Microsoft.Extensions.Configuration;

namespace Yfn.Workbench.Api.Modules;

// Fixed-capability collection seam for the three approved keys (Qinglong 2.21, sanitized protocol).
//
// Owned here: configuration validation, the live scheduler snapshot gate, one server-issued run identity
// per accepted start, and truthful reconciliation of the exact scheduler instance plus the single final
// completion record that the runner writes to that instance's log. ERP/raw-data work stays in Qinglong;
// no ETL, shell, SSH, command editing or remote writer lives here.
//
// Private section `Collection:Target` (absent or disabled => notConfigured, no remote call):
//   Enabled (bool, default false), BaseUri, ClientId, ClientSecret, TargetInstance, StatePath,
//   Capabilities: { <capabilityKey>: { TaskId, ExpectedCommand,
//                                      SourceTasks: [ { TaskId, ExpectedCommand } ] } }
//
// Historical backfill is paused by product decision, not audited complete: this seam never claims it.
public sealed partial class CollectionScheduler : IDisposable
{
    public const string SectionName = "Collection:Target";
    public const string BusinessTimeZone = "Asia/Shanghai";
    public static readonly string[] CapabilityKeys = { "recentTwoDayAdsSales", "todaySpSales", "salesYesterdayToday" };

    // Fourth, scope-aware capability of this same seam. It is optional: an absent mapping blocks only the market
    // traffic module with blockCode notConfigured, and the three fixed capabilities above keep their exact
    // behaviour, commands, receipts, windows and file-based run store. Its request/state rows live in
    // ops.refresh_request, which is the only status source of the operations dashboard.
    public const string MarketTrafficCapability = "marketTraffic";
    public const string MarketTrafficCommand = "yfn_new/yfn_market_traffic.py --capability marketTraffic";

    // Asia/Shanghai has no DST in the period these windows cover, so the business date is derived from a
    // fixed +08:00 offset instead of depending on the host time-zone database.
    private static readonly TimeSpan BusinessOffset = TimeSpan.FromHours(8);

    private const string BackfillDescription = "Historical backfill is paused; daily updates have priority.";
    private const string TodayProvisionalWarning =
        "Today's upstream values are provisional and may change until upstream reporting settles.";
    // Public only so the read-only health mapper can recognise this declared collector command verbatim; the value is
    // unchanged and no scheduling behaviour depends on the visibility.
    public const string FixedCommandPrefix = "yfn_new/yfn_fixed_window.py --capability ";

    private static readonly Dictionary<string, (string Label, string Window)> Presentation = new(StringComparer.Ordinal)
    {
        ["recentTwoDayAdsSales"] = ("Yesterday and today: advertising", "Yesterday and today (Asia/Shanghai): SP, SB and SD advertising; today is provisional."),
        ["todaySpSales"] = ("Today: SP advertising and sales", "Today (Asia/Shanghai): SP advertising and sales."),
        ["salesYesterdayToday"] = ("Yesterday and today: sales", "Yesterday and today (Asia/Shanghai): sales."),
    };

    private static readonly TimeSpan StatusCacheLifetime = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan DefaultTokenLifetime = TimeSpan.FromMinutes(5);
    private static readonly JsonSerializerOptions StoreJson = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true
    };

    private readonly ResolvedTarget _target;
    private readonly HttpClient _http;
    private readonly SemaphoreSlim _stateLock = new(1, 1);
    private readonly SemaphoreSlim _cacheLock = new(1, 1);
    private readonly SemaphoreSlim _tokenLock = new(1, 1);
    private QinglongClient? _client;
    private string? _token;
    private DateTimeOffset _tokenExpiry = DateTimeOffset.MinValue;
    private GateSnapshot? _gate;
    private DateTimeOffset _gateAt = DateTimeOffset.MinValue;

    public CollectionScheduler(IConfiguration configuration) : this(configuration, transport: null) { }

    private CollectionScheduler(IConfiguration configuration, HttpMessageHandler? transport)
    {
        _target = new ResolvedTarget();
        ResolvedTarget.Load(configuration, _target);
        // Redirects are disabled so credentials or a bearer token can never be forwarded off the pin.
        var handler = transport ?? new SocketsHttpHandler
        {
            AllowAutoRedirect = false,
            UseCookies = false,
            ConnectTimeout = TimeSpan.FromSeconds(5)
        };
        _http = new HttpClient(handler, disposeHandler: transport is null) { Timeout = TimeSpan.FromSeconds(10) };
    }

    // Focused checks need a fake transport without widening the public DI surface.
    public static CollectionScheduler WithTransport(IConfiguration configuration, HttpMessageHandler transport) =>
        new(configuration, transport);

    public void Dispose()
    {
        _http.Dispose();
        _stateLock.Dispose();
        _cacheLock.Dispose();
        _tokenLock.Dispose();
    }

    private QinglongClient Client => _client ??= new QinglongClient(_http, _target, EnsureTokenAsync);

    // Small per-client token cache: reused until its expiry (or a short default when none is sent).
    // A 401/403 is never retried; it surfaces as a blocked dispatch.
    private async Task<string> EnsureTokenAsync(CancellationToken ct)
    {
        await _tokenLock.WaitAsync(ct);
        try
        {
            if (_token is { } token && DateTimeOffset.UtcNow < _tokenExpiry) return token;
            var issued = await Client.RequestTokenAsync(ct);
            _token = issued.Token;
            _tokenExpiry = issued.ExpiresAt;
            return issued.Token;
        }
        finally { _tokenLock.Release(); }
    }

    // ------------------------------------------------------------------ read-only health snapshot
    //
    // Collection health needs the scheduler facts (which collector tasks exist, what their last recorded instance was)
    // WITHOUT any dispatch, cron change, timer or collector write. This method therefore only READS: it reuses the
    // already validated credentials/auth/client of this class, lists the cron list once and then, with BOUNDED
    // concurrency (never one serial call per task), the last recorded instance of every relevant task. It never calls
    // RunTaskAsync, never enqueues anything and never touches the accepted-run store. A blocked/unreachable scheduler is
    // reported, never guessed.
    //
    // An explicit health check must not silently answer from the short-lived status cache, so the cron list is fetched
    // fresh here (and stored as the new cache value). Only the newest instance of each task is kept: older instances are
    // history, not current task evidence. The instance endpoint of the validated loopback protocol is not documented as
    // paginated, so no query parameter is invented; one bounded GET per task is issued and only the newest row is used.
    public async Task<SchedulerHealthSnapshot> ReadHealthSnapshotAsync(IReadOnlyCollection<string>? relevantTaskIds,
        CancellationToken ct, int concurrency = 8)
    {
        GateSnapshot gate;
        try { gate = await RefreshGateAsync(ct); }
        catch (QinglongException ex)
        {
            return SchedulerHealthSnapshot.Unavailable("schedulerUnreachable", ex.SafeMessage);
        }
        if (gate.BlockCode is not null)
            return SchedulerHealthSnapshot.Unavailable(gate.BlockCode, gate.Reason ?? "无法获取调度器快照。");
        var wanted = (relevantTaskIds is null || relevantTaskIds.Count == 0
                ? gate.Tasks.Values.ToArray()
                : gate.Tasks.Values.Where(task => relevantTaskIds.Contains(task.TaskId)).ToArray())
            .OrderBy(task => NumericId(task.TaskId))
            .ThenBy(task => task.TaskId, StringComparer.Ordinal)
            .ToArray();
        var tasks = new SchedulerHealthTask[wanted.Length];
        using var limiter = new SemaphoreSlim(Math.Clamp(concurrency, 1, 8));
        var reads = wanted.Select(async (task, index) =>
        {
            Instance? latest = null;
            string? problem = null;
            await limiter.WaitAsync(ct);
            try
            {
                var instances = await Client.ListInstancesAsync(task.TaskId, ct);
                latest = instances.OrderByDescending(item => item.Id).FirstOrDefault();
            }
            catch (QinglongException ex) { problem = ex.SafeMessage; }
            finally { limiter.Release(); }
            tasks[index] = new SchedulerHealthTask(task.TaskId, task.Name, task.Command, task.Disabled,
                task.Status, latest?.Id, latest?.Phase, latest?.Settled ?? false, latest?.StartedAt,
                latest?.FinishedAt, latest?.ExitCode, task.Schedule, problem);
        }).ToArray();
        await Task.WhenAll(reads);
        return new SchedulerHealthSnapshot(null, null, gate.Timezone, Now(), tasks);
    }

    private static long NumericId(string taskId) =>
        long.TryParse(taskId, NumberStyles.Integer, CultureInfo.InvariantCulture, out var id) ? id : long.MaxValue;

    // Settled instance truth for the UI: a finished instance with an integer exit code is the only business evidence a
    // scheduler can give. Exit code 0 is NOT business success on its own - the row still needs the database publication.
    public sealed record SchedulerHealthTask(string TaskId, string? Name, string Command, bool? Disabled, int? Status,
        long? InstanceId, string? InstancePhase, bool Settled, DateTimeOffset? StartedAt, DateTimeOffset? FinishedAt,
        long? ExitCode, string? Schedule, string? Problem);

    public sealed record SchedulerHealthSnapshot(string? BlockCode, string? Reason, string? Timezone, string CheckedAt,
        IReadOnlyList<SchedulerHealthTask> Tasks)
    {
        public static SchedulerHealthSnapshot Unavailable(string code, string reason) =>
            new(code, reason, null, Now(), []);
    }

    // ------------------------------------------------------------------ status

    public async Task<CollectionStatusSnapshot> GetStatusAsync(CancellationToken ct)
    {
        var gate = await GateSnapshotAsync(ct);

        List<RunRecord> runs = new();
        string? storeProblem = null;
        // A closed target has no configured store; the gate itself already explains the block.
        if (_target.Error is null && _target.Enabled)
        {
            try { runs = await ReconcileAsync(ct); }
            catch (StoreUnavailableException ex) { storeProblem = ex.SafeMessage; }
        }

        var capabilities = new List<object>();
        foreach (var key in CapabilityKeys)
        {
            var presentation = Presentation[key];
            var evaluation = storeProblem is not null
                ? GateResult.Block("other", storeProblem)
                : EvaluateCapability(key, gate);
            // The accepted run of this capability is reported even when the gate itself is what blocks it,
            // and an accepted run sharing its source tasks blocks availability too.
            var active = runs.FirstOrDefault(r => r.CapabilityKey == key && IsActive(r));
            var overlapping = runs.FirstOrDefault(r => IsActive(r) && OverlapsCapability(key, r.CapabilityKey));
            var available = evaluation.Pass && active is null && overlapping is null;
            capabilities.Add(new
            {
                capabilityKey = key,
                label = presentation.Label,
                windowDescription = presentation.Window,
                available,
                unavailableReason = available
                    ? null
                    : !evaluation.Pass
                        ? evaluation.Reason
                        : active is not null
                            ? "该能力的固定窗口运行已被接受且尚未结束。"
                            : "同一来源范围内已有一次被接受的运行尚未结束。",
                activeRunId = active?.RunId,
                blockCode = available ? null : evaluation.Pass ? "activeRun" : evaluation.BlockCode
            });
        }

        var latest = runs.OrderByDescending(r => r.RequestedAt, StringComparer.Ordinal).Take(10).Select(ToRunDto).ToArray();
        // History stays paused: nothing here claims that historical phases or every source scope are complete.
        var backfill = new
        {
            active = false,
            description = BackfillDescription,
            phase = (string?)null
        };
        return new CollectionStatusSnapshot(capabilities.ToArray(), latest, backfill, gate.CheckedAt);
    }

    // Live gate snapshot: task list plus runtime timezone. Cached for GET status only; Start fetches fresh.
    private async Task<GateSnapshot> GateSnapshotAsync(CancellationToken ct)
    {
        await _cacheLock.WaitAsync(ct);
        try
        {
            if (_gate is { } cached && DateTimeOffset.UtcNow - _gateAt < StatusCacheLifetime) return cached;
            var snapshot = await BuildGateAsync(ct);
            _gate = snapshot;
            _gateAt = DateTimeOffset.UtcNow;
            return snapshot;
        }
        finally { _cacheLock.Release(); }
    }

    // Used only by the explicit health read: the short status cache must not decide what an operator sees when they ask
    // for a check now. The fresh snapshot replaces the cached value, so the next status call sees the same facts.
    private async Task<GateSnapshot> RefreshGateAsync(CancellationToken ct)
    {
        await _cacheLock.WaitAsync(ct);
        try
        {
            var snapshot = await BuildGateAsync(ct);
            _gate = snapshot;
            _gateAt = DateTimeOffset.UtcNow;
            return snapshot;
        }
        finally { _cacheLock.Release(); }
    }

    private async Task<GateSnapshot> BuildGateAsync(CancellationToken ct)
    {
        if (_target.Error is not null) return GateSnapshot.Blocked("notConfigured", _target.Error);
        if (!_target.Enabled)
            return GateSnapshot.Blocked("notConfigured", "固定窗口采集已被配置禁用（Collection:Target:Enabled 为 false）。");
        try
        {
            var tasks = await Client.ListCronsAsync(ct);
            var timezone = await Client.GetTimezoneAsync(ct);
            return new GateSnapshot(null, null, timezone, tasks, Now());
        }
        catch (QinglongException ex)
        {
            return GateSnapshot.Blocked("schedulerUnreachable", ex.SafeMessage);
        }
    }

    // The gate is derived only from the live snapshot: task ids, exact immutable commands, the runtime
    // timezone, and whether a required task is currently running (0) or queued (3). A scheduling-disabled
    // task (`isDisabled`) is not by itself a blocker, and unrelated tasks are never inspected.
    private GateResult EvaluateCapability(string capabilityKey, GateSnapshot gate)
    {
        if (_target.Error is not null) return GateResult.Block("notConfigured", _target.Error);
        if (!_target.Enabled)
            return GateResult.Block("notConfigured", "固定窗口采集已被配置禁用（Collection:Target:Enabled 为 false）。");
        if (!_target.Mappings.TryGetValue(capabilityKey, out var mapping))
            return GateResult.Block("notConfigured", "该目标上没有为此能力配置调度任务。");
        if (mapping.DisabledReason is { } disabled) return GateResult.Block("notConfigured", disabled);
        if (gate.BlockCode is not null) return GateResult.Block(gate.BlockCode, gate.Reason ?? "无法获取调度器快照。");
        if (!string.Equals(gate.Timezone, BusinessTimeZone, StringComparison.Ordinal))
            return GateResult.Block("timezoneUnverified", $"调度器运行时区未确认为 {BusinessTimeZone}。");

        // Own tasks plus the fixed-window task of every overlapping capability: a manually launched
        // overlapping task competes for the same sources exactly like a configured source task.
        var considered = new List<ConfiguredTask>(mapping.Tasks);
        foreach (var other in _target.Mappings.Values)
        {
            if (string.Equals(other.CapabilityKey, capabilityKey, StringComparison.Ordinal)) continue;
            if (other.DisabledReason is not null || other.Tasks.Count == 0) continue;
            if (!SharesSourceTask(mapping, other.CapabilityKey)) continue;
            considered.Add(other.Tasks[0]);
        }

        foreach (var task in considered)
        {
            if (!gate.Tasks.TryGetValue(task.TaskId, out var cron))
                return GateResult.Block("notConfigured",
                    "已配置的调度任务在调度器任务列表中缺失，无法与运行中的调度器核对映射。");
            if (!string.Equals(cron.Command.Trim(), task.ExpectedCommand.Trim(), StringComparison.Ordinal))
                return GateResult.Block("notConfigured",
                    "已配置的调度任务命令与预期的不变命令不一致，无法与运行中的调度器核对映射。");
        }

        foreach (var task in considered)
        {
            var cron = gate.Tasks[task.TaskId];
            if (cron.Status is not (0 or 3)) continue;
            var ownTask = string.Equals(task.TaskId, mapping.TaskId, StringComparison.Ordinal);
            return GateResult.Block("activeRun",
                !task.IsFixed ? "该能力所需的来源接口调度任务正在运行或排队。"
                : ownTask ? "该能力的固定窗口调度任务正在运行或排队。"
                : "重叠的固定窗口调度任务正在运行或排队。");
        }

        return GateResult.Passed;
    }

    // ------------------------------------------------------------------ history

    // Only accepted fixed-capability runs are listed; the paging contract is unchanged.
    public async Task<HistoryPage> GetHistoryAsync(int page, int pageSize, CancellationToken ct)
    {
        // A closed target has no store, so it truthfully has no accepted runs.
        if (_target.Error is not null || !_target.Enabled)
            return new HistoryPage(Array.Empty<object>(), 0, page, pageSize);
        var runs = await ReconcileAsync(ct);
        var ordered = runs.OrderByDescending(r => r.RequestedAt, StringComparer.Ordinal).ToArray();
        var rows = ordered.Skip((page - 1) * pageSize).Take(pageSize).Select(ToRunDto).ToArray();
        return new HistoryPage(rows, ordered.Length, page, pageSize);
    }

    // ------------------------------------------------------------------ dispatch

    public async Task<DispatchOutcome> StartAsync(string capabilityKey, CancellationToken ct)
    {
        if (_target.Error is not null) return DispatchOutcome.Blocked(409, "notConfigured", _target.Error);
        if (!_target.Enabled)
            return DispatchOutcome.Blocked(409, "notConfigured", "固定窗口采集已被配置禁用（Collection:Target:Enabled 为 false）。");
        if (!_target.Mappings.TryGetValue(capabilityKey, out var mapping))
            return DispatchOutcome.Blocked(409, "notConfigured", "该目标上没有为此能力配置调度任务。");
        if (mapping.DisabledReason is { } mappingProblem) return DispatchOutcome.Blocked(409, "notConfigured", mappingProblem);

        await _stateLock.WaitAsync(ct);
        try
        {
            GateSnapshot gate;
            try { gate = await BuildGateAsync(ct); }
            catch (QinglongException ex) { return DispatchOutcome.Blocked(409, "schedulerUnreachable", ex.SafeMessage); }

            var evaluation = EvaluateCapability(capabilityKey, gate);
            if (!evaluation.Pass) return DispatchOutcome.Blocked(409, evaluation.BlockCode, evaluation.Reason);

            List<RunRecord> runs;
            try { runs = LoadRuns(); }
            catch (StoreUnavailableException ex) { return DispatchOutcome.Blocked(503, "other", ex.SafeMessage); }

            // Reconcile inside this critical section (never re-taking the semaphore) so an actually
            // finished old run cannot keep the capability blocked forever.
            var reconciled = false;
            foreach (var stored in runs.Where(IsActive).ToArray())
                if (await ApplyRunAsync(stored, ct)) reconciled = true;
            if (reconciled)
            {
                try { SaveRuns(runs); } catch (StoreUnavailableException) { }
            }

            if (runs.FirstOrDefault(r => r.CapabilityKey == capabilityKey && IsActive(r)) is { } same)
                return DispatchOutcome.Blocked(409, "activeRun",
                    $"An accepted fixed-window run of this capability is still open ({same.RunId}). No new run was requested.");
            if (runs.FirstOrDefault(r => IsActive(r) && SharesSourceTask(mapping, r.CapabilityKey)) is { } overlapping)
                return DispatchOutcome.Blocked(409, "activeRun",
                    $"An accepted run of an overlapping source scope is still open ({overlapping.RunId}). No new run was requested.");

            IReadOnlyList<Instance> baseline;
            try { baseline = await Client.ListInstancesAsync(mapping.TaskId, ct); }
            catch (QinglongException ex) { return DispatchOutcome.Blocked(409, "schedulerUnreachable", ex.SafeMessage); }
            if (baseline.FirstOrDefault(i => !i.Settled) is { })
                return DispatchOutcome.Blocked(409, "activeRun",
                    "The fixed-window scheduler task already has an active or unknown instance. No new run was requested.");

            // An externally launched overlapping fixed-window task is a competing run: its exact instances
            // are inspected before submitting. The runner lock stays the final race protection.
            foreach (var other in _target.Mappings.Values)
            {
                if (string.Equals(other.CapabilityKey, capabilityKey, StringComparison.Ordinal)) continue;
                if (other.DisabledReason is not null) continue;
                if (!SharesSourceTask(mapping, other.CapabilityKey)) continue;
                IReadOnlyList<Instance> otherInstances;
                try { otherInstances = await Client.ListInstancesAsync(other.TaskId, ct); }
                catch (QinglongException ex) { return DispatchOutcome.Blocked(409, "schedulerUnreachable", ex.SafeMessage); }
                if (otherInstances.FirstOrDefault(i => !i.Settled) is { })
                    return DispatchOutcome.Blocked(409, "activeRun",
                        "An overlapping fixed-window scheduler task already has an active or unknown instance. No new run was requested.");
            }

            var run = new RunRecord
            {
                RunId = "crun_" + Guid.NewGuid().ToString("N"),
                CapabilityKey = capabilityKey,
                TaskId = mapping.TaskId,
                State = "pending",
                RequestedAt = Now(),
                IntentAt = Now(),
                BaselineInstanceIds = baseline.Select(i => i.Id).OrderBy(id => id).ToList()
            };
            // Intent, identity and baseline are durable BEFORE the single run request, so a cancelled
            // request or a restart can still reconcile the outcome.
            runs.Add(run);
            try { SaveRuns(runs); }
            catch (StoreUnavailableException ex) { return DispatchOutcome.Blocked(503, "other", ex.SafeMessage); }

            // Deliberately not tied to the caller's cancellation: the finite HttpClient timeout bounds
            // these calls, so an aborted browser request leaves a reconcilable run instead of a silent gap.
            string? launchProblem = null;
            try { await Client.RunTaskAsync(mapping.TaskId, CancellationToken.None); }
            catch (QinglongException ex) { launchProblem = ex.SafeMessage; }

            try
            {
                var after = await Client.ListInstancesAsync(mapping.TaskId, CancellationToken.None);
                var known = new HashSet<long>(run.BaselineInstanceIds);
                var added = after.Where(i => !known.Contains(i.Id)).ToArray();
                if (added.Length == 1)
                {
                    Bind(run, added[0]);
                    // A fast task can already be terminal: resolve it now instead of answering with an
                    // unevaluated state. Only real terminal evidence is used for that.
                    if (added[0].Settled) await ApplyRunAsync(run, CancellationToken.None);
                    if (launchProblem is not null)
                        AddWarning(run, "The run request was not confirmed, but exactly one new scheduler instance appeared and was bound to this run. No automatic resubmission is attempted.");
                }
                else if (added.Length > 1)
                {
                    run.State = "pending";
                    AddWarning(run, "Several new scheduler instances appeared for this task; the outcome is ambiguous. No automatic resubmission and no further start until it is reconciled.");
                }
                else
                {
                    run.State = "pending";
                    AddWarning(run, launchProblem is null
                        ? "No new scheduler instance is visible yet; the run stays pending and status reconciles the actual instance."
                        : "The run request was not confirmed and no new scheduler instance is visible yet. The intent is recorded, the outcome stays pending and no automatic resubmission is attempted.");
                }
            }
            catch (QinglongException)
            {
                run.State = "pending";
                AddWarning(run, "The scheduler instance list could not be read after the run request; the outcome stays unknown and no automatic resubmission is attempted.");
            }

            try { SaveRuns(runs); } catch (StoreUnavailableException) { /* the persisted intent still exists */ }

            InvalidateGate();
            return DispatchOutcome.Accepted(run);
        }
        finally { _stateLock.Release(); }
    }

    // ------------------------------------------------------------------ reconciliation

    private async Task<List<RunRecord>> ReconcileAsync(CancellationToken ct)
    {
        await _stateLock.WaitAsync(ct);
        try
        {
            var runs = LoadRuns();
            var changed = false;
            foreach (var run in runs.Where(IsActive).ToArray())
                if (await ApplyRunAsync(run, ct)) changed = true;
            if (changed)
            {
                try { SaveRuns(runs); } catch (StoreUnavailableException) { }
                InvalidateGate();
            }
            return runs;
        }
        finally { _stateLock.Release(); }
    }

    private async Task<bool> ApplyRunAsync(RunRecord run, CancellationToken ct)
    {
        IReadOnlyList<Instance> instances;
        try { instances = await Client.ListInstancesAsync(run.TaskId, ct); }
        catch (QinglongException) { return false; } // keep the state unknown; never guess a completion

        var changed = false;
        Instance instance;
        if (run.InstanceId is null)
        {
            // Reconcile a persisted intent: exactly one new instance binds the run, more never do.
            var known = new HashSet<long>(run.BaselineInstanceIds);
            var added = instances.Where(i => !known.Contains(i.Id)).ToArray();
            if (added.Length != 1) return false;
            Bind(run, added[0]);
            changed = true;
            instance = added[0];
        }
        else
        {
            var bound = instances.FirstOrDefault(i => i.Id == run.InstanceId.Value);
            if (bound is null) return false; // a missing instance stays unknown and keeps the start blocked
            instance = bound;
        }
        if (instance.StartedAt is { } started && run.StartedAt != Iso(started))
        {
            run.StartedAt = Iso(started);
            changed = true;
        }

        if (!instance.Settled)
        {
            // Active or unknown: a completion record in the log can never succeed this run.
            var state = instance.Phase;
            if (run.State != state) { run.State = state; changed = true; }
            return changed;
        }

        var finished = Iso(instance.FinishedAt!.Value);
        if (run.FinishedAt != finished) { run.FinishedAt = finished; changed = true; }

        var receipt = await ReadCompletionAsync(run, instance);
        run.WindowStart = receipt.WindowStart ?? "";
        run.WindowEnd = receipt.WindowEnd ?? "";
        ApplyWindowWarnings(run);

        if (instance.ExitCode != 0)
        {
            run.Progress = receipt.Progress;
            if (run.State != "failed") { run.State = "failed"; changed = true; }
            run.ErrorSummary = $"The scheduler instance finished with exit code {instance.ExitCode}; the collection failed.";
            return changed;
        }

        if (!receipt.Verified)
        {
            run.Progress = receipt.Progress;
            if (run.State != "partial") { run.State = "partial"; changed = true; }
            run.ErrorSummary = receipt.Problem;
            return changed;
        }

        run.Progress = receipt.Progress ?? "1";
        if (run.State != "succeeded") { run.State = "succeeded"; changed = true; }
        run.ErrorSummary = null;
        return changed;
    }

    private static void Bind(RunRecord run, Instance instance)
    {
        run.InstanceId = instance.Id;
        // A settled instance is evaluated by the terminal branch; "finished" is never a run state.
        run.State = instance.Settled ? "pending" : instance.Phase;
        if (instance.StartedAt is { } started) run.StartedAt = Iso(started);
        AddWarning(run, "Bound to the single new scheduler instance observed after the run request.");
    }

    private void InvalidateGate()
    {
        _gate = null;
        _gateAt = DateTimeOffset.MinValue;
    }

    // Completion evidence is the single final record the runner writes to the exact bound instance log.
    // Nothing else (raw publish output, local files, task-level snapshots) is treated as a receipt.
    private async Task<ReceiptView> ReadCompletionAsync(RunRecord run, Instance instance)
    {
        if (!TrySplitLogPath(instance.LogPath, out var directory, out var file))
            return ReceiptView.Missing("The scheduler instance reported no usable log path; the terminal result cannot be verified against a runner completion record.");
        string log;
        try { log = await Client.ReadLogAsync(directory, file, CancellationToken.None); }
        catch (QinglongException)
        {
            return ReceiptView.Missing("The runner log of this scheduler instance could not be read; the terminal result cannot be verified.");
        }
        return EvaluateCompletionLog(log, run, instance.StartedAt);
    }

    private ReceiptView EvaluateCompletionLog(string log, RunRecord run, DateTimeOffset? startedAt)
    {
        JsonElement? final = null;
        var matches = 0;
        foreach (var rawLine in log.Split('\n'))
        {
            var line = rawLine.TrimEnd('\r').Trim();
            if (line.Length == 0) continue;
            JsonElement entry;
            try
            {
                using var doc = JsonDocument.Parse(line); // complete JSON lines only
                if (doc.RootElement.ValueKind != JsonValueKind.Object) continue;
                entry = doc.RootElement.Clone();
            }
            catch (JsonException) { continue; }
            if (!string.Equals(Str(entry, "event"), "collection.complete", StringComparison.Ordinal)) continue;
            if (!TryLong(entry, "schemaVersion", out var schema) || schema != 1) continue;
            if (!string.Equals(Str(entry, "targetInstance"), _target.TargetInstance, StringComparison.Ordinal)) continue;
            if (!string.Equals(Str(entry, "capabilityKey"), run.CapabilityKey, StringComparison.Ordinal)) continue;
            matches++;
            final = entry;
        }

        if (matches == 0)
            return ReceiptView.Missing("The scheduler instance finished with exit code 0, but its log holds no valid final collection record; the fixed window is not verified.");
        if (matches > 1)
            return ReceiptView.Missing("The scheduler instance log holds more than one matching final collection record; the fixed window is not verified.");
        var record = final!.Value;

        var progress = FiniteProgress(record);
        var windowStart = Str(record, "windowStart");
        var windowEnd = Str(record, "windowEnd");
        // The window is reported only when it is a valid ISO range that matches what this capability
        // covers for the business date of the exact instance start (Asia/Shanghai).
        var windowMatches = IsIsoDate(windowStart) && IsIsoDate(windowEnd)
            && string.CompareOrdinal(windowStart, windowEnd) <= 0
            && TryPolicyWindow(run.CapabilityKey, startedAt, out var policyStart, out var policyEnd)
            && string.Equals(windowStart, policyStart, StringComparison.Ordinal)
            && string.Equals(windowEnd, policyEnd, StringComparison.Ordinal);
        var resolvedStart = windowMatches ? windowStart : null;
        var resolvedEnd = windowMatches ? windowEnd : null;

        if (!string.Equals(Str(record, "timezone"), BusinessTimeZone, StringComparison.Ordinal))
            return new ReceiptView(progress, resolvedStart, resolvedEnd, false,
                "The runner's final record does not confirm the Asia/Shanghai business timezone; the fixed window is not verified.");
        if (!(record.TryGetProperty("fullWindowVerified", out var verified) && verified.ValueKind == JsonValueKind.True))
            return new ReceiptView(progress, resolvedStart, resolvedEnd, false,
                "The runner's final record does not verify the full fixed window; the result is not verified.");

        // Scope counts are authoritative; only the count is reported, never the untrusted entries.
        var expected = TryLong(record, "expectedScopes", out var expectedScopes) ? expectedScopes : 0;
        var completed = TryLong(record, "completedScopes", out var completedScopes) ? completedScopes : 0;
        var projected = TryLong(record, "projectedScopes", out var projectedScopes) ? projectedScopes : 0;
        // An absent or non-array failed-scope list is a malformed record: a missing field is never success.
        if (!record.TryGetProperty("errors", out var errors) || errors.ValueKind != JsonValueKind.Array)
            return new ReceiptView(progress, resolvedStart, resolvedEnd, false,
                "The runner's final record does not carry a failed-scope list; the fixed window is not verified.");
        var failureCount = errors.GetArrayLength();

        if (expected <= 0)
            return new ReceiptView(progress, resolvedStart, resolvedEnd, false,
                "The runner's final record states no expected scope for the fixed window; the result is not verified.");
        if (completed != expected || projected != expected)
            return new ReceiptView(progress, resolvedStart, resolvedEnd, false,
                $"The runner's final record reports {completed} completed and {projected} projected of {expected} scopes; the fixed window is not verified.");
        if (failureCount > 0)
            return new ReceiptView(progress, resolvedStart, resolvedEnd, false,
                $"The runner's final record reports {failureCount} failed scope(s); the fixed window is not verified. Scope details remain in the scheduler log.");

        if (!windowMatches)
            return new ReceiptView(progress, null, null, false,
                "The runner's final record reports a window that does not match this capability's fixed window; the result is not verified.");

        return new ReceiptView(progress, resolvedStart, resolvedEnd, true, null);
    }

    // Today-based capabilities are provisional upstream; the warning is fixed text, never log content.
    private static void ApplyWindowWarnings(RunRecord run)
    {
        if (run.WindowEnd.Length > 0 && run.CapabilityKey is "recentTwoDayAdsSales" or "todaySpSales" or "salesYesterdayToday")
            AddWarning(run, TodayProvisionalWarning);
    }

    // The window this capability covers, from the exact instance start converted to Asia/Shanghai.
    private static bool TryPolicyWindow(string capabilityKey, DateTimeOffset? startedAt, out string start, out string end)
    {
        start = "";
        end = "";
        if (startedAt is not { } started) return false;
        var businessDate = DateOnly.FromDateTime(started.ToOffset(BusinessOffset).DateTime);
        switch (capabilityKey)
        {
            case "recentTwoDayAdsSales":
                start = DateIso(businessDate.AddDays(-1));
                end = DateIso(businessDate);
                return true;
            case "todaySpSales":
                start = DateIso(businessDate);
                end = start;
                return true;
            case "salesYesterdayToday":
                start = DateIso(businessDate.AddDays(-1));
                end = DateIso(businessDate);
                return true;
            default:
                return false;
        }
    }

    // ------------------------------------------------------------------ configuration

    // All three fixed capabilities settle on the same sales sources, so a shared source task id marks
    // an overlap; the same unresolved intent must never launch two overlapping collections.
    private bool SharesSourceTask(ResolvedMapping mine, string otherKey)
    {
        if (string.Equals(mine.CapabilityKey, otherKey, StringComparison.Ordinal)) return true;
        if (!_target.Mappings.TryGetValue(otherKey, out var other)) return false;
        return mine.SourceTasks.Any(s => other.SourceTasks.Any(o => string.Equals(o.TaskId, s.TaskId, StringComparison.Ordinal)));
    }

    // Only another capability's accepted run can overlap this one; the same capability is reported as its
    // own active run instead.
    private bool OverlapsCapability(string capabilityKey, string otherCapabilityKey)
    {
        if (string.Equals(capabilityKey, otherCapabilityKey, StringComparison.Ordinal)) return false;
        return _target.Mappings.TryGetValue(capabilityKey, out var mine) && SharesSourceTask(mine, otherCapabilityKey);
    }

    private static bool IsActive(RunRecord run) => run.State is "pending" or "queued" or "running";

    // ------------------------------------------------------------------ run store

    private List<RunRecord> LoadRuns()
    {
        if (string.IsNullOrWhiteSpace(_target.StatePath)) throw new StoreUnavailableException("The accepted-run store path is not configured.");
        if (!File.Exists(_target.StatePath)) return new List<RunRecord>();
        try
        {
            var file = JsonSerializer.Deserialize<StoreFile>(File.ReadAllText(_target.StatePath), StoreJson) ?? new StoreFile();
            file.Runs.RemoveAll(r => string.IsNullOrWhiteSpace(r.RunId) || string.IsNullOrWhiteSpace(r.CapabilityKey));
            foreach (var run in file.Runs)
            {
                run.TaskId ??= "";
                run.State = string.IsNullOrWhiteSpace(run.State) ? "pending" : run.State;
                run.RequestedAt ??= "";
                run.WindowStart ??= "";
                run.WindowEnd ??= "";
                run.Warnings ??= new();
                run.BaselineInstanceIds ??= new();
            }
            return file.Runs;
        }
        catch (JsonException) { throw new StoreUnavailableException("The accepted-run store is unreadable; no start is possible until it is repaired."); }
        catch (IOException) { throw new StoreUnavailableException("The accepted-run store is being updated; retry shortly."); }
    }

    private void SaveRuns(List<RunRecord> runs)
    {
        if (string.IsNullOrWhiteSpace(_target.StatePath)) throw new StoreUnavailableException("The accepted-run store path is not configured.");
        try
        {
            if (Path.GetDirectoryName(_target.StatePath) is { Length: > 0 } directory) Directory.CreateDirectory(directory);
            File.WriteAllText(_target.StatePath + ".tmp", JsonSerializer.Serialize(new StoreFile { Runs = runs }, StoreJson));
            File.Move(_target.StatePath + ".tmp", _target.StatePath, overwrite: true);
        }
        catch (IOException) { throw new StoreUnavailableException("The accepted-run store could not be written; the start was refused."); }
        catch (UnauthorizedAccessException) { throw new StoreUnavailableException("The accepted-run store could not be written; the start was refused."); }
    }

    // ------------------------------------------------------------------ helpers

    private static string Now() => DateTimeOffset.UtcNow.ToString("O", CultureInfo.InvariantCulture);

    private static string Iso(DateTimeOffset value) => value.ToString("O", CultureInfo.InvariantCulture);

    private static string DateIso(DateOnly value) => value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static void AddWarning(RunRecord run, string warning)
    {
        if (!run.Warnings.Contains(warning, StringComparer.Ordinal)) run.Warnings.Add(warning);
    }

    private static object ToRunDto(RunRecord run) => new
    {
        runId = run.RunId,
        capabilityKey = run.CapabilityKey,
        state = run.State,
        progress = run.Progress,
        requestedAt = run.RequestedAt.Length == 0 ? null : run.RequestedAt,
        startedAt = run.StartedAt,
        finishedAt = run.FinishedAt,
        errorSummary = run.ErrorSummary,
        warnings = run.Warnings.ToArray(),
        window = run.WindowStart.Length > 0 && run.WindowEnd.Length > 0
            ? new { start = run.WindowStart, end = run.WindowEnd, timezone = BusinessTimeZone }
            : null
    };

    // The log-detail call may only ever name the exact bound instance log, which this deployment reports as
    // a relative POSIX path ("<directory>/<file>.log"). Rooted paths, Windows separators, drive/colon forms
    // and any traversal segment are refused instead of requested.
    private static bool TrySplitLogPath(string? logPath, out string directory, out string file)
    {
        directory = "";
        file = "";
        if (string.IsNullOrWhiteSpace(logPath) || logPath.Length > 512) return false;
        if (logPath.Any(char.IsControl)) return false;
        if (logPath.Contains('\\') || logPath.Contains(':')) return false;
        if (logPath.StartsWith('/')) return false;
        var separator = logPath.LastIndexOf('/');
        if (separator <= 0 || separator == logPath.Length - 1) return false;
        directory = logPath[..separator];
        file = logPath[(separator + 1)..];
        foreach (var segment in logPath.Split('/', StringSplitOptions.RemoveEmptyEntries))
            if (segment is "." or "..") return false;
        return file is not ("." or "..");
    }

    private static string? Str(JsonElement element, string name) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String
            ? value.GetString()
            : null;

    private static bool TryLong(JsonElement element, string name, out long value)
    {
        value = 0;
        if (element.ValueKind != JsonValueKind.Object || !element.TryGetProperty(name, out var raw)) return false;
        if (raw.ValueKind == JsonValueKind.Number && raw.TryGetInt64(out var numeric)) { value = numeric; return true; }
        if (raw.ValueKind == JsonValueKind.String && long.TryParse(raw.GetString(), NumberStyles.Integer, CultureInfo.InvariantCulture, out var parsed))
        { value = parsed; return true; }
        return false;
    }

    private static bool IsIsoDate(string? value) =>
        value is { Length: 10 } && DateOnly.TryParseExact(value, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);

    // A progress value is a finite fraction in [0,1] as a decimal string, otherwise null.
    private static string? FiniteProgress(JsonElement root)
    {
        if (!root.TryGetProperty("progress", out var raw)) return null;
        decimal value;
        if (raw.ValueKind == JsonValueKind.Number)
        {
            if (!raw.TryGetDecimal(out value)) return null;
        }
        else if (raw.ValueKind == JsonValueKind.String)
        {
            if (!decimal.TryParse(raw.GetString(), NumberStyles.Number, CultureInfo.InvariantCulture, out value)) return null;
        }
        else return null;
        return Math.Clamp(value, 0m, 1m).ToString("0.####", CultureInfo.InvariantCulture);
    }

    // ------------------------------------------------------------------ types

    public sealed record CollectionStatusSnapshot(object[] Capabilities, object[] LatestRuns, object Backfill, string? CheckedAt);

    public sealed record HistoryPage(object[] Rows, int Count, int Page, int PageSize);

    public sealed record DispatchOutcome(int StatusCode, string? BlockCode, string? Reason, object? Run)
    {
        public static DispatchOutcome Blocked(int statusCode, string blockCode, string reason) => new(statusCode, blockCode, reason, null);
        internal static DispatchOutcome Accepted(RunRecord run) => new(200, null, null, ToRunDto(run));
    }

    // Raised when the accepted-run store cannot be trusted; it must block, never look like empty history.
    public sealed class StoreUnavailableException : Exception
    {
        public StoreUnavailableException(string message) : base(message) => SafeMessage = message;
        public string SafeMessage { get; }
    }

    private sealed record GateResult(bool Pass, string BlockCode, string Reason)
    {
        public static readonly GateResult Passed = new(true, "", "");
        public static GateResult Block(string blockCode, string reason) => new(false, blockCode, reason);
    }

    // Live scheduler snapshot: cron status 0 means running and 3 means queued; isDisabled (a JSON boolean or the
    // number 0/1) only says that the scheduler will not schedule the task by itself. Name/schedule/time zone are the read-only readiness facts of
    // the mapped Top100 daily task and are never used to decide dispatch.
    private sealed record CronTask(string TaskId, string Command, int? Status, bool? Disabled, string? Name = null,
        string? Schedule = null, string? TimeZone = null);

    private sealed record GateSnapshot(string? BlockCode, string? Reason, string? Timezone, Dictionary<string, CronTask> Tasks, string CheckedAt)
    {
        public static GateSnapshot Blocked(string blockCode, string reason) =>
            new(blockCode, reason, null, new Dictionary<string, CronTask>(StringComparer.Ordinal), Now());
    }

    // Settled means authoritative terminal evidence only: finished_at plus an actual integer exit_code.
    private sealed record Instance(long Id, string Phase, bool Settled, DateTimeOffset? StartedAt, DateTimeOffset? FinishedAt, long? ExitCode, string? LogPath);

    // A parsed final record: `WindowStart`/`WindowEnd` are set only when the record's window matched the
    // capability policy for this instance, so a window is never invented.
    private sealed record ReceiptView(string? Progress, string? WindowStart, string? WindowEnd, bool Verified, string? Problem)
    {
        public static ReceiptView Missing(string problem) => new(null, null, null, false, problem);
    }

    private sealed record ConfiguredTask(string TaskId, string ExpectedCommand, bool IsFixed);

    private sealed class StoreFile
    {
        public List<RunRecord> Runs { get; set; } = new();
    }

    internal sealed class RunRecord
    {
        public string RunId { get; set; } = "";
        public string CapabilityKey { get; set; } = "";
        public string TaskId { get; set; } = "";
        public string State { get; set; } = "pending";
        public string? Progress { get; set; }
        public string RequestedAt { get; set; } = "";
        public string? IntentAt { get; set; }
        public string? StartedAt { get; set; }
        public string? FinishedAt { get; set; }
        public string? ErrorSummary { get; set; }
        public List<string> Warnings { get; set; } = new();
        public string WindowStart { get; set; } = "";
        public string WindowEnd { get; set; } = "";
        public long? InstanceId { get; set; }
        public List<long> BaselineInstanceIds { get; set; } = new();
    }

    private sealed class ResolvedMapping
    {
        public string CapabilityKey { get; init; } = "";
        public string TaskId { get; init; } = "";
        public List<ConfiguredTask> Tasks { get; init; } = new();
        public List<ConfiguredTask> SourceTasks { get; init; } = new();
        public string? DisabledReason { get; init; }
    }

    // Deployment-owned configuration; everything is validated and any problem fails closed.
    private sealed class ResolvedTarget
    {
        public bool Enabled { get; set; }
        public Uri? BaseUri { get; set; }
        public string ClientId { get; set; } = "";
        public string ClientSecret { get; set; } = "";
        public string TargetInstance { get; set; } = "";
        public string StatePath { get; set; } = "";
        public Dictionary<string, ResolvedMapping> Mappings { get; } = new(StringComparer.Ordinal);
        public ResolvedMapping? MarketTraffic { get; set; }
        public ResolvedMapping? Top100 { get; set; }
        public ResolvedMapping? TranslationAutomation { get; set; }
        public string? Error { get; set; }

        public static void Load(IConfiguration configuration, ResolvedTarget target)
        {
            var section = configuration.GetSection(SectionName);
            if (!section.Exists())
            {
                target.Error = "Target-specific collection configuration is absent; no fixed-window capability can be submitted.";
                return;
            }

            var errors = new List<string>();
            target.Enabled = ParseFlag(section["Enabled"], errors, "Enabled");
            // A disabled target is a deliberate closed state: nothing else has to be configured yet.
            if (!target.Enabled)
            {
                if (errors.Count > 0) target.Error = string.Join(" ", errors);
                return;
            }

            target.BaseUri = ParseLoopbackUri(section["BaseUri"]);
            if (target.BaseUri is null)
                errors.Add($"{SectionName}:BaseUri must be an absolute http/https URI on the literal loopback host 127.0.0.1 or [::1], without user information, query or fragment.");
            target.ClientId = section["ClientId"] ?? "";
            target.ClientSecret = section["ClientSecret"] ?? "";
            if (target.ClientId.Length == 0) errors.Add($"{SectionName}:ClientId is required.");
            if (target.ClientSecret.Length == 0) errors.Add($"{SectionName}:ClientSecret is required.");
            target.TargetInstance = section["TargetInstance"] ?? "";
            if (target.TargetInstance.Length == 0) errors.Add($"{SectionName}:TargetInstance is required.");
            target.StatePath = section["StatePath"] ?? "";
            if (!IsAbsolutePath(target.StatePath)) errors.Add($"{SectionName}:StatePath must be an absolute path.");

            var capabilitySection = section.GetSection("Capabilities");
            foreach (var key in CapabilityKeys)
            {
                var child = capabilitySection.GetSection(key);
                if (!child.Exists())
                {
                    errors.Add($"{SectionName}:Capabilities:{key} is required; all three fixed capabilities must be mapped.");
                    continue;
                }

                var taskId = child["TaskId"] ?? "";
                var command = child["ExpectedCommand"] ?? "";
                var expectedCommand = FixedCommandPrefix + key;
                var sources = new List<ConfiguredTask>();
                string? disabled = null;
                foreach (var sourceChild in child.GetSection("SourceTasks").GetChildren())
                {
                    var sourceTaskId = sourceChild["TaskId"] ?? "";
                    var sourceCommand = sourceChild["ExpectedCommand"] ?? "";
                    if (!IsNumericTaskId(sourceTaskId))
                    {
                        disabled = "A configured source-interface task id is missing or is not a plain numeric scheduler id.";
                        break;
                    }
                    if (!IsSafeCommand(sourceCommand))
                    {
                        disabled = "A configured source-interface task command is missing or contains characters that are not allowed in a verified command.";
                        break;
                    }
                    sources.Add(new ConfiguredTask(sourceTaskId, sourceCommand, IsFixed: false));
                }

                disabled ??=
                    !IsNumericTaskId(taskId) ? "The configured scheduler task id is missing or is not a plain numeric scheduler id."
                    : !IsSafeCommand(command) ? "The configured expected task command is missing or contains characters that are not allowed in a verified command."
                    : !string.Equals(command, expectedCommand, StringComparison.Ordinal)
                        ? $"The configured expected task command must be exactly '{expectedCommand}'."
                    : sources.Count == 0 ? "No deployed source-interface task is configured for this capability, so overlap cannot be judged."
                    : sources.Select(s => s.TaskId).Distinct(StringComparer.Ordinal).Count() != sources.Count
                        ? "A configured source-interface task id is listed twice for this capability."
                    : null;

                var tasks = new List<ConfiguredTask> { new(taskId, command, IsFixed: true) };
                tasks.AddRange(sources);
                target.Mappings[key] = new ResolvedMapping
                {
                    CapabilityKey = key,
                    TaskId = taskId,
                    Tasks = tasks,
                    SourceTasks = sources,
                    DisabledReason = disabled
                };


            }

            // The scope-aware market traffic capability is optional and validated on its own: the "all three fixed
            // capabilities must be mapped" rule above keeps applying to those three only.
            var marketTrafficChild = capabilitySection.GetSection(MarketTrafficCapability);
            if (marketTrafficChild.Exists())
            {
                var marketTaskId = marketTrafficChild["TaskId"] ?? "";
                var marketCommand = marketTrafficChild["ExpectedCommand"] ?? "";
                string? marketDisabled =
                    !IsNumericTaskId(marketTaskId)
                        ? "The configured market traffic scheduler task id is missing or is not a plain numeric scheduler id."
                    : !IsSafeCommand(marketCommand)
                        ? "The configured market traffic expected task command is missing or contains characters that are not allowed in a verified command."
                    : !string.Equals(marketCommand, MarketTrafficCommand, StringComparison.Ordinal)
                        ? $"The configured market traffic expected task command must be exactly '{MarketTrafficCommand}'."
                    : null;
                target.MarketTraffic = new ResolvedMapping
                {
                    CapabilityKey = MarketTrafficCapability,
                    TaskId = marketTaskId,
                    Tasks = new List<ConfiguredTask> { new(marketTaskId, marketCommand, IsFixed: true) },
                    SourceTasks = new List<ConfiguredTask>(),
                    DisabledReason = marketDisabled
                };
            }

            var translationAutomationChild = capabilitySection.GetSection(TranslationAutomationCapability);
            if (translationAutomationChild.Exists())
            {
                var automationTaskId = translationAutomationChild["TaskId"] ?? "";
                var automationCommand = translationAutomationChild["ExpectedCommand"] ?? "";
                string? automationDisabled =
                    !IsNumericTaskId(automationTaskId)
                        ? "The configured translation automation scheduler task id is missing or is not a plain numeric scheduler id."
                    : !IsSafeCommand(automationCommand)
                        ? "The configured translation automation expected task command is missing or contains characters that are not allowed in a verified command."
                    : !string.Equals(automationCommand, TranslationAutomationCommand, StringComparison.Ordinal)
                        ? $"The configured translation automation expected task command must be exactly '{TranslationAutomationCommand}'."
                    : null;
                target.TranslationAutomation = new ResolvedMapping
                {
                    CapabilityKey = TranslationAutomationCapability,
                    TaskId = automationTaskId,
                    Tasks = new List<ConfiguredTask> { new(automationTaskId, automationCommand, IsFixed: true) },
                    SourceTasks = new List<ConfiguredTask>(),
                    DisabledReason = automationDisabled
                };
            }

            foreach (var extra in capabilitySection.GetChildren())
                if (!CapabilityKeys.Contains(extra.Key, StringComparer.Ordinal)
                    && !string.Equals(extra.Key, MarketTrafficCapability, StringComparison.Ordinal)
                    && !string.Equals(extra.Key, Top100Capability, StringComparison.Ordinal)
                    && !string.Equals(extra.Key, TranslationAutomationCapability, StringComparison.Ordinal))
                    errors.Add($"{SectionName}:Capabilities:{extra.Key} is not a configured capability.");

            // The daily Top100 capability is optional and validated on its own, exactly like market traffic: it has its
            // own immutable command and its own task, and it never shares a cron or a command with any other capability.
            var top100Child = capabilitySection.GetSection(Top100Capability);
            if (top100Child.Exists())
            {
                var top100TaskId = top100Child["TaskId"] ?? "";
                var top100Command = top100Child["ExpectedCommand"] ?? "";
                string? top100Disabled =
                    !IsNumericTaskId(top100TaskId)
                        ? "The configured Top100 scheduler task id is missing or is not a plain numeric scheduler id."
                    : !IsSafeCommand(top100Command)
                        ? "The configured Top100 expected task command is missing or contains characters that are not allowed in a verified command."
                    : !string.Equals(top100Command, Top100Command, StringComparison.Ordinal)
                        ? $"The configured Top100 expected task command must be exactly '{Top100Command}'."
                    : null;
                target.Top100 = new ResolvedMapping
                {
                    CapabilityKey = Top100Capability,
                    TaskId = top100TaskId,
                    Tasks = new List<ConfiguredTask> { new(top100TaskId, top100Command, IsFixed: true) },
                    SourceTasks = new List<ConfiguredTask>(),
                    DisabledReason = top100Disabled
                };
            }

            // A source-interface task may legitimately serve several capabilities, but the three
            // fixed-window task ids must differ and no source may reuse a fixed-window task id.
            var fixedIds = target.Mappings.Values.Where(m => m.DisabledReason is null).Select(m => m.TaskId).ToList();
            if (target.MarketTraffic is { DisabledReason: null } marketTrafficMapping) fixedIds.Add(marketTrafficMapping.TaskId);
            if (target.Top100 is { DisabledReason: null } top100Mapping) fixedIds.Add(top100Mapping.TaskId);
            if (target.TranslationAutomation is { DisabledReason: null } translationMapping) fixedIds.Add(translationMapping.TaskId);
            var sourceIds = target.Mappings.Values.Where(m => m.DisabledReason is null)
                .SelectMany(m => m.SourceTasks.Select(s => s.TaskId)).ToList();
            if (fixedIds.Distinct(StringComparer.Ordinal).Count() != fixedIds.Count)
                errors.Add($"{SectionName}:Capabilities fixed-window task ids must be distinct.");
            if (sourceIds.Any(id => fixedIds.Contains(id, StringComparer.Ordinal)))
                errors.Add($"{SectionName}:Capabilities a source-interface task id may not repeat a fixed-window task id.");

            if (errors.Count > 0) target.Error = string.Join(" ", errors);
        }

        private static bool ParseFlag(string? raw, List<string> errors, string name)
        {
            if (raw is null || raw.Trim().Length == 0) return false;
            if (bool.TryParse(raw.Trim(), out var parsed)) return parsed;
            errors.Add($"{SectionName}:{name} must be true or false.");
            return false;
        }

        private static bool IsAbsolutePath(string path) => path.Length > 0 && Path.IsPathFullyQualified(path);

        private static bool IsNumericTaskId(string taskId) =>
            taskId.Length is > 0 and <= 19 && taskId.All(char.IsAsciiDigit);

        private static Uri? ParseLoopbackUri(string? raw)
        {
            if (string.IsNullOrWhiteSpace(raw) || !Uri.TryCreate(raw, UriKind.Absolute, out var uri)) return null;
            if (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps) return null;
            if (uri.UserInfo.Length > 0) return null;
            if (uri.Query.Length > 0 || uri.Fragment.Length > 0) return null;
            return uri.Host is "127.0.0.1" or "[::1]" or "::1" ? uri : null;
        }

        // Compared byte for byte with what the scheduler reports; never executed or edited here.
        private static bool IsSafeCommand(string command)
        {
            if (command.Length is 0 or > 512 || command.Trim().Length != command.Length) return false;
            foreach (var forbidden in new[] { ';', '&', '|', '$', '`', '<', '>', '\n', '\r', '\t', '"' })
                if (command.Contains(forbidden, StringComparison.Ordinal)) return false;
            return true;
        }
    }

    // ------------------------------------------------------------------ scheduler client

    // Qinglong 2.21 surface. Fixed constants; credentials/token only from configuration and never
    // logged, returned or placed in an exception message. No URL, command or task id from the browser.
    private sealed class QinglongClient(HttpClient http, ResolvedTarget target, Func<CancellationToken, Task<string>> bearer)
    {
        private const string TokenPath = "open/auth/token";
        private const string CronPath = "open/crons";
        private const string SystemConfigPath = "open/system/config";
        private const string LogDetailPath = "open/logs/detail";

        public async Task<Dictionary<string, CronTask>> ListCronsAsync(CancellationToken ct)
        {
            var data = RequireData(await SendAsync(HttpMethod.Get, CronPath, null, "cron list", ct), "cron list");
            // Observed wrapper: the task array may sit directly in `data` or one nesting level deeper.
            if (data.ValueKind == JsonValueKind.Object && data.TryGetProperty("data", out var inner)) data = inner;
            if (data.ValueKind != JsonValueKind.Array)
                throw new QinglongException("The scheduler cron list reply had an unexpected payload; the gate cannot be evaluated.");

            var tasks = new Dictionary<string, CronTask>(StringComparer.Ordinal);
            foreach (var entry in data.EnumerateArray())
            {
                if (entry.ValueKind != JsonValueKind.Object)
                    throw new QinglongException("The scheduler cron list contained a non-object entry; the gate cannot be evaluated.");
                var id = entry.TryGetProperty("id", out var rawId)
                    ? rawId.ValueKind == JsonValueKind.String ? rawId.GetString() ?? "" : rawId.ToString()
                    : "";
                if (id.Length == 0)
                    throw new QinglongException("A scheduler cron entry has no task id; the gate cannot be evaluated.");
                int? status = entry.TryGetProperty("status", out var rawStatus) && rawStatus.TryGetInt32(out var code) ? code : null;
                // Qinglong 2.21 reports isDisabled as a JSON boolean here but as the number 0/1 on other builds. Only
                // the two known numeric flags are accepted; any other number or text stays unknown and is never
                // treated as "enabled", so an unreadable flag can never make a task look ready to schedule.
                bool? disabled = entry.TryGetProperty("isDisabled", out var rawDisabled)
                    ? rawDisabled.ValueKind switch
                    {
                        JsonValueKind.True => true,
                        JsonValueKind.False => false,
                        JsonValueKind.Number when rawDisabled.TryGetInt32(out var flag) && flag is 0 or 1 => flag == 1,
                        _ => null
                    }
                    : null;
                tasks[id] = new CronTask(id, Str(entry, "command") ?? "", status, disabled, Str(entry, "name"),
                    Str(entry, "schedule"),
                    Str(entry, "timezone") ?? Str(entry, "time_zone"));
            }
            return tasks;
        }

        public async Task<string?> GetTimezoneAsync(CancellationToken ct)
        {
            var data = RequireData(await SendAsync(HttpMethod.Get, SystemConfigPath, null, "system config", ct), "system config");
            if (data.ValueKind != JsonValueKind.Object)
                throw new QinglongException("The scheduler system config reply had an unexpected payload.");
            return data.TryGetProperty("info", out var info) && info.ValueKind == JsonValueKind.Object
                ? Str(info, "timezone")
                : null;
        }

        public async Task<IReadOnlyList<Instance>> ListInstancesAsync(string taskId, CancellationToken ct)
        {
            var data = RequireData(await SendAsync(HttpMethod.Get, $"{CronPath}/{Uri.EscapeDataString(taskId)}/instances", null, "instance list", ct), "instance list");
            if (data.ValueKind != JsonValueKind.Array)
                throw new QinglongException("The scheduler instance list reply was not an array; the outcome cannot be treated as empty.");
            var instances = new List<Instance>();
            foreach (var entry in data.EnumerateArray()) instances.Add(ParseInstance(entry));
            return instances;
        }

        // Returns nothing usable on purpose: the reply is not a reliable source of instance ids.
        public async Task RunTaskAsync(string taskId, CancellationToken ct)
        {
            if (!long.TryParse(taskId, NumberStyles.Integer, CultureInfo.InvariantCulture, out _))
                throw new QinglongException("The configured scheduler task id is not numeric and cannot be run.");
            RequireEnvelope(await SendAsync(HttpMethod.Put, $"{CronPath}/run", $"[{taskId}]", "run", ct), "run");
        }

        public async Task<string> ReadLogAsync(string directory, string file, CancellationToken ct)
        {
            var path = $"{LogDetailPath}?path={Uri.EscapeDataString(directory)}&file={Uri.EscapeDataString(file)}";
            var data = RequireData(await SendAsync(HttpMethod.Get, path, null, "log detail", ct), "log detail");
            if (data.ValueKind != JsonValueKind.String)
                throw new QinglongException("The scheduler log detail reply did not contain a log string.");
            return data.GetString() ?? "";
        }

        public async Task<(string Token, DateTimeOffset ExpiresAt)> RequestTokenAsync(CancellationToken ct)
        {
            var path = $"{TokenPath}?client_id={Uri.EscapeDataString(target.ClientId)}&client_secret={Uri.EscapeDataString(target.ClientSecret)}";
            using var request = new HttpRequestMessage(HttpMethod.Get, new Uri(Base(), path));
            request.Headers.TryAddWithoutValidation("Accept", "application/json");
            using var response = await ExecuteAsync(request, "authentication", ct);
            var root = await ReadJsonAsync(response, ct);
            var data = RequireData(root, "authentication");
            var token = Str(data, "token");
            if (string.IsNullOrWhiteSpace(token))
                throw new QinglongException("The scheduler authentication reply contained no token.");
            return (token, TokenExpiry(data));
        }

        private static DateTimeOffset TokenExpiry(JsonElement data)
        {
            // Expiry is used only when the scheduler actually sends one.
            if (data.ValueKind == JsonValueKind.Object && data.TryGetProperty("expires_in", out var raw)
                && raw.TryGetInt64(out var seconds) && seconds > 0)
                return DateTimeOffset.UtcNow.AddSeconds(Math.Max(1, seconds - 30));
            if (data.ValueKind == JsonValueKind.Object && data.TryGetProperty("expire_at", out var at)
                && at.ValueKind == JsonValueKind.String && DateTimeOffset.TryParse(at.GetString(), CultureInfo.InvariantCulture,
                    DateTimeStyles.AssumeUniversal, out var parsed))
                return parsed.AddSeconds(-30);
            return DateTimeOffset.UtcNow.Add(DefaultTokenLifetime);
        }

        private async Task<JsonElement> SendAsync(HttpMethod method, string path, string? body, string operation, CancellationToken ct)
        {
            var token = await bearer(ct);
            using var request = new HttpRequestMessage(method, new Uri(Base(), path));
            request.Headers.TryAddWithoutValidation("Authorization", "Bearer " + token);
            request.Headers.TryAddWithoutValidation("Accept", "application/json");
            if (body is not null) request.Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json");
            using var response = await ExecuteAsync(request, operation, ct);
            return await ReadJsonAsync(response, ct);
        }

        private Uri Base() => target.BaseUri ?? throw new QinglongException("The scheduler base URI is not configured.");

        // Messages name the operation only: no query string, credential or token ever reaches them.
        private async Task<HttpResponseMessage> ExecuteAsync(HttpRequestMessage request, string operation, CancellationToken ct)
        {
            try
            {
                var response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
                if (response.IsSuccessStatusCode) return response;
                var status = (int)response.StatusCode;
                response.Dispose();
                throw new QinglongException($"The scheduler {operation} request was rejected with HTTP {status}.");
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                throw new QinglongException($"The scheduler {operation} request timed out; the outcome is unknown.");
            }
            catch (HttpRequestException)
            {
                throw new QinglongException($"The scheduler at the configured loopback address is unreachable ({operation}).");
            }
        }

        private static async Task<JsonElement> ReadJsonAsync(HttpResponseMessage response, CancellationToken ct)
        {
            try
            {
                await using var stream = await response.Content.ReadAsStreamAsync(ct);
                using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
                return doc.RootElement.Clone();
            }
            catch (JsonException)
            {
                throw new QinglongException("The scheduler reply was not valid JSON; the outcome is unknown.");
            }
        }

        // HTTP success is not success: the envelope code must be 200 and data must be present.
        private static JsonElement RequireData(JsonElement root, string operation)
        {
            if (root.ValueKind != JsonValueKind.Object)
                throw new QinglongException($"The scheduler {operation} reply was not a JSON object.");
            if (!root.TryGetProperty("code", out var code) || code.ValueKind != JsonValueKind.Number
                || !code.TryGetInt32(out var value) || value != 200)
                throw new QinglongException($"The scheduler {operation} reply did not carry envelope code 200.");
            if (!root.TryGetProperty("data", out var data) || data.ValueKind == JsonValueKind.Null)
                throw new QinglongException($"The scheduler {operation} reply did not carry data.");
            return data;
        }

        // Qinglong's run endpoint returns {code:200} without data; GET responses still require data.
        private static void RequireEnvelope(JsonElement root, string operation)
        {
            if (root.ValueKind != JsonValueKind.Object)
                throw new QinglongException($"The scheduler {operation} reply was not a JSON object.");
            if (!root.TryGetProperty("code", out var code) || code.ValueKind != JsonValueKind.Number
                || !code.TryGetInt32(out var value) || value != 200)
                throw new QinglongException($"The scheduler {operation} reply did not carry envelope code 200.");
        }

        // Malformed entries are failures, never silently dropped or treated as empty.
        private static Instance ParseInstance(JsonElement entry)
        {
            if (entry.ValueKind != JsonValueKind.Object)
                throw new QinglongException("The scheduler instance list contained a non-object entry.");
            if (!TryLong(entry, "id", out var id))
                throw new QinglongException("A scheduler instance entry has no integer id.");
            long? exitCode = TryLong(entry, "exit_code", out var exit) ? exit : null;
            var started = Unix(entry, "started_at");
            var finished = Unix(entry, "finished_at");
            int? status = entry.TryGetProperty("status", out var raw) && raw.TryGetInt32(out var code) ? code : null;
            // Authoritative terminal evidence is finished_at plus an actual integer exit_code.
            var settled = finished is not null && exitCode is not null;
            var phase = settled ? "finished" : status switch
            {
                0 => "running",
                3 => "queued",
                _ => "pending"
            };
            return new Instance(id, phase, settled, started, finished, exitCode, Str(entry, "log_path"));
        }

        private static DateTimeOffset? Unix(JsonElement entry, string name)
        {
            if (!TryLong(entry, name, out var seconds) || seconds <= 0) return null;
            try { return DateTimeOffset.FromUnixTimeSeconds(seconds).ToUniversalTime(); }
            catch (ArgumentOutOfRangeException) { return null; }
        }
    }

    // Public only so the read-only collection health read can report the scheduler failure type without inventing a
    // second exception hierarchy; the message is still the sanitized SafeMessage and never a raw upstream body.
    public sealed class QinglongException : Exception
    {
        public QinglongException(string safeMessage) : base(safeMessage) => SafeMessage = safeMessage;
        public string SafeMessage { get; }
    }
}
