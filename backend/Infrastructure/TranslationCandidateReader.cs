using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;

namespace Yfn.Workbench.Api.Infrastructure;

public sealed record TranslationCandidate(string Text, int CodePointLength);

public sealed record TranslationSourceScan(TranslationCandidate[] Valid, int Excluded);

// The translatable population of ALL stored advertising terms, read on the workbench reader connection.
//
// Identity is copied from the read-only preflight (tmp/translation-automation/01-preflight.cjs): PostgreSQL btrim over
// ASCII whitespace plus VT/NBSP/EN/EM/ideographic space, exact case/order/punctuation, ASIN-only `^B0[0-9A-Za-z]{8}$`
// and length > 500 characters (PostgreSQL code points) excluded. The mart view is read only; no metric, projection or
// source table is written and the expression JSON is never parsed or translated.
public sealed class TranslationCandidateReader
{
    public const int MaxTextLength = SearchTermTranslationCache.MaxSourceLength;
    public const string AsinOnlySqlPattern = "^B0[0-9A-Za-z]{8}$";

    private static readonly Regex AsinOnly = new(AsinOnlySqlPattern, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    private const string Sql = """
        SET statement_timeout = '60s';
        WITH raw_terms AS (
            SELECT search_term AS raw_text
              FROM mart.reporting_ad_daily
             WHERE report_kind IN ('search_keyword', 'search_target') AND search_term IS NOT NULL
            UNION ALL
            SELECT keyword_text
              FROM mart.reporting_ad_daily
             WHERE report_kind IN ('keyword', 'search_keyword') AND keyword_text IS NOT NULL
        ), trimmed AS (
            SELECT btrim(raw_text, E' \t\n\r\f' || chr(11) || chr(160) || chr(8194) || chr(8195) || chr(12288))
                   AS source_text
              FROM raw_terms
        ), terms AS (
            SELECT source_text FROM trimmed WHERE source_text <> '' GROUP BY source_text
        ), classified AS (
            SELECT source_text, length(source_text) AS text_length,
                   source_text ~* '^B0[0-9A-Za-z]{8}$' AS asin_only
              FROM terms
        )
        SELECT json_build_object(
            'excluded', (SELECT count(*) FROM classified WHERE asin_only OR text_length > 500),
            'valid', COALESCE((SELECT json_agg(json_build_object('text', source_text, 'length', text_length)
                                               ORDER BY source_text) FROM classified
                                WHERE NOT asin_only AND text_length <= 500), '[]'::json)
        )::text
        """;

    private readonly string? _connectionString;

    public TranslationCandidateReader(IConfiguration configuration)
    {
        _connectionString = configuration.GetConnectionString("Workbench");
    }

    // Exact classification of one already trimmed term, shared by the count and by the worker contract checks.
    public static bool IsTranslatable(TranslationCandidate candidate) =>
        candidate.CodePointLength is > 0 and <= MaxTextLength && !AsinOnly.IsMatch(candidate.Text);

    public async Task<TranslationSourceScan> ReadAsync(CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(_connectionString))
            throw new TranslationUnavailableException("translationSourceUnavailable",
                "读取连接未配置（ConnectionStrings:Workbench），无法统计可翻译搜索词。");
        try
        {
            await using var connection = new NpgsqlConnection(_connectionString);
            await connection.OpenAsync(ct);
            await using var command = new NpgsqlCommand(Sql, connection);
            var json = await command.ExecuteScalarAsync(ct) as string
                       ?? throw new TranslationUnavailableException("translationSourceUnavailable",
                           "搜索词来源查询未返回结果。");
            using var document = JsonDocument.Parse(json);
            var root = document.RootElement;
            var excluded = root.GetProperty("excluded").GetInt32();
            var valid = new List<TranslationCandidate>();
            foreach (var entry in root.GetProperty("valid").EnumerateArray())
            {
                var text = entry.GetProperty("text").GetString() ?? "";
                var length = entry.GetProperty("length").GetInt32();
                valid.Add(new TranslationCandidate(text, length));
            }
            return new TranslationSourceScan(valid.ToArray(), excluded);
        }
        catch (TranslationUnavailableException) { throw; }
        catch (PostgresException error) when (error.SqlState is "42P01" or "42703" or "42501" or "3F000")
        {
            throw new TranslationUnavailableException("translationSourceUnavailable",
                "搜索词来源视图尚未启用或当前角色无读取权限（mart.reporting_ad_daily）。");
        }
        catch (Exception error) when (error is NpgsqlException or TimeoutException or JsonException
                                          or InvalidOperationException)
        {
            throw new TranslationUnavailableException("translationSourceUnavailable",
                "搜索词来源暂时不可用：" + error.GetType().Name + "。");
        }
    }
}
