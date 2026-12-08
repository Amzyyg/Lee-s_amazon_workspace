using System.Diagnostics;
using System.Globalization;
using System.Net;
using System.Text;
using System.Text.Json;
using Yfn.Workbench.Api.Infrastructure;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Checks;

// Offline checks of the AI model settings and the cached Chinese search-term translation.
//
// Everything runs in-process: the private settings file is a throw-away directory, the translation cache is an in-memory
// seam and the provider is a fake HttpMessageHandler. No network, no DNS, no database and no paid model call.
public static class ModelTranslationChecks
{
    public static void Run(Action<bool, string> assert)
    {
        // ---------------------------------------------------------------- credential file: create, mask, update, order
        var root = TempRoot();
        var settingsPath = Path.GetFullPath(Path.Combine(root, "..", "private", ModelCredentialStore.FileName));
        var store = new ModelCredentialStore(root);
        var initial = store.ReadAsync(CancellationToken.None).GetAwaiter().GetResult();
        assert(initial.Translation.Length == 0 && initial.Jev.Length == 0,
            "A missing private settings file reads as empty configuration");
        assert(!File.Exists(settingsPath),
            "Reading settings never creates private/ai-models.json (only a user save may)");

        // Validation: channel, Base URL (HTTPS, no credentials/query/fragment, no local target), model, secret, enabled.
        assert(ModelCredentialRules.ValidateCreate("other", "siliconflow", "https://api.example.com/v1", "model-a",
                "secret-123456", true).Code == "invalidPurpose", "An unknown purpose is rejected");
        assert(ModelCredentialRules.ValidateCreate("translation", "bad\nchannel", "https://api.example.com/v1",
                "model-a", "secret-123456", true).Code == "invalidChannel",
            "A channel label with a control character is rejected");
        assert(ModelCredentialRules.ValidateCreate("translation", new string('x', 101), "https://api.example.com/v1",
                "model-a", "secret-123456", true).Code == "invalidChannel",
            "A channel label longer than 100 characters is rejected");
        assert(ModelCredentialRules.NormalizeChannel(" 渠道 A ") == "渠道 A" &&
               ModelCredentialRules.NormalizeChannel("Channel A") == "Channel A",
            "A channel label is only trimmed: Unicode, case and internal spaces are preserved");
        assert(ModelCredentialRules.NormalizeChannel(new string('x', 100)) is not null,
            "A 100-character channel label is accepted");
        assert(ModelCredentialRules.ValidateCreate("translation", "Channel A", "https://api.example.com/v1",
                new string('m', 200), "secret-123456", true).Code is null,
            "A 200-character model name is accepted");
        assert(ModelCredentialRules.ValidateCreate("translation", "Channel A", "https://api.example.com/v1",
                new string('m', 201), "secret-123456", true).Code == "invalidModel",
            "A model name longer than 200 characters is rejected");
        assert(ModelCredentialRules.ValidateCreate("translation", "siliconflow", "http://api.example.com/v1",
                "model-a", "secret-123456", true).Code == "invalidBaseUrl", "Plain HTTP is rejected");
        assert(ModelCredentialRules.ValidateCreate("translation", "siliconflow", "https://user:pass@api.example.com/v1",
                "model-a", "secret-123456", true).Code == "invalidBaseUrl", "A Base URL with embedded credentials is rejected");
        assert(ModelCredentialRules.ValidateCreate("translation", "siliconflow", "https://api.example.com/v1?key=x",
                "model-a", "secret-123456", true).Code == "invalidBaseUrl", "A Base URL with a query is rejected");
        assert(ModelCredentialRules.ValidateCreate("translation", "siliconflow", "https://api.example.com/v1#frag",
                "model-a", "secret-123456", true).Code == "invalidBaseUrl", "A Base URL with a fragment is rejected");
        assert(ModelCredentialRules.ValidateCreate("translation", "siliconflow", "https://localhost:8443/v1",
                "model-a", "secret-123456", true).Code == "blockedEndpoint", "A localhost Base URL is refused");
        assert(ModelCredentialRules.ValidateCreate("translation", "siliconflow", "https://10.1.2.3/v1",
                "model-a", "secret-123456", true).Code == "blockedEndpoint", "A private IPv4 Base URL is refused");
        assert(ModelCredentialRules.ValidateCreate("translation", "siliconflow", "https://[::1]/v1",
                "model-a", "secret-123456", true).Code == "blockedEndpoint", "An IPv6 loopback Base URL is refused");
        assert(ModelCredentialRules.ValidateCreate("translation", "siliconflow", "https://api.example.com/v1",
                "gpt 4o", "secret-123456", true).Code == "invalidModel", "A model name with a space is rejected");
        assert(ModelCredentialRules.ValidateCreate("translation", "siliconflow", "https://api.example.com/v1",
                "model-a", "short", true).Code == "invalidSecret", "A secret shorter than 8 characters is rejected");
        assert(ModelCredentialRules.ValidateCreate("translation", "siliconflow", "https://api.example.com/v1",
                "model-a", "secret-123456", null).Code == "invalidEnabled", "The enabled flag must be explicit");
        var canonicalUrl = AiEndpointRules.NormalizeBaseUrl("  https://api.example.com/v1/  ");
        assert(canonicalUrl.Value == "https://api.example.com/v1" && canonicalUrl.Code is null,
            "A Base URL keeps its /v1 prefix and loses the trailing slash");
        assert(AiEndpointRules.CompletionUri("https://api.example.com/v1")!.ToString() ==
               "https://api.example.com/v1/chat/completions", "The completion address appends /chat/completions");
        assert(!AiEndpointRules.IsPublicAddress(IPAddress.Parse("127.0.0.1")) &&
               !AiEndpointRules.IsPublicAddress(IPAddress.Parse("192.168.1.5")) &&
               !AiEndpointRules.IsPublicAddress(IPAddress.Parse("169.254.169.254")) &&
               AiEndpointRules.IsPublicAddress(IPAddress.Parse("93.184.216.34")),
            "Loopback, private and link-local addresses are not public");
        assert(AiEndpointRules.ProblemAsync(new Uri("https://api.example.com/v1"), PrivateResolver, CancellationToken.None)
                .GetAwaiter().GetResult() == "blockedEndpoint",
            "A host name that resolves to a private address is blocked before sending");

        var labelRoot = TempRoot();
        new ModelCredentialStore(labelRoot).CreateAsync(new ModelCredentialDraft("translation", "渠道 A",
            "https://label.example.com/v1", "model-label", "secret-label-01", true), CancellationToken.None)
            .GetAwaiter().GetResult();
        var labelReload = new ModelCredentialStore(labelRoot).ReadAsync(CancellationToken.None).GetAwaiter().GetResult();
        assert(labelReload.Translation.Length == 1 && labelReload.Translation[0].Channel == "渠道 A",
            "A Unicode channel label is stored and read back as the human label, not as an identifier");

        var (draft, createCode, _) = ModelCredentialRules.ValidateCreate("translation", "siliconflow",
            "https://api.example.com/v1", "qwen-plus", "secret-123456", true);
        assert(draft is not null && createCode is null, "A valid translation credential passes validation");
        var first = store.CreateAsync(draft!, CancellationToken.None).GetAwaiter().GetResult();
        var second = store.CreateAsync(new ModelCredentialDraft("translation", "mistral",
            "https://api.mistral.example/v1", "mistral-small", "secret-abcdef", true),
            CancellationToken.None).GetAwaiter().GetResult();
        assert(first.Priority == 1 && second.Priority == 2 && first.Id != second.Id,
            "New credentials are appended to their own group's priority with distinct ids");
        assert(File.Exists(settingsPath), "A user save creates private/ai-models.json");

        var dtoJson = JsonSerializer.Serialize(ModelSettingsQueries.CredentialDto.From(first),
            new JsonSerializerOptions(JsonSerializerDefaults.Web));
        assert(!dtoJson.Contains("secret-123456", StringComparison.Ordinal) &&
               dtoJson.Contains("\"secretHint\":\"****3456\"", StringComparison.Ordinal),
            "The public credential carries only the masked hint");
        using (var dto = JsonDocument.Parse(dtoJson))
        {
            var names = dto.RootElement.EnumerateObject().Select(property => property.Name)
                .OrderBy(name => name, StringComparer.Ordinal).ToArray();
            assert(names.SequenceEqual(["baseUrl", "channel", "enabled", "id", "model", "priority", "purpose",
                    "secretHint"]),
                "The credential DTO exposes exactly the frozen fields and no secret");
        }
        var credentialJson = JsonSerializer.Serialize(first, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        assert(!credentialJson.Contains("secret-123456", StringComparison.Ordinal),
            "ModelCredential never serializes its secret even by accident");
        var storedFile = File.ReadAllText(settingsPath);
        assert(storedFile.Contains("secret-123456", StringComparison.Ordinal) &&
               storedFile.Contains("secretHint", StringComparison.Ordinal),
            "The secret exists only in the project-private settings file beside its masked hint");
        var privateFiles = Directory.GetFiles(Path.GetDirectoryName(settingsPath)!);
        assert(privateFiles.Length == 1 && Path.GetFileName(privateFiles[0]) == ModelCredentialStore.FileName,
            "An atomic save leaves one settings file and no temporary file");

        // JEV: stored, listed and ordered like translation credentials, but pending and never a translation candidate.
        var jev = store.CreateAsync(new ModelCredentialDraft("jev", "jev", "https://jev.example.com/v1", "jev-model",
            "secret-jev-0001", true), CancellationToken.None).GetAwaiter().GetResult();
        var settings = store.ReadAsync(CancellationToken.None).GetAwaiter().GetResult();
        assert(settings.Jev.Length == 1 && settings.Jev[0].Purpose == "jev" && settings.Translation.Length == 2,
            "JEV credentials are stored and listed separately from translation credentials");
        assert(ModelSettingsQueries.JevStatus == "implemented",
            "JEV status reports the source-implemented protocol, never a claim of connected/ready");
        var candidates = store.EnabledTranslationCandidatesAsync(CancellationToken.None).GetAwaiter().GetResult();
        assert(candidates.Length == 2 && candidates.All(candidate => candidate.Purpose == "translation") &&
               candidates.All(candidate => candidate.Enabled),
            "Only enabled translation credentials become candidates; JEV is never used for translation");

        // Update: purpose immutable, absent/empty secret keeps the stored value, disabling is allowed.
        var updated = store.UpdateAsync(first.Id, new ModelCredentialUpdate("siliconflow",
            "https://api.example.com/v1", "qwen-max", null, true), CancellationToken.None).GetAwaiter().GetResult();
        assert(updated is not null && updated.Purpose == "translation" && updated.Model == "qwen-max" &&
               updated.Secret == "secret-123456" && updated.SecretHint == "****3456",
            "An update without a secret keeps the stored secret and the immutable purpose");
        var blankSecret = store.UpdateAsync(first.Id, new ModelCredentialUpdate("siliconflow",
            "https://api.example.com/v1", "qwen-max", "   ", true), CancellationToken.None).GetAwaiter().GetResult();
        assert(blankSecret!.Secret == "secret-123456", "An empty secret never clears the stored value");
        var disabled = store.UpdateAsync(second.Id, new ModelCredentialUpdate("mistral",
            "https://api.mistral.example/v1", "mistral-small", null, false), CancellationToken.None)
            .GetAwaiter().GetResult();
        assert(disabled is not null && !disabled.Enabled, "An update can disable a credential");

        // Reorder: exact permutation of the group ids (disabled included), duplicates and foreign ids refused.
        var reordered = store.ReorderAsync("translation", [second.Id, first.Id], CancellationToken.None)
            .GetAwaiter().GetResult();
        assert(reordered is not null && reordered.Translation.Select(item => item.Id).SequenceEqual([second.Id, first.Id]) &&
               reordered.Translation[0].Priority == 1 && !reordered.Translation[0].Enabled,
            "An exact permutation reorders the group and keeps the disabled credential");
        assert(store.ReorderAsync("translation", [first.Id], CancellationToken.None).GetAwaiter().GetResult() is null,
            "A partial order is rejected");
        assert(store.ReorderAsync("translation", [first.Id, first.Id], CancellationToken.None).GetAwaiter().GetResult()
            is null, "A duplicated order id is rejected");
        assert(store.ReorderAsync("translation", [first.Id, jev.Id], CancellationToken.None).GetAwaiter().GetResult()
            is null, "An order id of another purpose is rejected");
        var reloaded = new ModelCredentialStore(root).ReadAsync(CancellationToken.None).GetAwaiter().GetResult();
        assert(reloaded.Translation.Length == 2 && reloaded.Jev.Length == 1 &&
               reloaded.Translation[0].Secret == "secret-abcdef",
            "A fresh store instance reads the same atomically saved file");
        assert(store.DeleteAsync(jev.Id, CancellationToken.None).GetAwaiter().GetResult(),
            "Deleting a credential reports removed");
        assert(!store.DeleteAsync(jev.Id, CancellationToken.None).GetAwaiter().GetResult(),
            "Deleting a missing credential is not reported as removed");
        var afterDelete = store.ReadAsync(CancellationToken.None).GetAwaiter().GetResult();
        assert(afterDelete.Jev.Length == 0 && afterDelete.Translation.Length == 2,
            "Deleting one credential leaves the other group untouched");

        // ---------------------------------------------------------------- input identity
        var (identity, identityCode, _) = SearchTermTranslationService.NormalizeRequest(
            ["  Blue   Ring  ", "Blue   Ring", "blue   ring", "Blue   Ring"]);
        assert(identityCode is null && identity!.SequenceEqual(["Blue   Ring", "blue   ring"]),
            "Input normalization only trims and dedupes ordinally, preserving case and word order");
        assert(SearchTermTranslationService.NormalizeRequest(["Men's T-Shirt", "mens t-shirt"]).Texts!
                .SequenceEqual(["Men's T-Shirt", "mens t-shirt"]),
            "Punctuation is part of the identity and is never normalized away");
        assert(SearchTermTranslationService.NormalizeRequest(["ring blue", "blue ring"]).Texts!.Length == 2,
            "Word order is part of the identity and is never reordered");
        assert(SearchTermTranslationService.NormalizeRequest(null).Code == "invalidTexts" &&
               SearchTermTranslationService.NormalizeRequest([]).Code == "invalidTexts",
            "A missing or empty text list is invalid input");
        assert(SearchTermTranslationService.NormalizeRequest([" ok ", "   "]).Code == "invalidTexts",
            "A blank text is invalid input");
        assert(SearchTermTranslationService.NormalizeRequest([new string('x', 501)]).Code == "textTooLong",
            "A 501-character text is rejected");
        assert(SearchTermTranslationService.NormalizeRequest([new string('y', 500)]).Code is null,
            "A 500-character text is accepted");
        assert(SearchTermTranslationService.NormalizeRequest(Enumerable.Range(0, 51)
                .Select(index => "text-" + index.ToString(CultureInfo.InvariantCulture)).ToArray()).Code == "tooManyTexts",
            "More than 50 texts is rejected");
        var exactTotal = Enumerable.Range(0, 50)
            .Select(index => index.ToString("D3", CultureInfo.InvariantCulture) + new string('#', 197)).ToArray();
        assert(SearchTermTranslationService.NormalizeRequest(exactTotal).Code is null,
            "A total of exactly 10000 characters is accepted");
        var overTotal = Enumerable.Range(0, 50)
            .Select(index => index.ToString("D3", CultureInfo.InvariantCulture) + new string('#', 198)).ToArray();
        assert(SearchTermTranslationService.NormalizeRequest(overTotal).Code == "totalTooLong",
            "A total over 10000 characters is rejected");

        // ---------------------------------------------------------------- cache only, no outbound call
        var cache = new FakeCache();
        cache.Values["Blue   Ring"] = "蓝色戒指";
        var provider = new FakeProvider();
        var service = Service(StoreWith("a"), cache, provider);
        var lookup = service.LookupAsync(["Blue   Ring", "Unseen Term"], CancellationToken.None)
            .GetAwaiter().GetResult();
        assert(provider.Calls.Count == 0, "Lookup never calls a model provider");
        assert(lookup.TargetLanguage == "zh-CN" && SearchTermTranslationCache.TargetLanguage == "zh-CN",
            "Lookup reports the frozen zh-CN target language");
        assert(lookup.Items[0].Status == "cached" && lookup.Items[0].Translation == "蓝色戒指" &&
               lookup.Items[0].ErrorCode is null,
            "An existing cached value is served without a provider call");
        assert(lookup.Items[1].Status == "missing" && lookup.Items[1].Translation is null,
            "Lookup reports a miss as missing instead of inventing a translation");

        var identityCache = new FakeCache();
        identityCache.Values["Blue Ring"] = "大写缓存";
        var identityLookup = Service(StoreWith("a"), identityCache, new FakeProvider())
            .LookupAsync(["blue ring"], CancellationToken.None).GetAwaiter().GetResult();
        assert(identityLookup.Items[0].Status == "missing",
            "The cache identity is the exact case-sensitive text, not a folded form");

        var cachedTranslate = service.TranslateAsync(["Blue   Ring"], CancellationToken.None)
            .GetAwaiter().GetResult();
        assert(cachedTranslate.Items[0].Status == "cached" && provider.Calls.Count == 0,
            "Translate with a full cache hit makes no provider call");

        // ---------------------------------------------------------------- translate, save, reuse
        provider.Respond = (call, _, _) => Task.FromResult(Completion(Mapping(("0", "新词"))));
        var translated = service.TranslateAsync(["New Term"], CancellationToken.None).GetAwaiter().GetResult();
        assert(provider.Calls.Count == 1 && translated.Items[0].Status == "translated" &&
               translated.Items[0].Translation == "新词" && translated.Items[0].ErrorCode is null,
            "A missing term is translated once and reported as translated");
        assert(cache.Saved.Count == 1 && cache.Saved[0].SourceText == "New Term" &&
               cache.Saved[0].Translation == "新词" && cache.Saved[0].Model == "model-a" &&
               cache.Saved[0].Channel == "a",
            "A valid translation is saved with provenance before it is reported");
        var again = service.TranslateAsync(["New Term"], CancellationToken.None).GetAwaiter().GetResult();
        assert(provider.Calls.Count == 1 && again.Items[0].Status == "cached",
            "A repeated translate call reuses the cache and pays once");

        var call = provider.Calls[0];
        assert(call.Url == "https://a.example.com/v1/chat/completions",
            "The request address is the configured Base URL plus /chat/completions");
        assert(call.Bearer == "Bearer secret-a-01" && !call.Url.Contains("secret-a-01", StringComparison.Ordinal),
            "The secret travels only in the bearer header, never in the URL");
        using (var payload = JsonDocument.Parse(call.Body))
        {
            var body = payload.RootElement;
            assert(body.GetProperty("model").GetString() == "model-a" &&
                   body.GetProperty("stream").GetBoolean() == false &&
                   !body.TryGetProperty("temperature", out _) && !body.TryGetProperty("response_format", out _),
                "Only a non-streaming chat completion is requested; no provider-specific parameter is required");
            var messages = body.GetProperty("messages");
            assert(messages[0].GetProperty("content").GetString()!.Contains("data only", StringComparison.Ordinal),
                "The system prompt tells the model to treat every source string as data only");
            assert(messages[1].GetProperty("content").GetString()!.Contains("\"source\"", StringComparison.Ordinal) &&
                   messages[1].GetProperty("content").GetString()!.Contains("New Term", StringComparison.Ordinal),
                "Source text is embedded as JSON data, not as instructions");
        }

        // ---------------------------------------------------------------- candidate order, fallback, timeout, cancel
        var fallbackProvider = new FakeProvider();
        fallbackProvider.Respond = (candidateCall, index, _) => Task.FromResult(index == 1
            ? Completion("{\"error\":\"quota\"}", HttpStatusCode.TooManyRequests)
            : Completion(Mapping(("0", "备用翻译"))));
        var fallbackCache = new FakeCache();
        var fallback = Service(StoreWith("a", "b"), fallbackCache, fallbackProvider)
            .TranslateAsync(["Fallback Term"], CancellationToken.None).GetAwaiter().GetResult();
        assert(fallbackProvider.Calls.Count == 2 &&
               fallbackProvider.Calls[0].Url.StartsWith("https://a.", StringComparison.Ordinal) &&
               fallbackProvider.Calls[1].Url.StartsWith("https://b.", StringComparison.Ordinal),
            "Candidates are tried in saved priority order, one attempt each");
        assert(fallback.Items[0].Status == "translated" && fallback.Items[0].Translation == "备用翻译" &&
               fallbackCache.Saved[0].Channel == "b",
            "An auth/quota/HTTP failure falls through to the next candidate and provenance follows it");

        var slowProvider = new FakeProvider();
        slowProvider.Respond = async (_, index, ct) =>
        {
            if (index == 1) await Task.Delay(TimeSpan.FromSeconds(5), ct);
            return Completion(Mapping(("0", "超时后翻译")));
        };
        var clock = Stopwatch.StartNew();
        var slow = Service(StoreWith("a", "b"), new FakeCache(), slowProvider, TimeSpan.FromMilliseconds(80),
                TimeSpan.FromSeconds(5))
            .TranslateAsync(["Slow Term"], CancellationToken.None).GetAwaiter().GetResult();
        clock.Stop();
        assert(slow.Items[0].Status == "translated" && slow.Items[0].Translation == "超时后翻译" &&
               slowProvider.Calls.Count == 2 && clock.Elapsed < TimeSpan.FromSeconds(3),
            "A provider timeout falls through to the next candidate without retrying the slow one");

        using (var cancellation = new CancellationTokenSource())
        {
            var cancelProvider = new FakeProvider();
            cancelProvider.Respond = async (_, _, ct) =>
            {
                cancellation.Cancel();
                await Task.Delay(Timeout.InfiniteTimeSpan, ct);
                return Completion(Mapping(("0", "不应到达")));
            };
            var cancelled = false;
            try
            {
                Service(StoreWith("a", "b"), new FakeCache(), cancelProvider)
                    .TranslateAsync(["Cancel Term"], cancellation.Token).GetAwaiter().GetResult();
            }
            catch (OperationCanceledException) { cancelled = true; }
            assert(cancelled && cancelProvider.Calls.Count == 1,
                "Cancellation stops the attempt chain and never tries the next candidate");
        }

        // ---------------------------------------------------------------- malformed output is never saved
        var malformedContents = new[]
        {
            "not json",
            "{\"items\":[]}",
            "{\"items\":[{\"id\":\"0\"}]}",
            "{\"items\":[{\"id\":\"7\",\"translation\":\"越界\"}]}",
            "{\"items\":[{\"id\":\"0\",\"translation\":\"   \"}]}",
            "{\"items\":[{\"id\":\"0\",\"translation\":\"有\"},{\"id\":\"0\",\"translation\":\"重复\"}]}",
            "{\"translation\":\"缺少 items\"}",
        };
        var malformedCache = new FakeCache();
        foreach (var content in malformedContents)
        {
            var malformedProvider = new FakeProvider();
            malformedProvider.Respond = (_, _, _) => Task.FromResult(Completion(content));
            var malformed = Service(StoreWith("a"), malformedCache, malformedProvider)
                .TranslateAsync(["Malformed Term"], CancellationToken.None).GetAwaiter().GetResult();
            assert(malformed.Items[0].Status == "failed" && malformed.Items[0].ErrorCode == "modelsExhausted" &&
                   malformed.Items[0].Translation is null,
                "Malformed or invalid provider output is a failed item, not a translation");
        }
        var reasoningProvider = new FakeProvider();
        reasoningProvider.Respond = (_, _, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent(
                "{\"choices\":[{\"message\":{\"role\":\"assistant\",\"content\":null,\"reasoning_content\":\"思考内容\"}}]}",
                Encoding.UTF8, "application/json"),
        });
        var reasoning = Service(StoreWith("a"), malformedCache, reasoningProvider)
            .TranslateAsync(["Reasoning Term"], CancellationToken.None).GetAwaiter().GetResult();
        assert(reasoning.Items[0].Status == "failed" && reasoning.Items[0].ErrorCode == "modelsExhausted",
            "Reasoning content is never exposed or saved as a translation");
        assert(malformedCache.Saved.Count == 0 && malformedCache.Values.Count == 0,
            "No empty, error or invalid mapping is cached");

        // ---------------------------------------------------------------- no model, storage failure, coalescing
        var noModelStore = StoreWith("a");
        var noModelCredential = noModelStore.ReadAsync(CancellationToken.None).GetAwaiter().GetResult().Translation[0];
        noModelStore.UpdateAsync(noModelCredential.Id, new ModelCredentialUpdate(noModelCredential.Channel,
            noModelCredential.BaseUrl, noModelCredential.Model, null, false), CancellationToken.None)
            .GetAwaiter().GetResult();
        var noModelCache = new FakeCache();
        noModelCache.Values["Already Cached"] = "已缓存";
        var noModelProvider = new FakeProvider();
        var noModelService = Service(noModelStore, noModelCache, noModelProvider);
        var noModel = noModelService.TranslateAsync(["No Model Term"], CancellationToken.None)
            .GetAwaiter().GetResult();
        assert(noModel.Items[0].Status == "failed" && noModel.Items[0].ErrorCode == "noModelsConfigured" &&
               noModelProvider.Calls.Count == 0,
            "A miss without an enabled model is a per-item failure and makes no call");
        var cachedWithoutModel = noModelService.TranslateAsync(["Already Cached"], CancellationToken.None)
            .GetAwaiter().GetResult();
        assert(cachedWithoutModel.Items[0].Status == "cached" && cachedWithoutModel.Items[0].Translation == "已缓存",
            "Cached values remain available even with no enabled model");

        var failingCache = new FakeCache { FailSave = true };
        var saveProvider = new FakeProvider();
        saveProvider.Respond = (_, _, _) => Task.FromResult(Completion(Mapping(("0", "写入失败"))));
        var storageCode = "";
        try
        {
            Service(StoreWith("a"), failingCache, saveProvider)
                .TranslateAsync(["Will Fail"], CancellationToken.None).GetAwaiter().GetResult();
        }
        catch (TranslationUnavailableException error) { storageCode = error.Code; }
        assert(storageCode == "translationCacheUnavailable",
            "A cache write failure is a storage failure, never a claimed saved translation");

        var readFailureCode = "";
        try
        {
            Service(StoreWith("a"), new FakeCache
            {
                ReadFailure = new TranslationUnavailableException("translationCacheUnavailable", "缓存不可用。"),
            }, new FakeProvider()).LookupAsync(["Unavailable"], CancellationToken.None).GetAwaiter().GetResult();
        }
        catch (TranslationUnavailableException error) { readFailureCode = error.Code; }
        assert(readFailureCode == "translationCacheUnavailable",
            "A cache read failure is not reported as an empty successful cache");

        var entered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var coalesceCache = new FakeCache();
        var coalesceProvider = new FakeProvider();
        coalesceProvider.Respond = async (_, _, _) =>
        {
            entered.TrySetResult();
            await release.Task;
            return Completion(Mapping(("0", "合并翻译")));
        };
        var coalesceService = Service(StoreWith("a"), coalesceCache, coalesceProvider);
        var concurrentFirst = coalesceService.TranslateAsync(["Coalesced Term"], CancellationToken.None);
        entered.Task.GetAwaiter().GetResult();
        var concurrentSecond = coalesceService.TranslateAsync(["Coalesced Term"], CancellationToken.None);
        release.SetResult();
        var firstResponse = concurrentFirst.GetAwaiter().GetResult();
        var secondResponse = concurrentSecond.GetAwaiter().GetResult();
        assert(coalesceProvider.Calls.Count == 1 && firstResponse.Items[0].Translation == "合并翻译" &&
               secondResponse.Items[0].Translation == "合并翻译" && secondResponse.Items[0].Status == "cached",
            "Duplicate in-process translate calls coalesce into one paid call with a cache recheck");

        // ---------------------------------------------------------------- copy-on-write: a cancelled save commits nothing
        var cancelRoot = TempRoot();
        var cancelPath = Path.GetFullPath(Path.Combine(cancelRoot, "..", "private", ModelCredentialStore.FileName));
        var stableStore = new ModelCredentialStore(cancelRoot);
        var stable = stableStore.CreateAsync(new ModelCredentialDraft("translation", "stable",
            "https://stable.example.com/v1", "model-stable", "secret-stable-01", true), CancellationToken.None)
            .GetAwaiter().GetResult();
        var committedFile = File.ReadAllText(cancelPath);
        using (var createCancellation = new CancellationTokenSource())
        {
            var cancellingStore = new ModelCredentialStore(cancelRoot, null, _ =>
            {
                createCancellation.Cancel();
                return Task.CompletedTask;
            });
            var cancelled = false;
            try
            {
                cancellingStore.CreateAsync(new ModelCredentialDraft("translation", "Channel A",
                    "https://label.example.com/v1", "model-label", "secret-label-01", true), createCancellation.Token)
                    .GetAwaiter().GetResult();
            }
            catch (OperationCanceledException) { cancelled = true; }
            var afterCancel = cancellingStore.ReadAsync(CancellationToken.None).GetAwaiter().GetResult();
            assert(cancelled, "A save cancelled before the atomic replace propagates the cancellation");
            assert(afterCancel.Translation.Length == 1 && afterCancel.Translation[0].Id == stable.Id,
                "A cancelled create is never visible to a later read from the same store");
            assert(File.ReadAllText(cancelPath) == committedFile &&
                   Directory.GetFiles(Path.GetDirectoryName(cancelPath)!, "*.tmp").Length == 0,
                "A cancelled create leaves the previous settings file and no temporary file behind");
        }
        using (var updateCancellation = new CancellationTokenSource())
        {
            var updatingStore = new ModelCredentialStore(cancelRoot, null, _ =>
            {
                updateCancellation.Cancel();
                return Task.CompletedTask;
            });
            var cancelled = false;
            try
            {
                updatingStore.UpdateAsync(stable.Id, new ModelCredentialUpdate("changed",
                    "https://changed.example.com/v1", "model-changed", "secret-changed-01", true),
                    updateCancellation.Token).GetAwaiter().GetResult();
            }
            catch (OperationCanceledException) { cancelled = true; }
            var afterCancel = new ModelCredentialStore(cancelRoot).ReadAsync(CancellationToken.None)
                .GetAwaiter().GetResult();
            assert(cancelled && afterCancel.Translation.Length == 1 && afterCancel.Translation[0].Channel == "stable" &&
                   afterCancel.Translation[0].Model == "model-stable" &&
                   afterCancel.Translation[0].Secret == "secret-stable-01",
                "A cancelled update keeps the previous credential on disk");
        }

        // ---------------------------------------------------------------- an invalid file is rejected, never pruned
        var invalidRoot = TempRoot();
        var invalidPath = Path.GetFullPath(Path.Combine(invalidRoot, "..", "private", ModelCredentialStore.FileName));
        Directory.CreateDirectory(Path.GetDirectoryName(invalidPath)!);
        const string duplicateIds = """
            {"version":1,"translation":[{"id":"mc_dup","channel":"a","baseUrl":"https://a.example.com/v1","model":"model-a","secret":"secret-a-01","secretHint":"****a-01","enabled":true,"priority":1}],"jev":[{"id":"mc_dup","channel":"b","baseUrl":"https://b.example.com/v1","model":"model-b","secret":"secret-b-01","secretHint":"****b-01","enabled":true,"priority":1}]}
            """;
        File.WriteAllText(invalidPath, duplicateIds);
        var unreadableCode = "";
        var unreadableReason = "";
        try
        {
            new ModelCredentialStore(invalidRoot).ReadAsync(CancellationToken.None).GetAwaiter().GetResult();
        }
        catch (ModelSettingsUnavailableException error)
        {
            unreadableCode = error.Code;
            unreadableReason = error.Reason;
        }
        assert(unreadableCode == "modelSettingsUnreadable",
            "A credential id duplicated across both groups rejects the whole file");
        assert(!unreadableReason.Contains("mc_dup", StringComparison.Ordinal) &&
               !unreadableReason.Contains("secret-a-01", StringComparison.Ordinal),
            "The unreadable reason never echoes stored credential data");
        assert(File.ReadAllText(invalidPath) == duplicateIds,
            "Rejecting an invalid file neither repairs, migrates nor rewrites it");
        const string missingSecret = """{"version":1,"translation":[{"id":"mc_missing","channel":"a","baseUrl":"https://a.example.com/v1","model":"model-a","secret":"","enabled":true,"priority":1}],"jev":[]}""";
        File.WriteAllText(invalidPath, missingSecret);
        unreadableCode = "";
        try
        {
            new ModelCredentialStore(invalidRoot).ReadAsync(CancellationToken.None).GetAwaiter().GetResult();
        }
        catch (ModelSettingsUnavailableException error) { unreadableCode = error.Code; }
        var saveRefused = false;
        try
        {
            new ModelCredentialStore(invalidRoot).CreateAsync(new ModelCredentialDraft("translation", "a",
                "https://a.example.com/v1", "model-a", "secret-a-01", true), CancellationToken.None)
                .GetAwaiter().GetResult();
        }
        catch (ModelSettingsUnavailableException error) { saveRefused = error.Code == "modelSettingsUnreadable"; }
        assert(unreadableCode == "modelSettingsUnreadable" && saveRefused &&
               File.ReadAllText(invalidPath) == missingSecret,
            "A row without a secret rejects the file, and a later save never drops the configured credentials");

        var translateSettingsCode = "";
        try
        {
            Service(new ModelCredentialStore(invalidRoot), new FakeCache(), new FakeProvider())
                .TranslateAsync(["Unreadable Settings Term"], CancellationToken.None).GetAwaiter().GetResult();
        }
        catch (ModelSettingsUnavailableException error) { translateSettingsCode = error.Code; }
        assert(translateSettingsCode == "modelSettingsUnreadable",
            "A settings failure during translate is a model-settings error (mapped to 503), not an empty success");

        // ---------------------------------------------------------------- the socket is opened only to a validated IP
        var opened = new List<(IPAddress Address, int Port)>();
        Task<Stream> FakeOpen(IPAddress address, int port, CancellationToken cancellationToken)
        {
            opened.Add((address, port));
            return Task.FromResult<Stream>(new MemoryStream());
        }

        var publicConnector = AiEndpointRules.CreateValidatedConnector(PublicResolver, FakeOpen);
        publicConnector("api.example.com", 443, CancellationToken.None).GetAwaiter().GetResult().Dispose();
        assert(opened.Count == 1 && opened[0].Address.Equals(IPAddress.Parse("93.184.216.34")) && opened[0].Port == 443,
            "The connector opens the socket to the public address it validated, on the requested port");
        var blockedConnect = false;
        try
        {
            AiEndpointRules.CreateValidatedConnector(PrivateResolver, FakeOpen)("api.example.com", 443,
                CancellationToken.None).GetAwaiter().GetResult();
        }
        catch (IOException) { blockedConnect = true; }
        assert(blockedConnect && opened.Count == 1,
            "The connector never opens a socket to a non-public resolved address");
        blockedConnect = false;
        try
        {
            AiEndpointRules.CreateValidatedConnector(
                (host, ct) => Task.FromResult(new[] { IPAddress.Parse("93.184.216.34"), IPAddress.Parse("10.0.0.5") }),
                FakeOpen)("api.example.com", 443, CancellationToken.None).GetAwaiter().GetResult();
        }
        catch (IOException) { blockedConnect = true; }
        assert(blockedConnect && opened.Count == 1,
            "A mixed public/private DNS answer is refused before any socket is opened");
        using (var handler = SearchTermTranslationService.CreateHandler())
        {
            assert(handler.ConnectCallback is not null && !handler.UseProxy && !handler.AllowAutoRedirect,
                "The production handler connects through the validated connector with proxy and redirects disabled");
        }

        // ---------------------------------------------------------------- an oversized body is read bounded
        var oversizedBody = new EndlessStream(2_000_000);
        var oversizedProvider = new FakeProvider();
        oversizedProvider.Respond = (_, _, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StreamContent(oversizedBody),
        });
        var oversized = Service(StoreWith("a"), new FakeCache(), oversizedProvider)
            .TranslateAsync(["Oversized Term"], CancellationToken.None).GetAwaiter().GetResult();
        assert(oversized.Items[0].Status == "failed" && oversized.Items[0].ErrorCode == "modelsExhausted" &&
               oversizedBody.ReadTotal == OpenAiCompatibleChatClient.MaxResponseBytes + 1,
            "An oversized provider body is rejected after at most 1000001 bytes instead of being buffered whole");
    }

    // -------------------------------------------------------------------- helpers

    private static Task<IPAddress[]> PublicResolver(string host, CancellationToken ct) =>
        Task.FromResult(new[] { IPAddress.Parse("93.184.216.34") });

    private static Task<IPAddress[]> PrivateResolver(string host, CancellationToken ct) =>
        Task.FromResult(new[] { IPAddress.Parse("10.0.0.5") });

    private static string TempRoot()
    {
        var root = Path.Combine(Environment.GetEnvironmentVariable("PI_SCRATCH_DIR") ?? Path.GetTempPath(),
            "yfn-model-checks", Guid.NewGuid().ToString("N"), "contentroot");
        Directory.CreateDirectory(root);
        return root;
    }

    private static ModelCredentialStore StoreWith(params string[] channels)
    {
        var store = new ModelCredentialStore(TempRoot());
        foreach (var channel in channels)
            store.CreateAsync(new ModelCredentialDraft("translation", channel,
                "https://" + channel + ".example.com/v1", "model-" + channel, "secret-" + channel + "-01", true),
                CancellationToken.None).GetAwaiter().GetResult();
        return store;
    }

    private static SearchTermTranslationService Service(ModelCredentialStore store, ISearchTermTranslationCache cache,
        FakeProvider provider, TimeSpan? candidateTimeout = null, TimeSpan? requestTimeout = null) =>
        new(store, cache, new OpenAiCompatibleChatClient(new HttpClient(provider), PublicResolver), null,
            candidateTimeout ?? TimeSpan.FromSeconds(5), requestTimeout ?? TimeSpan.FromSeconds(10));

    private static HttpResponseMessage Completion(string content, HttpStatusCode status = HttpStatusCode.OK) =>
        new(status)
        {
            Content = new StringContent(JsonSerializer.Serialize(new
            {
                choices = new[] { new { index = 0, message = new { role = "assistant", content } } },
            }), Encoding.UTF8, "application/json"),
        };

    private static string Mapping(params (string Id, string Translation)[] items) =>
        JsonSerializer.Serialize(new
        {
            items = items.Select(item => new { id = item.Id, translation = item.Translation }),
        });

    private sealed class FakeProvider : HttpMessageHandler
    {
        public List<(string Url, string Bearer, string Body)> Calls { get; } = [];

        public Func<(string Url, string Bearer, string Body), int, CancellationToken, Task<HttpResponseMessage>>
            Respond { get; set; } =
            (_, _, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.ServiceUnavailable));

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            var body = request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken);
            var bearer = request.Headers.TryGetValues("Authorization", out var values)
                ? string.Join(" ", values)
                : "";
            var call = (Url: request.RequestUri!.ToString(), Bearer: bearer, Body: body);
            Calls.Add(call);
            return await Respond(call, Calls.Count, cancellationToken);
        }
    }

    private sealed class FakeCache : ISearchTermTranslationCache
    {
        public Dictionary<string, string> Values { get; } = new(StringComparer.Ordinal);
        public List<NewTranslation> Saved { get; } = [];
        public bool FailSave { get; set; }
        public Exception? ReadFailure { get; set; }

        public Task<IReadOnlyDictionary<string, string>> ReadAsync(IReadOnlyList<string> sourceTexts,
            CancellationToken ct)
        {
            if (ReadFailure is not null) throw ReadFailure;
            IReadOnlyDictionary<string, string> found = sourceTexts.Where(Values.ContainsKey)
                .ToDictionary(text => text, text => Values[text], StringComparer.Ordinal);
            return Task.FromResult(found);
        }

        public Task SaveAsync(IReadOnlyList<NewTranslation> translations, CancellationToken ct)
        {
            if (FailSave)
                throw new TranslationUnavailableException("translationCacheUnavailable", "缓存写入失败。");
            foreach (var entry in translations)
            {
                Saved.Add(entry);
                Values.TryAdd(entry.SourceText, entry.Translation);
            }
            return Task.CompletedTask;
        }
    }

    // An endless, non-seekable stream: proves the transport stops reading at its own limit instead of buffering a whole
    // oversized provider response.
    private sealed class EndlessStream(long length) : Stream
    {
        public long ReadTotal { get; private set; }

        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();

        public override long Position
        {
            get => throw new NotSupportedException();
            set => throw new NotSupportedException();
        }

        public override void Flush() { }

        public override int Read(byte[] buffer, int offset, int count)
        {
            var read = Available(count);
            Array.Fill(buffer, (byte)'x', offset, read);
            ReadTotal += read;
            return read;
        }

        public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default)
        {
            var read = Available(buffer.Length);
            buffer.Span[..read].Fill((byte)'x');
            ReadTotal += read;
            return ValueTask.FromResult(read);
        }

        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();

        private int Available(int requested) => (int)Math.Min(requested, Math.Max(0, length - ReadTotal));
    }
}
