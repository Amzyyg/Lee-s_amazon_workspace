using System.Data;
using System.Globalization;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;
using StackExchange.Redis;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Api.Infrastructure;

// Both overview reads verify a candidate within the repeatable-read transaction and serve or store after commit.
// On the primary, the key includes the complete pg_current_snapshot() text
// for the same normalized full query, endpoint, Shanghai business day and access
// boundary (administrator session vs internal agent). Entries are authenticated with a process-local HMAC bound to
// their exact key, so corrupt, tampered or cross-key values are rejected. The Redis connection and options are fixed
// for the process lifetime; the 60-second TTL is only an eviction bound, never freshness evidence.
public sealed class OverviewResultCache : IDisposable
{
    private const string KeyNamespace = "yfn:cache:v2:overview:";
    private const int MacBytes = 32;
    public const int MaxPayloadBytes = 1_048_576;
    private static readonly TimeSpan Ttl = TimeSpan.FromSeconds(60);
    private static readonly TimeSpan OperationBound = TimeSpan.FromMilliseconds(50);
    private static readonly JsonSerializerOptions KeyJson = new();
    private static readonly UTF8Encoding StrictUtf8 = new(false, true);
    // Per-process random material isolates builds and database targets; never logged or exposed in keys.
    private static readonly string ProcessScope = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16));
    private static readonly byte[] PayloadKey = RandomNumberGenerator.GetBytes(32);
    private readonly ILogger<OverviewResultCache> _logger;
    private readonly Task<ConnectionMultiplexer>? _connect;
    private int _connectFaultLogged;

    public OverviewResultCache(IConfiguration configuration, ILogger<OverviewResultCache> logger)
    {
        _logger = logger;
        if (!configuration.GetValue("Cache:Redis:Enabled", false)) return;
        var connection = configuration["Cache:Redis:Connection"];
        if (string.IsNullOrWhiteSpace(connection))
        {
            _logger.LogWarning("Overview cache disabled: {ErrorType}", "MissingConnection");
            return;
        }
        try
        {
            var options = ConfigurationOptions.Parse(connection);
            // Connect off the request and transaction path; without a live connection every operation bypasses.
            options.AbortOnConnectFail = false;
            options.BacklogPolicy = BacklogPolicy.FailFast;
            options.ConnectTimeout = 1000;
            options.SyncTimeout = 50;
            options.AsyncTimeout = 50;
            _connect = ConnectionMultiplexer.ConnectAsync(options);
        }
        catch (Exception error) when (IsCacheFailure(error))
        {
            _logger.LogWarning("Overview cache disabled: {ErrorType}", error.GetType().Name);
        }
    }

    // Deterministic within the process; query is serialized in full including ordered arrays.
    public static string KeyFor(string route, string scope, object query, DateOnly day, string snapshot)
    {
        var canonical = JsonSerializer.Serialize(new
        {
            v = 2, route, scope, day = day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), snapshot, query
        }, KeyJson);
        return KeyNamespace + Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(canonical)));
    }

    // Blob layout: [32-byte MAC][payload UTF-8]. Only a non-empty JSON object within MaxPayloadBytes is sealed.
    public static byte[]? Seal(string key, string json)
    {
        if (string.IsNullOrEmpty(key) || string.IsNullOrEmpty(json)) return null;
        if (!IsJsonObject(json)) return null;
        var payload = Encoding.UTF8.GetBytes(json);
        if (payload.Length > MaxPayloadBytes) return null;
        var blob = new byte[MacBytes + payload.Length];
        Mac(key, payload).CopyTo(blob, 0);
        payload.CopyTo(blob.AsSpan(MacBytes));
        return blob;
    }

    public static string? Open(string key, byte[]? blob)
    {
        if (string.IsNullOrEmpty(key) || blob is null || blob.Length <= MacBytes) return null;
        var length = blob.Length - MacBytes;
        if (length > MaxPayloadBytes) return null;
        var payload = blob.AsSpan(MacBytes, length);
        if (!CryptographicOperations.FixedTimeEquals(Mac(key, payload), blob.AsSpan(0, MacBytes))) return null;
        try
        {
            var json = StrictUtf8.GetString(payload);
            return IsJsonObject(json) ? json : null;
        }
        catch (DecoderFallbackException)
        {
            return null;
        }
    }

    // Returns the verified key for this request or null to bypass. Database and request cancellation errors propagate.
    public async Task<string?> BeginAsync(WorkbenchDbContext db, HttpContext http, object query, DateOnly day,
        CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        if (Ready() is null) return null;
        if (db.Database.CurrentTransaction?.GetDbTransaction() is not NpgsqlTransaction
            { IsolationLevel: IsolationLevel.RepeatableRead })
            return null;
        var probe = (await ReadQueries.Rows(db, SalesSnapshotResultCache.SnapshotSql, null, ct)).Single();
        var snapshot = probe.S("snapshot");
        if (!SalesSnapshotResultCache.Verifiable(snapshot, probe["in_recovery"] is not false)) return null;
        var access = string.Equals(http.Request.Headers[AdminAuthPipeline.InternalServiceHeader].ToString(), "agent",
            StringComparison.Ordinal) ? "agent" : "admin";
        var route = http.Request.Method + " " + http.Request.Path.Value;
        return KeyFor(route, ProcessScope + ":" + access, query, day, snapshot!);
    }

    public async Task<string?> ReadAsync(string? key, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        if (key is null) return null;
        var redis = Ready();
        if (redis is null) return null;
        try
        {
            var value = await redis.GetDatabase().StringGetAsync(key).WaitAsync(OperationBound, ct);
            return value.HasValue ? Open(key, (byte[]?)value) : null;
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception error) when (IsCacheFailure(error))
        {
            LogFailure("read", error);
            return null;
        }
    }

    public async Task<bool> WriteAsync(string? key, string json, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        if (key is null) return false;
        var blob = Seal(key, json);
        if (blob is null) return false;
        var redis = Ready();
        if (redis is null) return false;
        try
        {
            return await redis.GetDatabase().StringSetAsync(key, blob, Ttl).WaitAsync(OperationBound, ct);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception error) when (IsCacheFailure(error))
        {
            LogFailure("write", error);
            return false;
        }
    }

    private ConnectionMultiplexer? Ready()
    {
        if (_connect is null) return null;
        if (_connect.IsCompletedSuccessfully) return _connect.Result is { IsConnected: true } redis ? redis : null;
        if (_connect.IsFaulted && Interlocked.Exchange(ref _connectFaultLogged, 1) == 0)
        {
            var errorType = _connect.Exception?.GetBaseException().GetType().Name ?? "Unknown";
            _logger.LogWarning("Overview cache connection failed: {ErrorType}", errorType);
        }
        return null;
    }

    private void LogFailure(string operation, Exception error) =>
        _logger.LogWarning("Overview cache {Operation} failed: {ErrorType}", operation, error.GetType().Name);

    private static byte[] Mac(string key, ReadOnlySpan<byte> payload)
    {
        var keyBytes = Encoding.UTF8.GetBytes(key);
        var buffer = new byte[keyBytes.Length + 1 + payload.Length];
        keyBytes.CopyTo(buffer, 0);
        payload.CopyTo(buffer.AsSpan(keyBytes.Length + 1));
        return HMACSHA256.HashData(PayloadKey, buffer);
    }

    private static bool IsJsonObject(string json)
    {
        try
        {
            using var document = JsonDocument.Parse(json);
            return document.RootElement.ValueKind == JsonValueKind.Object;
        }
        catch (JsonException)
        {
            return false;
        }
    }

    public void Dispose()
    {
        var connect = _connect;
        if (connect is null) return;
        if (connect.IsCompletedSuccessfully)
        {
            connect.Result?.Dispose();
            return;
        }
        _ = connect.ContinueWith(static task =>
        {
            if (task.IsCompletedSuccessfully) task.Result?.Dispose();
            else _ = task.Exception;
        }, CancellationToken.None, TaskContinuationOptions.ExecuteSynchronously, TaskScheduler.Default);
    }

    private static bool IsCacheFailure(Exception error) =>
        error is RedisException or TimeoutException or SocketException or ObjectDisposedException
            or ArgumentException or FormatException or OperationCanceledException;
}
