using Yfn.Workbench.Api.Infrastructure;

namespace Yfn.Workbench.Api.Modules;

// One monthly fact row of the published business-day sales report, already summed per (source account, historical
// owner name, currency, business month). A null Sales or NetProfit means the published rows of that month did not all
// carry the field, so the month is unknown instead of a fabricated zero.
public sealed record GoalActualFact(string SourceAccount, string OwnerName, string? Currency, DateOnly Month,
    decimal? Sales, decimal? NetProfit);

// One explicit claim of a historical sales identity for a stable person over an inclusive business-month window.
public sealed record GoalIdentityClaim(string PersonId, string SourceAccount, string OwnerName, DateOnly FromMonth,
    DateOnly? ToMonth)
{
    public bool Covers(DateOnly month) => month >= FromMonth && (ToMonth is null || month <= ToMonth.Value);
}

public sealed record GoalMonthMoney(int Month, decimal? Sales, decimal? NetProfit, string State);

// Per-person actual money in CNY for the requested interval. Months that the person does not participate in are
// reported separately and never contribute to the totals. Known* is a labelled subtotal of the months whose amount
// is known; it is never presented as a comparable completion of a full-period target.
public sealed record GoalPersonActual(string PersonId, GoalMonthMoney[] Months, decimal? Sales, decimal? NetProfit,
    decimal? KnownSales, decimal? KnownNetProfit, string State, int[] UnknownMonths, int[] PartialMonths,
    string[] Reasons);

public sealed record GoalActualsResult(GoalPersonActual[] People, string[] Conflicts, int FactRows, int MappedFactRows,
    bool RequiresRate);

// Team actual over the selected people, all derived from the per-person results so nothing is counted twice. Full
// sales/profit are only set when every included person is complete; the labelled known subtotals sum each person's
// known amount exactly once and are null when no person has one (including a not-started period).
public sealed record GoalTeamActual(string State, decimal? Sales, decimal? NetProfit, decimal? KnownSales,
    decimal? KnownNetProfit);

// Publication coverage of the published business-day sales report, scoped to the exact source accounts this request
// selected. A business day is covered for one source account only when that account/day has at least one 072/asin
// publication row and EVERY such row is projected: one projected scope row never proves a day that another published
// scope row (another market) left unprojected, and another account's coverage never proves this account's day.
public sealed class GoalCoverage
{
    private readonly Dictionary<string, HashSet<DateOnly>> daysByAccount = new(StringComparer.Ordinal);

    public GoalCoverage(bool available, IEnumerable<KeyValuePair<string, IEnumerable<DateOnly>>>? daysByAccount = null)
    {
        Available = available;
        foreach (var entry in daysByAccount ?? [])
            this.daysByAccount[entry.Key] = [.. entry.Value];
    }

    // No publication coverage at all: every required account/month is unknown, never zero.
    public static GoalCoverage Unavailable { get; } = new(false);

    public bool Available { get; }

    public IReadOnlyCollection<string> Accounts => daysByAccount.Keys;

    // The same covered day set for each listed account, for callers that already grouped the rows per account.
    public static GoalCoverage ForAccounts(IEnumerable<string> accounts, IEnumerable<DateOnly> coveredDays)
    {
        var days = coveredDays.ToArray();
        return new GoalCoverage(true, accounts.Distinct(StringComparer.Ordinal)
            .Select(account => new KeyValuePair<string, IEnumerable<DateOnly>>(account, days)));
    }

    public bool Covers(string account, DateOnly day) =>
        daysByAccount.TryGetValue(account, out var days) && days.Contains(day);
}

// Pure actual aggregation of the goals module: exact identity claims, per-account/per-month CNY conversion against
// the published monthly rate book, publication coverage per requested day, and no fabricated zero. The caller only
// supplies already-published rows and the shared rate book; nothing here opens a connection or invents a value.
public static class PerformanceGoalActuals
{
    public const string StateComplete = "complete";
    public const string StatePartialCoverage = "partialCoverage";
    public const string StateUnknown = "unknown";
    public const string StateNotParticipating = "notParticipating";

    // Automatic operator matching is read-only and monthly. Explicit historical mappings remain authoritative,
    // including ended mappings; they must not be silently reactivated by a matching display name.
    public static GoalIdentityClaim[] ResolveClaims(IReadOnlyList<GoalIdentityClaim> explicitClaims,
        IReadOnlyDictionary<string, string> names, IReadOnlyDictionary<string, int[]> participatingMonths,
        IReadOnlyList<GoalActualFact> facts, DateOnly from, DateOnly to)
    {
        var result = explicitClaims.ToList();
        var configured = explicitClaims.Select(c => c.PersonId).ToHashSet(StringComparer.Ordinal);
        var observed = facts.Select(f => (f.SourceAccount, f.OwnerName, Month: PerformanceGoals.MonthStart(f.Month)))
            .Distinct().ToArray();
        foreach (var person in names)
        {
            if (configured.Contains(person.Key)) continue;
            var owned = participatingMonths.GetValueOrDefault(person.Key) ?? [];
            foreach (var month in PerformanceGoals.MonthsBetween(from, to).Where(m => owned.Contains(m.Month)))
                foreach (var identity in observed.Where(f => f.Month == month &&
                    string.Equals(f.OwnerName, person.Value, StringComparison.Ordinal)))
                    result.Add(new(person.Key, identity.SourceAccount, identity.OwnerName, month, month));
        }
        return result.ToArray();
    }

    public static GoalActualsResult Build(
        IReadOnlyList<GoalActualFact> facts,
        IReadOnlyList<GoalIdentityClaim> claims,
        IReadOnlyDictionary<string, int[]> participatingMonths,
        IReadOnlyList<string> personIds,
        RateBook book,
        GoalCoverage coverage,
        DateOnly from,
        DateOnly to,
        ConversionTracker tracker)
    {
        var months = PerformanceGoals.MonthsBetween(from, to);
        var firstMonth = months[0];
        var lastMonth = months[^1];
        // True only when a participating month actually needed a published rate. An all-CNY scope needs no exchange
        // rate at all, so an empty rate book must not be reported as a missing-rate problem.
        var requiresRate = false;

        // (account, owner, month) -> persons claiming it. Two people claiming one identity in one month is prevented
        // by the write path, but an inherited overlap is reported as unknown instead of being split or double counted.
        var claimsByKey = new Dictionary<(string Account, string Owner, DateOnly Month), List<string>>();
        var keysByPersonMonth = new Dictionary<(string PersonId, DateOnly Month), List<(string Account, string Owner)>>();
        foreach (var claim in claims)
        {
            var account = claim.SourceAccount;
            var owner = claim.OwnerName;
            foreach (var month in months)
            {
                if (!claim.Covers(month)) continue;
                var key = (account, owner, month);
                if (!claimsByKey.TryGetValue(key, out var claimants)) claimsByKey[key] = claimants = [];
                if (!claimants.Contains(claim.PersonId, StringComparer.Ordinal)) claimants.Add(claim.PersonId);
                var personKey = (claim.PersonId, month);
                if (!keysByPersonMonth.TryGetValue(personKey, out var identityKeys))
                    keysByPersonMonth[personKey] = identityKeys = [];
                if (!identityKeys.Contains((account, owner))) identityKeys.Add((account, owner));
            }
        }

        var conflictedKeys = new HashSet<(string Account, string Owner, DateOnly Month)>();
        var conflicts = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var entry in claimsByKey)
        {
            if (entry.Value.Count < 2) continue;
            conflictedKeys.Add(entry.Key);
            conflicts.Add(entry.Key.Account + " / " + entry.Key.Owner + " @ " + PerformanceGoals.FormatMonth(entry.Key.Month));
        }

        var factsByKey = new Dictionary<(string Account, string Owner, DateOnly Month), List<GoalActualFact>>();
        var factRows = 0;
        foreach (var fact in facts)
        {
            factRows++;
            var month = PerformanceGoals.MonthStart(fact.Month);
            if (month < firstMonth || month > lastMonth) continue;
            var key = (fact.SourceAccount, fact.OwnerName, month);
            if (!factsByKey.TryGetValue(key, out var list)) factsByKey[key] = list = [];
            list.Add(fact);
        }
        var mappedFactRows = factsByKey.Where(entry => claimsByKey.ContainsKey(entry.Key)).Sum(entry => entry.Value.Count);

        var people = new List<GoalPersonActual>();
        foreach (var personId in personIds)
        {
            int[] ownedMonths = participatingMonths.TryGetValue(personId, out var owned) ? owned : [];
            var cells = new List<GoalMonthMoney>();
            var unknownMonths = new List<int>();
            var partialMonths = new List<int>();
            var reasons = new SortedSet<string>(StringComparer.Ordinal);
            var includedAny = false;
            var anyUnknown = false;
            var anyPartial = false;

            foreach (var month in months)
            {
                var monthNumber = month.Month;
                if (!ownedMonths.Contains(monthNumber))
                {
                    cells.Add(new GoalMonthMoney(monthNumber, null, null, StateNotParticipating));
                    continue;
                }
                includedAny = true;
                var identityKeys = keysByPersonMonth.GetValueOrDefault((personId, month)) ?? new List<(string Account, string Owner)>();
                string state;
                decimal? sales = null;
                decimal? profit = null;
                if (!coverage.Available)
                {
                    state = StateUnknown;
                    reasons.Add("发布覆盖不可用（072/asin），无法确认该月实际值");
                }
                else if (identityKeys.Count == 0)
                {
                    state = StateUnknown;
                    reasons.Add("该月未匹配到同名运营销售记录或有效历史销售身份，实际值未知而不是 0");
                }
                else if (identityKeys.Any(key => conflictedKeys.Contains((key.Account, key.Owner, month))))
                {
                    state = StateUnknown;
                    reasons.Add("同一来源账户与历史负责人在该月被多人声明，实际值未知");
                }
                else
                {
                    var monthSales = 0m;
                    var monthProfit = 0m;
                    var fxMissing = false;
                    var fieldUnknown = false;
                    foreach (var key in identityKeys)
                    {
                        if (!factsByKey.TryGetValue((key.Account, key.Owner, month), out var rows)) continue;
                        foreach (var fact in rows)
                        {
                            // The shared monthly rate book is account scoped and only matches the exact business month:
                            // a missing or conflicting rate makes this month unknown, never an original-currency figure
                            // labelled as CNY. A native CNY fact needs no rate and is not a conversion miss.
                            if (Currency.Normalize(fact.Currency) != PerformanceGoals.Currency) requiresRate = true;
                            var factor = Currency.Factor(book, fact.SourceAccount, fact.Currency, month,
                                PerformanceGoals.Currency, tracker);
                            if (factor is null)
                            {
                                fxMissing = true;
                                continue;
                            }
                            if (fact.Sales is null) fieldUnknown = true;
                            else monthSales += fact.Sales.Value * factor.Value;
                            if (fact.NetProfit is null) fieldUnknown = true;
                            else monthProfit += fact.NetProfit.Value * factor.Value;
                        }
                    }
                    if (fxMissing)
                    {
                        state = StateUnknown;
                        reasons.Add("缺少该来源账户与业务月份的 CNY 汇率，实际值未知");
                    }
                    else if (fieldUnknown)
                    {
                        state = StateUnknown;
                        reasons.Add("该月已发布行没有完整提供销售额或净利润，实际值未知");
                    }
                    else
                    {
                        // Completeness is judged per person/month and per required source account, never from a global
                        // union: account A's fully projected days say nothing about the person's missing account B, and a
                        // missing/unprojected scope row of one account keeps that account's day uncovered.
                        var (sliceStart, sliceEnd) = SliceBounds(month, from, to);
                        var expectedDays = sliceEnd < sliceStart ? 0 : sliceEnd.DayNumber - sliceStart.DayNumber + 1;
                        var accounts = identityKeys.Select(key => key.Account).Distinct(StringComparer.Ordinal).ToArray();
                        var perAccount = accounts
                            .Select(account => (Account: account,
                                Covered: CoveredDays(coverage, account, sliceStart, sliceEnd)))
                            .ToArray();
                        var uncovered = perAccount.Where(entry => entry.Covered < expectedDays).ToArray();
                        if (uncovered.Length == 0)
                        {
                            // Every required account/day has its published scope rows projected: a month without any fact
                            // row is a real zero.
                            state = StateComplete;
                        }
                        else if (perAccount.Any(entry => entry.Covered > 0))
                        {
                            state = StatePartialCoverage;
                            reasons.Add($"{PerformanceGoals.FormatMonth(month)} 按来源账户核对发布覆盖：来源账户 " +
                                string.Join("、", uncovered.Select(entry => entry.Account)) +
                                " 未覆盖请求区间的全部已发布日，金额只是已知小计");
                        }
                        else
                        {
                            state = StateUnknown;
                            reasons.Add($"{PerformanceGoals.FormatMonth(month)} 所需来源账户在该区间没有任何完整发布日，实际值未知而不是 0");
                        }
                        if (state != StateUnknown)
                        {
                            sales = monthSales;
                            profit = monthProfit;
                        }
                    }
                }

                if (state == StateUnknown) anyUnknown = true;
                if (state == StatePartialCoverage) anyPartial = true;
                if (state == StateUnknown) unknownMonths.Add(monthNumber);
                if (state == StatePartialCoverage) partialMonths.Add(monthNumber);
                cells.Add(new GoalMonthMoney(monthNumber, sales, profit, state));
            }

            var included = cells.Where(cell => cell.State != StateNotParticipating).ToArray();
            string personState;
            decimal? totalSales = null;
            decimal? totalProfit = null;
            var knownSales = included.Where(cell => cell.Sales is not null).Select(cell => cell.Sales!.Value).DefaultIfEmpty(0m).Sum();
            var knownProfit = included.Where(cell => cell.NetProfit is not null).Select(cell => cell.NetProfit!.Value).DefaultIfEmpty(0m).Sum();
            var hasKnown = included.Any(cell => cell.Sales is not null);

            if (!includedAny) personState = StateNotParticipating;
            else if (anyUnknown) personState = StateUnknown;
            else if (anyPartial) personState = StatePartialCoverage;
            else personState = StateComplete;

            if (personState == StateComplete)
            {
                totalSales = knownSales;
                totalProfit = knownProfit;
            }
            people.Add(new GoalPersonActual(personId, [.. cells], totalSales, totalProfit,
                hasKnown ? knownSales : null, hasKnown ? knownProfit : null, personState,
                [.. unknownMonths], [.. partialMonths], [.. reasons]));
        }
        return new GoalActualsResult([.. people], [.. conflicts], factRows, mappedFactRows, requiresRate);
    }

    // Team actual over the selected people. Full amounts and completion stay null unless every included person is
    // complete; the labelled known subtotals count each person's known amount exactly once and are null when nobody has
    // a known amount (a not-started period, or a period where every included person is unknown).
    public static GoalTeamActual TeamActual(bool started, IEnumerable<GoalPersonActual?> people)
    {
        var included = people.Where(person => person is { State: not StateNotParticipating }).Select(person => person!)
            .ToArray();
        var state = !started ? "notStarted"
            : included.Length == 0 ? "notParticipating"
            : included.Any(person => person.State == StateUnknown) ? StateUnknown
            : included.Any(person => person.State == StatePartialCoverage) ? "partial"
            : StateComplete;
        var complete = state == StateComplete;
        return new GoalTeamActual(state,
            complete ? included.Sum(person => person.Sales!.Value) : null,
            complete ? included.Sum(person => person.NetProfit!.Value) : null,
            PerformanceGoalTotals.SumKnownAmounts(included.Select(person => person.KnownSales)),
            PerformanceGoalTotals.SumKnownAmounts(included.Select(person => person.KnownNetProfit)));
    }

    // The exact day window of one month inside the requested interval, so a custom sub-month range is judged against
    // its own days instead of the whole month.
    private static (DateOnly Start, DateOnly End) SliceBounds(DateOnly month, DateOnly from, DateOnly to)
    {
        var start = from > month ? from : month;
        var end = to < PerformanceGoals.MonthEnd(month) ? to : PerformanceGoals.MonthEnd(month);
        return (start, end);
    }

    // Covered days of one source account inside that slice. A day is covered only when the account has at least one
    // published scope row for it and every published scope row of that account/day is projected (see GoalCoverage).
    private static int CoveredDays(GoalCoverage coverage, string account, DateOnly start, DateOnly end)
    {
        if (end < start) return 0;
        var covered = 0;
        for (var day = start; day <= end; day = day.AddDays(1)) if (coverage.Covers(account, day)) covered++;
        return covered;
    }
}
