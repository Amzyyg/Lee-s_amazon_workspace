using System.Globalization;

namespace Yfn.Workbench.Api.Infrastructure;

// The one cookie this application issues. It is opaque, Path=/, HttpOnly, SameSite=Strict and Secure whenever the request
// itself arrived over HTTPS (the local HTTP preview is the documented exception, docs/admin-login.md). Max-Age is derived
// from the session expiry, never from a request value, and no value other than the random token is ever stored in it.
public static class AdminSessionCookie
{
    public const string Name = "yfn_admin_session";

    // A browser cookie header is bounded before it is parsed; the session token itself is exactly 64 hex characters.
    public const int MaximumHeaderBytes = 8_192;

    public static string Build(string token, DateTimeOffset expiresAt, DateTimeOffset now, bool secure) =>
        $"{Name}={token}; Path=/; HttpOnly; SameSite=Strict; " +
        $"Max-Age={Math.Max(0, (int)Math.Ceiling((expiresAt - now).TotalSeconds)).ToString(CultureInfo.InvariantCulture)}" +
        (secure ? "; Secure" : "");

    public static string Expire(bool secure) =>
        $"{Name}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0" + (secure ? "; Secure" : "");

    // Returns the token only when the named cookie holds exactly one 64-character hex value; anything else (absent,
    // repeated, over-long, non-hex) reads as "no session" and never as a partially parsed credential.
    public static string? Read(string? cookieHeader)
    {
        if (string.IsNullOrEmpty(cookieHeader) || cookieHeader.Length > MaximumHeaderBytes) return null;
        string? found = null;
        foreach (var part in cookieHeader.Split(';'))
        {
            var trimmed = part.Trim();
            if (!trimmed.StartsWith(Name + "=", StringComparison.Ordinal)) continue;
            if (found is not null) return null;
            var value = trimmed[(Name.Length + 1)..].Trim();
            found = IsToken(value) ? value : null;
        }
        return found;
    }

    public static bool IsToken(string value) =>
        value.Length == AdminSessionStore.TokenHexLength && value.All(Uri.IsHexDigit);
}
