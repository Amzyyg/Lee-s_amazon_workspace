namespace Yfn.Workbench.Api.Infrastructure;

// Serializes every translation-settings mutation with the synchronization that follows it.
//
// Order of a mutation while `TranslationAutomation:Enabled` is true:
//   1. the durable desired revision is bumped to pending in ops.translation_automation — BEFORE the local file changes,
//      so a crash between the two steps leaves the worker paused on a stale revision;
//   2. the private settings file is saved with its existing copy-on-write atomic save;
//   3. the exact current snapshot (all translation keys, in saved order, including disabled rows) is pushed through the
//      fixed Node transport and only a matching revision+count acknowledgement marks the revision synced.
// A failed push marks the row failed but does not undo the local save: the settings stay visibly saved and GET reports the
// sync failure. A broken gate (missing migration/connection/grant) rejects the mutation BEFORE the save.
// JEV mutations never take this path and are never synchronized.
public sealed class TranslationAutomationService(TranslationAutomationOptions options,
    ModelCredentialStore credentials, ITranslationAutomationStore store, ITranslationSyncTransport transport,
    ILogger<TranslationAutomationService>? logger = null)
{
    private readonly SemaphoreSlim _mutationGate = new(1, 1);

    public bool Enabled => options.Enabled;

    // Nonsecret state for GET /api/translations/automation. With automation disabled the local file is authoritative and
    // the state is reported as notConfigured without touching the database.
    public async Task<TranslationAutomationState> ReadStateAsync(CancellationToken ct)
    {
        if (!options.Enabled) return TranslationAutomationState.Disabled;
        return await store.ReadStateAsync(ct);
    }

    // Runs one translation-settings mutation and its synchronization as a single serialized unit.
    public async Task<T> RunMutationAsync<T>(Func<CancellationToken, Task<T>> save, CancellationToken ct)
    {
        if (!options.Enabled) return await save(ct);

        await _mutationGate.WaitAsync(ct);
        try
        {
            // Gating first: a broken gate must reject the mutation, not save into a split local/remote state.
            var revision = await store.BeginRevisionAsync(ct);
            T result;
            try
            {
                result = await save(ct);
            }
            catch
            {
                await TryMarkFailedAsync(revision, "translationSaveFailed");
                throw;
            }
            await PushAsync(revision, throwOnFailure: false, ct);
            return result;
        }
        finally { _mutationGate.Release(); }
    }

    // Explicit POST /api/model-settings/sync: always pushes a fresh revision of the currently saved settings, so an
    // operator can repair a failed or not yet synchronized state without changing any credential.
    public async Task<TranslationAutomationSyncOutcome> SyncNowAsync(CancellationToken ct)
    {
        if (!options.Enabled)
            throw new TranslationAutomationUnavailableException("translationAutomationNotConfigured",
                "翻译自动化同步未启用（TranslationAutomation:Enabled 为 false）。");
        await _mutationGate.WaitAsync(ct);
        try
        {
            var revision = await store.BeginRevisionAsync(ct);
            await PushAsync(revision, throwOnFailure: true, ct);
            return new TranslationAutomationSyncOutcome(true, await store.ReadStateAsync(ct));
        }
        finally { _mutationGate.Release(); }
    }

    // Exact translation-only snapshot: enabled and disabled rows, saved priority order, no JEV row.
    public static TranslationSyncSnapshot BuildSnapshot(string revision, ModelSettings settings) => new(revision,
        settings.Translation.OrderBy(item => item.Priority).ThenBy(item => item.Id, StringComparer.Ordinal)
            .Select(item => new TranslationSyncKey(item.Id, item.Channel, item.BaseUrl, item.Model, item.Secret,
                item.Enabled, item.Priority)).ToArray());

    private async Task PushAsync(string revision, bool throwOnFailure, CancellationToken ct)
    {
        try
        {
            var snapshot = BuildSnapshot(revision, await credentials.ReadAsync(ct));
            var ack = await transport.SyncAsync(snapshot, ct);
            if (!string.Equals(ack.Revision, revision, StringComparison.Ordinal) || ack.Count != snapshot.Keys.Length)
                throw new TranslationSyncException("syncAckMismatch", "同步确认与本次推送的版本或条目数不一致。");
            await store.MarkSyncedAsync(revision, snapshot.Keys.Length, ct);
        }
        catch (Exception error) when (error is TranslationSyncException or TranslationAutomationUnavailableException
                                          or IOException or TimeoutException)
        {
            var code = error switch
            {
                TranslationSyncException sync => sync.Code,
                TranslationAutomationUnavailableException unavailable => unavailable.Code,
                _ => "syncTransportFailed",
            };
            var reason = error switch
            {
                TranslationSyncException sync => sync.Reason,
                TranslationAutomationUnavailableException unavailable => unavailable.Reason,
                _ => "翻译配置同步失败；本地设置已保存，远程工作进程会因版本不一致而暂停。",
            };
            // Only the fixed code is logged: no endpoint, key, or transport output is ever written to a log.
            logger?.LogWarning("Translation automation sync did not complete: {Code}.", code);
            await TryMarkFailedAsync(revision, code);
            if (throwOnFailure) throw new TranslationSyncException(code, reason);
        }
    }

    private async Task TryMarkFailedAsync(string revision, string code)
    {
        try
        {
            // Deliberately not tied to the request token: a cancelled request must still leave a durable failed state
            // instead of silently keeping the previous readiness.
            await store.MarkFailedAsync(revision, code, CancellationToken.None);
        }
        catch (Exception error) when (error is TranslationAutomationUnavailableException or IOException
                                          or TimeoutException)
        {
            logger?.LogWarning("Recording the translation sync failure did not complete: {Code}.", error.GetType().Name);
        }
    }
}

public sealed record TranslationAutomationSyncOutcome(bool Synced, TranslationAutomationState State);
