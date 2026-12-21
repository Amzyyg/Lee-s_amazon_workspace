using System.Text;
using Yfn.Workbench.Api.Infrastructure;

namespace Yfn.Workbench.Api.Modules;

// The single administrator's login surface for the whole workbench and the Agent UI. Login, logout, session, verify and
// device-management endpoints, one cookie, one
// account, no registration and no role: the fixed contract is documented in docs/admin-login.md.
//
// The loopback transport key is NOT a user login: it only proves that the caller is the local gateway, which is why these
// endpoints sit behind it like every other API. The person is authenticated by the session cookie alone. Every answer is
// no-store, never echoes a credential, never redirects (an API consumer always gets JSON) and never reveals whether a
// username exists or whether a supplied password was close.
public static class AdminAuthQueries
{
    // A login body is {username, password}; anything larger than this is refused unread.
    public const int MaximumBodyBytes = 4_096;

    public static void MapAdminAuthQueries(this WebApplication app)
    {
        app.MapGet("/api/auth/session", Session);
        app.MapPost("/api/auth/login", Login);
        app.MapPost("/api/auth/logout", Logout);
        // Device endpoints require a live session cookie themselves: /api/auth is exempt from the session gate.
        app.MapGet("/api/auth/devices", Devices);
        app.MapPost("/api/auth/devices/{id}/revoke", RevokeDevice);
        // Gateway only: 204 when the forwarded cookie is a live session, 401 otherwise. It never reports whether an
        // administrator is configured, so it cannot be used to probe the account from the browser.
        app.MapGet("/api/auth/verify", Verify);
    }

    private static IResult Session(HttpContext context, AdminAuthService auth)
    {
        NoStore(context);
        var session = auth.Current(AdminSessionCookie.Read(context.Request.Headers.Cookie.ToString()), DateTimeOffset.UtcNow);
        if (session is null)
            return Results.Json(new
            {
                configured = auth.Configured,
                authenticated = false,
                username = (string?)null,
                expiresAt = (string?)null
            });
        return Results.Json(new
        {
            configured = auth.Configured,
            authenticated = true,
            username = session.Username,
            expiresAt = session.ExpiresAt.ToString("o")
        });
    }

    private static async Task<IResult> Login(HttpContext context, AdminAuthService auth)
    {
        NoStore(context);
        if (!SameOrigin(context))
            return Error(StatusCodes.Status403Forbidden, "originRejected", "仅允许同源登录请求。");

        var body = await ReadBoundedBody(context.Request);
        if (body is null || !AdminLoginRequest.TryParse(body, out var username, out var password))
            return Error(StatusCodes.Status400BadRequest, "invalidRequest", "登录请求格式不正确。");

        var result = auth.Login(username, password, context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            DateTimeOffset.UtcNow, context.Request.Headers.UserAgent.ToString());
        switch (result.Status)
        {
            case AdminLoginStatus.Succeeded:
                context.Response.Headers.Append("Set-Cookie", AdminSessionCookie.Build(result.Token!,
                    result.Session!.ExpiresAt, DateTimeOffset.UtcNow, context.Request.IsHttps));
                return Results.Json(new
                {
                    configured = true,
                    authenticated = true,
                    username = result.Session.Username,
                    expiresAt = result.Session.ExpiresAt.ToString("o")
                });
            case AdminLoginStatus.InvalidCredentials:
                return Error(StatusCodes.Status401Unauthorized, "invalidCredentials", "账号或密码错误");
            case AdminLoginStatus.Throttled:
                context.Response.Headers.RetryAfter =
                    Math.Max(1, (int)Math.Ceiling((result.RetryAfter ?? AdminLoginThrottle.Window).TotalSeconds)).ToString();
                return Error(StatusCodes.Status429TooManyRequests, "tooManyAttempts", "登录尝试过于频繁，请稍后再试。");
            default:
                return Error(StatusCodes.Status503ServiceUnavailable, "adminNotConfigured",
                    "管理员账号尚未初始化，请在本机初始化。");
        }
    }

    private static IResult Logout(HttpContext context, AdminAuthService auth)
    {
        NoStore(context);
        if (!SameOrigin(context))
            return Error(StatusCodes.Status403Forbidden, "originRejected", "仅允许同源登录请求。");
        // Idempotent: an unknown, already revoked or absent token still answers {ok:true} and clears the cookie.
        auth.Logout(AdminSessionCookie.Read(context.Request.Headers.Cookie.ToString()));
        context.Response.Headers.Append("Set-Cookie", AdminSessionCookie.Expire(context.Request.IsHttps));
        return Results.Json(new { ok = true });
    }

    private static IResult Devices(HttpContext context, AdminAuthService auth)
    {
        NoStore(context);
        var devices = auth.ListSessions(AdminSessionCookie.Read(context.Request.Headers.Cookie.ToString()), DateTimeOffset.UtcNow);
        if (devices.Count == 0)
            return Error(StatusCodes.Status401Unauthorized, "loginRequired", "请先登录");
        return Results.Json(new
        {
            devices = devices.Select(device => new
            {
                id = device.Id,
                device = device.Device,
                createdAt = device.CreatedAt.ToString("o"),
                expiresAt = device.ExpiresAt.ToString("o"),
                current = device.Current
            })
        });
    }

    private static IResult RevokeDevice(HttpContext context, AdminAuthService auth, string id)
    {
        NoStore(context);
        if (!SameOrigin(context))
            return Error(StatusCodes.Status403Forbidden, "originRejected", "仅允许同源请求。");
        var result = auth.RevokeOther(AdminSessionCookie.Read(context.Request.Headers.Cookie.ToString()), id, DateTimeOffset.UtcNow);
        return result switch
        {
            AdminSessionRevokeResult.Revoked => Results.Json(new { ok = true }),
            AdminSessionRevokeResult.Current => Error(StatusCodes.Status400BadRequest, "invalidRequest", "不能吊销当前登录设备。"),
            AdminSessionRevokeResult.Unauthorized => Error(StatusCodes.Status401Unauthorized, "loginRequired", "请先登录"),
            _ => Error(StatusCodes.Status404NotFound, "notFound", "设备会话不存在或已失效。")
        };
    }
    private static IResult Verify(HttpContext context, AdminAuthService auth)
    {
        NoStore(context);
        return auth.Current(AdminSessionCookie.Read(context.Request.Headers.Cookie.ToString()), DateTimeOffset.UtcNow) is null
            ? Error(StatusCodes.Status401Unauthorized, "loginRequired", "请先登录")
            : Results.StatusCode(StatusCodes.Status204NoContent);
    }

    private static bool SameOrigin(HttpContext context) =>
        AdminRequestGuard.SameOriginAllowed(
            context.Request.Headers.Origin.ToString(),
            context.Request.Headers["Sec-Fetch-Site"].ToString(),
            context.Request.Host.Value,
            context.Request.IsHttps);

    private static void NoStore(HttpContext context)
    {
        context.Response.Headers.CacheControl = "no-store";
        context.Response.Headers.Pragma = "no-cache";
    }

    private static IResult Error(int status, string code, string message) =>
        Results.Json(new { code, message }, statusCode: status);

    // Bounded JSON read: a non-JSON content type, a declared length over the limit or a body that actually exceeds it is
    // refused before parsing, and the body is never logged.
    private static async Task<string?> ReadBoundedBody(HttpRequest request)
    {
        if (request.ContentType?.StartsWith("application/json", StringComparison.OrdinalIgnoreCase) != true) return null;
        if (request.ContentLength is > MaximumBodyBytes) return null;
        using var buffer = new MemoryStream();
        var chunk = new byte[1024];
        while (true)
        {
            var read = await request.Body.ReadAsync(chunk, request.HttpContext.RequestAborted);
            if (read == 0) break;
            if (buffer.Length + read > MaximumBodyBytes) return null;
            buffer.Write(chunk, 0, read);
        }
        return Encoding.UTF8.GetString(buffer.ToArray());
    }
}
