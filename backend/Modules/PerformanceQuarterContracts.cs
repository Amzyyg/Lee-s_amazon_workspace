using System.Globalization;
using System.Text.Json;

namespace Yfn.Workbench.Api.Modules;

// Response/request contracts and the pure rules of the quarterly performance (业绩管理) views: context, period,
// metric, team/operator totals, listing drill-down, the editable quarterly sheet and its save request/response.
//
// Everything in PerformanceQuarterRules is pure and deterministic: no database, no HTTP, no system clock, no
// culture-dependent formatting. The single source of truth for month/target semantics stays PerformanceGoals
// (see PerformanceGoalContracts.cs); this file only adds the quarterly presentation layer on top of it, and never
// re-implements a month boundary, an amount limit or a validation detail that already lives there.

public sealed record PerformanceContextDto(
    string Currency,
    string TimeZone,
    string Today,
    string LastElapsedDay,
    int DefaultYear,
    int DefaultQuarter,
    int DefaultMonth,
    int MinYear,
    int MaxYear,
    IReadOnlyList<int> AvailableYears);

public sealed record PerformancePeriodDto(
    string Mode,
    int Year,
    int? Quarter,
    int? Month,
    string StartDate,
    string EndDate,
    string LastElapsedDay,
    string? ActualFrom,
    string? ActualTo,
    int ElapsedDays,
    int TotalDays,
    int RemainingDays,
    string TimeProgressRate);

public sealed record PerformanceMetricDto(
    string? Target,
    string TargetState,
    string? Actual,
    string? KnownActual,
    string ActualState,
    string? CompletionRate,
    string? PaceState,
    string? DailyRequired);

public sealed record PerformanceTotalsDto(
    PerformanceMetricDto Sales,
    PerformanceMetricDto Profit,
    string? NetProfitRate,
    string? TargetProfitRate,
    string? DailyRequiredSales,
    string? DailyRequiredProfit);

public sealed record PerformanceMonthBreakdownDto(
    int Month,
    PerformanceMetricDto Sales,
    PerformanceMetricDto Profit);

public sealed record PerformanceOperatorDto(
    string Operator,
    string DisplayName,
    string? PersonId,
    bool IsUnassigned,
    int ListingCount,
    PerformanceTotalsDto Totals);

public sealed record PerformanceOverviewDto(
    string Currency,
    PerformancePeriodDto Period,
    PerformanceTotalsDto Team,
    IReadOnlyList<PerformanceMonthBreakdownDto> Months,
    IReadOnlyList<PerformanceOperatorDto> Operators,
    IReadOnlyList<string> Warnings);

public sealed record PerformanceListingRowDto(
    string SourceAccount,
    string? StoreName,
    string? Site,
    string? MarketId,
    string? ListingId,
    string? Sku,
    string? Asin,
    string? Title,
    string? SalesState,
    string MatchKind,
    long? Units,
    string? Sales,
    string? Profit,
    string? KnownSales,
    string? KnownProfit,
    string? NetProfitRate);

public sealed record PerformanceOperatorListingsDto(
    string Currency,
    PerformancePeriodDto Period,
    string Operator,
    string DisplayName,
    int ListingCount,
    PerformanceTotalsDto Totals,
    IReadOnlyList<PerformanceListingRowDto> Rows,
    int Limit,
    int Offset,
    int Total,
    IReadOnlyList<string> Warnings);

// One editable quarterly sheet cell. The two amounts are always null (unset) or an explicit nonnegative CNY amount;
// Conflicted marks a cell whose stored plan rows disagree, so the UI must force an explicit re-entry instead of
// silently picking one of the conflicting values.
public sealed record PerformanceCellDto(
    int Month,
    string? SalesTarget,
    string? ProfitTarget,
    bool Conflicted = false);

// The previous quarter's realized actuals shown next to the editable plan, so the reviewer can compare plan to fact.
public sealed record PerformancePrevActualDto(
    int Year,
    int Quarter,
    string? Sales,
    string? Profit,
    string? KnownSales,
    string? KnownProfit,
    string? NetProfitRate,
    string ActualState);

public sealed record PerformanceSheetRowDto(
    string Operator,
    string? PersonId,
    string PlanRevision,
    int ListingCount,
    PerformancePrevActualDto PrevActual,
    IReadOnlyList<PerformanceCellDto> Months);

public sealed record PerformanceSheetDto(
    int Year,
    int Quarter,
    int PrevYear,
    int PrevQuarter,
    string Currency,
    IReadOnlyList<int> Months,
    IReadOnlyList<PerformanceSheetRowDto> Rows,
    IReadOnlyList<string> Warnings);

// Raw JSON is kept as JsonElement on purpose: a missing key (Undefined) is a validation failure, while an explicit
// null clears the cell. PerformanceQuarterRules.TryTarget is the only reader of these elements.
public sealed record PerformanceSheetSaveCellInput(int? Month, JsonElement SalesTarget, JsonElement ProfitTarget);

public sealed record PerformanceSheetSaveRowInput(
    string? Operator,
    string? PlanRevision,
    IReadOnlyList<PerformanceSheetSaveCellInput>? Months);

public sealed record PerformanceSheetSaveRequest(string? Note, IReadOnlyList<PerformanceSheetSaveRowInput>? Rows);

public sealed record PerformanceSavedRevisionDto(string Operator, string PersonId, string PlanRevision);

public sealed record PerformanceSheetSaveResponse(
    int Year,
    int Quarter,
    int SavedOperators,
    int SavedMonths,
    IReadOnlyList<PerformanceSavedRevisionDto> Revisions,
    IReadOnlyList<string> Warnings);

public static class PerformanceQuarterRules
{
    // Sales rows whose owner could not be resolved are grouped under one explicit, non-person bucket. It is a
    // reserved key: TryOperator refuses it, so a real operator name can never collide with the unassigned bucket.
    public const string UnassignedOperator = "__unassigned__";
    public const string UnassignedDisplayName = "未分配负责人链接";

    public const int DefaultListingPageSize = 50;
    public const int MaxListingPageSize = 200;
    public const int MaxListingOffset = 100_000;

    public const string OperatorLockNamespace = "ops.performance_goal_operator:";

    // Length-prefixed so two different operator names can never produce the same advisory-lock key.
    public static string OperatorLockKey(string operatorName) =>
        OperatorLockNamespace + operatorName.Length.ToString(CultureInfo.InvariantCulture) + ":" + operatorName;

    public static (int Year, int Quarter) PreviousQuarter(int year, int quarter) =>
        quarter == 1 ? (year - 1, 4) : (year, quarter - 1);

    public static bool TryPeriod(string? mode, int year, int? quarter, int? month, DateOnly today,
        out PerformancePeriodDto period, out GoalError? error) =>
        TryPeriod(mode, year, quarter, month, today, out period, out _, out _, out _, out _, out error);

    public static bool TryPeriod(string? mode, int year, int? quarter, int? month, DateOnly today,
        out PerformancePeriodDto period, out DateOnly startDate, out DateOnly endDate, out DateOnly? actualFrom,
        out DateOnly? actualTo, out GoalError? error)
    {
        period = default!;
        startDate = default;
        endDate = default;
        actualFrom = null;
        actualTo = null;
        error = null;

        if (year is < PerformanceGoals.MinYear or > PerformanceGoals.MaxYear)
        {
            error = GoalError.BadRequest("invalidYear",
                $"年份必须在 {PerformanceGoals.MinYear} 到 {PerformanceGoals.MaxYear} 之间。");
            return false;
        }

        var normalizedMode = (mode ?? "").Trim().ToLowerInvariant();
        if (normalizedMode is not ("month" or "quarter" or "year"))
        {
            error = GoalError.BadRequest("invalidMode", "统计口径只能是 month、quarter 或 year。");
            return false;
        }

        int? resolvedQuarter;
        switch (normalizedMode)
        {
            case "month":
            {
                if (month is not { } monthValue || monthValue is < 1 or > 12)
                {
                    error = GoalError.BadRequest("invalidMonth", "月份必须在 1 到 12 之间。");
                    return false;
                }

                var quarterOfMonth = PerformanceGoals.QuarterOf(monthValue);
                if (quarter is { } givenQuarter && givenQuarter != quarterOfMonth)
                {
                    error = GoalError.BadRequest("mismatchedQuarter",
                        $"月份 {monthValue} 与季度 Q{givenQuarter} 不一致：{monthValue} 月属于 Q{quarterOfMonth}。");
                    return false;
                }

                resolvedQuarter = quarterOfMonth;
                startDate = new DateOnly(year, monthValue, 1);
                endDate = PerformanceGoals.MonthEnd(year, monthValue);
                break;
            }
            case "quarter":
            {
                if (quarter is not { } quarterValue || quarterValue is < 1 or > 4)
                {
                    error = GoalError.BadRequest("invalidQuarter", "季度必须在 1 到 4 之间。");
                    return false;
                }

                if (month is not null)
                {
                    error = GoalError.BadRequest("unexpectedMonth", "按季度查看时不能同时指定月份。");
                    return false;
                }

                resolvedQuarter = quarterValue;
                startDate = new DateOnly(year, quarterValue * 3 - 2, 1);
                endDate = PerformanceGoals.MonthEnd(year, quarterValue * 3);
                break;
            }
            default:
            {
                if (quarter is not null || month is not null)
                {
                    error = GoalError.BadRequest("unexpectedSubPeriod", "按年度查看时不能同时指定季度或月份。");
                    return false;
                }

                resolvedQuarter = null;
                startDate = new DateOnly(year, 1, 1);
                endDate = new DateOnly(year, 12, 31);
                break;
            }
        }

        // Today's sales are still being published, so the elapsed window always ends on the last business day that
        // has already closed - and never extends beyond the requested period.
        var lastElapsed = PerformanceGoals.LastElapsedDay(today);
        var totalDays = endDate.DayNumber - startDate.DayNumber + 1;

        int elapsedDays;
        if (lastElapsed < startDate)
        {
            elapsedDays = 0;
            actualFrom = null;
            actualTo = null;
        }
        else
        {
            var cutoff = lastElapsed < endDate ? lastElapsed : endDate;
            elapsedDays = cutoff.DayNumber - startDate.DayNumber + 1;
            actualFrom = startDate;
            actualTo = cutoff;
        }

        period = new PerformancePeriodDto(
            normalizedMode,
            year,
            resolvedQuarter,
            normalizedMode == "month" ? month : null,
            startDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            endDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            lastElapsed.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            actualFrom?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            actualTo?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            elapsedDays,
            totalDays,
            totalDays - elapsedDays,
            RateText((decimal)elapsedDays / totalDays)!);
        return true;
    }

    // A missing key is a client bug (the cell was not sent), so Undefined fails; an explicit null clears the cell.
    // Numbers are refused on purpose: the wire contract carries every amount as an invariant decimal string, and
    // accepting JSON numbers would reintroduce binary floating point silently.
    public static bool TryTarget(JsonElement value, out decimal? amount)
    {
        amount = null;
        switch (value.ValueKind)
        {
            case JsonValueKind.Undefined:
                return false;
            case JsonValueKind.Null:
                return true;
            case JsonValueKind.String:
                break;
            default:
                return false;
        }

        var text = value.GetString() ?? "";
        if (!IsPlainAmount(text)) return false;
        if (!decimal.TryParse(text, NumberStyles.None | NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture,
                out var parsed)) return false;
        if (parsed < 0m || parsed > PerformanceGoals.MaxAmount) return false;

        amount = decimal.Round(parsed, 2, MidpointRounding.AwayFromZero);
        return true;
    }

    // Operator identity mirrors the read side: SQL btrim(t.name) and PerformanceCurrentListingRead
    // .ExtractPrimaryOperator strip ASCII spaces (' ') only, so this trims the same way. Anything else —
    // including NBSP (\u00A0) — stays part of the name, and the comparison stays case-sensitive.
    // ASCII control characters are rejected outright by !name.Any(char.IsControl).
    public static bool TryOperator(string? raw, out string name)
    {
        name = (raw ?? "").Trim(' ');
        return name.Length != 0
               && name.Length <= PerformanceGoals.MaxDisplayNameLength
               && name != UnassignedOperator
               && !name.Any(char.IsControl);
    }

    public static bool TryNote(string? raw, int year, int quarter, out string reason)
    {
        var trimmed = (raw ?? "").Trim();
        if (trimmed.Length == 0)
        {
            reason = $"录入 {year} Q{quarter} 业绩目标";
            return true;
        }

        if (trimmed.Length > PerformanceGoals.MaxReasonLength)
        {
            reason = "";
            return false;
        }

        reason = trimmed;
        return true;
    }

    public static bool TryRevision(string? raw, out long revision)
    {
        if (raw is not { Length: > 0 } || !raw.All(char.IsAsciiDigit))
        {
            revision = 0;
            return false;
        }

        return long.TryParse(raw, NumberStyles.None, CultureInfo.InvariantCulture, out revision);
    }

    public static (decimal? Amount, string State) TargetSum(IEnumerable<decimal?> eligibleCells) =>
        TargetSum(eligibleCells, false);

    // A quarter target is the sum of its *eligible* month cells only. One unset month makes the quarter target
    // partial (never silently equal to the sum of the set months), and a stored conflict suppresses the number
    // entirely: the reviewer must decide before any total can be trusted.
    public static (decimal? Amount, string State) TargetSum(IEnumerable<decimal?> eligibleCells, bool hasConflict)
    {
        if (hasConflict) return (null, "conflict");

        var cells = eligibleCells as decimal?[] ?? eligibleCells.ToArray();
        if (cells.Length == 0) return (null, "unset");

        decimal sum = 0m;
        var unsetCount = 0;
        foreach (var cell in cells)
        {
            if (cell is { } value) sum += value;
            else unsetCount++;
        }

        if (unsetCount == cells.Length) return (null, "unset");
        return unsetCount > 0 ? (sum, "partial") : (sum, "complete");
    }

    public static PerformanceMetricDto Metric(decimal? target, string targetState, decimal? fullActual,
        decimal? knownActual, string actualState, PerformancePeriodDto period)
    {
        var targetText = targetState == "conflict" ? null : TargetText(target);
        var actualText = actualState == "complete" && fullActual is not null ? DecimalText(fullActual) : null;

        string? completionRate = null;
        if (actualState == "complete" && fullActual is not null && targetState != "conflict" && target is > 0m)
            completionRate = RateText(fullActual.Value / target.Value);

        string? paceState;
        if (period.ElapsedDays <= 0 || actualState == "notStarted")
        {
            paceState = "notStarted";
        }
        else if (targetState == "conflict")
        {
            paceState = null;
        }
        else if (target is null || target.Value <= 0m)
        {
            paceState = "noTarget";
        }
        else if (actualState != "complete" || fullActual is null)
        {
            paceState = null;
        }
        else if (fullActual.Value >= target.Value)
        {
            paceState = "completed";
        }
        else
        {
            // Linear pace: compare like with like by scaling both sides to the whole period.
            var actualPace = fullActual.Value * period.TotalDays;
            var targetPace = target.Value * period.ElapsedDays;
            paceState = actualPace > targetPace ? "ahead" : actualPace == targetPace ? "onTrack" : "behind";
        }

        string? dailyRequired = null;
        if (period.RemainingDays > 0 && targetState != "conflict" && target is > 0m)
        {
            if (period.ElapsedDays == 0)
            {
                dailyRequired = TargetText(
                    decimal.Round(target.Value / period.TotalDays, 2, MidpointRounding.AwayFromZero));
            }
            else if (actualState == "complete" && fullActual is not null)
            {
                dailyRequired = TargetText(decimal.Round(
                    Math.Max(target.Value - fullActual.Value, 0m) / period.RemainingDays, 2,
                    MidpointRounding.AwayFromZero));
            }
        }

        return new PerformanceMetricDto(targetText, targetState, actualText, DecimalText(knownActual), actualState,
            completionRate, paceState, dailyRequired);
    }

    public static PerformanceTotalsDto Totals(PerformanceMetricDto sales, PerformanceMetricDto profit,
        decimal? fullSales, decimal? fullProfit, string actualState, decimal? salesTarget, string salesTargetState,
        decimal? profitTarget, string profitTargetState)
    {
        var netProfitRate = actualState == "complete" && fullSales is > 0m && fullProfit is not null
            ? RateText(fullProfit.Value / fullSales.Value)
            : null;

        var targetProfitRate = salesTargetState != "conflict" && profitTargetState != "conflict"
                               && salesTarget is > 0m && profitTarget is not null
            ? RateText(profitTarget.Value / salesTarget.Value)
            : null;

        return new PerformanceTotalsDto(sales, profit, netProfitRate, targetProfitRate, sales.DailyRequired,
            profit.DailyRequired);
    }

    public static string? TargetText(decimal? amount) => amount?.ToString("0.00", CultureInfo.InvariantCulture);

    public static string? DecimalText(decimal? value) =>
        value is null
            ? null
            : decimal.Round(value.Value, 4, MidpointRounding.AwayFromZero)
                .ToString("0.00##", CultureInfo.InvariantCulture);

    public static string? RateText(decimal? value) =>
        value is null
            ? null
            : decimal.Round(value.Value, 6, MidpointRounding.AwayFromZero)
                .ToString("0.######", CultureInfo.InvariantCulture);

    // Exact equivalent of ^\d+(\.\d{1,2})?$ for ASCII input: no sign, no spaces, no grouping separator, no exponent.
    private static bool IsPlainAmount(string text)
    {
        if (text.Length == 0) return false;

        var index = 0;
        while (index < text.Length && char.IsAsciiDigit(text[index])) index++;
        if (index == 0) return false;
        if (index == text.Length) return true;
        if (text[index] != '.') return false;

        index++;
        var fractionStart = index;
        while (index < text.Length && char.IsAsciiDigit(text[index])) index++;
        var fractionLength = index - fractionStart;
        return fractionLength is >= 1 and <= 2 && index == text.Length;
    }
}
