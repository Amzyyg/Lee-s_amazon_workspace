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

// ListingCount is the distinct physical listing count over the whole requested period: a listing that lands in two
// quarter buckets is still one link. Rosters carries one resolved quarter roster per included quarter, in chronological
// order, and describes the same membership the operators, team and month figures were computed with.
public sealed record PerformanceOverviewDto(
    string Currency,
    PerformancePeriodDto Period,
    PerformanceTotalsDto Team,
    int ListingCount,
    IReadOnlyList<QuarterRosterDto> Rosters,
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
    // Rows is the active membership only; AvailableRows carries the removed names, the candidates and every other
    // nonactive name that still has a plan revision or a target cell, with the same cells and the original planRevision,
    // so an exact typed-name re-entry restores what was stored instead of inventing a cell.
    QuarterRosterDto Roster,
    IReadOnlyList<PerformanceSheetRowDto> Rows,
    IReadOnlyList<PerformanceSheetRowDto> AvailableRows,
    IReadOnlyList<string> Warnings);

// Raw JSON is kept as JsonElement on purpose: a missing key (Undefined) is a validation failure, while an explicit
// null clears the cell. PerformanceQuarterRules.TryTarget is the only reader of these elements.
public sealed record PerformanceSheetSaveCellInput(int? Month, JsonElement SalesTarget, JsonElement ProfitTarget);

public sealed record PerformanceSheetSaveRowInput(
    string? Operator,
    string? PlanRevision,
    IReadOnlyList<PerformanceSheetSaveCellInput>? Months);

// roster is optional so a target-only legacy save keeps working; the redesigned client always sends it, including for a
// target-only change, because the token is what pins the roster the cells were entered against.
public sealed record PerformanceSheetSaveRequest(string? Note, IReadOnlyList<PerformanceSheetSaveRowInput>? Rows,
    QuarterRosterDelta? Roster = null);

public sealed record PerformanceSavedRevisionDto(string Operator, string PersonId, string PlanRevision);

public sealed record PerformanceSheetSaveResponse(
    int Year,
    int Quarter,
    int SavedOperators,
    int SavedMonths,
    IReadOnlyList<PerformanceSavedRevisionDto> Revisions,
    string RosterRevision,
    int SavedRosterChanges,
    IReadOnlyList<string> Warnings);

// One name in a quarter roster. ListingCount counts that owner's current raw listings whatever bucket they land in, so
// the drawer can still explain an excluded name's links. IsNew is true only for a candidate, and only when the frozen
// seed of that year never held the name - i.e. the owner was first seen after the seed was frozen.
public sealed record RosterNameDto(string Operator, int ListingCount, bool IsNew);

// The whole membership of one calendar quarter: the names that count, the names that stay excluded inside this quarter,
// and the current raw owners that are neither (the candidate picker reads only Candidates).
public sealed record QuarterRosterDto(
    int Year,
    int Quarter,
    string RosterRevision,
    IReadOnlyList<RosterNameDto> Active,
    IReadOnlyList<RosterNameDto> Removed,
    IReadOnlyList<RosterNameDto> Candidates);

// One stored quarter snapshot (ops.performance_goal_quarter_roster). A row whose ActiveNames is empty is a real empty
// roster, not a missing one: it stops the inheritance chain exactly like a full one does.
public sealed record QuarterRosterSnapshot(int Year, int Quarter, long Revision, IReadOnlyList<string> ActiveNames,
    IReadOnlyList<string> RemovedNames);

// One frozen membership name (ops.performance_goal_roster_seed). SeedYear 0 is the frozen all-year Listing owner set;
// any other SeedYear is that plan year's frozen PlannedNames.
public sealed record QuarterRosterSeedEntry(int SeedYear, string OperatorName);

// Where a quarter's effective roster comes from. The opaque rosterRevision is derived from this source alone, so the
// same source always yields the same token and a moved source always yields a different one.
public sealed record QuarterRosterSource(string Kind, int Year, int Quarter, long Revision, int? SourceYear = null,
    int? SourceQuarter = null, long? SourceRevision = null);

public sealed record QuarterRosterEffective(QuarterRosterSource Source, IReadOnlyList<string> Active,
    IReadOnlyList<string> Removed);

// The membership half of a quarter sheet save: exact names to add (restorations included) and to remove, against the
// rosterRevision the client read.
public sealed record QuarterRosterDelta(string RosterRevision, IReadOnlyList<string> Add, IReadOnlyList<string> Remove);

// The membership after a delta was applied. Changed counts the distinct names that actually moved, so a save that only
// repeats the current state reports zero.
public sealed record QuarterRosterChange(IReadOnlyList<string> Active, IReadOnlyList<string> Removed, int Changed);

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

    // ------------------------------------------------------------------ quarter roster

    public const string RosterSourceSaved = "saved";
    public const string RosterSourceInherited = "inherited";
    public const string RosterSourceSeed = "seed";

    // The rosterRevision is opaque to the client: it names the exact source of the projection, so a source that moved
    // (this quarter saved, a nearer predecessor saved, a predecessor's snapshot edited) always yields a new token and an
    // untouched source always yields the same one.
    public static string RosterToken(QuarterRosterSource source) => source.Kind switch
    {
        RosterSourceSaved => string.Join("/", RosterSourceSaved, RosterNumber(source.Year), RosterNumber(source.Quarter),
            RosterNumber(source.Revision)),
        RosterSourceInherited => string.Join("/", RosterSourceInherited, RosterNumber(source.Year),
            RosterNumber(source.Quarter), RosterNumber(source.SourceYear), RosterNumber(source.SourceQuarter),
            RosterNumber(source.SourceRevision)),
        _ => string.Join("/", RosterSourceSeed, RosterNumber(source.Year), RosterNumber(source.Quarter)),
    };

    // Precedence for one requested quarter: its own saved snapshot (even an empty one), then the active names of the
    // nearest strictly earlier saved snapshot in any year, then the frozen legacy seed of the requested year. A borrowed
    // roster has no local removals yet, so only the quarter's own snapshot can report a removed name.
    public static QuarterRosterEffective ResolveQuarterRoster(int year, int quarter,
        IEnumerable<QuarterRosterSnapshot> snapshots, IEnumerable<QuarterRosterSeedEntry> seeds)
    {
        var requested = year * 4 + quarter;
        var predecessor = snapshots
            .Where(snapshot => snapshot.Year * 4 + snapshot.Quarter <= requested)
            .OrderByDescending(snapshot => snapshot.Year * 4 + snapshot.Quarter)
            .FirstOrDefault();

        if (predecessor is null)
            return new QuarterRosterEffective(new QuarterRosterSource(RosterSourceSeed, year, quarter, 0),
                FrozenSeedNames(year, seeds), []);

        if (predecessor.Year == year && predecessor.Quarter == quarter)
            return new QuarterRosterEffective(
                new QuarterRosterSource(RosterSourceSaved, year, quarter, predecessor.Revision),
                SortedNames(predecessor.ActiveNames), SortedNames(predecessor.RemovedNames));

        return new QuarterRosterEffective(
            new QuarterRosterSource(RosterSourceInherited, year, quarter, 0, predecessor.Year, predecessor.Quarter,
                predecessor.Revision),
            SortedNames(predecessor.ActiveNames), []);
    }

    // The drawer's three sections. Counts are current raw listings of that owner in whatever bucket they land, so an
    // excluded name can still explain its links. Only a candidate can be new, and only when the frozen seed of that year
    // never held the name.
    public static QuarterRosterDto ClassifyQuarterRoster(QuarterRosterEffective effective,
        IReadOnlyDictionary<string, int> listingCounts, IEnumerable<QuarterRosterSeedEntry> seeds)
    {
        var active = effective.Active.ToHashSet(StringComparer.Ordinal);
        var removed = effective.Removed.ToHashSet(StringComparer.Ordinal);
        var frozen = FrozenSeedNames(effective.Source.Year, seeds).ToHashSet(StringComparer.Ordinal);

        return new QuarterRosterDto(
            effective.Source.Year,
            effective.Source.Quarter,
            RosterToken(effective.Source),
            effective.Active.Select(name => RosterRow(name, false, listingCounts)).ToArray(),
            effective.Removed.Select(name => RosterRow(name, false, listingCounts)).ToArray(),
            listingCounts.Keys.Where(name => !active.Contains(name) && !removed.Contains(name))
                .Order(StringComparer.Ordinal)
                .Select(name => RosterRow(name, !frozen.Contains(name), listingCounts)).ToArray());
    }

    // Structural check of the membership half of a save. An add name must be typable today or be the exact key of a name
    // already in the removed section (a frozen seed entry can predate current typing limits); a remove only has to name
    // a key. Both lists end up trimmed, ordinal, distinct and disjoint, so one save cannot name the same person twice or
    // say add and remove together.
    public static bool TryRosterDelta(IReadOnlyList<string> baselineRemoved, string? revision,
        IReadOnlyList<string?>? add, IReadOnlyList<string?>? remove, out QuarterRosterDelta delta, out string errorCode)
    {
        delta = default!;
        errorCode = "";

        if (string.IsNullOrEmpty(revision))
        {
            errorCode = "rosterRevisionRequired";
            return false;
        }

        var removed = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var raw in remove ?? [])
        {
            var name = (raw ?? "").Trim(' ');
            if (name.Length == 0 || name == UnassignedOperator)
            {
                errorCode = "invalidRosterName";
                return false;
            }

            if (!removed.Add(name))
            {
                errorCode = "duplicateRosterName";
                return false;
            }
        }

        var added = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var raw in add ?? [])
        {
            var name = (raw ?? "").Trim(' ');
            if (!TryOperator(name, out _) && !baselineRemoved.Contains(name, StringComparer.Ordinal))
            {
                errorCode = "invalidRosterName";
                return false;
            }

            if (!added.Add(name))
            {
                errorCode = "duplicateRosterName";
                return false;
            }

            if (removed.Contains(name))
            {
                errorCode = "overlappingRosterChange";
                return false;
            }
        }

        delta = new QuarterRosterDelta(revision, [.. added], [.. removed]);
        return true;
    }

    // Exact-name change on a baseline. A restoration leaves the removed section and counts again with its targets
    // untouched; a removal only marks the name and never deletes a cell. A name already where the client wants it is no
    // change at all, so repeating the current state writes no audit and increments no revision.
    public static QuarterRosterChange ApplyRosterDelta(IReadOnlyList<string> activeNames,
        IReadOnlyList<string> removedNames, QuarterRosterDelta delta)
    {
        var active = new SortedSet<string>(activeNames, StringComparer.Ordinal);
        var removed = new SortedSet<string>(removedNames, StringComparer.Ordinal);
        var changed = 0;

        foreach (var name in delta.Remove)
        {
            if (!active.Remove(name)) continue;
            removed.Add(name);
            changed++;
        }

        foreach (var name in delta.Add)
        {
            if (active.Contains(name)) continue;
            removed.Remove(name);
            active.Add(name);
            changed++;
        }

        return new QuarterRosterChange([.. active], [.. removed], changed);
    }

    private static RosterNameDto RosterRow(string name, bool isNew, IReadOnlyDictionary<string, int> listingCounts) =>
        new(name, listingCounts.GetValueOrDefault(name), isNew);

    // The frozen membership baseline of one plan year: the all-year Listing owner set plus that year's PlannedNames.
    private static string[] FrozenSeedNames(int year, IEnumerable<QuarterRosterSeedEntry> seeds) => seeds
        .Where(seed => seed.SeedYear == 0 || seed.SeedYear == year)
        .Select(seed => seed.OperatorName)
        .Distinct(StringComparer.Ordinal)
        .Order(StringComparer.Ordinal)
        .ToArray();

    private static string[] SortedNames(IEnumerable<string> names) => names
        .Distinct(StringComparer.Ordinal)
        .Order(StringComparer.Ordinal)
        .ToArray();

    private static string RosterNumber(long? value) => (value ?? 0).ToString(CultureInfo.InvariantCulture);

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
