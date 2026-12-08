using System.Globalization;
using Npgsql;

namespace Yfn.Workbench.Api.Modules;

// The bounded "never started" policy of a manual monitoring request, shared by the keyword and the competitor monitor.
//
// A request whose scheduler instance never appeared cannot be proven finished. After a short grace it is finalized as
// an explicit non-start failure instead of blocking the scope (and its daily run) forever. Nothing is retried and no
// provider call is made from here. Ambiguous, unreadable or claimed evidence is never turned into a failure by time.
public static class MonitoringManualRuns
{
    public static readonly TimeSpan UnboundGrace = TimeSpan.FromMinutes(15);

    // Pure predicate: still pending, no start time, no bound instance, authoritative absence of any instance of this
    // request, and past the short grace. A claimed or terminal row is never eligible.
    public static bool CanCloseAsNeverStarted(RequestRecord run, bool noInstanceObserved, TimeSpan age) =>
        run.State == "pending" && run.StartedAt is null && run.InstanceId is null && noInstanceObserved &&
        age > UnboundGrace;

    // The transition itself is guarded by the current row, not by the values read a moment earlier: a request the
    // collector claimed or finished while this read was inspecting can never be overwritten. Re-read by the caller.
    public static async Task<bool> CloseUnstartedAsync(OperationsStore store, string requestId, string errorCode,
        string message, CancellationToken ct)
    {
        await using var conn = await store.OpenAsync(ct);
        await using var cmd = new NpgsqlCommand("UPDATE ops.refresh_request SET state='failed', finished_at=@finished, error_code=@code, error_message=@message, notes=@notes WHERE request_id=@requestId AND state='pending' AND started_at IS NULL AND instance_id IS NULL", conn);
        cmd.Parameters.AddWithValue("finished", DateTimeOffset.UtcNow);
        cmd.Parameters.AddWithValue("code", errorCode);
        cmd.Parameters.AddWithValue("message", message);
        cmd.Parameters.AddWithValue("notes", new[] { "dispatchUnclaimed" });
        cmd.Parameters.AddWithValue("requestId", requestId);
        return await cmd.ExecuteNonQueryAsync(ct) > 0;
    }

    public static DateTimeOffset? Moment(string? value) =>
        value is not null && DateTimeOffset.TryParse(value, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var parsed)
            ? parsed
            : null;
}
