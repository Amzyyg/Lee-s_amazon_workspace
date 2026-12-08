using System.Net;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;

namespace Yfn.Workbench.Api.Infrastructure;

// The confirmed JEV provider presets. Only these two exact HTTPS bases are supported, and the provider is inferred from
// the authoritative Base URL host/path, NEVER from the editable channel label: an entry labelled "TypeSafe" whose Base
// URL is different is unsupported, and an official Key is never sent to the relay.
//
// Official TypeSafe response contract is the public Choice contract: root {model, answers:{<question>:{type:"choice",
// choice, confidence, probabilities}}, usage:{input_tokens,output_tokens}}. The Emrank relay only has a user-provided
// REQUEST shape ({model, state, questions}, Bearer) and no verified response contract; it is parsed with the same
// strict Choice parser and any other shape fails visibly. Relay compatibility is NOT verified by this build.
public sealed record JevEndpoint(bool Supported, string? Provider, string? BaseUrl, string? Path, string? Reason)
{
    public Uri? Uri => Supported && BaseUrl is not null && Path is not null &&
                       System.Uri.TryCreate(BaseUrl + Path, UriKind.Absolute, out var uri)
        ? uri
        : null;
}

public static class JevEndpoints
{
    public const string OfficialBase = "https://api.typesafe.ai/v1";
    public const string OfficialPath = "/systemone";
    public const string RelayBase = "https://emrank.tech/v1";
    public const string RelayPath = "/decisions";

    public static JevEndpoint Resolve(string? baseUrl, string? model)
    {
        var canonical = (baseUrl ?? "").Trim().TrimEnd('/');
        var name = (model ?? "").Trim();
        if (canonical.Length == 0 || name.Length == 0)
            return new JevEndpoint(false, null, null, null, "jevModelNotConfigured");
        if (!System.Uri.TryCreate(canonical, UriKind.Absolute, out var uri))
            return new JevEndpoint(false, null, null, null, "unsupportedJevEndpoint");
        var actual = uri.GetLeftPart(UriPartial.Path).TrimEnd('/');

        if (string.Equals(actual, OfficialBase, StringComparison.OrdinalIgnoreCase))
        {
            // The official preset is a pinned versioned model id (for example jev-1.14.0), never a relay-prefixed name.
            var supported = name.StartsWith("jev-", StringComparison.Ordinal) && !name.Contains('/');
            return new JevEndpoint(supported, "typesafe", OfficialBase, OfficialPath,
                supported ? null : "unsupportedJevModel");
        }
        if (string.Equals(actual, RelayBase, StringComparison.OrdinalIgnoreCase))
        {
            // Emrank's Choice model namespace is not its credential issuer. Preserve the configured ID verbatim.
            var supported = name.StartsWith("typesafe/jev-", StringComparison.Ordinal) ||
                            name.StartsWith("commandcode/jev-", StringComparison.Ordinal);
            return new JevEndpoint(supported, "emrank", RelayBase, RelayPath,
                supported ? null : "unsupportedJevModel");
        }
        return new JevEndpoint(false, null, null, null, "unsupportedJevEndpoint");
    }

    // The judgement flow is Emrank-only. This predicate is the single gate: an enabled credential is eligible for
    // judgement only when its own Base URL is exactly the supported Emrank base and its model is relay-prefixed. The
    // official TypeSafe preset stays in the resolver (settings management may still validate/store it) but it is never
    // an eligible judgement credential, so an official Key can never be sent to the relay and no failure switches
    // flows: an official-only or empty configuration is reported as unavailable instead of being rewritten.
    public const string JudgementProvider = "emrank";
    public static bool IsJudgementEligible(JevEndpoint endpoint) =>
        endpoint.Supported && endpoint.Uri is not null &&
        string.Equals(endpoint.Provider, JudgementProvider, StringComparison.Ordinal) &&
        string.Equals(endpoint.BaseUrl, RelayBase, StringComparison.Ordinal) &&
        string.Equals(endpoint.Path, RelayPath, StringComparison.Ordinal) &&
        endpoint.Uri.Host.Equals(new Uri(RelayBase).Host, StringComparison.OrdinalIgnoreCase) &&
        endpoint.Uri.Scheme.Equals(Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase);

    public static string Display(JevEndpoint endpoint) =>
        endpoint.Supported && endpoint.BaseUrl is not null && endpoint.Path is not null
            ? endpoint.BaseUrl + endpoint.Path
            : "unsupported";
}

public sealed record JevQuestion(string Instructions, IReadOnlyList<string> Labels,
    IReadOnlyDictionary<string, string> Criteria);

public sealed record JevChoiceAnswer(string Type, string Choice, double Confidence,
    IReadOnlyDictionary<string, double> Probabilities);

public sealed record JevCallOutcome(bool Succeeded, string? ErrorCode, string? ReturnedModel,
    IReadOnlyDictionary<string, JevChoiceAnswer> Answers, int? InputTokens, int? OutputTokens,
    int? UpstreamStatusCode = null, string? UpstreamErrorCode = null)
{
    public static JevCallOutcome Failed(string code, int? upstreamStatusCode = null,
        string? upstreamErrorCode = null) =>
        new(false, code, null, new Dictionary<string, JevChoiceAnswer>(StringComparer.Ordinal), null, null,
            upstreamStatusCode, upstreamErrorCode);
}

// One POST per call, no retry, no provider fallback, no redirect and no proxy: the address is validated by
// AiEndpointRules (name resolution plus the DNS-bound validated connector) before the bearer key is attached, and the
// response is streamed through a bounded reader. Nothing from the upstream body, headers or key is logged or returned.
public sealed class JevChoiceClient
{
    public const int MaxResponseBytes = 1_000_000;

    // Deterministic client identity of every JEV judgement request.
    public const string ClientUserAgent = "YFN-Workbench/1.0";

    // A non-success reply is read only up to this many bytes to extract a whitelisted machine code.
    private const int MaxErrorBytes = 8 * 1024;

    private static readonly JsonSerializerOptions PayloadJson = new(JsonSerializerDefaults.Web)
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    private readonly HttpClient _http;
    private readonly Func<string, CancellationToken, Task<IPAddress[]>> _resolve;

    public JevChoiceClient(HttpClient httpClient, Func<string, CancellationToken, Task<IPAddress[]>>? resolver = null)
    {
        _http = httpClient;
        _resolve = resolver ?? ((host, ct) => Dns.GetHostAddressesAsync(host, ct));
    }

    public static SocketsHttpHandler CreateHandler() => new()
    {
        AllowAutoRedirect = false,
        UseCookies = false,
        UseProxy = false,
        ConnectTimeout = TimeSpan.FromSeconds(10),
        PooledConnectionLifetime = TimeSpan.FromMinutes(5),
        AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate,
        ConnectCallback = AiEndpointRules.ValidatedConnectCallback(
            (host, token) => Dns.GetHostAddressesAsync(host, token), AiEndpointRules.OpenSocketAsync),
    };

    public static HttpClient CreateHttpClient() => new(CreateHandler()) { Timeout = Timeout.InfiniteTimeSpan };

    public async Task<JevCallOutcome> AskAsync(ModelCredential credential, JevEndpoint endpoint, object state,
        IReadOnlyDictionary<string, JevQuestion> questions, CancellationToken ct)
    {
        if (!endpoint.Supported) return JevCallOutcome.Failed(endpoint.Reason ?? "unsupportedJevEndpoint");
        var uri = endpoint.Uri;
        if (uri is null) return JevCallOutcome.Failed("unsupportedJevEndpoint");
        // No key cross-host: the bearer secret may only travel to the host of the Base URL it was configured for.
        // A credential whose configured base differs from the resolved endpoint host is refused BEFORE any request,
        // so an official TypeSafe Key can never be sent to the Emrank relay (and vice versa).
        var configuredHost = System.Uri.TryCreate((credential.BaseUrl ?? "").Trim(), UriKind.Absolute, out var baseUri)
            ? baseUri.Host
            : null;
        if (configuredHost is null || !uri.Host.Equals(configuredHost, StringComparison.OrdinalIgnoreCase))
            return JevCallOutcome.Failed("credentialHostMismatch");
        var endpointProblem = await AiEndpointRules.ProblemAsync(uri, _resolve, ct);
        if (endpointProblem is not null) return JevCallOutcome.Failed(endpointProblem);
        var payload = JsonSerializer.Serialize(new
        {
            model = credential.Model,
            state,
            questions = questions.ToDictionary(pair => pair.Key, pair => new
            {
                type = "choice",
                instructions = pair.Value.Instructions,
                criteria = pair.Value.Criteria,
            }, StringComparer.Ordinal),
        }, PayloadJson);

        using var request = new HttpRequestMessage(HttpMethod.Post, uri)
        {
            Content = new StringContent(payload, Encoding.UTF8, "application/json"),
        };
        request.Headers.TryAddWithoutValidation("Accept", "application/json");
        // Deterministic client identity: the relay answered a default Python agent with a Cloudflare block, and the
        // real request handler was only reached with an explicit agent. The value is fixed here, is not a credential and
        // carries no installation detail.
        request.Headers.TryAddWithoutValidation("User-Agent", ClientUserAgent);
        // The secret leaves the process only here, toward the exact validated JEV base that owns it.
        request.Headers.TryAddWithoutValidation("Authorization", "Bearer " + credential.Secret);

        HttpResponseMessage response;
        try
        {
            response = await _http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
        }
        catch (OperationCanceledException) { throw; }
        catch (Exception error) when (error is HttpRequestException or IOException)
        {
            return JevCallOutcome.Failed("transport");
        }

        using (response)
        {
            if (!response.IsSuccessStatusCode)
                return JevCallOutcome.Failed("httpStatus", (int)response.StatusCode,
                    await TryReadErrorCodeAsync(response, ct));
            if (response.Content.Headers.ContentLength is > MaxResponseBytes)
                return JevCallOutcome.Failed("malformed");
            string? body;
            try
            {
                body = await ReadBoundedAsync(response.Content, ct);
            }
            catch (OperationCanceledException) { throw; }
            catch (Exception error) when (error is HttpRequestException or IOException)
            {
                return JevCallOutcome.Failed("transport");
            }
            if (body is null) return JevCallOutcome.Failed("malformed");
            return JevChoiceParser.TryParse(body, questions, out var outcome) ? outcome : JevCallOutcome.Failed("malformed");
        }
    }

    // Bounded, whitelisted error identity of a non-success reply. Only a short machine code/type token is kept; the
    // body, the human message and every header are discarded, so no upstream text or secret can reach a response or a
    // log. The byte bound is enforced on the stream read itself (not only on Content-Length, which a chunked reply does
    // not send): a body above 8 KiB is never read in full and never parsed. A body that is not the known error shape
    // (HTML block page, empty body, oversized reply) yields null, and the caller then keeps the generic status wording
    // instead of inferring a cause.
    private static async Task<string?> TryReadErrorCodeAsync(HttpResponseMessage response, CancellationToken ct)
    {
        if (response.Content.Headers.ContentLength is > MaxErrorBytes) return null;
        string? body;
        try { body = await ReadBoundedAsync(response.Content, ct, MaxErrorBytes); }
        catch (OperationCanceledException) { throw; }
        catch (Exception error) when (error is HttpRequestException or IOException) { return null; }
        return JevErrorCode.Extract(body);
    }

    // The two known provider error containers are {error:{code,type}} and {code,type}; nothing else is read.
    private static class JevErrorCode
    {
        public static string? Extract(string? body)
        {
            if (string.IsNullOrWhiteSpace(body)) return null;
            JsonDocument document;
            try { document = JsonDocument.Parse(body); }
            catch (JsonException) { return null; }
            using (document)
            {
                var root = document.RootElement;
                if (root.ValueKind != JsonValueKind.Object) return null;
                if (root.TryGetProperty("error", out var error) && error.ValueKind == JsonValueKind.Object)
                {
                    var nested = Token(error, "code") ?? Token(error, "type");
                    if (nested is not null) return nested;
                }
                return Token(root, "code") ?? Token(root, "type");
            }
        }

        // A provider token, not free text: lowercase ASCII letters, digits and underscore, bounded to 40 characters.
        private static string? Token(JsonElement container, string name)
        {
            if (!container.TryGetProperty(name, out var value) || value.ValueKind != JsonValueKind.String) return null;
            var text = (value.GetString() ?? "").Trim();
            if (text.Length is 0 or > 40) return null;
            foreach (var character in text)
                if (!(character is >= 'a' and <= 'z' or >= '0' and <= '9' or '_')) return null;
            return text;
        }
    }

    // The whole-response reader is bounded by MaxResponseBytes; the error reader passes its smaller bound explicitly.
    private static async Task<string?> ReadBoundedAsync(HttpContent content, CancellationToken ct, int maxBytes = MaxResponseBytes)
    {
        const int chunkSize = 16 * 1024;
        var limit = maxBytes + 1;
        await using var stream = await content.ReadAsStreamAsync(ct);
        using var collected = new MemoryStream(Math.Min(limit, chunkSize));
        var chunk = new byte[Math.Min(limit, chunkSize)];
        while (collected.Length < limit)
        {
            var read = await stream.ReadAsync(chunk.AsMemory(0, (int)Math.Min(chunk.Length, limit - collected.Length)), ct);
            if (read == 0) break;
            collected.Write(chunk, 0, read);
        }
        if (collected.Length > maxBytes) return null;
        return Encoding.UTF8.GetString(collected.GetBuffer(), 0, (int)collected.Length);
    }
}

// Strict Choice answer validation. A missing answer, an unknown or missing label, a non-choice answer, an out-of-range
// confidence or probability, or a probability set that does not look like a distribution is a FAILURE, never an
// "uncertain" classification and never a saved cache row. Confidence and probabilities are kept exactly as returned:
// the confidence is not the model accuracy and a probability is never used as a substitute confidence.
public static class JevChoiceParser
{
    public static bool TryParse(string body, IReadOnlyDictionary<string, JevQuestion> questions,
        out JevCallOutcome outcome)
    {
        outcome = JevCallOutcome.Failed("malformed");
        JsonDocument document;
        try
        {
            document = JsonDocument.Parse(body);
        }
        catch (JsonException) { return false; }

        using (document)
        {
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return false;
            if (!root.TryGetProperty("model", out var modelValue) || modelValue.ValueKind != JsonValueKind.String)
                return false;
            var model = (modelValue.GetString() ?? "").Trim();
            if (model.Length == 0) return false;
            if (!root.TryGetProperty("answers", out var answersValue) || answersValue.ValueKind != JsonValueKind.Object)
                return false;

            var seen = new HashSet<string>(StringComparer.Ordinal);
            var answers = new Dictionary<string, JevChoiceAnswer>(StringComparer.Ordinal);
            foreach (var property in answersValue.EnumerateObject())
            {
                if (!questions.TryGetValue(property.Name, out var question)) return false;
                if (!seen.Add(property.Name)) return false;
                if (!TryAnswer(property.Value, question, out var answer)) return false;
                answers[property.Name] = answer;
            }
            if (seen.Count != questions.Count) return false;

            int? inputTokens = null;
            int? outputTokens = null;
            if (root.TryGetProperty("usage", out var usage) && usage.ValueKind != JsonValueKind.Null)
            {
                if (usage.ValueKind != JsonValueKind.Object) return false;
                if (!TryTokens(usage, "input_tokens", out inputTokens)) return false;
                if (!TryTokens(usage, "output_tokens", out outputTokens)) return false;
            }
            outcome = new JevCallOutcome(true, null, model, answers, inputTokens, outputTokens);
            return true;
        }
    }

    private static bool TryTokens(JsonElement usage, string name, out int? tokens)
    {
        tokens = null;
        if (!usage.TryGetProperty(name, out var value) || value.ValueKind == JsonValueKind.Null) return true;
        if (value.ValueKind != JsonValueKind.Number || !value.TryGetInt32(out var number) || number < 0) return false;
        tokens = number;
        return true;
    }

    private static bool TryAnswer(JsonElement value, JevQuestion question, out JevChoiceAnswer answer)
    {
        answer = new JevChoiceAnswer("", "", 0, new Dictionary<string, double>(StringComparer.Ordinal));
        if (value.ValueKind != JsonValueKind.Object) return false;
        if (!value.TryGetProperty("type", out var type) || type.ValueKind != JsonValueKind.String ||
            !string.Equals(type.GetString(), "choice", StringComparison.Ordinal)) return false;
        if (!value.TryGetProperty("choice", out var choice) || choice.ValueKind != JsonValueKind.String)
            return false;
        var label = choice.GetString() ?? "";
        if (!question.Labels.Contains(label, StringComparer.Ordinal)) return false;
        if (!value.TryGetProperty("confidence", out var confidence) || confidence.ValueKind != JsonValueKind.Number ||
            !confidence.TryGetDouble(out var confidenceValue) || !InRange(confidenceValue)) return false;
        if (!value.TryGetProperty("probabilities", out var probabilities) ||
            probabilities.ValueKind != JsonValueKind.Object) return false;

        var values = new Dictionary<string, double>(StringComparer.Ordinal);
        var sum = 0d;
        foreach (var property in probabilities.EnumerateObject())
        {
            if (!question.Labels.Contains(property.Name, StringComparer.Ordinal)) return false;
            if (property.Value.ValueKind != JsonValueKind.Number ||
                !property.Value.TryGetDouble(out var probability) || !InRange(probability)) return false;
            if (!values.TryAdd(property.Name, probability)) return false;
            sum += probability;
        }
        if (values.Count != question.Labels.Count) return false;
        // "Values sum to approximately 1": a wildly different set is a malformed answer, not a usable classification.
        if (sum is < 0.75 or > 1.25) return false;

        answer = new JevChoiceAnswer("choice", label, confidenceValue, values);
        return true;
    }

    private static bool InRange(double value) => value is >= 0 and <= 1 && !double.IsNaN(value);
}
