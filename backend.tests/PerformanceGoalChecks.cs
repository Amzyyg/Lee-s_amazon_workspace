using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Routing;
using static Yfn.Workbench.Api.Modules.PerformanceQuarterRules;
using Current = Yfn.Workbench.Api.Modules.PerformanceCurrentListingRead;
using Yfn.Workbench.Api.Infrastructure;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Checks;

/// <summary>
/// Offline checks for the performance / revenue goals module. They drive the real production rules (scope
/// resolution, target totals, completion-rate states, CNY actual aggregation, transfer decisions, revision rule and
/// amount/JSON contract) instead of a re-implementation. No database, no HTTP, no network.
/// </summary>
public static class PerformanceGoalChecks
{
    private static readonly DateOnly Today = new(2026, 11, 1);

    public static void Run(Action<bool, string> assert)
    {
        // ---------------------------------------------------------------- period and scope resolution
        var year = PerformanceGoals.TryResolveScope(2026, null, null, null, null, Today, out var yearScope, out _);
        assert(year && yearScope.PeriodStart == new DateOnly(2026, 1, 1) &&
               yearScope.PeriodEnd == new DateOnly(2026, 12, 31) &&
               yearScope.GoalMonths.SequenceEqual(PerformanceGoals.AllMonths) &&
               yearScope.ActualFrom == new DateOnly(2026, 1, 1) &&
               yearScope.ActualTo == new DateOnly(2026, 10, 31) &&
               yearScope.ComparisonState == "toDateProgress",
            "Whole-year scope ends actuals on the last elapsed day and is honest toDateProgress");

        var quarter = PerformanceGoals.TryResolveScope(2026, 4, null, null, null, Today, out var quarterScope, out _);
        assert(quarter && quarterScope.PeriodStart == new DateOnly(2026, 10, 1) &&
               quarterScope.PeriodEnd == new DateOnly(2026, 12, 31) &&
               quarterScope.GoalMonths.SequenceEqual([10, 11, 12]) && quarterScope.ActualTo == new DateOnly(2026, 10, 31),
            "Q4 scope derives its three months and cuts actuals at the elapsed day");

        var month = PerformanceGoals.TryResolveScope(2026, 4, 10, null, null, Today, out var monthScope, out _);
        assert(month && monthScope.Month == 10 && monthScope.GoalMonths.SequenceEqual([10]) &&
               monthScope.ActualTo == new DateOnly(2026, 10, 31) && monthScope.ComparisonState == "completePeriod",
            "A fully elapsed month is a complete goal period");

        var future = PerformanceGoals.TryResolveScope(2027, 1, null, null, null, Today, out var futureScope, out _);
        assert(future && futureScope.ActualFrom is null && futureScope.ActualState == "notStarted" &&
               futureScope.ComparisonState == "notStarted",
            "A future period has no actual window and no fabricated zero");

        var aligned = PerformanceGoals.TryResolveScope(2026, null, null, "2026-07-01", "2026-09-30", Today,
            out var alignedScope, out _);
        assert(aligned && alignedScope.GoalMonthsComparable && alignedScope.GoalMonths.SequenceEqual([7, 8, 9]) &&
               alignedScope.ComparisonState == "completePeriod",
            "A month-aligned custom range is a comparable set of complete goal periods");

        var partialMonth = PerformanceGoals.TryResolveScope(2026, null, null, "2026-07-10", "2026-08-20", Today,
            out var partialScope, out _);
        assert(partialMonth && !partialScope.GoalMonthsComparable && partialScope.GoalMonths.Length == 0 &&
               partialScope.ComparisonState == "notComparable" && partialScope.ActualFrom == new DateOnly(2026, 7, 10) &&
               partialScope.ActualTo == new DateOnly(2026, 8, 20),
            "A sub-month range keeps interval actuals and refuses a comparable completion rate");

        var currentMonth = PerformanceGoals.TryResolveScope(2026, null, 11, null, null, new DateOnly(2026, 11, 15),
            out var currentScope, out _);
        assert(currentMonth && currentScope.ActualTo == new DateOnly(2026, 11, 14) &&
               currentScope.ComparisonState == "toDateProgress",
            "The current month counts only elapsed business days");

        assert(!PerformanceGoals.TryResolveScope(2026, 4, 1, null, null, Today, out _, out var mismatch) &&
               mismatch!.Code == "quarterMonthMismatch", "Month outside the selected quarter is rejected");
        assert(!PerformanceGoals.TryResolveScope(2026, null, null, "2026-09-01", "2026-08-01", Today, out _,
                   out var reversed) && reversed!.Code == "reversedRange", "Reversed custom range is rejected");
        assert(!PerformanceGoals.TryResolveScope(2026, null, null, "2026-09-01", null, Today, out _, out var incomplete) &&
               incomplete!.Code == "incompleteRange", "Half a custom range is rejected");
        assert(!PerformanceGoals.TryResolveScope(2026, 4, null, "2026-09-01", "2026-09-30", Today, out _,
                   out var outside) && outside!.Code == "rangeOutsidePeriod",
            "Custom range outside the selected period is rejected");
        assert(!PerformanceGoals.TryResolveScope(1999, null, null, null, null, Today, out _, out var badYear) &&
               badYear!.Code == "invalidYear", "Year outside the supported range is rejected");

        // ---------------------------------------------------------------- monthly truth and derived totals
        var quarterTotal = PerformanceGoalTotals.TargetTotal([(10, 100m), (11, 0m), (12, 50m)]);
        assert(quarterTotal.State == "complete" && quarterTotal.Amount == 150m && quarterTotal.MissingMonths.Length == 0,
            "Quarter total is derived from monthly cells and an explicit zero counts as filled");

        var yearCells = Enumerable.Range(1, 12).Select(month => (month, (decimal?)10m));
        var yearTotal = PerformanceGoalTotals.TargetTotal(yearCells);
        assert(yearTotal.State == "complete" && yearTotal.Amount == 120m,
            "Annual total is the sum of the twelve stored monthly cells");

        var missingCells = PerformanceGoalTotals.TargetTotal([(1, 10m), (2, null), (3, 5m)]);
        assert(missingCells.State == "incomplete" && missingCells.Amount is null &&
               missingCells.MissingMonths.SequenceEqual([2]),
            "An incomplete sum is null and names the missing month instead of prorating");

        var unselected = PerformanceGoalTotals.TargetTotal([]);
        assert(unselected.State == "notSelected" && unselected.Amount is null,
            "No selected month is notSelected, not a zero total");

        var teamEmpty = PerformanceGoalTotals.SumKnown([]);
        var teamIncomplete = PerformanceGoalTotals.SumKnown([("p1", 10m), ("p2", null)]);
        var teamComplete = PerformanceGoalTotals.SumKnown([("p1", 10m), ("p2", 5m)]);
        assert(teamEmpty.State == "empty" && teamIncomplete.State == "incomplete" &&
               teamIncomplete.IncompletePeople.SequenceEqual(["p2"]) && teamComplete.Amount == 15m,
            "Team targets are null while any person is incomplete, with the incomplete people named");

        // ---------------------------------------------------------------- zero target, unknown actual, rate edges
        assert(PerformanceGoalTotals.CompletionRate(500m, 0m, "complete", "completePeriod", true) ==
               (null, "zeroTarget"), "Zero target yields a null rate with zeroTarget");
        assert(PerformanceGoalTotals.CompletionRate(500m, null, "complete", "completePeriod", true) ==
               (null, "targetUnset"), "Unset target yields a null rate with targetUnset");
        assert(PerformanceGoalTotals.CompletionRate(null, 1000m, "unknown", "completePeriod", true) ==
               (null, "actualUnknown"), "Unknown actual yields a null rate with actualUnknown");
        assert(PerformanceGoalTotals.CompletionRate(1500m, 1000m, "complete", "completePeriod", true) ==
               (1.5m, "ok"), "Rates above 100% are retained exactly");
        assert(PerformanceGoalTotals.CompletionRate(-250m, 1000m, "complete", "completePeriod", true) ==
               (-0.25m, "ok"), "A negative actual profit is retained as a negative rate");
        assert(PerformanceGoalTotals.CompletionRate(900m, 1000m, "complete", "notComparable", false) ==
               (null, "notComparable"), "A non-comparable range never divides interval actuals by full targets");
        assert(PerformanceGoalTotals.CompletionRate(900m, 1000m, "complete", "notStarted", true) ==
               (null, "notStarted"), "A not-started period never reports a rate");

        // ---------------------------------------------------------------- amount and JSON contract
        assert(PerformanceGoals.TryAmount(null, out var unset) && unset is null, "null target stays unset");
        assert(PerformanceGoals.TryAmount(0m, out var zero) && zero == 0m, "explicit zero target stays zero");
        assert(PerformanceGoals.TryAmount(1234.5m, out _) && !PerformanceGoals.TryAmount(0.001m, out _) &&
               !PerformanceGoals.TryAmount(-1m, out _) && !PerformanceGoals.TryAmount(PerformanceGoals.MaxAmount + 1m, out _),
            "Targets must be nonnegative with at most two decimals and within numeric(18,2)");
        assert(PerformanceGoals.FormatTarget(null) is null && PerformanceGoals.FormatTarget(0m) == "0.00" &&
               PerformanceGoals.FormatTarget(1234.5m) == "1234.50",
            "Targets serialize as two-decimal invariant strings and null stays null");
        assert(PerformanceGoals.FormatMoney(-12.3456m) == "-12.3456" &&
               PerformanceGoals.FormatRate(1.5m) == "1.5",
            "Actual money and rates serialize as invariant decimal strings without forced scale");

        var readString = JsonDocument.Parse("\"100.50\"").RootElement;
        var readNumber = JsonDocument.Parse("100.5").RootElement;
        var readBad = JsonDocument.Parse("\"abc\"").RootElement;
        var readBool = JsonDocument.Parse("true").RootElement;
        var readNull = JsonDocument.Parse("null").RootElement;
        assert(PerformanceGoals.TryReadAmount(readString, out var fromString, out var stringPresent) &&
               stringPresent && fromString == 100.5m, "A decimal string target is accepted");
        assert(PerformanceGoals.TryReadAmount(readNumber, out var fromNumber, out _) && fromNumber == 100.5m,
            "A JSON number target is accepted");
        assert(!PerformanceGoals.TryReadAmount(readBad, out _, out _) &&
               !PerformanceGoals.TryReadAmount(readBool, out _, out _),
            "A non-numeric target is a validation failure, never zero");
        assert(PerformanceGoals.TryReadAmount(readNull, out var nullAmount, out var nullPresent) &&
               !nullPresent && nullAmount is null, "An explicit null target is 'not filled yet'");

        var jsonOptions = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        var scopeJson = JsonSerializer.Serialize(alignedScope, jsonOptions);
        assert(scopeJson.Contains("\"periodStart\":\"2026-01-01\"") &&
               scopeJson.Contains("\"customFrom\":\"2026-07-01\"") &&
               scopeJson.Contains("\"goalMonths\":[7,8,9]") && scopeJson.Contains("\"comparisonState\":\"completePeriod\""),
            "The scope contract serializes camelCase dates and month numbers");

        // ---------------------------------------------------------------- exact identities, distinct people, FX per account/month
        DateTimeOffset Noon = new(2026, 3, 15, 12, 0, 0, TimeSpan.FromHours(8));
        assert(PerformanceGoals.BusinessDate(Noon) == new DateOnly(2026, 3, 15),
            "Business date follows Asia/Shanghai");

        var book = new RateBook();
        void Rate(string account, string currency, int month, decimal value) =>
            book.Add(account, new RateCell(currency, value, "custom", new DateOnly(2026, month, 1)));
        Rate("A", "USD", 3, 7m);
        Rate("B", "USD", 3, 8m);

        var claims = new[]
        {
            new GoalIdentityClaim("p1", "A", "张三", new DateOnly(2026, 1, 1), null),
            new GoalIdentityClaim("p2", "B", "李四", new DateOnly(2026, 1, 1), null),
            new GoalIdentityClaim("p3", "A", "王五", new DateOnly(2026, 1, 1), new DateOnly(2026, 2, 1)),
        };
        var participating = new Dictionary<string, int[]>
        {
            ["p1"] = PerformanceGoals.AllMonths, ["p2"] = PerformanceGoals.AllMonths,
            ["p3"] = PerformanceGoals.AllMonths, ["p4"] = PerformanceGoals.AllMonths,
        };
        var coveredMarch = new HashSet<DateOnly>(Enumerable.Range(1, 31).Select(day => new DateOnly(2026, 3, day)));
        GoalCoverage Coverage(IEnumerable<DateOnly> days, params string[] accounts) =>
            GoalCoverage.ForAccounts(accounts, days);
        GoalActualFact[] MarchFacts() =>
        [
            new("A", "张三", "USD", new DateOnly(2026, 3, 1), 100m, -20m),
            new("B", "李四", "USD", new DateOnly(2026, 3, 1), 100m, -10m),
        ];

        var first = PerformanceGoalActuals.Build(MarchFacts(), claims, participating, ["p1", "p2", "p4"],
            book, Coverage(coveredMarch, "A", "B"), new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 31),
            new ConversionTracker());
        var p1 = first.People.Single(person => person.PersonId == "p1");
        var p2 = first.People.Single(person => person.PersonId == "p2");
        var p4 = first.People.Single(person => person.PersonId == "p4");
        assert(p1.Sales == 700m && p1.NetProfit == -140m && p1.State == "complete",
            "Owner A's USD fact converts with account A's March rate");
        assert(p2.Sales == 800m && p2.State == "complete",
            "The same currency uses the other source account's own March rate");
        assert(p4.State == "unknown" && p4.Sales is null,
            "A person without a declared historical identity is unknown, not zero");
        assert(first.Conflicts.Length == 0 && first.FactRows == 2 && first.MappedFactRows == 2 &&
               first.RequiresRate,
            "Two different owners never merge into one person; a USD fact is recorded as needing a rate");

        // Exact identity: the published owner value must match the declared claim exactly.
        var spelling = PerformanceGoalActuals.Build(
            [new GoalActualFact("A", "张三 ", "USD", new DateOnly(2026, 3, 1), 100m, 0m)],
            claims, participating, ["p1"], book, Coverage(coveredMarch, "A"),
            new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 31), new ConversionTracker());
        assert(spelling.MappedFactRows == 0 && spelling.People[0].State == "complete" &&
               spelling.People[0].Sales == 0m,
            "A near-miss owner name is not fuzzy-matched: it stays outside the claim, so only the claimed identity's zero is reported");

        // A claim that ended in February does not own March.
        var ended = PerformanceGoalActuals.Build(
            [new GoalActualFact("A", "王五", "CNY", new DateOnly(2026, 3, 1), 50m, 5m)],
            claims, participating, ["p3"], book, Coverage(coveredMarch, "A"),
            new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 31), new ConversionTracker());
        assert(ended.People[0].State == "unknown" && ended.People[0].Sales is null,
            "An ended identity claim leaves later months unknown instead of re-attributing them");

        // Two people claiming one identity in one month is unknown, never split or double counted.
        var overlapping = claims.Append(new GoalIdentityClaim("p4", "A", "张三", new DateOnly(2026, 1, 1), null)).ToArray();
        var conflict = PerformanceGoalActuals.Build(MarchFacts(), overlapping, participating, ["p1", "p4"],
            book, Coverage(coveredMarch, "A", "B"), new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 31),
            new ConversionTracker());
        assert(conflict.Conflicts.Length == 1 && conflict.People.All(person => person.State == "unknown"),
            "Overlapping claims on the same identity/month are reported unknown");

        // Monthly rates: March is known, April lacks the rate for account A, so the person total is unknown.
        var multiMonth = PerformanceGoalActuals.Build(
            [
                new GoalActualFact("A", "张三", "USD", new DateOnly(2026, 3, 1), 100m, 0m),
                new GoalActualFact("A", "张三", "USD", new DateOnly(2026, 4, 1), 100m, 0m),
            ],
            claims, participating, ["p1"], book, Coverage(new HashSet<DateOnly>(
                Enumerable.Range(1, 30).Select(day => new DateOnly(2026, 4, day))
                    .Concat(Enumerable.Range(1, 31).Select(day => new DateOnly(2026, 3, day)))), "A"),
            new DateOnly(2026, 3, 1), new DateOnly(2026, 4, 30), new ConversionTracker());
        assert(multiMonth.People[0].Months.Single(cell => cell.Month == 3).Sales == 700m &&
               multiMonth.People[0].Months.Single(cell => cell.Month == 4).State == "unknown" &&
               multiMonth.People[0].State == "unknown" && multiMonth.People[0].KnownSales == 700m,
            "A month without its own rate is unknown; only the labelled known subtotal is reported");

        var conflictingBook = new RateBook();
        conflictingBook.Add("A", new RateCell("USD", 7m, "custom", new DateOnly(2026, 3, 1)));
        conflictingBook.Add("A", new RateCell("USD", 9m, "official", new DateOnly(2026, 3, 1)));
        var rateConflict = PerformanceGoalActuals.Build(MarchFacts(), claims, participating, ["p1"],
            conflictingBook, Coverage(coveredMarch, "A", "B"), new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 31),
            new ConversionTracker());
        assert(rateConflict.People[0].State == "unknown" && conflictingBook.Conflicts.Count == 1,
            "Conflicting published rates for one account/month make the amount unknown");

        var cnyTracker = new ConversionTracker();
        var cny = PerformanceGoalActuals.Build(
            [new GoalActualFact("A", "张三", "CNY", new DateOnly(2026, 3, 1), 75m, -5m)],
            claims, participating, ["p1"], new RateBook(), Coverage(coveredMarch, "A"),
            new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 31), cnyTracker);
        assert(cny.People[0].State == "complete" && cny.People[0].Sales == 75m && cny.People[0].NetProfit == -5m,
            "A CNY fact needs no rate and keeps its negative profit");
        assert(!cny.RequiresRate && cnyTracker.Missing.Count == 0 &&
               PerformanceGoalQueries.ConversionReason(cny.RequiresRate, new RateBook(), cnyTracker) is null,
            "An all-CNY scope with an empty rate book reports no missing-rate problem");

        // ---------------------------------------------------------------- missing facts and coverage versus real zero
        var noFacts = PerformanceGoalActuals.Build([], claims, participating, ["p1"], book, Coverage(coveredMarch, "A"),
            new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 31), new ConversionTracker());
        assert(noFacts.People[0].State == "complete" && noFacts.People[0].Sales == 0m &&
               noFacts.People[0].NetProfit == 0m,
            "A fully covered month without fact rows is a real zero");

        var partialCoverage = new HashSet<DateOnly>(coveredMarch);
        partialCoverage.Remove(new DateOnly(2026, 3, 15));
        var partial = PerformanceGoalActuals.Build(MarchFacts(), claims, participating, ["p1"], book,
            Coverage(partialCoverage, "A"), new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 31),
            new ConversionTracker());
        assert(partial.People[0].State == "partialCoverage" && partial.People[0].Sales is null &&
               partial.People[0].KnownSales == 700m && partial.People[0].PartialMonths.SequenceEqual([3]),
            "A missing publication day yields a labelled known subtotal and no full-period actual");

        var noCoverage = PerformanceGoalActuals.Build(MarchFacts(), claims, participating, ["p1"], book,
            GoalCoverage.Unavailable, new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 31),
            new ConversionTracker());
        assert(noCoverage.People[0].State == "unknown" && noCoverage.People[0].Sales is null,
            "Unavailable publication coverage is unknown, not zero");

        var nullField = PerformanceGoalActuals.Build(
            [new GoalActualFact("A", "张三", "CNY", new DateOnly(2026, 3, 1), null, 10m)],
            claims, participating, ["p1"], new RateBook(), Coverage(coveredMarch, "A"),
            new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 31), new ConversionTracker());
        assert(nullField.People[0].State == "unknown" && nullField.People[0].NetProfit is null,
            "A month whose published rows do not all carry the field is unknown, never a partial sum");

        // Sub-month interval: March slice is 22 expected days, April slice 20; 19 covered days are partial.
        var intervalCovered = new HashSet<DateOnly>(
            Enumerable.Range(10, 22).Select(day => new DateOnly(2026, 3, day))
                .Concat(Enumerable.Range(1, 19).Select(day => new DateOnly(2026, 4, day))));
        var interval = PerformanceGoalActuals.Build(
            [
                new GoalActualFact("A", "张三", "CNY", new DateOnly(2026, 3, 1), 10m, 0m),
                new GoalActualFact("A", "张三", "CNY", new DateOnly(2026, 4, 1), 20m, 0m),
            ],
            claims, participating, ["p1"], new RateBook(), Coverage(intervalCovered, "A"),
            new DateOnly(2026, 3, 10), new DateOnly(2026, 4, 20), new ConversionTracker());
        assert(interval.People[0].Months.Single(cell => cell.Month == 3).State == "complete" &&
               interval.People[0].Months.Single(cell => cell.Month == 4).State == "partialCoverage",
            "A custom interval judges each month slice against its own requested days");

        // ---------------------------------------------------------------- coverage is per source account, never a global union
        var twoAccountClaims = claims
            .Append(new GoalIdentityClaim("p5", "A", "赵六", new DateOnly(2026, 1, 1), null))
            .Append(new GoalIdentityClaim("p5", "B", "钱七", new DateOnly(2026, 1, 1), null))
            .ToArray();
        var p5Participation = new Dictionary<string, int[]> { ["p5"] = PerformanceGoals.AllMonths };
        GoalActualFact[] p5Facts() =>
        [
            new("A", "赵六", "CNY", new DateOnly(2026, 3, 1), 100m, 5m),
            new("B", "钱七", "CNY", new DateOnly(2026, 3, 1), 900m, 9m),
        ];
        var onlyAccountA = PerformanceGoalActuals.Build(p5Facts(), twoAccountClaims, p5Participation, ["p5"],
            new RateBook(), Coverage(coveredMarch, "A"), new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 31),
            new ConversionTracker());
        assert(onlyAccountA.People[0].State == "partialCoverage" && onlyAccountA.People[0].Sales is null &&
               onlyAccountA.People[0].KnownSales == 1000m,
            "Account A's complete publication never proves the person's missing account B: the month is partial, with no full amount");

        var bPartialDays = new HashSet<DateOnly>(coveredMarch);
        bPartialDays.Remove(new DateOnly(2026, 3, 20));
        var accountBPartial = PerformanceGoalActuals.Build(p5Facts(), twoAccountClaims, p5Participation, ["p5"],
            new RateBook(), new GoalCoverage(true, new Dictionary<string, IEnumerable<DateOnly>>
            {
                ["A"] = coveredMarch, ["B"] = bPartialDays,
            }), new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 31), new ConversionTracker());
        assert(accountBPartial.People[0].State == "partialCoverage" && accountBPartial.People[0].Sales is null &&
               accountBPartial.People[0].PartialMonths.SequenceEqual([3]),
            "The same person with accounts A+B stays incomplete when B is missing publication days");

        var bothAccounts = PerformanceGoalActuals.Build([], twoAccountClaims, p5Participation, ["p5"],
            new RateBook(), Coverage(coveredMarch, "A", "B"), new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 31),
            new ConversionTracker());
        assert(bothAccounts.People[0].State == "complete" && bothAccounts.People[0].Sales == 0m &&
               bothAccounts.People[0].NetProfit == 0m,
            "Every required account/day projected without fact rows is a real zero, not missing data");

        var accountWithoutDays = PerformanceGoalActuals.Build(p5Facts(), twoAccountClaims, p5Participation, ["p5"],
            new RateBook(), new GoalCoverage(true, new Dictionary<string, IEnumerable<DateOnly>>
            {
                ["A"] = coveredMarch, ["B"] = Array.Empty<DateOnly>(),
            }), new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 31), new ConversionTracker());
        assert(accountWithoutDays.People[0].State == "partialCoverage" && accountWithoutDays.People[0].Sales is null &&
               accountWithoutDays.People[0].KnownSales == 1000m,
            "An account with no covered day keeps the month incomplete; only the labelled known subtotal is reported");

        var nothingCovered = PerformanceGoalActuals.Build(p5Facts(), twoAccountClaims, p5Participation, ["p5"],
            new RateBook(), new GoalCoverage(true, new Dictionary<string, IEnumerable<DateOnly>>()),
            new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 31), new ConversionTracker());
        assert(nothingCovered.People[0].State == "unknown" && nothingCovered.People[0].Sales is null &&
               nothingCovered.People[0].KnownSales is null,
            "No covered day for any required account is unknown, never a zero or a known subtotal");

        // ---------------------------------------------------------------- team actual and labelled known subtotals
        var teamPartial = PerformanceGoalActuals.TeamActual(true, partial.People.Append(p2));
        assert(teamPartial.State == "partial" && teamPartial.Sales is null && teamPartial.NetProfit is null &&
               teamPartial.KnownSales == 1500m && teamPartial.KnownNetProfit == -220m,
            "Team known subtotal counts each person's known amount once while the full amounts stay null");

        var teamUnknown = PerformanceGoalActuals.TeamActual(true, [p4]);
        assert(teamUnknown.State == "unknown" && teamUnknown.Sales is null && teamUnknown.KnownSales is null &&
               teamUnknown.KnownNetProfit is null,
            "No known person amount is null, not a fabricated 0 known subtotal");

        var realZeroTeam = PerformanceGoalActuals.TeamActual(true, noFacts.People);
        assert(realZeroTeam.State == "complete" && realZeroTeam.Sales == 0m && realZeroTeam.KnownSales == 0m,
            "A real complete zero stays 0 in both the full and the known subtotal");

        var notStartedTeam = PerformanceGoalActuals.TeamActual(false, [p4, null]);
        assert(notStartedTeam.State == "notStarted" && notStartedTeam.Sales is null &&
               notStartedTeam.KnownSales is null && notStartedTeam.KnownNetProfit is null,
            "A not-started period has no full actual and no known subtotal");

        // ---------------------------------------------------------------- mixed missing FX stays unknown
        var fxTracker = new ConversionTracker();
        var missingFx = PerformanceGoalActuals.Build(
            [new GoalActualFact("A", "张三", "USD", new DateOnly(2026, 3, 1), 100m, 0m)],
            claims, participating, ["p1"], new RateBook(), Coverage(coveredMarch, "A"),
            new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 31), fxTracker);
        assert(missingFx.RequiresRate && missingFx.People[0].State == "unknown" &&
               missingFx.People[0].Sales is null &&
               PerformanceGoalQueries.ConversionReason(true, new RateBook(), fxTracker) == Currency.NoRates,
            "A foreign-currency fact without a published rate stays unknown and reports the missing rate book");

        // ---------------------------------------------------------------- dashboard person filter and identity lock rules
        assert(PerformanceGoalQueries.NormalizePersonFilter(null) is null &&
               PerformanceGoalQueries.NormalizePersonFilter([]) is null &&
               PerformanceGoalQueries.NormalizePersonFilter(["", "  ", ","]) is null,
            "Absent, empty or blank personIds means the whole scoped roster, never an empty selection");
        var explicitPeople = PerformanceGoalQueries.NormalizePersonFilter(["p2", "p1,p3", " p2 "]);
        assert(explicitPeople is not null && explicitPeople.SequenceEqual(["p2", "p1", "p3"]),
            "An explicit person selection keeps exactly the requested IDs");
        var unknownPerson = PerformanceGoalQueries.NormalizePersonFilter(["pgp_unknown"]);
        assert(unknownPerson is not null && unknownPerson.SequenceEqual(["pgp_unknown"]),
            "An unknown non-empty ID is kept for the 400 unknownPerson answer instead of widening the scope");

        var roster = new[]
        {
            ("p2", PerformanceGoals.AllMonths, new DateTimeOffset(2026, 1, 2, 0, 0, 0, TimeSpan.Zero)),
            ("p1", [1, 2, 3], new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero)),
            ("p3", [1, 2], new DateTimeOffset(2026, 1, 3, 0, 0, 0, TimeSpan.Zero)),
            ("p4", Array.Empty<int>(), new DateTimeOffset(2026, 1, 4, 0, 0, 0, TimeSpan.Zero)),
        };
        var allInMarch = PerformanceGoalQueries.ResolvePersonScope(null, roster, [3]);
        assert(allInMarch.SequenceEqual(["p1", "p2"]),
            "An empty selection resolves to every participating person of the period, oldest first");
        var explicitScope = PerformanceGoalQueries.ResolvePersonScope(["p4"], roster, [3]);
        assert(explicitScope.SequenceEqual(["p4"]),
            "An explicit selection is not filtered by participation, so its unknown-person validation still runs");

        var sameIdentityKey = PerformanceGoalIdentityRules.LockKey("A", "张三");
        assert(sameIdentityKey == PerformanceGoalIdentityRules.LockKey("A", "张三") &&
               sameIdentityKey != PerformanceGoalIdentityRules.LockKey("A", "张 三") &&
               sameIdentityKey != PerformanceGoalIdentityRules.LockKey("B", "张三") &&
               PerformanceGoalIdentityRules.LockKey("A1:", "张三") != PerformanceGoalIdentityRules.LockKey("A", "1:张三"),
            "The identity lock key is exact per account+owner and cannot alias across different pairs");
        assert(PerformanceGoalIdentityRules.Overlaps(new DateOnly(2026, 1, 1), null,
                   new DateOnly(2026, 2, 1), new DateOnly(2026, 3, 1)) &&
               PerformanceGoalIdentityRules.Overlaps(new DateOnly(2026, 1, 1), new DateOnly(2026, 2, 1),
                   new DateOnly(2026, 2, 1), null) &&
               !PerformanceGoalIdentityRules.Overlaps(new DateOnly(2026, 1, 1), new DateOnly(2026, 1, 1),
                   new DateOnly(2026, 2, 1), null),
            "Overlap rejection is inclusive at both ends and open-ended claims overlap every later window");

        // ---------------------------------------------------------------- transfer: conservation and history
        var transferCheck = new GoalTransferCheck([7, 8, 9], PerformanceGoals.AllMonths, PerformanceGoals.AllMonths,
            PerformanceGoals.AllMonths, []);
        var transfer = PerformanceGoalTransfers.Validate(transferCheck);
        assert(transfer.Errors.Length == 0 && transfer.Months.SequenceEqual([7, 8, 9]) &&
               transfer.MovableSourceMonths.SequenceEqual([7, 8, 9]) &&
               transfer.SourceRemainingMonths.SequenceEqual([1, 2, 3, 4, 5, 6, 10, 11, 12]),
            "A valid transfer moves exactly the unstarted window and keeps the earlier months");
        var sourceAnnual = PerformanceGoals.AllMonths.Sum(month => 100m);
        var movedAnnual = transfer.MovableSourceMonths.Sum(month => 100m);
        var remainingAnnual = transfer.SourceRemainingMonths.Sum(month => 100m);
        assert(remainingAnnual + movedAnnual == sourceAnnual,
            "Source remaining plus moved months equals the original total: no double count, no loss");
        assert(transfer.SourceRemainingMonths.Contains(6) && !transfer.SourceRemainingMonths.Contains(7),
            "Historical months stay with the source while the transferred window leaves it");

        var destinationTargets = PerformanceGoalTransfers.Validate(new GoalTransferCheck([7, 8, 9],
            PerformanceGoals.AllMonths, PerformanceGoals.AllMonths, PerformanceGoals.AllMonths, [8, 9]));
        assert(destinationTargets.Errors.SequenceEqual([PerformanceGoalTransfers.DestinationHasTargets]) &&
               destinationTargets.DestinationBlockedMonths.SequenceEqual([8, 9]),
            "A destination that already carries future target amounts is refused, not overwritten");

        var destinationGap = PerformanceGoalTransfers.Validate(new GoalTransferCheck([7, 8, 9],
            PerformanceGoals.AllMonths, [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12], PerformanceGoals.AllMonths, []));
        assert(destinationGap.Errors.SequenceEqual([PerformanceGoalTransfers.DestinationNotParticipating]) &&
               destinationGap.DestinationMissingMonths.SequenceEqual([9]),
            "A destination that does not participate in the whole window is refused");

        var nothingToMove = PerformanceGoalTransfers.Validate(new GoalTransferCheck([7, 8, 9],
            PerformanceGoals.AllMonths, PerformanceGoals.AllMonths, [], []));
        assert(nothingToMove.Errors.SequenceEqual([PerformanceGoalTransfers.NoTargets]),
            "A window without any filled target has nothing to transfer");

        var everythingWrong = PerformanceGoalTransfers.Validate(new GoalTransferCheck([7, 8, 9],
            [1, 2, 3], [1, 2, 3], [], []));
        assert(everythingWrong.Errors.SequenceEqual([
                PerformanceGoalTransfers.SourceNotParticipating,
                PerformanceGoalTransfers.DestinationNotParticipating,
                PerformanceGoalTransfers.NoTargets,
            ]) && everythingWrong.SourceRemainingMonths.SequenceEqual([1, 2, 3]),
            "Transfer rejections follow a fixed order and never partially apply");

        var allNullDestination = PerformanceGoalTransfers.Validate(new GoalTransferCheck([7, 8, 9],
            PerformanceGoals.AllMonths, PerformanceGoals.AllMonths, [8], []));
        assert(allNullDestination.Errors.Length == 0,
            "A destination cell that is entirely unset is the only safe overwrite case");

        // ---------------------------------------------------------------- revision semantics
        assert(PerformanceGoalRevisions.State(3, 3) == PerformanceGoalRevisions.Current &&
               PerformanceGoalRevisions.State(3, 2) == PerformanceGoalRevisions.Stale &&
               PerformanceGoalRevisions.State(3, null) == PerformanceGoalRevisions.Required,
            "Revision requires an exact match; a missing revision is validation, a different one is a lost update");

        // ---------------------------------------------------------------- transfer revisions: both plan rows, both sides
        assert(PerformanceGoalTransfers.HasRevisionPair(4, 3) && !PerformanceGoalTransfers.HasRevisionPair(null, 3) &&
               !PerformanceGoalTransfers.HasRevisionPair(4, null) &&
               !PerformanceGoalTransfers.HasRevisionPair(0, 3) && !PerformanceGoalTransfers.HasRevisionPair(4, -1),
            "A transfer requires both plan revisions to be present and positive; a missing or non-positive pair is revisionRequired");

        var missingFromRevision = PerformanceGoalTransfers.CheckRevisions("pgp_a",
            new GoalTransferRevision(null, 4), "pgp_b", new GoalTransferRevision(3, 3));
        var missingToRevision = PerformanceGoalTransfers.CheckRevisions("pgp_a",
            new GoalTransferRevision(4, 4), "pgp_b", new GoalTransferRevision(null, 3));
        var missingZeroRevision = PerformanceGoalTransfers.CheckRevisions("pgp_a",
            new GoalTransferRevision(4, 4), "pgp_b", new GoalTransferRevision(0, 3));
        assert(missingFromRevision.MissingPersonId == "pgp_a" && missingFromRevision.StalePersonId is null &&
               missingToRevision.MissingPersonId == "pgp_b" && missingToRevision.StalePersonId is null &&
               missingZeroRevision.MissingPersonId == "pgp_b" && missingZeroRevision.StalePersonId is null,
            "A missing fromRevision or toRevision (either side, null or non-positive) names that side and never becomes a stale revision");

        var staleSourceRevision = PerformanceGoalTransfers.CheckRevisions("pgp_a",
            new GoalTransferRevision(3, 4), "pgp_b", new GoalTransferRevision(3, 3));
        var staleDestinationRevision = PerformanceGoalTransfers.CheckRevisions("pgp_a",
            new GoalTransferRevision(4, 4), "pgp_b", new GoalTransferRevision(2, 3));
        assert(staleSourceRevision.StalePersonId == "pgp_a" && staleSourceRevision.CurrentRevision == 4 &&
               staleDestinationRevision.StalePersonId == "pgp_b" && staleDestinationRevision.CurrentRevision == 3 &&
               staleSourceRevision.MissingPersonId is null && staleDestinationRevision.MissingPersonId is null,
            "A stale fromRevision or toRevision is refused on that side and reports the stored currentRevision");

        var matchingRevisions = PerformanceGoalTransfers.CheckRevisions("pgp_a",
            new GoalTransferRevision(4, 4), "pgp_b", new GoalTransferRevision(3, 3));
        assert(matchingRevisions.MissingPersonId is null && matchingRevisions.StalePersonId is null &&
               matchingRevisions.CurrentRevision is null,
            "An exactly matching pair of annual plan revisions passes the gate");

        var allowedTransfer = PerformanceGoalTransfers.Validate(new GoalTransferCheck([7, 8, 9],
            PerformanceGoals.AllMonths, PerformanceGoals.AllMonths, PerformanceGoals.AllMonths, []));
        assert(allowedTransfer.Errors.Length == 0 && allowedTransfer.MovableSourceMonths.SequenceEqual([7, 8, 9]) &&
               staleSourceRevision.StalePersonId == "pgp_a",
            "A stale revision blocks the transfer even when membership and targets would allow it: revision validation precedes any mutation decision");

        // ---------------------------------------------------------------- transferred history stays visible but read-only
        DateTimeOffset Made(int day) => new(2026, 1, day, 0, 0, 0, TimeSpan.Zero);
        var projectionPersons = new[]
        {
            new GoalPersonRow("pgp_a", "张三", "active", 5, Made(1), Made(1)),
            new GoalPersonRow("pgp_b", "李四", "active", 2, Made(2), Made(2)),
        };
        var historyOnlyPlan = new GoalPlanRow(2026, "pgp_a", [], 5, Made(1));
        var activePlan = new GoalPlanRow(2026, "pgp_b", PerformanceGoals.AllMonths, 2, Made(2));
        var activeCell = new GoalTargetRow(2026, 3, "pgp_b", 50m, null, "active", null, null);
        var projectionTargets = new[]
        {
            // Stored out of month order on purpose: the projection must sort by month.
            new GoalTargetRow(2026, 10, "pgp_a", 200m, 20m, "transferred", "pgx_transfer", "pgp_b"),
            new GoalTargetRow(2026, 9, "pgp_a", 100m, null, "transferred", "pgx_transfer", "pgp_b"),
            new GoalTargetRow(2025, 8, "pgp_a", 999m, 99m, "transferred", "pgx_old", "pgp_b"),
            activeCell,
        };
        var planWithHistory = JsonDocument.Parse(JsonSerializer.Serialize(
            PerformanceGoalQueries.PlanPayload(2026, projectionPersons, [historyOnlyPlan, activePlan],
                projectionTargets), jsonOptions)).RootElement;
        var planWithoutHistory = JsonDocument.Parse(JsonSerializer.Serialize(
            PerformanceGoalQueries.PlanPayload(2026, projectionPersons, [activePlan], [activeCell]),
            jsonOptions)).RootElement;
        var historyPerson = planWithHistory.GetProperty("people").EnumerateArray()
            .Single(person => person.GetProperty("personId").GetString() == "pgp_a");
        var activePerson = planWithHistory.GetProperty("people").EnumerateArray()
            .Single(person => person.GetProperty("personId").GetString() == "pgp_b");
        var baselinePerson = planWithoutHistory.GetProperty("people").EnumerateArray()
            .Single(person => person.GetProperty("personId").GetString() == "pgp_b");
        var transferredCells = historyPerson.GetProperty("transferredMonths").EnumerateArray().ToArray();
        assert(PerformanceGoalPlanProjection.TransferredMonths(2026, "pgp_a", projectionTargets).Length == 2 &&
               PerformanceGoalPlanProjection.TransferredMonths(2026, "pgp_b", projectionTargets).Length == 0 &&
               !PerformanceGoalPlanProjection.CountsTowardTargets(historyOnlyPlan.Months) &&
               PerformanceGoalPlanProjection.CountsTowardTargets(activePlan.Months),
            "The transferred projection is scoped to that person and year, and only a still-participating plan counts toward targets");
        assert(PerformanceGoalPlanProjection.TransferredMonths(2026, "pgp_a",
                   [.. projectionTargets,
                       new GoalTargetRow(2026, 9, "pgp_a", 100m, null, "transferred", "pgx_transfer", "pgp_b")]).Length == 2,
            "A duplicated stored transferred month is projected once, never twice");
        assert(historyPerson.GetProperty("participatingMonths").GetArrayLength() == 0 &&
               historyPerson.GetProperty("months").GetArrayLength() == 0 && transferredCells.Length == 2 &&
               transferredCells[0].GetProperty("month").GetInt32() == 9 &&
               transferredCells[1].GetProperty("month").GetInt32() == 10 &&
               transferredCells[1].GetProperty("salesTarget").GetString() == "200.00" &&
               transferredCells[1].GetProperty("profitTarget").GetString() == "20.00" &&
               transferredCells[0].GetProperty("profitTarget").ValueKind == JsonValueKind.Null &&
               transferredCells.All(cell => cell.GetProperty("state").GetString() == "transferred" &&
                   cell.GetProperty("transferId").GetString() == "pgx_transfer" &&
                   cell.GetProperty("transferredToPersonId").GetString() == "pgp_b"),
            "A source person whose months were all transferred away stays visible with month-sorted read-only transfer evidence, both original amounts and the transfer identity");
        assert(planWithHistory.GetProperty("people").GetArrayLength() == 2 &&
               planWithHistory.GetProperty("team").GetRawText() == planWithoutHistory.GetProperty("team").GetRawText() &&
               planWithHistory.GetProperty("team").GetProperty("peopleCount").GetInt32() == 1 &&
               historyPerson.GetProperty("yearTotal").GetProperty("salesTargetState").GetString() == "notSelected" &&
               historyPerson.GetProperty("yearTotal").GetProperty("profitTargetState").GetString() == "notSelected",
            "The history-only row never changes the person count or the annual/team targets, and transferred months are excluded from its totals");
        assert(activePerson.GetProperty("transferredMonths").ValueKind == JsonValueKind.Array &&
               activePerson.GetProperty("transferredMonths").GetArrayLength() == 0 &&
               activePerson.GetProperty("months").GetArrayLength() == 12 &&
               activePerson.GetProperty("yearTotal").GetRawText() == baselinePerson.GetProperty("yearTotal").GetRawText() &&
               activePerson.GetProperty("months").GetRawText() == baselinePerson.GetProperty("months").GetRawText(),
            "An active person's cells and totals are unchanged, and transferredMonths is always present (empty array) and distinct from the active cells");

        // ---------------------------------------------------------------- identity text is exact, never normalised
        assert(PerformanceGoalIdentityRules.TryIdentityText("  jijia-main  ", out var spacedAccount) &&
               spacedAccount == "  jijia-main  " &&
               PerformanceGoalIdentityRules.TryIdentityText("张三 ", out var spacedOwner) && spacedOwner == "张三 ",
            "Surrounding spaces in a source account or historical owner name are kept verbatim and never trimmed");
        assert(!PerformanceGoalIdentityRules.TryIdentityText("   ", out _) &&
               !PerformanceGoalIdentityRules.TryIdentityText(null, out _) &&
               PerformanceGoalIdentityRules.TryIdentityText(new string('a', PerformanceGoals.MaxIdentityTextLength), out _) &&
               !PerformanceGoalIdentityRules.TryIdentityText(new string('a', PerformanceGoals.MaxIdentityTextLength + 1), out _),
            "A whitespace-only identity text or a raw length above the limit is rejected without normalising the value");
        // Automatic operator actuals: Q4 includes October and elapsed November, not future December.
        var autoFrom = new DateOnly(2026, 10, 1);
        var autoTo = new DateOnly(2026, 11, 4);
        var autoNames = new Dictionary<string, string> { ["auto"] = "邱晓美" };
        var autoMonths = new Dictionary<string, int[]> { ["auto"] = [10, 11, 12] };
        GoalActualFact[] autoFacts =
        [
            new("A", "邱晓美", "USD", autoFrom, 100m, 10m),
            new("A", "邱晓美", "USD", new DateOnly(2026, 11, 1), 50m, -5m),
            new("B", "邱晓美", "CNY", new DateOnly(2026, 11, 1), 20m, 2m),
            new("A", "邱晓美 ", "CNY", autoFrom, 900m, 900m),
        ];
        var autoClaims = PerformanceGoalActuals.ResolveClaims([], autoNames, autoMonths, autoFacts, autoFrom, autoTo);
        assert(autoClaims.Length == 3 && autoClaims.All(c => c.OwnerName == "邱晓美" && c.FromMonth == c.ToMonth),
            "Automatic identities match exact operator names per observed month and source account");
        var autoBook = new RateBook();
        autoBook.Add("A", new RateCell("USD", 7m, "custom", autoFrom));
        autoBook.Add("A", new RateCell("USD", 8m, "custom", new DateOnly(2026, 11, 1)));
        var autoDays = Enumerable.Range(0, autoTo.DayNumber - autoFrom.DayNumber + 1).Select(autoFrom.AddDays).ToArray();
        var autoActual = PerformanceGoalActuals.Build(autoFacts, autoClaims, autoMonths, ["auto"], autoBook,
            GoalCoverage.ForAccounts(["A", "B"], autoDays), autoFrom, autoTo, new ConversionTracker()).People.Single();
        assert(autoActual.State == "complete" && autoActual.Sales == 1120m && autoActual.NetProfit == 32m &&
               autoActual.Months.Select(m => m.Month).SequenceEqual([10, 11]),
            "Q4 operator actuals combine October and elapsed November with exact monthly FX and no future amounts");
        var novemberOnly = new Dictionary<string, int[]> { ["auto"] = [11, 12] };
        var novemberClaims = PerformanceGoalActuals.ResolveClaims([], autoNames, novemberOnly, autoFacts, autoFrom, autoTo);
        assert(novemberClaims.Length == 2 && novemberClaims.All(c => c.FromMonth.Month == 11),
            "A November-start roster does not claim October sales");
        GoalIdentityClaim[] endedAuto = [new("auto", "A", "旧负责人", autoFrom, autoFrom)];
        assert(PerformanceGoalActuals.ResolveClaims(endedAuto, autoNames, autoMonths, autoFacts, autoFrom, autoTo).SequenceEqual(endedAuto),
            "Explicit historical identities including ended mappings are not replaced by automatic name matching");
        var duplicateNames = new Dictionary<string, string>(autoNames) { ["duplicate"] = "邱晓美" };
        var duplicateMonths = new Dictionary<string, int[]>(autoMonths) { ["duplicate"] = [10, 11] };
        var duplicateClaims = PerformanceGoalActuals.ResolveClaims([], duplicateNames, duplicateMonths, autoFacts, autoFrom, autoTo);
        var duplicateActual = PerformanceGoalActuals.Build(autoFacts, duplicateClaims, duplicateMonths, ["auto"], autoBook,
            GoalCoverage.ForAccounts(["A", "B"], autoDays), autoFrom, autoTo, new ConversionTracker());
        assert(duplicateActual.Conflicts.Length == 3 && duplicateActual.People.Single().Sales is null,
            "Same-name claims remain conflicting even when only one person is selected; no double counting");
        assert(PerformanceGoalActuals.ResolveClaims([], autoNames, autoMonths, [], autoFrom, autoTo).Length == 0,
            "No matching sales records do not fabricate an identity or a zero actual");
        RunQuarter(assert);
    }

    private static void RunQuarter(Action<bool, string> assert)
    {
        var start = new DateOnly(2024, 2, 1);
        var leap = new DateOnly(2024, 2, 29);
        assert(TryPeriod("month", 2024, 1, 2, start, out var first, out _, out var end, out var from, out var to, out _)
            && first.ElapsedDays == 0 && end == leap && from is null && to is null && first.TotalDays == 29,
            "Quarterly period: leap month and zero elapsed on day one");
        assert(TryPeriod("month", 2024, null, 2, start.AddDays(10), out var middle, out _)
            && middle.ElapsedDays == 10 && middle.ActualTo == "2024-02-10", "Quarterly period: use last elapsed day mid-period");
        assert(TryPeriod("month", 2024, null, 2, leap.AddDays(1), out var closed, out _)
            && closed.ElapsedDays == 29 && closed.ActualTo == "2024-02-29" && closed.RemainingDays == 0, "Quarterly period: include leap day at close");
        assert(TryPeriod("quarter", 2024, 1, null, start, out var quarter, out _) && quarter.TotalDays == 91
            && TryPeriod("year", 2024, null, null, start, out var year, out _) && year.TotalDays == 366,
            "Quarterly period: quarter/year day counts");
        assert(!TryPeriod("week", 2024, null, null, start, out _, out var modeError) && modeError!.Code == "invalidMode"
            && !TryPeriod("month", 2024, null, 13, start, out _, out _)
            && !TryPeriod("month", 2024, 2, 2, start, out _, out _)
            && !TryPeriod("year", 2024, 1, null, start, out _, out _)
            && !TryPeriod("quarter", 2024, 1, 2, start, out _, out _)
            && !TryPeriod("year", 1999, null, null, start, out _, out _), "Quarterly period: strict mode, year and subperiod validation");
        assert(PreviousQuarter(2024, 1) == (2023, 4) && PreviousQuarter(2024, 4) == (2024, 3), "Previous quarter crosses only the Q1 year boundary");
        assert(TryOperator(" Alice ", out var alice) && alice == "Alice" && !TryOperator(" __unassigned__ ", out _)
            && !TryOperator("A\tB", out _) && !TryOperator(new string('x', 81), out _), "Trim operator, reject reserved name, control chars and oversize");
        assert(OperatorLockKey("A") != OperatorLockKey("a") && OperatorLockKey("A:B").EndsWith("3:A:B", StringComparison.Ordinal), "Stable length-prefixed ordinal lock key");
        assert(TryRevision("0", out var rev) && rev == 0 && TryRevision("9223372036854775807", out _)
            && !TryRevision("9223372036854775808", out _) && !TryRevision(" 0", out _) && !TryRevision("-1", out _), "Revision is bounded nonnegative integer text");
        assert(TryNote(null, 2024, 1, out var note) && note.Contains("2024 Q1", StringComparison.Ordinal)
            && TryNote("  audit  ", 2024, 1, out note) && note == "audit" && !TryNote(new string('x', 501), 2024, 1, out _), "Default, trim and cap the audit note");
        JsonElement Json(string value) => JsonSerializer.Deserialize<JsonElement>(value);
        assert(!TryTarget(default, out _) && !TryTarget(Json("0"), out _) && !TryTarget(Json("\"1e3\""), out _)
            && TryTarget(Json("null"), out var empty) && empty is null && TryTarget(Json("\"0\""), out var zero) && zero == 0m
            && TryTarget(Json("\"1200000.00\""), out var amount) && amount == 1200000m, "Target wire contract distinguishes omitted, numeric JSON, null and decimal strings");
        assert(TargetSum([10m, null]) == (10m, "partial") && TargetSum([0m]) == (0m, "complete")
            && TargetSum([null]) == ((decimal?)null, "unset") && TargetSum([10m], true) == ((decimal?)null, "conflict"), "Eligible cells and conflicts control target totals");
        var sales = Metric(290m, "complete", 100m, 100m, "complete", middle);
        var profit = Metric(29m, "complete", -10m, -10m, "complete", middle);
        assert(sales.PaceState == "onTrack" && sales.DailyRequired == "10.00" && profit.PaceState == "behind"
            && profit.Actual == "-10.00" && profit.DailyRequired == "2.05", "Linear pace retains negative profit and remaining-day requirement");
        assert(Metric(290m, "complete", null, null, "notStarted", first).DailyRequired == "10.00"
            && Metric(290m, "complete", null, 10m, "partialCoverage", middle).CompletionRate is null,
            "First day has a pace requirement while partial actuals never give completion");
        var totals = Totals(sales, profit, 100, -10, "complete", 290, "complete", 29, "complete");
        assert(totals.NetProfitRate == "-0.1" && totals.TargetProfitRate == "0.1" && totals.DailyRequiredProfit == "2.05"
            && DecimalText(1.123456m) == "1.1235" && TargetText(0m) == "0.00" && RateText(0.1234567m) == "0.123457",
            "Totals and formatting use signed, invariant presentation values");

        var at = new DateTimeOffset(2024, 1, 1, 0, 0, 0, TimeSpan.Zero);
        var l = new Current.Listing("acct", "us", "A", "SKU", "WIN", "SKU metadata", "0", "Alice", at, 9, 1);
        Current.Listing[] listings = [l, l with { Batch = 8, Owner = "old batch" }, l with { Row = 2, Owner = "later row" },
            l with { Id = "B", Owner = "later ID", Batch = 10 }, l with { Id = "0", SalesState = null, Owner = "unknown state", Published = at.AddDays(1) },
            l with { Id = "C", Sku = "OTHER", Asin = "SHARED", Title = "ASIN metadata", Owner = "Bob" },
            l with { Id = "D", Sku = "other-case", Asin = "SHARED", Owner = UnassignedOperator, Published = at.AddDays(1) },
            l with { Id = "E", Sku = "UNSOLD", Asin = null }];
        assert(Current.ExtractPrimaryOperator("， ； Alice / Bob") == "Alice" && Current.ExtractPrimaryOperator("  ;、 / ") is null,
            "Primary current operator skips leading and repeated empty tokens");
        assert(Current.Current(listings).Length == 6 && Current.Current(listings).Single(k => k.Id == "A") == l,
            "Current listing uses descending batch and ascending row number among equal publications");
        var f = new Current.Fact("acct", "us", "SKU", "SHARED", start, "CNY", 10.12345m, -1.25m, 1m, -0.5m);
        var attrib = Current.Attribute(listings, [f, f, f with { Sku = null }, f with { Market = null }, f with { Sku = "UNSOLD", Sales = 1m }]);
        assert(attrib.Length == 5 && attrib[0].Kind == "sku" && attrib[0].Listing == l && attrib[1] == attrib[0],
            "SKU wins with its own metadata, stable listing-ID tie-break beats later batch, and identical real facts both survive");
        assert(attrib[2].Kind == "asin" && attrib[2].Listing?.Title == "ASIN metadata" && attrib[3].Kind == "unmatched"
            && attrib[3].Operator == UnassignedOperator, "Named ASIN owner beats reserved sentinel, NULL market never cross-matches");
        var shop = new Current.Shop("acct", "us", "AZ01EU", "DE", at, 2, 1);
        assert(Current.CurrentShops([shop, shop with { Batch = 1, Store = "old" }, shop with { Row = 2 }]).SequenceEqual([shop]),
            "Duplicate shop publication collapses without multiplying fact identities");
        assert(Current.HomeStores("all").SequenceEqual(["AZ01EU", "AZ01UK", "AZ12EU", "AZ12UK"])
            && Current.HomeStores("01").SequenceEqual(["AZ01EU", "AZ01UK"])
            && Current.HomeStores("12").SequenceEqual(["AZ12EU", "AZ12UK"]), "Home shop scopes use the four published mart store names");
        var (scoped, unknown, outside) = Current.FilterHomeFacts(attrib,
            new Dictionary<(string, string), bool?> { [("acct", "us")] = false }, "all");
        assert(scoped.Length == 0 && unknown == 1 && outside.ToHashSet(StringComparer.Ordinal).SetEquals(["Alice", "Bob"]),
            "Home scope distinguishes an unknown shop from known outside shops and retains their current named owners");
        var book = new RateBook();
        book.Add("acct", new("USD", 7m, "rate", start));
        book.Add("acct", new("EUR", 6m, "rate", start));
        book.Add("acct", new("EUR", 7m, "rate", start));
        var data = new Current.Data(Current.Current(listings), [shop], attrib, ["acct"], [new("acct", "scope", start, true)], book, []);
        var win = new Current.Window(data, start, start);
        assert(win.Aggregate([]).Sales == new Current.Amount(0m, 0m, "complete"), "Projected empty coverage is a genuine zero");
        assert(new Current.Window(data with { Coverage = [new("acct", "scope", start, false)] }, start, start).Aggregate([]).Sales.State == "unknown"
            && new Current.Window(data, start, start.AddDays(1)).Aggregate(attrib).Sales is { Full: null, State: "partialCoverage", Known: not null }
            && new Current.Window(data, null, null).Aggregate(attrib).Sales.State == "notStarted",
            "Unprojected empty, missing elapsed day and future period have distinct null states");
        assert(new Current.Window(data with { Coverage = [new("acct", "scope", start, true), new("acct", "other", start, false)] }, start, start)
            .Aggregate([]).Sales.State == "partialCoverage", "Another published but unprojected scope prevents full account coverage");
        var fx = Current.Attribute(listings, [f, f with { Currency = "USD", Sales = 2.00101m, Profit = null },
            f with { Currency = "EUR", Sales = 999m }, f with { Currency = "GBP", Sales = 999m }, f with { Currency = " ", Sales = 999m }]);
        var fxWarnings = new HashSet<string>();
        var actual = win.Aggregate(fx, fxWarnings);
        assert(actual.Sales is { Full: null, Known: 24.13052m, State: "partialCoverage" } && actual.Units.Full == 5m
            && actual.Profit.Known == -1.25m && fxWarnings.Count == 1, "Convert each fact before summing precisely, preserve signed profits, reject conflicting/missing/blank FX");
        assert(win.Aggregate(Current.Attribute(listings, [f with { Profit = null }])).Sales.Full == f.Sales,
            "Missing net profit never invalidates known sales or units");
        var detail = Current.ListingRows(data, win, "Alice", fxWarnings);
        assert(detail.Length == 2 && detail[0].ListingId == "A" && detail[0].Asin == "WIN" && detail[0].Units == 2
            && detail[1].ListingId == "E" && detail[1].Sales == "1.00"
            && detail.Sum(r => decimal.Parse(r.Sales!, System.Globalization.CultureInfo.InvariantCulture))
                == decimal.Parse(DecimalText(win.Aggregate(attrib.Where(a => a.Operator == "Alice")).Sales.Full)!, System.Globalization.CultureInfo.InvariantCulture),
            "Listing drill uses winner metadata and deterministic sales sort and reconciles with operator total");
        var noFacts = Current.ListingRows(data with { Facts = [] }, win, "Alice", fxWarnings);
        assert(noFacts.Length == 2 && noFacts.All(r => r.MatchKind == "listingOnly" && r.Sales is null && r.Units is null)
            && noFacts.Select(r => r.ListingId).SequenceEqual(["A", "E"]), "Listing-only rows appear once with null metrics and ordinal tie-breaks");
        var unassigned = Current.ListingRows(data, win, UnassignedOperator, fxWarnings);
        assert(unassigned[0] is { MatchKind: "unmatched", ListingId: null, MarketId: null, Sku: "SKU" }
            && unassigned[1] is { MatchKind: "listingOnly", ListingId: "D" }, "Unmatched facts retain fact identity; literal sentinel listing remains separate");

        const string cell = """{"month":1,"salesTarget":"0","profitTarget":null}""";
        string Body(string content, string op = "Alice") => $$"""{"rows":[{"operator":"{{op}}","planRevision":"0","months":[{{content}}]}]}""";
        assert(PerformanceGoalQueries.ParseQuarterSheet(Json(Body(cell, " Alice ")), 2024, 1, out var reason, out var rows) is null
            && rows[0].Operator == "Alice" && rows[0].Cells[0] == new GoalTargetCell(1, 0m, null) && reason.Contains("Q1"), "PUT parses normalized operator, explicit zero and clear");
        assert(PerformanceGoalQueries.ParseQuarterSheet(Json(Body("""{"month":1,"salesTarget":"0"}""")), 2024, 1, out _, out _)?.Code == "invalidTarget"
            && PerformanceGoalQueries.ParseQuarterSheet(Json(Body(cell + "," + cell)), 2024, 1, out _, out _)?.Code == "duplicateMonth"
            && PerformanceGoalQueries.ParseQuarterSheet(Json(Body(cell.Replace("1,", "4,"))), 2024, 1, out _, out _)?.Code == "invalidMonth",
            "PUT rejects missing amount keys, duplicate months and cross-quarter months");
        assert(PerformanceGoalQueries.ParseQuarterSheet(Json(Body(cell.Replace("null", "null,\"extra\":true"))), 2024, 1, out _, out _)?.Code == "invalidCell"
            && PerformanceGoalQueries.ParseQuarterSheet(Json(Body(cell).Replace("{\"rows\"", "{\"rogue\":0,\"rows\"")), 2024, 1, out _, out _)?.Code == "invalidBody"
            && PerformanceGoalQueries.ParseQuarterSheet(Json(Body(cell)[..^2] + "," + Body(cell, " Alice ")[9..]), 2024, 1, out _, out _)?.Code == "duplicateOperator",
            "PUT rejects unknown keys and normalized duplicate operators");

        const string aliceNbsp = "Alice\u00A0";
        var owner = Current.ExtractPrimaryOperator("  Alice\u00A0 , Bob");
        var paddedOwner = Current.ExtractPrimaryOperator(" \u00A0Alice\u00A0 , Bob");
        assert(owner == aliceNbsp && paddedOwner == "\u00A0Alice\u00A0"
            && TryOperator(owner, out var exact) && exact == aliceNbsp
            && TryOperator(paddedOwner, out var padded) && padded == paddedOwner
            && OperatorLockKey(exact) != OperatorLockKey("Alice") && OperatorLockKey(exact) != OperatorLockKey(padded),
            "Listing extraction, operator parsing and advisory locks preserve leading/trailing NBSP");
        assert(PerformanceGoalQueries.ParseQuarterSheet(Json(Body(cell)[..^2] + "," + Body(cell, " " + aliceNbsp + " ")[9..]),
                2024, 1, out _, out var distinctRows) is null && distinctRows.Select(r => r.Operator).SequenceEqual(["Alice", aliceNbsp])
            && PerformanceGoalQueries.NormalizeAuditOperator(" " + aliceNbsp + " ") == aliceNbsp
            && PerformanceGoalQueries.NormalizeAuditOperator(" Alice ") == "Alice"
            && PerformanceGoalQueries.NormalizeAuditOperator(" \u00A0 ") == "\u00A0"
            && PerformanceGoalQueries.NormalizeAuditOperator("  ") is null
            && PerformanceGoalQueries.NormalizeAuditOperator(null) is null,
            "Quarter sheet and audit filters distinguish ASCII-space padding from NBSP identity");

        GoalPersonRow alicePerson = new("p1", "Alice", "active", 1, default, default);
        var nbspPerson = alicePerson with { PersonId = "p2", DisplayName = aliceNbsp };
        GoalPlanRow partialPlan = new(2024, alicePerson.PersonId, [1], 7, default);
        GoalTargetRow janTarget = new(2024, 1, alicePerson.PersonId, 10m, null, "active", null, null);
        var ledger = new PerformanceGoalQueries.QuarterTargets([alicePerson, nbspPerson],
            [partialPlan, partialPlan with { PersonId = nbspPerson.PersonId }],
            [janTarget, janTarget with { PersonId = nbspPerson.PersonId, SalesTarget = 20m }]);
        assert(ledger.People["Alice"] == alicePerson && ledger.People[aliceNbsp] == nbspPerson
            && ledger.Cells.Single(c => c.Operator == "Alice").Sales == 10m
            && ledger.Cells.Single(c => c.Operator == aliceNbsp).Sales == 20m,
            "Quarter targets keep exact NBSP identities and amounts separate");

        GoalTargetRow[] stored = [janTarget, janTarget with { Month = 2, SalesTarget = null, ProfitTarget = 0m },
            janTarget with { Month = 3, State = "transferred", TransferId = "transfer", TransferredToPersonId = "p2" },
            janTarget with { Month = 4 }, janTarget with { Month = 5, SalesTarget = null },
            janTarget with { Month = 6, PersonId = nbspPerson.PersonId }];
        var byPersonMonth = stored.ToDictionary(t => (t.PersonId, t.Month));
        var diff = PerformanceGoalStore.EvaluateSheetRowDiff(alicePerson, partialPlan, byPersonMonth, [new(1, 10m, null)]);
        assert(diff.RequiresSave && diff.Changed.Length == 0 && diff.Exposed.Select(t => t.Month).SequenceEqual([2, 4]),
            "Expanding a partial Q1 submission exposes unsubmitted same-quarter and later targets, but not transfers, blank targets or other people");
        var explicitClear = PerformanceGoalStore.EvaluateSheetRowDiff(alicePerson, partialPlan, byPersonMonth,
            [new(1, 10m, null), new(2, null, null)]);
        assert(explicitClear.Changed.Select(c => c.Month).SequenceEqual([2]) && explicitClear.Exposed.Select(t => t.Month).SequenceEqual([4]),
            "A newly participating month explicitly cleared in this write is changed, not exposed");
        var fullPlan = partialPlan with { Months = PerformanceGoals.AllMonths.ToArray() };
        var unchanged = PerformanceGoalStore.EvaluateSheetRowDiff(alicePerson, fullPlan, byPersonMonth,
            [new(1, 10m, null), new(7, null, null)]);
        assert(!unchanged.RequiresSave && unchanged.Changed.Length == 0 && unchanged.Exposed.Length == 0,
            "An absent blank cell on an active full-year plan skips the entire write branch, including revision and audit");
        var transferClear = PerformanceGoalStore.EvaluateSheetRowDiff(alicePerson, fullPlan, byPersonMonth,
            [new(3, null, null), new(7, null, null)]);
        assert(transferClear.RequiresSave && transferClear.Changed.Select(c => c.Month).SequenceEqual([3]),
            "A transferred cell requires a write to clear transfer metadata; an adjacent absent blank does not");

        var builder = WebApplication.CreateSlimBuilder();
        builder.Services.AddScoped<PerformanceGoalStore>(_ => throw new InvalidOperationException("Offline route metadata only"));
        builder.Services.AddScoped<WorkbenchDbContext>(_ => throw new InvalidOperationException("Offline route metadata only"));
        var app = builder.Build();
        app.MapPerformanceGoalQueries();
        var routes = ((IEndpointRouteBuilder)app).DataSources.SelectMany(s => s.Endpoints).OfType<RouteEndpoint>()
            .SelectMany(e => e.Metadata.GetMetadata<HttpMethodMetadata>()!.HttpMethods.Select(m => (m, e.RoutePattern.RawText))).ToHashSet();
        assert(new[] { ("GET", "context"), ("GET", "overview"), ("GET", "operator-listings"), ("GET", "quarter-sheet"),
            ("PUT", "quarter-sheet/{year:int}/{quarter:int}"), ("GET", "audit"), ("GET", "dashboard") }
            .All(r => routes.Contains((r.Item1, "/api/performance-goals/" + r.Item2))), "New HTTP routes are mapped without replacing audit and dashboard");
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        JsonElement Wire(object value) => JsonSerializer.SerializeToElement(value, options);
        assert(Wire(new PerformanceContextDto("CNY", "Asia/Shanghai", "2024-02-01", "2024-01-31", 2024, 1, 2, 2000, 2100, [2024]))
            .GetProperty("availableYears")[0].GetInt32() == 2024, "Context wire years remain numeric");
        assert(Wire(new PerformanceOverviewDto("CNY", middle, totals, [new(2, sales, profit)], [new("Alice", "Alice", null, false, 2, totals)], []))
            .GetProperty("team").GetProperty("profit").GetProperty("actual").GetString() == "-10.00", "Overview wire actuals are signed decimal strings");
        assert(Wire(new PerformanceOperatorListingsDto("CNY", middle, "Alice", "Alice", 2, totals, detail, 50, 0, 2, []))
            .GetProperty("rows")[0].GetProperty("matchKind").GetString() == "sku", "Listing drill wire exposes match kind");
        var sheet = new PerformanceSheetDto(2024, 1, 2023, 4, "CNY", [1, 2, 3],
            [new("Alice", null, "0", 2, new(2023, 4, null, null, null, null, null, "unknown"), [new(1, "0.00", null, true)])], []);
        assert(Wire(sheet).GetProperty("rows")[0].GetProperty("months")[0].GetProperty("conflicted").GetBoolean()
            && Wire(new PerformanceSheetSaveResponse(2024, 1, 1, 1, [new("Alice", "p", "1")], []))
                .GetProperty("revisions")[0].GetProperty("planRevision").GetString() == "1", "Sheet conflict and save revision preserve exact wire types");
        app.DisposeAsync().AsTask().GetAwaiter().GetResult();
    }
}
