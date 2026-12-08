using System.Diagnostics;
using System.Net;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Yfn.Workbench.Api.Infrastructure;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Checks;

// Offline checks of the search-term translation automation: measured counts, the durable revision gate, the
// translation-only synchronization (fake transport), the live schedule verification and dispatch (fake Qinglong HTTP),
// and the cross-process manual-path coordination. No network, DNS, database, SSH, browser or paid model call.
public static class TranslationAutomationChecks
{
    public static void Run(Action<bool, string> assert)
    {
        StoreStatements(assert);
        Counts(assert);
        CredentialSync(assert);
        StdinEncoding(assert);
        ManualCoordination(assert);
        Scheduler(assert);
    }

    // ------------------------------------------------------------------ revision bump: no INSERT, exactly one gate row
    private static void StoreStatements(Action<bool, string> assert)
    {
        // Migration 0027 pre-inserts the singleton and grants yfn_ops_app SELECT/UPDATE only, so the API must never rely
        // on an INSERT grant that the real role does not have.
        var sql = PostgresTranslationAutomationStore.BeginRevisionSql;
        assert(!sql.Contains("INSERT", StringComparison.OrdinalIgnoreCase) &&
               sql.Contains("WHERE singleton", StringComparison.Ordinal) &&
               sql.Contains("RETURNING desired_revision", StringComparison.Ordinal),
            "Bumping the revision updates only the pre-inserted singleton and never INSERTs");
        assert(PostgresTranslationAutomationStore.IsSingleRevisionRow(1) &&
               !PostgresTranslationAutomationStore.IsSingleRevisionRow(0) &&
               !PostgresTranslationAutomationStore.IsSingleRevisionRow(2),
            "A revision bump must affect exactly one gate row; zero or more is an honest missing-gate error");
    }

    // ------------------------------------------------------------------ counts: exact sets, excluded, failed subset
    private static void Counts(Action<bool, string> assert)
    {
        // Exact trim identity: "Blue Ring" and "blue ring" are two different cache identities; no case folding happens.
        var scan = new TranslationSourceScan(
        [
            new TranslationCandidate("Blue Ring", 9),
            new TranslationCandidate("blue ring", 9),
            new TranslationCandidate("  ring  ", 8),
        ], 3292);
        var failures = new[]
        {
            new TranslationAutomationFailure("blue ring", 2, DateTimeOffset.UtcNow, "transport"),
            new TranslationAutomationFailure("Blue Ring", 1, DateTimeOffset.UtcNow, "malformed"),
        };
        var counts = TranslationAutomationQueries.ComposeCounts(scan, ["Blue Ring", "unrelated cached"], failures);
        assert(counts.Total == 3 && counts.Cached == 1 && counts.Pending == 2 && counts.Failed == 1 &&
               counts.Excluded == 3292,
            "Counts are the exact valid/cached/failed intersection with the measured excluded population");
        assert(TranslationAutomationQueries.ComposeCounts(scan, ["blue  ring"], failures).Cached == 0,
            "Whitespace or case differences never count as the same cached identity");
        assert(TranslationAutomationQueries.ComposeCounts(scan, ["Blue Ring", "blue ring"], failures).Failed == 0,
            "A cached term is never counted as failed even when a failure row still exists");

        assert(!TranslationCandidateReader.IsTranslatable(new TranslationCandidate("B0ABCDE123", 10)),
            "An ASIN-only term is excluded from the translatable population");
        assert(TranslationCandidateReader.IsTranslatable(new TranslationCandidate("Blue Ring", 9)),
            "A normal multilingual term stays translatable with its case and order");
        assert(!TranslationCandidateReader.IsTranslatable(new TranslationCandidate("long", 501)),
            "A term longer than 500 characters is excluded");
        assert(TranslationCandidateReader.AsinOnlySqlPattern == "^B0[0-9A-Za-z]{8}$",
            "The ASIN-only rule is the exact measured SQL pattern");
    }

    // ------------------------------------------------------------------ revision gate + translation-only synchronization
    private static void CredentialSync(Action<bool, string> assert)
    {
        var root = TempRoot();
        var store = new ModelCredentialStore(root);

        // Disabled (the shipped default): mutations stay local-only and never touch the gate or the transport.
        var disabledStore = new FakeAutomationStore();
        var disabledTransport = new FakeSyncTransport();
        var disabled = new TranslationAutomationService(Options(enabled: false), store, disabledStore, disabledTransport);
        assert(disabled.ReadStateAsync(CancellationToken.None).GetAwaiter().GetResult().SyncState ==
               TranslationAutomationState.NotConfigured,
            "With automation disabled the sync state is notConfigured and no database is read");
        var localOnly = disabled.RunMutationAsync(inner => store.CreateAsync(Draft("siliconflow", "secret-local-01"),
            inner), CancellationToken.None).GetAwaiter().GetResult();
        assert(localOnly.Id.Length > 0 && disabledStore.Revisions.Count == 0 && disabledTransport.Pushes == 0,
            "With automation disabled a credential mutation is local-only: no revision and no push");
        store.DeleteAsync(localOnly.Id, CancellationToken.None).GetAwaiter().GetResult();

        var fake = new FakeAutomationStore();
        var transport = new FakeSyncTransport();
        var service = new TranslationAutomationService(Options(enabled: true), store, fake, transport);
        var ct = CancellationToken.None;

        // A broken gate rejects the mutation BEFORE the private file is created.
        fake.FailBump = true;
        var rejected = false;
        try
        {
            service.RunMutationAsync(inner => store.CreateAsync(Draft("siliconflow", "secret-gate-01"), inner), ct)
                .GetAwaiter().GetResult();
        }
        catch (TranslationAutomationUnavailableException error)
        {
            rejected = error.Code == "translationAutomationUnavailable";
        }
        assert(rejected && store.ReadAsync(ct).Result.Translation.Length == 0,
            "A broken gate rejects the translation mutation with a safe error before the settings are saved");
        assert(fake.Phases.Count == 0 && transport.Pushes == 0,
            "A rejected mutation neither bumps a revision nor pushes a snapshot");

        // Recovery: the same mutation then succeeds, bumps first, pushes the exact snapshot and marks the revision synced.
        fake.FailBump = false;
        var first = service.RunMutationAsync(inner => store.CreateAsync(Draft("siliconflow", "secret-alpha-01"), inner),
            ct).GetAwaiter().GetResult();
        assert(fake.Phases.SequenceEqual(["bump", "synced"]),
            "The revision is bumped before the local save and marked synced only after the acknowledgement");
        assert(fake.Desired == fake.Applied && fake.State.SyncState == TranslationAutomationState.Synced &&
               fake.State.Ready,
            "A verified acknowledgement is the only thing that makes the revision ready");
        var pushed = transport.Last!;
        assert(pushed.Revision == fake.Desired && pushed.Keys.Length == 1 &&
               pushed.Keys[0].Secret == "secret-alpha-01" && pushed.Keys[0].Enabled && pushed.Keys[0].Priority == 1,
            "The pushed snapshot carries the exact saved translation key and its order");
        var publicJson = JsonSerializer.Serialize(ModelSettingsQueries.CredentialDto.From(first),
            new JsonSerializerOptions(JsonSerializerDefaults.Web));
        assert(!publicJson.Contains("secret-alpha-01", StringComparison.Ordinal) &&
               publicJson.Contains("\"secretHint\":\"****a-01\"", StringComparison.Ordinal),
            "The credential DTO exposes only the masked hint of the saved secret");
        var syncJson = JsonSerializer.Serialize(TranslationAutomationQueries.SyncDto(fake.State),
            new JsonSerializerOptions(JsonSerializerDefaults.Web));
        assert(!syncJson.Contains("secret-alpha-01", StringComparison.Ordinal) &&
               !syncJson.Contains("example.com", StringComparison.Ordinal),
            "The automation sync DTO carries no key, endpoint or URL");

        // JEV changes stay independent: no revision and no push.
        var jev = store.CreateAsync(new ModelCredentialDraft("jev", "jev", "https://jev.example.com/v1", "jev-model",
            "secret-jev-0001", true), ct).GetAwaiter().GetResult();
        // JEV is routed exactly like the endpoint does for a JEV credential: straight to the store, never through the
        // translation gate, and it must not create a revision or a push.
        store.UpdateAsync(jev.Id, new ModelCredentialUpdate("jev", "https://jev.example.com/v1", "jev-model-2", null,
            true), ct).GetAwaiter().GetResult();
        assert(jev.Id.Length > 0 && fake.Revisions.Count == 1 && transport.Pushes == 1,
            "A JEV mutation is never synchronized and never bumps the translation revision");
        // Update and reorder of the translation group each bump a fresh revision and push the new exact snapshot.
        var second = service.RunMutationAsync(inner => store.CreateAsync(Draft("mistral", "secret-beta-0002"), inner), ct)
            .GetAwaiter().GetResult();
        service.RunMutationAsync(inner => store.UpdateAsync(first.Id, new ModelCredentialUpdate("siliconflow",
            "https://api.example.com/v1", "qwen-max", null, false), inner), ct).GetAwaiter().GetResult();
        assert(transport.Last!.Keys.Length == 2 &&
               transport.Last.Keys.Single(key => key.Id == first.Id) is { Enabled: false, Model: "qwen-max" },
            "Disabling a key synchronizes the exact updated row, including its disabled flag");
        service.RunMutationAsync(inner => store.ReorderAsync(ModelCredentialStore.TranslationPurpose,
            [second.Id, first.Id], inner), ct).GetAwaiter().GetResult();
        assert(fake.Revisions.Count == 4 && transport.Last!.Keys[0].Id == second.Id &&
               transport.Last.Keys[1].Id == first.Id,
            "Reordering synchronizes the new saved order under a fresh revision");

        // Stale revision: an acknowledgement of a different revision is never reported as synced.
        transport.AckRevisionOverride = "rev_999";
        var failed = false;
        try
        {
            service.SyncNowAsync(ct).GetAwaiter().GetResult();
        }
        catch (TranslationSyncException error)
        {
            failed = error.Code == "syncAckMismatch";
        }
        assert(failed && fake.State.SyncState == TranslationAutomationState.Failed &&
               fake.State.DesiredRevision != fake.State.AppliedRevision && !fake.State.Ready,
            "A mismatched acknowledgement leaves the revision failed and unready instead of claiming success");

        // A transport failure does not undo the local save; the explicit sync recovers it.
        transport.AckRevisionOverride = null;
        transport.Fail = true;
        var saved = service.RunMutationAsync(inner => store.CreateAsync(Draft("other", "secret-gamma-003"), inner), ct)
            .GetAwaiter().GetResult();
        assert(saved.Id.Length > 0 && fake.State.SyncState == TranslationAutomationState.Failed &&
               !fake.State.Ready,
            "A failed synchronization keeps the local save and leaves the remote gate unready");
        transport.Fail = false;
        var recovered = service.SyncNowAsync(ct).GetAwaiter().GetResult();
        assert(recovered.Synced && fake.State.SyncState == TranslationAutomationState.Synced && fake.State.Ready &&
               transport.Last!.Keys.Length == 3,
            "The explicit sync repairs a failed state with the currently saved snapshot");

        // Deleting the last translation key synchronizes an EMPTY list instead of leaving stale keys behind.
        var all = store.ReadAsync(ct).GetAwaiter().GetResult().Translation.Select(item => item.Id).ToArray();
        foreach (var id in all)
            service.RunMutationAsync(inner => store.DeleteAsync(id, inner), ct).GetAwaiter().GetResult();
        assert(transport.Last!.Keys.Length == 0 && fake.State.SyncState == TranslationAutomationState.Synced,
            "Deleting every translation key synchronizes an empty snapshot and stays ready with zero keys");
        assert(store.ReadAsync(ct).GetAwaiter().GetResult().Jev.Length == 1,
            "Deleting translation keys never touches a JEV credential");

        // Mutations and their synchronization are serialized: never two overlapping saves.
        var active = 0;
        var maxActive = 0;
        var phasesBefore = fake.Phases.Count;
        Task<int> Mutation(string channel, string secret) => service.RunMutationAsync(async inner =>
        {
            var now = Interlocked.Increment(ref active);
            lock (fake) maxActive = Math.Max(maxActive, now);
            await Task.Delay(40, inner);
            Interlocked.Decrement(ref active);
            return (await store.CreateAsync(Draft(channel, secret), inner)).Priority;
        }, CancellationToken.None);
        Task.WaitAll(Mutation("a", "secret-serial-01"), Mutation("b", "secret-serial-02"));
        var phases = fake.Phases.Skip(phasesBefore).ToArray();
        assert(maxActive == 1 && phases.SequenceEqual(["bump", "synced", "bump", "synced"]),
            "Concurrent translation mutations and their synchronizations run one after another");

        // Cancellation changes neither the local settings nor the number of revisions: nothing is saved half-way.
        var revisionsBeforeCancel = fake.Revisions.Count;
        using (var cancelled = new CancellationTokenSource())
        {
            cancelled.Cancel();
            var threw = false;
            try
            {
                service.RunMutationAsync(inner => store.CreateAsync(Draft("cancel", "secret-cancel-01"), inner),
                    cancelled.Token).GetAwaiter().GetResult();
            }
            catch (OperationCanceledException) { threw = true; }
            catch (TranslationAutomationUnavailableException) { threw = true; }
            assert(threw && fake.Revisions.Count == revisionsBeforeCancel &&
                   store.ReadAsync(ct).Result.Translation.All(row => row.Channel != "cancel"),
                "A cancelled mutation changes neither the settings nor the revision count");
        }
    }


    // ------------------------------------------- real local child: BOM-free UTF-8 stdin, safe mapped failure code
    private static void StdinEncoding(Action<bool, string> assert)
    {
        // The measured live shape: a config path and a channel with Chinese characters. The guard script validates the
        // exact text AND strict UTF-8 without a BOM itself, so a corrupted pipe is reported as a failed check and the
        // payload is never printed. No network, no SSH, no real synchronization script is used.
        var root = TempRoot();
        var folder = Path.Combine(Path.GetDirectoryName(root)!, "翻译-配置");
        Directory.CreateDirectory(folder);
        var configPath = Path.Combine(folder, "translation-sync.json");
        File.WriteAllText(configPath, "{}", new UTF8Encoding(false));
        const string channel = "硅基流动";
        var guard = Path.Combine(folder, "stdin-guard.cjs");
        File.WriteAllText(guard, GuardScript(configPath, channel), new UTF8Encoding(false));
        var failing = Path.Combine(folder, "fail-guard.cjs");
        File.WriteAllText(failing, FailScript, new UTF8Encoding(false));
        var node = FindNode();

        TranslationSyncSnapshot Snapshot() => new("rev_7",
            [new TranslationSyncKey("key-1", channel, "https://api.example.com/v1", "model-x", "secret-stdin-01",
                true, 1)]);

        var delivered = false;
        try
        {
            var ack = new NodeTranslationSyncTransport(new TranslationAutomationOptions(true, node, guard, configPath, 60))
                .SyncAsync(Snapshot(), CancellationToken.None).GetAwaiter().GetResult();
            delivered = ack.Revision == "rev_7" && ack.Count == 1;
        }
        catch (TranslationSyncException)
        {
            delivered = false;
        }
        assert(delivered,
            "The snapshot reaches Node as exact BOM-free UTF-8 JSON even when the config path and channel are Chinese");

        var mapped = "";
        var reasonSafe = false;
        try
        {
            new NodeTranslationSyncTransport(new TranslationAutomationOptions(true, node, failing, configPath, 60))
                .SyncAsync(Snapshot(), CancellationToken.None).GetAwaiter().GetResult();
        }
        catch (TranslationSyncException error)
        {
            mapped = error.Code;
            reasonSafe = error.Reason.Length > 0 && !error.Reason.Contains("SYNC_", StringComparison.Ordinal);
        }
        assert(mapped == "syncInputInvalid" && reasonSafe,
            "A fixed Node failure code is surfaced as a specific safe code, never the blank transport failure or raw stderr");
    }

    // Validates stdin bytes strictly and acknowledges only the exact expected payload; never echoes any value.
    private static string GuardScript(string configPath, string channel) => $$"""
        'use strict';
        const expectedConfigPath = {{JsonSerializer.Serialize(configPath)}};
        const expectedChannel = {{JsonSerializer.Serialize(channel)}};
        const chunks = [];
        process.stdin.on('data', function (chunk) { chunks.push(chunk); });
        process.stdin.on('end', function () {
          const bytes = Buffer.concat(chunks);
          const bom = bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF;
          let decoded = null;
          try { decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (error) { decoded = null; }
          let payload = null;
          try { payload = JSON.parse(decoded); } catch (error) { payload = null; }
          const exact = payload !== null && payload.configPath === expectedConfigPath &&
            Array.isArray(payload.keys) && payload.keys.length === 1 &&
            payload.keys[0] && payload.keys[0].channel === expectedChannel;
          if (!decoded || bom || !exact) {
            process.stderr.write(JSON.stringify({ error: 'SYNC_INPUT_INVALID' }) + '\n');
            process.exitCode = 1;
            return;
          }
          process.stdout.write(JSON.stringify({ revision: payload.revision, count: payload.keys.length }) + '\n');
        });
        """;

    // Consumes stdin and exits with the fixed helper failure line, exactly like the real transport script does.
    private const string FailScript = """
        'use strict';
        process.stdin.on('data', function () { });
        process.stdin.on('end', function () {
          process.stderr.write(JSON.stringify({ error: 'SYNC_INPUT_INVALID' }) + '\n');
          process.exitCode = 1;
        });
        """;
    // ------------------------------------------------------------------ manual path: shared term locks, cached reuse, persist first
    private static void ManualCoordination(Action<bool, string> assert)
    {
        var root = TempRoot();
        var store = new ModelCredentialStore(root);
        store.CreateAsync(Draft("siliconflow", "secret-manual-01"), CancellationToken.None).GetAwaiter().GetResult();
        var cache = new FakeCache();
        var provider = new FakeProvider();
        provider.Respond = (body, _, _) => Task.FromResult(Completion(MappingFor(body)));
        var locks = new FakeLocks();
        var service = new SearchTermTranslationService(store, cache,
            new OpenAiCompatibleChatClient(new HttpClient(provider), PublicResolver), null,
            TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(10), locks);

        // Another process already owns "beta": it must not be billed again, and it must not look like a plain miss.
        locks.Held = ["alpha"];
        var response = service.TranslateAsync(["alpha", "beta"], CancellationToken.None).GetAwaiter().GetResult();
        var alpha = response.Items.Single(item => item.Text == "alpha");
        var beta = response.Items.Single(item => item.Text == "beta");
        assert(alpha.Status == "translated" && alpha.Translation == "阿尔法",
            "An owned missing term is translated and reported");
        assert(beta.Status == "failed" && beta.ErrorCode == "translationInProgress",
            "A term owned by another process is failed with translationInProgress, never missing or translated");
        assert(provider.Calls.Count == 1 && provider.Calls[0].Contains("alpha", StringComparison.Ordinal) &&
               !provider.Calls[0].Contains("beta", StringComparison.Ordinal),
            "Only the owned term is sent to the provider");
        assert(cache.Saved.Count == 1 && cache.Saved[0].SourceText == "alpha",
            "The owned term is persisted before it is reported as translated");
        assert(locks.Leases == 1,
            "The manual path takes exactly one shared lease and holds it across the provider call and the save");

        // A second call reuses the cache and bills nothing, for both the translated and the previously blocked term.
        locks.Held = ["alpha", "beta"];
        var cached = service.TranslateAsync(["alpha"], CancellationToken.None).GetAwaiter().GetResult();
        assert(cached.Items[0].Status == "cached" && provider.Calls.Count == 1,
            "A cached value is reused without another provider call");

        // Persistence failure is a storage failure, not a fake success.
        locks.Held = ["gamma"];
        cache.FailSave = true;
        var saveFailed = false;
        try
        {
            service.TranslateAsync(["gamma"], CancellationToken.None).GetAwaiter().GetResult();
        }
        catch (TranslationUnavailableException) { saveFailed = true; }
        assert(saveFailed && cache.Saved.All(entry => entry.SourceText != "gamma"),
            "A value that cannot be persisted is never reported as translated");
        cache.FailSave = false;

        // Cancellation before the call performs no save.
        using (var cancelled = new CancellationTokenSource())
        {
            cancelled.Cancel();
            var threw = false;
            try { service.TranslateAsync(["delta"], cancelled.Token).GetAwaiter().GetResult(); }
            catch (OperationCanceledException) { threw = true; }
            assert(threw && cache.Saved.All(entry => entry.SourceText != "delta"),
                "Cancellation stops before any provider call or save");
        }

        // The service without a lock seam keeps its original in-process behaviour.
        var plain = new SearchTermTranslationService(store, cache,
            new OpenAiCompatibleChatClient(new HttpClient(provider), PublicResolver), null,
            TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(10));
        var plainResponse = plain.TranslateAsync(["gamma"], CancellationToken.None).GetAwaiter().GetResult();
        assert(plainResponse.Items[0].Status == "translated",
            "A deployment without the term-lock seam keeps the previous manual translation behaviour");
    }

    // ------------------------------------------------------------------ live schedule verification and dispatch
    private static void Scheduler(Action<bool, string> assert)
    {
        var statePath = Path.Combine(TempRoot(), "collection-state.json");
        var schedulerTransport = new FakeScheduler();
        var scheduler = CollectionScheduler.WithTransport(Configuration(statePath, "42"), schedulerTransport);

        var schedule = scheduler.ReadTranslationAutomationScheduleAsync(CancellationToken.None).GetAwaiter()
            .GetResult();
        assert(schedule.Configured && schedule.Enabled && schedule.Cron == "*/10 * * * *" && schedule.Reason is null,
            "A mapped translation task with the expected command and cron is reported as scheduled");

        var dispatch = scheduler.DispatchTranslationRunAsync(CancellationToken.None).GetAwaiter().GetResult();
        assert(dispatch.Accepted && !dispatch.AlreadyRunning && dispatch.RequestId is { Length: > 5 } &&
               schedulerTransport.RunCalls == 1,
            "A manual run dispatches the existing mapped task once and returns a request id");

        // An unsettled instance of the same fixed task means the same command is already running.
        schedulerTransport.InstancesNonSettled = true;
        schedulerTransport.RunCalls = 0;
        var running = scheduler.DispatchTranslationRunAsync(CancellationToken.None).GetAwaiter().GetResult();
        assert(!running.Accepted && running.AlreadyRunning && running.RequestId is null &&
               schedulerTransport.RunCalls == 0,
            "An active instance of the same task is reported as alreadyRunning without a second dispatch");
        schedulerTransport.InstancesNonSettled = false;

        // A configured file alone is never claimed active: the live cron must match.
        schedulerTransport.CronSchedule = "0 9 * * *";
        var mismatch = scheduler.ReadTranslationAutomationScheduleAsync(CancellationToken.None).GetAwaiter()
            .GetResult();
        assert(mismatch.Configured && !mismatch.Enabled && mismatch.Cron == "0 9 * * *" && mismatch.Reason is not null,
            "A live cron different from the expected ten-minute schedule is reported as not enabled");
        var refused = scheduler.DispatchTranslationRunAsync(CancellationToken.None).GetAwaiter().GetResult();
        assert(!refused.Accepted && refused.Code == "notConfigured", "A mismatched cron refuses dispatch");
        schedulerTransport.CronSchedule = "*/10 * * * *";

        // An unknown dispatch outcome is reported and never retried.
        schedulerTransport.RunFails = true;
        schedulerTransport.RunCalls = 0;
        var unknown = scheduler.DispatchTranslationRunAsync(CancellationToken.None).GetAwaiter().GetResult();
        assert(!unknown.Accepted && unknown.StatusCode == 503 && unknown.Code == "dispatchUnconfirmed" &&
               schedulerTransport.RunCalls == 1,
            "An unconfirmed dispatch is a 503 and is not resubmitted");

        // Disabled live task: configured but not enabled.
        schedulerTransport.RunFails = false;
        schedulerTransport.AutomationDisabled = true;
        var disabledTask = scheduler.ReadTranslationAutomationScheduleAsync(CancellationToken.None).GetAwaiter()
            .GetResult();
        assert(disabledTask.Configured && !disabledTask.Enabled && disabledTask.Reason is not null,
            "A task the scheduler reports as disabled is configured but not enabled");
        schedulerTransport.AutomationDisabled = false;

        // Running / queued is a reason, NOT a disabled schedule: the cron stays enabled while the task is busy.
        schedulerTransport.AutomationStatus = 0;
        var busySchedule = scheduler.ReadTranslationAutomationScheduleAsync(CancellationToken.None).GetAwaiter()
            .GetResult();
        assert(busySchedule.Configured && busySchedule.Enabled && busySchedule.Cron == "*/10 * * * *" &&
               busySchedule.Reason is not null,
            "A running or queued translation task keeps the cron reported as enabled and explains the busy state");
        schedulerTransport.AutomationStatus = 3;
        assert(scheduler.ReadTranslationAutomationScheduleAsync(CancellationToken.None).GetAwaiter().GetResult()
                   .Enabled,
            "A queued instance does not turn the enabled cron into a disabled schedule");
        schedulerTransport.AutomationStatus = 1;

        // The live runtime time zone is part of the gate: a matching cron in another zone is not verified.
        schedulerTransport.Timezone = "UTC";
        var timezoneSchedule = scheduler.ReadTranslationAutomationScheduleAsync(CancellationToken.None).GetAwaiter()
            .GetResult();
        assert(timezoneSchedule.Configured && !timezoneSchedule.Enabled && timezoneSchedule.Reason is not null,
            "A scheduler runtime time zone other than Asia/Shanghai is reported as not enabled");
        schedulerTransport.RunCalls = 0;
        var timezoneDispatch = scheduler.DispatchTranslationRunAsync(CancellationToken.None).GetAwaiter().GetResult();
        assert(!timezoneDispatch.Accepted && timezoneDispatch.StatusCode == 409 &&
               schedulerTransport.RunCalls == 0,
            "A wrong scheduler runtime time zone refuses dispatch instead of starting a paid pass");
        schedulerTransport.Timezone = "Asia/Shanghai";
        // No mapping at all: not configured, explained.
        var unmapped = CollectionScheduler.WithTransport(Configuration(statePath, ""), new FakeScheduler());
        var unmappedSchedule = unmapped.ReadTranslationAutomationScheduleAsync(CancellationToken.None).GetAwaiter()
            .GetResult();
        var unmappedDispatch = unmapped.DispatchTranslationRunAsync(CancellationToken.None).GetAwaiter().GetResult();
        assert(!unmappedSchedule.Configured && !unmappedSchedule.Enabled && unmappedSchedule.Reason is not null &&
               !unmappedDispatch.Accepted && unmappedDispatch.Code == "notConfigured",
            "Without a translation mapping the schedule is not configured and dispatch is refused");
    }

    // ------------------------------------------------------------------ helpers
    // The regression needs a real local Node child; only a PATH lookup happens (no network, no SSH, no config file).
    private static string FindNode()
    {
        foreach (var entry in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator))
        {
            var directory = entry.Trim().Trim('"');
            if (directory.Length == 0) continue;
            foreach (var name in new[] { "node.exe", "node" })
            {
                var candidate = Path.Combine(directory, name);
                if (File.Exists(candidate)) return candidate;
            }
        }
        return "node";
    }

    private static ModelCredentialDraft Draft(string channel, string secret) => new("translation", channel,
        "https://api.example.com/v1", "model-" + channel, secret, true);

    private static TranslationAutomationOptions Options(bool enabled) => new(enabled, "node", "translation-sync.cjs",
        "translation-sync.json", 60);

    private static string TempRoot()
    {
        // ModelCredentialStore writes <contentRoot>/../private/ai-models.json, so the content root must be a per-check
        // subdirectory: an isolated private directory per call, never a shared one left over by an earlier run.
        var path = Path.Combine(Path.GetTempPath(), "yfn-translation-automation", Guid.NewGuid().ToString("N"), "backend");
        Directory.CreateDirectory(path);
        return path;
    }

    private static Task<IPAddress[]> PublicResolver(string host, CancellationToken ct) =>
        Task.FromResult(new[] { IPAddress.Parse("93.184.216.34") });

    private static HttpResponseMessage Completion(string content) => new(HttpStatusCode.OK)
    {
        Content = new StringContent(JsonSerializer.Serialize(new
        {
            choices = new[] { new { index = 0, message = new { role = "assistant", content } } },
        }), Encoding.UTF8, "application/json"),
    };

    private static string MappingFor(string body)
    {
        using var document = JsonDocument.Parse(body);
        var items = new List<object>();
        foreach (var message in document.RootElement.GetProperty("messages").EnumerateArray())
        {
            if (message.GetProperty("role").GetString() != "user") continue;
            using var sources = JsonDocument.Parse(message.GetProperty("content").GetString() ?? "[]");
            foreach (var source in sources.RootElement.EnumerateArray())
            {
                var id = source.GetProperty("id").GetString() ?? "";
                var text = source.GetProperty("source").GetString() ?? "";
                var translation = text switch
                {
                    "alpha" => "阿尔法",
                    "gamma" => "伽马",
                    "delta" => "德尔塔",
                    _ => "译文-" + text,
                };
                items.Add(new { id, translation });
            }
        }
        return JsonSerializer.Serialize(new { items });
    }

    // One Collection:Target configuration with all three fixed capabilities and the optional translation capability.
    private static IConfiguration Configuration(string statePath, string automationTaskId)
    {
        var values = new Dictionary<string, string?>
        {
            ["Collection:Target:Enabled"] = "true",
            ["Collection:Target:BaseUri"] = "http://127.0.0.1:5600",
            ["Collection:Target:ClientId"] = "client-id",
            ["Collection:Target:ClientSecret"] = "client-secret",
            ["Collection:Target:TargetInstance"] = "target-instance",
            ["Collection:Target:StatePath"] = statePath,
        };
        foreach (var key in CollectionScheduler.CapabilityKeys)
        {
            values[$"Collection:Target:Capabilities:{key}:TaskId"] = key switch
            {
                "recentTwoDayAdsSales" => "1",
                "todaySpSales" => "2",
                _ => "3",
            };
            values[$"Collection:Target:Capabilities:{key}:ExpectedCommand"] =
                "yfn_new/yfn_fixed_window.py --capability " + key;
            values[$"Collection:Target:Capabilities:{key}:SourceTasks:0:TaskId"] = "90";
            values[$"Collection:Target:Capabilities:{key}:SourceTasks:0:ExpectedCommand"] = "yfn_new/yfn_collect.py";
        }
        if (automationTaskId.Length > 0)
        {
            values["Collection:Target:Capabilities:translationAutomation:TaskId"] = automationTaskId;
            values["Collection:Target:Capabilities:translationAutomation:ExpectedCommand"] =
                CollectionScheduler.TranslationAutomationCommand;
        }
        return new ConfigurationBuilder().AddInMemoryCollection(values).Build();
    }

    // ------------------------------------------------------------------ fakes
    private sealed class FakeAutomationStore : ITranslationAutomationStore
    {
        public bool FailBump { get; set; }
        public List<string> Revisions { get; } = [];
        public List<string> Phases { get; } = [];
        public TranslationAutomationState State { get; set; } =
            new(TranslationAutomationState.NotConfigured, null, null, null, null);

        public string? Desired => State.DesiredRevision;
        public string? Applied => State.AppliedRevision;

        public Task<TranslationAutomationState> ReadStateAsync(CancellationToken ct) => Task.FromResult(State);

        public Task<string> BeginRevisionAsync(CancellationToken ct)
        {
            if (FailBump)
                throw new TranslationAutomationUnavailableException("translationAutomationUnavailable",
                    "翻译自动化数据表尚未启用。");
            var revision = "rev_" + (Revisions.Count + 1);
            Revisions.Add(revision);
            Phases.Add("bump");
            State = State with
            {
                SyncState = TranslationAutomationState.Pending,
                DesiredRevision = revision,
                ErrorCode = null,
            };
            return Task.FromResult(revision);
        }

        public Task MarkSyncedAsync(string revision, int keyCount, CancellationToken ct)
        {
            if (State.DesiredRevision != revision)
                throw new TranslationSyncException("syncRevisionSuperseded", "版本已被更新的编辑取代。");
            Phases.Add("synced");
            State = new TranslationAutomationState(TranslationAutomationState.Synced, revision, revision,
                DateTimeOffset.UtcNow, null);
            return Task.CompletedTask;
        }

        public Task MarkFailedAsync(string? revision, string errorCode, CancellationToken ct)
        {
            Phases.Add("failed");
            State = State with { SyncState = TranslationAutomationState.Failed, ErrorCode = errorCode };
            return Task.CompletedTask;
        }

        public Task<IReadOnlyCollection<string>> ReadCachedTextsAsync(CancellationToken ct) =>
            Task.FromResult<IReadOnlyCollection<string>>([]);

        public Task<IReadOnlyCollection<TranslationAutomationFailure>> ReadFailuresAsync(CancellationToken ct) =>
            Task.FromResult<IReadOnlyCollection<TranslationAutomationFailure>>([]);

        public Task<TranslationAutomationRun?> ReadLastRunAsync(CancellationToken ct) =>
            Task.FromResult<TranslationAutomationRun?>(null);
    }

    private sealed class FakeSyncTransport : ITranslationSyncTransport
    {
        public bool Fail { get; set; }
        public string? AckRevisionOverride { get; set; }
        public int Pushes { get; private set; }
        public TranslationSyncSnapshot? Last { get; private set; }

        public Task<TranslationSyncAck> SyncAsync(TranslationSyncSnapshot snapshot, CancellationToken ct)
        {
            Pushes++;
            Last = snapshot;
            if (Fail) throw new TranslationSyncException("syncTransportFailed", "同步进程未成功完成。");
            var revision = AckRevisionOverride ?? snapshot.Revision;
            return Task.FromResult(new TranslationSyncAck(revision, snapshot.Keys.Length));
        }
    }

    private sealed class FakeLocks : ITranslationTermLocks
    {
        public string[] Held { get; set; } = [];
        public int Leases { get; private set; }

        public Task<ITranslationTermLease> AcquireAsync(IReadOnlyList<string> texts, CancellationToken ct)
        {
            Leases++;
            return Task.FromResult<ITranslationTermLease>(
                new Lease(new HashSet<string>(texts.Where(text => Held.Contains(text)), StringComparer.Ordinal)));
        }

        private sealed class Lease(IReadOnlySet<string> held) : ITranslationTermLease
        {
            public IReadOnlySet<string> Held { get; } = held;

            public ValueTask DisposeAsync() => ValueTask.CompletedTask;
        }
    }

    private sealed class FakeCache : ISearchTermTranslationCache
    {
        public Dictionary<string, string> Values { get; } = new(StringComparer.Ordinal);
        public List<NewTranslation> Saved { get; } = [];
        public bool FailSave { get; set; }

        public Task<IReadOnlyDictionary<string, string>> ReadAsync(IReadOnlyList<string> sourceTexts,
            CancellationToken ct)
        {
            IReadOnlyDictionary<string, string> found = sourceTexts.Where(Values.ContainsKey)
                .ToDictionary(text => text, text => Values[text], StringComparer.Ordinal);
            return Task.FromResult(found);
        }

        public Task SaveAsync(IReadOnlyList<NewTranslation> translations, CancellationToken ct)
        {
            if (FailSave)
                throw new TranslationUnavailableException("translationCacheUnavailable", "缓存写入失败。");
            foreach (var entry in translations)
            {
                Saved.Add(entry);
                Values.TryAdd(entry.SourceText, entry.Translation);
            }
            return Task.CompletedTask;
        }
    }

    private sealed class FakeProvider : HttpMessageHandler
    {
        public List<string> Calls { get; } = [];

        public Func<string, int, CancellationToken, Task<HttpResponseMessage>> Respond { get; set; } =
            (_, _, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.ServiceUnavailable));

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            var body = request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken);
            Calls.Add(body);
            return await Respond(body, Calls.Count, cancellationToken);
        }
    }

    // Minimal Qinglong 2.21 open API double: fixed envelope, cron list, instances and the run endpoint.
    private sealed class FakeScheduler : HttpMessageHandler
    {
        public string CronSchedule { get; set; } = "*/10 * * * *";
        public bool AutomationDisabled { get; set; }
        public int AutomationStatus { get; set; } = 1;
        public string Timezone { get; set; } = "Asia/Shanghai";
        public bool InstancesNonSettled { get; set; }
        public bool RunFails { get; set; }
        public int RunCalls { get; set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            var path = request.RequestUri!.AbsolutePath;
            if (path.EndsWith("/open/auth/token", StringComparison.Ordinal))
                return Json(new { code = 200, data = new { token = "token", expires_in = 3600 } });
            if (path.EndsWith("/open/system/config", StringComparison.Ordinal))
                return Json(new { code = 200, data = new { info = new { timezone = Timezone } } });
            if (path.EndsWith("/open/crons", StringComparison.Ordinal) && request.Method == HttpMethod.Get)
                return Json(new
                {
                    code = 200,
                    data = new object[]
                    {
                        new { id = "1", command = "yfn_new/yfn_fixed_window.py --capability recentTwoDayAdsSales", schedule = "0 9 * * *", status = 1, isDisabled = false },
                        new { id = "2", command = "yfn_new/yfn_fixed_window.py --capability todaySpSales", schedule = "0 9 * * *", status = 1, isDisabled = false },
                        new { id = "3", command = "yfn_new/yfn_fixed_window.py --capability salesYesterdayToday", schedule = "0 9 * * *", status = 1, isDisabled = false },
                        new { id = "90", command = "yfn_new/yfn_collect.py", schedule = "0 8 * * *", status = 1, isDisabled = false },
                        new
                        {
                            id = "42",
                            command = CollectionScheduler.TranslationAutomationCommand,
                            schedule = CronSchedule,
                            status = AutomationStatus,
                            isDisabled = AutomationDisabled,
                        },
                    },
                });
            if (path.Contains("/instances", StringComparison.Ordinal))
                return Json(new
                {
                    code = 200,
                    data = InstancesNonSettled
                        ? new object[] { new { id = 7, status = 0 } }
                        : new object[] { new { id = 5, status = 1, started_at = 1_700_000_000, finished_at = 1_700_000_100, exit_code = 0 } },
                });
            if (path.EndsWith("/open/crons/run", StringComparison.Ordinal) && request.Method == HttpMethod.Put)
            {
                RunCalls++;
                return RunFails
                    ? Json(new { code = 500, message = "run failed" })
                    : Json(new { code = 200 });
            }
            return Json(new { code = 404 });
        }

        private static Task<HttpResponseMessage> Json(object payload) => Task.FromResult(
            new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json"),
            });
    }
}
