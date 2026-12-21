using System.Globalization;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

public sealed record OperationsMonthlyFilter(string Month, string Category, string Shop);
public sealed record OperationsMonthlyFact(string Account, string Owner, string? Currency, DateOnly Month,
    bool InScope, decimal? Sales, decimal? Profit, decimal? Units, decimal? AdSpend, bool ScopeKnown = true);
public sealed record OperationsMonthlyMetrics(decimal? Sales, decimal? Profit, decimal? Units, decimal? AdSpend);

// Read adapter over the EXISTING goal store/identity rules, never the reference project's private goal JSON.
public static class OperationsMonthlyOverview
{
    public static void Map(WebApplication app)
    {
        app.MapGet("/api/operations/overview/monthly", async (HttpRequest request, PerformanceGoalStore store, WorkbenchDbContext db, CancellationToken ct) =>
        {
            string[] allowed = ["month", "category", "shop"];
            if (request.Query.Any(p => !allowed.Contains(p.Key, StringComparer.Ordinal) || p.Value.Count != 1)
                || !TryFilter(request.Query["month"].FirstOrDefault(), request.Query["category"].FirstOrDefault(),
                    request.Query["shop"].FirstOrDefault(), PerformanceGoals.BusinessDate(DateTimeOffset.UtcNow), out var filter, out var scope))
                return Error(400, "INVALID_REQUEST", "请检查月份、品类和店铺筛选参数，月份不能晚于本月。");
            if (!store.Available) return Error(503, "GOALS_UNAVAILABLE", "目标数据暂不可用，未以空目标替代。");
            try
            {
                // One repeatable-read snapshot supplies both halves of the read: this year's target rows and every stored
                // roster source, so the month's membership can never come from a different snapshot than its cells.
                var snapshot = await store.ReadQuarterSnapshotAsync(scope!.Year, ct);
                var quarter = PerformanceGoals.QuarterOf(scope.PeriodStart.Month);
                var roster = PerformanceQuarterRules.ResolveQuarterRoster(scope.Year, quarter, snapshot.Rosters, snapshot.Seeds);
                var scopes = new PerformanceCurrentListingRead.QuarterScopes([(scope.Year, quarter, roster.Active)]);
                var current = await PerformanceCurrentListingRead.Load(db, scope.ActualFrom, scope.ActualTo, ct,
                    home: true, shop: filter!.Shop, category: filter.Category, scopes: scopes);
                return Results.Ok(BuildCurrent(filter, scope, snapshot.People, snapshot.Plans, snapshot.Targets, current, roster));
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
            catch (Exception ex)
            {
                app.Logger.LogWarning("Monthly operations read failed ({ExceptionType})", ex.GetType().Name);
                return Error(503, "DATA_UNAVAILABLE", "月度经营数据读取失败或超时，请稍后重试。");
            }
        });
    }

    public static bool TryFilter(string? month, string? category, string? shop, DateOnly today,
        out OperationsMonthlyFilter? filter, out GoalScope? scope)
    {
        filter = null; scope = null;
        if (month?.Length != 7 || !PerformanceGoals.TryMonth(month, out var start) || start > today
            || !OperationsOverviewQueries.TryPeriod(month + "-01", month + "-01", category, shop, today, out var period)
            || !PerformanceGoals.TryResolveScope(start.Year, null, start.Month, null, null, today, out var resolved, out _)) return false;
        filter = new(month, period!.Category, period.Shop); scope = resolved;
        return true;
    }

    private static GoalActualFact GoalFact(OperationsMonthlyFact f) => new(f.Account, f.Owner, f.Currency, f.Month, f.Sales, f.Profit);
    private static string[] PeopleInScope(GoalScope scope, IReadOnlyList<GoalPersonRow> people, IReadOnlyList<GoalPlanRow> plans)
    {
        var names = people.ToDictionary(p => p.PersonId, StringComparer.Ordinal);
        return PerformanceGoalQueries.ResolvePersonScope(null, plans.Select(p => (p.PersonId, p.Months, names[p.PersonId].CreatedAt)), scope.GoalMonths);
    }
    private static GoalIdentityClaim[] Claims(GoalScope scope, IReadOnlyList<GoalPersonRow> people, IReadOnlyList<GoalPlanRow> plans,
        IReadOnlyList<GoalIdentityRow> identities, IReadOnlyList<OperationsMonthlyFact> facts) => PerformanceGoalActuals.ResolveClaims(
            identities.Select(i => new GoalIdentityClaim(i.PersonId, i.SourceAccount, i.OwnerName, i.FromMonth, i.ToMonth)).ToArray(),
            people.ToDictionary(p => p.PersonId, p => p.DisplayName, StringComparer.Ordinal),
            plans.ToDictionary(p => p.PersonId, p => p.Months, StringComparer.Ordinal), facts.Select(GoalFact).ToArray(), scope.PeriodStart, scope.PeriodEnd);

    private static bool Complete(GoalCoverage coverage, IEnumerable<string> accounts, GoalScope scope)
    {
        var required = accounts.Distinct(StringComparer.Ordinal).ToArray();
        if (!coverage.Available || required.Length == 0 || scope.ActualFrom is not { } from || scope.ActualTo is not { } to) return false;
        return Enumerable.Range(0, to.DayNumber - from.DayNumber + 1).All(i => required.All(a => coverage.Covers(a, from.AddDays(i))));
    }
    private static decimal? Sum(IEnumerable<decimal?> values)
    {
        var list = values.ToArray();
        return list.Any(v => v is null) ? null : list.Sum(v => v!.Value);
    }
    private static OperationsMonthlyMetrics Aggregate(IEnumerable<OperationsMonthlyFact> source, RateBook book, bool complete)
    {
        if (!complete) return new(null, null, null, null);
        var rows = source.ToArray();
        var tracker = new ConversionTracker();
        decimal? Money(OperationsMonthlyFact f, decimal? value) => value * Currency.Factor(book, f.Account, f.Currency, f.Month, "CNY", tracker);
        var cost = Sum(rows.Select(f => Money(f, f.AdSpend)));
        return new(Sum(rows.Select(f => Money(f, f.Sales))), Sum(rows.Select(f => Money(f, f.Profit))),
            Sum(rows.Select(f => f.Units)), cost is { } value ? Math.Abs(value) : null);
    }
    private static Dictionary<string, object?> Metrics(OperationsMonthlyMetrics actual, decimal? salesTarget, decimal? profitTarget,
        GoalScope scope, bool comparable, bool actualComplete = true)
    {
        decimal? Ratio(decimal? top, decimal? bottom) => bottom is null or 0 ? null : top / bottom;
        var sales = PerformanceGoalTotals.CompletionRate(actualComplete ? actual.Sales : null, salesTarget, "complete", scope.ComparisonState, comparable);
        var profit = PerformanceGoalTotals.CompletionRate(actualComplete ? actual.Profit : null, profitTarget, "complete", scope.ComparisonState, comparable);
        return new()
        {
            ["sales"] = Decimal(actual.Sales), ["netProfit"] = Decimal(actual.Profit), ["units"] = Decimal(actual.Units), ["adSpend"] = Decimal(actual.AdSpend),
            ["netProfitRate"] = Decimal(Ratio(actual.Profit, actual.Sales)), ["tacos"] = Decimal(Ratio(actual.AdSpend, actual.Sales)),
            ["salesTarget"] = comparable ? PerformanceGoals.FormatTarget(salesTarget) : null,
            ["netProfitTarget"] = comparable ? PerformanceGoals.FormatTarget(profitTarget) : null,
            ["salesCompletionRate"] = Decimal(sales.Rate), ["netProfitCompletionRate"] = Decimal(profit.Rate),
        };
    }

    public static Dictionary<string, object?> Build(OperationsMonthlyFilter filter, GoalScope scope,
        IReadOnlyList<GoalPersonRow> people, IReadOnlyList<GoalPlanRow> plans, IReadOnlyList<GoalTargetRow> targets,
        IReadOnlyList<GoalIdentityRow> identities, IReadOnlyList<OperationsMonthlyFact> facts, RateBook book, GoalCoverage coverage)
    {
        var ids = PeopleInScope(scope, people, plans);
        var selected = ids.ToHashSet(StringComparer.Ordinal);
        var peopleById = people.ToDictionary(p => p.PersonId, StringComparer.Ordinal);
        var participating = plans.ToDictionary(p => p.PersonId, p => p.Months, StringComparer.Ordinal);
        var claims = Claims(scope, people, plans, identities, facts).Where(c => c.Covers(scope.PeriodStart)).ToArray();
        var claimants = claims.GroupBy(c => (c.SourceAccount, c.OwnerName))
            .ToDictionary(g => g.Key, g => g.Select(c => c.PersonId).Distinct(StringComparer.Ordinal).ToArray());
        var scopeGaps = facts.Where(f => !f.ScopeKnown).ToArray();
        var scoped = facts.Where(f => f.ScopeKnown && f.InScope).ToArray();
        var activeTargets = targets.Where(t => t.Year == scope.Year && t.Month == scope.Month && t.State == "active" && selected.Contains(t.PersonId))
            .ToDictionary(t => t.PersonId, StringComparer.Ordinal);
        var actuals = scope.ActualFrom is { } from && scope.ActualTo is { } to
            ? PerformanceGoalActuals.Build(scoped.Select(GoalFact).ToArray(), claims, participating, ids, book, coverage, from, to, new ConversionTracker()) : null;
        var operatorRows = new List<object>();
        var allScope = filter.Category == "all" && filter.Shop == "all";
        var anyOutside = false;
        var missingClaims = false;
        var anyPartial = false;
        // ponytail: scan the bounded monthly owner aggregates per person; index by owner if profiling shows large-roster CPU cost.
        foreach (var id in ids)
        {
            var keys = claims.Where(c => c.PersonId == id).Select(c => (c.SourceAccount, c.OwnerName)).ToHashSet();
            var ambiguous = keys.Any(k => claimants[k].Length > 1);
            var outside = facts.Any(f => f.ScopeKnown && !f.InScope && keys.Contains((f.Account, f.Owner)));
            var scopeGap = scopeGaps.Any(f => keys.Contains((f.Account, f.Owner)));
            var personFacts = scoped.Where(f => keys.Contains((f.Account, f.Owner))).ToArray();
            anyOutside |= outside;
            missingClaims |= keys.Count == 0;
            var comparable = allScope && !outside && !ambiguous && !scopeGap;
            var actual = actuals?.People.FirstOrDefault(p => p.PersonId == id);
            anyPartial |= scopeGap || actual is not null && actual.State != "complete";
            var numbers = Aggregate(personFacts, book,
                !ambiguous && !scopeGap && Complete(coverage, keys.Select(k => k.SourceAccount), scope));
            // Sales/profit retain goal attribution/coverage rules; unknown shop scope cannot become a covered zero.
            numbers = numbers with { Sales = scopeGap ? null : actual?.Sales, Profit = scopeGap ? null : actual?.NetProfit };
            var target = activeTargets.GetValueOrDefault(id);
            operatorRows.Add(new
            {
                id, name = peopleById[id].DisplayName,
                assignmentStatus = ambiguous ? "ambiguous" : keys.Count == 0 ? "unassigned" : "assigned",
                hasMonthlyTarget = target?.SalesTarget is not null || target?.ProfitTarget is not null,
                targetScopeMatches = comparable, actualState = scopeGap ? "unknown" : actual?.State ?? "notStarted",
                knownActuals = new { sales = scopeGap && personFacts.Length == 0 ? null : Decimal(actual?.KnownSales),
                    netProfit = scopeGap && personFacts.Length == 0 ? null : Decimal(actual?.KnownNetProfit) },
                metrics = Metrics(numbers, target?.SalesTarget, target?.ProfitTarget, scope, comparable),
            });
        }
        string Assignment(OperationsMonthlyFact f)
        {
            if (!claimants.TryGetValue((f.Account, f.Owner), out var owners) || owners.Length == 0) return "unassigned";
            if (owners.Length > 1) return "ambiguous";
            return selected.Contains(owners[0]) ? "assigned" : "unassigned";
        }
        var extras = scoped.Where(f => Assignment(f) != "assigned").GroupBy(Assignment).ToArray();
        foreach (var group in extras)
        {
            var numbers = Aggregate(group, book, Complete(coverage, group.Select(f => f.Account), scope));
            operatorRows.Add(new
            {
                id = "__" + group.Key + "__", name = group.Key == "ambiguous" ? "归属冲突" : "未分配",
                assignmentStatus = group.Key, hasMonthlyTarget = false, targetScopeMatches = false,
                actualState = numbers.Sales is not null && numbers.Profit is not null && numbers.Units is not null && numbers.AdSpend is not null ? "complete" : "unknown",
                knownActuals = new { sales = (string?)null, netProfit = (string?)null },
                metrics = Metrics(numbers, null, null, scope, false),
            });
        }
        var accounts = scoped.Select(f => f.Account).Concat(claims.Where(c => selected.Contains(c.PersonId)).Select(c => c.SourceAccount)).Distinct(StringComparer.Ordinal).ToArray();
        var covered = Complete(coverage, accounts, scope);
        var overall = Aggregate(scoped, book, covered && scopeGaps.Length == 0);
        var selectedConflict = claims.Any(c => selected.Contains(c.PersonId) && claimants[(c.SourceAccount, c.OwnerName)].Length > 1);
        var targetScopeMatches = allScope && !anyOutside && extras.Length == 0 && !selectedConflict && scopeGaps.Length == 0;
        var salesTargets = PerformanceGoalTotals.SumKnown(ids.Select(id => (id, activeTargets.GetValueOrDefault(id)?.SalesTarget)));
        var profitTargets = PerformanceGoalTotals.SumKnown(ids.Select(id => (id, activeTargets.GetValueOrDefault(id)?.ProfitTarget)));
        var hasTarget = ids.Any(id => activeTargets.GetValueOrDefault(id) is { } t && (t.SalesTarget is not null || t.ProfitTarget is not null));
        var targetsStatus = !targetScopeMatches ? "not_applicable" : !hasTarget ? "not_configured"
            : salesTargets.State == "complete" && profitTargets.State == "complete" ? "configured" : "partial";
        var personnelStatus = ids.Length == 0 || claims.All(c => !selected.Contains(c.PersonId)) ? "missing"
            : missingClaims || extras.Length > 0 || selectedConflict ? "partial" : "available";
        var dates = scope.ActualFrom is { } first && scope.ActualTo is { } last
            ? Enumerable.Range(0, last.DayNumber - first.DayNumber + 1).Select(first.AddDays).ToArray() : [];
        var missing = dates.Where(d => accounts.Length == 0 || accounts.Any(a => !coverage.Covers(a, d))).Select(PerformanceGoals.FormatDate).ToArray();
        var observed = dates.Where(d => accounts.Any(a => coverage.Covers(a, d))).ToArray();
        var warnings = new List<string>();
        if (scope.ActualFrom is null) warnings.Add("所选月份尚无已结束的业务日。");
        else if (!covered) warnings.Add("部分来源账户缺少完整发布覆盖，完整实际值及完成率暂不可用。");
        if (personnelStatus != "available") warnings.Add("部分历史销售负责人未匹配目标人员或归属存在冲突，未重复分摊。");
        if (!targetScopeMatches) warnings.Add("当前经营范围与完整个人目标范围不一致，目标及完成率不作比较。");
        if (scopeGaps.Length > 0) warnings.Add("部分历史记录的店铺范围映射缺失或冲突，实际值保持未知，未按零推算。");
        if (scopeGaps.Length == 0 && scope.ActualFrom is not null && (overall.Sales is null || overall.Profit is null || overall.AdSpend is null || overall.Units is null))
            warnings.Add("部分金额、销量或账户月汇率缺失，未知值未按零计算。");
        return new()
        {
            ["filters"] = filter, ["currency"] = "CNY",
            ["actualRange"] = scope.ActualFrom is { } actualFrom && scope.ActualTo is { } actualTo
                ? new { startDate = PerformanceGoals.FormatDate(actualFrom), endDate = PerformanceGoals.FormatDate(actualTo) } : null,
            ["comparisonState"] = scope.ComparisonState,
            ["overall"] = Metrics(overall, salesTargets.Amount, profitTargets.Amount, scope, targetScopeMatches,
                ids.Length > 0 && actuals?.People.All(p => p.State == "complete") == true),
            ["operators"] = operatorRows, ["targetsStatus"] = targetsStatus, ["personnelStatus"] = personnelStatus,
            ["dataStatus"] = scopeGaps.Length > 0 ? "partial" : scoped.Length == 0 ? "empty" : warnings.Count > 0 || anyPartial ? "partial" : "available",
            ["coverage"] = new { startDate = observed.Length == 0 ? null : PerformanceGoals.FormatDate(observed[0]),
                endDate = observed.Length == 0 ? null : PerformanceGoals.FormatDate(observed[^1]), missingDates = missing },
            ["warnings"] = warnings,
        };
    }

    public static Dictionary<string, object?> BuildCurrent(OperationsMonthlyFilter filter, GoalScope scope,
        IReadOnlyList<GoalPersonRow> people, IReadOnlyList<GoalPlanRow> plans, IReadOnlyList<GoalTargetRow> targets,
        PerformanceCurrentListingRead.Data data, QuarterRosterEffective? roster = null)
    {
        var month = scope.PeriodStart.Month;
        var ledger = new PerformanceGoalQueries.QuarterTargets(people, plans, targets);
        var monthCells = ledger.Cells.Where(c => c.Month == month).ToDictionary(c => c.Operator, StringComparer.Ordinal);
        var unassigned = PerformanceQuarterRules.UnassignedOperator;
        // Membership of the month is the effective roster of its quarter: every active name gets a personal card, including
        // a hand-added member that has no listing and no saved cell, and no name outside the roster does. Without a
        // supplied roster the membership stays the current listing owners plus the saved month cells, exactly as before.
        var names = roster is null
            ? data.Listings.Select(l => l.Owner).OfType<string>().Concat(monthCells.Keys)
                .Where(n => n != unassigned).Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal).ToArray()
            : [.. roster.Active];
        // Only the cell of an eligible name is a monthly cell of this team: an excluded member keeps its stored targets
        // and monetary cells untouched but contributes no team target and no completeness here.
        var cells = roster is null ? monthCells
            : monthCells.Where(c => names.Contains(c.Key, StringComparer.Ordinal))
                .ToDictionary(c => c.Key, c => c.Value, StringComparer.Ordinal);
        var warnings = data.Warnings.Concat(ledger.Warnings([month], names: roster is null ? null : roster.Active.ToHashSet(StringComparer.Ordinal))).ToHashSet(StringComparer.Ordinal);
        var window = new PerformanceCurrentListingRead.Window(data, scope.ActualFrom, scope.ActualTo);
        var outside = (data.OutsideOwners ?? []).ToHashSet(StringComparer.Ordinal);
        var comparable = filter.Category == "all" && filter.Shop == "all" && data.UnknownShops == 0;
        var teamComparable = comparable && !cells.Values.Any(c => outside.Contains(c.Operator)
            && (c.Sales is not null || c.Profit is not null || c.SalesConflict || c.ProfitConflict));
        var facts = data.Facts.ToLookup(f => f.Operator, StringComparer.Ordinal);
        var listingOwners = data.Listings.Select(l => l.Owner ?? unassigned).ToHashSet(StringComparer.Ordinal);
        var overall = window.Aggregate(data.Facts, warnings, home: true);
        OperationsMonthlyMetrics Numbers(PerformanceCurrentListingRead.Actual a) => data.UnknownShops > 0
            ? new(null, null, null, null) : new(a.Sales.Full, a.Profit.Full, a.Units.Full,
                a.Spend.Full is { } spend ? Math.Abs(spend) : null);
        var operatorRows = (data.HasUnassigned ? names.Append(unassigned) : names).Select(name =>
        {
            var actual = window.Aggregate(facts[name], warnings, home: true);
            var target = cells.GetValueOrDefault(name);
            var isAssigned = name != unassigned && listingOwners.Contains(name);
            var canCompare = comparable && name != unassigned && !outside.Contains(name);
            return new
            {
                id = name == unassigned ? unassigned : ledger.People.TryGetValue(name, out var person) ? person.PersonId : "op:" + name,
                name = name == unassigned ? "未分配" : name,
                assignmentStatus = isAssigned ? "assigned" : "unassigned",
                hasMonthlyTarget = target?.Sales is not null || target?.Profit is not null || target is { SalesConflict: true } or { ProfitConflict: true },
                targetScopeMatches = canCompare,
                actualState = data.UnknownShops > 0 ? "unknown" : actual.Sales.State == actual.Profit.State ? actual.Sales.State : "partialCoverage",
                knownActuals = new { sales = Decimal(actual.Sales.Known), netProfit = Decimal(actual.Profit.Known) },
                metrics = Metrics(Numbers(actual), target?.Sales, target?.Profit, scope, canCompare),
            };
        }).ToArray();
        var sales = PerformanceQuarterRules.TargetSum(cells.Values.Select(c => c.Sales), cells.Values.Any(c => c.SalesConflict));
        var profit = PerformanceQuarterRules.TargetSum(cells.Values.Select(c => c.Profit), cells.Values.Any(c => c.ProfitConflict));
        var hasTarget = sales.State != "unset" || profit.State != "unset";
        var completeTargets = sales.State == "complete" && profit.State == "complete" && !facts.Contains(unassigned)
            && names.All(cells.ContainsKey);
        var targetsStatus = !teamComparable ? "not_applicable" : !hasTarget ? "not_configured" : completeTargets ? "configured" : "partial";
        if (targetsStatus == "partial") warnings.Add("部分负责人未填写目标或存在同名目标冲突；仅比较已配置且无冲突的目标口径。");
        if (!window.Started) warnings.Add("所选月份尚无已结束的业务日。");
        if (data.HasUnassigned) warnings.Add("部分当前链接或销售记录没有负责人，已计入未分配，不影响已配置目标的汇总。");
        if (data.UnknownShops > 0) warnings.Add("部分历史记录的店铺范围映射缺失或冲突，实际值及目标比较暂不可用。");
        if (filter.Category != "all" || filter.Shop != "all" || comparable && !teamComparable) warnings.Add("当前经营范围与完整个人目标范围不一致，目标及完成率不作比较。");
        var missing = window.MissingDays.ToHashSet();
        var observed = data.Coverage.Where(c => c.Projected && c.Day >= scope.ActualFrom && c.Day <= scope.ActualTo)
            .Select(c => c.Day).Distinct().Order().ToArray();
        return new()
        {
            ["filters"] = filter, ["currency"] = "CNY",
            ["actualRange"] = scope.ActualFrom is { } from && scope.ActualTo is { } to
                ? new { startDate = PerformanceGoals.FormatDate(from), endDate = PerformanceGoals.FormatDate(to) } : null,
            ["comparisonState"] = scope.ComparisonState,
            ["overall"] = Metrics(Numbers(overall), sales.Amount, profit.Amount, scope, teamComparable),
            ["operators"] = operatorRows, ["targetsStatus"] = targetsStatus,
            ["personnelStatus"] = !names.Any(listingOwners.Contains) ? "missing" : data.HasUnassigned || names.Any(n => !listingOwners.Contains(n)) ? "partial" : "available",
            ["dataStatus"] = data.UnknownShops > 0 ? "partial" : data.Facts.Length == 0 ? "empty" : warnings.Count > 0 ? "partial" : "available",
            ["coverage"] = new { startDate = observed.Length == 0 ? null : PerformanceGoals.FormatDate(observed[0]),
                endDate = observed.Length == 0 ? null : PerformanceGoals.FormatDate(observed[^1]),
                missingDates = missing.Order().Select(PerformanceGoals.FormatDate).ToArray() },
            ["warnings"] = warnings.ToArray(),
        };
    }

    private static IResult Error(int status, string code, string message) => Results.Json(
        new { title = code, message, detail = message, error = new { code, message } }, statusCode: status);
}
