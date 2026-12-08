namespace Yfn.Workbench.Api.Infrastructure;

// Bounded, in-process throttling for POST /api/auth/login. Five failures inside five minutes for the same client address
// make every further attempt wait until the window closes; a success clears the address. The submitted username is not
// part of the key: this is a single-account system, so per-username counting would let an attacker rotate the username to
// obtain five fresh tries each time. Behind the loopback gateway all browser requests share that gateway address (one
// documented shared bucket), and X-Forwarded-For is never consulted for the address.
public sealed class AdminLoginThrottle
{
    public const int MaximumFailures = 5;
    public static readonly TimeSpan Window = TimeSpan.FromMinutes(5);
    public const int MaximumKeys = 64;

    private sealed class Entry
    {
        public int Failures;
        public DateTimeOffset FirstFailure;
    }

    private readonly object gate = new();
    private readonly Dictionary<string, Entry> entries = new(StringComparer.Ordinal);

    // Null while the pair may try; otherwise the time left in the current window.
    public TimeSpan? RetryAfter(string key, DateTimeOffset now)
    {
        lock (gate)
        {
            Prune(now);
            if (!entries.TryGetValue(key, out var entry) || entry.Failures < MaximumFailures) return null;
            var remaining = entry.FirstFailure + Window - now;
            return remaining > TimeSpan.Zero ? remaining : null;
        }
    }

    public void RecordFailure(string key, DateTimeOffset now)
    {
        lock (gate)
        {
            Prune(now);
            if (entries.TryGetValue(key, out var entry))
            {
                if (entry.Failures < MaximumFailures) entry.Failures++;
                return;
            }
            while (entries.Count >= MaximumKeys) RemoveEarliest();
            entries[key] = new Entry { Failures = 1, FirstFailure = now };
        }
    }

    public void RecordSuccess(string key)
    {
        lock (gate) { entries.Remove(key); }
    }

    public int Count { get { lock (gate) return entries.Count; } }

    private void Prune(DateTimeOffset now)
    {
        foreach (var key in entries.Where(pair => pair.Value.FirstFailure + Window <= now).Select(pair => pair.Key).ToArray())
            entries.Remove(key);
    }

    private void RemoveEarliest()
    {
        string? earliest = entries.Count == 0 ? null : entries.MinBy(pair => pair.Value.FirstFailure).Key;
        if (earliest is not null) entries.Remove(earliest);
    }
}
