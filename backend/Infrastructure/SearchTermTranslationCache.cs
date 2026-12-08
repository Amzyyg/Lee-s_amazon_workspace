using Npgsql;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Api.Infrastructure;

// Application-level translation cache for search terms. It is auxiliary data, not operational raw/core business data:
// one row per (exact trimmed source text, target language), shared by both search-term pages, and it never rewrites an
// operational table.
//
// The cache reads and writes through the dedicated configuration/ledger connection (OperationsStore), never through the
// workbench reader role: yfn_reader gains no write access and no new grant at all. A missing migration, a missing
// connection or a broken statement is surfaced as a storage failure (503 at the endpoint), never as an empty but
// "successful" cache.
public interface ISearchTermTranslationCache
{
    Task<IReadOnlyDictionary<string, string>> ReadAsync(IReadOnlyList<string> sourceTexts, CancellationToken ct);

    Task SaveAsync(IReadOnlyList<NewTranslation> translations, CancellationToken ct);
}

// Provenance of a stored value. The model id and channel label are not credentials.
public sealed record NewTranslation(string SourceText, string Translation, string? Model, string? Channel);

public sealed class SearchTermTranslationCache : ISearchTermTranslationCache
{
    // The frozen contract: every cached entry of this feature is Simplified Chinese.
    public const string TargetLanguage = "zh-CN";
    public const int MaxSourceLength = 500;
    public const int MaxTranslationLength = 2000;

    private readonly OperationsStore _store;
    private readonly ILogger<SearchTermTranslationCache>? _logger;

    public SearchTermTranslationCache(OperationsStore store, ILogger<SearchTermTranslationCache>? logger = null)
    {
        _store = store;
        _logger = logger;
    }

    public async Task<IReadOnlyDictionary<string, string>> ReadAsync(IReadOnlyList<string> sourceTexts,
        CancellationToken ct)
    {
        var found = new Dictionary<string, string>(StringComparer.Ordinal);
        if (sourceTexts.Count == 0) return found;
        if (!_store.Available) throw Unavailable(_store.Problem);
        try
        {
            await using var connection = await _store.OpenAsync(ct);
            await using var command = new NpgsqlCommand(
                "SELECT source_text, translation FROM ops.search_term_translation " +
                "WHERE target_language = @target AND source_text = ANY(@sources)", connection);
            command.Parameters.AddWithValue("target", TargetLanguage);
            command.Parameters.AddWithValue("sources", sourceTexts.ToArray());
            await using var reader = await command.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct)) found[reader.GetString(0)] = reader.GetString(1);
            return found;
        }
        catch (OperationsStore.StoreUnavailableException error)
        {
            throw Unavailable(error.SafeMessage);
        }
        catch (PostgresException error) when (IsMissingObject(error))
        {
            throw Unavailable("翻译缓存数据表尚未启用，请应用 0025_search_term_translation 迁移。");
        }
        catch (Exception error) when (error is NpgsqlException or TimeoutException)
        {
            _logger?.LogWarning(error, "Search-term translation cache read failed.");
            throw Unavailable("翻译缓存暂时不可用：" + error.GetType().Name + "。");
        }
    }

    public async Task SaveAsync(IReadOnlyList<NewTranslation> translations, CancellationToken ct)
    {
        if (translations.Count == 0) return;
        if (!_store.Available) throw Unavailable(_store.Problem);
        try
        {
            await using var connection = await _store.OpenAsync(ct);
            // One statement, no transaction of its own: the rows either land or they do not. An existing row wins, so a
            // concurrent equal source text is never overwritten by a later, differently worded answer.
            await using var command = new NpgsqlCommand(
                "INSERT INTO ops.search_term_translation (source_text, target_language, translation, model, channel) " +
                "SELECT source_text, @target, translation, model, channel " +
                "FROM unnest(@sources::text[], @translations::text[], @models::text[], @channels::text[]) " +
                "AS source_rows (source_text, translation, model, channel) " +
                "ON CONFLICT (source_text, target_language) DO NOTHING", connection);
            command.Parameters.AddWithValue("target", TargetLanguage);
            command.Parameters.AddWithValue("sources", translations.Select(item => item.SourceText).ToArray());
            command.Parameters.AddWithValue("translations", translations.Select(item => item.Translation).ToArray());
            command.Parameters.AddWithValue("models", translations.Select(item => item.Model).ToArray());
            command.Parameters.AddWithValue("channels", translations.Select(item => item.Channel).ToArray());
            await command.ExecuteNonQueryAsync(ct);

            // Confirm the values are really readable again. A write that cannot be observed is not reported as saved.
            var saved = await ReadAsync(translations.Select(item => item.SourceText).ToArray(), ct);
            var missing = translations.Count(item => !saved.ContainsKey(item.SourceText));
            if (missing > 0)
                throw Unavailable("翻译结果未能写入缓存，未按已保存返回。");
        }
        catch (TranslationUnavailableException) { throw; }
        catch (OperationsStore.StoreUnavailableException error)
        {
            throw Unavailable(error.SafeMessage);
        }
        catch (PostgresException error) when (IsMissingObject(error))
        {
            throw Unavailable("翻译缓存数据表尚未启用，请应用 0025_search_term_translation 迁移。");
        }
        catch (Exception error) when (error is NpgsqlException or TimeoutException)
        {
            _logger?.LogWarning(error, "Search-term translation cache write failed.");
            throw Unavailable("翻译缓存暂时不可用：" + error.GetType().Name + "。");
        }
    }

    private static bool IsMissingObject(PostgresException error) =>
        error.SqlState is "42P01" or "42703" or "42501" or "3F000";

    private static TranslationUnavailableException Unavailable(string? reason) => new("translationCacheUnavailable",
        reason ?? "翻译缓存未配置（ConnectionStrings:OperationsConfig）。");
}

// The cache is genuinely unavailable (connection, migration or permission). The endpoint answers 503 with this code
// instead of returning an empty cache as if every term were simply not translated yet.
public sealed class TranslationUnavailableException(string code, string reason) : Exception(reason)
{
    public string Code { get; } = code;
    public string Reason { get; } = reason;
}
