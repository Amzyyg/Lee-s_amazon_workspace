using System.Diagnostics;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using Yfn.Workbench.Api.Modules;

var builder = WebApplication.CreateBuilder(args);
// ServerPreview is accessible only through the authenticated local gateway; it is not application-user authentication.
var serverPreview = builder.Environment.IsEnvironment("ServerPreview");
if (!builder.Environment.IsDevelopment() && !serverPreview)
    throw new InvalidOperationException("Use Development or the loopback-only ServerPreview gateway deployment.");
builder.Configuration.AddJsonFile(Path.GetFullPath(Path.Combine(
    builder.Environment.ContentRootPath, "..", "private", "backend.local.json")), optional: false);
var localKey = builder.Configuration["LocalPreview:Key"]
    ?? throw new InvalidOperationException("Local preview key is required.");

// One administrator for the whole workbench (ERP pages and the Agent UI). The salted PBKDF2 hash lives only in
// private/admin-login.json, is read once here and is never written by the application; no default account, no anonymous
// setup, no role. The transport key above authorizes a gateway process, not a person: a browser still needs a live
// session cookie, which is checked by the middleware further down.
var adminAuth = AdminAuthService.Load(builder.Environment.ContentRootPath, out var adminLoginReason);
builder.Services.AddSingleton(adminAuth);
// Only the scheme may be taken from the loopback reverse proxy, so an HTTPS deployment gets a Secure session cookie. The
// client address is never taken from a header, so X-Forwarded-For cannot move the login throttle to another bucket.
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedProto;
    options.KnownProxies.Clear();
    options.KnownProxies.Add(IPAddress.Loopback);
    options.KnownProxies.Add(IPAddress.IPv6Loopback);
});
var expectedKey = Encoding.UTF8.GetBytes(localKey);
builder.Services.AddProblemDetails();
builder.Services.AddSingleton<CollectionScheduler>();
// Operations dashboard configuration/ledger connection: a dedicated role, never the reader connection. A deployment
// without ConnectionStrings:OperationsConfig reports 503 with a reason instead of an empty configuration.
builder.Services.AddSingleton(sp => new OperationsStore(builder.Configuration));
builder.Services.AddScoped<VocSourceQueries>();
builder.Services.AddSingleton<VocAnalysisStore>();
// Performance / revenue goals: persons, per-year membership and monthly CNY targets share the same dedicated
// configuration connection (never the reader), and their actuals are read from mart through the existing reader.
builder.Services.AddSingleton(sp => new PerformanceGoalStore(sp.GetRequiredService<OperationsStore>()));
builder.Services.AddSingleton<SalesPersonnelStore>();
// AI model credential settings and the search-term translation cache. Credentials live only in the project-private
// private/ai-models.json (created on the first user save, never at startup) and are never stored in the database or the
// browser; the cache is auxiliary data in the ops schema, written through the configuration connection, so the reader
// role never gains a write. Translation contacts a provider only from POST /api/translations/translate; lookup is a
// pure cache read.
var translationAutomation = TranslationAutomationOptions.Load(builder.Configuration,
    builder.Environment.ContentRootPath);
builder.Services.AddSingleton(translationAutomation);
builder.Services.AddSingleton(sp => new ModelCredentialStore(
    builder.Environment.ContentRootPath, sp.GetRequiredService<ILogger<ModelCredentialStore>>()));
builder.Services.AddSingleton<ISearchTermTranslationCache, SearchTermTranslationCache>();
builder.Services.AddSingleton<ITranslationTermLocks, PostgresTranslationTermLocks>();
builder.Services.AddSingleton(sp => new SearchTermTranslationService(
    sp.GetRequiredService<ModelCredentialStore>(), sp.GetRequiredService<ISearchTermTranslationCache>(),
    sp.GetRequiredService<ILogger<SearchTermTranslationService>>(), httpClient: null, resolver: null,
    termLocks: sp.GetRequiredService<ITranslationTermLocks>()));
// JEV search-term judgement: the ops result cache (append-only, read through the configuration connection), the strict
// Choice transport for the two confirmed presets, and the endpoint module. Nothing contacts a provider at startup; only
// the explicit judge endpoint does, after the cache was proved usable.
builder.Services.AddSingleton<IJevJudgementStore, JevJudgementStore>();
builder.Services.AddSingleton(sp => new JevChoiceClient(JevChoiceClient.CreateHttpClient()));
// Translation automation: the durable revision gate, the fixed Node/SSH synchronization transport and the measured
// population reader. Nothing here reads a private file, opens a connection or starts a process at startup.
builder.Services.AddSingleton<ITranslationAutomationStore, PostgresTranslationAutomationStore>();
builder.Services.AddSingleton<ITranslationSyncTransport>(sp => new NodeTranslationSyncTransport(translationAutomation,
    sp.GetRequiredService<ILogger<NodeTranslationSyncTransport>>()));
builder.Services.AddSingleton(sp => new TranslationAutomationService(translationAutomation,
    sp.GetRequiredService<ModelCredentialStore>(), sp.GetRequiredService<ITranslationAutomationStore>(),
    sp.GetRequiredService<ITranslationSyncTransport>(),
    sp.GetRequiredService<ILogger<TranslationAutomationService>>()));
builder.Services.AddSingleton<TranslationCandidateReader>();
// Top100 shares the same configuration connection: its category configuration and run shell live in the ops schema
// and its published snapshots are read through the reader connection.
builder.Services.AddSingleton(sp => new Top100Store(sp.GetRequiredService<OperationsStore>()));
// The Overview read cache is registered even when disabled: the endpoint then reads straight from the database.
builder.Services.AddSingleton(sp => new OverviewResultCache(
    builder.Configuration, sp.GetRequiredService<ILogger<OverviewResultCache>>()));
builder.Services.AddDbContext<WorkbenchDbContext>(options => options
    .UseNpgsql(builder.Configuration.GetConnectionString("Workbench"))
    .UseQueryTrackingBehavior(QueryTrackingBehavior.NoTracking));

var app = builder.Build();
// Per-request timing. Outermost on purpose: its elapsed time covers routing, the exception handler and both auth gates.
// The header is the only thing a browser sees; the log line names the matched route template (never a raw path segment or
// parameter value) and is written once per /api request. docs/DEVELOPMENT.md and the phase-A plan own this contract.
app.Use(async (context, next) =>
{
    var started = Stopwatch.GetTimestamp();
    context.Response.OnStarting(() =>
    {
        var elapsed = Stopwatch.GetElapsedTime(started);
        context.Response.Headers["Server-Timing"] = FormattableString.Invariant($"total;dur={elapsed.TotalMilliseconds:F1}");
        return Task.CompletedTask;
    });
    try
    {
        await next(context);
    }
    finally
    {
        var elapsed = Stopwatch.GetElapsedTime(started);
        if (context.Request.Path.StartsWithSegments("/api"))
        {
            var route = (context.GetEndpoint() as RouteEndpoint)?.RoutePattern.RawText ?? "(unmatched)";
            app.Logger.LogInformation("API {Method} {Route} {Status} {ElapsedMs} ms",
                context.Request.Method, route, context.Response.StatusCode, Math.Round(elapsed.TotalMilliseconds, 1));
        }
    }
});
app.UseExceptionHandler();
// The scheme of an HTTPS reverse proxy is honoured only from the loopback proxy itself (see ForwardedHeadersOptions).
app.UseForwardedHeaders();
app.Logger.LogInformation("Administrator login: {State}.", adminAuth.Configured ? "configured" : "not configured: " + adminLoginReason);
// Both guards live in AdminAuthPipeline so the isolated HTTP checks drive exactly this code (docs/admin-login.md).
app.Use((context, next) => AdminAuthPipeline.InvokeLocalTransportAsync(context, expectedKey, () => next(context)));
app.Use((context, next) => AdminAuthPipeline.InvokeSessionGateAsync(context, adminAuth, () => next(context)));
app.MapGet("/api/health", () => Results.Ok(new { status = "ok", mode = serverPreview ? "server-preview" : "local-preview" }));
app.MapAdminAuthQueries();
app.MapGet("/api/modules", () => ModuleCatalog.All);
app.MapShopListingQueries();
app.MapProductCatalogQueries();
app.MapDataQueries();
app.MapAdvertisingQueries();
app.MapCollectionQueries();
app.MapAdvertisingTermQueries();
app.MapCollectionHealthQueries();
app.MapAdvertisingDetailQueries();
app.MapSalesQueries();
app.MapSalesOrderTimeQueries();
app.MapOverviewQueries();
app.MapOperationsOverviewQueries();
app.MapOverviewAnomalyQueries();
app.MapBusinessDiagnosticsQueries();
app.MapDailyReviewQueries();
app.MapFbaInventoryQueries();
app.MapFbaDistributionQueries();
app.MapInventoryAgingQueries();
app.MapDomesticInventoryQueries();
app.MapInventoryEvidenceQueries();
app.MapProductReviewQueries();
app.MapDailySnapshotHistoryQueries();
app.MapPerformanceGoalQueries();
app.MapSalesPersonnelQueries();
app.MapFbaTransitQueries();
app.MapOperationsQueries();
app.MapVocEndpoints();
app.MapUsageMonthlySummary();
app.MapPromotionCalendarQueries();
app.MapTop100Queries();
app.MapKeywordMonitoringQueries();
app.MapModelSettingsQueries();
app.MapSearchTermTranslationQueries();
app.MapJevJudgementQueries();
app.MapTranslationAutomationQueries();

app.MapCompetitorMonitoringQueries();
app.MapAmazonMonitorQueries();
app.Run();
