using Yfn.Workbench.Api.Infrastructure;

namespace Yfn.Workbench.Api.Modules;

// AI model credential settings for the translation channel and for JEV.
//
// The secrets live only in private/ai-models.json (see ModelCredentialStore). No endpoint here can read a secret back:
// every response carries the masked hint only, so neither the browser nor a proxy log ever sees the value. A missing
// file is an intentionally empty configuration and reads as 200 with empty groups; only an unreadable, insecure or
// unwritable private file is answered with 503 instead of pretending there are no credentials.
//
// Translation-group mutations are also the trigger of the translation-only synchronization: when
// `TranslationAutomation:Enabled` is true the durable revision is bumped BEFORE the file changes, the file is saved, and
// the exact current snapshot is pushed to Qinglong. A failed push does not undo the local save; the response keeps its
// frozen shape and GET /api/translations/automation reports the sync failure. When it is false (the default) every
// mutation is local-only and the sync state is notConfigured.
//
// JEV is configuration plus one explicitly triggered interactive endpoint. Its choice protocol is implemented in source
// (POST /systemone for the official TypeSafe base, POST /decisions for the Emrank relay): that is an
// IMPLEMENTATION state, not a readiness state. No Key, storage or runtime is verified by this build, the result cache
// table is a migration that must be applied by an administrator, and only the explicit "judge this page" action calls a
// provider. A JEV change never synchronizes and never touches the translation gate.
public static class ModelSettingsQueries
{
    // The implemented state. Settings copy distinguishes implementation from readiness; an older API reading `pending`
    // stays accepted by the frontend for backward compatibility.
    public const string JevStatus = "implemented";

    public static void MapModelSettingsQueries(this WebApplication app)
    {
        app.MapGet("/api/model-settings", Read);
        app.MapPost("/api/model-settings/credentials", CreateCredential);
        app.MapPut("/api/model-settings/credentials/{credentialId}", UpdateCredential);
        app.MapDelete("/api/model-settings/credentials/{credentialId}", RemoveCredential);
        app.MapPut("/api/model-settings/order", Reorder);
        app.MapPost("/api/model-settings/sync", Sync);
    }

    public sealed record CredentialWrite(string? Purpose, string? Channel, string? BaseUrl, string? Model, string? Secret,
        bool? Enabled);

    // No purpose field: a credential's purpose is immutable, an update can never move a row between groups.
    public sealed record CredentialUpdate(string? Channel, string? BaseUrl, string? Model, string? Secret, bool? Enabled);

    public sealed record OrderWrite(string? Purpose, string[]? Ids);

    // The public shape of one credential. It is a separate DTO on purpose: the secret is not part of it and can never be
    // serialized by accident, only the masked hint is exposed.
    public sealed record CredentialDto(string Id, string Purpose, string Channel, string BaseUrl, string Model,
        string SecretHint, bool Enabled, int Priority)
    {
        public static CredentialDto From(ModelCredential credential) => new(credential.Id, credential.Purpose,
            credential.Channel, credential.BaseUrl, credential.Model, credential.SecretHint, credential.Enabled,
            credential.Priority);
    }

    private static async Task<IResult> Read(ModelCredentialStore store, CancellationToken ct)
    {
        try
        {
            return Results.Ok(Response(await store.ReadAsync(ct)));
        }
        catch (ModelSettingsUnavailableException error) { return Unavailable(error); }
    }

    private static async Task<IResult> CreateCredential(ModelCredentialStore store,
        TranslationAutomationService automation, CredentialWrite? body, CancellationToken ct)
    {
        var (draft, code, reason) = ModelCredentialRules.ValidateCreate(body?.Purpose, body?.Channel, body?.BaseUrl,
            body?.Model, body?.Secret, body?.Enabled);
        if (draft is null) return BadRequest(code!, reason!);
        try
        {
            var credential = draft.Purpose == ModelCredentialStore.TranslationPurpose
                ? await automation.RunMutationAsync(inner => store.CreateAsync(draft, inner), ct)
                : await store.CreateAsync(draft, ct);
            return Results.Ok(new { credential = CredentialDto.From(credential) });
        }
        catch (ModelSettingsUnavailableException error) { return Unavailable(error); }
        catch (TranslationAutomationUnavailableException error) { return Unavailable(error); }
    }

    private static async Task<IResult> UpdateCredential(ModelCredentialStore store,
        TranslationAutomationService automation, string credentialId, CredentialUpdate? body, CancellationToken ct)
    {
        var (update, code, reason) = ModelCredentialRules.ValidateUpdate(body?.Channel, body?.BaseUrl, body?.Model,
            body?.Secret, body?.Enabled);
        if (update is null) return BadRequest(code!, reason!);
        try
        {
            var purpose = await PurposeOfAsync(store, credentialId, ct);
            if (purpose is null) return NotFound("模型凭证不存在。");
            var credential = purpose == ModelCredentialStore.TranslationPurpose
                ? await automation.RunMutationAsync(inner => store.UpdateAsync(credentialId, update, inner), ct)
                : await store.UpdateAsync(credentialId, update, ct);
            if (credential is null) return NotFound("模型凭证不存在。");
            return Results.Ok(new { credential = CredentialDto.From(credential) });
        }
        catch (ModelSettingsUnavailableException error) { return Unavailable(error); }
        catch (TranslationAutomationUnavailableException error) { return Unavailable(error); }
    }

    private static async Task<IResult> RemoveCredential(ModelCredentialStore store,
        TranslationAutomationService automation, string credentialId, CancellationToken ct)
    {
        try
        {
            // Only this credential is removed; saved translation cache rows are untouched. Removing the last translation
            // key deliberately synchronizes an EMPTY key list, which pauses the worker instead of leaving old keys behind.
            var purpose = await PurposeOfAsync(store, credentialId, ct);
            if (purpose is null) return NotFound("模型凭证不存在。");
            var removed = purpose == ModelCredentialStore.TranslationPurpose
                ? await automation.RunMutationAsync(inner => store.DeleteAsync(credentialId, inner), ct)
                : await store.DeleteAsync(credentialId, ct);
            return removed ? Results.Ok(new { removed = true }) : NotFound("模型凭证不存在。");
        }
        catch (ModelSettingsUnavailableException error) { return Unavailable(error); }
        catch (TranslationAutomationUnavailableException error) { return Unavailable(error); }
    }

    private static async Task<IResult> Reorder(ModelCredentialStore store, TranslationAutomationService automation,
        OrderWrite? body, CancellationToken ct)
    {
        var purpose = ModelCredentialRules.NormalizePurpose(body?.Purpose);
        if (purpose is null) return BadRequest("invalidPurpose", "用途只能是 translation 或 jev。");
        if (body?.Ids is null) return BadRequest("invalidIds", "必须提供该用途下现有的全部凭证 ID。");
        try
        {
            var translation = purpose == ModelCredentialStore.TranslationPurpose;
            var settings = translation
                ? await automation.RunMutationAsync(inner => store.ReorderAsync(purpose, body.Ids, inner), ct)
                : await store.ReorderAsync(purpose, body.Ids, ct);
            if (settings is null)
                return BadRequest("orderMismatch", "排序必须逐项包含该用途下现有的全部凭证 ID（含已停用），不能重复或遗漏。");
            return Results.Ok(Response(settings));
        }
        catch (ModelSettingsUnavailableException error) { return Unavailable(error); }
        catch (TranslationAutomationUnavailableException error) { return Unavailable(error); }
    }

    // Explicit synchronization of the currently saved translation settings. It changes no credential and is the repair
    // path after a failed push; the authoritative state remains GET /api/translations/automation.
    private static async Task<IResult> Sync(TranslationAutomationService automation, CancellationToken ct)
    {
        try
        {
            var outcome = await automation.SyncNowAsync(ct);
            return Results.Ok(new { synced = outcome.Synced, sync = TranslationAutomationQueries.SyncDto(outcome.State) });
        }
        catch (TranslationSyncException error)
        {
            return Results.Json(new { code = error.Code, reason = error.Reason, synced = false },
                statusCode: StatusCodes.Status502BadGateway);
        }
        catch (ModelSettingsUnavailableException error) { return Unavailable(error); }
        catch (TranslationAutomationUnavailableException error) { return Unavailable(error); }
    }

    private static async Task<string?> PurposeOfAsync(ModelCredentialStore store, string credentialId,
        CancellationToken ct)
    {
        var settings = await store.ReadAsync(ct);
        return settings.Translation.Concat(settings.Jev)
            .FirstOrDefault(item => string.Equals(item.Id, credentialId, StringComparison.Ordinal))?.Purpose;
    }

    private static object Response(ModelSettings settings) => new
    {
        translation = settings.Translation.Select(CredentialDto.From).ToArray(),
        jev = settings.Jev.Select(CredentialDto.From).ToArray(),
        jevStatus = JevStatus,
    };

    private static IResult BadRequest(string code, string reason) =>
        Results.Json(new { code, reason }, statusCode: StatusCodes.Status400BadRequest);

    private static IResult NotFound(string reason) =>
        Results.Json(new { code = "credentialNotFound", reason }, statusCode: StatusCodes.Status404NotFound);

    private static IResult Unavailable(ModelSettingsUnavailableException error) =>
        Results.Json(new { code = error.Code, reason = error.Reason }, statusCode: StatusCodes.Status503ServiceUnavailable);

    private static IResult Unavailable(TranslationAutomationUnavailableException error) =>
        Results.Json(new { code = error.Code, reason = error.Reason }, statusCode: StatusCodes.Status503ServiceUnavailable);
}
