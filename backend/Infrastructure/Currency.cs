using System.Globalization;
using Microsoft.EntityFrameworkCore;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Infrastructure;

// One monthly rate cell: the published rate of a currency against CNY for a business month, and which field
// supplied it. Rates come from mart.exchange_rates, which is account-scoped because interface 012 is a
// per-account rate SETTING (each seller account keeps its own custom rates).
public sealed record RateCell(string Currency, decimal Rate, string Field, DateOnly Month);

// The rates one request needs. A conflicting pair of published values for the same account, currency and month
// is never resolved by picking one: the cell becomes unavailable and the affected amount stays unknown.
public sealed class RateBook
{
    private readonly Dictionary<(string? Account, string Currency, DateOnly Month), RateCell> cells = new();
    public SortedSet<string> Conflicts { get; } = new(StringComparer.Ordinal);
    public int Count => cells.Count;
    // The cells this book holds, so one book can be folded into another.
    public IEnumerable<(string? Account, RateCell Cell)> Entries =>
        cells.Select(entry => (entry.Key.Item1, entry.Value));
    public void Add(string? account, RateCell cell)
    {
        var key = (account, cell.Currency, cell.Month);
        if (Conflicts.Contains(Label(account, cell))) return;
        if (!cells.TryGetValue(key, out var existing)) { cells[key] = cell; return; }
        if (existing.Rate == cell.Rate && existing.Field == cell.Field) return;   // an exact duplicate collapses
        cells.Remove(key);
        Conflicts.Add(Label(account, cell));
    }
    private static string Label(string? account, RateCell cell) =>
        cell.Currency + "@" + cell.Month.ToString("yyyy-MM") + (account is null ? "" : "(" + account + ")");
    // Fold another load into this book, so a caller that discovers later rows can extend the same book instead of
    // re-creating it. Duplicates collapse and conflicting values mark the month unavailable, exactly as in Add.
    public void Adopt(RateBook other)
    {
        foreach (var (account, cell) in other.Entries) Add(account, cell);
        foreach (var conflict in other.Conflicts) Conflicts.Add(conflict);
    }
    // Only the exact month is looked up: a missing month is never filled from another month.
    public RateCell? Find(string? account, string currency, DateOnly month) =>
        cells.GetValueOrDefault((account, currency, month));
}

// Records what a response actually used and what it could not resolve, so a partial conversion is never
// presented as complete.
public sealed class ConversionTracker
{
    public SortedSet<string> Missing { get; } = new(StringComparer.Ordinal);
    public SortedDictionary<string, object> Used { get; } = new(StringComparer.Ordinal);
    public DateOnly? LatestMonth { get; private set; }
    public void Use(string? account, string currency, RateCell cell)
    {
        // The account stays an internal scoping key: it selects the rate, but the response reports only the
        // currency, month, value and field, because the caller never needs to see the publishing identity.
        // Two accounts may publish DIFFERENT values or fields for the same currency and month. The key therefore
        // carries the exact published value and field, so every rate the response really used is reported: the last
        // account no longer overwrites an earlier one. An identical value and field from another account is the same
        // evidence and still collapses to one entry.
        Used[Key(currency, cell)] = new
        {
            currency, month = cell.Month.ToString("yyyy-MM"), rate = Decimal(cell.Rate), field = cell.Field
        };
        if (LatestMonth is not { } latest || cell.Month > latest) LatestMonth = cell.Month;
    }
    // The key text is also the ordering key of the reported rate list. It keeps the currency|month prefix, so a single
    // rate per month lists exactly as before, and it is invariant because a "precise" rate must not depend on the server
    // culture. The account never enters the key or the response. The rate is canonicalized with G29, the shortest
    // round-trippable decimal form, so 7.8 and 7.80 (the same numeric rate, and the same reported Decimal value) produce
    // ONE key instead of two; a genuinely different value still has a different key, because G29 never loses a digit.
    private static string Key(string currency, RateCell cell) =>
        currency + "|" + cell.Month.ToString("yyyy-MM") + "|" +
        cell.Rate.ToString("G29", CultureInfo.InvariantCulture) + "|" + cell.Field;
    public void Miss(string label) => Missing.Add(label);
}

// Shared currency contract for every monetary endpoint: the request asks for original/CNY/EUR/GBP/USD, the
// response states what was applied, and the options endpoint states whether conversion is possible at all.
public static class Currency
{
    public static readonly string[] Modes = ["original", "CNY", "EUR", "GBP", "USD"];
    public const string DefaultMode = "CNY";
    public const string RateSource =
        "接口 012 月度汇率（custom 优先、official 备选；各币种对 CNY，经 CNY 换算；按业务月份取值，缺失月份不推算）";
    public const string NoRates =
        "尚无可用汇率：接口 012 当前发布快照没有可读取的月度汇率，因此未做任何币种换算。";
    // Endpoints that read the shared month-collapsed fact aggregation cannot apply a monthly rate after the
    // fact: the sum is no longer attributable to one month, so converting it would use one month's rate for
    // another month's money. They say so instead of converting, and keep the source currency.
    // Routes that accept the field but have no conversion path yet say exactly that; they must not borrow the
    // "window already aggregated" wording, which would be a different (and untrue) claim.
    // A route whose payload carries no monetary value states that too, rather than implying a conversion gap.
    public const string NoMoney =
        "该接口不返回金额字段，无需换算。";
    public const string NotWired =
        "该报表尚未接入币种换算，金额仍是来源原始币种。";
    // The simulation is an approved source-currency calculator: its results and its bid/budget inputs stay in the
    // campaign currency, so a converted request is answered with this reason instead of a converted figure.
    public const string SimulationOriginal =
        "模拟按来源币种计算（用户策略）：" +
        "结果与出价/预算等输入均保持原始币种，不做汇率换算。";
    public const string NotSupported =
        "该报表在返回前已按区间汇总（未保留业务月份），无法套用月度汇率，金额仍是来源原始币种。";
    public static bool Valid(string? mode) => mode is not null && Modes.Contains(mode);
    public static string? Normalize(string? currency) =>
        string.IsNullOrWhiteSpace(currency) ? null : currency.Trim().ToUpperInvariant();
    public static DateOnly Month(DateOnly date) => new(date.Year, date.Month, 1);
    // The inclusive month-start window a set of dates needs. A listing snapshot published on 2026-10-24 must ask
    // for 2026-10-01..2026-10-01, because that is the key its rate row is stored under.
    public static (DateOnly From, DateOnly To) RateWindow(IEnumerable<DateOnly> months)
    {
        var starts = months.Select(Month).Distinct().OrderBy(month => month).ToArray();
        return (starts[0], starts[^1]);
    }
    public static IEnumerable<DateOnly> Months(DateOnly from, DateOnly to)
    {
        for (var month = Month(from); month <= to; month = month.AddMonths(1)) yield return month;
    }
    // Reads exactly the requested months for one account. A request spanning several accounts reads all of them,
    // because a rate is only valid for the account that published it.
    public static async Task<RateBook> Load(WorkbenchDbContext db, IEnumerable<string?>? accounts, IEnumerable<DateOnly> months,
        CancellationToken ct)
    {
        var book = new RateBook();
        if (!months.Any()) return book;
        // Every caller may hand over any date inside a month (a listing price uses its snapshot day), while the
        // view is keyed by month start. RateWindow normalises, so the BETWEEN bounds and the cell keys agree;
        // without it a day-grain input silently yields an empty book and the response degrades to original.
        var (fromMonth, toMonth) = RateWindow(months);
        var owners = (accounts ?? []).Where(a => !string.IsNullOrWhiteSpace(a)).Distinct().ToArray();
        var rows = await Rows(db,
            "SELECT source_account,currency,rate_month,rate,rate_field FROM mart.exchange_rates " +
            "WHERE rate_month BETWEEN @from AND @to AND (cardinality(@accounts::text[])=0 OR source_account=ANY(@accounts))",
            new Dictionary<string, object?>
            {
                ["from"] = fromMonth, ["to"] = toMonth, ["accounts"] = owners
            }, ct);
        foreach (var row in rows)
        {
            var currency = Normalize(row.S("currency"));
            var rate = row.N("rate");
            if (currency is null || row["rate_month"] is not DateOnly month || rate is null or 0) continue;
            book.Add(row.S("source_account"), new RateCell(currency, rate.Value, row.S("rate_field") ?? "unknown", Month(month)));
        }
        return book;
    }
    // Vendor direction: a published rate is that currency against CNY, so source->CNY multiplies and CNY->target
    // divides; a source equal to the target is 1 without any rate. A missing/unknown currency or month is unknown.
    public static decimal? Factor(RateBook book, string? account, string? currency, DateOnly month, string target,
        ConversionTracker tracker)
    {
        var code = Normalize(currency);
        if (code is null) { tracker.Miss("未知币种@" + month.ToString("yyyy-MM")); return null; }
        if (code == target) return 1m;
        if (book.Find(account, code, Month(month)) is not { } source) { tracker.Miss(code + "@" + month.ToString("yyyy-MM")); return null; }
        var targetRate = 1m;
        if (target is not "CNY")
        {
            if (book.Find(account, target, Month(month)) is not { } targetCell) { tracker.Miss(target + "@" + month.ToString("yyyy-MM")); return null; }
            targetRate = targetCell.Rate;
            tracker.Use(account, target, targetCell);
        }
        tracker.Use(account, code, source);
        return source.Rate / targetRate;
    }
    // The response block every monetary endpoint returns. `applied` is what really happened, never the request.
    public static object Block(string requested, string applied, ConversionTracker? tracker, string? reason = null) => new
    {
        requested,
        applied,
        rateAsOf = tracker?.LatestMonth?.ToString("yyyy-MM"),
        rateSource = applied == "original" ? null : RateSource,
        unavailableReason = reason,
        rates = tracker is null ? Array.Empty<object>() : tracker.Used.Values.ToArray()
    };
    // Reason text for a request that asked for a currency but could not be converted at all.
    public static string? Unconverted(string requested, ConversionTracker? tracker, bool ratesAvailable, string? notSupported = null)
    {
        if (requested == "original") return null;
        if (notSupported is not null) return notSupported;
        if (!ratesAvailable) return NoRates;
        if (tracker is { Missing.Count: > 0 }) return "部分金额缺少对应月份的汇率或币种未知，已按未知处理：" + string.Join("、", tracker.Missing);
        return null;
    }
    // Options capability, stated from real data: available only when the account has rate rows.
    public static async Task<(object Capability, bool Available)> Capability(WorkbenchDbContext db, string? account, CancellationToken ct)
    {
        var rows = await Rows(db,
            "SELECT max(rate_month) AS latest_month,count(*) AS cells FROM mart.exchange_rates " +
            "WHERE (@account='' OR source_account=@account)",
            new Dictionary<string, object?> { ["account"] = account ?? "" }, ct);
        var cells = rows.Count == 0 ? 0 : (int)(rows[0].N("cells") ?? 0);
        var latest = rows.Count == 0 ? null : rows[0]["latest_month"] as DateOnly?;
        return cells == 0
            ? (new { state = "unavailable", currencies = Array.Empty<string>(), rateAsOf = (string?)null,
                     rateSource = (string?)null, defaultCurrency = (string?)null, unavailableReason = (string?)NoRates }, false)
            : (new { state = "available", currencies = Modes, rateAsOf = latest?.ToString("yyyy-MM"),
                     rateSource = (string?)RateSource, defaultCurrency = (string?)DefaultMode, unavailableReason = (string?)null }, true);
    }
}
