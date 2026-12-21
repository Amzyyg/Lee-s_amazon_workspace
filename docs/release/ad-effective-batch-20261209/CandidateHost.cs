using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Yfn.Workbench.Api.Infrastructure;
using Yfn.Workbench.Api.Modules;

// Standalone benchmark host. Business endpoint delegates and all domain code come from the release PDB's source inventory.
var password = Environment.GetEnvironmentVariable("AD_READER_PASSWORD") ?? throw new InvalidOperationException("Reader credential required");
var run = Environment.GetEnvironmentVariable("AD_RELEASE_RUN") ?? throw new InvalidOperationException("Run ID required");
var dbString = new NpgsqlConnectionStringBuilder { Host="127.0.0.1", Port=15433, Database="yfn_data", Username="yfn_reader", Password=password,
    Options="-c default_transaction_read_only=on -c timezone=Asia/Shanghai", ApplicationName="ad-effective-candidate", CommandTimeout=120 }.ConnectionString;
var builder = WebApplication.CreateBuilder();
builder.Logging.ClearProviders();
builder.WebHost.ConfigureKestrel(k => k.Listen(IPAddress.Loopback, 5187));
builder.Services.AddHttpContextAccessor();
builder.Services.AddDbContext<WorkbenchDbContext>(o => o.UseNpgsql(dbString).UseQueryTrackingBehavior(QueryTrackingBehavior.NoTracking));
var app = builder.Build();
const string origin = "http://127.0.0.1:5187";
using var gateway = new HttpClient(new HttpClientHandler { UseCookies=false, UseProxy=false, AllowAutoRedirect=false }) { Timeout=TimeSpan.FromSeconds(5) };
var allowed = new HashSet<string>(StringComparer.Ordinal) { "POST /api/ads/campaigns/query", "POST /api/ads/overview/query", "GET /api/overview/anomalies", "GET /api/business-diagnostics/asin", "GET /api/auth/session", "GET /benchmark/proof", "GET /" };
app.Use(async (context,next) => {
    var r=context.Request;
    if (r.Host.Value!="127.0.0.1:5187" || !allowed.Contains(r.Method+" "+r.Path) ||
        (r.Headers.TryGetValue("Origin",out var src) && src.ToString()!=origin) || r.Headers["Sec-Fetch-Site"]=="cross-site") { context.Response.StatusCode=403; return; }
    if (!r.Cookies.TryGetValue("yfn_admin_session",out var session) || !System.Text.RegularExpressions.Regex.IsMatch(session,"^[0-9a-fA-F]{64}$")) { context.Response.StatusCode=401; return; }
    using var check=new HttpRequestMessage(HttpMethod.Get,"http://127.0.0.1:5174/api/auth/session");
    check.Headers.Add("Cookie","yfn_admin_session="+session);
    using var reply=await gateway.SendAsync(check,context.RequestAborted);
    if(!reply.IsSuccessStatusCode) { context.Response.StatusCode=401; return; }
    using var status=JsonDocument.Parse(await reply.Content.ReadAsByteArrayAsync(context.RequestAborted));
    if(!status.RootElement.GetProperty("authenticated").GetBoolean()) { context.Response.StatusCode=401; return; }
    context.Response.Headers.CacheControl="no-store";
    context.Response.OnStarting(() => { context.Response.Headers["X-Candidate-Reads"]=(context.Items["candidateReads"] ?? 0).ToString(); return Task.CompletedTask; });
    await next(context);
});
app.MapGet("/",()=>Results.Text("Use business-http.js in this authenticated benchmark page. Choose S4-local."));
app.MapGet("/api/auth/session",()=>Results.Ok(new {authenticated=true}));
app.MapGet("/benchmark/proof",async (CancellationToken ct)=> {
    await using var conn=new NpgsqlConnection(dbString); await conn.OpenAsync(ct);
    const string sql="""
      SELECT json_build_object('db',current_database(),'db_oid',(SELECT oid FROM pg_database WHERE datname=current_database()),
        'server_start',extract(epoch FROM pg_postmaster_start_time()),'role',current_user,'ro',current_setting('transaction_read_only'),
        'epoch',extract(epoch FROM now()),'rows',(SELECT count(*) FROM mart.reporting_ad_daily_v2 WHERE market_id='49' AND business_date BETWEEN DATE '2026-11-09' AND DATE '2026-12-08'))::text
      """;
    await using var cmd=new NpgsqlCommand(sql,conn); var data=(string)(await cmd.ExecuteScalarAsync(ct))!;
    var sha=Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(typeof(CandidateSql).Assembly.Location))).ToLowerInvariant();
    return Results.Ok(new {run,origin,candidate_sha=sha,database=JsonSerializer.Deserialize<JsonElement>(data)});
});
app.MapAdvertisingQueries(); app.MapOverviewAnomalyQueries(); app.MapBusinessDiagnosticsQueries();
app.Run();

public static class CandidateSql
{
    private static readonly HttpContextAccessor Accessor=new();
    public static string SelectView(string sql)
    {
        var replaced=System.Text.RegularExpressions.Regex.Replace(sql,@"\bmart\.reporting_ad_daily\b","mart.reporting_ad_daily_v2");
        if(replaced!=sql && Accessor.HttpContext is {} ctx) ctx.Items["candidateReads"]=(int)(ctx.Items["candidateReads"] ?? 0)+1;
        return replaced;
    }
}
