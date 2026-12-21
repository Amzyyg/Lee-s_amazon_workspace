using System.Security.Cryptography;
using System.Text;

namespace Yfn.Workbench.Api.Infrastructure;

public sealed record AdminSession(string Username, DateTimeOffset ExpiresAt, string Id = "", DateTimeOffset CreatedAt = default, string Device = "");
public sealed record AdminSessionView(string Id, string Device, DateTimeOffset CreatedAt, DateTimeOffset ExpiresAt, bool Current);
public enum AdminSessionRevokeResult
{
    Revoked,
    Current,
    NotFound,
    Unauthorized
}

// An administrator session is an opaque 32-byte random token. Only its SHA-256 is kept, in this process's memory: no
// database, no file, no cookie content that reveals anything. The lifetime is a fixed 12 hours from login and never
// slides, there is no remember-me, no second user and no role. Restarting the API therefore invalidates every session
// (documented in docs/admin-login.md) and logout revokes the token before the response is written.
public sealed class AdminSessionStore
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromHours(12);
    public const int TokenBytes = 32;
    public const int TokenHexLength = TokenBytes * 2;

    // One administrator cannot legitimately hold more than a handful of live sessions; the bound only stops an
    // unbounded dictionary if a client keeps logging in.
    public const int MaximumSessions = 16;

    private readonly object gate = new();
    private readonly Dictionary<string, AdminSession> sessions = new(StringComparer.Ordinal);

    public (string Token, AdminSession Session) Create(string username, DateTimeOffset now, string? userAgent = null)
    {
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(TokenBytes)).ToLowerInvariant();
        lock (gate)
        {
            Prune(now);
            while (sessions.Count >= MaximumSessions) RemoveEarliest();
            string id;
            do { id = NewSessionId(); } while (sessions.Values.Any(existing => string.Equals(existing.Id, id, StringComparison.Ordinal)));
            var session = new AdminSession(username, now + Lifetime, id, now, DeviceOf(userAgent));
            sessions[KeyOf(token)] = session;
            return (token, session);
        }
    }

    public AdminSession? Validate(string? token, DateTimeOffset now)
    {
        if (string.IsNullOrEmpty(token) || token.Length != TokenHexLength) return null;
        lock (gate)
        {
            Prune(now);
            return sessions.TryGetValue(KeyOf(token), out var session) ? session : null;
        }
    }

    public bool Revoke(string? token)
    {
        if (string.IsNullOrEmpty(token) || token.Length != TokenHexLength) return false;
        lock (gate) { return sessions.Remove(KeyOf(token)); }
    }

    public IReadOnlyList<AdminSessionView> List(string? token, DateTimeOffset now)
    {
        if (string.IsNullOrEmpty(token) || token.Length != TokenHexLength) return Array.Empty<AdminSessionView>();
        lock (gate)
        {
            Prune(now);
            var currentKey = KeyOf(token);
            if (!sessions.TryGetValue(currentKey, out var current)) return Array.Empty<AdminSessionView>();
            return sessions
                .Where(pair => string.Equals(pair.Value.Username, current.Username, StringComparison.Ordinal))
                .OrderByDescending(pair => pair.Value.CreatedAt)
                .Select(pair => new AdminSessionView(pair.Value.Id, pair.Value.Device, pair.Value.CreatedAt,
                    pair.Value.ExpiresAt, pair.Key == currentKey))
                .ToArray();
        }
    }

    public AdminSessionRevokeResult RevokeOther(string? token, string? id, DateTimeOffset now)
    {
        if (string.IsNullOrEmpty(token) || token.Length != TokenHexLength) return AdminSessionRevokeResult.Unauthorized;
        lock (gate)
        {
            Prune(now);
            var currentKey = KeyOf(token);
            if (!sessions.TryGetValue(currentKey, out var current)) return AdminSessionRevokeResult.Unauthorized;
            if (string.IsNullOrEmpty(id)) return AdminSessionRevokeResult.NotFound;
            string? targetKey = null;
            foreach (var pair in sessions)
            {
                if (!string.Equals(pair.Value.Username, current.Username, StringComparison.Ordinal)) continue;
                if (!string.Equals(pair.Value.Id, id, StringComparison.Ordinal)) continue;
                if (pair.Key == currentKey) return AdminSessionRevokeResult.Current;
                targetKey = pair.Key;
                break;
            }
            if (targetKey is null) return AdminSessionRevokeResult.NotFound;
            sessions.Remove(targetKey);
            return AdminSessionRevokeResult.Revoked;
        }
    }

    public int Count { get { lock (gate) return sessions.Count; } }

    private void Prune(DateTimeOffset now)
    {
        foreach (var key in sessions.Where(pair => pair.Value.ExpiresAt <= now).Select(pair => pair.Key).ToArray())
            sessions.Remove(key);
    }

    private void RemoveEarliest()
    {
        string? earliest = sessions.Count == 0 ? null : sessions.MinBy(pair => pair.Value.ExpiresAt).Key;
        if (earliest is not null) sessions.Remove(earliest);
    }

    private static string NewSessionId() =>
        Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant();

    private static string DeviceOf(string? userAgent)
    {
        var ua = userAgent ?? "";
        string os = ua.Contains("Windows", StringComparison.OrdinalIgnoreCase) ? "Windows"
            : ua.Contains("Android", StringComparison.OrdinalIgnoreCase) ? "Android"
            : ua.Contains("iPhone", StringComparison.OrdinalIgnoreCase) || ua.Contains("iPad", StringComparison.OrdinalIgnoreCase) || ua.Contains("iPod", StringComparison.OrdinalIgnoreCase) ? "iOS"
            : ua.Contains("Mac OS X", StringComparison.OrdinalIgnoreCase) || ua.Contains("Macintosh", StringComparison.OrdinalIgnoreCase) ? "macOS"
            : ua.Contains("Linux", StringComparison.OrdinalIgnoreCase) ? "Linux"
            : "其他系统";
        string browser = ua.Contains("Edg/", StringComparison.OrdinalIgnoreCase) || ua.Contains("EdgA/", StringComparison.OrdinalIgnoreCase) || ua.Contains("EdgiOS/", StringComparison.OrdinalIgnoreCase) ? "Edge"
            : ua.Contains("Firefox/", StringComparison.OrdinalIgnoreCase) || ua.Contains("FxiOS/", StringComparison.OrdinalIgnoreCase) ? "Firefox"
            : ua.Contains("Chrome/", StringComparison.OrdinalIgnoreCase) || ua.Contains("CriOS/", StringComparison.OrdinalIgnoreCase) ? "Chrome"
            : ua.Contains("Safari/", StringComparison.OrdinalIgnoreCase) ? "Safari"
            : "其他浏览器";
        return os + " · " + browser;
    }

    private static string KeyOf(string token) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
}
