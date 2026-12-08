using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Yfn.Workbench.Api.Modules;

// Verified-current result reuse for POST /api/sales/{source}/query ONLY. Not a TTL cache and not stale-while-revalidate:
// an entry is served only when the request's OWN repeatable-read transaction reports exactly the PostgreSQL MVCC
// snapshot the entry was computed under, for the exact same validated request and Shanghai business day.
//
// Why the complete snapshot proves currentness. pg_current_snapshot() is xmin:xmax:in-progress-xid-list (64-bit
// FullTransactionIds, so no wraparound ambiguity). xmax is the first not-yet-assigned xid. Any transaction that
// commits (or aborts) after snapshot A either was listed as in progress in A (so it leaves the list) or has an xid >= A's
// xmax (so the later xmax moves past it). Equal complete snapshots therefore mean the same set of committed
// transactions, i.e. identical visibility of every MVCC row the Sales reads touch: facts (including in-place category
// backfills), coverage, exchange rates, the category dictionary and listings. Catalog/DDL changes commit as
// transactions too. An unrelated write anywhere also changes the snapshot and only causes a miss, which is safe.
// Comparing only xmax or a timestamp would be wrong: an in-progress transaction can commit without xmax changing.
//
// Non-MVCC inputs audited for this handler: none of the views it reads calls a clock or volatile function (now() only
// appears as column DEFAULTs, i.e. at write time), and the C# pipeline reads the clock only for the Shanghai business
// day used by validation, which is part of the key. On a hot standby the reported in-progress list is not reliable,
// so a snapshot taken during recovery (or any malformed snapshot text) is never used for lookup or admission.
//
// Process-local, bounded (Capacity entries, FIFO eviction), stores only immutable serialized JSON strings. The
// connection target and code are fixed for the process lifetime. Authentication still runs on every HTTP request
// before this handler; nothing here bypasses it.
public sealed class SalesSnapshotResultCache
{
    public const int Capacity = 32;
    // Larger payloads are served fresh but not admitted, so worst-case memory stays bounded (~2 MB per entry).
    public const int MaxPayloadChars = 1_000_000;
    public const string JsonContentType = "application/json; charset=utf-8";
    // Must be the FIRST statement of the repeatable-read transaction: it fixes the snapshot every later read uses.
    public const string SnapshotSql = "SELECT pg_current_snapshot()::text AS snapshot, pg_is_in_recovery() AS in_recovery";

    public static SalesSnapshotResultCache Shared { get; } = new(Capacity);

    // Exactly the default ASP.NET Core minimal-API JSON options (Program.cs configures no JsonOptions), so a reused
    // payload is byte-identical to what Results.Ok writes for the same response. If JsonOptions are ever configured,
    // this must switch to the injected options.
    public static readonly JsonSerializerOptions ResponseJson = new Microsoft.AspNetCore.Http.Json.JsonOptions().SerializerOptions;
    // Key serialization: every public SalesQuery property, request-order arrays kept as sent (they are echoed).
    private static readonly JsonSerializerOptions KeyJson = new();
    private static readonly Regex SnapshotShape = new(@"^\d+:\d+:(\d+(,\d+)*)?$", RegexOptions.CultureInvariant);

    private readonly object gate = new();
    private readonly (string Key, string Payload)[] entries;
    private int count;
    private int next;

    public SalesSnapshotResultCache(int capacity)
    {
        if (capacity < 1) throw new ArgumentOutOfRangeException(nameof(capacity));
        entries = new (string, string)[capacity];
    }

    public int Count { get { lock (gate) return count; } }

    public static bool Verifiable(string? snapshot, bool inRecovery) =>
        !inRecovery && snapshot is not null && SnapshotShape.IsMatch(snapshot);

    // Settled answers only. "unavailable" (nothing published) is never pinned; "partial" is stored exactly as computed,
    // with its unchanged coverage, missing dates and warnings.
    public static bool Admissible(string completeness) => completeness is "complete" or "partial";

    public static string KeyFor(string source, SalesQuery query, DateOnly businessDay, string snapshot) =>
        JsonSerializer.Serialize(new
        {
            v = 1, route = "POST /api/sales/{source}/query", source,
            day = businessDay.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), snapshot, query
        }, KeyJson);

    public static string Serialize(Dictionary<string, object?> response) => JsonSerializer.Serialize(response, ResponseJson);

    public bool TryGet(string key, out string payload)
    {
        lock (gate)
        {
            for (var i = 0; i < count; i++)
                if (string.Equals(entries[i].Key, key, StringComparison.Ordinal)) { payload = entries[i].Payload; return true; }
        }
        payload = "";
        return false;
    }

    public void Admit(string key, string payload)
    {
        if (payload.Length > MaxPayloadChars) return;
        lock (gate)
        {
            for (var i = 0; i < count; i++)
                if (string.Equals(entries[i].Key, key, StringComparison.Ordinal)) return;
            entries[next] = (key, payload);
            next = (next + 1) % entries.Length;
            if (count < entries.Length) count++;
        }
    }

    // The whole Sales read order. Nothing is caught: a snapshot, query or commit failure propagates and no stored
    // value is ever used as a fallback.
    //   1. read the snapshot (first statement of the caller's repeatable-read transaction);
    //   2. verified hit: commit the read transaction, THEN return the stored JSON;
    //   3. miss: run the unchanged pipeline, commit, admit only a settled answer, return it normally.
    public async Task<IResult> ServeAsync(string source, SalesQuery query, DateOnly businessDay,
        Func<Task<(string? Snapshot, bool InRecovery)>> readSnapshot,
        Func<Task<(Dictionary<string, object?> Response, string Completeness)>> execute,
        Func<Task> commit)
    {
        var (snapshot, inRecovery) = await readSnapshot();
        var key = Verifiable(snapshot, inRecovery) ? KeyFor(source, query, businessDay, snapshot!) : null;
        if (key is not null && TryGet(key, out var cached))
        {
            await commit();
            return Results.Text(cached, JsonContentType);
        }
        var (response, completeness) = await execute();
        await commit();
        if (key is not null && Admissible(completeness)) Admit(key, Serialize(response));
        return Results.Ok(response);
    }
}
