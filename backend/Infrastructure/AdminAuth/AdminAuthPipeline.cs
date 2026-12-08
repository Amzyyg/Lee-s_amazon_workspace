using System.Net;
using System.Security.Cryptography;
using System.Text;

namespace Yfn.Workbench.Api.Infrastructure;

// The two request guards of this application, in one place so Program.cs and the isolated HTTP checks exercise the same
// code instead of a copy: the loopback transport guard (a process credential) and the administrator session gate (a
// person credential). Neither is business logic; neither touches the database, a private file or a model.
public static class AdminAuthPipeline
{
    // 1. Loopback only, and the local transport key on every path except the health probe. This authorizes the local
    //    gateway process, never a person.
    public static async Task InvokeLocalTransportAsync(HttpContext context, byte[] expectedKey, Func<Task> next)
    {
        if (context.Connection.RemoteIpAddress is not { } ip || !IPAddress.IsLoopback(ip))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return;
        }
        if (context.Request.Path != "/api/health")
        {
            var supplied = Encoding.UTF8.GetBytes(context.Request.Headers["X-Yfn-Local-Key"].ToString());
            if (!CryptographicOperations.FixedTimeEquals(expectedKey, supplied))
            {
                context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                return;
            }
        }
        context.Response.Headers.CacheControl = "no-store";
        await next();
    }

    // 2. A person, not a process: every /api path except the auth endpoints themselves and the health probe needs a live
    //    session cookie. The answer is always JSON 401 (never a redirect, never HTML) so an API client can tell "log in"
    //    apart from a broken endpoint. The one caller allowed through without a person is the local gateway forwarding a
    //    request the Agent proved with its own service key; that header is stripped from browser traffic by the gateway
    //    and never trusted for the auth endpoints.
    public static async Task InvokeSessionGateAsync(HttpContext context, AdminAuthService auth, Func<Task> next)
    {
        var internalCall = string.Equals(context.Request.Headers[InternalServiceHeader].ToString(), "agent",
            StringComparison.Ordinal);
        if (!RequiresSession(context.Request.Path, internalCall))
        {
            await next();
            return;
        }
        var session = auth.Current(AdminSessionCookie.Read(context.Request.Headers.Cookie.ToString()), DateTimeOffset.UtcNow);
        if (session is null)
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            await context.Response.WriteAsJsonAsync(new { code = "loginRequired", message = "请先登录" });
            return;
        }
        await next();
    }

    // Set only by a gateway that has already proved the internal caller with its own secret.
    public const string InternalServiceHeader = "X-Yfn-Internal-Service";

    public static bool RequiresSession(PathString path, bool internalCall) =>
        path.StartsWithSegments("/api") &&
        !path.StartsWithSegments("/api/auth") &&
        !path.StartsWithSegments("/api/health") &&
        !internalCall;
}
