using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;
using NpgsqlTypes;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Api.Infrastructure;

public sealed class VocAnalysisStore(OperationsStore store)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private const string ScopeFilter = """
        FROM ops.voc_text_analysis
        WHERE asin = @asin AND lower(sku) = lower(@sku)
          AND market = ANY(@markets) AND source_day BETWEEN @from_day AND @to_day
        """;

    public Task<VocTag[]> ReadTagsAsync(CancellationToken ct) =>
        WithConnectionAsync(connection => ReadTagsAsync(connection, null, ct), ct);

    public Task<IReadOnlySet<VocItemRef>> ReadKnownAsync(VocScope scope, CancellationToken ct) =>
        WithConnectionAsync<IReadOnlySet<VocItemRef>>(async connection =>
        {
            using var command = ScopeCommand("SELECT source, source_key, text_hash ", scope, connection);
            var keys = new HashSet<VocItemRef>();
            await using var reader = await command.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
                keys.Add(ReadRef(reader));
            return keys;
        }, ct);

    public Task<IReadOnlyDictionary<VocItemRef, VocAnalysis>> ReadAnalysesAsync(VocScope scope, CancellationToken ct) =>
        WithConnectionAsync<IReadOnlyDictionary<VocItemRef, VocAnalysis>>(async connection =>
        {
            using var command = ScopeCommand("SELECT source, source_key, text_hash, analysis::text ", scope, connection);
            var analyses = new Dictionary<VocItemRef, VocAnalysis>();
            await using var reader = await command.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
                analyses.Add(ReadRef(reader), JsonSerializer.Deserialize<VocAnalysis>(reader.GetString(3), JsonOptions)!);
            return analyses;
        }, ct);

    public Task<VocAnalysesResponse> SaveAsync(VocScope scope, string model,
        IReadOnlyList<(VocSourceText Source, VocAnalysisInput Analysis)> items, CancellationToken ct) =>
        WithConnectionAsync(async connection =>
        {
            await using var transaction = await connection.BeginTransactionAsync(ct);
            // All VOC tag and analysis writes share the transaction lock for migration 0054.
            using (var command = new NpgsqlCommand("SELECT pg_advisory_xact_lock(54, 1)", connection, transaction))
                await command.ExecuteNonQueryAsync(ct);

            var tags = (await ReadTagsAsync(connection, transaction, ct)).ToDictionary(tag => tag.Id);
            var known = await ReadExistingAsync(connection, transaction, items.Select(item => item.Source.ItemRef), ct);
            var themes = new Dictionary<(Guid Part, Guid Issue), Guid>();
            var stored = new List<VocItemRef>();
            var alreadyComplete = new List<VocItemRef>();
            foreach (var (source, input) in items)
            {
                var key = source.ItemRef;
                foreach (var mention in input.Mentions)
                {
                    ReadExplicitTag(mention.Part, "part", tags);
                    ReadExplicitTag(mention.Issue, "issue", tags);
                    ReadExplicitTag(mention.Praise, "praise", tags);
                    ReadExplicitTag(mention.Theme, "theme", tags);
                }
                if (known.Contains(key))
                {
                    alreadyComplete.Add(key);
                    continue;
                }

                var mentions = new List<VocMention>();
                foreach (var mention in input.Mentions)
                {
                    var part = await ResolveTagAsync(mention.Part, "part", tags, connection, transaction, ct);
                    if (mention.Polarity == "negative")
                    {
                        var issue = await ResolveTagAsync(mention.Issue!, "issue", tags, connection, transaction, ct);
                        var pair = (part, issue);
                        if (!themes.TryGetValue(pair, out var theme))
                        {
                            theme = await ReadThemeAsync(part, issue, tags, connection, transaction, ct)
                                ?? await ResolveTagAsync(mention.Theme!, "theme", tags, connection, transaction, ct);
                            themes.Add(pair, theme);
                        }
                        mentions.Add(new VocMention(mention.Polarity, part, issue, null, theme, mention.Severity,
                            mention.Quote, mention.NeedsReview));
                    }
                    else
                    {
                        var praise = await ResolveTagAsync(mention.Praise!, "praise", tags, connection, transaction, ct);
                        mentions.Add(new VocMention(mention.Polarity, part, null, praise, null, null,
                            mention.Quote, mention.NeedsReview));
                    }
                }

                var analysis = new VocAnalysis(input.TranslationZh, input.Sentiment, input.Stage, input.Scenes,
                    input.ReasonMismatch, mentions.ToArray());
                var inserted = await InsertAnalysisAsync(scope, model, source, analysis, connection, transaction, ct);
                (inserted ? stored : alreadyComplete).Add(key);
                known.Add(key);
            }

            await transaction.CommitAsync(ct);
            return new VocAnalysesResponse(stored.ToArray(), alreadyComplete.ToArray());
        }, ct);

    private static async Task<HashSet<VocItemRef>> ReadExistingAsync(NpgsqlConnection connection,
        NpgsqlTransaction transaction, IEnumerable<VocItemRef> refs, CancellationToken ct)
    {
        var keys = refs.ToArray();
        using var command = new NpgsqlCommand("""
            SELECT a.source, a.source_key, a.text_hash
            FROM unnest(@sources, @keys, @hashes) AS r(source, source_key, text_hash)
            JOIN ops.voc_text_analysis a USING (source, source_key, text_hash)
            """, connection, transaction);
        command.Parameters.AddWithValue("sources", keys.Select(key => key.Source).ToArray());
        command.Parameters.AddWithValue("keys", keys.Select(key => key.SourceKey).ToArray());
        command.Parameters.AddWithValue("hashes", keys.Select(key => key.TextHash).ToArray());
        var known = new HashSet<VocItemRef>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
            known.Add(ReadRef(reader));
        return known;
    }

    private static async Task<bool> InsertAnalysisAsync(VocScope scope, string model, VocSourceText source,
        VocAnalysis analysis, NpgsqlConnection connection, NpgsqlTransaction transaction, CancellationToken ct)
    {
        using var command = new NpgsqlCommand("""
            INSERT INTO ops.voc_text_analysis (
                source, source_key, text_hash, market, asin, sku, source_day, star,
                reason_code, product_title, masked_text, analysis, model
            ) VALUES (
                @source, @key, @hash, @market, @asin, @sku, @day, @star,
                @reason, @title, @text, @analysis, @model
            ) ON CONFLICT (source, source_key, text_hash) DO NOTHING
            """, connection, transaction);
        command.Parameters.AddWithValue("source", source.ItemRef.Source);
        command.Parameters.AddWithValue("key", source.ItemRef.SourceKey);
        command.Parameters.AddWithValue("hash", source.ItemRef.TextHash);
        command.Parameters.AddWithValue("market", source.Market);
        command.Parameters.AddWithValue("asin", scope.Asin);
        command.Parameters.AddWithValue("sku", scope.Sku);
        command.Parameters.AddWithValue("day", NpgsqlDbType.Date, (object?)source.Date ?? DBNull.Value);
        command.Parameters.AddWithValue("star", NpgsqlDbType.Smallint, source.Star is int star ? (short)star : DBNull.Value);
        command.Parameters.AddWithValue("reason", NpgsqlDbType.Text, (object?)source.ReasonCode ?? DBNull.Value);
        command.Parameters.AddWithValue("title", NpgsqlDbType.Text, (object?)source.ProductTitle ?? DBNull.Value);
        command.Parameters.AddWithValue("text", source.Text);
        command.Parameters.AddWithValue("analysis", NpgsqlDbType.Jsonb, JsonSerializer.Serialize(analysis, JsonOptions));
        command.Parameters.AddWithValue("model", model);
        return await command.ExecuteNonQueryAsync(ct) == 1;
    }

    private static NpgsqlCommand ScopeCommand(string projection, VocScope scope, NpgsqlConnection connection)
    {
        var command = new NpgsqlCommand(projection + ScopeFilter, connection);
        command.Parameters.AddWithValue("asin", scope.Asin);
        command.Parameters.AddWithValue("sku", scope.Sku);
        command.Parameters.AddWithValue("markets", new[] { scope.Market }.Concat(scope.OtherMarkets).ToArray());
        command.Parameters.AddWithValue("from_day", scope.From);
        command.Parameters.AddWithValue("to_day", scope.To);
        return command;
    }

    private static async Task<VocTag[]> ReadTagsAsync(NpgsqlConnection connection, NpgsqlTransaction? transaction,
        CancellationToken ct)
    {
        using var command = new NpgsqlCommand("""
            SELECT tag_id, kind, name, synonyms, definition, issue_category, status, merged_into
            FROM ops.voc_tag ORDER BY created_at, tag_id
            """, connection, transaction);
        var tags = new List<VocTag>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            tags.Add(new VocTag(reader.GetGuid(0), reader.GetString(1), reader.GetString(2),
                reader.GetFieldValue<string[]>(3), reader.GetString(4), reader.IsDBNull(5) ? null : reader.GetString(5),
                reader.GetString(6), reader.IsDBNull(7) ? null : reader.GetGuid(7)));
        }
        return tags.ToArray();
    }

    private static VocItemRef ReadRef(NpgsqlDataReader reader) =>
        new(reader.GetString(0), reader.GetString(1), reader.GetString(2));

    private static void ReadExplicitTag(VocTagRef? reference, string kind, Dictionary<Guid, VocTag> tags)
    {
        if (reference?.Id is Guid id)
            CanonicalTag(id, kind, tags);
    }

    private static VocTag CanonicalTag(Guid id, string kind, Dictionary<Guid, VocTag> tags)
    {
        for (var remaining = tags.Count;
            remaining > 0 && tags.TryGetValue(id, out var tag) && tag.Kind == kind;
            remaining--)
        {
            if (tag.MergedInto is not Guid target)
                return tag;
            id = target;
        }
        throw new VocTagReferenceException(kind);
    }

    private static string Normalize(string name) =>
        Regex.Replace(name.Normalize(NormalizationForm.FormKC).ToLowerInvariant().Trim(), @"\s+", " ");

    private static async Task<Guid> ResolveTagAsync(VocTagRef reference, string kind, Dictionary<Guid, VocTag> tags,
        NpgsqlConnection connection, NpgsqlTransaction transaction, CancellationToken ct)
    {
        if (reference.Id is Guid id)
            return CanonicalTag(id, kind, tags).Id;
        if (reference.Proposal is not { } proposal || proposal.Kind != kind)
            throw new VocTagReferenceException(kind);

        var normalized = Normalize(proposal.Name);
        var match = tags.Values.FirstOrDefault(tag => tag.Kind == kind && Normalize(tag.Name) == normalized)
            ?? tags.Values.FirstOrDefault(tag => tag.Kind == kind &&
                tag.Synonyms.Any(synonym => Normalize(synonym) == normalized));
        if (match is not null)
            return CanonicalTag(match.Id, kind, tags).Id;

        if (proposal.SameAsId is Guid equivalent)
        {
            var target = CanonicalTag(equivalent, kind, tags);
            string[] synonyms = [.. target.Synonyms, proposal.Name];
            using var update = new NpgsqlCommand(
                "UPDATE ops.voc_tag SET synonyms = @synonyms WHERE tag_id = @id", connection, transaction);
            update.Parameters.AddWithValue("id", target.Id);
            update.Parameters.AddWithValue("synonyms", synonyms);
            await update.ExecuteNonQueryAsync(ct);
            tags[target.Id] = target with { Synonyms = synonyms };
            return target.Id;
        }

        var created = new VocTag(Guid.NewGuid(), kind, proposal.Name, [], proposal.Definition, proposal.IssueCategory,
            "active", null);
        using var insert = new NpgsqlCommand("""
            INSERT INTO ops.voc_tag (tag_id, kind, name, normalized_name, definition, issue_category, status)
            VALUES (@id, @kind, @name, @normalized, @definition, @issue_category, 'active')
            """, connection, transaction);
        insert.Parameters.AddWithValue("id", created.Id);
        insert.Parameters.AddWithValue("kind", created.Kind);
        insert.Parameters.AddWithValue("name", created.Name);
        insert.Parameters.AddWithValue("normalized", normalized);
        insert.Parameters.AddWithValue("definition", created.Definition);
        insert.Parameters.AddWithValue("issue_category", NpgsqlDbType.Text, (object?)created.IssueCategory ?? DBNull.Value);
        await insert.ExecuteNonQueryAsync(ct);
        tags.Add(created.Id, created);
        return created.Id;
    }

    private static async Task<Guid?> ReadThemeAsync(Guid part, Guid issue, Dictionary<Guid, VocTag> tags,
        NpgsqlConnection connection, NpgsqlTransaction transaction, CancellationToken ct)
    {
        var parts = tags.Values.Where(tag => tag.Kind == "part" && CanonicalTag(tag.Id, "part", tags).Id == part)
            .Select(tag => tag.Id).ToArray();
        var issues = tags.Values.Where(tag => tag.Kind == "issue" && CanonicalTag(tag.Id, "issue", tags).Id == issue)
            .Select(tag => tag.Id).ToArray();
        var patterns = (
            from partId in parts
            from issueId in issues
            select JsonSerializer.Serialize(new { mentions = new[] { new { partId, issueId } } })
        ).ToArray();
        using var command = new NpgsqlCommand("""
            SELECT mention.value->>'themeId'
            FROM ops.voc_text_analysis a
            CROSS JOIN LATERAL jsonb_array_elements(a.analysis->'mentions') WITH ORDINALITY AS mention(value, ordinal)
            WHERE a.analysis @> ANY(CAST(@patterns AS jsonb[]))
              AND mention.value->>'partId' = ANY(@parts)
              AND mention.value->>'issueId' = ANY(@issues)
              AND mention.value->>'themeId' IS NOT NULL
            ORDER BY a.created_at, a.source, a.source_key, a.text_hash, mention.ordinal
            LIMIT 1
            """, connection, transaction);
        command.Parameters.AddWithValue("patterns", patterns);
        command.Parameters.AddWithValue("parts", parts.Select(id => id.ToString()).ToArray());
        command.Parameters.AddWithValue("issues", issues.Select(id => id.ToString()).ToArray());
        return await command.ExecuteScalarAsync(ct) is string theme
            ? CanonicalTag(Guid.Parse(theme), "theme", tags).Id
            : null;
    }

    private async Task<T> WithConnectionAsync<T>(Func<NpgsqlConnection, Task<T>> action, CancellationToken ct)
    {
        if (!store.Available)
            throw new VocStorageUnavailableException(store.Problem!);
        try
        {
            await using var connection = await store.OpenAsync(ct);
            return await action(connection);
        }
        catch (OperationsStore.StoreUnavailableException error)
        {
            throw new VocStorageUnavailableException(error.SafeMessage);
        }
        catch (PostgresException error) when (error.SqlState is "42P01" or "42703" or "42501" or "3F000")
        {
            throw new VocStorageUnavailableException("VOC 存储尚不可用，请检查 0054 迁移与授权。");
        }
        catch (Exception error) when (error is NpgsqlException or TimeoutException or JsonException)
        {
            throw new VocStorageUnavailableException("VOC 存储暂时不可用：" + error.GetType().Name + "。");
        }
    }
}

public sealed class VocStorageUnavailableException(string reason) : Exception(reason)
{
    public string Code => "vocStorageUnavailable";
    public string Reason => Message;
}

public sealed class VocTagReferenceException(string kind) : Exception($"VOC {kind} 标签引用无效。")
{
    public string Code => "invalidTagRef";
    public string Reason => Message;
}
