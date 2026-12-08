using System.Data;
using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;

namespace Yfn.Workbench.Api.Infrastructure;

// SQL identifiers are fixed by module code; all client values use parameters.
public static class ReadQueries
{
    public static async Task<List<Dictionary<string, object?>>> Rows(WorkbenchDbContext db, string sql,
        IReadOnlyDictionary<string, object?>? args, CancellationToken ct)
    {
        await db.Database.OpenConnectionAsync(ct);
        await using var cmd = new NpgsqlCommand(sql, (NpgsqlConnection)db.Database.GetDbConnection());
        if (db.Database.CurrentTransaction is { } tx)
            cmd.Transaction = (NpgsqlTransaction)tx.GetDbTransaction();
        if (args is not null)
            foreach (var pair in args) cmd.Parameters.AddWithValue(pair.Key, pair.Value ?? DBNull.Value);
        var rows = new List<Dictionary<string, object?>>();
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            var row = new Dictionary<string, object?>(StringComparer.Ordinal);
            for (var i = 0; i < reader.FieldCount; i++)
                row[reader.GetName(i)] = reader.IsDBNull(i) ? null : reader.GetValue(i);
            rows.Add(row);
        }
        return rows;
    }
    public static string? S(this Dictionary<string, object?> row, string field) =>
        row.TryGetValue(field, out var value) && value is not null ? Convert.ToString(value, CultureInfo.InvariantCulture) : null;
    public static decimal? N(this Dictionary<string, object?> row, string field) =>
        row.TryGetValue(field, out var value) && value is not null ? Convert.ToDecimal(value, CultureInfo.InvariantCulture) : null;
    public static string? Decimal(decimal? value) => value?.ToString(CultureInfo.InvariantCulture);
    public static object Metric(decimal? value) => new { value = Decimal(value), state = value is null ? "missing" : value == 0 ? "zero" : "present" };
    public static object OptionSet(IEnumerable<(string Id, string Label)> values, string source)
    {
        var options = values.Distinct().Select(v => new { id = v.Id, label = v.Label, source }).ToArray();
        return new { state = options.Length == 0 ? "empty" : "available", options, unavailableReason = (string?)null };
    }
    public static Dictionary<string, object?> Envelope(object rows, long count, int page, int pageSize,
        object query, string source, string grain, object? asOf = null, string completeness = "complete", string[]? warnings = null)
    {
        var envelope = new Dictionary<string, object?>
        {
            ["rows"] = rows, ["count"] = count, ["total"] = count, ["page"] = page, ["pageSize"] = pageSize,
            ["totals"] = null, ["comparison"] = null, ["queryEcho"] = query,
            ["source"] = source, ["grain"] = grain, ["currency"] = null, ["asOf"] = asOf,
            ["lastPublishedAt"] = asOf, ["completeness"] = completeness, ["coverage"] = null,
            ["warnings"] = warnings ?? [], ["unavailableReason"] = null
        };
        // An advertising request always carries a display currency, so it always gets an honest conversion block.
        // Endpoints that really convert overwrite this afterwards; the rest state that no conversion was applied
        // and why, instead of echoing the request and letting a client believe the figures were converted.
        var requested = query switch
        {
            Modules.AdsQuery ads => ads.DisplayCurrency,
            Modules.TermQuery term => term.DisplayCurrency,
            _ => null
        };
        if (requested is not null)
            envelope["conversion"] = Currency.Block(requested, "original", null,
                Currency.Unconverted(requested, null, false, Currency.NotSupported));
        return envelope;
    }
}
