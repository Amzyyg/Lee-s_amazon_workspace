using System.Globalization;
using System.Text.Json;
using Yfn.Workbench.Api.Infrastructure;

namespace Yfn.Workbench.Api.Modules;

public static class VocEndpoints
{
    public static void MapVocEndpoints(this WebApplication app)
    {
        var group = app.MapGroup("/api/operations/voc");
        group.AddEndpointFilter(async (context, next) =>
        {
            try
            {
                return await next(context);
            }
            catch (VocStorageUnavailableException error)
            {
                return Error(StatusCodes.Status503ServiceUnavailable, error.Code, error.Reason);
            }
            catch (VocTagReferenceException error)
            {
                return Error(StatusCodes.Status400BadRequest, error.Code, error.Reason);
            }
            catch (JsonException)
            {
                return InvalidRequest("请求正文不是有效的 VOC JSON。");
            }
        });
        group.MapPost("/preview", Preview);
        group.MapPost("/texts", Texts);
        group.MapPost("/tags", Tags);
        group.MapPost("/analyses", Analyses);
        group.MapPost("/report", Report);
    }

    private static async Task<IResult> Preview(HttpRequest request, VocSourceQueries source, VocAnalysisStore store,
        CancellationToken ct)
    {
        var input = await ReadBodyAsync<VocPreviewRequest>(request, ct);
        if (input is null || string.IsNullOrWhiteSpace(input.Input) || string.IsNullOrWhiteSpace(input.Market))
            return InvalidRequest("请输入 ASIN 或 SKU 和站点。");
        var asOf = AdvertisingTermQueries.ShanghaiToday();
        if (input.From is DateOnly from && from > (input.To ?? asOf))
            return InvalidRequest("开始日期不能晚于结束日期。");

        var (variants, scope) = await source.ResolveAsync(input, asOf, ct);
        if (scope is null)
            return Results.Ok(new VocPreviewResponse(variants, null, null, null));

        var texts = await source.ReadTextsAsync(scope, ct);
        var known = await store.ReadKnownAsync(scope, ct);
        var complete = texts.Count(text => known.Contains(text.ItemRef));
        var coverage = await source.ReadCoverageAsync(scope, texts, ct);
        return Results.Ok(new VocPreviewResponse(variants, scope, coverage, new VocTextStatus(texts.Length - complete, complete)));
    }

    private static async Task<IResult> Texts(HttpRequest request, VocSourceQueries source, VocAnalysisStore store,
        CancellationToken ct)
    {
        var input = await ReadBodyAsync<VocTextsRequest>(request, ct);
        if (input?.Scope is not VocScope scope || !ValidScope(scope))
            return InvalidRequest("VOC 分析范围无效。");
        if (input.Cursor is not null &&
            !int.TryParse(input.Cursor, NumberStyles.None, CultureInfo.InvariantCulture, out _))
            return InvalidRequest("VOC 文本分页游标无效。");

        var known = await store.ReadKnownAsync(scope, ct);
        return Results.Ok(await source.ReadPageAsync(scope, input.Cursor, known, ct));
    }

    private static async Task<IResult> Tags(VocAnalysisStore store, CancellationToken ct) =>
        Results.Ok(new VocTagsResponse(await store.ReadTagsAsync(ct)));

    private static async Task<IResult> Analyses(HttpRequest request, VocSourceQueries source, VocAnalysisStore store,
        CancellationToken ct)
    {
        var input = await ReadBodyAsync<VocAnalysesRequest>(request, ct);
        if (input?.Scope is not VocScope scope || !ValidScope(scope) || string.IsNullOrWhiteSpace(input.Model) ||
            input.Items is null || !input.Items.All(ValidAnalysisEntry))
            return InvalidRequest("VOC 分析范围或结果无效。");

        var refs = input.Items.Select(item => item.ItemRef).ToHashSet();
        var reloaded = await source.ReloadAsync(scope, refs, ct);
        if (refs.Any(key => !reloaded.ContainsKey(key)))
            return Error(StatusCodes.Status409Conflict, "sourceChanged", "原始文本已变化或不在分析范围内。");

        var items = input.Items.Select(item => (reloaded[item.ItemRef], item.Analysis)).ToArray();
        return Results.Ok(await store.SaveAsync(scope, input.Model, items, ct));
    }

    private static bool ValidAnalysisEntry(VocAnalysisEntry? item) =>
        item is { ItemRef: not null, Analysis: { } analysis } &&
        analysis.Sentiment is ("positive" or "neutral" or "negative") &&
        analysis.Stage is ("unboxing" or "firstUse" or "earlyUse" or "inUse" or "unknown") &&
        analysis.Mentions is not null && analysis.Mentions.All(ValidMention);

    private static bool ValidMention(VocMentionInput? mention) => mention switch
    {
        { Polarity: "negative", Praise: null, Severity: "severe" or "moderate" or "minor" } =>
            ValidTagRef(mention.Part) && ValidTagRef(mention.Issue) && ValidTagRef(mention.Theme),
        { Polarity: "positive", Issue: null, Theme: null, Severity: null } =>
            ValidTagRef(mention.Part) && ValidTagRef(mention.Praise),
        _ => false
    };

    private static bool ValidTagRef(VocTagRef? tag) =>
        tag is { Id: not null, Proposal: null } or { Id: null, Proposal: not null };

    private static async Task<IResult> Report(HttpRequest request, VocSourceQueries source, VocAnalysisStore store,
        CancellationToken ct)
    {
        var input = await ReadBodyAsync<VocReportRequest>(request, ct);
        if (input?.Scope is not VocScope scope || !ValidScope(scope))
            return InvalidRequest("VOC 分析范围无效。");

        var texts = await source.ReadTextsAsync(scope, ct);
        var analyses = await store.ReadAnalysesAsync(scope, ct);
        var tags = await store.ReadTagsAsync(ct);
        var coverage = await source.ReadCoverageAsync(scope, texts, ct);
        var returnBreakdowns = await source.ReadReturnBreakdownsAsync(scope, ct);
        var amazonHealth = await source.ReadAmazonHealthAsync(scope, ct);
        return Results.Ok(VocReportBuilder.Build(scope, coverage, texts, analyses, tags, returnBreakdowns, amazonHealth));
    }

    private static bool ValidScope(VocScope scope) =>
        !string.IsNullOrWhiteSpace(scope.Market) && scope.From <= scope.To;

    private static async Task<T?> ReadBodyAsync<T>(HttpRequest request, CancellationToken ct) where T : class =>
        request.HasJsonContentType() ? await request.ReadFromJsonAsync<T>(ct) : null;

    private static IResult InvalidRequest(string reason) =>
        Error(StatusCodes.Status400BadRequest, "invalidRequest", reason);

    private static IResult Error(int status, string code, string reason) =>
        Results.Json(new { code, reason }, statusCode: status);
}
