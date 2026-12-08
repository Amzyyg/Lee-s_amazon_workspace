using System.Globalization;
using Npgsql;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Api.Infrastructure;

// Local activation switch and transport wiring for the translation automation.
//
// `TranslationAutomation:Enabled` is deliberately false by default: without it every credential mutation stays exactly
// as it is today (local private file only, sync reported as notConfigured) and nothing is pushed to Qinglong. Loading
// this configuration performs no file, network or database access; the private settings file is still only created by an
// explicit user save.
public sealed record TranslationAutomationOptions(
    bool Enabled, string NodePath, string SyncScriptPath, string SyncConfigPath, int SyncTimeoutSeconds)
{
    public const string SectionName = "TranslationAutomation";

    public static TranslationAutomationOptions Load(IConfiguration configuration, string contentRootPath)
    {
        var section = configuration.GetSection(SectionName);
        var enabledText = (section["Enabled"] ?? "").Trim();
        var enabled = bool.TryParse(enabledText, out var parsed) && parsed;
        var node = (section["NodePath"] ?? "").Trim();
        var script = (section["SyncScriptPath"] ?? "").Trim();
        var syncConfig = (section["SyncConfigPath"] ?? "").Trim();
        var timeoutText = (section["SyncTimeoutSeconds"] ?? "").Trim();
        var timeout = int.TryParse(timeoutText, NumberStyles.Integer, CultureInfo.InvariantCulture, out var seconds)
            ? Math.Clamp(seconds, 15, 600)
            : 120;
        return new TranslationAutomationOptions(
            enabled,
            node.Length == 0 ? "node" : node,
            script.Length == 0
                ? Path.GetFullPath(Path.Combine(contentRootPath, "..", "deploy", "translation-sync.cjs"))
                : script,
            syncConfig.Length == 0
                ? Path.GetFullPath(Path.Combine(contentRootPath, "..", "private", "translation-sync.json"))
                : syncConfig,
            timeout);
    }
}

// Nonsecret synchronization state of the single ops.translation_automation row.
public sealed record TranslationAutomationState(string SyncState, string? DesiredRevision, string? AppliedRevision,
    DateTimeOffset? LastSyncedAt, string? ErrorCode)
{
    public const string NotConfigured = "notConfigured";
    public const string Pending = "pending";
    public const string Synced = "synced";
    public const string Failed = "failed";

    // The only state in which the remote worker may send: a verified snapshot of exactly this revision is deployed.
    public bool Ready => SyncState == Synced && DesiredRevision is not null &&
                         string.Equals(DesiredRevision, AppliedRevision, StringComparison.Ordinal);

    public static TranslationAutomationState Disabled { get; } = new(NotConfigured, null, null, null, null);
}

public sealed record TranslationAutomationFailure(string SourceText, int Attempts, DateTimeOffset FailedAt,
    string? ErrorCode);

public sealed record TranslationAutomationRun(string RunId, DateTimeOffset StartedAt, DateTimeOffset? FinishedAt,
    string Status, int Translated, int Failed, string ChannelsJson);

// Storage seam: the real implementation talks to PostgreSQL through the configuration connection; the offline checks use
// an in-memory fake. Every method fails with TranslationAutomationUnavailableException when the migration, the connection
// or a grant is missing, so a broken gate is never reported as "nothing pending".
public interface ITranslationAutomationStore
{
    Task<TranslationAutomationState> ReadStateAsync(CancellationToken ct);

    // Bumps desired_revision and moves the row to pending BEFORE the local settings file is changed. Returns the revision.
    Task<string> BeginRevisionAsync(CancellationToken ct);

    Task MarkSyncedAsync(string revision, int keyCount, CancellationToken ct);

    Task MarkFailedAsync(string? revision, string errorCode, CancellationToken ct);

    Task<IReadOnlyCollection<string>> ReadCachedTextsAsync(CancellationToken ct);

    Task<IReadOnlyCollection<TranslationAutomationFailure>> ReadFailuresAsync(CancellationToken ct);

    Task<TranslationAutomationRun?> ReadLastRunAsync(CancellationToken ct);
}

public sealed class PostgresTranslationAutomationStore(OperationsStore store) : ITranslationAutomationStore
{
    private const string TargetLanguage = SearchTermTranslationCache.TargetLanguage;

    public async Task<TranslationAutomationState> ReadStateAsync(CancellationToken ct)
    {
        try
        {
            await using var connection = await store.OpenAsync(ct);
            await using var command = new NpgsqlCommand(
                "SELECT sync_state, desired_revision, applied_revision, last_synced_at, error_code " +
                "FROM ops.translation_automation WHERE singleton", connection);
            await using var reader = await command.ExecuteReaderAsync(ct);
            if (!await reader.ReadAsync(ct)) return TranslationAutomationState.Disabled;
            var state = reader.GetString(0);
            return new TranslationAutomationState(
                state is TranslationAutomationState.Pending or TranslationAutomationState.Synced
                    or TranslationAutomationState.Failed ? state : TranslationAutomationState.NotConfigured,
                reader.IsDBNull(1) ? null : reader.GetString(1),
                reader.IsDBNull(2) ? null : reader.GetString(2),
                reader.IsDBNull(3) ? null : reader.GetFieldValue<DateTimeOffset>(3),
                reader.IsDBNull(4) ? null : reader.GetString(4));
        }
        catch (OperationsStore.StoreUnavailableException error) { throw Unavailable(error.SafeMessage); }
        catch (PostgresException error) when (IsMissingObject(error)) { throw Unavailable(MissingMigration); }
        catch (Exception error) when (error is NpgsqlException or TimeoutException) { throw Unavailable(Safe(error)); }
    }

    public async Task<string> BeginRevisionAsync(CancellationToken ct)
    {
        try
        {
            await using var connection = await store.OpenAsync(ct);
            // The row is pre-inserted by migration 0027 and yfn_ops_app is granted SELECT/UPDATE only, so this attempt
            // must NEVER insert: an INSERT here would fail on the real role shape and hide a half-provisioned database.
            // `singleton` is the primary key, so exactly one row exists; anything else is an honest broken gate.
            await using var command = new NpgsqlCommand(BeginRevisionSql, connection);
            await using var reader = await command.ExecuteReaderAsync(ct);
            var rows = 0;
            string? revision = null;
            while (await reader.ReadAsync(ct))
            {
                rows++;
                revision = reader.IsDBNull(0) ? null : reader.GetString(0);
            }
            if (!IsSingleRevisionRow(rows) || string.IsNullOrEmpty(revision)) throw Unavailable(MissingSingleton);
            return revision;
        }
        catch (OperationsStore.StoreUnavailableException error) { throw Unavailable(error.SafeMessage); }
        catch (PostgresException error) when (IsMissingObject(error)) { throw Unavailable(MissingMigration); }
        catch (Exception error) when (error is NpgsqlException or TimeoutException) { throw Unavailable(Safe(error)); }
    }

    // Exposed for the offline regression: the statement touches exactly the pre-inserted singleton and returns the new
    // revision, and no statement of this store may rely on an INSERT grant the API role does not have.
    public const string BeginRevisionSql =
        "UPDATE ops.translation_automation SET desired_revision = 'rev_' || " +
        "nextval('ops.translation_automation_revision_seq')::text, sync_state = 'pending', error_code = NULL, " +
        "updated_at = now() WHERE singleton RETURNING desired_revision";

    public static bool IsSingleRevisionRow(int affectedRows) => affectedRows == 1;

    public async Task MarkSyncedAsync(string revision, int keyCount, CancellationToken ct)
    {
        try
        {
            await using var connection = await store.OpenAsync(ct);
            // applied=desired is the readiness proof: only an acknowledged snapshot of exactly this revision marks it.
            await using var command = new NpgsqlCommand(
                "UPDATE ops.translation_automation SET applied_revision = desired_revision, enabled = true, " +
                "sync_state = 'synced', key_count = @count, last_synced_at = now(), error_code = NULL, updated_at = now() " +
                "WHERE singleton AND desired_revision = @revision", connection);
            command.Parameters.AddWithValue("count", keyCount);
            command.Parameters.AddWithValue("revision", revision);
            if (await command.ExecuteNonQueryAsync(ct) != 1)
                throw new TranslationSyncException("syncRevisionSuperseded",
                    "同步期间配置版本已变化，本次结果未标记为已同步。");
        }
        catch (OperationsStore.StoreUnavailableException error) { throw Unavailable(error.SafeMessage); }
        catch (PostgresException error) when (IsMissingObject(error)) { throw Unavailable(MissingMigration); }
        catch (Exception error) when (error is NpgsqlException or TimeoutException) { throw Unavailable(Safe(error)); }
    }

    public async Task MarkFailedAsync(string? revision, string errorCode, CancellationToken ct)
    {
        try
        {
            await using var connection = await store.OpenAsync(ct);
            // applied_revision is deliberately left untouched: the worker keeps seeing desired<>applied and pauses.
            await using var command = new NpgsqlCommand(
                "UPDATE ops.translation_automation SET sync_state = 'failed', error_code = @code, updated_at = now() " +
                "WHERE singleton AND (@revision IS NULL OR desired_revision = @revision)", connection);
            command.Parameters.AddWithValue("code", errorCode.Length > 120 ? errorCode[..120] : errorCode);
            command.Parameters.AddWithValue("revision", (object?)revision ?? DBNull.Value);
            await command.ExecuteNonQueryAsync(ct);
        }
        catch (OperationsStore.StoreUnavailableException error) { throw Unavailable(error.SafeMessage); }
        catch (PostgresException error) when (IsMissingObject(error)) { throw Unavailable(MissingMigration); }
        catch (Exception error) when (error is NpgsqlException or TimeoutException) { throw Unavailable(Safe(error)); }
    }

    public async Task<IReadOnlyCollection<string>> ReadCachedTextsAsync(CancellationToken ct)
    {
        try
        {
            await using var connection = await store.OpenAsync(ct);
            await using var command = new NpgsqlCommand(
                "SELECT source_text FROM ops.search_term_translation WHERE target_language = @target", connection);
            command.Parameters.AddWithValue("target", TargetLanguage);
            var values = new List<string>();
            await using var reader = await command.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct)) values.Add(reader.GetString(0));
            return values;
        }
        catch (OperationsStore.StoreUnavailableException error) { throw Unavailable(error.SafeMessage); }
        catch (PostgresException error) when (IsMissingObject(error))
        {
            throw Unavailable("翻译缓存数据表尚未启用，请应用 0025_search_term_translation 迁移。");
        }
        catch (Exception error) when (error is NpgsqlException or TimeoutException) { throw Unavailable(Safe(error)); }
    }

    public async Task<IReadOnlyCollection<TranslationAutomationFailure>> ReadFailuresAsync(CancellationToken ct)
    {
        try
        {
            await using var connection = await store.OpenAsync(ct);
            await using var command = new NpgsqlCommand(
                "SELECT source_text, attempts, failed_at, error_code FROM ops.translation_automation_attempt", connection);
            var values = new List<TranslationAutomationFailure>();
            await using var reader = await command.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
                values.Add(new TranslationAutomationFailure(reader.GetString(0), reader.GetInt32(1),
                    reader.GetFieldValue<DateTimeOffset>(2), reader.IsDBNull(3) ? null : reader.GetString(3)));
            return values;
        }
        catch (OperationsStore.StoreUnavailableException error) { throw Unavailable(error.SafeMessage); }
        catch (PostgresException error) when (IsMissingObject(error)) { throw Unavailable(MissingMigration); }
        catch (Exception error) when (error is NpgsqlException or TimeoutException) { throw Unavailable(Safe(error)); }
    }

    public async Task<TranslationAutomationRun?> ReadLastRunAsync(CancellationToken ct)
    {
        try
        {
            await using var connection = await store.OpenAsync(ct);
            await using var command = new NpgsqlCommand(
                "SELECT run_id, started_at, finished_at, status, translated, failed, channels::text " +
                "FROM ops.translation_automation_run ORDER BY started_at DESC LIMIT 1", connection);
            await using var reader = await command.ExecuteReaderAsync(ct);
            if (!await reader.ReadAsync(ct)) return null;
            return new TranslationAutomationRun(reader.GetString(0), reader.GetFieldValue<DateTimeOffset>(1),
                reader.IsDBNull(2) ? null : reader.GetFieldValue<DateTimeOffset>(2), reader.GetString(3),
                reader.GetInt32(4), reader.GetInt32(5), reader.GetString(6));
        }
        catch (OperationsStore.StoreUnavailableException error) { throw Unavailable(error.SafeMessage); }
        catch (PostgresException error) when (IsMissingObject(error)) { throw Unavailable(MissingMigration); }
        catch (Exception error) when (error is NpgsqlException or TimeoutException) { throw Unavailable(Safe(error)); }
    }

    private const string MissingMigration =
        "翻译自动化数据表尚未启用，请应用 0027_translation_automation 迁移。";

    // Distinct from a missing table: the migration pre-inserts the singleton, so zero updated rows means the gate row is
    // gone (a partly provisioned or hand-edited database) and the API must not silently pretend a revision was bumped.
    private const string MissingSingleton =
        "翻译自动化闸门行缺失（0027 迁移应预置单行），本次未提升版本；请重新应用 0027_translation_automation 迁移。";

    private static bool IsMissingObject(PostgresException error) =>
        error.SqlState is "42P01" or "42703" or "42501" or "3F000" or "42704";

    private static string Safe(Exception error) => "翻译自动化状态暂时不可用：" + error.GetType().Name + "。";

    private static TranslationAutomationUnavailableException Unavailable(string? reason) => new(
        "translationAutomationUnavailable", reason ?? "翻译自动化配置连接未配置（ConnectionStrings:OperationsConfig）。");
}

// The gate itself is broken (connection, migration or grant missing). Callers answer 503 and must not mutate settings.
public sealed class TranslationAutomationUnavailableException(string code, string reason) : Exception(reason)
{
    public string Code { get; } = code;
    public string Reason { get; } = reason;
}
