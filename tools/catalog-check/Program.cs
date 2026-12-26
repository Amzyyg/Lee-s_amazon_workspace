using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Npgsql;
using Yfn.Workbench.Api.Infrastructure;
using Yfn.Workbench.Api.Modules;

internal static class CatalogCheck
{
    private const int ResponseLimit = 2 * 1024 * 1024;
    private sealed record Sample(string Id, int Version, string Template, object? RouteValues,
        object? Body, Dictionary<string, string?> Query);

    private sealed record BodyDetection(bool CanHaveBody) : IHttpRequestBodyDetectionFeature;

    private static Sample[] Cases()
    {
        const string startDate = "2026-12-23", endDate = "2026-12-24", source = "salesAnalysis";
        const string displayCurrency = "original";
        const bool comparisonEnabled = false;
        const int page = 1, pageSize = 25;
        var current = new { page, pageSize };
        var dated = new { startDate, endDate, page, pageSize };
        const string reviews = "/api/product-reviews/{source}/query";
        const string inventory = "/api/inventory/fba/{mode}/query";
        return [
            new("sales", 2, "/api/sales/{source}/query", new { source },
                new { source, startDate, endDate, displayCurrency, comparisonEnabled, page, pageSize }, []),
            new("order_time", 1, "/api/sales/order-time/query", null,
                new { periodMode = "week", weeks = 4, compare = "none" }, []),
            new("ads_campaigns", 1, "/api/ads/campaigns/query", null,
                new { startDate, endDate, displayCurrency, comparisonEnabled, page, pageSize }, []),
            new("ads_campaign_detail", 1, "/api/ads/campaigns/{marketId}/{campaignId}", null, null,
                new() { ["startDate"] = startDate, ["endDate"] = endDate,
                    ["displayCurrency"] = displayCurrency, ["includeTrend"] = "false" }),
            new("fba_transit", 2, "/api/fba-transit", null, null,
                new() { ["endDate"] = endDate, ["windowDays"] = "30", ["page"] = "1", ["pageSize"] = "25" }),
            new("domestic_inventory_skus", 1, "/api/inventory/domestic/skus", null, current, []),
            new("fba_daily_ledger", 1, inventory, new { mode = "daily" }, dated, []),
            new("fba_movements", 1, inventory, new { mode = "movements" }, dated, []),
            new("inventory_aging", 1, "/api/inventory/aging", null, null,
                new() { ["shop"] = "all", ["region"] = "all" }),
            new("promotion_calendar", 1, "/api/operations/promotion-calendar", null, null,
                new() { ["month"] = "2026-12", ["page"] = "1", ["pageSize"] = "25" }),
            new("after_sales_returns", 1, reviews, new { source = "returns" }, dated, []),
            new("after_sales_reviews", 1, reviews, new { source = "reviews" },
                new { startDate = "2026-11-27", endDate, page, pageSize }, []),
            new("after_sales_buyer_voice", 1, reviews, new { source = "voc" }, current, [])
        ];
    }

    private static WebApplication Build(NpgsqlConnection? connection)
    {
        var builder = WebApplication.CreateSlimBuilder();
        builder.Configuration.Sources.Clear();
        builder.Logging.ClearProviders();
        if (connection is null)
            builder.Services.AddScoped<WorkbenchDbContext>(_ => throw new InvalidOperationException());
        else
            builder.Services.AddDbContext<WorkbenchDbContext>(options => options
                .UseNpgsql(connection).UseQueryTrackingBehavior(QueryTrackingBehavior.NoTracking));
        var app = builder.Build();
        app.MapSalesQueries();
        app.MapSalesOrderTimeQueries();
        app.MapAdvertisingQueries();
        app.MapAdvertisingDetailQueries();
        app.MapFbaTransitQueries();
        app.MapDomesticInventoryQueries();
        app.MapFbaInventoryQueries();
        app.MapInventoryAgingQueries();
        app.MapPromotionCalendarQueries();
        app.MapProductReviewQueries();
        return app;
    }

    private static async Task<ReadOnlyMemory<byte>> Execute(WebApplication app, RouteEndpoint[] routes,
        Sample sample, RouteValueDictionary values, string method, string path, bool selfTest, CancellationToken ct)
    {
        var endpoint = routes.Single(r => r.RoutePattern.RawText == sample.Template &&
            r.Metadata.GetMetadata<HttpMethodMetadata>()!.HttpMethods.Contains(method));
        await using var scope = app.Services.CreateAsyncScope();
        var context = new DefaultHttpContext { RequestServices = scope.ServiceProvider, RequestAborted = ct };
        context.SetEndpoint(endpoint);
        var request = context.Request;
        request.Method = method;
        request.Path = path;
        request.RouteValues = values;
        request.QueryString = QueryString.Create(sample.Query);
        context.Features.Set<IHttpRequestBodyDetectionFeature>(new BodyDetection(sample.Body is not null));
        if (sample.Body is not null)
        {
            var bytes = JsonSerializer.SerializeToUtf8Bytes(sample.Body);
            request.ContentType = "application/json";
            request.ContentLength = bytes.Length;
            request.Body = new MemoryStream(bytes, writable: false);
        }

        if (selfTest)
        {
            if (endpoint.RequestDelegate is null ||
                !endpoint.RoutePattern.Parameters.All(p => values.ContainsKey(p.Name)))
                throw new InvalidOperationException();
            return ReadOnlyMemory<byte>.Empty;
        }
        var buffer = new byte[ResponseLimit];
        using var output = new MemoryStream(buffer);
        output.SetLength(0);
        context.Response.Body = output;
        await endpoint.RequestDelegate!(context);
        await context.Response.BodyWriter.FlushAsync(ct);
        if (context.Response.StatusCode is 401 or 403) throw new UnauthorizedAccessException();
        if (context.Response.StatusCode != StatusCodes.Status200OK || output.Length == 0)
            throw new InvalidOperationException();
        return buffer.AsMemory(0, (int)output.Length);
    }

    // Redirected files also count as redirected console handles. Require pipes on both ends.
    [DllImport("kernel32.dll")]
    private static extern nint GetStdHandle(int handle);

    [DllImport("kernel32.dll")]
    private static extern uint GetFileType(nint handle);

    private static async Task VerifyReader(NpgsqlConnection connection, CancellationToken ct)
    {
        await connection.OpenAsync(ct);
        await using var verify = new NpgsqlCommand("""
            SELECT session_user = 'yfn_reader' AND current_user = 'yfn_reader'
               AND current_setting('default_transaction_read_only') = 'on'
               AND current_setting('transaction_read_only') = 'on'
               AND current_setting('statement_timeout')::interval = interval '60 seconds'
            """, connection);
        if (await verify.ExecuteScalarAsync(ct) is not true)
            throw new InvalidOperationException();
    }

    private static object? Campaign(ReadOnlyMemory<byte> response)
    {
        using var data = JsonDocument.Parse(response);
        const string pathId = @"\A[A-Za-z0-9][A-Za-z0-9._@+-]{0,127}\z";
        foreach (var row in data.RootElement.GetProperty("rows").EnumerateArray())
        {
            var identity = row.GetProperty("identity");
            var marketId = identity.GetProperty("marketId").GetString();
            var campaignId = identity.GetProperty("campaignId").GetString();
            if (marketId is not null && campaignId is not null &&
                Regex.IsMatch(marketId, pathId) && Regex.IsMatch(campaignId, pathId))
                return new { marketId, campaignId };
        }
        return null;
    }

    private static bool ReaderFailure(Exception error, NpgsqlConnection connection)
    {
        if (connection.State != System.Data.ConnectionState.Open) return true;
        for (Exception? cause = error; cause is not null; cause = cause.InnerException)
        {
            if (cause is UnauthorizedAccessException || cause is PostgresException pg &&
                (pg.SqlState.StartsWith("28", StringComparison.Ordinal) || pg.SqlState is "42501" or "25006"))
                return true;
        }
        return false;
    }

    private static NpgsqlConnection Reader(JsonElement init)
    {
        var database = init.GetProperty("database").GetString();
        var password = init.GetProperty("password").GetString();
        if (string.IsNullOrEmpty(database) || string.IsNullOrEmpty(password)) throw new InvalidOperationException();
        var settings = new NpgsqlConnectionStringBuilder
        {
            Host = "127.0.0.1", Port = init.GetProperty("port").GetInt32(),
            Database = database, Username = "yfn_reader", Password = password,
            SslMode = SslMode.Disable, GssEncryptionMode = GssEncryptionMode.Disable,
            Pooling = false, Timeout = 10, CommandTimeout = 60,
            Options = "-c default_transaction_read_only=on -c statement_timeout=60000"
        };
        return new NpgsqlConnection(settings.ConnectionString);
    }

    private static async Task<int> Main()
    {
        using var kill = new Timer(_ => Environment.Exit(1), null, 295000, Timeout.Infinite);
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(280));
        var ct = deadline.Token;
        var failureStage = 3;
        try
        {
            if (!OperatingSystem.IsWindows() || GetFileType(GetStdHandle(-10)) != 3 ||
                GetFileType(GetStdHandle(-11)) != 3) return failureStage;
            using var input = Console.OpenStandardInput();
            using var output = Console.OpenStandardOutput();
            var bytes = new byte[16385];
            var length = await input.ReadAtLeastAsync(bytes, bytes.Length, false, ct);
            if (length == bytes.Length) return 1;
            using var document = JsonDocument.Parse(bytes.AsMemory(0, length));
            var init = document.RootElement;
            var selected = init.GetProperty("case").GetString();
            var samples = Cases();
            if (selected != "all" && !samples.Any(s => s.Id == selected)) return 1;
            var selfTest = init.TryGetProperty("selfTest", out var flag) && flag.GetBoolean();
            await using var connection = selfTest ? null : Reader(init);
            if (connection is not null)
            {
                try { await VerifyReader(connection, ct); }
                catch (Exception) { return 2; }
            }
            failureStage = 4;
            await using var app = Build(connection);
            failureStage = 5;
            var routes = ((IEndpointRouteBuilder)app).DataSources.SelectMany(s => s.Endpoints)
                .OfType<RouteEndpoint>().ToArray();
            failureStage = 6;
            object? campaign = selfTest ? new { marketId = "UK", campaignId = "test-1" } : null;
            var stopped = false;
            foreach (var sample in samples)
            {
                if (selected != "all" && selected != sample.Id &&
                    !(selected == "ads_campaign_detail" && sample.Id == "ads_campaigns")) continue;
                var detail = sample.Id == "ads_campaign_detail";
                if (stopped || (detail && campaign is null))
                {
                    await JsonSerializer.SerializeAsync(output,
                        new { id = sample.Id, version = sample.Version, status = stopped ? "blocked" : "no_campaign" },
                        cancellationToken: ct);
                }
                else
                {
                    var values = new RouteValueDictionary(detail ? campaign : sample.RouteValues);
                    var method = sample.Body is null ? "GET" : "POST";
                    var path = sample.Template;
                    foreach (var pair in values)
                        path = path.Replace("{" + pair.Key + "}", Uri.EscapeDataString((string)pair.Value!));
                    using var request = CancellationTokenSource.CreateLinkedTokenSource(ct);
                    request.CancelAfter(TimeSpan.FromSeconds(75));
                    object message;
                    try
                    {
                        var response = await Execute(app, routes, sample, values, method, path, selfTest, request.Token);
                        if (!selfTest && sample.Id == "ads_campaigns") campaign = Campaign(response);
                        message = new
                        {
                            id = sample.Id, version = sample.Version, method, path,
                            query = sample.Query, body = sample.Body, responseBase64 = response
                        };
                    }
                    catch (Exception error) when (!selfTest && !ct.IsCancellationRequested)
                    {
                        stopped = ReaderFailure(error, connection!);
                        message = new { id = sample.Id, version = sample.Version,
                            status = stopped ? "reader_error" : "query_error" };
                    }
                    await JsonSerializer.SerializeAsync(output, message, cancellationToken: ct);
                }
                await output.WriteAsync("\n"u8.ToArray(), ct);
                await output.FlushAsync(ct);
            }
            return 0;
        }
        catch (Exception)
        {
            return failureStage;
        }
    }
}
