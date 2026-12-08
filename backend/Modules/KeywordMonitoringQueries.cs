using System.Data;
using Microsoft.EntityFrameworkCore;
using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

public static class KeywordMonitoringQueries
{
    public const string ModuleKey = "keywordMonitoring";
    public static void MapKeywordMonitoringQueries(this WebApplication app)
    {
        app.MapGet("/api/operations/keyword-monitoring/config/{projectId}/{siteCode}", ReadConfig);
        app.MapPut("/api/operations/keyword-monitoring/config/{projectId}/{siteCode}", SaveConfig);
        app.MapDelete("/api/operations/keyword-monitoring/config/{projectId}/{siteCode}", ClearConfig);
        app.MapGet("/api/operations/keyword-monitoring/ranks", Query);
        app.MapPost("/api/operations/keyword-monitoring/refresh", Refresh);
        app.MapGet("/api/operations/keyword-monitoring/runs/{requestId}", ReadRun);
    }

    public sealed record ConfigurationWrite(string[]? Asins, string[]? Keywords, bool Enabled, PairWrite[]? EnabledPairs = null, string? ProviderId = null);
    public sealed record PairWrite(string? Asin, string? Keyword);
    public sealed record Pair(string Asin, string Keyword);
    public sealed record Configuration(string ProjectId, string SiteCode, string[] Asins, string[] Keywords,
        Pair[] EnabledPairs, bool Enabled, DateTimeOffset? UpdatedAt, string ProviderId = DefaultProvider);
    public sealed record PairState(string Asin, bool Enabled);
    public sealed record RefreshWrite(string? ProjectId, string? SiteCode, string? CollectionPolicy = null);
    public sealed record NaturalFailure(string Asin, string Date, string Reason, string RequestId);
    public const string NaturalGapPolicy = "naturalGapXiyouV1";
    public static bool AcceptsCollectionPolicy(RefreshWrite? body) => body?.CollectionPolicy == NaturalGapPolicy;

    private static readonly JsonSerializerOptions PairJson = new(JsonSerializerDefaults.Web);
    private static IResult Error(int status, string code, string message) => Results.Json(new { code, message }, statusCode: status);
    private static bool DataError(Exception ex) => ex is PostgresException { SqlState: "42P01" or "42703" or "42501" or "3F000" };
    private static IResult Unavailable() => Error(503, "keywordMonitoringUnavailable", "关键词监控数据层尚未启用，请应用 0022、0024、0031、0032 迁移并配置青龙任务。");
    private static DateOnly Today() => DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeBySystemTimeZoneId(DateTimeOffset.UtcNow, OperationsCatalog.BusinessTimeZone).DateTime);

    public const string DefaultProvider = "sorftime-legacy";
    public static readonly string[] Positions = ["or", "sbv"];
    public static string ResolveProvider(string? requested, string current = DefaultProvider)
    {
        var provider = requested ?? current;
        return provider is "sorftime-legacy" or "xydc" ? provider
            : throw new ArgumentException("关键词监控数据源只能选择 Sorftime 或西柚。");
    }
    public static string ProviderInterface(string provider) => ResolveProvider(provider) == "xydc"
        ? "xydc:get_asin_keyword_rank_trends" : "sorftime-legacy:product_ranking_trend_by_keyword";

    // A manual request whose scheduler instance never appeared cannot be proven finished. The bounded policy itself is
    // shared with the competitor monitor (MonitoringManualRuns), so both modules close a never-started request the same
    // way. Nothing is retried and no provider call is made from here.
    private const string UnstartedMessage =
        "手动刷新已受理，但调度器未出现任何对应的运行实例；未自动重试，请检查手动关键词监控任务。";

    private static async Task<IResult?> Scope(OperationsStore store, string projectId, string siteCode, CancellationToken ct)
    {
        if (!OperationsCatalog.IsSite(siteCode)) return Error(400, "invalidSite", "站点无效。");
        var project = await store.FindProjectAsync(projectId, ct);
        if (project is null || !project.Sites.Contains(siteCode)) return Error(404, "scopeNotFound", "项目或站点不存在。");
        return null;
    }

    private static async Task<Configuration> Load(NpgsqlConnection conn, string projectId, string siteCode, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand("SELECT asins, keywords, enabled, updated_at, enabled_pairs::text, provider_id FROM ops.keyword_monitor_configuration WHERE project_id=@project AND site_code=@site", conn);
        cmd.Parameters.AddWithValue("project", projectId);
        cmd.Parameters.AddWithValue("site", siteCode);
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct)
            ? new(projectId, siteCode, reader.GetFieldValue<string[]>(0), reader.GetFieldValue<string[]>(1),
                ReadPairs(reader.IsDBNull(4) ? null : reader.GetString(4)), reader.GetBoolean(2), reader.GetFieldValue<DateTimeOffset>(3), reader.GetString(5))
            : new(projectId, siteCode, [], [], [], false, null);
    }

    // enabled_pairs is JSONB handed over as text. A value this cannot read yields no selection, which means no
    // collection rather than an accidental full Cartesian run.
    private static Pair[] ReadPairs(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return [];
        try
        {
            return JsonSerializer.Deserialize<Pair[]>(json, PairJson) ?? [];
        }
        catch (JsonException)
        {
            return [];
        }
    }

    private static async Task EnsureNaturalChecks(NpgsqlConnection conn, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand("SELECT 1 FROM ops.keyword_natural_check LIMIT 0", conn);
        await cmd.ExecuteScalarAsync(ct);
    }

    private static async Task<IResult> ReadConfig(OperationsStore store, string projectId, string siteCode, CancellationToken ct)
    {
        try
        {
            var error = await Scope(store, projectId, siteCode, ct);
            if (error is not null) return error;
            await using var conn = await store.OpenAsync(ct);
            var config = await Load(conn, projectId, siteCode, ct);
            await EnsureNaturalChecks(conn, ct);
            await using var cmd = new NpgsqlCommand("SELECT request_id, state, requested_at, finished_at, error_code, progress FROM ops.refresh_request WHERE project_id=@project AND site_code=@site AND module_key='keywordMonitoring' ORDER BY requested_at DESC LIMIT 1", conn);
            cmd.Parameters.AddWithValue("project", projectId);
            cmd.Parameters.AddWithValue("site", siteCode);
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            // The latest run of the scope is only a summary: an accepted one-off request is identified by its own
            // requestId, so the client can follow that exact run through the runs endpoint instead of guessing.
            object? lastRun = await reader.ReadAsync(ct) ? new
            {
                requestId = reader.GetString(0),
                state = reader.GetString(1), requestedAt = reader.GetFieldValue<DateTimeOffset>(2),
                finishedAt = reader.IsDBNull(3) ? (DateTimeOffset?)null : reader.GetFieldValue<DateTimeOffset>(3),
                errorCode = reader.IsDBNull(4) ? null : reader.GetString(4),
                progress = reader.IsDBNull(5) ? (decimal?)null : reader.GetDecimal(5),
            } : null;
            return Results.Ok(new { config, lastRun, collectionPolicy = NaturalGapPolicy, businessDate = Today().ToString("yyyy-MM-dd"), schedule = "0 9 * * *", timeZone = OperationsCatalog.BusinessTimeZone });
        }
        catch (OperationsStore.StoreUnavailableException) { return Unavailable(); }
        catch (Exception ex) when (DataError(ex)) { return Unavailable(); }
    }

    public static (string[] Asins, string[] Keywords) Normalize(ConfigurationWrite body)
    {
        ResolveProvider(body.ProviderId);
        var asins = (body.Asins ?? []).Select(x => (x ?? "").Trim().ToUpperInvariant()).Where(x => x.Length > 0).Distinct(StringComparer.Ordinal).ToArray();
        var keywords = (body.Keywords ?? []).Select(x => (x ?? "").Trim()).Where(x => x.Length > 0).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
        if (asins.Any(x => !Regex.IsMatch(x, "^[A-Z0-9]{10}$"))) throw new ArgumentException("ASIN 必须是 10 位英文字母或数字，一行一个。");
        if (keywords.Any(x => x.Length > OperationsCatalog.MaxKeywordLength || x.Any(char.IsControl))) throw new ArgumentException("每个关键词最多 200 个字符，一行一个，不得含控制字符。");
        if (body.Enabled && (asins.Length == 0 || keywords.Length == 0)) throw new ArgumentException("启用监控前请同时填写 ASIN 和关键词。");
        return (asins, keywords);
    }

    // A submitted pair must name a combination of the normalized lists; rejectUnknown=false is used for the stored
    // selection of an old client, where a pair whose ASIN/keyword was just removed is dropped instead of rejected.
    // Keyword identity is case-insensitive, so a case-only edit keeps its pair mapped to the newly saved spelling.
    private static Pair[] SelectPairs(IEnumerable<Pair> pairs, string[] asins, string[] keywords, bool rejectUnknown)
    {
        var asinSet = new HashSet<string>(asins, StringComparer.Ordinal);
        var keywordByKey = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var keyword in keywords) keywordByKey[keyword] = keyword;
        var selected = new List<Pair>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var pair in pairs)
        {
            var asin = (pair.Asin ?? "").Trim().ToUpperInvariant();
            var keywordText = (pair.Keyword ?? "").Trim();
            if (!asinSet.Contains(asin))
            {
                if (rejectUnknown) throw new ArgumentException($"启用的 ASIN 不在当前名单中：{asin}");
                continue;
            }
            if (!keywordByKey.TryGetValue(keywordText, out var keyword))
            {
                if (rejectUnknown) throw new ArgumentException($"启用的关键词不在当前名单中：{keywordText}");
                continue;
            }
            if (seen.Add(string.Concat(asin, "\u0001", keyword))) selected.Add(new Pair(asin, keyword));
        }
        return [.. selected];
    }

    private static async Task<IResult> SaveConfig(OperationsStore store, string projectId, string siteCode, ConfigurationWrite body, CancellationToken ct)
    {
        try
        {
            var error = await Scope(store, projectId, siteCode, ct);
            if (error is not null) return error;
            var (asins, keywords) = Normalize(body);
            await using var conn = await store.OpenAsync(ct);
            // An old client sends no enabledPairs at all: keep only the pairs that already exist and still match the
            // submitted lists, so a newly introduced ASIN or keyword is never switched on implicitly. An explicit
            // empty array (or a pair removed from the payload) disables exactly those combinations.
            var existing = await Load(conn, projectId, siteCode, ct);
            var provider = ResolveProvider(body.ProviderId, existing.ProviderId);
            var enabledPairs = body.EnabledPairs is null
                ? SelectPairs(existing.EnabledPairs, asins, keywords, rejectUnknown: false)
                : SelectPairs(body.EnabledPairs.Select(pair => new Pair(pair.Asin ?? "", pair.Keyword ?? "")), asins, keywords, rejectUnknown: true);
            await using var cmd = new NpgsqlCommand("INSERT INTO ops.keyword_monitor_configuration(project_id,site_code,asins,keywords,enabled,enabled_pairs,provider_id) VALUES (@project,@site,@asins,@keywords,@enabled,@pairs::jsonb,@provider) ON CONFLICT(project_id,site_code) DO UPDATE SET asins=EXCLUDED.asins,keywords=EXCLUDED.keywords,enabled=EXCLUDED.enabled,enabled_pairs=EXCLUDED.enabled_pairs,provider_id=EXCLUDED.provider_id,updated_at=now()", conn);
            cmd.Parameters.AddWithValue("project", projectId);
            cmd.Parameters.AddWithValue("site", siteCode);
            cmd.Parameters.AddWithValue("asins", asins);
            cmd.Parameters.AddWithValue("keywords", keywords);
            cmd.Parameters.AddWithValue("enabled", body.Enabled);
            cmd.Parameters.AddWithValue("pairs", JsonSerializer.Serialize(enabledPairs, PairJson));
            cmd.Parameters.AddWithValue("provider", provider);
            await cmd.ExecuteNonQueryAsync(ct);
            return Results.Ok(new { config = await Load(conn, projectId, siteCode, ct) });
        }
        catch (ArgumentException ex) { return Error(400, "invalidConfiguration", ex.Message); }
        catch (OperationsStore.StoreUnavailableException) { return Unavailable(); }
        catch (Exception ex) when (DataError(ex)) { return Unavailable(); }
    }

    private static Task<IResult> ClearConfig(OperationsStore store, string projectId, string siteCode, CancellationToken ct)
        => SaveConfig(store, projectId, siteCode, new([], [], false, []), ct);

    // ------------------------------------------------------------------ ranks

    private static async Task<IResult> Query(OperationsStore store, WorkbenchDbContext db, string projectId, string siteCode,
        string keyword, string? position, string? startDate, string? endDate, string? providerId, CancellationToken ct)
    {
        try
        {
            var error = await Scope(store, projectId, siteCode, ct);
            if (error is not null) return error;
            position ??= "or";
            if (!Positions.Contains(position)) return Error(400, "invalidPosition", "排名类型只能选择自然位或视频广告位。");
            var end = Today();
            if (endDate is not null && !DateOnly.TryParseExact(endDate, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out end)) return Error(400, "invalidDate", "结束日期无效。");
            var start = end.AddDays(-29);
            if (startDate is not null && !DateOnly.TryParseExact(startDate, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out start)) return Error(400, "invalidDate", "开始日期无效。");
            if (start > end || end.DayNumber - start.DayNumber >= 30) return Error(400, "invalidRange", "每次最多展示连续 30 天，可选择任意历史日期范围。");
            await using var conn = await store.OpenAsync(ct);
            var config = await Load(conn, projectId, siteCode, ct);
            if (providerId is not null && providerId != config.ProviderId)
                return Error(409, "configurationChanged", "监控数据源已变更，请刷新设置后查询。");
            if (!config.Keywords.Contains(keyword, StringComparer.Ordinal)) return Error(400, "keywordNotConfigured", "关键词不在当前监控设置中。");
            await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
            var observations = await Rows(db, "SELECT asin, to_char(source_date,'YYYY-MM-DD') AS date, total_rank, page, page_rank, provider_id, observed_time, collected_at FROM mart.keyword_rank_daily_by_provider WHERE project_id=@project AND site_code=@site AND provider_id IN ('sorftime-legacy','xydc') AND keyword=@keyword AND position_type=@position AND asin=ANY(@asins) AND source_date BETWEEN @start AND @end ORDER BY asin,source_date",
                new Dictionary<string, object?> { ["project"] = projectId, ["site"] = siteCode, ["keyword"] = keyword, ["position"] = position, ["asins"] = config.Asins, ["start"] = start, ["end"] = end }, ct);
            var rows = MergeRankHistory(observations);
            // Images are resolved for every configured ASIN in one batched read from the existing marts. They are the
            // current identity of the product, not evidence for any historical rank row, so a rank row never cites one.
            var productImages = await ReadProductImagesAsync(db, projectId, siteCode, config.Asins, ct);
            var checks = position == "or" ? await Rows(db,
                "SELECT asin, to_char(source_date,'YYYY-MM-DD') AS date, reason, request_id FROM mart.keyword_natural_status WHERE project_id=@project AND site_code=@site AND keyword=@keyword AND asin=ANY(@asins) AND source_date BETWEEN @start AND @end AND missing ORDER BY asin,source_date",
                new Dictionary<string, object?> { ["project"] = projectId, ["site"] = siteCode, ["keyword"] = keyword, ["asins"] = config.Asins, ["start"] = start, ["end"] = end }, ct) : [];
            var naturalFailures = VisibleNaturalFailures(rows, checks.Select(r => new NaturalFailure(r.S("asin")!, r.S("date")!, r.S("reason")!, r.S("request_id")!)), position);
            var dates = DisplayDates(rows, naturalFailures);
            // Rows are independent of the current pair state: a disabled pair keeps its stored days. pairStates only
            // tells the client which ASINs are currently selected for this keyword, so it never invents new ranks.
            var pairStates = config.Asins.Select(asin => new PairState(asin, config.EnabledPairs.Any(pair =>
                pair.Asin == asin && string.Equals(pair.Keyword, keyword, StringComparison.OrdinalIgnoreCase))));
            await snapshot.CommitAsync(ct);
            return Results.Ok(new
            {
                projectId, siteCode, keyword, position, providerId = config.ProviderId, asins = config.Asins,
                dates, naturalFailures,
                range = new
                {
                    from = start.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                    to = end.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                    maxDays = 30,
                },
                rows = rows.Select(r => new { asin = r.S("asin"), date = r.S("date"), totalRank = r["total_rank"], page = r["page"], pageRank = r["page_rank"], providerId = r.S("provider_id"), observedTime = r.S("observed_time"), collectedAt = r["collected_at"] }),
                pairStates,
                productImages = productImages.Select(image => new { asin = image.Asin, imageUrl = image.ImageUrl }),
            });
        }
        catch (OperationsStore.StoreUnavailableException) { return Unavailable(); }
        catch (Exception ex) when (DataError(ex)) { return Unavailable(); }
    }

    // The query fixes project/site/keyword/placement; the mart already has one daily row per provider.
    // Collection source does not hide history. Prefer a whole Sorftime observation for each ASIN/date,
    // retaining Xiyou-only cells and never filling Sorftime's missing total rank from another source.
    public static Dictionary<string, object?>[] MergeRankHistory(IEnumerable<Dictionary<string, object?>> rows) =>
        [.. rows.Where(row => row.S("provider_id") is "sorftime-legacy" or "xydc" && HasRankValue(row))
            .GroupBy(row => (row.S("asin"), row.S("date")))
            .Select(group => group.OrderBy(row => row.S("provider_id") == "sorftime-legacy" ? 0 : 1).First())
            .OrderBy(row => row.S("asin"), StringComparer.Ordinal)
            .ThenBy(row => row.S("date"), StringComparer.Ordinal)];

    public static NaturalFailure[] VisibleNaturalFailures(IEnumerable<Dictionary<string, object?>> rows,
        IEnumerable<NaturalFailure> checks, string position)
    {
        if (position != "or") return [];
        var known = rows.Where(HasRankValue).Select(r => (r.S("asin"), r.S("date"))).ToHashSet();
        return [.. checks.Where(check => !known.Contains((check.Asin, check.Date)))
            .DistinctBy(check => (check.Asin, check.Date)).OrderBy(check => check.Asin, StringComparer.Ordinal)
            .ThenBy(check => check.Date, StringComparer.Ordinal)];
    }

    public static string[] DisplayDates(IEnumerable<Dictionary<string, object?>> rows, IEnumerable<NaturalFailure> failures) =>
        [.. ObservedDates(rows).Concat(failures.Select(f => f.Date)).Distinct(StringComparer.Ordinal).OrderBy(day => day, StringComparer.Ordinal)];

    // The date axis is made of observed source dates only: a column exists when at least ONE listed ASIN has a usable
    // value (total_rank, page or page_rank) on that date. Days between two real dates are never invented, an ASIN
    // without data never removes a date another ASIN really has, and a range without any value has no column at all
    // (dates: []) instead of a row of empty placeholders. Pure, so the rule is checked offline.
    public static string[] ObservedDates(IEnumerable<Dictionary<string, object?>> rows) =>
        [.. rows.Where(HasRankValue)
            .Select(row => row.S("date"))
            .OfType<string>()
            .Where(date => date.Length > 0)
            .Distinct(StringComparer.Ordinal)
            .OrderBy(date => date, StringComparer.Ordinal)];

    // page/page_rank without a total_rank is real data (Sorftime has no total rank), so a date only
    // disappears when every numeric value of every listed ASIN on that date is absent.
    private static bool HasRankValue(Dictionary<string, object?> row) =>
        row["total_rank"] is not null || row["page"] is not null || row["page_rank"] is not null;

    // ------------------------------------------------------------------ product images

    // The rank table stores no image of its own, so this module never invents one: a product image is CURRENT product
    // identity, not historical rank evidence. The only images used are ones the existing marts already store for the
    // same scope, in this precedence: same project+site competitor snapshot, then same project+site published Top100
    // snapshot, then the same-site shop listing. Every branch is read-only, and the whole configured ASIN list is read
    // in ONE batched statement instead of a query per ASIN.
    private const string ProductImageSql = """
        (
            SELECT DISTINCT ON (c.asin) c.asin AS asin, 1 AS source_rank, c.image_url AS image_url
            FROM mart.competitor_snapshot_daily c
            WHERE c.project_id=@project AND c.site_code=@site AND c.asin=ANY(@asins)
              AND c.image_url IS NOT NULL AND btrim(c.image_url) <> ''
            ORDER BY c.asin, c.business_date DESC, c.collected_at DESC, c.source_response_id DESC
        )
        UNION ALL
        (
            SELECT DISTINCT ON (p.asin) p.asin AS asin, 2 AS source_rank, p.image_url AS image_url
            FROM mart.top100_product p
            JOIN mart.top100_snapshot s ON s.snapshot_id=p.snapshot_id
            WHERE s.project_id=@project AND s.site_code=@site AND p.asin=ANY(@asins)
              AND p.image_url IS NOT NULL AND btrim(p.image_url) <> ''
            ORDER BY p.asin, s.business_date DESC, s.published_at DESC, s.snapshot_id DESC, p.ordinal
        )
        UNION ALL
        (
            SELECT DISTINCT ON (l.asin) l.asin AS asin, 3 AS source_rank, l.image_url AS image_url
            FROM mart.listings l
            JOIN (
                SELECT DISTINCT ON (source_account, market_id) source_account, market_id, country_code
                FROM mart.shops
                ORDER BY source_account, market_id, published_at DESC, country_code NULLS LAST
            ) sh ON sh.source_account=l.source_account AND sh.market_id=l.market_id
            WHERE sh.country_code=ANY(@countries) AND l.asin=ANY(@asins)
              AND l.image_url IS NOT NULL AND btrim(l.image_url) <> ''
            ORDER BY l.asin, l.published_at DESC, l.listing_id DESC
        )
        ORDER BY asin, source_rank
        """;

    public sealed record ProductImageCandidate(string? Asin, int SourceRank, string? ImageUrl);
    public sealed record ProductImage(string Asin, string? ImageUrl);

    // mart.shops.country_code is the marketplace country of a shop, never its market_id, so the listing branch compares
    // the shop country with the requested site. UK is the one site whose shop data stores two documented spellings:
    // the same UK -> GB alias the existing Top100 provider table already uses. Every other site keeps its own code.
    public static string[] ImageSiteCountryCodes(string siteCode) =>
        string.Equals(siteCode, "UK", StringComparison.Ordinal) ? ["UK", "GB"] : [siteCode];

    public static async Task<ProductImage[]> ReadProductImagesAsync(WorkbenchDbContext db, string projectId,
        string siteCode, string[] asins, CancellationToken ct)
    {
        // An empty configuration never touches the image sources at all.
        if (asins.Length == 0) return [];
        var rows = await Rows(db, ProductImageSql, new Dictionary<string, object?>
        {
            ["project"] = projectId, ["site"] = siteCode, ["asins"] = asins,
            ["countries"] = ImageSiteCountryCodes(siteCode),
        }, ct);
        return ProductImages(asins, rows.Select(row => new ProductImageCandidate(row.S("asin"),
            row.N("source_rank") is { } rank ? (int)rank : int.MaxValue, row.S("image_url"))));
    }

    // Exactly one entry per configured ASIN, in configuration order. The statement above already emits at most one row
    // per (asin, source) in latest-first order, so a duplicate here only collapses to the first usable one. Source
    // precedence is competitor -> Top100 -> listing, and a source whose stored value is blank, malformed or not
    // HTTP(S) is skipped instead of fabricated: a scope with no usable stored image keeps null. Pure, checked offline.
    public static ProductImage[] ProductImages(string[] asins, IEnumerable<ProductImageCandidate> candidates)
    {
        if (asins.Length == 0) return [];
        var byAsin = new Dictionary<string, List<ProductImageCandidate>>(StringComparer.Ordinal);
        foreach (var candidate in candidates)
        {
            if (string.IsNullOrEmpty(candidate.Asin)) continue;
            if (!byAsin.TryGetValue(candidate.Asin, out var list)) byAsin[candidate.Asin] = list = [];
            list.Add(candidate);
        }
        return [.. asins.Select(asin => new ProductImage(asin, byAsin.TryGetValue(asin, out var list)
            ? list.OrderBy(candidate => candidate.SourceRank)
                .Select(candidate => UsableImageUrl(candidate.ImageUrl))
                .FirstOrDefault(url => url is not null)
            : null))];
    }

    // Only a stored absolute HTTP(S) URL is an image this API may hand to a browser. The value is returned trimmed and
    // otherwise untouched; nothing is resolved, rewritten or completed from a template.
    private static string? UsableImageUrl(string? raw)
    {
        if (raw is null) return null;
        var text = raw.Trim();
        if (text.Length == 0 || text.Any(char.IsControl)) return null;
        if (!Uri.TryCreate(text, UriKind.Absolute, out var uri)) return null;
        if (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps) return null;
        return uri.Host.Length == 0 ? null : text;
    }

    // ------------------------------------------------------------------ immediate manual refresh

    // One immediate collection of the selected source. The collector owns its native window/page semantics.
    private static async Task<IResult> Refresh(OperationsStore store, CollectionScheduler scheduler, RefreshWrite? body,
        CancellationToken ct)
    {
        var projectId = body?.ProjectId;
        var siteCode = body?.SiteCode;
        if (string.IsNullOrWhiteSpace(projectId) || siteCode is null)
            return Error(400, "invalidBody", "请求必须包含 projectId 与 siteCode。");
        if (!AcceptsCollectionPolicy(body))
            return Error(409, "collectionPolicyChanged", "补采策略已更新，请刷新页面并确认自然位缺口可能追加一次西柚调用。");
        try
        {
            var error = await Scope(store, projectId, siteCode, ct);
            if (error is not null) return error;
            // The configuration is read and the connection released BEFORE any remote call, so no local connection is
            // held open while the scheduler is asked to start.
            Configuration config;
            await using (var conn = await store.OpenAsync(ct))
            {
                config = await Load(conn, projectId, siteCode, ct);
                await EnsureNaturalChecks(conn, ct);
            }

            // The primary credential is required. Any Xiyou supplement is bounded by the accepted natural-gap policy.
            var credentials = await store.ListCredentialsAsync(ct);
            var usable = credentials.Any(credential => credential.State == "active" && credential.ProviderId == config.ProviderId);
            // The partial unique index already refuses a second open request of this scope+module, so a manual start
            // can never overlap the same day's scheduled run and two concurrent starts cannot both win.
            var openRun = await store.FindOpenRequestAsync(projectId, siteCode, ModuleKey, ct) is not null;
            if (RefreshRefusal(config, usable, openRun) is { } refusal) return Error(409, refusal.Code, refusal.Message);

            // Gate first: a refused dispatch writes no request row and performs no billable call.
            var gate = await scheduler.CheckKeywordManualAsync(ct);
            if (!gate.Pass) return Error(409, gate.BlockCode ?? "other", gate.Reason ?? "刷新被拒绝。");

            // The baseline instance list is captured and persisted WITH the request row, i.e. before the single run
            // request, so a later reconciliation never has to treat a default empty baseline as if a historical
            // instance could belong to this request.
            var prepared = await scheduler.PrepareKeywordLaunchAsync(gate, ct);
            if (prepared.StatusCode != 200)
                return Error(prepared.StatusCode switch { 0 => 409, var status => status },
                    prepared.BlockCode ?? "other", prepared.Reason ?? "刷新被拒绝。");

            var requestId = "kmq_" + Guid.NewGuid().ToString("N");
            try
            {
                await store.InsertRequestAsync(new RequestInsert(requestId, projectId, siteCode, ModuleKey, "manual",
                    config.ProviderId, ProviderInterface(config.ProviderId), DateTimeOffset.UtcNow, 1,
                    prepared.TaskId, prepared.BaselineInstanceIds, [NaturalGapPolicy]), ct);
            }
            catch (OperationsStore.RequestConflictException)
            {
                return Error(409, "activeRun", "此范围已有进行中的关键词监控运行（手动或每日）。");
            }

            // From here the intent is durable: the launch and its binding are not tied to the caller's cancellation, so
            // an aborted browser request leaves an accepted request with a real identity instead of a silent gap.
            var launch = await scheduler.LaunchKeywordManualAsync(prepared, CancellationToken.None);
            if (launch.StatusCode != 200)
            {
                await store.FinalizeRequestAsync(new RequestFinal(requestId, "failed", DateTimeOffset.UtcNow, null, null,
                    null, launch.BlockCode ?? "other", launch.Reason ?? "刷新被拒绝。", [launch.BlockCode ?? "dispatchRefused"],
                    "[]", null), CancellationToken.None);
                return Error(409, launch.BlockCode ?? "other", launch.Reason ?? "刷新被拒绝。");
            }

            await store.RecordLaunchAsync(requestId, prepared.BaselineInstanceIds, launch.InstanceId, CancellationToken.None);
            var stored = await store.FindRequestAsync(requestId, ct) ?? throw new OperationsStore.StoreUnavailableException(
                "关键词监控请求写入后无法读取。");
            return Results.Ok(new { projectId, siteCode, run = RunDto(stored), warnings = launch.Warnings });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Error(503, "keywordMonitoringUnavailable", ex.SafeMessage); }
        catch (Exception ex) when (DataError(ex)) { return Unavailable(); }
    }

    // The refusal ladder of an immediate manual refresh, in the order it is applied. Every step refuses BEFORE the
    // scheduler gate, the request row and any paid provider call, and the global switch is authoritative for a manual
    // request too. Pure, so the order and the codes are checked offline.
    public static (string Code, string Message)? RefreshRefusal(Configuration config, bool usableCredential, bool openRun)
    {
        if (config.Asins.Length == 0 || config.Keywords.Length == 0)
            return ("noConfiguration", "此范围尚未保存 ASIN 与关键词列表：刷新会在任何计费调用前被拒绝。");
        if (!config.Enabled) return ("keywordMonitoringPaused", "此范围的关键词监控已暂停：恢复后才能刷新。");
        if (SelectPairs(config.EnabledPairs, config.Asins, config.Keywords, rejectUnknown: false).Length == 0)
            return ("noSelectedPairs", "此范围没有已选中的 ASIN×关键词组合：刷新会在任何计费调用前被拒绝。");
        if (!usableCredential)
            return ("credentialsMissing", "所选数据源在共享服务中没有可用密钥：不会自动调用另一家，请先配置密钥或手动更换数据源。");
        if (openRun) return ("activeRun", "此范围已有进行中的关键词监控运行（手动或每日）。");
        return null;
    }
    // Status of ONE accepted request. It reads the local request row and only reconciles it with existing scheduler
    // evidence (the bound instance and its single completion record): no timer, no new run and no provider call.
    private static async Task<IResult> ReadRun(OperationsStore store, CollectionScheduler scheduler, string requestId,
        string? projectId, string? siteCode, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(projectId) || siteCode is null)
            return Error(400, "invalidBody", "必须提供 projectId 与 siteCode。");
        try
        {
            var error = await Scope(store, projectId, siteCode, ct);
            if (error is not null) return error;
            var run = await store.FindRequestAsync(requestId, ct);
            if (run is null || !string.Equals(run.ModuleKey, ModuleKey, StringComparison.Ordinal) ||
                !string.Equals(run.ProjectId, projectId, StringComparison.Ordinal) ||
                !string.Equals(run.SiteCode, siteCode, StringComparison.Ordinal))
                return Error(404, "runNotFound", "关键词监控运行不存在或不属于该项目站点。");
            var warnings = new List<string>();
            if (run.IsOpen) run = await ReconcileRunAsync(store, scheduler, run, warnings, ct);
            return Results.Ok(new { projectId, siteCode, run = RunDto(run), warnings });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Error(503, "keywordMonitoringUnavailable", ex.SafeMessage); }
        catch (Exception ex) when (DataError(ex)) { return Unavailable(); }
    }

    // Open requests are reconciled on read. Terminal evidence of the exact bound instance closes one, and the store
    // refuses that write unless the row is still open, so a row the collector terminalized meanwhile keeps its facts.
    // The bounded non-start policy is the ONLY time-based transition and it applies only to a request that provably
    // never started; ambiguous, unreadable, unbound-active or claimed evidence keeps the request open. Nothing is
    // resubmitted and no provider call is made here.
    private static async Task<RequestRecord> ReconcileRunAsync(OperationsStore store, CollectionScheduler scheduler,
        RequestRecord run, List<string> warnings, CancellationToken ct)
    {
        var inspection = await scheduler.InspectKeywordRequestAsync(run.TaskId, run.BaselineInstanceIds, run.InstanceId,
            run.RequestId, run.ProjectId, run.SiteCode, run.RequestedAt, ct);
        if (inspection is null)
        {
            warnings.Add("调度器状态暂时无法读取；运行状态保持本地记录，未做任何重试。");
            return run;
        }
        warnings.AddRange(inspection.Warnings);
        if (inspection.InstanceId is { } bound && run.InstanceId != bound)
            await store.RecordLaunchAsync(run.RequestId, run.BaselineInstanceIds, bound, ct);

        if (inspection.Terminal)
        {
            await store.FinalizeRequestAsync(new RequestFinal(run.RequestId, inspection.Verified ? "completed" : "failed",
                Moment(inspection.FinishedAt) ?? DateTimeOffset.UtcNow, Moment(inspection.StartedAt), null, null,
                inspection.Verified ? null : inspection.ErrorCode ?? "keywordNotVerified",
                inspection.Verified ? null : inspection.Problem, inspection.Notes, "[]", inspection.Progress), ct);
            return await store.FindRequestAsync(run.RequestId, ct) ?? run;
        }

        var stored = await store.FindRequestAsync(run.RequestId, ct) ?? run;
        if (CanCloseAsNeverStarted(stored, inspection.NoInstanceObserved, DateTimeOffset.UtcNow - stored.RequestedAt))
        {
            if (await CloseUnstartedAsync(store, stored.RequestId, ct))
                warnings.Add("受理后未出现任何调度实例，已按“未开始”明确失败；未重试。");
            return await store.FindRequestAsync(stored.RequestId, ct) ?? stored;
        }
        return stored;
    }

    // The bounded non-start policy, as a pure predicate shared with the competitor monitor: still pending, no start
    // time, no bound instance, authoritative absence of any instance of this request, and past the short grace.
    // Ambiguous or unknown evidence can never be turned into a failure by time alone.
    public static bool CanCloseAsNeverStarted(RequestRecord run, bool noInstanceObserved, TimeSpan age) =>
        MonitoringManualRuns.CanCloseAsNeverStarted(run, noInstanceObserved, age);

    // The transition itself is guarded by the current row, not by the values read a moment earlier: a request the
    // collector claimed or finished while this GET was inspecting can never be overwritten. Re-read by the caller.
    private static Task<bool> CloseUnstartedAsync(OperationsStore store, string requestId, CancellationToken ct) =>
        MonitoringManualRuns.CloseUnstartedAsync(store, requestId, "keywordNotStarted", UnstartedMessage, ct);

    private static DateTimeOffset? Moment(string? value) => MonitoringManualRuns.Moment(value);

    private static object RunDto(RequestRecord run) => new
    {
        requestId = run.RequestId,
        channel = run.Channel,
        state = run.State,
        requestedAt = run.RequestedAt,
        startedAt = run.StartedAt,
        finishedAt = run.FinishedAt,
        errorCode = run.ErrorCode,
        errorMessage = run.ErrorMessage,
        progress = run.Progress,
        notes = run.Notes,
        window = run.WindowFrom is { } from && run.WindowTo is { } to ? new { start = from, end = to } : null,
    };
}
