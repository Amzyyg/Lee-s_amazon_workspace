using Npgsql;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Api.Infrastructure;

// Per-source-text coordination between the API (interactive translate) and the Qinglong worker.
//
// Both processes take a shared PostgreSQL session advisory lock keyed by the SAME stable hash namespace and the exact
// trimmed source text, non-blocking, and hold it until the translation is persisted and the cache has been re-checked
// under the lock. A conflicting lock therefore means "another process is already paying for this exact term": the caller
// skips it instead of billing it twice. Locks are taken in ordinal order and never waited for, so a mixed batch of terms
// can never deadlock. Keys are namespace-prefixed so they cannot collide with the collectors' own advisory locks.
public interface ITranslationTermLocks
{
    Task<ITranslationTermLease> AcquireAsync(IReadOnlyList<string> texts, CancellationToken ct);
}

public interface ITranslationTermLease : IAsyncDisposable
{
    IReadOnlySet<string> Held { get; }
}

public static class TranslationTermLockRules
{
    public const string NamespacePrefix = "ops.search_term_translation:";
}

public sealed class PostgresTranslationTermLocks(OperationsStore store) : ITranslationTermLocks
{
    public async Task<ITranslationTermLease> AcquireAsync(IReadOnlyList<string> texts, CancellationToken ct)
    {
        if (texts.Count == 0) return EmptyLease.Instance;
        NpgsqlConnection connection;
        try
        {
            connection = await store.OpenAsync(ct);
        }
        catch (OperationsStore.StoreUnavailableException error)
        {
            throw new TranslationUnavailableException("translationCacheUnavailable", error.SafeMessage);
        }

        var held = new List<string>();
        try
        {
            foreach (var text in texts.Distinct(StringComparer.Ordinal).OrderBy(value => value, StringComparer.Ordinal))
            {
                await using var command = new NpgsqlCommand(
                    "SELECT pg_try_advisory_lock(hashtextextended(@key, 0))", connection);
                command.Parameters.AddWithValue("key", TranslationTermLockRules.NamespacePrefix + text);
                if (await command.ExecuteScalarAsync(ct) is true) held.Add(text);
            }
            return new Lease(connection, held);
        }
        catch (Exception error) when (error is NpgsqlException or TimeoutException)
        {
            foreach (var text in held) await ReleaseAsync(connection, text);
            await connection.DisposeAsync();
            throw new TranslationUnavailableException("translationCacheUnavailable",
                "翻译缓存暂时不可用：" + error.GetType().Name + "。");
        }
        catch
        {
            foreach (var text in held) await ReleaseAsync(connection, text);
            await connection.DisposeAsync();
            throw;
        }
    }

    private static async Task ReleaseAsync(NpgsqlConnection connection, string text)
    {
        try
        {
            await using var command = new NpgsqlCommand(
                "SELECT pg_advisory_unlock(hashtextextended(@key, 0))", connection);
            command.Parameters.AddWithValue("key", TranslationTermLockRules.NamespacePrefix + text);
            await command.ExecuteScalarAsync(CancellationToken.None);
        }
        catch (Exception) { /* the session end releases the lock anyway */ }
    }

    private sealed class Lease(NpgsqlConnection connection, List<string> held) : ITranslationTermLease
    {
        private bool _disposed;

        public IReadOnlySet<string> Held { get; } = new HashSet<string>(held, StringComparer.Ordinal);

        public async ValueTask DisposeAsync()
        {
            if (_disposed) return;
            _disposed = true;
            foreach (var text in held) await ReleaseAsync(connection, text);
            await connection.DisposeAsync();
        }
    }

    private sealed class EmptyLease : ITranslationTermLease
    {
        public static EmptyLease Instance { get; } = new();

        public IReadOnlySet<string> Held { get; } = new HashSet<string>(StringComparer.Ordinal);

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
    }
}
