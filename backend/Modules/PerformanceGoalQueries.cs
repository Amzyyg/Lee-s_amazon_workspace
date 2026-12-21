using System.Globalization;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;
using static Yfn.Workbench.Api.Modules.PerformanceQuarterRules;

namespace Yfn.Workbench.Api.Modules;

// Write bodies. Amounts are JsonElement because the read contract serializes every amount as a decimal string and the
// write contract accepts both an invariant decimal string and a JSON number; anything else is a validation failure.
public sealed record PersonCreateWrite(string? DisplayName, string? Reason);

public sealed record PersonUpdateWrite(string? DisplayName, string? State, string? Reason, long? Revision);

public sealed record IdentityCreateWrite(string? SourceAccount, string? OwnerName, string? FromMonth, string? ToMonth,
    string? Reason, long? Revision);

public sealed record IdentityEndWrite(string? LastClaimedMonth, string? Reason, long? Revision);

public sealed record RosterPersonWrite(string? PersonId, int[]? Months, long? Revision);

public sealed record RosterWrite(string? Reason, RosterPersonWrite[]? People);

public sealed record TargetCellWrite(int? Month, JsonElement? SalesTarget, JsonElement? ProfitTarget);

public sealed record TargetPersonWrite(string? PersonId, long? Revision, TargetCellWrite[]? Months);

public sealed record TargetsWrite(string? Reason, TargetPersonWrite[]? People);

// `fromRevision` / `toRevision` are the current plan revisions of the two person/year plans (never person/directory
// revisions). Both are nullable so a missing field binds to null and answers 400 revisionRequired instead of being
// mistaken for revision 0.
public sealed record TransferBody(string? FromPersonId, string? ToPersonId, string? FromMonth, string? ThroughMonth,
    long? FromRevision, long? ToRevision, string? Reason);

// /api/performance-goals: performance / revenue goals only. Monthly CNY target cells are the only stored numeric truth;
// membership is per year and per month; actuals are historical sales revenue (sales) and net gross profit (net_profit)
// of exactly the mapped (source account, historical owner name) identities, converted per source account and business
// month to CNY before aggregation. Nothing is prorated by day, no original-currency figure is labelled CNY and no
// missing fact, rate or coverage day is turned into zero.
//
// The read endpoints use the dedicated configuration connection for goals/persons/membership/audit and the existing
// reader connection for published facts; a missing connection or missing 0029 tables answers 503 with a reason.
public static class PerformanceGoalQueries
{
    private static readonly string[] AuditActions =
    [
        "personCreated", "personUpdated", "sourceIdentityAdded", "sourceIdentityEnded",
        "rosterChanged", "targetsSaved", "transferOut", "transferIn",
        "quarterRosterAdded", "quarterRosterRemoved", "quarterRosterRestored",
    ];

    public static void MapPerformanceGoalQueries(this WebApplication app)
    {
        app.MapGet("/api/performance-goals/options", Options);
        app.MapGet("/api/performance-goals/roster/{year:int}", Roster);
        app.MapPut("/api/performance-goals/roster/{year:int}", SaveRoster);
        app.MapGet("/api/performance-goals/plan/{year:int}", Plan);
        app.MapPut("/api/performance-goals/plan/{year:int}", SavePlan);
        app.MapPost("/api/performance-goals/persons", CreatePerson);
        app.MapPatch("/api/performance-goals/persons/{personId}", UpdatePerson);
        app.MapPost("/api/performance-goals/persons/{personId}/source-identities", AddIdentity);
        app.MapPost("/api/performance-goals/persons/{personId}/source-identities/{mappingId}/end", EndIdentity);
        app.MapPost("/api/performance-goals/transfers", Transfer);
        app.MapGet("/api/performance-goals/dashboard", Dashboard);
        app.MapGet("/api/performance-goals/audit", Audit);
        app.MapGet("/api/performance-goals/context", QuarterContext);
        app.MapGet("/api/performance-goals/overview", QuarterOverview);
        app.MapGet("/api/performance-goals/operator-listings", QuarterListings);
        app.MapGet("/api/performance-goals/quarter-sheet", QuarterSheet);
        app.MapPut("/api/performance-goals/quarter-sheet/{year:int}/{quarter:int}", SaveQuarterSheet);
    }

    // ------------------------------------------------------------------ options

    private static async Task<IResult> Options(PerformanceGoalStore store, WorkbenchDbContext db, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        var today = PerformanceGoals.BusinessDate(DateTimeOffset.UtcNow);
        return await Guarded(async () =>
        {
            var persons = await store.ListPersonsAsync(ct);
            var identities = await store.ListSourceIdentitiesAsync(ct);
            var years = await store.ListPlanYearsAsync(ct);
            var observed = await ObservedIdentitiesAsync(db, persons, identities, ct);
            return Results.Ok(new
            {
                module = "performance-goals",
                route = "/api/performance-goals",
                actor = PerformanceGoals.Actor,
                actorNote =
                    "本机预览没有登录用户：所有写入的 actor 固定为 local-preview，不冒充任何真实人员；修改人只能由本机操作者承担。",
                currency = new
                {
                    code = PerformanceGoals.Currency, label = "人民币 (CNY)",
                    note = "目标与实际值统一为 CNY；来源账户按业务月份汇率换算，缺少或冲突的汇率使该月结果为未知，绝不回落为原币。",
                    rateSource = Currency.RateSource,
                },
                businessTimeZone = PerformanceGoals.BusinessTimeZone,
                businessDate = PerformanceGoals.FormatDate(today),
                lastElapsedDay = PerformanceGoals.FormatDate(PerformanceGoals.LastElapsedDay(today)),
                today = PerformanceGoals.FormatDate(today),
                currentYear = today.Year,
                currentQuarter = PerformanceGoals.QuarterOf(today.Month),
                currentMonth = today.Month,
                yearRange = new { from = PerformanceGoals.MinYear, to = PerformanceGoals.MaxYear },
                years = years.Select(year => new
                {
                    year = year.Year, people = year.People, participatingPeople = year.Participating,
                }).ToArray(),
                people = persons.Select(person => PersonDto(person, identities)).ToArray(),
                observedOwnerIdentities = observed,
                goalFields = new object[]
                {
                    new { field = "salesTarget", label = "销售额目标", currency = PerformanceGoals.Currency, grain = "month" },
                    new { field = "profitTarget", label = "净利润目标", currency = PerformanceGoals.Currency, grain = "month" },
                },
                limits = Limits(),
                notes = new[]
                {
                    PerformanceGoals.ProrationNote,
                    "目标按人员+年+月保存；季度与年度合计由月度目标派生，不另存。",
                    "历史负责人身份来自 mart.reporting_sales_daily 的真实 owner 值，必须逐条精确声明，不做姓名模糊匹配，也不用当前 Listing 负责人代替。",
                    "实际数据可随已发布报表更新；目标的审计只记录目标决定，不记录实际金额的变化。",
                },
            });
        });
    }

    private static async Task<object> ObservedIdentitiesAsync(WorkbenchDbContext db, IReadOnlyList<GoalPersonRow> persons,
        IReadOnlyList<GoalIdentityRow> identities, CancellationToken ct)
    {
        List<Dictionary<string, object?>> rows;
        try
        {
            rows = await Rows(db,
                "SELECT source_account, owner, min(business_date) AS first_date, max(business_date) AS last_date " +
                "FROM mart.reporting_sales_daily WHERE source_key='salesAnalysis' AND dimension='asin' AND owner IS NOT NULL " +
                "GROUP BY source_account, owner ORDER BY source_account ASC, owner ASC LIMIT @limit",
                new Dictionary<string, object?> { ["limit"] = PerformanceGoals.MaxSourceIdentities + 1 }, ct);
        }
        catch (Exception ex) when (ex is NpgsqlException or InvalidOperationException)
        {
            return new
            {
                state = "unavailable", source = "mart.reporting_sales_daily", rows = Array.Empty<object>(),
                truncated = false,
                unavailableReason = "读取已发布的历史负责人身份失败（" + ex.GetType().Name + "），不能把空列表当作没有历史身份。",
            };
        }

        var truncated = rows.Count > PerformanceGoals.MaxSourceIdentities;
        if (truncated) rows = rows.Take(PerformanceGoals.MaxSourceIdentities).ToList();
        var byId = persons.ToDictionary(person => person.PersonId, StringComparer.Ordinal);
        var observed = rows.Select(row =>
        {
            var account = row.S("source_account") ?? "";
            var owner = row.S("owner") ?? "";
            var claims = identities.Where(identity => identity.SourceAccount == account && identity.OwnerName == owner)
                .Select(identity => new
                {
                    personId = identity.PersonId,
                    personDisplayName = byId.GetValueOrDefault(identity.PersonId)?.DisplayName,
                    fromMonth = PerformanceGoals.FormatMonth(identity.FromMonth),
                    toMonth = identity.ToMonth is { } to ? PerformanceGoals.FormatMonth(to) : null,
                    mappingId = identity.MappingId,
                }).ToArray();
            return new
            {
                sourceAccount = account, ownerName = owner,
                firstMonth = row["first_date"] is DateOnly first ? PerformanceGoals.FormatMonth(first) : null,
                lastMonth = row["last_date"] is DateOnly last ? PerformanceGoals.FormatMonth(last) : null,
                claimedBy = claims,
            };
        }).ToArray();
        return new
        {
            state = observed.Length == 0 ? "empty" : "available", source = "mart.reporting_sales_daily",
            rows = observed, truncated, unavailableReason = (string?)null,
        };
    }

    // ------------------------------------------------------------------ annual roster

    private static async Task<IResult> Roster(int year, PerformanceGoalStore store, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        if (!YearValid(year)) return BadRequest("invalidYear", YearDetail());
        return await Guarded(async () =>
        {
            var persons = await store.ListPersonsAsync(ct);
            var plans = await store.ListPlanRowsAsync(year, ct);
            return Results.Ok(RosterPayload(year, persons, plans));
        });
    }

    private static async Task<IResult> SaveRoster(int year, RosterWrite? body, PerformanceGoalStore store,
        CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        if (!YearValid(year)) return BadRequest("invalidYear", YearDetail());
        if (!PerformanceGoals.TryReason(body?.Reason, out var reason))
            return BadRequest("invalidReason", $"必须填写 1 到 {PerformanceGoals.MaxReasonLength} 个字符的原因。");
        if (body?.People is not { Length: > 0 } people)
            return BadRequest("emptyPeople", "年度名单至少需要一个人员条目。");
        if (people.Length > PerformanceGoals.MaxPeoplePerWrite)
            return BadRequest("tooManyPeople", $"一次最多保存 {PerformanceGoals.MaxPeoplePerWrite} 个人员。");
        var entries = new List<GoalRosterEntry>();
        foreach (var person in people)
        {
            if (string.IsNullOrWhiteSpace(person.PersonId))
                return BadRequest("invalidPerson", "人员 ID 不能为空。");
            var months = person.Months ?? [];
            if (months.Any(month => month is < 1 or > 12))
                return BadRequest("invalidMonths", "参与月份必须是 1 到 12。");
            var distinct = months.Distinct().Order().ToArray();
            if (distinct.Length != months.Length)
                return BadRequest("duplicateMonths", "参与月份不能重复。");
            entries.Add(new GoalRosterEntry(person.PersonId.Trim(), distinct, person.Revision));
        }
        return await Guarded(async () =>
        {
            await store.SaveRosterAsync(year, entries, reason, ct);
            var persons = await store.ListPersonsAsync(ct);
            var plans = await store.ListPlanRowsAsync(year, ct);
            return Results.Ok(RosterPayload(year, persons, plans));
        });
    }

    private static object RosterPayload(int year, IReadOnlyList<GoalPersonRow> persons, IReadOnlyList<GoalPlanRow> plans)
    {
        var today = PerformanceGoals.BusinessDate(DateTimeOffset.UtcNow);
        var byId = persons.ToDictionary(person => person.PersonId, StringComparer.Ordinal);
        var planById = plans.ToDictionary(plan => plan.PersonId, StringComparer.Ordinal);
        return new
        {
            year,
            currency = PerformanceGoals.Currency,
            businessTimeZone = PerformanceGoals.BusinessTimeZone,
            businessDate = PerformanceGoals.FormatDate(today),
            lastElapsedDay = PerformanceGoals.FormatDate(PerformanceGoals.LastElapsedDay(today)),
            people = plans.Where(plan => byId.ContainsKey(plan.PersonId))
                .OrderBy(plan => byId[plan.PersonId].CreatedAt).ThenBy(plan => plan.PersonId, StringComparer.Ordinal)
                .Select(plan => new
                {
                    personId = plan.PersonId,
                    displayName = byId[plan.PersonId].DisplayName,
                    personState = byId[plan.PersonId].State,
                    revision = plan.Revision,
                    participatingMonths = plan.Months,
                    participating = plan.Months.Length > 0,
                    updatedAt = PerformanceGoalStore.Moment(plan.UpdatedAt),
                }).ToArray(),
            directory = persons.Select(person => new
            {
                personId = person.PersonId,
                displayName = person.DisplayName,
                state = person.State,
                revision = person.Revision,
                inYear = planById.ContainsKey(person.PersonId),
                participatingMonths = planById.TryGetValue(person.PersonId, out var plan) ? plan.Months : [],
            }).ToArray(),
            limits = Limits(),
            notes = new[]
            {
                "新增年度成员默认参与全部 12 个月，之后按月份独立调整；季度不是存储单位。",
                "取消已有目标金额的月份会被拒绝（409 monthHasTargets）：请先清空目标或使用明确的未来目标转移。",
                "人员从某年名单移除不会删除该年及更早年份的目标与审计，也不会重新归属历史实际值。",
                "年度名单彼此独立：2026 Q4 的成员不会自动延续到 2027。",
            },
        };
    }

    // ------------------------------------------------------------------ per-year plan

    private static async Task<IResult> Plan(int year, PerformanceGoalStore store, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        if (!YearValid(year)) return BadRequest("invalidYear", YearDetail());
        return await Guarded(async () =>
        {
            var persons = await store.ListPersonsAsync(ct);
            var plans = await store.ListPlanRowsAsync(year, ct);
            var targets = await store.ListTargetsAsync(year, ct);
            return Results.Ok(PlanPayload(year, persons, plans, targets));
        });
    }

    private static async Task<IResult> SavePlan(int year, TargetsWrite? body, PerformanceGoalStore store,
        CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        if (!YearValid(year)) return BadRequest("invalidYear", YearDetail());
        if (!PerformanceGoals.TryReason(body?.Reason, out var reason))
            return BadRequest("invalidReason", $"必须填写 1 到 {PerformanceGoals.MaxReasonLength} 个字符的原因。");
        if (body?.People is not { Length: > 0 } people)
            return BadRequest("emptyPeople", "至少需要一个人员的目标条目。");
        if (people.Length > PerformanceGoals.MaxPeoplePerWrite)
            return BadRequest("tooManyPeople", $"一次最多保存 {PerformanceGoals.MaxPeoplePerWrite} 个人员。");
        var entries = new List<GoalTargetEntry>();
        foreach (var person in people)
        {
            if (string.IsNullOrWhiteSpace(person.PersonId))
                return BadRequest("invalidPerson", "人员 ID 不能为空。");
            var cells = new List<GoalTargetCell>();
            var months = new HashSet<int>();
            foreach (var cell in person.Months ?? [])
            {
                if (cell.Month is not { } month || month is < 1 or > 12)
                    return BadRequest("invalidMonth", "目标月份必须是 1 到 12。");
                if (!months.Add(month))
                    return BadRequest("duplicateMonth", "同一次保存中不能重复提交同一个月。");
                if (!PerformanceGoals.TryReadAmount(cell.SalesTarget, out var sales, out _) ||
                    !PerformanceGoals.TryReadAmount(cell.ProfitTarget, out var profit, out _) ||
                    !PerformanceGoals.TryAmount(sales, out var normalizedSales) ||
                    !PerformanceGoals.TryAmount(profit, out var normalizedProfit))
                    return BadRequest("invalidAmount",
                        $"目标金额必须是非负、最多两位小数的 CNY 金额（或 null 表示尚未填写），上限 {PerformanceGoals.MaxAmount.ToString(System.Globalization.CultureInfo.InvariantCulture)}。");
                cells.Add(new GoalTargetCell(month, normalizedSales, normalizedProfit));
            }
            entries.Add(new GoalTargetEntry(person.PersonId.Trim(), person.Revision, [.. cells]));
        }
        return await Guarded(async () =>
        {
            var result = await store.SaveTargetsAsync(year, entries, reason, ct);
            var persons = await store.ListPersonsAsync(ct);
            var payload = PlanPayload(year, persons, [.. result.Plans], [.. result.Targets]);
            return Results.Ok(payload);
        });
    }

    // Pure projection of the annual plan response, shared by GET /plan and PUT /plan. Every existing plan row of the
    // year stays visible (so a person whose months were all transferred away keeps the read-only evidence of the
    // transferred months), while only plans that still participate in a month feed the person count and the
    // annual/team targets. `people[].months` holds ACTIVE participating cells only; transferred cells are reported
    // separately and never enter a total.
    public static object PlanPayload(int year, IReadOnlyList<GoalPersonRow> persons, IReadOnlyList<GoalPlanRow> plans,
        IReadOnlyList<GoalTargetRow> targets)
    {
        var today = PerformanceGoals.BusinessDate(DateTimeOffset.UtcNow);
        var byId = persons.ToDictionary(person => person.PersonId, StringComparer.Ordinal);
        var targetById = targets.Where(target => target.State == "active")
            .ToDictionary(target => (target.PersonId, target.Month));
        var entries = plans.Where(plan => byId.ContainsKey(plan.PersonId))
            .OrderBy(plan => byId[plan.PersonId].CreatedAt).ThenBy(plan => plan.PersonId, StringComparer.Ordinal)
            .ToArray();
        var participating = entries
            .Where(plan => PerformanceGoalPlanProjection.CountsTowardTargets(plan.Months))
            .ToArray();
        var people = entries.Select(plan => PlanPersonPayload(plan, byId[plan.PersonId], targetById,
            PerformanceGoalPlanProjection.TransferredMonths(year, plan.PersonId, targets))).ToArray();
        var yearSales = PerformanceGoalTotals.SumKnown(participating.Select(plan =>
            (plan.PersonId, PersonTargetTotal(plan, targetById, PerformanceGoals.AllMonths, profit: false).Amount)));
        var yearProfit = PerformanceGoalTotals.SumKnown(participating.Select(plan =>
            (plan.PersonId, PersonTargetTotal(plan, targetById, PerformanceGoals.AllMonths, profit: true).Amount)));
        return new
        {
            year,
            currency = PerformanceGoals.Currency,
            businessTimeZone = PerformanceGoals.BusinessTimeZone,
            businessDate = PerformanceGoals.FormatDate(today),
            lastElapsedDay = PerformanceGoals.FormatDate(PerformanceGoals.LastElapsedDay(today)),
            people,
            team = new
            {
                peopleCount = participating.Length,
                salesTarget = PerformanceGoals.FormatTarget(yearSales.Amount),
                salesTargetState = yearSales.State,
                incompleteSalesPeople = yearSales.IncompletePeople,
                profitTarget = PerformanceGoals.FormatTarget(yearProfit.Amount),
                profitTargetState = yearProfit.State,
                incompleteProfitPeople = yearProfit.IncompletePeople,
            },
            limits = Limits(),
            notes = new[]
            {
                "月度单元格是唯一存储的数值真值；季度与年度合计在读取时派生，任一参与月份未填写时合计为 null 并列出缺失月份。",
                "0 是明确的零目标；null 表示尚未填写，两者在 JSON 与合计状态中可区分。",
                "保存需要每个人员的当前 revision；版本落后返回 409 staleRevision 与 currentRevision。",
                "people[].months 只含仍参与的有效月份；people[].transferredMonths 是只读的已转移证据（state=transferred、transferId、transferredToPersonId），不计入任何合计，也不能再编辑或再次转移。",
                "团队合计只统计该年仍至少参与一个月份的人员；转出全部月份的人员仍会出现在 people 中以便查看转移证据，但不计入 peopleCount 与团队目标。",
            },
        };
    }

    private static object PlanPersonPayload(GoalPlanRow plan, GoalPersonRow person,
        IReadOnlyDictionary<(string, int), GoalTargetRow> targets, IReadOnlyList<GoalTransferredMonth> transferred)
    {
        var quarters = Enumerable.Range(1, 4).Select(quarter =>
        {
            var months = PerformanceGoals.MonthsOfQuarter(quarter).Where(plan.Months.Contains).ToArray();
            var sales = PersonTargetTotal(plan, targets, months, profit: false);
            var profit = PersonTargetTotal(plan, targets, months, profit: true);
            return new
            {
                quarter, months,
                salesTarget = PerformanceGoals.FormatTarget(sales.Amount),
                salesTargetState = sales.State,
                missingSalesMonths = sales.MissingMonths,
                profitTarget = PerformanceGoals.FormatTarget(profit.Amount),
                profitTargetState = profit.State,
                missingProfitMonths = profit.MissingMonths,
                state = CombineState(sales.State, profit.State),
            };
        }).ToArray();
        var yearSales = PersonTargetTotal(plan, targets, PerformanceGoals.AllMonths, profit: false);
        var yearProfit = PersonTargetTotal(plan, targets, PerformanceGoals.AllMonths, profit: true);
        return new
        {
            personId = plan.PersonId,
            displayName = person.DisplayName,
            personState = person.State,
            revision = plan.Revision,
            participatingMonths = plan.Months,
            months = PersonCells(plan, targets, plan.Months),
            transferredMonths = TransferredCells(transferred),
            quarters,
            yearTotal = new
            {
                salesTarget = PerformanceGoals.FormatTarget(yearSales.Amount),
                salesTargetState = yearSales.State,
                missingSalesMonths = yearSales.MissingMonths,
                profitTarget = PerformanceGoals.FormatTarget(yearProfit.Amount),
                profitTargetState = yearProfit.State,
                missingProfitMonths = yearProfit.MissingMonths,
                state = CombineState(yearSales.State, yearProfit.State),
            },
            updatedAt = PerformanceGoalStore.Moment(plan.UpdatedAt),
        };
    }

    private static object[] PersonCells(GoalPlanRow plan, IReadOnlyDictionary<(string, int), GoalTargetRow> targets,
        IReadOnlyList<int> months) => months.Where(month => plan.Months.Contains(month)).Select(month =>
    {
        targets.TryGetValue((plan.PersonId, month), out var target);
        var sales = target?.SalesTarget;
        var profit = target?.ProfitTarget;
        var state = sales is null && profit is null ? "missing" : sales is null || profit is null ? "partial" : "filled";
        return (object)new
        {
            month,
            salesTarget = PerformanceGoals.FormatTarget(sales),
            profitTarget = PerformanceGoals.FormatTarget(profit),
            state,
        };
    }).ToArray();

    // Read-only evidence of the months this person transferred away. It is deliberately a separate array from
    // `months`: these cells are not participating months of the source person any more, so they can never be edited,
    // counted in a quarter/year total or transferred again. Amounts and the transfer identity are reported exactly as
    // stored, sorted by month, and the array is always present (an empty array means no transfer for this person/year).
    private static object[] TransferredCells(IReadOnlyList<GoalTransferredMonth> transferred) =>
        transferred.Select(cell => (object)new
        {
            month = cell.Month,
            salesTarget = PerformanceGoals.FormatTarget(cell.SalesTarget),
            profitTarget = PerformanceGoals.FormatTarget(cell.ProfitTarget),
            state = "transferred",
            transferId = cell.TransferId,
            transferredToPersonId = cell.TransferredToPersonId,
        }).ToArray();

    private static GoalAmountTotal PersonTargetTotal(GoalPlanRow plan,
        IReadOnlyDictionary<(string, int), GoalTargetRow> targets, IReadOnlyList<int> months, bool profit) =>
        PerformanceGoalTotals.TargetTotal(months.Where(month => plan.Months.Contains(month)).Select(month =>
            (month, targets.TryGetValue((plan.PersonId, month), out var target)
                ? (profit ? target.ProfitTarget : target.SalesTarget)
                : (decimal?)null)));

    // ------------------------------------------------------------------ person directory and identity claims

    private static async Task<IResult> CreatePerson(PersonCreateWrite? body, PerformanceGoalStore store,
        CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        var name = body?.DisplayName?.Trim(' ') ?? "";
        if (name.Length is < 1 or > PerformanceGoals.MaxDisplayNameLength)
            return BadRequest("invalidDisplayName", $"姓名必须是 1 到 {PerformanceGoals.MaxDisplayNameLength} 个字符。");
        if (!PerformanceGoals.TryReason(body?.Reason, out var reason))
            return BadRequest("invalidReason", $"必须填写 1 到 {PerformanceGoals.MaxReasonLength} 个字符的创建原因。");
        return await Guarded(async () =>
        {
            var person = await store.CreatePersonAsync(name, reason, ct);
            return Results.Ok(new
            {
                person = PersonDto(person, []),
                note = "新人员是独立稳定身份；加入年度名单后，未配置历史身份时按姓名精确匹配各月销售表现运营负责人；需要别名或历史归属时可显式配置销售身份。",
            });
        });
    }

    private static async Task<IResult> UpdatePerson(string personId, PersonUpdateWrite? body, PerformanceGoalStore store,
        CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        if (string.IsNullOrWhiteSpace(personId)) return BadRequest("invalidPerson", "人员 ID 不能为空。");
        if (!PerformanceGoals.TryReason(body?.Reason, out var reason))
            return BadRequest("invalidReason", $"必须填写 1 到 {PerformanceGoals.MaxReasonLength} 个字符的修改原因。");
        string? name = null;
        if (body?.DisplayName is not null)
        {
            name = body.DisplayName.Trim(' ');
            if (name.Length is < 1 or > PerformanceGoals.MaxDisplayNameLength)
                return BadRequest("invalidDisplayName", $"姓名必须是 1 到 {PerformanceGoals.MaxDisplayNameLength} 个字符。");
        }
        var state = body?.State?.Trim();
        if (state is not null && state is not ("active" or "inactive"))
            return BadRequest("invalidState", "人员状态只能是 active 或 inactive。");
        if (name is null && state is null)
            return BadRequest("emptyUpdate", "至少需要修改姓名或状态之一。");
        return await Guarded(async () =>
        {
            var person = await store.UpdatePersonAsync(personId, body?.Revision, name, state, reason, ct);
            return Results.Ok(new
            {
                person = PersonDto(person, []),
                note = "停用只是目录状态：不会删除或重新归属任何年度名单、目标、转移或审计。",
            });
        });
    }

    private static async Task<IResult> AddIdentity(string personId, IdentityCreateWrite? body,
        PerformanceGoalStore store, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        if (string.IsNullOrWhiteSpace(personId)) return BadRequest("invalidPerson", "人员 ID 不能为空。");
        // The source account and historical owner name are exact business facts: they are stored verbatim (surrounding
        // spaces included) and matched against mart.reporting_sales_daily without trimming or normalisation, so this
        // layer must not rewrite them. Only blank values and a raw length over the limit are rejected.
        if (!PerformanceGoalIdentityRules.TryIdentityText(body?.SourceAccount, out var account))
            return BadRequest("invalidSourceAccount",
                $"来源账户必须非空且不超过 {PerformanceGoals.MaxIdentityTextLength} 个字符（按原样保存，不去空格）。");
        if (!PerformanceGoalIdentityRules.TryIdentityText(body?.OwnerName, out var owner))
            return BadRequest("invalidOwnerName",
                $"历史负责人名称必须非空且不超过 {PerformanceGoals.MaxIdentityTextLength} 个字符（按原样保存，不去空格）。");
        if (!PerformanceGoals.TryMonth(body?.FromMonth, out var fromMonth))
            return BadRequest("invalidFromMonth", "起始月份必须是 yyyy-MM。");
        DateOnly? toMonth = null;
        if (!string.IsNullOrWhiteSpace(body?.ToMonth))
        {
            if (!PerformanceGoals.TryMonth(body.ToMonth, out var parsedTo))
                return BadRequest("invalidToMonth", "结束月份必须是 yyyy-MM 或 null。");
            if (parsedTo < fromMonth)
                return BadRequest("reversedMonthRange", "结束月份不能早于起始月份。");
            toMonth = parsedTo;
        }
        if (!PerformanceGoals.TryReason(body?.Reason, out var reason))
            return BadRequest("invalidReason", $"必须填写 1 到 {PerformanceGoals.MaxReasonLength} 个字符的原因。");
        return await Guarded(async () =>
        {
            var result = await store.AddSourceIdentityAsync(personId, body?.Revision, account, owner, fromMonth, toMonth,
                reason, ct);
            return Results.Ok(new
            {
                personId,
                identity = IdentityDto(result.Identity),
                personRevision = result.PersonRevision,
            });
        });
    }

    private static async Task<IResult> EndIdentity(string personId, string mappingId, IdentityEndWrite? body,
        PerformanceGoalStore store, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        if (string.IsNullOrWhiteSpace(personId) || string.IsNullOrWhiteSpace(mappingId))
            return BadRequest("invalidIdentity", "人员 ID 与声明 ID 都不能为空。");
        if (!PerformanceGoals.TryMonth(body?.LastClaimedMonth, out var lastClaimedMonth))
            return BadRequest("invalidFromMonth", "最后声明月份必须是 yyyy-MM。");
        if (!PerformanceGoals.TryReason(body?.Reason, out var reason))
            return BadRequest("invalidReason", $"必须填写 1 到 {PerformanceGoals.MaxReasonLength} 个字符的原因。");
        return await Guarded(async () =>
        {
            var result = await store.EndSourceIdentityAsync(personId, mappingId, body?.Revision, lastClaimedMonth,
                reason, ct);
            return Results.Ok(new
            {
                personId,
                identity = IdentityDto(result.Identity),
                personRevision = result.PersonRevision,
                note = "结束声明只写入包含式结束月份，不删除历史声明；更早月份的实际值仍按原声明归属。",
            });
        });
    }

    // ------------------------------------------------------------------ transfer

    private static async Task<IResult> Transfer(TransferBody? body, PerformanceGoalStore store, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        var fromPersonId = body?.FromPersonId?.Trim() ?? "";
        var toPersonId = body?.ToPersonId?.Trim() ?? "";
        if (fromPersonId.Length == 0 || toPersonId.Length == 0)
            return BadRequest("invalidPerson", "转出与转入人员 ID 都不能为空。");
        if (!PerformanceGoals.TryMonth(body?.FromMonth, out var fromMonth) ||
            !PerformanceGoals.TryMonth(body?.ThroughMonth, out var throughMonth))
            return BadRequest("invalidMonth", "转移的起止月份必须是 yyyy-MM。");
        if (throughMonth < fromMonth)
            return BadRequest("reversedMonthRange", "转移的结束月份早于起始月份。");
        if (!PerformanceGoals.TryReason(body?.Reason, out var reason))
            return BadRequest("invalidReason", $"必须填写 1 到 {PerformanceGoals.MaxReasonLength} 个字符的转移原因。");
        // The two plan revisions are mandatory: a transfer moves two annual plans at once, so both current revisions
        // must be supplied by the client. Missing or non-positive values are a request problem (400 revisionRequired);
        // a stale value is answered by the store once both plan rows are locked.
        if (!PerformanceGoalTransfers.HasRevisionPair(body?.FromRevision, body?.ToRevision))
            return BadRequest(PerformanceGoalTransfers.RevisionRequired,
                "转移必须带回转出与转入人员当年计划的当前 revision（fromRevision / toRevision，正数）。");
        var today = PerformanceGoals.BusinessDate(DateTimeOffset.UtcNow);
        return await Guarded(async () =>
        {
            var result = await store.TransferAsync(
                new GoalTransferWrite(fromPersonId, toPersonId, fromMonth, throughMonth, reason, body!.FromRevision,
                    body.ToRevision), today, ct);
            return Results.Ok(new
            {
                transferId = result.TransferId,
                year = result.Year,
                fromPersonId = result.FromPersonId,
                toPersonId = result.ToPersonId,
                fromMonth = PerformanceGoals.FormatMonth(result.FromMonth),
                throughMonth = PerformanceGoals.FormatMonth(result.ThroughMonth),
                reason,
                actor = PerformanceGoals.Actor,
                cells = result.Cells.Select(cell => new
                {
                    month = cell.Month,
                    salesTarget = PerformanceGoals.FormatTarget(cell.SalesTarget),
                    profitTarget = PerformanceGoals.FormatTarget(cell.ProfitTarget),
                }).ToArray(),
                people = new[]
                {
                    new { personId = result.SourcePlan.PersonId, revision = result.SourcePlan.Revision,
                          participatingMonths = result.SourcePlan.Months },
                    new { personId = result.DestinationPlan.PersonId, revision = result.DestinationPlan.Revision,
                          participatingMonths = result.DestinationPlan.Months },
                },
                note = "原始目标保留为 source 行 state=transferred 以及转移与审计证据；source 失去这些未来月份的参与，" +
                       "目标合计不会重复计算。历史实际值从不复制或重新归属。",
            });
        });
    }

    // ------------------------------------------------------------------ dashboard

    private static async Task<IResult> Dashboard(int? year, int? quarter, int? month, string[]? personIds,
        string? from, string? to, PerformanceGoalStore store, WorkbenchDbContext db, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        var today = PerformanceGoals.BusinessDate(DateTimeOffset.UtcNow);

        // Default dashboard view is the current year and the current quarter. An explicit year without a quarter/month
        // still means the whole year, and an explicit range keeps its own semantics.
        var selectedYear = year ?? today.Year;
        var selectedQuarter = quarter ?? (year is null && quarter is null && month is null &&
            string.IsNullOrWhiteSpace(from) && string.IsNullOrWhiteSpace(to)
            ? PerformanceGoals.QuarterOf(today.Month)
            : null);
        if (!PerformanceGoals.TryResolveScope(selectedYear, selectedQuarter, month, from, to, today, out var scope,
                out var scopeError))
            return Bad(scopeError!);
        var requested = NormalizePersonFilter(personIds);
        if (requested is { Length: > PerformanceGoals.MaxPeoplePerWrite })
            return BadRequest("tooManyPeople", $"一次最多查询 {PerformanceGoals.MaxPeoplePerWrite} 个人员。");

        return await Guarded(async () =>
        {
            var persons = await store.ListPersonsAsync(ct);
            var byId = persons.ToDictionary(person => person.PersonId, StringComparer.Ordinal);
            if (requested is not null)
                foreach (var id in requested)
                    if (!byId.ContainsKey(id)) return BadRequest("unknownPerson", $"人员不存在：{id}。");

            var plans = await store.ListPlanRowsAsync(scope.Year, ct);
            var targets = await store.ListTargetsAsync(scope.Year, ct);
            var identities = await store.ListSourceIdentitiesAsync(ct);
            var planById = plans.ToDictionary(plan => plan.PersonId, StringComparer.Ordinal);
            var targetById = targets.Where(target => target.State == "active")
                .ToDictionary(target => (target.PersonId, target.Month));

            var rangeMonths = scope.GoalMonths.Length > 0
                ? scope.GoalMonths
                : PerformanceGoals.MonthsBetween(scope.CustomFrom ?? scope.PeriodStart, scope.CustomTo ?? scope.PeriodEnd)
                    .Select(month => month.Month).ToArray();
            var personIdsInScope = ResolvePersonScope(requested,
                plans.Select(plan => (plan.PersonId, plan.Months, byId[plan.PersonId].CreatedAt)), rangeMonths);

            var tracker = new ConversionTracker();
            RateBook? book = null;
            GoalActualsResult? actuals = null;
            object actualScope;
            if (scope.ActualFrom is { } actualFrom && scope.ActualTo is { } actualTo)
            {
                var explicitClaims = identities
                    .Select(identity => new GoalIdentityClaim(identity.PersonId, identity.SourceAccount,
                        identity.OwnerName, identity.FromMonth, identity.ToMonth)).ToArray();
                var selected = personIdsInScope.ToHashSet(StringComparer.Ordinal);
                var pairs = identities.Where(identity => selected.Contains(identity.PersonId))
                    .Select(identity => (identity.SourceAccount, identity.OwnerName))
                    .Distinct().ToArray();
                var accounts = pairs.Select(pair => pair.Item1).ToArray();
                var owners = pairs.Select(pair => pair.Item2).ToArray();
                var configured = identities.Select(identity => identity.PersonId).ToHashSet(StringComparer.Ordinal);
                var autoOwners = persons.Where(person => selected.Contains(person.PersonId) && !configured.Contains(person.PersonId))
                    .Select(person => person.DisplayName).Distinct(StringComparer.Ordinal).ToArray();
                var factRows = accounts.Length == 0 && autoOwners.Length == 0
                    ? []
                    : await Rows(db,
                        "SELECT source_account, owner, currency, (date_trunc('month', business_date))::date AS rate_month, " +
                        "CASE WHEN count(sales)=count(*) THEN sum(sales) END AS sales, " +
                        "CASE WHEN count(net_profit)=count(*) THEN sum(net_profit) END AS net_profit " +
                        "FROM mart.reporting_sales_daily f " +
                        "WHERE source_key='salesAnalysis' AND dimension='asin' AND business_date BETWEEN @from AND @to " +
                        "AND (f.owner = ANY(@autoOwners::text[]) OR EXISTS " +
                        "(SELECT 1 FROM unnest(@accounts::text[], @owners::text[]) AS m(account, owner_name) " +
                        " WHERE m.account = f.source_account AND m.owner_name = f.owner)) " +
                        "GROUP BY source_account, owner, currency, (date_trunc('month', business_date))::date",
                        new Dictionary<string, object?>
                        {
                            ["from"] = actualFrom, ["to"] = actualTo, ["accounts"] = accounts, ["owners"] = owners,
                            ["autoOwners"] = autoOwners,
                        }, ct);
                var facts = factRows.Select(row => new GoalActualFact(row.S("source_account") ?? "",
                    row.S("owner") ?? "", row.S("currency"), (DateOnly)row["rate_month"]!,
                    row.N("sales"), row.N("net_profit"))).ToArray();
                var participating = plans.ToDictionary(plan => plan.PersonId, plan => plan.Months, StringComparer.Ordinal);
                var names = persons.ToDictionary(person => person.PersonId, person => person.DisplayName, StringComparer.Ordinal);
                var claims = PerformanceGoalActuals.ResolveClaims(explicitClaims, names, participating, facts, actualFrom, actualTo);
                var months = Currency.Months(actualFrom, actualTo).ToList();
                var coverageAccounts = claims.Where(identity => selected.Contains(identity.PersonId))
                    .Where(identity => identity.FromMonth <= actualTo &&
                        (identity.ToMonth is null || identity.ToMonth >= PerformanceGoals.MonthStart(actualFrom)))
                    .Select(identity => identity.SourceAccount).Distinct(StringComparer.Ordinal).ToArray();
                book = await Currency.Load(db, coverageAccounts, months, ct);
                // Publication coverage is read for exactly the selected source accounts. Per account/day the rows are
                // aggregated so one projected market scope cannot prove a day that another published scope row left
                // unprojected; missing or unprojected account rows are never filled in from another account.
                var coverageRows = coverageAccounts.Length == 0
                    ? []
                    : await Rows(db,
                        "SELECT source_account, business_date, bool_and(projected_at IS NOT NULL) AS projected, " +
                        "count(*) AS scope_rows, count(*) FILTER (WHERE projected_at IS NULL) AS unprojected_rows, " +
                        "max(projected_at) AS projected_at " +
                        "FROM mart.reporting_coverage " +
                        "WHERE interface_code='072' AND dimension='asin' AND business_date BETWEEN @from AND @to " +
                        "AND source_account = ANY(@accounts::text[]) " +
                        "GROUP BY source_account, business_date",
                        new Dictionary<string, object?>
                        {
                            ["from"] = actualFrom, ["to"] = actualTo, ["accounts"] = coverageAccounts,
                        }, ct);
                var daysByAccount = new Dictionary<string, HashSet<DateOnly>>(StringComparer.Ordinal);
                var scopeRowCount = 0;
                var unprojectedScopeRows = 0;
                foreach (var row in coverageRows)
                {
                    scopeRowCount += (int)(row.N("scope_rows") ?? 0m);
                    unprojectedScopeRows += (int)(row.N("unprojected_rows") ?? 0m);
                    if (row["projected"] is not true) continue;
                    var account = row.S("source_account") ?? "";
                    if (!daysByAccount.TryGetValue(account, out var accountDays))
                        daysByAccount[account] = accountDays = [];
                    accountDays.Add((DateOnly)row["business_date"]!);
                }
                var coverage = new GoalCoverage(coverageRows.Count > 0, daysByAccount.Select(entry =>
                    new KeyValuePair<string, IEnumerable<DateOnly>>(entry.Key, entry.Value)));
                var requiredAccounts = coverageAccounts.OrderBy(account => account, StringComparer.Ordinal).ToArray();
                actuals = PerformanceGoalActuals.Build(facts, claims, participating, personIdsInScope, book,
                    coverage, actualFrom, actualTo, tracker);
                var expectedDays = actualTo.DayNumber - actualFrom.DayNumber + 1;
                var missingDates = requiredAccounts.Length == 0
                    ? Array.Empty<string>()
                    : Enumerable.Range(0, expectedDays).Select(actualFrom.AddDays)
                        .Where(day => requiredAccounts.Any(account => !coverage.Covers(account, day)))
                        .Select(PerformanceGoals.FormatDate).ToArray();
                var coverageState = coverage.Available
                    ? missingDates.Length == 0 ? "complete" : "partial"
                    : "unavailable";
                var coverageAsOf = coverageRows.Select(row => row["projected_at"]).OfType<DateTime>().DefaultIfEmpty()
                    .Max();
                actualScope = new
                {
                    from = PerformanceGoals.FormatDate(actualFrom),
                    to = PerformanceGoals.FormatDate(actualTo),
                    cutoff = PerformanceGoals.FormatDate(scope.LastElapsedDay),
                    state = scope.ActualState,
                    currency = PerformanceGoals.Currency,
                    coverage = new
                    {
                        source = "mart.reporting_coverage (interface 072 / asin)",
                        state = coverageState,
                        expectedDays = requiredAccounts.Length == 0 ? 0 : expectedDays,
                        coveredDays = requiredAccounts.Length == 0 ? 0 : expectedDays - missingDates.Length,
                        missingDates,
                        asOf = coverageAsOf == default
                            ? null
                            : PerformanceGoalStore.Moment(new DateTimeOffset(DateTime.SpecifyKind(coverageAsOf, DateTimeKind.Utc))),
                        accountCount = requiredAccounts.Length,
                        scopeRows = scopeRowCount,
                        unprojectedScopeRows,
                        note = requiredAccounts.Length == 0
                            ? "所选月份未匹配到同名运营销售记录或有效历史身份，因此没有可核对的来源账户；实际值未知而不是 0。"
                            : "发布覆盖按所选来源账户逐业务日核对：该账户/日期的所有 072/asin 发布范围行都已投影才算覆盖，" +
                              "缺少覆盖的账户不会由其他账户补足；今天不当作缺失日，缺失日不补零。",
                    },
                    factRows = actuals.FactRows,
                    mappedFactRows = actuals.MappedFactRows,
                };
            }
            else
            {
                actualScope = new
                {
                    from = (string?)null,
                    to = (string?)null,
                    cutoff = PerformanceGoals.FormatDate(scope.LastElapsedDay),
                    state = "notStarted",
                    currency = PerformanceGoals.Currency,
                    coverage = new
                    {
                        source = "mart.reporting_coverage (interface 072 / asin)", state = "notStarted",
                        expectedDays = 0, coveredDays = 0, missingDates = Array.Empty<string>(), asOf = (string?)null,
                        note = "所选区间还没有已结束的业务日（亚洲/上海时区）。",
                    },
                    factRows = 0,
                    mappedFactRows = 0,
                };
            }

            var data = personIdsInScope.Select(id => new DashboardPerson(id, byId[id],
                planById.GetValueOrDefault(id),
                planById.TryGetValue(id, out var plan)
                    ? PersonTargetTotal(plan, targetById, scope.GoalMonthsComparable ? scope.GoalMonths : [],
                        profit: false)
                    : new GoalAmountTotal(null, "notSelected", []),
                planById.TryGetValue(id, out var profitPlan)
                    ? PersonTargetTotal(profitPlan, targetById, scope.GoalMonthsComparable ? scope.GoalMonths : [],
                        profit: true)
                    : new GoalAmountTotal(null, "notSelected", []),
                actuals?.People.FirstOrDefault(person => person.PersonId == id))).ToArray();

            var people = data.Select(person =>
            {
                var salesCompletion = PerformanceGoalTotals.CompletionRate(person.Actual?.Sales,
                    person.SalesTarget.Amount, person.Actual?.State ?? "notStarted", scope.ComparisonState,
                    scope.GoalMonthsComparable);
                var profitCompletion = PerformanceGoalTotals.CompletionRate(person.Actual?.NetProfit,
                    person.ProfitTarget.Amount, person.Actual?.State ?? "notStarted", scope.ComparisonState,
                    scope.GoalMonthsComparable);
                return new
                {
                    personId = person.PersonId,
                    displayName = person.Person.DisplayName,
                    personState = person.Person.State,
                    participatingMonths = person.Plan?.Months ?? [],
                    goal = new
                    {
                        comparable = scope.GoalMonthsComparable,
                        months = person.Plan is null || !scope.GoalMonthsComparable
                            ? Array.Empty<object>()
                            : PersonCells(person.Plan, targetById, scope.GoalMonths),
                        salesTarget = PerformanceGoals.FormatTarget(person.SalesTarget.Amount),
                        salesTargetState = person.SalesTarget.State,
                        missingSalesMonths = person.SalesTarget.MissingMonths,
                        profitTarget = PerformanceGoals.FormatTarget(person.ProfitTarget.Amount),
                        profitTargetState = person.ProfitTarget.State,
                        missingProfitMonths = person.ProfitTarget.MissingMonths,
                        state = CombineState(person.SalesTarget.State, person.ProfitTarget.State),
                    },
                    actual = ActualPayload(person.Actual, scope.ActualFrom is null),
                    completion = new
                    {
                        sales = new
                        {
                            rate = PerformanceGoals.FormatRate(salesCompletion.Rate),
                            state = salesCompletion.State,
                            actual = PerformanceGoals.FormatMoney(person.Actual?.Sales),
                            target = PerformanceGoals.FormatTarget(person.SalesTarget.Amount),
                        },
                        netProfit = new
                        {
                            rate = PerformanceGoals.FormatRate(profitCompletion.Rate),
                            state = profitCompletion.State,
                            actual = PerformanceGoals.FormatMoney(person.Actual?.NetProfit),
                            target = PerformanceGoals.FormatTarget(person.ProfitTarget.Amount),
                        },
                    },
                };
            }).ToArray();

            var goalPeople = data.Where(person => person.Plan is not null &&
                person.Plan.Months.Intersect(scope.GoalMonths).Any()).ToArray();
            var teamGoalSales = PerformanceGoalTotals.SumKnown(goalPeople.Select(person =>
                (person.PersonId, person.SalesTarget.Amount)));
            var teamGoalProfit = PerformanceGoalTotals.SumKnown(goalPeople.Select(person =>
                (person.PersonId, person.ProfitTarget.Amount)));
            // Team actual/completion is derived only from the per-person results: full amounts stay null while any
            // included person is incomplete, and the labelled known subtotals are the sum of each person's known
            // amount exactly once (null when nobody has one, a real known zero stays 0).
            var teamActual = PerformanceGoalActuals.TeamActual(scope.ActualFrom is not null,
                data.Select(person => person.Actual));
            var teamSalesCompletion = PerformanceGoalTotals.CompletionRate(teamActual.Sales, teamGoalSales.Amount,
                teamActual.State, scope.ComparisonState, scope.GoalMonthsComparable);
            var teamProfitCompletion = PerformanceGoalTotals.CompletionRate(teamActual.NetProfit, teamGoalProfit.Amount,
                teamActual.State, scope.ComparisonState, scope.GoalMonthsComparable);

            // An all-CNY scope needs no exchange rate: an empty published rate book is only a warning when a
            // participating month really carried a foreign-currency fact. A missing rate for such a fact stays unknown.
            string? conversionReason = null;
            if (scope.ActualFrom is not null)
                conversionReason = ConversionReason(actuals is { RequiresRate: true }, book, tracker);
            var conversion = scope.ActualFrom is null
                ? Currency.Block(PerformanceGoals.Currency, PerformanceGoals.Currency, null, null)
                : Currency.Block(PerformanceGoals.Currency, PerformanceGoals.Currency, tracker, conversionReason);

            var warnings = new List<string>();
            if (scope.ComparisonReason is { } comparisonReason) warnings.Add(comparisonReason);
            if (scope.ActualFrom is not null)
            {
                if (conversionReason is { } fxReason) warnings.Add(fxReason);
                if (book is { Conflicts.Count: > 0 })
                    warnings.Add("接口 012 快照中存在同一账户/币种/月份但数值不同的汇率，以下月份按未知处理：" +
                                 string.Join("、", book.Conflicts));

                if (actuals is { Conflicts.Length: > 0 })
                    warnings.Add("同一来源账户与历史负责人在同一月份被多人声明，以下实际值按未知处理：" +
                                 string.Join("、", actuals.Conflicts));
            }
            warnings.Add("实际值按月份与销售表现历史运营负责人读取；未配置历史身份时精确匹配人员姓名，已配置的身份及生效月份优先。同名归属冲突不重复计入，可随销售发布更新。");

            return Results.Ok(new
            {
                scope = new
                {
                    year = scope.Year,
                    quarter = scope.Quarter,
                    month = scope.Month,
                    periodStart = PerformanceGoals.FormatDate(scope.PeriodStart),
                    periodEnd = PerformanceGoals.FormatDate(scope.PeriodEnd),
                    goalMonths = scope.GoalMonths,
                    customRange = scope.CustomFrom is { } customFrom && scope.CustomTo is { } customTo
                        ? new { from = PerformanceGoals.FormatDate(customFrom), to = PerformanceGoals.FormatDate(customTo) }
                        : null,
                    comparisonState = scope.ComparisonState,
                    comparisonReason = scope.ComparisonReason,
                    comparable = scope.GoalMonthsComparable,
                    today = PerformanceGoals.FormatDate(scope.Today),
                    lastElapsedDay = PerformanceGoals.FormatDate(scope.LastElapsedDay),
                },
                actualScope,
                people,
                team = new
                {
                    peopleCount = people.Length,
                    goal = new
                    {
                        salesTarget = PerformanceGoals.FormatTarget(teamGoalSales.Amount),
                        salesTargetState = teamGoalSales.State,
                        incompleteSalesPeople = teamGoalSales.IncompletePeople,
                        profitTarget = PerformanceGoals.FormatTarget(teamGoalProfit.Amount),
                        profitTargetState = teamGoalProfit.State,
                        incompleteProfitPeople = teamGoalProfit.IncompletePeople,
                        state = CombineState(teamGoalSales.State, teamGoalProfit.State),
                    },
                    actual = new
                    {
                        state = teamActual.State,
                        sales = PerformanceGoals.FormatMoney(teamActual.Sales),
                        netProfit = PerformanceGoals.FormatMoney(teamActual.NetProfit),
                        knownSalesSubtotal = PerformanceGoals.FormatMoney(teamActual.KnownSales),
                        knownNetProfitSubtotal = PerformanceGoals.FormatMoney(teamActual.KnownNetProfit),
                        unknownPeople = data.Where(person => person.Actual is { State: "unknown" })
                            .Select(person => person.PersonId).ToArray(),
                        partialPeople = data.Where(person => person.Actual is { State: "partialCoverage" })
                            .Select(person => person.PersonId).ToArray(),
                    },
                    completion = new
                    {
                        sales = new
                        {
                            rate = PerformanceGoals.FormatRate(teamSalesCompletion.Rate),
                            state = teamSalesCompletion.State,
                            actual = PerformanceGoals.FormatMoney(teamActual.Sales),
                            target = PerformanceGoals.FormatTarget(teamGoalSales.Amount),
                        },
                        netProfit = new
                        {
                            rate = PerformanceGoals.FormatRate(teamProfitCompletion.Rate),
                            state = teamProfitCompletion.State,
                            actual = PerformanceGoals.FormatMoney(teamActual.NetProfit),
                            target = PerformanceGoals.FormatTarget(teamGoalProfit.Amount),
                        },
                    },
                },
                currency = conversion,
                warnings = warnings.Distinct(StringComparer.Ordinal).ToArray(),
                notes = new[]
                {
                    PerformanceGoals.ProrationNote,
                    "完成率 = 所选范围内已实现实际值 ÷ 完整目标合计；目标未填写、目标为 0、实际未知或区间不可比时 rate 为 null，state 说明原因。",
                    "负净利润与超过 100% 的完成率原样保留，不做截断。",
                },
            });
        });
    }

    private sealed record DashboardPerson(string PersonId, GoalPersonRow Person, GoalPlanRow? Plan,
        GoalAmountTotal SalesTarget, GoalAmountTotal ProfitTarget, GoalPersonActual? Actual);

    // Per-person actual block. A null actual (no elapsed business day in scope) is reported as notStarted/unknown with
    // null amounts: the endpoint never substitutes zero for a month it could not aggregate.
    private static object ActualPayload(GoalPersonActual? actual, bool notStarted)
    {
        if (actual is null)
            return new
            {
                state = notStarted ? "notStarted" : "unknown",
                months = Array.Empty<object>(),
                sales = (string?)null, netProfit = (string?)null,
                knownSalesSubtotal = (string?)null, knownNetProfitSubtotal = (string?)null,
                unknownMonths = Array.Empty<int>(), partialMonths = Array.Empty<int>(),
                reasons = Array.Empty<string>(),
            };
        return new
        {
            state = actual.State,
            months = actual.Months.Select(money => new
            {
                month = money.Month,
                sales = PerformanceGoals.FormatMoney(money.Sales),
                netProfit = PerformanceGoals.FormatMoney(money.NetProfit),
                state = money.State,
            }).ToArray(),
            sales = PerformanceGoals.FormatMoney(actual.Sales),
            netProfit = PerformanceGoals.FormatMoney(actual.NetProfit),
            knownSalesSubtotal = PerformanceGoals.FormatMoney(actual.KnownSales),
            knownNetProfitSubtotal = PerformanceGoals.FormatMoney(actual.KnownNetProfit),
            unknownMonths = actual.UnknownMonths,
            partialMonths = actual.PartialMonths,
            reasons = actual.Reasons,
        };
    }

    // ------------------------------------------------------------------ audit

    internal static string? NormalizeAuditOperator(string? value) => (value ?? "").Trim(' ') is { Length: > 0 } name ? name : null;

    private static async Task<IResult> Audit(int? year, string? personId, string? action, int? limit, int? offset, string? @operator,
        PerformanceGoalStore store, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        if (year is { } filterYear && !YearValid(filterYear)) return BadRequest("invalidYear", YearDetail());
        var pageSize = limit ?? 50;
        if (pageSize is < 1 or > PerformanceGoals.MaxAuditPageSize)
            return BadRequest("invalidLimit", $"limit 必须在 1 到 {PerformanceGoals.MaxAuditPageSize} 之间。");
        var skip = offset ?? 0;
        if (skip is < 0 or > PerformanceGoals.MaxAuditOffset)
            return BadRequest("invalidOffset", $"offset 必须在 0 到 {PerformanceGoals.MaxAuditOffset} 之间。");
        if (action is not null && !AuditActions.Contains(action, StringComparer.Ordinal))
            return BadRequest("invalidAction", "未知的审计动作：" + action);
        var normalizedPerson = string.IsNullOrWhiteSpace(personId) ? null : personId.Trim();
        return await Guarded(async () =>
        {
            var page = await store.QueryAuditAsync(
                new GoalAuditFilter(year, normalizedPerson, action, pageSize, skip, NormalizeAuditOperator(@operator)), ct);
            var persons = await store.ListPersonsAsync(ct);
            var names = persons.ToDictionary(person => person.PersonId, person => person.DisplayName,
                StringComparer.Ordinal);
            return Results.Ok(new
            {
                rows = page.Rows.Select(row => new
                {
                    auditId = row.AuditId,
                    occurredAt = PerformanceGoalStore.Moment(row.OccurredAt),
                    actor = row.Actor,
                    action = row.Action,
                    year = row.Year,
                    month = row.Month,
                    personId = row.PersonId,
                    personDisplayName = row.PersonId is { } id ? names.GetValueOrDefault(id) : null,
                    relatedPersonId = row.RelatedPersonId,
                    relatedPersonDisplayName = row.RelatedPersonId is { } related ? names.GetValueOrDefault(related) : null,
                    revision = row.Revision,
                    reason = row.Reason,
                    before = ParseJson(row.BeforeJson),
                    after = ParseJson(row.AfterJson),
                }).ToArray(),
                page = pageSize,
                offset = skip,
                hasMore = page.HasMore,
                filters = new { year, personId = normalizedPerson, action },
                actions = AuditActions,
                notes = new[]
                {
                    "审计只追加，不提供修改或删除接口；actor 固定为 local-preview（本机预览没有登录用户）。",
                    "目标的 before/after 只包含被改动的月份金额；转移另存 transferOut/transferIn 两条证据。",
                    "实际金额不在本审计中：已发布事实可独立更新。",
                },
            });
        });
    }

    // ------------------------------------------------------------------ shared helpers

    // Dashboard person filter. An absent, empty or blank/comma-only query value means "every person in the selected
    // period's roster": minimal-API array binding can deliver an empty array for an absent parameter, and the contract
    // says an empty personIds covers the whole scoped roster. A non-empty selection is kept exactly, so an unknown ID is
    // still answered with 400 unknownPerson instead of silently widening the scope.
    public static string[]? NormalizePersonFilter(string[]? values)
    {
        if (values is null) return null;
        var ids = values
            .SelectMany(value => value.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            .Distinct(StringComparer.Ordinal).ToArray();
        return ids.Length == 0 ? null : ids;
    }

    // The people the dashboard aggregates: an explicit selection as given, otherwise every person whose roster for the
    // selected year intersects the selected months, oldest person first (stable tie-break by person id). A person with
    // an empty roster for the period is not participating and is never added.
    public static string[] ResolvePersonScope(string[]? requested,
        IEnumerable<(string PersonId, int[] Months, DateTimeOffset CreatedAt)> roster, IReadOnlyCollection<int> rangeMonths) =>
        requested is { Length: > 0 }
            ? requested
            : roster.Where(entry => entry.Months.Intersect(rangeMonths).Any())
                .OrderBy(entry => entry.CreatedAt).ThenBy(entry => entry.PersonId, StringComparer.Ordinal)
                .Select(entry => entry.PersonId).Distinct(StringComparer.Ordinal).ToArray();

    // The conversion reason of this module. An empty published rate book is only a problem when a participating month
    // really needed a rate: an all-native-CNY scope with no rate rows is complete and reports no warning. A missing rate
    // for a foreign-currency fact keeps that month unknown (the fact aggregation already returns unknown).
    public static string? ConversionReason(bool requiresRate, RateBook? book, ConversionTracker tracker) =>
        Currency.Unconverted(PerformanceGoals.Currency, tracker, !requiresRate || book is { Count: > 0 });

    private static object PersonDto(GoalPersonRow person, IReadOnlyList<GoalIdentityRow> identities) => new
    {
        personId = person.PersonId,
        displayName = person.DisplayName,
        state = person.State,
        revision = person.Revision,
        sourceIdentities = identities.Where(identity => identity.PersonId == person.PersonId)
            .Select(IdentityDto).ToArray(),
        createdAt = PerformanceGoalStore.Moment(person.CreatedAt),
        updatedAt = PerformanceGoalStore.Moment(person.UpdatedAt),
    };

    private static object IdentityDto(GoalIdentityRow identity) => new
    {
        mappingId = identity.MappingId,
        sourceAccount = identity.SourceAccount,
        ownerName = identity.OwnerName,
        fromMonth = PerformanceGoals.FormatMonth(identity.FromMonth),
        toMonth = identity.ToMonth is { } to ? PerformanceGoals.FormatMonth(to) : null,
    };

    private static object Limits() => new
    {
        maxPeoplePerWrite = PerformanceGoals.MaxPeoplePerWrite,
        maxMonthsPerPerson = PerformanceGoals.AllMonths.Length,
        maxReasonLength = PerformanceGoals.MaxReasonLength,
        maxAuditPageSize = PerformanceGoals.MaxAuditPageSize,
        maxAuditOffset = PerformanceGoals.MaxAuditOffset,
        maxSourceIdentities = PerformanceGoals.MaxSourceIdentities,
        maxDisplayNameLength = PerformanceGoals.MaxDisplayNameLength,
        maxIdentityTextLength = PerformanceGoals.MaxIdentityTextLength,
        maxAmount = PerformanceGoals.MaxAmount.ToString(System.Globalization.CultureInfo.InvariantCulture),
        amountScale = PerformanceGoals.MaxAmountScale,
        maxRangeDays = PerformanceGoals.MaxRangeDays,
        yearRange = new { from = PerformanceGoals.MinYear, to = PerformanceGoals.MaxYear },
    };

    private static string CombineState(string first, string second) =>
        first == "complete" && second == "complete" ? "complete"
        : first == "notSelected" && second == "notSelected" ? "notSelected"
        : "incomplete";

    private static bool YearValid(int year) => year is >= PerformanceGoals.MinYear and <= PerformanceGoals.MaxYear;

    private static string YearDetail() =>
        $"年份必须在 {PerformanceGoals.MinYear} 到 {PerformanceGoals.MaxYear} 之间。";

    private static object? ParseJson(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return null;
        try { return JsonSerializer.Deserialize<JsonElement>(text); }
        catch (JsonException) { return null; }
    }

    private sealed record QuarterWindow(PerformancePeriodDto Period, DateOnly? From, DateOnly? To, int[] Months);

    private static QuarterWindow? ResolveQuarterWindow(string? mode, int year, int? quarter, int? month, DateOnly today,
        out GoalError? error) => TryPeriod(mode, year, quarter, month, today, out var period, out var start, out var end,
        out var from, out var to, out error) ? new(period, from, to,
            Enumerable.Range(start.Month, end.Month - start.Month + 1).ToArray()) : null;

    private static GoalError? StrictKeys(IQueryCollection query, params string[] allowed)
    {
        foreach (var pair in query)
        {
            if (!allowed.Contains(pair.Key, StringComparer.Ordinal))
                return GoalError.BadRequest("unknownQueryParameter", $"未知查询参数：{pair.Key}。");
            if (pair.Value.Count != 1)
                return GoalError.BadRequest("duplicateQueryParameter", $"查询参数 {pair.Key} 只能传一次。");
        }
        return null;
    }

    private static bool QueryInt(IQueryCollection query, string key, out int? number)
    {
        number = null;
        if (!query.TryGetValue(key, out var text)) return true;
        if (!int.TryParse(text[0], NumberStyles.None, CultureInfo.InvariantCulture, out var value)) return false;
        number = value;
        return true;
    }

    private static QuarterWindow? ReadQuarterWindow(IQueryCollection query, DateOnly today, out GoalError? error)
    {
        if (!QueryInt(query, "year", out var year) || year is null)
            error = GoalError.BadRequest("invalidYear", YearDetail());
        else if (!QueryInt(query, "quarter", out var quarter))
            error = GoalError.BadRequest("invalidQuarter", "季度必须在 1 到 4 之间。");
        else if (!QueryInt(query, "month", out var month))
            error = GoalError.BadRequest("invalidMonth", "月份必须在 1 到 12 之间。");
        else return ResolveQuarterWindow(query["mode"].FirstOrDefault(), year.Value, quarter, month, today, out error);
        return null;
    }

    internal sealed record QuarterTargetCell(string Operator, int Month, decimal? Sales, decimal? Profit,
        bool SalesConflict, bool ProfitConflict, bool SheetConflict);

    internal sealed class QuarterTargets
    {
        public Dictionary<string, GoalPersonRow> People { get; }
        public Dictionary<string, GoalPlanRow> Plans { get; }
        public string[] PlannedNames { get; }
        public QuarterTargetCell[] Cells { get; }

        public QuarterTargets(IEnumerable<GoalPersonRow> people, IEnumerable<GoalPlanRow> plans, IEnumerable<GoalTargetRow> targets)
        {
            var byId = people.Where(p => p.DisplayName != UnassignedOperator).ToDictionary(p => p.PersonId);
            People = byId.Values.GroupBy(p => p.DisplayName, StringComparer.Ordinal)
                .ToDictionary(g => g.Key, PerformanceGoalStore.Canonical, StringComparer.Ordinal);
            Plans = plans.ToDictionary(p => p.PersonId);
            var active = targets.Where(t => t.State == "active").ToDictionary(t => (t.PersonId, t.Month));
            PlannedNames = Plans.Values.Where(p => p.Months.Length > 0).Select(p => p.PersonId)
                .Concat(active.Keys.Select(k => k.PersonId)).Where(byId.ContainsKey).Select(id => byId[id].DisplayName)
                .Distinct(StringComparer.Ordinal).ToArray();
            Cells = Plans.Values.Where(p => byId.ContainsKey(p.PersonId))
                .SelectMany(p => p.Months.Distinct().Select(m => (byId[p.PersonId].DisplayName, Month: m,
                    Target: active.GetValueOrDefault((p.PersonId, m)))))
                .GroupBy(c => (c.DisplayName, c.Month)).Select(g =>
                {
                    var sales = g.Where(c => c.Target?.SalesTarget is not null).Select(c => c.Target!.SalesTarget).ToArray();
                    var profit = g.Where(c => c.Target?.ProfitTarget is not null).Select(c => c.Target!.ProfitTarget).ToArray();
                    return new QuarterTargetCell(g.Key.DisplayName, g.Key.Month, sales.Length == 1 ? sales[0] : null,
                        profit.Length == 1 ? profit[0] : null, sales.Length > 1, profit.Length > 1,
                        g.Count(c => c.Target is { } t && (t.SalesTarget is not null || t.ProfitTarget is not null)) > 1);
                }).ToArray();
        }

        // names limits the summary to the members of the effective roster the caller resolved; null keeps every stored
        // name, which is what a caller with no roster context still gets.
        public IEnumerable<string> Warnings(IEnumerable<int> months, string? name = null, bool sheet = false,
            IReadOnlySet<string>? names = null) =>
            ConflictWarnings(Cells.Where(c => (name is null || c.Operator == name) && months.Contains(c.Month)
                && (names is null || names.Contains(c.Operator))), sheet);

        // The same one-line-per-name conflict summary, over cells the caller already filtered to their own month and the
        // roster that month reports with, so an excluded name never raises a warning about a month it does not count in.
        public static IEnumerable<string> ConflictWarnings(IEnumerable<QuarterTargetCell> cells, bool sheet = false) => cells
            .Where(c => sheet ? c.SheetConflict : c.SalesConflict || c.ProfitConflict)
            .GroupBy(c => c.Operator, StringComparer.Ordinal)
            .OrderBy(g => g.Key, StringComparer.Ordinal)
            .Select(g => $"负责人「{g.Key}」在 {string.Join("、", g.Select(c => c.Month).Order())} 月存在同名目标冲突。");
    }

    // The calendar quarters one period covers, in chronological order: a month and a quarter name one, a year names four.
    private static (int Year, int Quarter)[] IncludedQuarters(PerformancePeriodDto period) =>
        period.Quarter is { } quarter
            ? [(period.Year, quarter)]
            : [(period.Year, 1), (period.Year, 2), (period.Year, 3), (period.Year, 4)];

    private sealed record ResolvedRoster((int Year, int Quarter) Quarter, QuarterRosterEffective Effective,
        HashSet<string> Active);

    // Resolve every requested quarter against one stored snapshot of roster sources, so the roster arrays, the fact
    // buckets and the eligible target cells of a request all describe the same membership.
    private static ResolvedRoster[] ResolveRosters(IEnumerable<(int Year, int Quarter)> quarters, GoalQuarterSnapshot snapshot) =>
        quarters.Select(quarter =>
        {
            var effective = ResolveQuarterRoster(quarter.Year, quarter.Quarter, snapshot.Rosters, snapshot.Seeds);
            return new ResolvedRoster(quarter, effective, effective.Active.ToHashSet(StringComparer.Ordinal));
        }).ToArray();

    private static PerformanceCurrentListingRead.QuarterScopes RosterScopes(IEnumerable<ResolvedRoster> rosters) =>
        new(rosters.Select(roster => (roster.Quarter.Year, roster.Quarter.Quarter, roster.Effective.Active)));

    private static QuarterRosterDto[] RosterDtos(IEnumerable<ResolvedRoster> rosters,
        IReadOnlyDictionary<string, int> listingCounts, IEnumerable<QuarterRosterSeedEntry> seeds) =>
        rosters.Select(roster => ClassifyQuarterRoster(roster.Effective, listingCounts, seeds)).ToArray();

    // Current raw listings per owner, whatever quarter bucket they land in: the drawer and the sheet explain an excluded
    // name through these links. The reserved unassigned bucket is not a roster name and stays out.
    private static Dictionary<string, int> ListingCounts(PerformanceCurrentListingRead.Data data) => data.Listings
        .Select(listing => listing.Owner ?? UnassignedOperator)
        .Where(owner => owner != UnassignedOperator)
        .GroupBy(owner => owner, StringComparer.Ordinal)
        .ToDictionary(group => group.Key, group => group.Count(), StringComparer.Ordinal);

    // Target cells that count: the roster of the cell's own month must hold the operator, so a cell of an excluded name
    // contributes neither to a total nor to a conflict warning.
    private static IEnumerable<QuarterTargetCell> EligibleCells(IEnumerable<QuarterTargetCell> cells,
        IReadOnlyDictionary<(int Year, int Quarter), HashSet<string>> active, int year) =>
        cells.Where(cell => active.TryGetValue((year, PerformanceGoals.QuarterOf(cell.Month)), out var names)
            && names.Contains(cell.Operator));

    private static string OperatorDisplay(string name) => name == UnassignedOperator ? UnassignedDisplayName : name;

    private static string ActualState(PerformanceCurrentListingRead.Actual actual) =>
        actual.Sales.State == actual.Profit.State ? actual.Sales.State : "partialCoverage";

    private static PerformanceTotalsDto QuarterTotals(PerformancePeriodDto period, PerformanceCurrentListingRead.Actual actual,
        IEnumerable<QuarterTargetCell> targets)
    {
        var cells = targets.ToArray();
        var sales = TargetSum(cells.Select(c => c.Sales), cells.Any(c => c.SalesConflict));
        var profit = TargetSum(cells.Select(c => c.Profit), cells.Any(c => c.ProfitConflict));
        return Totals(Metric(sales.Amount, sales.State, actual.Sales.Full, actual.Sales.Known, actual.Sales.State, period),
            Metric(profit.Amount, profit.State, actual.Profit.Full, actual.Profit.Known, actual.Profit.State, period),
            actual.Sales.Full, actual.Profit.Full, ActualState(actual), sales.Amount, sales.State, profit.Amount, profit.State);
    }

    private static async Task<IResult> QuarterContext(HttpRequest request, PerformanceGoalStore store, CancellationToken ct)
    {
        if (StrictKeys(request.Query) is { } error) return Bad(error);
        if (!store.Available) return Unavailable(store);
        var today = PerformanceGoals.BusinessDate(DateTimeOffset.UtcNow);
        return await Guarded(async () =>
        {
            // A membership-only save creates no annual plan row, so the saved roster years have to offer that year too.
            var available = (await store.ListPlanYearsAsync(ct)).Select(row => row.Year)
                .Concat(await store.ListRosterYearsAsync(ct)).Append(today.Year)
                .Distinct().OrderDescending().ToArray();
            return Results.Ok(new PerformanceContextDto("CNY", PerformanceGoals.BusinessTimeZone,
                PerformanceGoals.FormatDate(today), PerformanceGoals.FormatDate(PerformanceGoals.LastElapsedDay(today)),
                today.Year, PerformanceGoals.QuarterOf(today.Month), today.Month, PerformanceGoals.MinYear,
                PerformanceGoals.MaxYear, available));
        });
    }

    private static async Task<IResult> QuarterOverview(HttpRequest request, PerformanceGoalStore store, WorkbenchDbContext db, CancellationToken ct)
    {
        if (StrictKeys(request.Query, "mode", "year", "quarter", "month") is { } keys) return Bad(keys);
        var today = PerformanceGoals.BusinessDate(DateTimeOffset.UtcNow);
        if (ReadQuarterWindow(request.Query, today, out var error) is not { } week) return Bad(error!);
        if (!store.Available) return Unavailable(store);
        return await QuarterRead(async () =>
        {
            var snapshot = await store.ReadQuarterSnapshotAsync(week.Period.Year, ct);
            var targets = new QuarterTargets(snapshot.People, snapshot.Plans, snapshot.Targets);
            var quarters = IncludedQuarters(week.Period);
            var rosters = ResolveRosters(quarters, snapshot);
            var active = rosters.ToDictionary(roster => roster.Quarter, roster => roster.Active);
            var data = await PerformanceCurrentListingRead.Load(db, week.From, week.To, ct, scopes: RosterScopes(rosters));
            var cells = EligibleCells(targets.Cells.Where(cell => week.Months.Contains(cell.Month)), active, week.Period.Year)
                .ToArray();
            var warnings = data.Warnings.Concat(QuarterTargets.ConflictWarnings(cells)).ToHashSet(StringComparer.Ordinal);
            var window = new PerformanceCurrentListingRead.Window(data, week.From, week.To);
            var facts = data.Facts.ToLookup(f => f.Operator, StringComparer.Ordinal);
            // The team figure is one aggregation over the facts themselves, never a sum of the member buckets.
            var team = QuarterTotals(week.Period, window.Aggregate(data.Facts, warnings), cells);
            var months = week.Months.Select(m =>
            {
                var month = ResolveQuarterWindow("month", week.Period.Year, null, m, today, out _)!;
                var actual = new PerformanceCurrentListingRead.Window(data, month.From, month.To).Aggregate(data.Facts, warnings);
                var totals = QuarterTotals(month.Period, actual, cells.Where(cell => cell.Month == m));
                return new PerformanceMonthBreakdownDto(m, totals.Sales, totals.Profit);
            }).ToArray();
            var names = rosters.SelectMany(roster => roster.Effective.Active).Distinct(StringComparer.Ordinal)
                .Order(StringComparer.Ordinal).ToArray();
            var operators = (data.HasUnassigned ? names.Append(UnassignedOperator) : names).Select(name =>
                new PerformanceOperatorDto(name, OperatorDisplay(name), targets.People.GetValueOrDefault(name)?.PersonId,
                    name == UnassignedOperator, data.ListingCount(name, quarters),
                    QuarterTotals(week.Period, window.Aggregate(facts[name], warnings),
                        cells.Where(cell => cell.Operator == name)))).ToArray();
            return Results.Ok(new PerformanceOverviewDto("CNY", week.Period, team, data.TeamListingCount(quarters),
                RosterDtos(rosters, ListingCounts(data), snapshot.Seeds), months, operators, [.. warnings]));
        });
    }

    private static async Task<IResult> QuarterListings(HttpRequest request, PerformanceGoalStore store, WorkbenchDbContext db, CancellationToken ct)
    {
        var query = request.Query;
        if (StrictKeys(query, "mode", "year", "quarter", "month", "operator", "limit", "offset") is { } keys) return Bad(keys);
        if (ReadQuarterWindow(query, PerformanceGoals.BusinessDate(DateTimeOffset.UtcNow), out var error) is not { } period) return Bad(error!);
        if (!QueryInt(query, "limit", out var limit) || limit is < 1 or > MaxListingPageSize)
            return BadRequest("invalidLimit", $"limit 必须在 1 到 {MaxListingPageSize} 之间。");
        if (!QueryInt(query, "offset", out var offset) || offset is < 0 or > MaxListingOffset)
            return BadRequest("invalidOffset", $"offset 必须在 0 到 {MaxListingOffset} 之间。");
        var raw = query["operator"].FirstOrDefault();
        var name = UnassignedOperator;
        if (raw != UnassignedOperator && !TryOperator(raw, out name)) return BadRequest("invalidOperator", "请提供有效的负责人名称。");
        if (!store.Available) return Unavailable(store);
        return await QuarterRead(async () =>
        {
            var snapshot = await store.ReadQuarterSnapshotAsync(period.Period.Year, ct);
            var targets = new QuarterTargets(snapshot.People, snapshot.Plans, snapshot.Targets);
            var quarters = IncludedQuarters(period.Period);
            var rosters = ResolveRosters(quarters, snapshot);
            var active = rosters.ToDictionary(roster => roster.Quarter, roster => roster.Active);
            // A named operator outside every requested quarter is not found; a member with no listings is an empty
            // drill-down, and the synthetic bucket is always valid.
            if (name != UnassignedOperator && !active.Values.Any(names => names.Contains(name)))
                return NotFoundResult(new PerformanceGoalNotFoundException("operatorNotFound", "负责人不存在。"));
            var data = await PerformanceCurrentListingRead.Load(db, period.From, period.To, ct, scopes: RosterScopes(rosters));
            var window = new PerformanceCurrentListingRead.Window(data, period.From, period.To);
            var cells = EligibleCells(targets.Cells.Where(cell => cell.Operator == name && period.Months.Contains(cell.Month)),
                active, period.Period.Year).ToArray();
            var warnings = data.Warnings.Concat(QuarterTargets.ConflictWarnings(cells)).ToHashSet(StringComparer.Ordinal);
            var totals = QuarterTotals(period.Period,
                window.Aggregate(data.Facts.Where(f => f.Operator == name), warnings), cells);
            var rows = PerformanceCurrentListingRead.ListingRows(data, window, name, warnings);
            var take = limit ?? DefaultListingPageSize;
            var skip = offset ?? 0;
            return Results.Ok(new PerformanceOperatorListingsDto("CNY", period.Period, name, OperatorDisplay(name),
                data.ListingCount(name, quarters), totals, rows.Skip(skip).Take(take).ToArray(), take, skip, rows.Length,
                [.. warnings]));
        });
    }

    private static async Task<IResult> QuarterSheet(HttpRequest request, PerformanceGoalStore store, WorkbenchDbContext db, CancellationToken ct)
    {
        var query = request.Query;
        if (StrictKeys(query, "year", "quarter") is { } keys) return Bad(keys);
        if (!QueryInt(query, "year", out var inputYear) || inputYear is not { } year || !YearValid(year)) return BadRequest("invalidYear", YearDetail());
        if (!QueryInt(query, "quarter", out var inputQuarter) || inputQuarter is not (>= 1 and <= 4))
            return BadRequest("invalidQuarter", "季度必须在 1 到 4 之间。");
        var quarter = inputQuarter.Value;
        if (!store.Available) return Unavailable(store);
        var today = PerformanceGoals.BusinessDate(DateTimeOffset.UtcNow);
        var (prevYear, prevQuarter) = PreviousQuarter(year, quarter);
        var previous = ResolveQuarterWindow("quarter", prevYear, prevQuarter, null, today, out _);
        return await QuarterRead(async () =>
        {
            var snapshot = await store.ReadQuarterSnapshotAsync(year, ct);
            var targets = new QuarterTargets(snapshot.People, snapshot.Plans, snapshot.Targets);
            // The selected quarter and its preceding quarter are read together, so a previous-quarter reference is always
            // measured under that previous quarter's own roster.
            var rosters = ResolveRosters([(year, quarter), (prevYear, prevQuarter)], snapshot);
            var data = await PerformanceCurrentListingRead.Load(db, previous?.From, previous?.To, ct, scopes: RosterScopes(rosters));
            var months = PerformanceGoals.MonthsOfQuarter(quarter);
            var effective = rosters.First(entry => entry.Quarter == (year, quarter)).Effective;
            var active = effective.Active.ToHashSet(StringComparer.Ordinal);
            // Only the active membership raises a conflict warning here; a removed or candidate name keeps its conflicted
            // cell in availableRows but stays out of the summary.
            var warnings = data.Warnings.Concat(targets.Warnings(months, sheet: true, names: active))
                .ToHashSet(StringComparer.Ordinal);
            var window = new PerformanceCurrentListingRead.Window(data, previous?.From, previous?.To);
            var cells = targets.Cells.ToDictionary(c => (c.Operator, c.Month));
            var facts = data.Facts.ToLookup(f => f.Operator, StringComparer.Ordinal);
            var roster = ClassifyQuarterRoster(effective, ListingCounts(data), snapshot.Seeds);
            PerformanceSheetRowDto Row(string name)
            {
                var personId = targets.People.GetValueOrDefault(name)?.PersonId;
                var revision = personId is null ? 0 : targets.Plans.GetValueOrDefault(personId)?.Revision ?? 0;
                var actual = window.Aggregate(facts[name], warnings, owner: name);
                return new PerformanceSheetRowDto(name, personId, revision.ToString(CultureInfo.InvariantCulture),
                    data.ListingCount(name),
                    new(prevYear, prevQuarter, DecimalText(actual.Sales.Full), DecimalText(actual.Profit.Full),
                        DecimalText(actual.Sales.Known), DecimalText(actual.Profit.Known),
                        RateText(actual.Sales.Full is > 0 && actual.Profit.Full is not null ? actual.Profit.Full / actual.Sales.Full : null),
                        previous is null ? "unknown" : ActualState(actual)), months.Select(m =>
                        {
                            var c = cells.GetValueOrDefault((name, m));
                            return new PerformanceCellDto(m, TargetText(c?.Sales), TargetText(c?.Profit), c?.SheetConflict == true);
                        }).ToArray());
            }
            // Rows are the active membership only; every other name that still carries a plan or a target stays available
            // for an exact typed-name re-entry with its original revision and cells.
            var rows = effective.Active.Select(Row).ToArray();
            var available = effective.Removed.Concat(roster.Candidates.Select(candidate => candidate.Operator))
                .Concat(targets.PlannedNames.Where(name => months.Any(month => cells.ContainsKey((name, month)))))
                .Where(name => !active.Contains(name))
                .Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal).Select(Row).ToArray();
            return Results.Ok(new PerformanceSheetDto(year, quarter, prevYear, prevQuarter, "CNY", months, roster, rows,
                available, [.. warnings]));
        });
    }

    public static GoalError? ParseQuarterSheet(JsonElement body, int year, int quarter, out string reason,
        out QuarterSheetRowWrite[] rows, out QuarterRosterDelta? roster)
    {
        reason = "";
        rows = [];
        roster = null;
        static bool Shape(JsonElement element, params string[] keys)
        {
            if (element.ValueKind != JsonValueKind.Object) return false;
            var seen = new HashSet<string>(StringComparer.Ordinal);
            return element.EnumerateObject().All(p => keys.Contains(p.Name, StringComparer.Ordinal) && seen.Add(p.Name));
        }
        static string? Text(JsonElement element, string key) => element.TryGetProperty(key, out var node) && node.ValueKind == JsonValueKind.String
            ? node.GetString() : null;
        static bool NameList(JsonElement element, string key, out string[] names)
        {
            names = [];
            if (!element.TryGetProperty(key, out var node) || node.ValueKind != JsonValueKind.Array) return false;
            var values = new List<string>();
            foreach (var item in node.EnumerateArray())
            {
                if (item.ValueKind != JsonValueKind.String) return false;
                values.Add(item.GetString() ?? "");
            }

            names = [.. values];
            return true;
        }
        if (!Shape(body, "note", "rows", "roster") || !body.TryGetProperty("rows", out var list)
            || list.ValueKind != JsonValueKind.Array)
            return GoalError.BadRequest("invalidBody", "请提交仅包含 note、rows 和 roster 的目标表对象。");
        if (body.TryGetProperty("note", out var note) && note.ValueKind is not (JsonValueKind.String or JsonValueKind.Null)
            || !TryNote(Text(body, "note"), year, quarter, out reason))
            return GoalError.BadRequest("invalidNote", "备注必须为有效文本且不能超长。");
        if (body.TryGetProperty("roster", out var rosterNode))
        {
            if (!Shape(rosterNode, "rosterRevision", "add", "remove")
                || Text(rosterNode, "rosterRevision") is not { Length: > 0 } token
                || !NameList(rosterNode, "add", out var add) || !NameList(rosterNode, "remove", out var remove))
                return GoalError.BadRequest("invalidRoster", "名单必须包含非空的 rosterRevision 以及 add、remove 名称数组。");
            roster = new QuarterRosterDelta(token, add, remove);
        }
        if (list.GetArrayLength() > PerformanceGoals.MaxPeoplePerWrite || (roster is null && list.GetArrayLength() < 1))
            return GoalError.BadRequest("invalidRows",
                $"每次最多提交 {PerformanceGoals.MaxPeoplePerWrite} 名负责人；只改名单时目标行可以为空。");
        var names = new HashSet<string>(StringComparer.Ordinal);
        var allowed = PerformanceGoals.MonthsOfQuarter(quarter);
        var writes = new List<QuarterSheetRowWrite>();
        foreach (var row in list.EnumerateArray())
        {
            if (!Shape(row, "operator", "planRevision", "months")) return GoalError.BadRequest("invalidRow", "目标行字段无效。");
            if (!TryOperator(Text(row, "operator"), out var name)) return GoalError.BadRequest("invalidOperator", "请提供有效的负责人名称。");
            if (!names.Add(name)) return GoalError.BadRequest("duplicateOperator", $"负责人「{name}」重复提交。");
            if (!TryRevision(Text(row, "planRevision"), out var revision)) return GoalError.BadRequest("invalidRevision", "目标版本必须为非负整数字符串。");
            if (!row.TryGetProperty("months", out var months) || months.ValueKind != JsonValueKind.Array || months.GetArrayLength() is < 1 or > 3)
                return GoalError.BadRequest("invalidMonths", "每行必须提交本季度的 1 到 3 个月份。");
            var cells = new List<GoalTargetCell>();
            foreach (var cell in months.EnumerateArray())
            {
                if (!Shape(cell, "month", "salesTarget", "profitTarget")) return GoalError.BadRequest("invalidCell", "月份目标字段无效。");
                if (!cell.TryGetProperty("month", out var m) || m.ValueKind != JsonValueKind.Number || !m.TryGetInt32(out var month)
                    || !allowed.Contains(month)) return GoalError.BadRequest("invalidMonth", "月份必须属于所选季度。");
                if (cells.Any(c => c.Month == month)) return GoalError.BadRequest("duplicateMonth", "同一负责人不得重复提交同一月份。");
                if (!cell.TryGetProperty("salesTarget", out var s) || !TryTarget(s, out var sales)
                    || !cell.TryGetProperty("profitTarget", out var p) || !TryTarget(p, out var profit))
                    return GoalError.BadRequest("invalidTarget", "金额必须为有效的非负十进制字符串，清空请显式传 null。");
                cells.Add(new(month, sales, profit));
            }
            writes.Add(new(name, revision, cells));
        }
        rows = [.. writes];
        return null;
    }

    private static async Task<IResult> SaveQuarterSheet(int year, int quarter, HttpRequest request, PerformanceGoalStore store, CancellationToken ct)
    {
        if (StrictKeys(request.Query) is { } keys) return Bad(keys);
        if (!YearValid(year)) return BadRequest("invalidYear", YearDetail());
        if (quarter is < 1 or > 4) return BadRequest("invalidQuarter", "季度必须在 1 到 4 之间。");
        try
        {
            using var json = await JsonDocument.ParseAsync(request.Body, cancellationToken: ct);
            if (ParseQuarterSheet(json.RootElement, year, quarter, out var reason, out var rows, out var roster) is { } error)
                return Bad(error);
            if (!store.Available) return Unavailable(store);
            return await Guarded(async () => Results.Ok(
                await store.SaveQuarterSheetAsync(year, quarter, reason, roster, rows, ct)));
        }
        catch (JsonException) { return BadRequest("invalidBody", "目标表必须是有效 JSON。"); }
    }

    private static async Task<IResult> QuarterRead(Func<Task<IResult>> action)
    {
        try { return await Guarded(action); }
        catch (NpgsqlException) { return Unavailable("无法读取当前链接或销售覆盖，请稍后重试。"); }
        catch (TimeoutException) { return Unavailable("读取当前链接或销售覆盖超时，请稍后重试。"); }
    }

    private static async Task<IResult> Guarded(Func<Task<IResult>> action)
    {
        try { return await action(); }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
        catch (PerformanceGoalConflictException ex) { return Conflict(ex); }
        catch (PerformanceGoalValidationException ex) { return BadRequest(ex.Code, ex.Message); }
        catch (PerformanceGoalNotFoundException ex) { return NotFoundResult(ex); }
    }

    private static IResult Bad(GoalError error) =>
        Results.Json(new { title = error.Code, detail = error.Detail }, statusCode: error.Status);

    private static IResult BadRequest(string code, string detail) =>
        Results.Json(new { title = code, detail }, statusCode: StatusCodes.Status400BadRequest);

    private static IResult NotFoundResult(PerformanceGoalNotFoundException ex) =>
        Results.Json(new { title = ex.Code, detail = ex.Message }, statusCode: StatusCodes.Status404NotFound);

    private static IResult Conflict(PerformanceGoalConflictException ex) =>
        Results.Json(new
        {
            blockCode = ex.Code, title = ex.Code, unavailableReason = ex.Message, detail = ex.Message,
            context = ex.Context,
        }, statusCode: StatusCodes.Status409Conflict);

    private static IResult Unavailable(PerformanceGoalStore store) => Unavailable(store.Problem ?? "性能目标数据层不可用。");

    private static IResult Unavailable(string reason) =>
        Results.Json(new { title = "performanceGoalsUnavailable", unavailableReason = reason, detail = reason },
            statusCode: StatusCodes.Status503ServiceUnavailable);
}
