using System.Text.Json;
using Npgsql;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Api.Infrastructure;

// Auxiliary ops cache of validated JEV decisions. One append-only row per (fingerprint, provider call result); the
// newest row for a fingerprint within the freshness window is the answer that is reused, so an expired decision can be
// inserted again without any UPDATE grant. A row holds the decision, its real returned confidence/probabilities, the
// provider/model provenance and a small evidence digest - never a secret, a credential file snapshot or a Key hint.
//
// Reads and writes go through the dedicated configuration/ledger connection (OperationsStore), exactly like the
// search-term translation cache: the workbench reader role gains no write and no new grant. A missing migration, a
// missing connection or a broken statement is surfaced as a storage failure (503 at the endpoint) and never as an empty
// but "successful" cache, and it is checked BEFORE any paid provider call.
public interface IJevJudgementStore
{
    Task<IReadOnlyDictionary<string, StoredJevDecision>> ReadAsync(IReadOnlyList<string> fingerprints,
        CancellationToken ct);

    Task SaveAsync(IReadOnlyList<NewJevDecision> decisions, CancellationToken ct);
}

public sealed record StoredJevDecision(string ResultId, string Fingerprint, string Kind, string Term, string Label,
    double? Confidence, IReadOnlyDictionary<string, double> Probabilities, string RequestedModel, string? ReturnedModel,
    string Provider, string Endpoint, string PromptVersion, int? InputTokens, int? OutputTokens, DateTime CreatedAt);

public sealed record NewJevDecision(string ResultId, string Fingerprint, string Kind, string Term, string Label,
    double? Confidence, IReadOnlyDictionary<string, double> Probabilities, string RequestedModel, string? ReturnedModel,
    string Provider, string Endpoint, string PromptVersion, int? InputTokens, int? OutputTokens, string Evidence);

public sealed class JevJudgementStore : IJevJudgementStore
{
    // A decision is reused for a day; after that the same current evidence is judged again (a new append-only row).
    public const int FreshHours = 24;

    private readonly OperationsStore _store;
    private readonly ILogger<JevJudgementStore>? _logger;

    public JevJudgementStore(OperationsStore store, ILogger<JevJudgementStore>? logger = null)
    {
        _store = store;
        _logger = logger;
    }

    public async Task<IReadOnlyDictionary<string, StoredJevDecision>> ReadAsync(IReadOnlyList<string> fingerprints,
        CancellationToken ct)
    {
        var found = new Dictionary<string, StoredJevDecision>(StringComparer.Ordinal);
        if (fingerprints.Count == 0) return found;
        if (!_store.Available) throw Unavailable(_store.Problem);
        try
        {
            await using var connection = await _store.OpenAsync(ct);
            await using var command = new NpgsqlCommand(
                "SELECT DISTINCT ON (fingerprint) result_id,fingerprint,kind,term,label,confidence::float8," +
                "probabilities::text,requested_model,returned_model,provider,endpoint,prompt_version,input_tokens," +
                "output_tokens,created_at FROM ops.jev_search_term_judgement " +
                $"WHERE fingerprint = ANY(@fingerprints) AND created_at >= now() - interval '{FreshHours} hours' " +
                "ORDER BY fingerprint, created_at DESC", connection);
            command.Parameters.AddWithValue("fingerprints", fingerprints.ToArray());
            await using var reader = await command.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                var decision = new StoredJevDecision(reader.GetString(0), reader.GetString(1), reader.GetString(2),
                    reader.GetString(3), reader.GetString(4), reader.IsDBNull(5) ? null : reader.GetDouble(5),
                    ParseProbabilities(reader.GetString(6)), reader.GetString(7),
                    reader.IsDBNull(8) ? null : reader.GetString(8), reader.GetString(9), reader.GetString(10),
                    reader.GetString(11), reader.IsDBNull(12) ? null : reader.GetInt32(12),
                    reader.IsDBNull(13) ? null : reader.GetInt32(13), reader.GetDateTime(14));
                found[decision.Fingerprint] = decision;
            }
            return found;
        }
        catch (OperationsStore.StoreUnavailableException error)
        {
            throw Unavailable(error.SafeMessage);
        }
        catch (PostgresException error) when (IsMissingObject(error))
        {
            throw Unavailable("JEV 判断结果表尚未启用，请由管理员应用 0028_jev_search_term_judgement 迁移。");
        }
        catch (Exception error) when (error is NpgsqlException or TimeoutException or JsonException)
        {
            _logger?.LogWarning(error, "JEV judgement cache read failed.");
            throw Unavailable("JEV 判断缓存暂时不可用：" + error.GetType().Name + "。");
        }
    }

    public async Task SaveAsync(IReadOnlyList<NewJevDecision> decisions, CancellationToken ct)
    {
        if (decisions.Count == 0) return;
        if (!_store.Available) throw Unavailable(_store.Problem);
        try
        {
            await using var connection = await _store.OpenAsync(ct);
            await using var command = new NpgsqlCommand(
                "INSERT INTO ops.jev_search_term_judgement (result_id,fingerprint,kind,term,label,confidence," +
                "probabilities,requested_model,returned_model,provider,endpoint,prompt_version,input_tokens," +
                "output_tokens,evidence) SELECT result_id,fingerprint,kind,term,label,confidence,probabilities::jsonb," +
                "requested_model,returned_model,provider,endpoint,prompt_version,input_tokens,output_tokens," +
                "evidence::jsonb FROM unnest(@ids::text[],@fingerprints::text[],@kinds::text[],@terms::text[]," +
                "@labels::text[],@confidences::float8[],@probabilities::text[],@requested::text[],@returned::text[]," +
                "@providers::text[],@endpoints::text[],@versions::text[],@input_tokens::int4[],@output_tokens::int4[]," +
                "@evidence::text[]) AS r(result_id,fingerprint,kind,term,label,confidence,probabilities," +
                "requested_model,returned_model,provider,endpoint,prompt_version,input_tokens,output_tokens,evidence)",
                connection);
            command.Parameters.AddWithValue("ids", decisions.Select(item => item.ResultId).ToArray());
            command.Parameters.AddWithValue("fingerprints", decisions.Select(item => item.Fingerprint).ToArray());
            command.Parameters.AddWithValue("kinds", decisions.Select(item => item.Kind).ToArray());
            command.Parameters.AddWithValue("terms", decisions.Select(item => item.Term).ToArray());
            command.Parameters.AddWithValue("labels", decisions.Select(item => item.Label).ToArray());
            command.Parameters.AddWithValue("confidences", decisions.Select(item => item.Confidence).ToArray());
            command.Parameters.AddWithValue("probabilities",
                decisions.Select(item => JsonSerializer.Serialize(item.Probabilities)).ToArray());
            command.Parameters.AddWithValue("requested", decisions.Select(item => item.RequestedModel).ToArray());
            command.Parameters.AddWithValue("returned", decisions.Select(item => item.ReturnedModel).ToArray());
            command.Parameters.AddWithValue("providers", decisions.Select(item => item.Provider).ToArray());
            command.Parameters.AddWithValue("endpoints", decisions.Select(item => item.Endpoint).ToArray());
            command.Parameters.AddWithValue("versions", decisions.Select(item => item.PromptVersion).ToArray());
            command.Parameters.AddWithValue("input_tokens", decisions.Select(item => item.InputTokens).ToArray());
            command.Parameters.AddWithValue("output_tokens", decisions.Select(item => item.OutputTokens).ToArray());
            command.Parameters.AddWithValue("evidence", decisions.Select(item => item.Evidence).ToArray());
            await command.ExecuteNonQueryAsync(ct);

            // A write that cannot be observed is not reported as saved: the exact rows are read back by id.
            await using var verify = new NpgsqlCommand(
                "SELECT count(*) FROM ops.jev_search_term_judgement WHERE result_id = ANY(@ids)", connection);
            verify.Parameters.AddWithValue("ids", decisions.Select(item => item.ResultId).ToArray());
            var count = Convert.ToInt32(await verify.ExecuteScalarAsync(ct), System.Globalization.CultureInfo.InvariantCulture);
            if (count != decisions.Count) throw Unavailable("JEV 判断结果未能完整写入缓存，未按已保存返回。");
        }
        catch (JevStorageUnavailableException) { throw; }
        catch (OperationsStore.StoreUnavailableException error)
        {
            throw Unavailable(error.SafeMessage);
        }
        catch (PostgresException error) when (IsMissingObject(error))
        {
            throw Unavailable("JEV 判断结果表尚未启用，请由管理员应用 0028_jev_search_term_judgement 迁移。");
        }
        catch (Exception error) when (error is NpgsqlException or TimeoutException)
        {
            _logger?.LogWarning(error, "JEV judgement cache write failed.");
            throw Unavailable("JEV 判断缓存暂时不可用：" + error.GetType().Name + "。");
        }
    }

    private static IReadOnlyDictionary<string, double> ParseProbabilities(string json)
    {
        var values = new Dictionary<string, double>(StringComparer.Ordinal);
        using var document = JsonDocument.Parse(json);
        if (document.RootElement.ValueKind != JsonValueKind.Object) return values;
        foreach (var property in document.RootElement.EnumerateObject())
            if (property.Value.ValueKind == JsonValueKind.Number && property.Value.TryGetDouble(out var value))
                values[property.Name] = value;
        return values;
    }

    private static bool IsMissingObject(PostgresException error) =>
        error.SqlState is "42P01" or "42703" or "42501" or "3F000";

    private static JevStorageUnavailableException Unavailable(string? reason) => new("jevStorageUnavailable",
        reason ?? "JEV 判断缓存未配置（ConnectionStrings:OperationsConfig）。");
}

// The cache is genuinely unavailable (connection, migration or permission). The endpoint answers 503 instead of
// returning an empty cache as if nothing had been judged yet, and no provider call is made before this is known.
public sealed class JevStorageUnavailableException(string code, string reason) : Exception(reason)
{
    public string Code { get; } = code;
    public string Reason { get; } = reason;
}
