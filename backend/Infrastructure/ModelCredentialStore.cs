using System.Text.Json;
using System.Text.Json.Serialization;

namespace Yfn.Workbench.Api.Infrastructure;

// AI model credential settings for the translation channel and for JEV.
//
// Where they live: contentRoot/../private/ai-models.json, i.e. the same project-private directory as the local preview
// key. The file is NOT created by the build, by startup or by a read: only an explicit user save creates it. Secrets are
// never written to the database, the browser, a DTO, a URL or a log line; the public shape carries a masked hint only.
//
// Concurrency and durability: one process-wide semaphore serializes every read-modify-write, and a save serializes the
// whole document into a sibling temporary file and atomically replaces the target, so an interrupted save never leaves
// a truncated credential file. A mutation is applied to a copy, and the cached document is replaced only after the
// atomic rename succeeded: a failed or cancelled save leaves the previous file and the previous in-memory document in
// place, so a later read can never show an unsaved edit.
//
// JEV is configuration only. Its protocol and use are still pending, so it is stored, ordered and listed, but no
// inference route consumes it.
public sealed class ModelCredentialStore
{
    public const string FileName = "ai-models.json";
    public const string TranslationPurpose = "translation";
    public const string JevPurpose = "jev";

    private static readonly JsonSerializerOptions FileJson = new(JsonSerializerDefaults.Web) { WriteIndented = true };
    private readonly string _path;
    private readonly ILogger<ModelCredentialStore>? _logger;
    // Test seam: awaited after the temporary file is fully written and before it replaces the settings file. Production
    // passes null; the offline checks use it to cancel a save deterministically at exactly that point.
    private readonly Func<CancellationToken, Task>? _beforeCommit;
    private readonly SemaphoreSlim _gate = new(1, 1);
    private ModelSettingsFile? _document;

    public ModelCredentialStore(string contentRootPath, ILogger<ModelCredentialStore>? logger = null,
        Func<CancellationToken, Task>? beforeCommit = null)
    {
        _path = Path.GetFullPath(Path.Combine(contentRootPath, "..", "private", FileName));
        _logger = logger;
        _beforeCommit = beforeCommit;
    }

    // Absolute path of the private settings file. The path itself is not a secret.
    public string FilePath => _path;

    public async Task<ModelSettings> ReadAsync(CancellationToken ct)
    {
        await _gate.WaitAsync(ct);
        try { return Snapshot(await DocumentAsync(ct)); }
        finally { _gate.Release(); }
    }

    // Only enabled translation credentials are candidates, in saved priority order. JEV is never a candidate.
    public async Task<ModelCredential[]> EnabledTranslationCandidatesAsync(CancellationToken ct)
    {
        var settings = await ReadAsync(ct);
        return settings.Translation.Where(credential => credential.Enabled).ToArray();
    }

    public async Task<ModelCredential> CreateAsync(ModelCredentialDraft draft, CancellationToken ct)
    {
        await _gate.WaitAsync(ct);
        try
        {
            var document = (await DocumentAsync(ct)).Clone();
            var group = document.Group(draft.Purpose);
            var credential = new StoredCredential
            {
                Id = "mc_" + Guid.NewGuid().ToString("N")[..12],
                Channel = draft.Channel,
                BaseUrl = draft.BaseUrl,
                Model = draft.Model,
                Secret = draft.Secret,
                SecretHint = ModelCredentialRules.Mask(draft.Secret),
                Enabled = draft.Enabled,
                // A new credential is appended to the end of its own group; priority is never client supplied.
                Priority = group.Count == 0 ? 1 : group.Max(item => item.Priority) + 1,
            };
            group.Add(credential);
            await SaveAsync(document, ct);
            return ToPublic(draft.Purpose, credential);
        }
        finally { _gate.Release(); }
    }

    // Purpose is immutable: the update record has no purpose field, and the row is looked up across both groups.
    // A null, absent or empty secret keeps the stored secret and its hint.
    public async Task<ModelCredential?> UpdateAsync(string credentialId, ModelCredentialUpdate update,
        CancellationToken ct)
    {
        await _gate.WaitAsync(ct);
        try
        {
            var document = (await DocumentAsync(ct)).Clone();
            foreach (var (purpose, group) in document.Groups())
            {
                var credential = group.FirstOrDefault(item =>
                    string.Equals(item.Id, credentialId, StringComparison.Ordinal));
                if (credential is null) continue;
                credential.Channel = update.Channel;
                credential.BaseUrl = update.BaseUrl;
                credential.Model = update.Model;
                credential.Enabled = update.Enabled;
                var replacement = update.Secret?.Trim();
                if (!string.IsNullOrWhiteSpace(replacement))
                {
                    credential.Secret = replacement;
                    credential.SecretHint = ModelCredentialRules.Mask(replacement);
                }
                await SaveAsync(document, ct);
                return ToPublic(purpose, credential);
            }
            return null;
        }
        finally { _gate.Release(); }
    }

    // Removes only the selected credential. Saved translation cache rows are not touched by this method.
    public async Task<bool> DeleteAsync(string credentialId, CancellationToken ct)
    {
        await _gate.WaitAsync(ct);
        try
        {
            var document = (await DocumentAsync(ct)).Clone();
            foreach (var (_, group) in document.Groups())
            {
                if (group.RemoveAll(item => string.Equals(item.Id, credentialId, StringComparison.Ordinal)) == 0)
                    continue;
                await SaveAsync(document, ct);
                return true;
            }
            return false;
        }
        finally { _gate.Release(); }
    }

    // The ids must be an exact permutation of the group's current ids (disabled rows included). The whole new order is
    // written in one atomic save, so a partial order is never observed.
    public async Task<ModelSettings?> ReorderAsync(string purpose, IReadOnlyList<string>? ids, CancellationToken ct)
    {
        await _gate.WaitAsync(ct);
        try
        {
            var document = (await DocumentAsync(ct)).Clone();
            var group = document.Group(purpose);
            var existing = group.Select(item => item.Id).ToArray();
            if (!ModelCredentialRules.IsExactPermutation(existing, ids)) return null;
            var byId = group.ToDictionary(item => item.Id, StringComparer.Ordinal);
            for (var index = 0; index < ids!.Count; index++) byId[ids[index]].Priority = index + 1;
            await SaveAsync(document, ct);
            return Snapshot(document);
        }
        finally { _gate.Release(); }
    }

    private async Task<ModelSettingsFile> DocumentAsync(CancellationToken ct)
    {
        _document ??= await LoadAsync(ct);
        return _document;
    }

    private async Task<ModelSettingsFile> LoadAsync(CancellationToken ct)
    {
        if (!File.Exists(_path)) return new ModelSettingsFile();
        EnsurePrivateFileMode();
        try
        {
            await using var stream = new FileStream(_path, FileMode.Open, FileAccess.Read, FileShare.Read, 4096,
                FileOptions.Asynchronous | FileOptions.SequentialScan);
            var document = await JsonSerializer.DeserializeAsync<ModelSettingsFile>(stream, FileJson, ct)
                ?? throw Unreadable();
            Validate(document);
            return document;
        }
        catch (JsonException)
        {
            throw Unreadable();
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            _logger?.LogWarning(error, "Reading the private AI model settings file failed.");
            throw new ModelSettingsUnavailableException("modelSettingsUnreadable",
                "私有 AI 模型配置文件无法读取，请检查 private/ai-models.json 的权限。");
        }
    }

    // The private directory boundary must hold for the file too: on Unix the settings file has to be owner-only.
    // On Windows the ACL of the project-private directory is the boundary. Nothing is modified here.
    private void EnsurePrivateFileMode()
    {
        if (OperatingSystem.IsWindows()) return;
        const UnixFileMode forbidden = UnixFileMode.GroupRead | UnixFileMode.GroupWrite | UnixFileMode.GroupExecute |
                                       UnixFileMode.OtherRead | UnixFileMode.OtherWrite | UnixFileMode.OtherExecute;
        if ((File.GetUnixFileMode(_path) & forbidden) != 0)
            throw new ModelSettingsUnavailableException("modelSettingsInsecurePermissions",
                "private/ai-models.json 必须仅当前用户可读写（chmod 600）。");
    }

    // A document is either fully usable or rejected. Silently dropping a malformed or duplicated row here and then
    // saving the rest would permanently delete a configured credential, so nothing is repaired, migrated or rewritten:
    // the whole read fails with modelSettingsUnreadable and the file stays exactly as the user left it. No field value
    // is ever put into the exception message.
    private static void Validate(ModelSettingsFile document)
    {
        if (document.Version != 1) throw Unreadable();
        document.Translation ??= [];
        document.Jev ??= [];
        var ids = new HashSet<string>(StringComparer.Ordinal);
        foreach (var (_, group) in document.Groups())
        {
            var priorities = new HashSet<int>();
            foreach (var row in group)
            {
                if (row is null || string.IsNullOrWhiteSpace(row.Id) || string.IsNullOrWhiteSpace(row.Channel) ||
                    string.IsNullOrWhiteSpace(row.BaseUrl) || string.IsNullOrWhiteSpace(row.Model) ||
                    string.IsNullOrWhiteSpace(row.Secret)) throw Unreadable();
                // Ids are unique across both groups: a duplicated id would make update/delete/order ambiguous.
                if (!ids.Add(row.Id)) throw Unreadable();
                if (row.Priority < 1 || !priorities.Add(row.Priority)) throw Unreadable();
                // The hint is derived from the stored secret, so it is always consistent without changing the secret.
                row.SecretHint = ModelCredentialRules.Mask(row.Secret);
            }
        }
    }

    // Copy-on-write: the caller mutated a clone, so the cached document is committed only after the atomic rename has
    // succeeded. A write failure or a cancellation therefore leaves the previous document cached and the previous file
    // on disk; cancellation is propagated as-is and never converted into a settings error.
    private async Task SaveAsync(ModelSettingsFile document, CancellationToken ct)
    {
        var directory = Path.GetDirectoryName(_path)!;
        string? temporary = null;
        try
        {
            if (!Directory.Exists(directory))
            {
                Directory.CreateDirectory(directory);
                if (!OperatingSystem.IsWindows())
                    File.SetUnixFileMode(directory, UnixFileMode.UserRead | UnixFileMode.UserWrite |
                                                    UnixFileMode.UserExecute);
            }
            temporary = Path.Combine(directory, "." + FileName + "." + Guid.NewGuid().ToString("N")[..8] + ".tmp");
            await using (var stream = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None,
                             4096, FileOptions.Asynchronous | FileOptions.WriteThrough))
            {
                await JsonSerializer.SerializeAsync(stream, document, FileJson, ct);
                await stream.FlushAsync(ct);
            }
            if (!OperatingSystem.IsWindows())
                File.SetUnixFileMode(temporary, UnixFileMode.UserRead | UnixFileMode.UserWrite);
            if (_beforeCommit is not null) await _beforeCommit(ct);
            ct.ThrowIfCancellationRequested();
            File.Move(temporary, _path, overwrite: true);
            _document = document;
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            _logger?.LogWarning(error,
                "Writing the private AI model settings file failed; the previous file and the cached document are kept.");
            throw new ModelSettingsUnavailableException("modelSettingsUnavailable",
                "私有 AI 模型配置无法写入，请检查 private/ 目录的权限。");
        }
        finally
        {
            // Best effort only: a cleanup problem must never replace the original outcome, including a cancellation.
            if (temporary is not null && File.Exists(temporary))
            {
                try { File.Delete(temporary); } catch (Exception) { }
            }
        }
    }

    private static ModelSettings Snapshot(ModelSettingsFile document) => new(
        document.Group(TranslationPurpose).OrderBy(item => item.Priority).ThenBy(item => item.Id, StringComparer.Ordinal)
            .Select(item => ToPublic(TranslationPurpose, item)).ToArray(),
        document.Group(JevPurpose).OrderBy(item => item.Priority).ThenBy(item => item.Id, StringComparer.Ordinal)
            .Select(item => ToPublic(JevPurpose, item)).ToArray());

    private static ModelCredential ToPublic(string purpose, StoredCredential stored) => new()
    {
        Id = stored.Id,
        Purpose = purpose,
        Channel = stored.Channel,
        BaseUrl = stored.BaseUrl,
        Model = stored.Model,
        Secret = stored.Secret,
        SecretHint = stored.SecretHint,
        Enabled = stored.Enabled,
        Priority = stored.Priority,
    };

    private static ModelSettingsUnavailableException Unreadable() => new("modelSettingsUnreadable",
        "private/ai-models.json 格式无效（缺少必需字段、重复 ID 或无法解析），请修正该文件后重试。");

    private sealed class ModelSettingsFile
    {
        public int Version { get; set; } = 1;
        public List<StoredCredential> Translation { get; set; } = [];
        public List<StoredCredential> Jev { get; set; } = [];

        public List<StoredCredential> Group(string purpose) => purpose == JevPurpose ? Jev : Translation;

        public IEnumerable<(string Purpose, List<StoredCredential> Group)> Groups()
        {
            yield return (TranslationPurpose, Translation);
            yield return (JevPurpose, Jev);
        }

        // A mutation is applied to a copy, so a failed or cancelled write can never be observed by a later read.
        public ModelSettingsFile Clone() => new()
        {
            Version = Version,
            Translation = Translation.Select(row => row.Clone()).ToList(),
            Jev = Jev.Select(row => row.Clone()).ToList(),
        };
    }

    private sealed class StoredCredential
    {
        public string Id { get; set; } = "";
        public string Channel { get; set; } = "";
        public string BaseUrl { get; set; } = "";
        public string Model { get; set; } = "";
        public string Secret { get; set; } = "";
        public string SecretHint { get; set; } = "";
        public bool Enabled { get; set; }
        public int Priority { get; set; }

        public StoredCredential Clone() => (StoredCredential)MemberwiseClone();
    }
}

// One AI model credential as the API and the transport see it. The secret is deliberately excluded from JSON
// serialization: no endpoint can leak it even by returning this object by mistake.
public sealed class ModelCredential
{
    public string Id { get; init; } = "";
    public string Purpose { get; init; } = "";
    public string Channel { get; init; } = "";
    public string BaseUrl { get; init; } = "";
    public string Model { get; init; } = "";
    [JsonIgnore] public string Secret { get; init; } = "";
    public string SecretHint { get; init; } = "";
    public bool Enabled { get; init; }
    public int Priority { get; init; }
}

public sealed record ModelCredentialDraft(string Purpose, string Channel, string BaseUrl, string Model, string Secret,
    bool Enabled);

public sealed record ModelCredentialUpdate(string Channel, string BaseUrl, string Model, string? Secret, bool Enabled);

public sealed record ModelSettings(ModelCredential[] Translation, ModelCredential[] Jev);

// Non-null means the private settings file cannot be trusted (unreadable, insecure or unwritable); every endpoint that
// needs it answers 503 with this code and reason instead of pretending there is no configuration.
public sealed class ModelSettingsUnavailableException(string code, string reason) : Exception(reason)
{
    public string Code { get; } = code;
    public string Reason { get; } = reason;
}

public static class ModelCredentialRules
{
    public const int MinSecretLength = 8;
    public const int MaxSecretLength = 4096;
    public const int MaxChannelLength = 100;
    public const int MaxModelLength = 200;

    public static string? NormalizePurpose(string? purpose) => (purpose ?? "").Trim().ToLowerInvariant() switch
    {
        ModelCredentialStore.TranslationPurpose => ModelCredentialStore.TranslationPurpose,
        ModelCredentialStore.JevPurpose => ModelCredentialStore.JevPurpose,
        _ => null,
    };

    // The channel is a human label shown by the UI, not an identifier: any script is kept, case is preserved, only the
    // surrounding whitespace is removed and control characters are refused.
    public static string? NormalizeChannel(string? channel)
    {
        var text = (channel ?? "").Trim();
        if (text.Length is < 1 or > MaxChannelLength) return null;
        return text.Any(char.IsControl) ? null : text;
    }

    public static string? NormalizeModel(string? model)
    {
        var text = (model ?? "").Trim();
        if (text.Length is < 1 or > MaxModelLength) return null;
        return text.Any(character => char.IsWhiteSpace(character) || char.IsControl(character)) ? null : text;
    }

    public static (string? Value, string? Code) NormalizeSecret(string? secret)
    {
        var text = (secret ?? "").Trim();
        if (text.Length is < MinSecretLength or > MaxSecretLength) return (null, "invalidSecret");
        return text.Any(char.IsControl) ? (null, "invalidSecret") : (text, null);
    }

    // Only a masked hint ever leaves the process; the last four characters are enough to recognize a key.
    public static string Mask(string secret) => secret.Length <= 4 ? "****" : "****" + secret[^4..];

    public static (ModelCredentialDraft? Draft, string? Code, string? Reason) ValidateCreate(string? purpose,
        string? channel, string? baseUrl, string? model, string? secret, bool? enabled)
    {
        var normalizedPurpose = NormalizePurpose(purpose);
        if (normalizedPurpose is null)
            return (null, "invalidPurpose", "用途只能是 translation 或 jev。");

        var normalizedChannel = NormalizeChannel(channel);
        if (normalizedChannel is null)
            return (null, "invalidChannel", "渠道名称必须为 1 到 100 个字符，且不含控制字符。");

        var (normalizedUrl, urlCode) = AiEndpointRules.NormalizeBaseUrl(baseUrl);
        if (normalizedUrl is null)
            return urlCode == "blockedEndpoint"
                ? (null, "blockedEndpoint", "Base URL 不能指向本机、私有网络或链路本地地址。")
                : (null, "invalidBaseUrl",
                    "Base URL 必须是不含账号、查询参数与片段的 https 绝对地址，例如 https://api.example.com/v1。");

        var normalizedModel = NormalizeModel(model);
        if (normalizedModel is null)
            return (null, "invalidModel", "模型名称必须为 1 到 200 个字符，且不含空白或控制字符。");

        var (normalizedSecret, secretCode) = NormalizeSecret(secret);
        if (normalizedSecret is null)
            return (null, secretCode ?? "invalidSecret", "API 密钥必须为 8 到 4096 个字符。");

        if (enabled is null)
            return (null, "invalidEnabled", "必须明确该模型凭证是否启用。");

        return (new ModelCredentialDraft(normalizedPurpose, normalizedChannel, normalizedUrl, normalizedModel,
            normalizedSecret, enabled.Value), null, null);
    }

    // Absent, null or empty secret keeps the stored value: an update never clears a key by omission.
    public static (ModelCredentialUpdate? Update, string? Code, string? Reason) ValidateUpdate(string? channel,
        string? baseUrl, string? model, string? secret, bool? enabled)
    {
        var normalizedChannel = NormalizeChannel(channel);
        if (normalizedChannel is null)
            return (null, "invalidChannel", "渠道名称必须为 1 到 100 个字符，且不含控制字符。");

        var (normalizedUrl, urlCode) = AiEndpointRules.NormalizeBaseUrl(baseUrl);
        if (normalizedUrl is null)
            return urlCode == "blockedEndpoint"
                ? (null, "blockedEndpoint", "Base URL 不能指向本机、私有网络或链路本地地址。")
                : (null, "invalidBaseUrl",
                    "Base URL 必须是不含账号、查询参数与片段的 https 绝对地址，例如 https://api.example.com/v1。");

        var normalizedModel = NormalizeModel(model);
        if (normalizedModel is null)
            return (null, "invalidModel", "模型名称必须为 1 到 200 个字符，且不含空白或控制字符。");

        string? normalizedSecret = null;
        if (secret is not null && secret.Trim().Length > 0)
        {
            (normalizedSecret, var secretCode) = NormalizeSecret(secret);
            if (normalizedSecret is null)
                return (null, secretCode ?? "invalidSecret", "API 密钥必须为 8 到 4096 个字符。");
        }

        if (enabled is null)
            return (null, "invalidEnabled", "必须明确该模型凭证是否启用。");

        return (new ModelCredentialUpdate(normalizedChannel, normalizedUrl, normalizedModel, normalizedSecret,
            enabled.Value), null, null);
    }

    public static bool IsExactPermutation(IReadOnlyList<string> existing, IReadOnlyList<string>? ids)
    {
        if (ids is null || ids.Count != existing.Count) return false;
        var expected = new HashSet<string>(existing, StringComparer.Ordinal);
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var id in ids)
        {
            if (id is null || !seen.Add(id) || !expected.Contains(id)) return false;
        }
        return true;
    }
}
