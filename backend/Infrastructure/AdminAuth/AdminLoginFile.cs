using System.Text.Json;

namespace Yfn.Workbench.Api.Infrastructure;

// The single administrator's credential as it is stored in private/admin-login.json. Only the version, username,
// algorithm, iteration count, salt and derived hash are kept: the password itself is never stored, logged or returned.
// The file is created exclusively by the guarded local setup script (deploy/local/admin-login/set-admin.ps1); nothing in
// this application writes it, invents a default password or creates an account on first start.
public sealed record AdminCredential(string Username, int Iterations, byte[] Salt, byte[] Hash)
{
    public const string Algorithm = "pbkdf2-sha256";

    // Accepted range for an existing file. A file outside it is treated as not configured instead of being hashed with a
    // guessed strength; the setup script always writes AdminPasswordVerifier.Iterations.
    public const int MinimumIterations = 100_000;
    public const int MaximumIterations = 2_000_000;
    public const int MinimumSaltBytes = 16;
    public const int MaximumSaltBytes = 64;
    public const int MinimumHashBytes = 32;
    public const int MaximumHashBytes = 64;
    public const int MaximumUsernameLength = 64;
}

public static class AdminLoginFile
{
    public const string FileName = "admin-login.json";

    // Same private folder as every other credential of this project (private/backend.local.json, private/agent/...).
    public static string PathFor(string contentRoot) =>
        Path.GetFullPath(Path.Combine(contentRoot, "..", "private", FileName));

    // A missing, unreadable or malformed file is "not configured": the only reason code is a bounded non-secret token
    // (absent, unreadable, invalidJson, version, algorithm, iterations, salt, hash, username) for the startup log.
    public static AdminCredential? TryLoad(string path, out string reason)
    {
        reason = "absent";
        string text;
        try
        {
            if (!File.Exists(path)) return null;
            text = File.ReadAllText(path);
        }
        catch (IOException) { reason = "unreadable"; return null; }
        catch (UnauthorizedAccessException) { reason = "unreadable"; return null; }
        return TryParse(text, out reason);
    }

    public static AdminCredential? TryParse(string json, out string reason)
    {
        reason = "invalidJson";
        JsonDocument document;
        try { document = JsonDocument.Parse(json, new JsonDocumentOptions { MaxDepth = 4 }); }
        catch (JsonException) { return null; }
        using (document)
        {
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return null;

            if (!root.TryGetProperty("version", out var version) ||
                version.ValueKind != JsonValueKind.Number || !version.TryGetInt32(out var versionValue) ||
                versionValue != 1) { reason = "version"; return null; }

            if (!root.TryGetProperty("algorithm", out var algorithm) || algorithm.ValueKind != JsonValueKind.String ||
                !string.Equals(algorithm.GetString(), AdminCredential.Algorithm, StringComparison.Ordinal))
            { reason = "algorithm"; return null; }

            if (!root.TryGetProperty("iterations", out var iterations) || iterations.ValueKind != JsonValueKind.Number ||
                !iterations.TryGetInt32(out var iterationCount) ||
                iterationCount < AdminCredential.MinimumIterations || iterationCount > AdminCredential.MaximumIterations)
            { reason = "iterations"; return null; }

            if (!root.TryGetProperty("username", out var usernameElement) || usernameElement.ValueKind != JsonValueKind.String)
            { reason = "username"; return null; }
            var username = (usernameElement.GetString() ?? "").Trim();
            if (username.Length is 0 or > AdminCredential.MaximumUsernameLength || username.Any(char.IsControl))
            { reason = "username"; return null; }

            var salt = ReadBase64(root, "salt", AdminCredential.MinimumSaltBytes, AdminCredential.MaximumSaltBytes, ref reason);
            if (salt is null) return null;
            var hash = ReadBase64(root, "hash", AdminCredential.MinimumHashBytes, AdminCredential.MaximumHashBytes, ref reason);
            if (hash is null) return null;

            reason = "ok";
            return new AdminCredential(username, iterationCount, salt, hash);
        }
    }

    private static byte[]? ReadBase64(JsonElement root, string name, int minimum, int maximum, ref string reason)
    {
        if (!root.TryGetProperty(name, out var element) || element.ValueKind != JsonValueKind.String)
        { reason = name; return null; }
        byte[] bytes;
        try { bytes = Convert.FromBase64String(element.GetString() ?? ""); }
        catch (FormatException) { reason = name; return null; }
        if (bytes.Length < minimum || bytes.Length > maximum) { reason = name; return null; }
        return bytes;
    }
}
