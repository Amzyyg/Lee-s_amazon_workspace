using System.Net;
using Microsoft.AspNetCore.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Yfn.Workbench.Api.Infrastructure;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Checks;

// REAL HTTP evidence for the administrator login, on an isolated loopback port inside this check process.
//
// Nothing of the production application is instantiated: no appsettings, no private file (the synthetic salted credential
// lives only in memory of this run), no database, no model, no Agent. The app is a minimal WebApplication that mounts the
// production endpoint module (MapAdminAuthQueries) and the production request guards (AdminAuthPipeline - the very
// methods Program.cs uses), then a fake probe /api/test/probe. That is why these assertions can prove status codes,
// cookie attributes, JSON shapes and guard ordering instead of only "the code compiles".
public static class AdminAuthHttpChecks
{
    private const string Password = "Synthetic-Http-Check-Password-1";
    private const string TransportKey = "http-check-transport-key";
    private const int Iterations = 100_000;

    public static void Run(Action<bool, string> assert) => RunAsync(assert).GetAwaiter().GetResult();

    private static async Task RunAsync(Action<bool, string> assert)
    {
        var salt = RandomNumberGenerator.GetBytes(16);
        var hash = Rfc2898DeriveBytes.Pbkdf2(Encoding.UTF8.GetBytes(Password), salt, Iterations,
            HashAlgorithmName.SHA256, 32);
        var credential = new AdminCredential("admin", Iterations, salt, hash);

        // ---------------------------------------------------------------- B1: uninitialized account fails closed
        await using (var app = await StartAsync(null))
        {
            using var client = NewClient(app, withKey: true);
            var session = await GetAsync(client, "/api/auth/session");
            assert(session.Status == 200, "Unconfigured GET /api/auth/session is 200");
            var body = Parse(session.Body);
            assert(!body.GetProperty("configured").GetBoolean(), "Unconfigured session reports configured:false");
            assert(!body.GetProperty("authenticated").GetBoolean(), "Unconfigured session reports authenticated:false");
            assert(body.GetProperty("username").ValueKind == JsonValueKind.Null &&
                   body.GetProperty("expiresAt").ValueKind == JsonValueKind.Null,
                "Unconfigured session exposes no username and no expiry");
            assert(session.CacheControl == "no-store", "Session is never cached");
            assert(session.SetCookies.Count == 0, "Unconfigured session sets no cookie");

            var login = await PostJsonAsync(client, "/api/auth/login", new { username = "admin", password = Password });
            assert(login.Status == 503, "Login on an uninitialized account is 503");
            var loginBody = Parse(login.Body);
            assert(loginBody.GetProperty("code").GetString() == "adminNotConfigured", "Login answers adminNotConfigured");
            assert(login.SetCookies.Count == 0, "An uninitialized login sets no cookie");
            assert(!login.Body.Contains(Password, StringComparison.Ordinal), "The 503 body never repeats the password");

            var verify = await GetAsync(client, "/api/auth/verify");
            assert(verify.Status == 401, "Verify without a session is 401");

            var probe = await GetAsync(client, "/api/test/probe");
            assert(probe.Status == 401, "A protected API without a session is 401");
            assert(Parse(probe.Body).GetProperty("code").GetString() == "loginRequired", "The 401 body is loginRequired JSON");
            assert(!probe.Body.TrimStart().StartsWith('<'), "The 401 body is JSON, not a login page");

            var health = await GetAsync(NewClient(app, withKey: false), "/api/health");
            assert(health.Status == 200, "The health probe stays reachable without the transport key");

            var withoutKey = await GetAsync(NewClient(app, withKey: false), "/api/auth/session");
            assert(withoutKey.Status == 401, "An auth call without the local transport key is rejected");
        }

        // ---------------------------------------------------------------- B2/B5: configured account over real HTTP
        await using (var app = await StartAsync(credential))
        {
            using var client = NewClient(app, withKey: true);
            var anonymous = Parse((await GetAsync(client, "/api/auth/session")).Body);
            assert(anonymous.GetProperty("configured").GetBoolean() &&
                   !anonymous.GetProperty("authenticated").GetBoolean(),
                "A configured account reports configured:true and authenticated:false before login");

            var wrong = await PostJsonAsync(client, "/api/auth/login", new { username = "admin", password = "wrong-password" });
            assert(wrong.Status == 401, "A wrong password is 401");
            var wrongBody = Parse(wrong.Body);
            assert(wrongBody.GetProperty("code").GetString() == "invalidCredentials", "A wrong password is invalidCredentials");
            assert(wrongBody.GetProperty("message").GetString() == "账号或密码错误", "The error message is the generic one");
            assert(wrong.SetCookies.Count == 0, "A failed login sets no cookie");
            assert(!wrong.Body.Contains("wrong-password", StringComparison.Ordinal), "A failed login never echoes the password");

            var wrongUser = await PostJsonAsync(client, "/api/auth/login", new { username = "operator", password = Password });
            assert(wrongUser.Status == 401 &&
                   Parse(wrongUser.Body).GetProperty("message").GetString() == "账号或密码错误",
                "A wrong username gets the identical generic answer");

            var login = await PostJsonAsync(client, "/api/auth/login", new { username = "admin", password = Password });
            assert(login.Status == 200, "The correct password logs in with 200");
            var loginBody = Parse(login.Body);
            assert(loginBody.GetProperty("authenticated").GetBoolean() &&
                   loginBody.GetProperty("username").GetString() == "admin", "The login response is the session shape");
            var expiresAt = loginBody.GetProperty("expiresAt").GetString();
            assert(expiresAt is not null && DateTimeOffset.TryParse(expiresAt, out var expiry) &&
                   Math.Abs((expiry - DateTimeOffset.UtcNow.AddHours(12)).TotalMinutes) < 5,
                "The reported expiry is the fixed 12-hour lifetime");
            assert(!login.Body.Contains(Convert.ToBase64String(hash), StringComparison.Ordinal) &&
                   !login.Body.Contains(Password, StringComparison.Ordinal),
                "Neither the password nor the stored hash is ever returned");

            var setCookie = login.SetCookies.SingleOrDefault();
            assert(setCookie is not null, "Login sets exactly one cookie");
            var cookie = setCookie!;
            assert(cookie.StartsWith(AdminSessionCookie.Name + "=", StringComparison.Ordinal), "The cookie name is the session cookie");
            var token = cookie[(AdminSessionCookie.Name.Length + 1)..cookie.IndexOf(';')];
            assert(AdminSessionCookie.IsToken(token), "The cookie value is an opaque 64-character token");
            assert(cookie.Contains("; HttpOnly", StringComparison.Ordinal), "The cookie is HttpOnly");
            assert(cookie.Contains("SameSite=Strict", StringComparison.Ordinal), "The cookie is SameSite=Strict");
            assert(cookie.Contains("; Path=/", StringComparison.Ordinal), "The cookie is Path=/");
            assert(cookie.Contains("Max-Age=43200", StringComparison.Ordinal), "The cookie's Max-Age is the 12-hour lifetime");
            assert(!cookie.Contains("Secure", StringComparison.Ordinal), "Plain loopback HTTP omits Secure (documented exception)");
            assert(!login.Body.Contains(token, StringComparison.Ordinal), "The token is only in the cookie, never in the body");

            var session = await GetAsync(client, "/api/auth/session", cookie);
            var sessionBody = Parse(session.Body);
            assert(session.Status == 200 && sessionBody.GetProperty("authenticated").GetBoolean() &&
                   sessionBody.GetProperty("username").GetString() == "admin",
                "The cookie authenticates GET /api/auth/session");

            var verify = await GetAsync(client, "/api/auth/verify", cookie);
            assert(verify.Status == 204, "The gateway verify answers 204 for a live session");
            assert(verify.Body.Length == 0, "Verify returns no body and therefore no account detail");

            var probe = await GetAsync(client, "/api/test/probe", cookie);
            assert(probe.Status == 200 && Parse(probe.Body).GetProperty("ok").GetBoolean(),
                "A protected API call succeeds with the session cookie");
            assert(probe.CacheControl == "no-store", "Authenticated responses stay no-store");

            var noCookie = await GetAsync(client, "/api/test/probe");
            assert(noCookie.Status == 401 && Parse(noCookie.Body).GetProperty("code").GetString() == "loginRequired",
                "The same protected API without the cookie is 401 loginRequired");

            var forged = await GetAsync(client, "/api/test/probe", "yfn_admin_session=" + new string('a', 64));
            assert(forged.Status == 401, "An invented token of the right shape does not authenticate");

            // Same-origin login accepted on a non-default port: the ephemeral port itself is the Host here.
            var sameOrigin = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login")
            {
                Content = JsonContent(new { username = "admin", password = Password })
            };
            sameOrigin.Headers.TryAddWithoutValidation("Origin", app.Origin);
            sameOrigin.Headers.TryAddWithoutValidation("Sec-Fetch-Site", "same-origin");
            var sameOriginResponse = await SendAsync(client, sameOrigin);
            assert(sameOriginResponse.Status == 200,
                "A same-origin login is accepted when the Host carries a non-default port (" + app.Origin + ")");

            var foreignOrigin = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login")
            {
                Content = JsonContent(new { username = "admin", password = Password })
            };
            foreignOrigin.Headers.TryAddWithoutValidation("Origin", "http://127.0.0.1:1");
            var foreignResponse = await SendAsync(client, foreignOrigin);
            assert(foreignResponse.Status == 403 &&
                   Parse(foreignResponse.Body).GetProperty("code").GetString() == "originRejected",
                "A login whose Origin is a different authority is 403 originRejected");

            var crossSite = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login")
            {
                Content = JsonContent(new { username = "admin", password = Password })
            };
            crossSite.Headers.TryAddWithoutValidation("Sec-Fetch-Site", "cross-site");
            var crossSiteResponse = await SendAsync(client, crossSite);
            assert(crossSiteResponse.Status == 403, "A cross-site login is refused before any password work");

            var logout = await SendAsync(client, new HttpRequestMessage(HttpMethod.Post, "/api/auth/logout")
            {
                Headers = { { "Cookie", cookie } }
            });
            assert(logout.Status == 200 && Parse(logout.Body).GetProperty("ok").GetBoolean(), "Logout is 200 {ok:true}");
            var cleared = logout.SetCookies.SingleOrDefault() ?? "";
            assert(cleared.StartsWith(AdminSessionCookie.Name + "=;", StringComparison.Ordinal) &&
                   cleared.Contains("Max-Age=0", StringComparison.Ordinal), "Logout clears the cookie");

            var afterLogout = await GetAsync(client, "/api/auth/verify", cookie);
            assert(afterLogout.Status == 401, "The revoked token no longer verifies");
            var probeAfterLogout = await GetAsync(client, "/api/test/probe", cookie);
            assert(probeAfterLogout.Status == 401, "The revoked token no longer reaches a protected API");

            var repeatedLogout = await SendAsync(client, new HttpRequestMessage(HttpMethod.Post, "/api/auth/logout"));
            assert(repeatedLogout.Status == 200 && Parse(repeatedLogout.Body).GetProperty("ok").GetBoolean(),
                "Logout without a session is idempotent");

            // The internal-service marker is only honoured after the transport guard; it cannot be used by a caller that
            // does not already hold the gateway key, and it never opens the auth endpoints.
            var forgedInternal = new HttpRequestMessage(HttpMethod.Get, "/api/test/probe");
            forgedInternal.Headers.TryAddWithoutValidation(AdminAuthPipeline.InternalServiceHeader, "agent");
            var forgedInternalResponse = await SendAsync(NewClient(app, withKey: false), forgedInternal);
            assert(forgedInternalResponse.Status == 401,
                "A browser-style internal-service marker without the transport key is rejected");

            var internalCall = new HttpRequestMessage(HttpMethod.Get, "/api/test/probe");
            internalCall.Headers.TryAddWithoutValidation(AdminAuthPipeline.InternalServiceHeader, "agent");
            var internalResponse = await SendAsync(client, internalCall);
            assert(internalResponse.Status == 200,
                "The gateway-marked internal call reads a business path without a person's cookie");
        }

        // ---------------------------------------------------------------- B5: rotating usernames share one bucket
        await using (var app = await StartAsync(credential))
        {
            using var client = NewClient(app, withKey: true);
            var statuses = new List<int>();
            for (var index = 0; index < AdminLoginThrottle.MaximumFailures + 1; index++)
                statuses.Add((await PostJsonAsync(client, "/api/auth/login",
                    new { username = "rotated" + index, password = "wrong-password" })).Status);
            assert(statuses.Take(AdminLoginThrottle.MaximumFailures).All(status => status == 401),
                "The first five rotated-username failures are 401");
            assert(statuses[^1] == 429, "The sixth rotated-username attempt is 429, not a fresh bucket");

            var throttled = await PostJsonAsync(client, "/api/auth/login", new { username = "admin", password = Password });
            assert(throttled.Status == 429, "Even the correct password is throttled inside the window");
            assert(Parse(throttled.Body).GetProperty("code").GetString() == "tooManyAttempts", "The throttle answer is tooManyAttempts");
            assert(int.TryParse(throttled.RetryAfter, out var retryAfter) && retryAfter > 0 && retryAfter <= 300,
                "The throttle answer carries a bounded Retry-After");
            assert(throttled.SetCookies.Count == 0, "A throttled login sets no cookie");
        }

        // ---------------------------------------------------------------- B6: device list and remote revoke
        await using (var app = await StartAsync(credential))
        {
            using var client = NewClient(app, withKey: true);
            const string windowsChrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36";
            const string androidChrome = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36";

            var firstLogin = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login")
            {
                Content = JsonContent(new { username = "admin", password = Password })
            };
            firstLogin.Headers.TryAddWithoutValidation("User-Agent", windowsChrome);
            var firstReply = await SendAsync(client, firstLogin);
            assert(firstReply.Status == 200, "The first device login succeeds");
            var firstCookie = firstReply.SetCookies.Single();

            var secondLogin = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login")
            {
                Content = JsonContent(new { username = "admin", password = Password })
            };
            secondLogin.Headers.TryAddWithoutValidation("User-Agent", androidChrome);
            var secondReply = await SendAsync(client, secondLogin);
            assert(secondReply.Status == 200, "The second device login succeeds");
            var secondCookie = secondReply.SetCookies.Single();

            var tokenFirst = firstCookie[(AdminSessionCookie.Name.Length + 1)..firstCookie.IndexOf(';')];
            var tokenSecond = secondCookie[(AdminSessionCookie.Name.Length + 1)..secondCookie.IndexOf(';')];

            var devices = await GetAsync(client, "/api/auth/devices", firstCookie);
            assert(devices.Status == 200, "Listing devices with a live session is 200");
            assert(devices.CacheControl == "no-store", "The device list is never cached");
            var list = Parse(devices.Body).GetProperty("devices");
            assert(list.ValueKind == JsonValueKind.Array && list.GetArrayLength() == 2,
                "Two logins appear as two devices");
            foreach (var entry in list.EnumerateArray())
            {
                assert(entry.GetProperty("id").GetString() is { Length: > 0 } &&
                       entry.GetProperty("device").GetString() is { Length: > 0 } &&
                       DateTimeOffset.TryParse(entry.GetProperty("createdAt").GetString(), out _) &&
                       DateTimeOffset.TryParse(entry.GetProperty("expiresAt").GetString(), out _) &&
                       entry.GetProperty("current").ValueKind is JsonValueKind.True or JsonValueKind.False,
                    "Each device exposes id, device, createdAt, expiresAt and current");
            }
            var current = list.EnumerateArray().Single(entry => entry.GetProperty("current").GetBoolean());
            var other = list.EnumerateArray().Single(entry => !entry.GetProperty("current").GetBoolean());
            assert(current.GetProperty("device").GetString() == "Windows · Chrome" &&
                   other.GetProperty("device").GetString() == "Android · Chrome",
                "The device label is derived from the User-Agent");
            assert(current.GetProperty("id").GetString() != other.GetProperty("id").GetString(),
                "Each device has its own id");
            assert(!devices.Body.Contains(tokenFirst, StringComparison.Ordinal) &&
                   !devices.Body.Contains(tokenSecond, StringComparison.Ordinal) &&
                   !devices.Body.Contains(Convert.ToBase64String(hash), StringComparison.Ordinal) &&
                   !devices.Body.Contains(Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(tokenFirst))), StringComparison.OrdinalIgnoreCase) &&
                   !devices.Body.Contains(Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(tokenSecond))), StringComparison.OrdinalIgnoreCase) &&
                   !devices.Body.Contains(windowsChrome, StringComparison.Ordinal) &&
                   !devices.Body.Contains(androidChrome, StringComparison.Ordinal),
                "The device list never discloses tokens, the stored hash or the raw User-Agent");

            var noCookieDevices = await GetAsync(client, "/api/auth/devices");
            assert(noCookieDevices.Status == 401 &&
                   Parse(noCookieDevices.Body).GetProperty("code").GetString() == "loginRequired",
                "Listing devices without a cookie is 401 loginRequired");
            assert(noCookieDevices.CacheControl == "no-store", "An unauthenticated device list is never cached");

            var otherId = other.GetProperty("id").GetString()!;
            var foreignRevoke = new HttpRequestMessage(HttpMethod.Post, "/api/auth/devices/" + otherId + "/revoke")
            {
                Headers = { { "Cookie", firstCookie } }
            };
            foreignRevoke.Headers.TryAddWithoutValidation("Origin", "http://127.0.0.1:1");
            var foreignRevokeReply = await SendAsync(client, foreignRevoke);
            assert(foreignRevokeReply.Status == 403 &&
                   Parse(foreignRevokeReply.Body).GetProperty("code").GetString() == "originRejected",
                "Revoking a device from another origin is 403 originRejected");
            assert(foreignRevokeReply.CacheControl == "no-store", "A cross-origin revoke is never cached");

            var selfId = current.GetProperty("id").GetString()!;
            var selfRevoke = new HttpRequestMessage(HttpMethod.Post, "/api/auth/devices/" + selfId + "/revoke")
            {
                Headers = { { "Cookie", firstCookie } }
            };
            var selfReply = await SendAsync(client, selfRevoke);
            assert(selfReply.Status == 400 &&
                   Parse(selfReply.Body).GetProperty("code").GetString() == "invalidRequest",
                "Revoking the current session is rejected");
            assert(selfReply.CacheControl == "no-store", "The rejected self revoke is never cached");
            assert((await GetAsync(client, "/api/auth/verify", firstCookie)).Status == 204,
                "Rejecting the self revoke keeps the acting session live");

            var revoke = new HttpRequestMessage(HttpMethod.Post, "/api/auth/devices/" + otherId + "/revoke")
            {
                Headers = { { "Cookie", firstCookie } }
            };
            var revokeReply = await SendAsync(client, revoke);
            assert(revokeReply.Status == 200 && Parse(revokeReply.Body).GetProperty("ok").GetBoolean(),
                "Revoking another device is 200 {ok:true}");
            assert(revokeReply.CacheControl == "no-store", "The revoke response is never cached");
            assert((await GetAsync(client, "/api/auth/verify", secondCookie)).Status == 401,
                "The revoked device's old cookie no longer verifies");
            assert((await GetAsync(client, "/api/auth/verify", firstCookie)).Status == 204,
                "The acting session remains live after revoking another device");
        }
    }

    private sealed record TestApp(WebApplication App, string Origin) : IAsyncDisposable
    {
        public ValueTask DisposeAsync() => App.DisposeAsync();
    }

    private static async Task<TestApp> StartAsync(AdminCredential? credential)
    {
        var builder = WebApplication.CreateSlimBuilder();
        builder.Logging.ClearProviders();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        var auth = new AdminAuthService(credential);
        builder.Services.AddSingleton(auth);
        var app = builder.Build();
        var expectedKey = Encoding.UTF8.GetBytes(TransportKey);
        // The same two guards Program.cs uses, in the same order, then the production auth endpoints.
        app.Use((context, next) => AdminAuthPipeline.InvokeLocalTransportAsync(context, expectedKey, () => next(context)));
        app.Use((context, next) => AdminAuthPipeline.InvokeSessionGateAsync(context, auth, () => next(context)));
        app.MapGet("/api/health", () => Results.Json(new { status = "ok" }));
        app.MapGet("/api/test/probe", () => Results.Json(new { ok = true }));
        app.MapAdminAuthQueries();
        await app.StartAsync();
        var address = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First();
        return new TestApp(app, address);
    }

    private static HttpClient NewClient(TestApp app, bool withKey)
    {
        var client = new HttpClient(new HttpClientHandler { UseCookies = false, AllowAutoRedirect = false })
        {
            BaseAddress = new Uri(app.Origin),
            Timeout = TimeSpan.FromSeconds(30)
        };
        if (withKey) client.DefaultRequestHeaders.TryAddWithoutValidation("X-Yfn-Local-Key", TransportKey);
        return client;
    }

    private sealed record Reply(int Status, string Body, string CacheControl, IReadOnlyList<string> SetCookies, string RetryAfter);

    private static async Task<Reply> SendAsync(HttpClient client, HttpRequestMessage request)
    {
        using var response = await client.SendAsync(request);
        var body = await response.Content.ReadAsStringAsync();
        return new Reply((int)response.StatusCode, body,
            response.Headers.CacheControl?.NoStore == true ? "no-store" : "",
            response.Headers.TryGetValues("Set-Cookie", out var cookies) ? cookies.ToArray() : [],
            response.Headers.TryGetValues("Retry-After", out var retry) ? string.Join(",", retry) : "");
    }

    private static async Task<Reply> GetAsync(HttpClient client, string path, string? cookie = null)
    {
        var request = new HttpRequestMessage(HttpMethod.Get, path);
        if (cookie is not null) request.Headers.TryAddWithoutValidation("Cookie", cookie);
        return await SendAsync(client, request);
    }

    private static async Task<Reply> PostJsonAsync(HttpClient client, string path, object payload) =>
        await SendAsync(client, new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent(payload) });

    private static StringContent JsonContent(object payload) =>
        new(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");

    private static JsonElement Parse(string body) => JsonDocument.Parse(body).RootElement.Clone();
}
