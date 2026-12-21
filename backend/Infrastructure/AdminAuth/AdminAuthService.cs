using System.Text.Json;

namespace Yfn.Workbench.Api.Infrastructure;

public enum AdminLoginStatus
{
    Succeeded,
    InvalidCredentials,
    NotConfigured,
    Throttled
}

public sealed record AdminLoginResult(AdminLoginStatus Status, string? Token, AdminSession? Session, TimeSpan? RetryAfter);

// The single administrator's login state. It is deliberately small and independent of the database, of the model
// configuration and of the Agent: one credential read once from private/admin-login.json, an in-memory session store and
// an in-memory failure throttle. Without a readable credential file every login answers "not configured" and no session
// can exist, so a deployment that forgot to initialize the account fails closed instead of accepting anything.
public sealed class AdminAuthService
{
    private readonly AdminCredential? credential;
    private readonly AdminSessionStore sessions;
    private readonly AdminLoginThrottle throttle;

    public AdminAuthService(AdminCredential? credential, AdminSessionStore? sessions = null, AdminLoginThrottle? throttle = null)
    {
        this.credential = credential;
        this.sessions = sessions ?? new AdminSessionStore();
        this.throttle = throttle ?? new AdminLoginThrottle();
    }

    public bool Configured => credential is not null;

    // The reason is a bounded non-secret code used only for one startup log line (absent, unreadable, invalidJson,
    // version, algorithm, iterations, salt, hash, username, ok). The hash is read once; a reset therefore needs a restart.
    public static AdminAuthService Load(string contentRoot, out string reason)
    {
        var credential = AdminLoginFile.TryLoad(AdminLoginFile.PathFor(contentRoot), out reason);
        return new AdminAuthService(credential);
    }

    public AdminLoginResult Login(string username, string password, string clientKey, DateTimeOffset now, string? userAgent = null)
    {
        if (credential is null) return new AdminLoginResult(AdminLoginStatus.NotConfigured, null, null, null);

        // The throttle bucket is the client, never the submitted username: a single administrator means one legitimate
        // account, so counting per username would let an attacker rotate the username field to get five fresh tries each
        // time and to evict the bounded key table. Behind the loopback gateway every browser request shares the gateway
        // address, which is the intended (documented) single shared bucket; X-Forwarded-For is never trusted.
        var key = ThrottleKey(clientKey);
        if (throttle.RetryAfter(key, now) is { } retry)
            return new AdminLoginResult(AdminLoginStatus.Throttled, null, null, retry);

        if (!AdminPasswordVerifier.Verify(credential, username, password))
        {
            throttle.RecordFailure(key, now);
            return new AdminLoginResult(AdminLoginStatus.InvalidCredentials, null, null, null);
        }

        throttle.RecordSuccess(key);
        var (token, session) = sessions.Create(credential.Username, now, userAgent);
        return new AdminLoginResult(AdminLoginStatus.Succeeded, token, session, null);
    }

    public AdminSession? Current(string? token, DateTimeOffset now) => sessions.Validate(token, now);

    public bool Logout(string? token) => sessions.Revoke(token);

    public IReadOnlyList<AdminSessionView> ListSessions(string? token, DateTimeOffset now) =>
        Configured ? sessions.List(token, now) : Array.Empty<AdminSessionView>();

    public AdminSessionRevokeResult RevokeOther(string? token, string? id, DateTimeOffset now) =>
        Configured ? sessions.RevokeOther(token, id, now) : AdminSessionRevokeResult.Unauthorized;

    // Bounded to the endpoint's own client field length; the address comes from the socket, never from a header.
    private static string ThrottleKey(string clientKey) =>
        clientKey.Length > 64 ? clientKey[..64] : clientKey;
}

// The bounded body of POST /api/auth/login. A non-string, missing, empty, over-long or control-character value is refused
// before any key derivation, and nothing from the body is ever logged or echoed back.
public static class AdminLoginRequest
{
    public const int MaximumUsernameLength = 64;
    public const int MaximumPasswordLength = 256;

    public static bool TryParse(string json, out string username, out string password)
    {
        username = "";
        password = "";
        JsonDocument document;
        try { document = JsonDocument.Parse(json, new JsonDocumentOptions { MaxDepth = 3 }); }
        catch (JsonException) { return false; }
        using (document)
        {
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return false;
            if (!root.TryGetProperty("username", out var user) || user.ValueKind != JsonValueKind.String) return false;
            if (!root.TryGetProperty("password", out var pass) || pass.ValueKind != JsonValueKind.String) return false;
            var candidateUser = user.GetString() ?? "";
            var candidatePassword = pass.GetString() ?? "";
            if (candidateUser.Length is 0 or > MaximumUsernameLength) return false;
            if (candidatePassword.Length is 0 or > MaximumPasswordLength) return false;
            if (candidateUser.Any(char.IsControl) || candidatePassword.Any(char.IsControl)) return false;
            username = candidateUser;
            password = candidatePassword;
            return true;
        }
    }
}
