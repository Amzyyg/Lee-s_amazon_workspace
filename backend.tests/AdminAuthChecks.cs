using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Yfn.Workbench.Api.Infrastructure;

namespace Yfn.Workbench.Checks;

// Focused, offline checks for the single-administrator login. No HTTP listener, no database, no private file: the same
// classes the endpoints use are driven with a synthetic credential built here, so every assertion proves behaviour
// (status of a decision, cookie attributes, token lifetime, throttle window, origin rule) instead of an HTTP 200.
public static class AdminAuthChecks
{
    private const string Password = "Synthetic-Check-Password-1";
    private static readonly DateTimeOffset T0 = new(2026, 1, 1, 8, 0, 0, TimeSpan.Zero);

    public static void Run(Action<bool, string> assert)
    {
        // ---------------------------------------------------------------- credential file (B1: fail closed)
        var salt = RandomNumberGenerator.GetBytes(16);
        var hash = Derive(Password, salt, 100_000);
        var validJson = CredentialJson("admin", 100_000, salt, hash);
        var credential = AdminLoginFile.TryParse(validJson, out var reason);
        assert(credential is not null && reason == "ok", "A complete salted credential file is accepted");
        assert(credential!.Username == "admin" && credential.Iterations == 100_000 &&
               credential.Salt.Length == 16 && credential.Hash.Length == 32, "Parsed credential keeps username, iterations, salt and hash");
        assert(!validJson.Contains(Password, StringComparison.Ordinal), "The stored credential never contains the plain password");
        assert(AdminLoginFile.TryParse("", out _) is null, "Empty file is rejected");
        assert(AdminLoginFile.TryParse("[]", out _) is null, "Non-object JSON is rejected");
        assert(AdminLoginFile.TryParse("null", out _) is null, "JSON null is rejected");
        assert(AdminLoginFile.TryParse(CredentialJson("admin", 100_000, salt, hash, version: 2), out _) is null,
            "An unknown version is rejected instead of being guessed");
        assert(AdminLoginFile.TryParse(CredentialJson("admin", 100_000, salt, hash, algorithm: "pbkdf2-sha1"), out _) is null,
            "An unknown algorithm is rejected");
        assert(AdminLoginFile.TryParse(CredentialJson("admin", 99_999, salt, hash), out _) is null,
            "An under-strength iteration count is rejected");
        assert(AdminLoginFile.TryParse(CredentialJson("admin", 2_000_001, salt, hash), out _) is null,
            "An over-large iteration count is rejected");
        assert(AdminLoginFile.TryParse(CredentialJson("admin", 100_000, salt[..8], hash), out _) is null,
            "A short salt is rejected");
        var absentRoot = Path.Combine(Path.GetTempPath(), "yfn-admin-check-" + Guid.NewGuid().ToString("N"), "root");
        assert(AdminLoginFile.TryLoad(AdminLoginFile.PathFor(absentRoot), out var absentReason) is null &&
               absentReason == "absent", "A missing admin-login.json reads as absent, not as an empty account");
        assert(AdminLoginFile.TryParse(CredentialJson("admin", 100_000, salt, hash[..16]), out _) is null,
            "A short hash is rejected");
        assert(AdminLoginFile.TryParse(CredentialJson("ad\nmin", 100_000, salt, hash), out _) is null,
            "A control character in the username is rejected");
        assert(AdminLoginFile.TryParse(CredentialJson(new string('a', 65), 100_000, salt, hash), out _) is null,
            "An over-long username is rejected");
        assert(AdminLoginFile.TryParse("{\"version\":1,\"algorithm\":\"pbkdf2-sha256\",\"iterations\":100000," +
               "\"username\":\"admin\",\"salt\":\"%%%\",\"hash\":\"%%%\"}", out _) is null, "Non-base64 salt or hash is rejected");
        assert(AdminPasswordVerifier.Iterations >= AdminCredential.MinimumIterations &&
               AdminPasswordVerifier.Iterations <= AdminCredential.MaximumIterations,
            "The setup iteration count is inside the accepted range");

        // ---------------------------------------------------------------- password verification (B2)
        assert(AdminPasswordVerifier.Verify(credential, "admin", Password), "The correct password verifies");
        assert(!AdminPasswordVerifier.Verify(credential, "admin", Password + "x"), "A wrong password does not verify");
        assert(!AdminPasswordVerifier.Verify(credential, "Admin", Password), "The username is case-sensitive");
        assert(!AdminPasswordVerifier.Verify(credential, "admin", ""), "An empty password does not verify");
        var corrupted = credential.Hash.ToArray();
        corrupted[0] ^= 0xFF;
        assert(!AdminPasswordVerifier.Verify(credential with { Hash = corrupted }, "admin", Password),
            "A single changed hash byte fails verification");
        var otherSaltVerifies = AdminPasswordVerifier.Verify(credential with { Salt = RandomNumberGenerator.GetBytes(16) }, "admin", Password);
        assert(!otherSaltVerifies, "The hash is bound to its salt");
        assert(!AdminPasswordVerifier.Verify(credential, "admin", Password + "\n"), "A password with a trailing newline is a different password");

        // ---------------------------------------------------------------- session store (B2: fixed 12 h, opaque, revocable)
        var sessions = new AdminSessionStore();
        var (token, session) = sessions.Create("admin", T0);
        assert(token.Length == 64 && AdminSessionCookie.IsToken(token), "The session token is 64 opaque hex characters");
        assert(session.Username == "admin" && session.ExpiresAt == T0.AddHours(12), "A session expires exactly 12 hours after login");
        assert(AdminSessionStore.Lifetime == TimeSpan.FromHours(12), "The session lifetime constant is 12 hours (no remember-me)");
        assert(sessions.Validate(token, T0)?.Username == "admin", "The session token validates immediately");
        assert(sessions.Validate(token, T0.AddHours(11).AddMinutes(59)) is not null, "The session is still valid shortly before expiry");
        assert(sessions.Validate(token, T0.AddHours(11).AddMinutes(59))!.ExpiresAt == T0.AddHours(12),
            "Validation does not slide the expiry");
        assert(sessions.Validate(token, T0.AddHours(12).AddSeconds(1)) is null, "The session is refused after 12 hours");
        assert(sessions.Validate(token.ToUpperInvariant(), T0) is null, "The opaque token is matched byte for byte, not case-insensitively");
        assert(sessions.Validate(null, T0) is null && sessions.Validate("", T0) is null && sessions.Validate("short", T0) is null,
            "An absent or malformed token never validates");
        assert(sessions.Validate(new string('a', 64), T0) is null, "An invented token of the right length does not validate");
        var restarted = new AdminSessionStore();
        assert(restarted.Validate(token, T0) is null, "A store restart (process restart) loses the session");
        var revocable = sessions.Create("admin", T0);
        assert(sessions.Revoke(revocable.Token) && sessions.Validate(revocable.Token, T0) is null, "Logout revokes the token");
        assert(!sessions.Revoke(revocable.Token), "A second logout of the same token reports no live session");
        var second = sessions.Create("admin", T0);
        assert(second.Token != token, "Each login gets a fresh token");
        var bounded = new AdminSessionStore();
        for (var index = 0; index < AdminSessionStore.MaximumSessions + 10; index++) bounded.Create("admin", T0);
        assert(bounded.Count == AdminSessionStore.MaximumSessions, "The in-memory session store is bounded");

        // ---------------------------------------------------------------- throttle (B5)
        var throttle = new AdminLoginThrottle();
        assert(throttle.RetryAfter("127.0.0.1", T0) is null, "A fresh client bucket may try");
        for (var index = 0; index < AdminLoginThrottle.MaximumFailures; index++) throttle.RecordFailure("127.0.0.1", T0);
        var blocked = throttle.RetryAfter("127.0.0.1", T0);
        assert(blocked is not null && blocked <= AdminLoginThrottle.Window && blocked > TimeSpan.Zero,
            "Five failures block the client for the rest of the window");
        assert(throttle.RetryAfter("127.0.0.1", T0 + AdminLoginThrottle.Window) is null,
            "The block clears after the window");
        throttle.RecordSuccess("127.0.0.1");
        assert(throttle.RetryAfter("127.0.0.1", T0) is null, "A success clears the failure counter");
        for (var index = 0; index < AdminLoginThrottle.MaximumFailures - 1; index++) throttle.RecordFailure("10.0.0.9", T0);
        assert(throttle.RetryAfter("10.0.0.9", T0) is null, "One client's failures do not block another client");
        for (var index = 0; index < AdminLoginThrottle.MaximumKeys + 20; index++) throttle.RecordFailure("k" + index, T0);
        assert(throttle.Count <= AdminLoginThrottle.MaximumKeys, "The throttle table is bounded");

        // The bucket is the client, never the submitted username: rotating the username must not yield fresh tries.
        var rotating = new AdminAuthService(credential);
        var rotatedStatuses = new List<AdminLoginStatus>();
        for (var index = 0; index < AdminLoginThrottle.MaximumFailures + 1; index++)
            rotatedStatuses.Add(rotating.Login("user" + index, "wrong-password", "127.0.0.1", T0).Status);
        assert(rotatedStatuses.Take(AdminLoginThrottle.MaximumFailures).All(status => status == AdminLoginStatus.InvalidCredentials),
            "The first five failures are reported as invalid credentials");
        assert(rotatedStatuses[^1] == AdminLoginStatus.Throttled,
            "The sixth attempt with yet another username is throttled instead of getting a fresh bucket");
        var rotatedCorrect = rotating.Login("admin", Password, "127.0.0.1", T0);
        assert(rotatedCorrect.Status == AdminLoginStatus.Throttled && rotatedCorrect.Token is null,
            "After rotated failures even the correct password is throttled on the same client");

        // ---------------------------------------------------------------- cookie (B2)
        var expires = T0.AddHours(12);
        var insecure = AdminSessionCookie.Build(token, expires, T0, secure: false);
        var secure = AdminSessionCookie.Build(token, expires, T0, secure: true);
        assert(insecure.StartsWith(AdminSessionCookie.Name + "=" + token + ";", StringComparison.Ordinal),
            "The cookie carries exactly the session token");
        assert(insecure.Contains("HttpOnly", StringComparison.Ordinal) &&
               insecure.Contains("SameSite=Strict", StringComparison.Ordinal) &&
               insecure.Contains("Path=/", StringComparison.Ordinal), "The cookie is HttpOnly, SameSite=Strict and Path=/");
        assert(insecure.Contains("Max-Age=43200", StringComparison.Ordinal), "The cookie's Max-Age is the 12-hour session lifetime");
        assert(!insecure.Contains("Secure", StringComparison.Ordinal),
            "Plain local HTTP omits Secure (documented exception)");
        assert(secure.Contains("; Secure", StringComparison.Ordinal), "An HTTPS request gets the Secure attribute");
        var cleared = AdminSessionCookie.Expire(secure: true);
        assert(cleared.Contains(AdminSessionCookie.Name + "=;", StringComparison.Ordinal) &&
               cleared.Contains("Max-Age=0", StringComparison.Ordinal) &&
               cleared.Contains("HttpOnly", StringComparison.Ordinal) &&
               cleared.Contains("; Secure", StringComparison.Ordinal), "Logout clears the cookie with Max-Age=0 and Secure over HTTPS");
        assert(AdminSessionCookie.Read("other=1; " + AdminSessionCookie.Name + "=" + token + "; more=2") == token,
            "The session cookie is found among other cookies");
        assert(AdminSessionCookie.Read(AdminSessionCookie.Name + "=" + token + "; " + AdminSessionCookie.Name + "=" + token) is null,
            "A repeated session cookie is refused instead of picking one");
        assert(AdminSessionCookie.Read(null) is null && AdminSessionCookie.Read("") is null &&
               AdminSessionCookie.Read(AdminSessionCookie.Name + "=") is null, "An absent or empty cookie reads as no session");
        assert(AdminSessionCookie.Read(AdminSessionCookie.Name + "=" + token + new string('a', 9_000)) is null,
            "An over-long cookie header is refused before parsing");
        assert(AdminSessionCookie.Read("yfn_admin_session_probe=" + token) is null, "A look-alike cookie name is not accepted");

        // ---------------------------------------------------------------- same-origin guard (B5)
        assert(AdminRequestGuard.SameOriginAllowed("http://127.0.0.1:5174", null, "127.0.0.1:5174", false),
            "The exact same origin is accepted");
        assert(AdminRequestGuard.SameOriginAllowed("http://127.0.0.1:5174", "same-origin", "127.0.0.1:5174", false),
            "Same-origin fetch metadata with the same origin is accepted");
        assert(!AdminRequestGuard.SameOriginAllowed("http://127.0.0.1:5174", "cross-site", "127.0.0.1:5174", false),
            "Cross-site fetch metadata is refused");
        assert(!AdminRequestGuard.SameOriginAllowed("http://127.0.0.1:5174", "same-site", "127.0.0.1:5174", false),
            "Same-site fetch metadata is refused");
        assert(!AdminRequestGuard.SameOriginAllowed("http://evil.example", null, "127.0.0.1:5174", false),
            "A foreign origin is refused");
        assert(!AdminRequestGuard.SameOriginAllowed("http://127.0.0.1:5175", null, "127.0.0.1:5174", false),
            "A different port is refused");
        assert(!AdminRequestGuard.SameOriginAllowed("https://127.0.0.1:5174", null, "127.0.0.1:5174", false),
            "A different scheme is refused");
        assert(AdminRequestGuard.SameOriginAllowed("https://127.0.0.1:5174", null, "127.0.0.1:5174", true),
            "An HTTPS origin matches only when the request itself is HTTPS (forwarded scheme)");
        assert(!AdminRequestGuard.SameOriginAllowed("null", null, "127.0.0.1:5174", false),
            "The opaque 'null' origin is refused");
        assert(!AdminRequestGuard.SameOriginAllowed("not a url", null, "127.0.0.1:5174", false),
            "An unparsable origin is refused");
        assert(AdminRequestGuard.SameOriginAllowed(null, null, "127.0.0.1:5174", false),
            "An absent origin from a non-browser client is accepted");
        assert(AdminRequestGuard.SameOriginAllowed(null, "same-origin", "127.0.0.1:5174", false),
            "An absent origin with same-origin fetch metadata is accepted");
        assert(!AdminRequestGuard.SameOriginAllowed(null, "cross-site", "127.0.0.1:5174", false),
            "An absent origin with cross-site fetch metadata is refused");
        assert(!AdminRequestGuard.SameOriginAllowed("http://127.0.0.1:5174", null, "", false),
            "An origin without a request host is refused");

        // ---------------------------------------------------------------- login request body (B5)
        assert(AdminLoginRequest.TryParse("{\"username\":\"admin\",\"password\":\"x\"}", out var parsedUser, out var parsedPassword) &&
               parsedUser == "admin" && parsedPassword == "x", "A bounded username/password body is accepted");
        assert(AdminLoginRequest.TryParse("{\"username\":\"admin\",\"password\":\"x\",\"extra\":1}", out _, out _),
            "An unknown extra member does not break the request");
        assert(!AdminLoginRequest.TryParse("{\"username\":\"admin\"}", out _, out _) &&
               !AdminLoginRequest.TryParse("{\"password\":\"x\"}", out _, out _), "Both members are required");
        assert(!AdminLoginRequest.TryParse("{\"username\":1,\"password\":\"x\"}", out _, out _),
            "A non-string username is refused");
        assert(!AdminLoginRequest.TryParse("{\"username\":\"\",\"password\":\"x\"}", out _, out _) &&
               !AdminLoginRequest.TryParse("{\"username\":\"admin\",\"password\":\"\"}", out _, out _),
            "Empty values are refused");
        assert(!AdminLoginRequest.TryParse("{\"username\":\"" + new string('a', 65) + "\",\"password\":\"x\"}", out _, out _),
            "An over-long username is refused before hashing");
        assert(!AdminLoginRequest.TryParse("{\"username\":\"admin\",\"password\":\"" + new string('p', 257) + "\"}", out _, out _),
            "An over-long password is refused before hashing");
        assert(!AdminLoginRequest.TryParse("{\"username\":\"ad\\u0000min\",\"password\":\"x\"}", out _, out _),
            "A control character in the username is refused");
        assert(!AdminLoginRequest.TryParse("{not json", out _, out _), "Invalid JSON is refused");

        // ---------------------------------------------------------------- service decisions (B1, B2, B5)
        var notConfigured = new AdminAuthService(credential: null);
        assert(!notConfigured.Configured, "Without a credential file the service reports not configured");
        var refused = notConfigured.Login("admin", Password, "127.0.0.1", T0);
        assert(refused.Status == AdminLoginStatus.NotConfigured && refused.Token is null && refused.Session is null,
            "An uninitialized account refuses every login and creates no session");
        assert(notConfigured.Current(new string('a', 64), T0) is null, "No session exists while the account is unconfigured");

        var auth = new AdminAuthService(credential);
        assert(auth.Configured, "A parsed credential makes the service configured");
        var wrong = auth.Login("admin", "wrong-password", "127.0.0.1", T0);
        assert(wrong.Status == AdminLoginStatus.InvalidCredentials && wrong.Token is null,
            "A wrong password is reported as invalid credentials without a token");
        var wrongUser = auth.Login("operator", Password, "127.0.0.1", T0);
        assert(wrongUser.Status == AdminLoginStatus.InvalidCredentials,
            "A wrong username gets the same generic result as a wrong password");
        var success = auth.Login("admin", Password, "127.0.0.1", T0);
        assert(success.Status == AdminLoginStatus.Succeeded && success.Token is not null && success.Session is not null,
            "The correct password creates a session");
        assert(success.Session!.ExpiresAt == T0.AddHours(12), "The login result carries the exact 12-hour expiry");
        assert(auth.Current(success.Token, T0) is not null && auth.Current(success.Token, T0.AddHours(11).AddMinutes(59)) is not null,
            "The created session stays valid inside its 12-hour lifetime");
        assert(auth.Logout(success.Token) && auth.Current(success.Token, T0) is null, "Logout invalidates the live session");
        assert(auth.Logout(success.Token) == false, "Repeating logout is idempotent and harmless");

        var throttled = new AdminAuthService(credential);
        for (var index = 0; index < AdminLoginThrottle.MaximumFailures; index++)
            throttled.Login("admin", "wrong-password", "127.0.0.1", T0);
        var blockedLogin = throttled.Login("admin", Password, "127.0.0.1", T0);
        assert(blockedLogin.Status == AdminLoginStatus.Throttled && blockedLogin.Token is null &&
               blockedLogin.RetryAfter is { } retryDelay && retryDelay > TimeSpan.Zero,
            "After five failures even the correct password is throttled with a retry delay");
        var afterWindow = throttled.Login("admin", Password, "127.0.0.1", T0 + AdminLoginThrottle.Window);
        assert(afterWindow.Status == AdminLoginStatus.Succeeded, "The throttle window ends and the correct password works again");
        var otherClient = throttled.Login("admin", Password, "10.0.0.9", T0);
        assert(otherClient.Status == AdminLoginStatus.Succeeded, "A different client key is throttled independently");
        var partial = new AdminAuthService(credential);
        for (var index = 0; index < AdminLoginThrottle.MaximumFailures - 1; index++)
            partial.Login("admin", "wrong-password", "127.0.0.1", T0);
        assert(partial.Login("admin", Password, "127.0.0.1", T0).Status == AdminLoginStatus.Succeeded,
            "Fewer than five failures do not block the correct password");
    }

    private static byte[] Derive(string password, byte[] salt, int iterations) =>
        Rfc2898DeriveBytes.Pbkdf2(Encoding.UTF8.GetBytes(password), salt, iterations, HashAlgorithmName.SHA256, 32);

    private static string CredentialJson(string username, int iterations, byte[] salt, byte[] hash,
        int version = 1, string algorithm = "pbkdf2-sha256") => JsonSerializer.Serialize(new
        {
            version,
            algorithm,
            iterations,
            username,
            salt = Convert.ToBase64String(salt),
            hash = Convert.ToBase64String(hash),
            createdAt = "2026-01-01T00:00:00Z"
        });
}
