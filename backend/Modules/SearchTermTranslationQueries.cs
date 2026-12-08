using Yfn.Workbench.Api.Infrastructure;

namespace Yfn.Workbench.Api.Modules;

// Search-term translation endpoints.
//
// POST /api/translations/lookup is a pure cache read: it never contacts a model provider and never consumes quota.
// POST /api/translations/translate fills only the missing terms through the configured OpenAI-compatible channels,
// saves the valid mappings before reporting them, and reuses the cache afterwards.
//
// Input and storage failures are non-2xx (400 for the frozen input bounds, 503 for a translation cache or private model
// settings file that is not usable); per-item failures (no enabled model, every candidate failed) stay HTTP 200 with a
// safe error code per item. No provider response body, endpoint URL or secret is ever returned or logged.
public static class SearchTermTranslationQueries
{
    public static void MapSearchTermTranslationQueries(this WebApplication app)
    {
        app.MapPost("/api/translations/lookup", Lookup);
        app.MapPost("/api/translations/translate", Translate);
    }

    public sealed record TranslationWrite(string[]? Texts);

    private static async Task<IResult> Lookup(SearchTermTranslationService service, TranslationWrite? body,
        CancellationToken ct)
    {
        var (texts, code, reason) = SearchTermTranslationService.NormalizeRequest(body?.Texts);
        if (texts is null) return BadRequest(code!, reason!);
        try
        {
            return Results.Ok(await service.LookupAsync(texts, ct));
        }
        catch (TranslationUnavailableException error) { return Unavailable(error); }
    }

    private static async Task<IResult> Translate(SearchTermTranslationService service, TranslationWrite? body,
        CancellationToken ct)
    {
        var (texts, code, reason) = SearchTermTranslationService.NormalizeRequest(body?.Texts);
        if (texts is null) return BadRequest(code!, reason!);
        try
        {
            return Results.Ok(await service.TranslateAsync(texts, ct));
        }
        catch (TranslationUnavailableException error) { return Unavailable(error); }
        // An unreadable or insecure private settings file is not an empty configuration: it must not become a silent 200.
        catch (ModelSettingsUnavailableException error) { return Unavailable(error); }
    }

    private static IResult BadRequest(string code, string reason) =>
        Results.Json(new { code, reason }, statusCode: StatusCodes.Status400BadRequest);

    private static IResult Unavailable(TranslationUnavailableException error) =>
        Results.Json(new { code = error.Code, reason = error.Reason }, statusCode: StatusCodes.Status503ServiceUnavailable);

    private static IResult Unavailable(ModelSettingsUnavailableException error) =>
        Results.Json(new { code = error.Code, reason = error.Reason }, statusCode: StatusCodes.Status503ServiceUnavailable);
}
