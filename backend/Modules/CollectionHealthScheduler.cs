using System.Globalization;

namespace Yfn.Workbench.Api.Modules;

// Scheduler evidence for collection health (read-only).
//
// The mapper turns one live Qinglong cron entry into the collector identity it really is. It parses the command with an
// ANCHORED grammar of the collectors this project actually installs: a known script path plus exactly the flags that
// script takes, or nothing. No substring, task name, regular expression over the whole command or arbitrary user text
// can ever produce an interface claim. A command that is not one of the recognised shapes stays "unmapped", so the UI
// can list it separately instead of guessing what it might collect.
//
// Recognised shapes (installed on the current host):
//   yfn_new/yfn_raw.py --interface NNN --mode daily [--profile <name>]   -> ERP interface NNN (verbatim catalogued id)
//   yfn_new/yfn_market_traffic.py --capability marketTraffic              -> MCP marketTraffic
//   yfn_new/yfn_top100.py --capability top100 [--scheduled]               -> MCP top100
//   yfn_new/yfn_keyword_monitoring.py [--manual]                          -> MCP keyword Monitoring
//   yfn_new/yfn_competitor_monitoring.py [--manual]                       -> MCP competitor monitoring
//   yfn_new/yfn_translation.py                                            -> translation maintenance (no health row)
//   yfn_new/yfn_project.py --config <path>                                -> reporting projection (no health row)
//   yfn_new/yfn_fixed_window.py --capability <declared capability>        -> fixed-window capability (no health row)
//
// Task outcome and data verdict are SEPARATE: the latest settled instance proves only that the process ended (exit 0)
// or failed (non-zero). It never proves that a complete data window was published. The mapper therefore reports
// `state` (task outcome) and the health builder reports `dataState` (publication verdict) independently.
public static class CollectionHealthScheduler
{
    public const string RawScript = "yfn_new/yfn_raw.py";
    public const string MarketTrafficScript = "yfn_new/yfn_market_traffic.py";
    public const string Top100Script = "yfn_new/yfn_top100.py";
    public const string KeywordScript = "yfn_new/yfn_keyword_monitoring.py";
    public const string CompetitorScript = "yfn_new/yfn_competitor_monitoring.py";
    public const string TranslationScript = "yfn_new/yfn_translation.py";
    public const string ProjectScript = "yfn_new/yfn_project.py";
    public const string FixedWindowScript = "yfn_new/yfn_fixed_window.py";

    // Task kinds of the scheduler block. Only rawInterface and the four MCP modules own a health row; the remaining
    // kinds are listed with state/instance evidence but without an invented interface.
    public const string RawInterfaceKind = "rawInterface";
    public const string FixedWindowKind = "fixedWindow";
    public const string ProjectionKind = "projection";
    public const string TranslationKind = "translation";
    public const string UnmappedKind = "unmapped";

    public static readonly string[] FixedCapabilityKeys = CollectionScheduler.CapabilityKeys;

    // One mapped scheduler task. InterfaceId is null when the command owns no health row (fixed window, projection,
    // translation, unknown legacy one-shot). InterfaceIds is the JSON-array form of the same fact for the UI.
    public sealed record MappedTask(string TaskId, string? Name, string Command, string? InterfaceId, string? Module,
        string Kind, IReadOnlyList<string> InterfaceIds, bool? Disabled, int? Status,
        CollectionScheduler.SchedulerHealthTask Source);

    public sealed record Identity(string? InterfaceId, string? Module, string Kind, IReadOnlyList<string> InterfaceIds)
    {
        public static readonly Identity None = new(null, null, UnmappedKind, []);
    }

    // Pure: no scheduler, database or provider call.
    public static MappedTask Map(CollectionScheduler.SchedulerHealthTask task)
    {
        var identity = Identify(task.Command);
        return new MappedTask(task.TaskId, task.Name, (task.Command ?? "").Trim(), identity.InterfaceId,
            identity.Module, identity.Kind, identity.InterfaceIds, task.Disabled, task.Status, task);
    }

    public static Identity Identify(string command)
    {
        var tokens = (command ?? "").Trim().Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (tokens.Length == 0) return Identity.None;
        var script = tokens[0];
        var args = tokens[1..];

        // ERP per-interface collectors. The interface id is the exact three-digit token of --interface; it is taken
        // verbatim (the catalogue and the task agree) instead of being searched for anywhere in the command.
        if (string.Equals(script, RawScript, StringComparison.Ordinal))
        {
            if (!OnlyFlags(args, ["--interface", "--mode", "--profile"])) return Identity.None;
            var interfaceId = ValueOf(args, "--interface");
            if (interfaceId is null || interfaceId.Length != 3 || !interfaceId.All(char.IsAsciiDigit)) return Identity.None;
            if (!string.Equals(ValueOf(args, "--mode"), "daily", StringComparison.Ordinal)) return Identity.None;
            var consumer = OperationsCatalog.Consumers.FirstOrDefault(item => item.InterfaceId == interfaceId);
            return new Identity(interfaceId, consumer?.ModuleKey, RawInterfaceKind, [interfaceId]);
        }

        if (string.Equals(script, MarketTrafficScript, StringComparison.Ordinal))
            return Matches(args, [["--capability", "marketTraffic"]])
                ? new Identity("market_traffic_publication", "marketTraffic", "marketTraffic",
                    ["market_traffic_publication"])
                : Identity.None;

        if (string.Equals(script, Top100Script, StringComparison.Ordinal))
            return Matches(args, [["--capability", "top100"], ["--capability", "top100", "--scheduled"]])
                ? new Identity("top100_snapshot", "top100", "top100", ["top100_snapshot"])
                : Identity.None;

        if (string.Equals(script, KeywordScript, StringComparison.Ordinal))
            return Matches(args, [[], ["--manual"]])
                ? new Identity("keyword_rank_daily", "keywordMonitoring", "keywordMonitoring", ["keyword_rank_daily"])
                : Identity.None;

        if (string.Equals(script, CompetitorScript, StringComparison.Ordinal))
            return Matches(args, [[], ["--manual"]])
                ? new Identity("competitor_snapshot_daily", "competitorMonitoring", "competitorMonitoring",
                    ["competitor_snapshot_daily"])
                : Identity.None;

        if (string.Equals(script, TranslationScript, StringComparison.Ordinal))
            return Matches(args, [[]]) ? new Identity(null, null, TranslationKind, []) : Identity.None;

        if (string.Equals(script, ProjectScript, StringComparison.Ordinal))
        {
            if (!OnlyFlags(args, ["--config"])) return Identity.None;
            return ValueOf(args, "--config") is { Length: > 0 }
                ? new Identity(null, null, ProjectionKind, [])
                : Identity.None;
        }

        if (string.Equals(script, FixedWindowScript, StringComparison.Ordinal))
        {
            if (!OnlyFlags(args, ["--capability"])) return Identity.None;
            var capability = ValueOf(args, "--capability");
            return capability is not null && FixedCapabilityKeys.Contains(capability, StringComparer.Ordinal)
                ? new Identity("fixedWindow:" + capability, null, FixedWindowKind, ["fixedWindow:" + capability])
                : Identity.None;
        }

        // Obsolete one-shot recovery/smoke scripts and anything else: listed, counted, never mapped to an interface.
        return Identity.None;
    }

    // A flag list where every flag takes exactly one value. A bare word, a repeated flag or an unknown flag means the
    // command is not the recognised shape.
    private static bool OnlyFlags(IReadOnlyList<string> args, string[] known)
    {
        for (var index = 0; index < args.Count; index++)
        {
            if (!args[index].StartsWith("--", StringComparison.Ordinal)) return false;
            if (!known.Contains(args[index], StringComparer.Ordinal)) return false;
            if (index + 1 >= args.Count || args[index + 1].StartsWith("--", StringComparison.Ordinal)) return false;
            index++;
        }
        return true;
    }

    private static string? ValueOf(IReadOnlyList<string> args, string flag)
    {
        var value = (string?)null;
        for (var index = 0; index < args.Count; index++)
        {
            if (!string.Equals(args[index], flag, StringComparison.Ordinal)) continue;
            if (value is not null) return null;
            if (index + 1 >= args.Count || args[index + 1].StartsWith("--", StringComparison.Ordinal)) return null;
            value = args[index + 1];
        }
        return value;
    }

    private static bool Matches(IReadOnlyList<string> args, string[][] allowed) =>
        allowed.Any(candidate => candidate.SequenceEqual(args, StringComparer.Ordinal));

    // The task whose latest instance is the authoritative outcome of one interface: an enabled task first (a disabled
    // manual one-shot must not override the scheduled collector), then the newest instance start, then the task id.
    public static MappedTask? Primary(IReadOnlyList<MappedTask> tasks)
    {
        var candidates = tasks.Where(task => task.InterfaceId is not null).ToArray();
        if (candidates.Length == 0) return null;
        return candidates
            .OrderBy(task => task.Disabled == true ? 1 : 0)
            .ThenByDescending(task => task.Source.StartedAt ?? DateTimeOffset.MinValue)
            .ThenBy(task => task.TaskId, StringComparer.Ordinal)
            .First();
    }

    // Task outcome from the latest instance only. Exit code 0 is a successful PROCESS, not a complete data window; that
    // distinction is carried by the separate dataState of the health row.
    public static string TaskState(MappedTask task, out string? reason)
    {
        var source = task.Source;
        if (source.Problem is { Length: > 0 } problem)
        {
            reason = "调度任务 " + task.TaskId + " 的实例记录不可读：" + problem;
            return "unknown";
        }
        if (source.InstanceId is null)
        {
            if (task.Disabled == true)
            {
                reason = "调度任务 " + task.TaskId + " 已停用，且没有记录到任何运行实例。";
                return "paused";
            }
            reason = "调度任务 " + task.TaskId + " 没有记录到任何运行实例（可能尚未运行）。";
            return "unknown";
        }
        if (!source.Settled)
        {
            reason = "调度任务 " + task.TaskId + " 最近一次运行尚未结束（" + (source.InstancePhase ?? "pending") + "）。";
            return "running";
        }
        if (source.ExitCode is not { } exit)
        {
            reason = "调度任务 " + task.TaskId + " 的最近一次运行有结束时间但没有整数退出码，无法判定结果。";
            return "unknown";
        }
        var when = source.FinishedAt is { } finished ? "（结束于 " + Moment(finished) + "）" : "";
        if (exit == 0)
        {
            reason = "调度任务 " + task.TaskId + " 最近一次运行以退出码 0 结束" + when +
                     "；这只说明进程成功结束，采集数据是否完整见 dataState。";
            return "succeeded";
        }
        reason = "调度任务 " + task.TaskId + " 最近一次运行以退出码 " + exit + " 结束" + when + "。";
        return "failed";
    }

    // Pure: the scheduler part of one row's verdict. `dbState` is the database/publication verdict for the same
    // interface; `null` means "no database evidence at all" (for example an interface that never ran). The scheduler
    // can only make a row worse or transient; exit code 0 returns the data verdict unchanged.
    public static string Verdict(string? dbState, IReadOnlyList<MappedTask> tasks, out string? reason)
    {
        var primary = Primary(tasks);
        if (primary is null)
        {
            reason = dbState is null ? "调度器中没有任何与采集内容匹配的任务。" : null;
            return dbState ?? "unknown";
        }
        var state = TaskState(primary, out var taskReason);
        switch (state)
        {
            case "failed":
            case "running":
            case "paused":
                reason = taskReason;
                return state;
            case "unknown":
                reason = taskReason;
                return dbState is "succeeded" or "partial" or "failed" ? dbState : "unknown";
        }
        // Successful instance: the data verdict decides, and the task sentence is kept as extra context.
        reason = taskReason;
        return dbState ?? (primary.Disabled == true ? "paused" : "unknown");
    }

    // Pure summary: counts ACTUAL distinct task ids and tasks that own no health row (fixed window, projection,
    // translation, unrecognised one-shot), never a configured/expected number. A synthetic fixed-window id is not a
    // health interface, so it is counted here rather than as a mapped interface.
    public static (int TaskCount, int Unmapped) Counts(IReadOnlyList<MappedTask> tasks) =>
        (tasks.Select(task => task.TaskId).Distinct(StringComparer.Ordinal).Count(),
            tasks.Count(task => task.InterfaceId is null || task.Kind == FixedWindowKind));

    // The existing contract of this field is exactly "cron" | "manual": an empty/absent expression is a manually started
    // task. A one-shot "@once" expression is not an invented third value - it is reported verbatim in `schedule`.
    public static string ScheduleKind(string? schedule) =>
        string.IsNullOrWhiteSpace(schedule) ? "manual" : "cron";

    private static string Moment(DateTimeOffset value) =>
        value.ToOffset(TimeSpan.FromHours(8)).ToString("yyyy-MM-ddTHH:mm:sszzz", CultureInfo.InvariantCulture);
}
