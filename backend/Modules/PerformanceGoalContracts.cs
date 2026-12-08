using System.Globalization;
using System.Text.Json;

namespace Yfn.Workbench.Api.Modules;

// Shared, dependency-free rules of the performance / revenue goals module. Everything in this file is pure (no
// database, no clock, no HTTP), so the offline checks can assert the exact month boundaries, scope semantics,
// amount validation and rate rules that ship.
//
// Non-negotiable semantics implemented here:
//   * Monthly target cells are the only stored numeric truth; quarter/year totals are derived, never stored.
//   * Amounts are CNY. There is no per-day proration: a goal always belongs to a whole business month.
//   * A custom date range that is not a set of complete natural months has no comparable completion rate; the
//     module reports interval actuals and refuses to divide them by full-month or full-quarter targets.
//   * Missing target / zero target / unknown actual all produce a null rate with a distinct state; negative actual
//     profit and rates above 100% are preserved exactly.
public static class PerformanceGoals
{
    // The local-preview API has no authenticated identity: every audit row says exactly that, never a person.
    public const string Actor = "local-preview";
    public const string Currency = "CNY";
    public const string BusinessTimeZone = "Asia/Shanghai";
    public const int MinYear = 2000;
    public const int MaxYear = 2100;
    public const int MaxReasonLength = 500;
    public const int MaxAmountScale = 2;
    public const int MaxRangeDays = 366;
    public const int MaxPeoplePerWrite = 100;
    public const int MaxAuditPageSize = 100;
    public const int MaxAuditOffset = 100_000;
    public const int MaxSourceIdentities = 500;
    public const int MaxDisplayNameLength = 80;
    public const int MaxIdentityTextLength = 200;
    public const decimal MaxAmount = 9_999_999_999_999_999.99m;
    public static readonly int[] AllMonths = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

    public const string ComparisonNotComparable =
        "自定义日期区间不是完整自然月：只返回该区间的实际金额，不按比例折算月度目标，也不给出区间完成率。";
    public const string ComparisonNotStarted =
        "所选区间还没有已结束的业务日（亚洲/上海时区），因此没有可比的已实现实际值。";
    public const string ProrationNote =
        "目标按月存储，不做月中按比例折算；跨月区间只按完整自然月参与完成率计算。";

    public static DateOnly BusinessDate(DateTimeOffset now)
    {
        var zone = TimeZoneInfo.FindSystemTimeZoneById(BusinessTimeZone);
        return DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now, zone).DateTime);
    }

    // The last elapsed business day: today's sales are still being published, so "today" is never counted as a
    // missing or complete day.
    public static DateOnly LastElapsedDay(DateOnly today) => today.AddDays(-1);

    public static DateOnly MonthStart(int year, int month) => new(year, month, 1);

    public static DateOnly MonthEnd(int year, int month) => new(year, month, DateTime.DaysInMonth(year, month));

    public static DateOnly MonthStart(DateOnly date) => new(date.Year, date.Month, 1);

    public static DateOnly MonthEnd(DateOnly date) => MonthEnd(date.Year, date.Month);

    public static IReadOnlyList<DateOnly> MonthsBetween(DateOnly from, DateOnly to)
    {
        var months = new List<DateOnly>();
        for (var month = MonthStart(from); month <= to; month = month.AddMonths(1)) months.Add(month);
        return months;
    }

    public static int QuarterOf(int month) => ((month - 1) / 3) + 1;

    public static int[] MonthsOfQuarter(int quarter) => [quarter * 3 - 2, quarter * 3 - 1, quarter * 3];

    public static bool TryMonth(string? text, out DateOnly month) =>
        DateOnly.TryParseExact(text?.Trim(), "yyyy-MM", CultureInfo.InvariantCulture, DateTimeStyles.None, out month);

    public static bool TryDate(string? text, out DateOnly date) =>
        DateOnly.TryParseExact(text?.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out date);

    // NULL (unset) is valid and stays distinct from an explicit 0. A target is a nonnegative CNY amount with at
    // most two decimals; negative targets are refused because negative profit is an actual, not a goal.
    public static bool TryAmount(decimal? value, out decimal? normalized)
    {
        normalized = null;
        if (value is not { } amount) return true;
        if (amount < 0m || amount > MaxAmount) return false;
        if (decimal.Round(amount, MaxAmountScale) != amount) return false;
        normalized = amount;
        return true;
    }

    public static bool TryReason(string? text, out string reason)
    {
        reason = text?.Trim() ?? "";
        return reason.Length is >= 1 and <= MaxReasonLength;
    }

    public static string? FormatTarget(decimal? value) => value?.ToString("0.00", CultureInfo.InvariantCulture);

    public static string? FormatMoney(decimal? value) => value?.ToString(CultureInfo.InvariantCulture);

    public static string? FormatRate(decimal? value) => value?.ToString(CultureInfo.InvariantCulture);

    public static string FormatMonth(DateOnly month) => month.ToString("yyyy-MM", CultureInfo.InvariantCulture);

    public static string FormatDate(DateOnly date) => date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    // Request amounts are accepted as JSON numbers or invariant decimal strings, because the response contract
    // serializes every amount as a decimal string. Anything else is a validation failure, never a silent 0.
    public static bool TryReadAmount(JsonElement? element, out decimal? value, out bool present)
    {
        value = null;
        present = false;
        if (element is not { } json || json.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined) return true;
        present = true;
        switch (json.ValueKind)
        {
            case JsonValueKind.String:
                if (!decimal.TryParse(json.GetString(), NumberStyles.Number, CultureInfo.InvariantCulture, out var parsed)) return false;
                value = parsed;
                return true;
            case JsonValueKind.Number:
                if (!json.TryGetDecimal(out var number)) return false;
                value = number;
                return true;
            default:
                return false;
        }
    }

    public static bool TryResolveScope(int year, int? quarter, int? month, string? from, string? to, DateOnly today,
        out GoalScope scope, out GoalError? error)
    {
        scope = null!;
        error = null;
        if (year is < MinYear or > MaxYear)
        {
            error = GoalError.BadRequest("invalidYear", $"年份必须在 {MinYear} 到 {MaxYear} 之间。");
            return false;
        }
        if (month is { } monthValue && monthValue is < 1 or > 12)
        {
            error = GoalError.BadRequest("invalidMonth", "月份必须是 1 到 12。");
            return false;
        }
        if (quarter is { } quarterValue && quarterValue is < 1 or > 4)
        {
            error = GoalError.BadRequest("invalidQuarter", "季度必须是 1 到 4。");
            return false;
        }
        var resolvedQuarter = quarter ?? (month is { } byMonth ? QuarterOf(byMonth) : null);
        if (month is { } explicitMonth && quarter is { } explicitQuarter && QuarterOf(explicitMonth) != explicitQuarter)
        {
            error = GoalError.BadRequest("quarterMonthMismatch", "所选月份不在所选季度内。");
            return false;
        }

        DateOnly periodStart, periodEnd;
        if (month is { } single)
        {
            periodStart = MonthStart(year, single);
            periodEnd = MonthEnd(year, single);
        }
        else if (resolvedQuarter is { } chosen)
        {
            periodStart = MonthStart(year, chosen * 3 - 2);
            periodEnd = MonthEnd(year, chosen * 3);
        }
        else
        {
            periodStart = new DateOnly(year, 1, 1);
            periodEnd = new DateOnly(year, 12, 31);
        }

        var hasFrom = !string.IsNullOrWhiteSpace(from);
        var hasTo = !string.IsNullOrWhiteSpace(to);
        if (hasFrom != hasTo)
        {
            error = GoalError.BadRequest("incompleteRange", "自定义区间必须同时提供 from 与 to。");
            return false;
        }
        DateOnly? customFrom = null, customTo = null;
        if (hasFrom)
        {
            if (!TryDate(from, out var parsedFrom) || !TryDate(to, out var parsedTo))
            {
                error = GoalError.BadRequest("invalidRange", "自定义区间日期必须是 yyyy-MM-dd。");
                return false;
            }
            if (parsedFrom > parsedTo)
            {
                error = GoalError.BadRequest("reversedRange", "自定义区间的开始日期晚于结束日期。");
                return false;
            }
            if (parsedFrom < periodStart || parsedTo > periodEnd)
            {
                error = GoalError.BadRequest("rangeOutsidePeriod", "自定义区间必须落在所选年份/季度/月份范围内。");
                return false;
            }
            if (parsedTo.DayNumber - parsedFrom.DayNumber > MaxRangeDays)
            {
                error = GoalError.BadRequest("rangeTooLong", $"自定义区间最长 {MaxRangeDays} 天。");
                return false;
            }
            customFrom = parsedFrom;
            customTo = parsedTo;
        }

        var lastElapsed = LastElapsedDay(today);
        var goalTo = customTo ?? periodEnd;
        var goalFrom = customFrom ?? periodStart;
        var comparable = customFrom is null || (customFrom.Value.Day == 1 && customTo!.Value == MonthEnd(customTo.Value));
        var goalMonths = comparable
            ? MonthsBetween(goalFrom, goalTo).Select(month => month.Month).Distinct().OrderBy(value => value).ToArray()
            : [];

        DateOnly? actualFrom, actualTo;
        string actualState;
        if (goalFrom > lastElapsed)
        {
            actualFrom = null;
            actualTo = null;
            actualState = "notStarted";
        }
        else
        {
            actualFrom = goalFrom;
            actualTo = goalTo < lastElapsed ? goalTo : lastElapsed;
            actualState = actualTo < goalTo ? "partial" : "complete";
        }

        var comparisonState = !comparable ? "notComparable"
            : actualFrom is null ? "notStarted"
            : actualState == "partial" ? "toDateProgress"
            : "completePeriod";
        var comparisonReason = comparisonState switch
        {
            "notComparable" => ComparisonNotComparable,
            "notStarted" => ComparisonNotStarted,
            _ => null,
        };

        scope = new GoalScope(year, resolvedQuarter, month, periodStart, periodEnd, customFrom, customTo, goalMonths,
            comparable, comparisonState, comparisonReason, actualFrom, actualTo, actualState, today, lastElapsed);
        return true;
    }
}

// A semantic request failure with the HTTP status the endpoint answers. 409 conflicts are raised by the store so
// they can carry the current revision, see PerformanceGoalConflictException.
public sealed record GoalError(int Status, string Code, string Detail)
{
    public static GoalError BadRequest(string code, string detail) => new(400, code, detail);
    public static GoalError NotFound(string code, string detail) => new(404, code, detail);
}

// The resolved goal period, comparison semantics and actual window of one dashboard request.
public sealed record GoalScope(
    int Year,
    int? Quarter,
    int? Month,
    DateOnly PeriodStart,
    DateOnly PeriodEnd,
    DateOnly? CustomFrom,
    DateOnly? CustomTo,
    int[] GoalMonths,
    bool GoalMonthsComparable,
    string ComparisonState,
    string? ComparisonReason,
    DateOnly? ActualFrom,
    DateOnly? ActualTo,
    string ActualState,
    DateOnly Today,
    DateOnly LastElapsedDay);

// Derived target total over a set of months. Amount is null whenever any month is unset, so an incomplete sum is
// never presented as a goal; MissingMonths names exactly what the UI still has to fill.
public sealed record GoalAmountTotal(decimal? Amount, string State, int[] MissingMonths);

public static class PerformanceGoalTotals
{
    public static GoalAmountTotal TargetTotal(IEnumerable<(int Month, decimal? Amount)> cells)
    {
        var list = cells.ToArray();
        if (list.Length == 0) return new GoalAmountTotal(null, "notSelected", []);
        var missing = list.Where(cell => cell.Amount is null).Select(cell => cell.Month).Distinct().Order().ToArray();
        return missing.Length > 0
            ? new GoalAmountTotal(null, "incomplete", missing)
            : new GoalAmountTotal(list.Sum(cell => cell.Amount!.Value), "complete", []);
    }

    // Team total over people: null when any person is incomplete, with the incomplete people named. Never a
    // partial team sum presented as the team goal.
    public static (decimal? Amount, string State, string[] IncompletePeople) SumKnown(
        IEnumerable<(string PersonId, decimal? Amount)> values)
    {
        var list = values.ToArray();
        if (list.Length == 0) return (null, "empty", []);
        var missing = list.Where(value => value.Amount is null).Select(value => value.PersonId)
            .Distinct(StringComparer.Ordinal).OrderBy(id => id, StringComparer.Ordinal).ToArray();
        return missing.Length > 0
            ? (null, "incomplete", missing)
            : (list.Sum(value => value.Amount!.Value), "complete", []);
    }

    // actual / target is computed only from known aggregates, never from a partial subtotal, never from a zero
    // or unset target, and never for a non-comparable range. Negative actual and rates above 1 are preserved.
    public static (decimal? Rate, string State) CompletionRate(decimal? actual, decimal? target, string actualState,
        string comparisonState, bool comparable)
    {
        if (!comparable) return (null, "notComparable");
        if (comparisonState == "notStarted") return (null, "notStarted");
        if (target is null) return (null, "targetUnset");
        if (target == 0m) return (null, "zeroTarget");
        if (actual is null) return (null, "actualUnknown");
        return (actual.Value / target.Value, "ok");
    }

    // Labelled known subtotal over people: each per-person known amount is counted exactly once, a real known zero
    // stays 0, and no known value at all is null instead of a fabricated 0.
    public static decimal? SumKnownAmounts(IEnumerable<decimal?> values)
    {
        var known = values.Where(value => value is not null).Select(value => value!.Value).ToArray();
        return known.Length == 0 ? null : known.Sum();
    }

}

// Revision rule shared by every write: a missing revision is a validation failure, a different revision is a lost
// update (409 with the current revision), and only an exactly matching revision is applied.
public static class PerformanceGoalRevisions
{
    public const string Required = "required";
    public const string Current = "current";
    public const string Stale = "stale";

    public static string State(long current, long? expected) =>
        expected is null ? Required : expected.Value == current ? Current : Stale;
}

// Inputs of one explicit future-target transfer, all derived from stored plans and target cells. Kept pure so the
// offline checks assert the exact rejection order, the moved month window and the source participation that remains.
public sealed record GoalTransferCheck(int[] Months, int[] SourceMonths, int[] DestinationMonths,
    int[] SourceAmountMonths, int[] DestinationAmountMonths);

// One side of a transfer revision gate: the expected current plan revision supplied by the caller and the
// revision actually stored on the locked plan row of that person/year.
public sealed record GoalTransferRevision(long? Expected, long Current);

// Result of the transfer revision gate: at most one of the two fields is set, and any set field means the transfer
// must be refused before anything is written.
public sealed record GoalTransferRevisionDecision(string? MissingPersonId, string? StalePersonId, long? CurrentRevision);
public sealed record GoalTransferDecision(string[] Errors, int[] Months, int[] DestinationMissingMonths,
    int[] DestinationBlockedMonths, int[] MovableSourceMonths, int[] SourceRemainingMonths);

public static class PerformanceGoalTransfers
{
    public const string SourceNotParticipating = "sourceNotParticipating";
    public const string DestinationNotParticipating = "destinationNotParticipating";
    public const string DestinationHasTargets = "destinationHasTargets";
    public const string NoTargets = "transferNoTargets";

    // Rejection order is fixed and the only overwrite case is a destination cell that is entirely unset (both
    // amounts null), which carries no target truth. Anything else is refused rather than merged or guessed.
    public static GoalTransferDecision Validate(GoalTransferCheck check)
    {
        var months = check.Months.Distinct().Order().ToArray();
        var errors = new List<string>();
        var missing = months.Where(month => !check.DestinationMonths.Contains(month)).Order().ToArray();
        var blocked = check.DestinationAmountMonths.Where(months.Contains).Distinct().Order().ToArray();
        var movable = check.SourceAmountMonths.Where(month => months.Contains(month) && check.SourceMonths.Contains(month))
            .Distinct().Order().ToArray();
        if (!months.Any(month => check.SourceMonths.Contains(month))) errors.Add(SourceNotParticipating);
        if (missing.Length > 0) errors.Add(DestinationNotParticipating);
        if (blocked.Length > 0) errors.Add(DestinationHasTargets);
        if (movable.Length == 0) errors.Add(NoTargets);
        var remaining = check.SourceMonths.Where(month => !months.Contains(month)).Distinct().Order().ToArray();
        return new GoalTransferDecision([.. errors], months, missing, blocked, movable, remaining);
    }

    // Transfer revision gate. `fromRevision` / `toRevision` are the mandatory current plan revisions of the two
    // people for the transferred year (never a person / directory revision). The endpoint rejects a missing or
    // non-positive pair with 400 revisionRequired; after both plan rows are locked, both expected revisions are
    // compared together before any target, membership, transfer or audit row is touched. A stale side is a lost
    // update (409 staleRevision) and is never resolved by silently re-reading the latest revision.
    public const string RevisionRequired = "revisionRequired";
    public const string StaleRevision = "staleRevision";

    public static bool HasRevisionPair(long? fromRevision, long? toRevision) =>
        fromRevision is > 0 && toRevision is > 0;

    public static GoalTransferRevisionDecision CheckRevisions(string sourcePersonId, GoalTransferRevision source,
        string destinationPersonId, GoalTransferRevision destination)
    {
        // Missing / non-positive revisions are a request problem and are reported before any staleness comparison,
        // so a half-filled body can never be mislabelled as a lost update.
        if (source.Expected is not > 0) return new(sourcePersonId, null, null);
        if (destination.Expected is not > 0) return new(destinationPersonId, null, null);
        if (source.Expected != source.Current) return new(null, sourcePersonId, source.Current);
        if (destination.Expected != destination.Current) return new(null, destinationPersonId, destination.Current);
        return new(null, null, null);
    }
}

// One stored transferred target month, projected read-only for the plan response. The amounts are exactly the
// original values that were moved away and the identity of the transfer is kept with them; nothing here is
// recomputed, re-priced or re-attributed.
public sealed record GoalTransferredMonth(int Month, decimal? SalesTarget, decimal? ProfitTarget, string TransferId,
    string TransferredToPersonId);

// Projection rules for one person/year plan. `months` and every annual/team target only use the ACTIVE participating
// months: a transferred cell is evidence of a month that left the source person, so it can never be shown as an
// editable cell, counted in a total or transferred a second time. It stays visible through `transferredMonths`.
public static class PerformanceGoalPlanProjection
{
    public const int MaxTransferredMonthsPerYear = 12;

    public static GoalTransferredMonth[] TransferredMonths(int year, string personId,
        IEnumerable<GoalTargetRow> targets) =>
        targets.Where(target => target.Year == year && target.PersonId == personId && target.State == "transferred")
            .Where(target => target.TransferId is { Length: > 0 } && target.TransferredToPersonId is { Length: > 0 })
            .OrderBy(target => target.Month)
            .DistinctBy(target => target.Month)
            .Take(MaxTransferredMonthsPerYear)
            .Select(target => new GoalTransferredMonth(target.Month, target.SalesTarget, target.ProfitTarget,
                target.TransferId!, target.TransferredToPersonId!))
            .ToArray();

    // A plan that still participates in at least one month counts toward the plan counts and the annual/team targets.
    // A plan whose months were all transferred away is history-only: it stays in the response for its transferred
    // evidence but must not make the team goal unknown or inflate the person count.
    public static bool CountsTowardTargets(int[] participatingMonths) => participatingMonths.Length > 0;
}

// Coordination rules for one explicit historical sales identity. Two different people claiming the same
// (source account, historical owner) may not both pass the overlap check and commit, so every claim write of that
// identity takes the same transaction-scoped PostgreSQL advisory lock before it reads the existing claims. The key is
// namespace-prefixed so it can never collide with the translation / collector advisory locks, and the source-account
// length makes the concatenation unambiguous (two different pairs can never produce the same key).
public static class PerformanceGoalIdentityRules
{
    public const string LockNamespace = "ops.performance_goal_source_identity:";

    public static string LockKey(string sourceAccount, string ownerName) =>
        LockNamespace + sourceAccount.Length.ToString(CultureInfo.InvariantCulture) + ":" + sourceAccount + ownerName;

    // The supplied source account and historical owner name are exact business facts: they are stored and matched
    // verbatim against mart.reporting_sales_daily, so surrounding spaces are part of the value and are never trimmed,
    // case-folded or otherwise normalised. Only an absent/blank value or a raw length above the limit is rejected.
    public static bool TryIdentityText(string? value, out string exact)
    {
        exact = value ?? "";
        return !string.IsNullOrWhiteSpace(exact) && exact.Length <= PerformanceGoals.MaxIdentityTextLength;
    }

    // Inclusive business-month windows overlap when neither ends before the other starts; a null ToMonth is open ended
    // and therefore overlaps every later window. Same rule as the write-path rejection, kept pure for the checks.
    public static bool Overlaps(DateOnly from1, DateOnly? to1, DateOnly from2, DateOnly? to2) =>
        (to1 is null || from2 <= to1.Value) && (to2 is null || from1 <= to2.Value);
}
