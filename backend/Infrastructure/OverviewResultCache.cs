using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using StackExchange.Redis;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Api.Infrastructure;

// Former read cache for the Overview aggregate (POST /api/overview/query). NOT CONSULTED: the endpoint no longer reads or
// writes it. Its key is only the normalized request plus a fixed access label, without any publication, snapshot,
// category dictionary or exchange-rate version, and published facts can change in place, so a 60-second TTL cannot
// prove a stored answer is the currently published state. The type stays registered only so the host configuration is
// unchanged; any future result reuse needs complete per-source version evidence validated inside the query snapshot.
public sealed class OverviewResultCache : IDisposable
{
    private const string KeyNamespace = "yfn:cache:v1:overview:";
    // Scope label of the single authorized local-preview access boundary. It is not a credential and never carries
    // a key or token; it only keeps entries namespaced by the access scope the caller was authenticated in.
    private const string Scope = "local-preview";
    private static readonly TimeSpan Ttl = TimeSpan.FromSeconds(60);
    private readonly ILogger<OverviewResultCache> _logger;
    private readonly IConnectionMultiplexer? _redis;

    public OverviewResultCache(IConfiguration configuration, ILogger<OverviewResultCache> logger)
    {
        _logger = logger;
        if (!configuration.GetValue("Cache:Redis:Enabled", false)) return;
        var connection = configuration["Cache:Redis:Connection"];
        if (string.IsNullOrWhiteSpace(connection))
            throw new InvalidOperationException("Cache:Redis:Connection is required when the Overview cache is enabled.");
        var options = ConfigurationOptions.Parse(connection);
        // A cache must not hold up a database read: connect in the background and give up quickly.
        options.AbortOnConnectFail = false;
        options.ConnectTimeout = 2000;
        options.SyncTimeout = 1000;
        options.AsyncTimeout = 1000;
        try
        {
            _redis = ConnectionMultiplexer.Connect(options);
        }
        catch (Exception error) when (IsCacheFailure(error))
        {
            _logger.LogWarning(error, "Overview cache connection failed; every read uses the database.");
        }
    }

    public bool Enabled => _redis is not null;

    // The key is the hash of a canonical JSON object with a fixed property set. The marketplace ids keep the order of
    // the request because the response echoes that order, and JSON serialization keeps them unambiguous.
    public static string KeyFor(OverviewQuery query)
    {
        var canonical = JsonSerializer.Serialize(new
        {
            query.Preset, query.StartDate, query.EndDate, query.IncludeToday, query.DisplayCurrency, query.SiteIds
        });
        return KeyNamespace + Scope + ":" +
            Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(canonical)));
    }

    public async Task<string?> ReadAsync(string key)
    {
        if (_redis is not { IsConnected: true }) return null;
        try
        {
            var value = await _redis.GetDatabase().StringGetAsync(key);
            return value.HasValue ? value.ToString() : null;
        }
        catch (Exception error) when (IsCacheFailure(error))
        {
            _logger.LogWarning(error, "Overview cache read failed; falling back to the database read.");
            return null;
        }
    }

    public async Task WriteAsync(string key, string payload)
    {
        if (_redis is not { IsConnected: true }) return;
        try
        {
            await _redis.GetDatabase().StringSetAsync(key, payload, Ttl);
        }
        catch (Exception error) when (IsCacheFailure(error))
        {
            _logger.LogWarning(error, "Overview cache write failed; the response is still returned.");
        }
    }

    public void Dispose() => _redis?.Dispose();

    // Only transport and cache failures are absorbed. Query cancellation and database errors keep their own path.
    private static bool IsCacheFailure(Exception error) =>
        error is RedisException or TimeoutException or SocketException or ObjectDisposedException;
}
