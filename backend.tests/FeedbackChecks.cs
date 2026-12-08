using Yfn.Workbench.Api.Infrastructure;
using Yfn.Workbench.Api.Modules;
using static Yfn.Workbench.Api.Modules.CollectionHealthQueries;
using static Yfn.Workbench.Api.Modules.UsageMonthlySummary;

namespace Yfn.Workbench.Checks;

// Offline checks for the approved B2 / B3 / B4 backend scope. No database, no provider, no scheduler, no Qinglong and
// no model call: every fact is synthetic and only the pure builders plus the built SQL text are exercised. Passing
// these checks does NOT prove a live ledger read, a live publication view, a live attempt table or an upstream JEV
// response.
public static class FeedbackChecks
{
    private static Dictionary<string, object?> Row(params (string Field, object? Value)[] values)
    {
        var row = new Dictionary<string, object?>(StringComparer.Ordinal);
        foreach (var (field, value) in values) row[field] = value;
        return row;
    }

    public static void Run(Action<bool, string> assert)
    {
        // ---------------------------------------------------------------- B2: month summary builder
        var businessDate = new DateOnly(2026, 3, 1);
        var now = new DateTimeOffset(2026, 3, 1, 16, 30, 0, TimeSpan.Zero);
        var rows = new List<MonthlyUsageRecord>
        {
            new("xydc", "credits", 3, 2, 1, 1, "123.4500", "10.0000", 0, 0,
                new DateTimeOffset(2026, 3, 1, 9, 0, 0, TimeSpan.Zero)),
            new("sellersprite", "request", 2, 2, 0, 0, null, "2.0000", 0, 0,
                new DateTimeOffset(2026, 3, 1, 10, 0, 0, TimeSpan.Zero)),
        };
        var summary = Build(new DateOnly(2026, 3, 1), businessDate, rows, now);
        assert(summary.From == "2026-03-01" && summary.To == "2026-03-01" && summary.BusinessDate == "2026-03-01" &&
               summary.BusinessTimeZone == "Asia/Shanghai",
            "The summary month starts on the first day of the current Shanghai month and ends today");
        assert(summary.AsOf == "2026-03-01T18:00:00+08:00",
            "asOf is the latest ledger write in +08:00, not a fabricated balance");
        assert(summary.Providers.Length == 3 &&
               summary.Providers[0].ProviderId == "xydc" && summary.Providers[0].Name == "西柚" &&
               summary.Providers[1].ProviderId == "sellersprite" && summary.Providers[1].Name == "卖家精灵" &&
               summary.Providers[2].ProviderId == "sorftime-legacy" && summary.Providers[2].Name == "Sorftime",
            "Exactly the three catalogue providers are always present, in catalogue order");
        var credit = summary.Providers[0].Units[0];
        assert(summary.Providers[0].Attempts == 3 && summary.Providers[0].SentRequests == 2 &&
               summary.Providers[0].FailedSends == 1 && summary.Providers[0].NotSentAttempts == 1,
            "Provider counters use the ledger attempt/outcome grain");
        assert(credit.Unit == "credits" && credit.UnitLabel == "积分 (Credits)" &&
               credit.ConfirmedQuantity == "123.4500" && credit.EstimatedQuantity == "10.0000" &&
               credit.UnknownAttempts == 0 && credit.NotChargedAttempts == 0,
            "Quantities stay exact decimal strings and unknown/not-charged attempts stay separate counters");
        assert(summary.Providers[1].Units[0].ConfirmedQuantity is null && summary.Providers[1].Units[0].EstimatedQuantity == "2.0000",
            "A charge state without recorded quantity is null, never zero");
        var legacy = summary.Providers[2];
        assert(legacy.Attempts == 0 && legacy.Units.Length == 1 && legacy.Units[0].Unit == "callConsumption" &&
               legacy.Units[0].UnitLabel == "调用消耗" && legacy.Units[0].ConfirmedQuantity is null &&
               legacy.Units[0].EstimatedQuantity is null && legacy.Units[0].UnknownAttempts == 0,
            "An empty ledger shows zero request counters with null quantities and no fabricated usage");
        assert(summary.Providers.All(provider => provider.Units.All(unit => unit.Unit is "credits" or "request" or "callConsumption")),
            "No provider card mixes two native units");
        var empty = Build(new DateOnly(2026, 3, 1), businessDate, [], now);
        assert(empty.AsOf is null && empty.Providers.Length == 3 && empty.Providers.All(provider => provider.Attempts == 0),
            "An entirely empty month has null asOf and three empty cards, not a fake empty success of one provider");
        // The contract enumerates exactly three provider ids; an uncatalogued ledger id must not become a fourth card.
        var foreign = Build(new DateOnly(2026, 3, 1), businessDate,
            [.. rows, new MonthlyUsageRecord("other-source", "request", 1, 1, 0, 0, "1.0000", null, 0, 0, null)], now);
        assert(foreign.Providers.Length == 3 && foreign.Providers.All(provider => provider.ProviderId is
                   "xydc" or "sellersprite" or "sorftime-legacy"),
            "Only the three catalogue providers are ever returned, whatever the ledger contains");
        var twoUnits = Build(new DateOnly(2026, 3, 1), businessDate,
            [.. rows, new MonthlyUsageRecord("xydc", "request", 1, 1, 0, 0, "5.0000", null, 0, 0, null)], now);
        assert(twoUnits.Providers[0].Units.Length == 2 && twoUnits.Providers[0].Units[0].Unit == "credits" &&
               twoUnits.Providers[0].Units[1].Unit == "request" &&
               twoUnits.Providers[0].Units[0].ConfirmedQuantity == "123.4500" &&
               twoUnits.Providers[0].Units[1].ConfirmedQuantity == "5.0000",
            "Two native units of one provider stay separate rows and are never summed together");
        var unknownOnly = Build(new DateOnly(2026, 3, 1), businessDate,
            [new MonthlyUsageRecord("xydc", "credits", 1, 1, 0, 0, null, null, 1, 0, null)], now);
        assert(unknownOnly.Providers[0].Units[0].UnknownAttempts == 1 &&
               unknownOnly.Providers[0].Units[0].ConfirmedQuantity is null &&
               unknownOnly.Providers[0].Units[0].EstimatedQuantity is null,
            "An unknown charge counts as unknown and never becomes a zero or confirmed quantity");

        // ---------------------------------------------------------------- B2: detail SQL must not fan out on notes
        var filter = new UsageFilter("project-1", "DE", "top100", "xydc", "xydc:get_keyword_aba_trends",
            new DateOnly(2026, 3, 1), new DateOnly(2026, 3, 31), "daily");
        var sql = OperationsStore.UsageSql(filter, out var args);
        var facts = sql.IndexOf("facts AS (", StringComparison.Ordinal);
        var notes = sql.IndexOf("note_rows AS (", StringComparison.Ordinal);
        var unnest = sql.IndexOf("unnest(b.notes)", StringComparison.Ordinal);
        assert(facts > 0 && notes > facts && unnest > notes,
            "The detail query aggregates facts first and the row notes in a separate step");
        assert(!sql[facts..notes].Contains("unnest", StringComparison.Ordinal),
            "The fact aggregate never expands the notes array, so counts and quantities cannot be multiplied");
        assert(sql.Contains("count(*) AS attempts", StringComparison.Ordinal) &&
               sql.Contains("sum(b.quantity) AS quantity", StringComparison.Ordinal) &&
               sql.Contains("count(*) FILTER (WHERE b.outcome = 'failed') AS failed_sends", StringComparison.Ordinal),
            "Attempts, quantity and outcome counters are direct ledger aggregates");
        // usage_ledger has no module_key column: the module filter must use the refresh_request expression.
        var scoped = sql[..facts];
        assert(!scoped.Contains("l.module_key", StringComparison.Ordinal),
            "The scoped WHERE never references a non-existent l.module_key column");
        assert(scoped.Contains("coalesce(r.module_key, 'unknown') = @module", StringComparison.Ordinal) &&
               args.Any(pair => pair.Name == "module" && Equals(pair.Value, "top100")),
            "The module filter uses the refresh_request expression and stays parameterized");
        assert(sql.Contains("coalesce(n.notes, '{}') AS notes", StringComparison.Ordinal) &&
               sql.Contains("USING (period_start, period_end, project_id, site_code, module_key, provider_id", StringComparison.Ordinal),
            "Notes are joined back on the exact fact grain, so no row is dropped or split");
        assert(args.Select(pair => pair.Name).SequenceEqual(["from", "to", "projectId", "site", "provider", "interface", "module"]),
            "Every detail filter is still bound as a parameter of the fixed SQL");
        var unfiltered = OperationsStore.UsageSql(filter with { ModuleKey = null }, out var unfilteredArgs);
        assert(!unfiltered.Contains("l.module_key", StringComparison.Ordinal) &&
               unfilteredArgs.All(pair => pair.Name != "module"),
            "Without a module filter no module predicate or parameter is emitted");
        var weekly = OperationsStore.UsageSql(filter with { Granularity = "weekly" }, out _);
        assert(weekly.Contains("date_trunc('week'", StringComparison.Ordinal),
            "Weekly granularity keeps its week bucket expression");

        // ---------------------------------------------------------------- B3: exact Npgsql value shapes
        // Npgsql returns date as DateOnly and timestamptz as DateTime (UTC) or DateTimeOffset; Convert.ToDateTime on a
        // DateOnly used to throw, so both shapes are covered by this fixture.
        var publishedMoment = new DateTime(2026, 3, 9, 23, 30, 0, DateTimeKind.Utc);
        var coverageRows = new List<Dictionary<string, object?>>
        {
            Row(("interface_code", "009"), ("interface_name", "店铺信息"), ("dataset", "shops"),
                ("published_at", publishedMoment), ("business_date", new DateOnly(2026, 3, 9)),
                ("row_count", 12L), ("projected_at", new DateTimeOffset(2026, 3, 9, 23, 35, 0, TimeSpan.Zero)),
                ("projected_rows", 12L), ("warnings", "{}")),
            Row(("interface_code", "020"), ("interface_name", "订单列表"), ("dataset", "api_020"),
                ("published_at", publishedMoment), ("business_date", new DateOnly(2026, 3, 8)),
                ("row_count", 7L), ("projected_at", null), ("projected_rows", null), ("warnings", "{}")),
            Row(("interface_code", "023"), ("interface_name", "退款订单"), ("dataset", "api_023"),
                ("published_at", new DateTimeOffset(2026, 3, 9, 22, 0, 0, TimeSpan.Zero)),
                ("business_date", new DateOnly(2026, 3, 7)), ("row_count", 4L),
                ("projected_at", new DateTimeOffset(2026, 3, 9, 22, 5, 0, TimeSpan.Zero)),
                ("projected_rows", 3L), ("warnings", "{}")),
            Row(("interface_code", "026"), ("interface_name", "推广费用"), ("dataset", "api_026"),
                ("published_at", new DateTimeOffset(2026, 3, 9, 21, 0, 0, TimeSpan.Zero)),
                ("business_date", new DateOnly(2026, 3, 6)), ("row_count", 2L),
                ("projected_at", new DateTimeOffset(2026, 3, 9, 21, 5, 0, TimeSpan.Zero)),
                ("projected_rows", 2L), ("warnings", "[\"row count mismatch\"]")),
        };
        var sourceRows = new SourceRows(coverageRows,
            [Row(("project_id", "p1"), ("site_code", "DE"), ("provider_id", "sellersprite"),
                ("latest_period_to", new DateOnly(2026, 3, 2)), ("week_count", 9L),
                ("updated_at", new DateTime(2026, 3, 9, 20, 0, 0, DateTimeKind.Utc)))],
            [Row(("project_id", "p1"), ("site_code", "DE"), ("provider_id", "sellersprite"),
                ("request_id", "req-top100"), ("business_date", new DateOnly(2026, 3, 9)),
                ("published_at", publishedMoment), ("completeness", "complete"),
                ("product_count", 100L), ("expected_count", 100L))],
            [Row(("project_id", "p1"), ("site_code", "DE"), ("evidence_rows", 30L),
                ("data_through", new DateOnly(2026, 3, 9)),
                ("collected_at", new DateTime(2026, 3, 9, 19, 0, 0, DateTimeKind.Utc)))],
            [Row(("project_id", "p1"), ("site_code", "DE"), ("evidence_rows", 6L),
                ("data_through", new DateOnly(2026, 3, 8)),
                ("collected_at", new DateTimeOffset(2026, 3, 9, 18, 0, 0, TimeSpan.Zero)))]);
        var evidence = EvidenceFrom(sourceRows);
        var shop = evidence.Single(item => item.InterfaceId == "009");
        assert(shop.PublishedAt == new DateTimeOffset(publishedMoment) && shop.DataThrough == new DateOnly(2026, 3, 9) &&
               shop.RowCount == 12 && shop.ProjectionWarnings == 0 && shop.ProjectionMismatch == 0,
            "A DateOnly date and a UTC DateTime timestamp are mapped exactly, without Convert.ToDateTime");
        var unprojected = evidence.Single(item => item.InterfaceId == "020");
        assert(unprojected.ProjectionMismatch == 0 && unprojected.ProjectionWarnings == 0,
            "A dataset without a projection record is not read as a failed collection");
        assert(evidence.Single(item => item.InterfaceId == "023").ProjectionMismatch == 1,
            "A recorded projection row-count mismatch is detected");
        assert(evidence.Single(item => item.InterfaceId == "026").ProjectionWarnings == 1,
            "A recorded projection warning is detected");
        var top100Evidence = evidence.Single(item => item.InterfaceId == "top100_snapshot");
        assert(top100Evidence.Complete == true && top100Evidence.DataThrough == new DateOnly(2026, 3, 9) &&
               top100Evidence.Dataset == "top100",
            "The Top100 completeness flag and its DateOnly business date are mapped exactly");
        assert(evidence.Single(item => item.InterfaceId == "competitor_snapshot_daily").PublishedAt ==
               new DateTimeOffset(2026, 3, 9, 18, 0, 0, TimeSpan.Zero),
            "A DateTimeOffset timestamp is normalised to UTC");
        assert(AsDay(new DateOnly(2026, 3, 9)) == new DateOnly(2026, 3, 9) &&
               AsDay(new DateTime(2026, 3, 9, 23, 0, 0, DateTimeKind.Utc)) == new DateOnly(2026, 3, 9) &&
               AsDay("2026-03-09") is null && AsDay(null) is null &&
               AsMoment(new DateTime(2026, 3, 9, 23, 0, 0, DateTimeKind.Utc)) ==
               new DateTimeOffset(2026, 3, 9, 23, 0, 0, TimeSpan.Zero) && AsMoment(new DateOnly(2026, 3, 9)) is null,
            "The value mapper accepts only the real Npgsql shapes and invents no timestamp for a bare date");

        // ---------------------------------------------------------------- B3: bounded evidence statements
        assert(EvidenceStatements.Length == 5 &&
               EvidenceStatements.All(statement => statement.StartsWith("SELECT ", StringComparison.Ordinal)) &&
               EvidenceStatements.All(statement => statement.Contains(" FROM mart.", StringComparison.Ordinal)) &&
               EvidenceStatements.All(statement => !statement.Contains("ops.", StringComparison.Ordinal) &&
                                                   !statement.Contains("raw.", StringComparison.Ordinal) &&
                                                   !statement.Contains("core.", StringComparison.Ordinal) &&
                                                   !statement.Contains("qinglong", StringComparison.OrdinalIgnoreCase)),
            "Collection health reads only published mart views, never raw/core/ops or the scheduler");
        assert(Top100Sql.Contains("DISTINCT ON (project_id, site_code, provider_id, config_id, rank_kind, category_node_id)",
                   StringComparison.Ordinal) &&
               Top100Sql.Contains("request_id", StringComparison.Ordinal) &&
               Top100Sql.Contains("published_at DESC NULLS LAST, snapshot_id DESC", StringComparison.Ordinal),
            "Top100 selects one row per exact identity AND its request_id, so a snapshot can be linked to one attempt");
        var attemptsSql = OperationsStore.AttemptsSql;
        assert(attemptsSql.StartsWith("SELECT DISTINCT ON (r.project_id, r.site_code, r.module_key)", StringComparison.Ordinal) &&
               attemptsSql.Contains("r.request_id", StringComparison.Ordinal) &&
               attemptsSql.Contains("r.provider_id", StringComparison.Ordinal) &&
               attemptsSql.Contains("FROM ops.refresh_request r", StringComparison.Ordinal) &&
               attemptsSql.Contains("r.state", StringComparison.Ordinal) && attemptsSql.Contains("r.finished_at", StringComparison.Ordinal) &&
               !attemptsSql.Contains("secret", StringComparison.OrdinalIgnoreCase) &&
               !attemptsSql.Contains("credential", StringComparison.OrdinalIgnoreCase) &&
               !attemptsSql.Contains("error_message", StringComparison.OrdinalIgnoreCase) &&
               !attemptsSql.Contains("INSERT", StringComparison.OrdinalIgnoreCase) &&
               !attemptsSql.Contains("UPDATE ", StringComparison.OrdinalIgnoreCase) &&
               !attemptsSql.Contains("DELETE", StringComparison.OrdinalIgnoreCase),
            "Attempt metadata is one read-only SELECT keyed by project+site+module, with no credential or write");

        // ---------------------------------------------------------------- B3: published mapping keeps the scope
        assert(evidence.Where(item => item.Source == "mcp").All(item => item.ProjectId == "p1" && item.SiteCode == "DE") &&
               evidence.Single(item => item.InterfaceId == "top100_snapshot").RequestId == "req-top100" &&
               evidence.Single(item => item.InterfaceId == "market_traffic_publication").ProviderId == "sellersprite",
            "The published mapping keeps project_id, site_code, provider_id and request_id instead of collapsing them");

        // ---------------------------------------------------------------- B3: scope aggregation
        var today = new DateOnly(2026, 3, 10);
        var stamp = new DateTimeOffset(2026, 3, 10, 1, 0, 0, TimeSpan.Zero);
        string InterfaceIdOf(string module) => McpModules.Single(item => item.Module == module).InterfaceId;
        Evidence ErpFact(string code, DateTimeOffset? published, DateOnly? through, int warnings = 0, int mismatch = 0,
            long rowCount = 5) =>
            new("erp", code, "接口" + code, "dataset-" + code, "", "", null, null, published, through, rowCount,
                warnings, mismatch, null, null, null);
        Evidence McpFact(string module, string project, string site, string? provider, string? requestId,
            DateTimeOffset? published, DateOnly? through, long rowCount, bool? complete = null, long? product = null,
            long? expected = null) =>
            new("mcp", InterfaceIdOf(module), "标签" + module, module, project, site, provider, requestId, published,
                through, rowCount, 0, 0, complete, product, expected);
        CollectionAttemptRecord Attempt(string module, string project, string site, string state,
            string? provider = "sellersprite", string? requestId = null, DateTimeOffset? requestedAt = null,
            DateTimeOffset? finishedAt = null, string? error = null, DateOnly? windowTo = null,
            decimal? progress = null) =>
            new(module, project, site, requestId ?? "req-" + project + "-" + site + "-" + state, provider, "interface-1",
                state, requestedAt ?? stamp.AddHours(-3), requestedAt ?? stamp.AddHours(-3),
                finishedAt ?? stamp.AddHours(-2), windowTo, error, progress);
        ScopeExpectation Expect(string module, string project, string site, int expected,
            DateTimeOffset? updatedAt = null, bool active = true) =>
            new(module, project, site, expected > 0, expected, updatedAt ?? stamp.AddDays(-2), active);

        // ERP is unchanged: publication evidence only, never a recent successful collection.
        var health = Build(stamp, today,
        [
            ErpFact("009", stamp, today.AddDays(-1)),
            ErpFact("020", stamp, today.AddDays(-1), warnings: 1),
            ErpFact("023", stamp, today.AddDays(-9), mismatch: 1),
            ErpFact("024", null, null),
        ], []);
        assert(health.BusinessDate == "2026-03-10" && health.BusinessTimeZone == "Asia/Shanghai" &&
               health.CheckedAt == "2026-03-10T09:00:00+08:00" && health.Summary.TaskCount is null &&
               health.Rows.All(row => row.TaskCount is null),
            "Health carries the Shanghai business date and never fabricates a Qinglong task count");
        var publishedOnly = health.Rows.Single(row => row.InterfaceId == "009");
        assert(publishedOnly.State == "unknown" && publishedOnly.LastRunAt is null &&
               publishedOnly.LastSuccessAt == "2026-03-10T09:00:00+08:00" &&
               publishedOnly.Reason!.Contains("不代表最近一次采集已成功"),
            "An ERP published pointer never becomes green and is never reported as a run time");
        assert(health.Rows.Single(row => row.InterfaceId == "020").State == "partial" &&
               health.Rows.Single(row => row.InterfaceId == "023").State == "partial" &&
               health.Rows.Single(row => row.InterfaceId == "024").State == "unknown" &&
               health.Rows.Single(row => row.InterfaceId == "024").LastSuccessAt is null,
            "A recorded ERP projection problem is partial and a missing pointer is unknown");
        assert(health.Summary.InterfaceCount == health.Rows.Length && health.Summary.Stale == 0 &&
               health.Rows.All(row => row.State != "stale"),
            "interfaceCount counts the rows only, and no staleness is claimed from an update-policy code");

        // (1) Two projects of the SAME module: a newer success must not mask the other project's failed attempt.
        var twoProjects = Build(stamp, today,
        [
            McpFact("marketTraffic", "p1", "DE", "sellersprite", null, stamp.AddDays(-1), today, 12),
            McpFact("marketTraffic", "p2", "DE", "sellersprite", null, stamp.AddDays(-2), today, 7),
        ],
        [
            Attempt("marketTraffic", "p1", "DE", "completed", requestId: "req-p1",
                requestedAt: stamp.AddDays(-1), finishedAt: stamp.AddDays(-1).AddMinutes(5)),
            Attempt("marketTraffic", "p2", "DE", "failed", requestId: "req-p2",
                requestedAt: stamp, finishedAt: stamp.AddMinutes(2), error: "providerError"),
        ]);
        var traffic = twoProjects.Rows.Single(row => row.InterfaceId == "market_traffic_publication");
        assert(traffic.State == "failed" && traffic.Reason!.Contains("成功 1") && traffic.Reason!.Contains("失败 1") &&
               traffic.Reason!.Contains("可见范围 2 个") && traffic.Reason!.Contains("p2/DE") &&
               traffic.LastSuccessAt == "2026-03-09T09:00:00+08:00",
            "One project's newer success never masks another project's failed attempt; the reason states the scoped counts");

        // (2) An attempt-only scope (never published) is still visible as its own failed scope.
        var attemptOnly = Build(stamp, today, [],
            [Attempt("keywordMonitoring", "p9", "FR", "failed", requestId: "req-p9", error: "transport")]);
        assert(attemptOnly.Rows.Length == 1 && attemptOnly.Summary.InterfaceCount == 1 &&
               attemptOnly.Rows[0].State == "failed" && attemptOnly.Rows[0].LastRunAt is not null &&
               attemptOnly.Rows[0].LastSuccessAt is null && attemptOnly.Rows[0].Reason!.Contains("p9/FR"),
            "A failed attempt of a scope with no publication is visible instead of disappearing");

        // (3) A completed current attempt with only an older publication is partial, never green.
        var oldPublication = Build(stamp, today,
            [McpFact("marketTraffic", "p1", "DE", "sellersprite", null, stamp.AddDays(-5), today.AddDays(-5), 9)],
            [Attempt("marketTraffic", "p1", "DE", "completed", requestId: "req-new",
                requestedAt: stamp, finishedAt: stamp.AddMinutes(3))]);
        assert(oldPublication.Rows[0].State == "partial" &&
               oldPublication.Rows[0].Reason!.Contains("早于本范围最近一次尝试") &&
               oldPublication.Rows[0].LastSuccessAt is null,
            "A publication that predates the current attempt of that scope is not a success");

        // (4) Success only for the exact latest publication with proven completeness.
        var linkedTop100 = Build(stamp, today,
            [McpFact("top100", "p1", "DE", "sellersprite", "req-p1", stamp.AddDays(-1), today, 100,
                complete: true, product: 100, expected: 100)],
            [Attempt("top100", "p1", "DE", "completed", requestId: "req-p1",
                requestedAt: stamp.AddDays(-1), finishedAt: stamp.AddDays(-1).AddMinutes(5))]);
        assert(linkedTop100.Rows.Single().State == "succeeded" &&
               linkedTop100.Rows.Single().LastSuccessAt == "2026-03-09T09:00:00+08:00",
            "A request_id-linked Top100 snapshot with proven completeness and counts is a success");
        var countMismatch = Build(stamp, today,
            [McpFact("top100", "p1", "DE", "sellersprite", "req-p1", stamp.AddDays(-1), today, 96,
                complete: true, product: 96, expected: 100)],
            [Attempt("top100", "p1", "DE", "completed", requestId: "req-p1",
                requestedAt: stamp.AddDays(-1), finishedAt: stamp.AddDays(-1).AddMinutes(5))]);
        assert(countMismatch.Rows[0].State == "partial" && countMismatch.Rows[0].Reason!.Contains("预期数量"),
            "A linked snapshot whose actual count differs from the expected count is partial, not green");
        var incompleteTop100 = Build(stamp, today,
            [McpFact("top100", "p1", "DE", "sellersprite", "req-p1", stamp.AddDays(-1), today, 100,
                complete: false, product: 100, expected: 100)],
            [Attempt("top100", "p1", "DE", "completed", requestId: "req-p1",
                requestedAt: stamp.AddDays(-1), finishedAt: stamp.AddDays(-1).AddMinutes(5))]);
        assert(incompleteTop100.Rows[0].State == "partial" && incompleteTop100.Rows[0].Reason!.Contains("complete"),
            "A linked snapshot without the completeness flag is partial");
        var unlinkedTop100 = Build(stamp, today,
            [McpFact("top100", "p1", "DE", "sellersprite", "req-other", stamp.AddDays(-1), today, 100,
                complete: true, product: 100, expected: 100)],
            [Attempt("top100", "p1", "DE", "completed", requestId: "req-p1",
                requestedAt: stamp.AddDays(-3), finishedAt: stamp.AddDays(-3).AddMinutes(5))]);
        assert(unlinkedTop100.Rows[0].State == "partial" && unlinkedTop100.Rows[0].Reason!.Contains("request_id") &&
               unlinkedTop100.Rows[0].LastSuccessAt is null,
            "A newer snapshot of a different request does not prove the current request of that scope");

        // (5) A currently partial scope stays partial (empty pointer, short window, incomplete content).
        var zeroWeeks = Build(stamp, today,
            [McpFact("marketTraffic", "p1", "DE", "sellersprite", null, stamp.AddDays(-1), today, 0)],
            [Attempt("marketTraffic", "p1", "DE", "completed", requestId: "req-p1",
                requestedAt: stamp.AddDays(-1), finishedAt: stamp.AddDays(-1).AddMinutes(5))]);
        assert(zeroWeeks.Rows[0].State == "partial" && zeroWeeks.Rows[0].Reason!.Contains("已存储周数为 0"),
            "An empty market-traffic pointer of the current attempt is partial");
        var shortWindow = Build(stamp, today,
            [McpFact("marketTraffic", "p1", "DE", "sellersprite", null, stamp.AddDays(-1), today.AddDays(-10), 9)],
            [Attempt("marketTraffic", "p1", "DE", "completed", requestId: "req-p1",
                requestedAt: stamp.AddDays(-1), finishedAt: stamp.AddDays(-1).AddMinutes(5), windowTo: today.AddDays(-2))]);
        var unknownWindow = Build(stamp, today,
            [McpFact("marketTraffic", "p1", "DE", "sellersprite", null, stamp.AddDays(-1), null, 9)],
            [Attempt("marketTraffic", "p1", "DE", "completed", requestId: "req-p1",
                requestedAt: stamp.AddDays(-1), finishedAt: stamp.AddDays(-1).AddMinutes(5), windowTo: today.AddDays(-2))]);
        assert(unknownWindow.Rows[0].State == "unknown" && unknownWindow.Rows[0].Reason!.Contains("没有最新周日期"),
            "A known resolved window with no published week date is unknown, not green");
        assert(shortWindow.Rows[0].State == "partial" && shortWindow.Rows[0].Reason!.Contains("覆盖不完整"),
            "A publication that does not reach the attempt's resolved window is partial");
        var noProvider = Build(stamp, today,
            [McpFact("marketTraffic", "p1", "DE", "sellersprite", null, stamp.AddDays(-1), today, 9)],
            [Attempt("marketTraffic", "p1", "DE", "completed", provider: null, requestId: "req-p1",
                requestedAt: stamp.AddDays(-1), finishedAt: stamp.AddDays(-1).AddMinutes(5))]);
        assert(noProvider.Rows[0].State == "partial" && noProvider.Rows[0].Reason!.Contains("数据源标识"),
            "Without a recorded provider identity the publication correspondence is not assumed");

        // Keyword/competitor: the collector's own completed state plus the CURRENT watchlist expectation is the
        // completeness proof. Without a readable expectation the scope stays unknown; a complete empty expectation is a
        // complete empty success; a changed configuration is not green.
        var keywordNoExpectation = Build(stamp, today,
            [McpFact("keywordMonitoring", "p1", "DE", null, null, stamp.AddDays(-1), today, 30)],
            [Attempt("keywordMonitoring", "p1", "DE", "completed", requestId: "req-p1",
                requestedAt: stamp.AddDays(-1), finishedAt: stamp.AddDays(-1).AddMinutes(5))]);
        assert(keywordNoExpectation.Rows[0].State == "unknown" &&
               keywordNoExpectation.Rows[0].Reason!.Contains("没有该范围的监控配置记录"),
            "Without a readable watchlist expectation keyword data stays unknown, never green");
        var keywordComplete = Build(stamp, today,
            [McpFact("keywordMonitoring", "p1", "DE", null, null, stamp.AddDays(-1), today, 30)],
            [Attempt("keywordMonitoring", "p1", "DE", "completed", requestId: "req-p1",
                requestedAt: stamp.AddDays(-1), finishedAt: stamp.AddDays(-1).AddMinutes(5))],
            expectations: [Expect("keywordMonitoring", "p1", "DE", 12)]);
        assert(keywordComplete.Rows[0].State == "succeeded" &&
               keywordComplete.Rows[0].Reason!.Contains("完成全部 12 个预期监控对象") &&
               keywordComplete.Rows[0].LastSuccessAt is not null,
            "A completed keyword request with a satisfied expectation and fresh content is green: "
                + keywordComplete.Rows[0].State + " / " + keywordComplete.Rows[0].Reason);
        var keywordEmpty = Build(stamp, today, [],
            [Attempt("keywordMonitoring", "p1", "DE", "completed", requestId: "req-p1",
                requestedAt: stamp.AddDays(-1), finishedAt: stamp.AddDays(-1).AddMinutes(5))],
            expectations: [Expect("keywordMonitoring", "p1", "DE", 0)]);
        assert(keywordEmpty.Rows[0].State == "succeeded" &&
               keywordEmpty.Rows[0].Reason!.Contains("完整的空结果"),
            "A completed request whose enabled pair list is empty is a complete empty success, not a failure");
        var keywordChanged = Build(stamp, today,
            [McpFact("keywordMonitoring", "p1", "DE", null, null, stamp.AddDays(-1), today, 30)],
            [Attempt("keywordMonitoring", "p1", "DE", "completed", requestId: "req-p1",
                requestedAt: stamp.AddDays(-2), finishedAt: stamp.AddDays(-2).AddMinutes(5))],
            expectations: [Expect("keywordMonitoring", "p1", "DE", 12, stamp.AddDays(-1))]);
        assert(keywordChanged.Rows[0].State == "partial" &&
               keywordChanged.Rows[0].Reason!.Contains("之后变更"),
            "A configuration changed after the attempt is never used to declare that attempt green");
        var keywordOld = Build(stamp, today,
            [McpFact("competitorMonitoring", "p1", "DE", null, null, stamp.AddDays(-6), today.AddDays(-6), 4)],
            [Attempt("competitorMonitoring", "p1", "DE", "completed", requestId: "req-p1",
                requestedAt: stamp, finishedAt: stamp.AddMinutes(2))],
            expectations: [Expect("competitorMonitoring", "p1", "DE", 3)]);
        assert(keywordOld.Rows[0].State == "partial" && keywordOld.Rows[0].Reason!.Contains("旧内容"),
            "Competitor content older than the current attempt is partial");
        var competitorFailed = Build(stamp, today, [],
            [Attempt("competitorMonitoring", "p7", "FR", "failed", requestId: "req-p7", error: "providerError")],
            expectations: [Expect("competitorMonitoring", "p7", "FR", 3)]);
        assert(competitorFailed.Rows[0].State == "failed" && competitorFailed.Rows[0].Reason!.Contains("providerError"),
            "A failed watchlist attempt stays visible per scope with its own error code");

        // A scope that is only known from the CURRENT configuration must not disappear: a newly configured, enabled
        // project+site with no attempt and no data is an explicit unknown scope, so one complete scope can never turn the
        // whole module green while another configured scope has never run.
        var completePlusNeverRun = Build(stamp, today,
            [McpFact("keywordMonitoring", "p1", "DE", null, null, stamp.AddDays(-1), today, 30)],
            [Attempt("keywordMonitoring", "p1", "DE", "completed", requestId: "req-p1",
                requestedAt: stamp.AddDays(-1), finishedAt: stamp.AddDays(-1).AddMinutes(5))],
            expectations: [Expect("keywordMonitoring", "p1", "DE", 12), Expect("keywordMonitoring", "p2", "FR", 4)]);
        assert(completePlusNeverRun.Rows.Length == 1 && completePlusNeverRun.Rows[0].State == "unknown" &&
               completePlusNeverRun.Rows[0].Reason!.Contains("可见范围 2 个") &&
               completePlusNeverRun.Rows[0].Reason!.Contains("p2/FR") &&
               completePlusNeverRun.Rows[0].Reason!.Contains("从未运行过"),
            "A configured but never-run enabled scope stays an explicit unknown scope and keeps the module off green: "
                + completePlusNeverRun.Rows[0].State + " / " + completePlusNeverRun.Rows[0].Reason);

        // A soft-removed project/site (or a paused configuration) keeps its configuration row, but it is not an expected
        // scope any more: a retired scope must not degrade the active set for ever.
        var retiredScope = Build(stamp, today,
            [McpFact("keywordMonitoring", "p1", "DE", null, null, stamp.AddDays(-1), today, 30)],
            [Attempt("keywordMonitoring", "p1", "DE", "completed", requestId: "req-p1",
                requestedAt: stamp.AddDays(-1), finishedAt: stamp.AddDays(-1).AddMinutes(5))],
            expectations:
            [
                Expect("keywordMonitoring", "p1", "DE", 12),
                Expect("keywordMonitoring", "p2", "FR", 4, active: false),
                Expect("keywordMonitoring", "p3", "IT", 0),
            ]);
        assert(retiredScope.Rows[0].State == "succeeded" &&
               retiredScope.Rows[0].Reason!.Contains("可见范围 1 个"),
            "A removed or disabled configuration adds no expected scope, so it cannot keep the module off green");

        // The scope verdict also honours the configuration when a scope has published evidence but no attempt metadata.
        var neverRunWithEvidence = Build(stamp, today,
            [McpFact("competitorMonitoring", "p4", "ES", null, null, stamp.AddDays(-1), today, 7)],
            [], expectations: [Expect("competitorMonitoring", "p4", "ES", 2)]);
        assert(neverRunWithEvidence.Rows[0].State == "unknown" &&
               neverRunWithEvidence.Rows[0].Reason!.Contains("只有 1 条发布证据") &&
               neverRunWithEvidence.Rows[0].Reason!.Contains("已启用 2 个预期监控对象"),
            "Published evidence of a configured scope without attempt metadata stays unknown and names the expectation");

        // Transient and missing-attempt scopes keep the module away from green.
        var runningAndPaused = Build(stamp, today,
            [McpFact("marketTraffic", "p1", "DE", "sellersprite", null, stamp.AddDays(-1), today, 9),
             McpFact("marketTraffic", "p2", "FR", "sellersprite", null, stamp.AddDays(-1), today, 5)],
            [Attempt("marketTraffic", "p1", "DE", "processing", requestId: "req-p1"),
             Attempt("marketTraffic", "p2", "FR", "stopped", requestId: "req-p2")]);
        assert(runningAndPaused.Rows[0].State == "paused" &&
               runningAndPaused.Rows[0].Reason!.Contains("进行中 1") &&
               runningAndPaused.Rows[0].Reason!.Contains("已停止 1"),
            "A paused scope outranks a running one and both are counted in the reason");
        var noAttemptForScope = Build(stamp, today,
            [McpFact("top100", "p1", "DE", "sellersprite", "req-p1", stamp.AddDays(-1), today, 100,
                complete: true, product: 100, expected: 100)], []);
        assert(noAttemptForScope.Rows[0].State == "unknown" && noAttemptForScope.Rows[0].LastRunAt is null &&
               noAttemptForScope.Rows[0].Reason!.Contains("发布证据不等于最近一次采集成功"),
            "Published evidence without attempt metadata is unknown, not green");
        var unreadableAttempts = Build(stamp, today,
            [McpFact("top100", "p1", "DE", "sellersprite", "req-p1", stamp.AddDays(-1), today, 100,
                complete: true, product: 100, expected: 100)], [],
            "采集尝试记录暂不可读：StoreUnavailableException");
        assert(unreadableAttempts.Rows[0].State == "unknown" &&
               unreadableAttempts.Rows[0].Reason!.Contains("StoreUnavailableException"),
            "Unreadable attempt metadata degrades to unknown instead of a false green");
        var noEvidence = Build(stamp, today, [], []);
        assert(noEvidence.Rows.Length == 0 && noEvidence.Summary.InterfaceCount == 0,
            "No readable evidence produces no rows instead of an invented green collection");
        var multiScopeErp = Build(stamp, today,
            [ErpFact("026", stamp, today.AddDays(-1)), ErpFact("026", stamp, today, warnings: 1)], []);
        assert(multiScopeErp.Rows.Length == 1 && multiScopeErp.Rows[0].State == "partial",
            "One clean ERP scope never makes a whole interface green when another published scope is partial");

        // ---------------------------------------------------------------- B4: JEV failure wording
        var upstream = JevJudgementQueries.FailureText("httpStatus", 404, "jev-1.14.0");
        assert(upstream.Contains("HTTP 404") && upstream.Contains("已发送") &&
               upstream.Contains("不是判断结果保存失败") && upstream.Contains("jev-1.14.0") &&
               upstream.Contains("不自动重试"),
            "An upstream non-success keeps the exact status and separates it from a save failure");
        var timeout = JevJudgementQueries.FailureText("timeout");
        assert(timeout.Contains("无法确认") && timeout.Contains("可能已发出") && !timeout.Contains("请求已发送"),
            "A timeout states that delivery and the fee are unknown instead of claiming the request was sent");
        assert(JevJudgementQueries.FailureText("transport").Contains("无法确认请求是否已送达"),
            "A transport failure does not claim the request reached the provider");
        assert(JevJudgementQueries.FailureText("blockedEndpoint").Contains("未发送") &&
               JevJudgementQueries.FailureText("endpointUnresolvable").Contains("未计费"),
            "An endpoint that never accepted the request is reported as unsent and unbilled");
        assert(JevJudgementQueries.FailureText("malformed").Contains("未保存") &&
               JevJudgementQueries.FailureText("malformed").Contains("已收到上游响应"),
            "A received but unusable answer is distinguished from a never-delivered request");

        // ---------------------------------------------------------------- Emrank-only judgement credentials
        ModelCredential JevCred(string id, string baseUrl, string model, bool enabled = true) =>
            new()
            {
                Id = id, Purpose = "jev", Channel = "Emrank", BaseUrl = baseUrl, Model = model,
                Secret = "secret-" + id, SecretHint = "hint", Enabled = enabled,
            };
        var official = JevCred("official-1", JevEndpoints.OfficialBase, "jev-1.14.0");
        var relay = JevCred("emrank-1", JevEndpoints.RelayBase, "typesafe/jev-1.14.0");
        var relayLate = JevCred("emrank-2", JevEndpoints.RelayBase, "typesafe/jev-1.15.0");
        var relayDisabled = JevCred("emrank-off", JevEndpoints.RelayBase, "typesafe/jev-1.14.0", enabled: false);
        var commandcode = JevCred("emrank-commandcode", JevEndpoints.RelayBase, "commandcode/jev-1.14.0");
        var commandcodeEndpoint = JevEndpoints.Resolve(commandcode.BaseUrl, commandcode.Model);
        assert(JevEndpoints.IsJudgementEligible(commandcodeEndpoint) && commandcodeEndpoint.Provider == "emrank" &&
               commandcodeEndpoint.Uri!.AbsoluteUri == "https://emrank.tech/v1/decisions",
            "The saved commandcode JEV namespace is an Emrank Choice model, not a different credential issuer");
        var commandcodeSelection = JevJudgementQueries.SelectEmrank([official, commandcode, relay], null);
        assert(commandcodeSelection.Selected.Id == commandcode.Id &&
               commandcodeSelection.Selected.Model == "commandcode/jev-1.14.0" &&
               commandcodeSelection.Chain.Select(c => c.Id).SequenceEqual([commandcode.Id, relay.Id]),
            "The cloud commandcode model remains unchanged and is selected before later eligible Emrank entries");
        assert(JevJudgementQueries.SelectEmrank([commandcode], commandcode.Id).Selected == commandcode,
            "Explicit selection accepts the existing commandcode credential without adding or rewriting it");
        assert(!JevEndpoints.IsJudgementEligible(JevEndpoints.Resolve(JevEndpoints.OfficialBase, commandcode.Model)) &&
               !JevEndpoints.IsJudgementEligible(JevEndpoints.Resolve("https://emrank.example/v1", commandcode.Model)) &&
               !JevEndpoints.IsJudgementEligible(JevEndpoints.Resolve(JevEndpoints.RelayBase, "commandcode/not-jev")),
            "Accepting commandcode JEV never enables official, foreign-host or non-JEV model credentials");

        assert(JevEndpoints.IsJudgementEligible(JevEndpoints.Resolve(JevEndpoints.RelayBase, "typesafe/jev-1.14.0")) &&
               !JevEndpoints.IsJudgementEligible(JevEndpoints.Resolve(JevEndpoints.OfficialBase, "jev-1.14.0")) &&
               !JevEndpoints.IsJudgementEligible(JevEndpoints.Resolve(JevEndpoints.RelayBase, "jev-1.14.0")) &&
               !JevEndpoints.IsJudgementEligible(JevEndpoints.Resolve("http://emrank.tech/v1", "typesafe/jev-1.14.0")) &&
               !JevEndpoints.IsJudgementEligible(JevEndpoints.Resolve("https://emrank.tech/v2", "typesafe/jev-1.14.0")),
            "Only the exact supported HTTPS Emrank relay with a relay-prefixed model is a judgement credential");

        var selected = JevJudgementQueries.SelectEmrank([official, relay, relayDisabled, relayLate], null);
        assert(selected.Selected.Id == "emrank-1" && selected.Selected.Model == "typesafe/jev-1.14.0" &&
               selected.Chain.Count == 2 && selected.Chain[0].Id == "emrank-1" && selected.Chain[1].Id == "emrank-2",
            "An official preset stored first never becomes the default: the earliest eligible Emrank is selected in saved order");

        var explicitRelay = JevJudgementQueries.SelectEmrank([official, relay, relayLate], "emrank-2");
        assert(explicitRelay.Selected.Id == "emrank-2" && explicitRelay.Chain[0].Id == "emrank-2",
            "An explicit Emrank credentialId selects that entry and keeps the remaining saved order");

        var officialRefused = false;
        string? officialCode = null, officialReason = null, officialDetail = null;
        try { JevJudgementQueries.SelectEmrank([official, relay], "official-1"); }
        catch (JevJudgementQueries.JevRequestException error)
        {
            officialRefused = true;
            officialCode = error.Code;
            officialReason = error.Reason;
            officialDetail = error.Detail?.ToString();
        }
        assert(officialRefused && officialCode == "jevEmrankRequired" &&
               officialReason!.Contains(JevEndpoints.RelayBase) && officialReason.Contains("未发起任何模型调用") &&
               officialDetail!.Contains("callMade = False") && officialDetail.Contains("selectedProvider = typesafe") &&
               officialDetail.Contains(JevEndpoints.OfficialBase + JevEndpoints.OfficialPath),
            "An explicit official credentialId is refused before any call, names provider/endpoint and points at Emrank");

        var absentRefused = false;
        string? absentCode = null, absentReason = null, absentDetail = null;
        try { JevJudgementQueries.SelectEmrank([official, relayDisabled], null); }
        catch (JevJudgementQueries.JevRequestException error)
        {
            absentRefused = true;
            absentCode = error.Code;
            absentReason = error.Reason;
            absentDetail = error.Detail?.ToString();
        }
        assert(absentRefused && absentCode == "jevEmrankUnavailable" &&
               absentReason!.Contains(JevEndpoints.RelayBase) && absentReason.Contains("不会新建配置") &&
               absentDetail!.Contains("requiredBaseUrl") && absentDetail.Contains(JevEndpoints.RelayBase),
            "An absent enabled Emrank credential is unavailable: no invented config and no official fallback");
        assert(absentReason!.Contains("已存在 JEV 配置") && absentReason.Contains("不需要重复添加"),
            "Existing but unusable credentials are not falsely reported as absent or told to add duplicates");

        var disabledRefused = false;
        string? disabledCode = null;
        try { JevJudgementQueries.SelectEmrank([relay, relayDisabled], "emrank-off"); }
        catch (JevJudgementQueries.JevRequestException error)
        {
            disabledRefused = true;
            disabledCode = error.Code;
        }
        assert(disabledRefused && disabledCode == "jevCredentialUnavailable",
            "An explicitly selected disabled Emrank credential is refused instead of silently using another one");

        var handler = new RecordingHandler();
        using (var noCallHttp = new HttpClient(handler))
        {
            var mismatch = new JevChoiceClient(noCallHttp).AskAsync(official,
                    JevEndpoints.Resolve(JevEndpoints.RelayBase, "typesafe/jev-1.14.0"), new { probe = true },
                    new Dictionary<string, JevQuestion>(StringComparer.Ordinal), CancellationToken.None)
                .GetAwaiter().GetResult();
            assert(mismatch.ErrorCode == "credentialHostMismatch" && handler.Calls == 0 &&
                   JevJudgementQueries.FailureText("credentialHostMismatch", identity: "typesafe/jev-1.14.0")
                       .Contains("请求未发出"),
                "A credential configured for another host is refused before the key leaves the process (no HTTP call)");
        }

        // Deterministic client identity and bounded provider error identity of a real 404. Only the whitelisted code is
        // kept: the human message of the upstream body must never reach the outcome (and therefore never the response).
        var notFoundHandler = new StatusHandler(System.Net.HttpStatusCode.NotFound,
            "{\"error\":{\"code\":\"model_not_found\",\"type\":\"invalid_request_error\"," +
            "\"message\":\"SECRET-UPSTREAM-BODY model typesafe/jev-latest does not exist\"}}");
        // The DNS resolver is a fixed public address: the offline check must not resolve a real host.
        using (var notFoundHttp = new HttpClient(notFoundHandler))
        {
            var notFound = new JevChoiceClient(notFoundHttp,
                    (host, token) => Task.FromResult(new[] { System.Net.IPAddress.Parse("1.1.1.1") }))
                .AskAsync(relay,
                    JevEndpoints.Resolve(JevEndpoints.RelayBase, "typesafe/jev-1.13.0[slow]"),
                    new { probe = true }, new Dictionary<string, JevQuestion>(StringComparer.Ordinal),
                    CancellationToken.None)
                .GetAwaiter().GetResult();
            var notFoundText = JevJudgementQueries.FailureText(notFound.ErrorCode, notFound.UpstreamStatusCode,
                relay.Model, upstreamErrorCode: notFound.UpstreamErrorCode);
            assert(!notFound.Succeeded && notFound.ErrorCode == "httpStatus" && notFound.UpstreamStatusCode == 404 &&
                   notFound.UpstreamErrorCode == "model_not_found" &&
                   notFoundHandler.LastUserAgent == JevChoiceClient.ClientUserAgent &&
                   notFoundHandler.Calls == 1 &&
                   notFoundText.Contains("model_not_found") && notFoundText.Contains("不存在或未启用") &&
                   notFoundText.Contains("不是判断结果保存失败") &&
                   !notFoundText.Contains("SECRET-UPSTREAM-BODY") && !notFoundText.Contains("does not exist"),
                "A JEV 404 with a bounded provider code becomes an actionable model_not_found text, and no upstream body is exposed");
            var genericNotFound = JevJudgementQueries.FailureText("httpStatus", 404, relay.Model);
            assert(genericNotFound.Contains("HTTP 404") && genericNotFound.Contains("无法仅凭状态码断定") &&
                   !genericNotFound.Contains("model_not_found"),
                "A 404 without a parseable provider code is not inferred to be a missing model");
        }

        // A non-success body with no Content-Length (the chunked case) is bounded by the stream read itself, not by the
        // header: a body above the 8 KiB error limit is never parsed, so the status stays exact and no code is inferred
        // from a truncated/oversized body, and no raw body text can leak into the wording.
        var oversizedBody = "{\"error\":{\"code\":\"model_not_found\",\"type\":\"invalid_request_error\"}}"
            + " SECRET-CHUNKED-BODY " + new string('x', 20_000);
        var chunkedHandler = new ChunkedStatusHandler(System.Net.HttpStatusCode.BadRequest,
            System.Text.Encoding.UTF8.GetBytes(oversizedBody));
        using (var chunkedHttp = new HttpClient(chunkedHandler))
        {
            var oversized = new JevChoiceClient(chunkedHttp,
                    (host, token) => Task.FromResult(new[] { System.Net.IPAddress.Parse("1.1.1.1") }))
                .AskAsync(relay, JevEndpoints.Resolve(JevEndpoints.RelayBase, relay.Model),
                    new { probe = true }, new Dictionary<string, JevQuestion>(StringComparer.Ordinal),
                    CancellationToken.None)
                .GetAwaiter().GetResult();
            var oversizedText = JevJudgementQueries.FailureText(oversized.ErrorCode, oversized.UpstreamStatusCode,
                relay.Model, upstreamErrorCode: oversized.UpstreamErrorCode);
            assert(!oversized.Succeeded && oversized.ErrorCode == "httpStatus" &&
                   oversized.UpstreamStatusCode == 400 && oversized.UpstreamErrorCode is null &&
                   chunkedHandler.ContentLengthWasAbsent && chunkedHandler.BytesServed < oversizedBody.Length &&
                   oversizedText.Contains("HTTP 400") && !oversizedText.Contains("model_not_found") &&
                   !oversizedText.Contains("SECRET-CHUNKED-BODY"),
                "An oversized chunked error body keeps the exact status without a parsed code and without a body leak");
        }

        // The default judgement model seed is owned by the frontend settings, but the request model of this build is the
        // exact stored value including the [slow] suffix: no substitution, no directory lookup.
        assert(JevEndpoints.Resolve(JevEndpoints.RelayBase, "typesafe/jev-1.13.0[slow]").Supported &&
               JevEndpoints.IsJudgementEligible(JevEndpoints.Resolve(JevEndpoints.RelayBase,
                   "typesafe/jev-1.13.0[slow]")),
            "The configured exact upstream model with its [slow] suffix stays eligible and is never rewritten");

        // ---------------------------------------------------------------- 0034 metadata view evidence
        ErpScopeEvidence ViewScope(string code, string? status, bool isPublished = false, long? rows = 5,
            int? warnings = 0, DateTimeOffset? projectedAt = null, long? projectedRows = null, string? error = null,
            DateTimeOffset? publishedAt = null, string account = "acct", string scope = "s1",
            DateTimeOffset? startedAt = null, DateTimeOffset? finishedAt = null) =>
            new(code, "接口" + code, "dataset-" + code, "daily", account, scope, "DE", today, status,
                startedAt ?? stamp.AddHours(-4),
                finishedAt ?? (status is "running" ? null : stamp.AddHours(-3)), rows, error, publishedAt,
                isPublished, projectedAt, projectedRows, warnings);
        var healthView = Build(stamp, today, [], [], null,
        [
            ViewScope("001", "published", isPublished: true, publishedAt: stamp, projectedAt: stamp, projectedRows: 5),
            ViewScope("002", "captured"),
            ViewScope("003", "failed", error: "HTTP_500", publishedAt: stamp.AddDays(-1)),
            ViewScope("004", "running"),
            ViewScope("005", null),
            ViewScope("006", "published", publishedAt: stamp.AddDays(-1)),
            ViewScope("007", "published", isPublished: true, warnings: 2, publishedAt: stamp),
            ViewScope("008", "published", isPublished: true, rows: 0, publishedAt: stamp),
        ]);
        assert(healthView.Rows.Single(row => row.InterfaceId == "001").State == "succeeded" &&
               healthView.Rows.Single(row => row.InterfaceId == "001").LastSuccessAt == "2026-03-10T09:00:00+08:00" &&
               healthView.Rows.Single(row => row.InterfaceId == "001").Reason!.Contains("当前发布指针指向该批次"),
            "Green requires the published latest batch to be the pointer, non-empty and without a recorded projection problem");
        assert(healthView.Rows.Single(row => row.InterfaceId == "002").State == "partial" &&
               healthView.Rows.Single(row => row.InterfaceId == "002").Reason!.Contains("尚未发布") &&
               healthView.Rows.Single(row => row.InterfaceId == "003").State == "failed" &&
               healthView.Rows.Single(row => row.InterfaceId == "003").Reason!.Contains("HTTP_500"),
            "A captured batch is never a publication and a newer failure stays visible next to an older pointer");
        assert(healthView.Rows.Single(row => row.InterfaceId == "004").State == "running" &&
               healthView.Rows.Single(row => row.InterfaceId == "005").State == "unknown" &&
               healthView.Rows.Single(row => row.InterfaceId == "005").Reason!.Contains("没有任何记录"),
            "A running batch is running, and a catalog interface with no batch at all is honestly unknown");
        assert(healthView.Rows.Single(row => row.InterfaceId == "006").State == "partial" &&
               healthView.Rows.Single(row => row.InterfaceId == "006").Reason!.Contains("不是当前发布指针") &&
               healthView.Rows.Single(row => row.InterfaceId == "007").State == "partial" &&
               healthView.Rows.Single(row => row.InterfaceId == "008").State == "succeeded" &&
               healthView.Rows.Single(row => row.InterfaceId == "008").Reason!.Contains("空结果"),
            "A published batch that is not the pointer or a recorded warning stays partial, while a complete empty publication is a success");

        // ---------------------------------------------------------------- scheduler identity (real commands)
        var rawCommand = "yfn_new/yfn_raw.py --interface 087 --mode daily --profile daily";
        var rawIdentity = CollectionHealthScheduler.Identify(rawCommand);
        assert(rawIdentity.InterfaceId == "087" && rawIdentity.Kind == CollectionHealthScheduler.RawInterfaceKind &&
               rawIdentity.InterfaceIds.SequenceEqual(["087"]) &&
               CollectionHealthScheduler.Identify("yfn_new/yfn_raw.py --interface 058 --mode daily").InterfaceId == "058",
            "The real yfn_raw.py command maps its exact --interface token, with or without --profile");
        assert(CollectionHealthScheduler.Identify(CollectionScheduler.MarketTrafficCommand).Module == "marketTraffic" &&
               CollectionHealthScheduler.Identify("yfn_new/yfn_top100.py --capability top100 --scheduled").Module == "top100" &&
               CollectionHealthScheduler.Identify("yfn_new/yfn_top100.py --capability top100").Module == "top100" &&
               CollectionHealthScheduler.Identify("yfn_new/yfn_keyword_monitoring.py").Module == "keywordMonitoring" &&
               CollectionHealthScheduler.Identify("yfn_new/yfn_keyword_monitoring.py --manual").Module == "keywordMonitoring" &&
               CollectionHealthScheduler.Identify("yfn_new/yfn_competitor_monitoring.py").Module == "competitorMonitoring" &&
               CollectionHealthScheduler.Identify("yfn_new/yfn_competitor_monitoring.py --manual").Module ==
                   "competitorMonitoring",
            "The installed module commands, including their --manual variants, map to their own module");
        assert(CollectionHealthScheduler.Identify("yfn_new/yfn_translation.py").Kind ==
                   CollectionHealthScheduler.TranslationKind &&
               CollectionHealthScheduler.Identify(
                   "yfn_new/yfn_project.py --config /ql/data/yfn-new-private/reporting_runtime.json").Kind ==
                   CollectionHealthScheduler.ProjectionKind &&
               CollectionHealthScheduler.Identify(CollectionScheduler.FixedCommandPrefix + "todaySpSales").Kind ==
                   CollectionHealthScheduler.FixedWindowKind &&
               CollectionHealthScheduler.Identify(CollectionScheduler.FixedCommandPrefix + "todaySpSales").InterfaceId ==
                   "fixedWindow:todaySpSales",
            "Maintenance and fixed-window tasks are recognised as their own kinds and own no ERP interface");
        assert(CollectionHealthScheduler.Identify("yfn_new/yfn_backfill_sales_category.py --config x --limit 20").Kind ==
                   CollectionHealthScheduler.UnmappedKind &&
               CollectionHealthScheduler.Identify("yfn_new/108-daily-smoke.py").InterfaceId is null &&
               CollectionHealthScheduler.Identify("yfn_new/106-recover-066-day.py").InterfaceId is null &&
               CollectionHealthScheduler.Identify("yfn_new/yfn_phase_audit.py").InterfaceId is null &&
               CollectionHealthScheduler.Identify("python 087.py").InterfaceId is null &&
               CollectionHealthScheduler.Identify("yfn_new/yfn_raw.py --interface 87 --mode daily").InterfaceId is null &&
               CollectionHealthScheduler.Identify("yfn_new/yfn_raw.py --interface 087 --mode backfill").InterfaceId is null &&
               CollectionHealthScheduler.Identify("yfn_new/yfn_raw.py --interface 087 --mode daily --unknown x")
                   .InterfaceId is null,
            "Obsolete one-shots, substring look-alikes and non-canonical flag shapes stay unmapped instead of claiming an interface");

        CollectionScheduler.SchedulerHealthTask SchedTask(string id, string command, bool? disabled = null,
            int? status = null, bool settled = false, long? exit = null, string? schedule = "0 3 * * *",
            DateTimeOffset? startedAt = null, DateTimeOffset? finishedAt = null, long? instanceId = 1L) =>
            new(id, "task-" + id, command, disabled, status, instanceId, settled ? "success" : "running", settled,
                startedAt ?? stamp.AddHours(-2), finishedAt ?? (settled ? stamp.AddHours(-1) : null), exit, schedule, null);

        // ---------------------------------------------------------------- per-task outcome vs data verdict
        var failedTask = CollectionHealthScheduler.Map(SchedTask("t1", CollectionScheduler.MarketTrafficCommand,
            settled: true, exit: 7));
        var liveTask = CollectionHealthScheduler.Map(SchedTask("t2", CollectionScheduler.MarketTrafficCommand,
            status: 0, settled: false));
        var cleanTask = CollectionHealthScheduler.Map(SchedTask("t3", CollectionScheduler.MarketTrafficCommand,
            settled: true, exit: 0));
        var disabledTask = CollectionHealthScheduler.Map(SchedTask("t4", CollectionScheduler.MarketTrafficCommand,
            disabled: true, schedule: null, instanceId: null));
        var neverRanTask = CollectionHealthScheduler.Map(new CollectionScheduler.SchedulerHealthTask(
            "t5", "task-t5", CollectionScheduler.MarketTrafficCommand, false, null, null, null, false, null, null,
            null, "0 9 * * *", null));
        var brokenTask = CollectionHealthScheduler.Map(new CollectionScheduler.SchedulerHealthTask(
            "t6", "task-t6", CollectionScheduler.MarketTrafficCommand, false, null, null, null, false, null, null,
            null, "0 9 * * *", "调度器实例接口超时"));
        assert(CollectionHealthScheduler.TaskState(failedTask, out var failedReason) == "failed" &&
               failedReason!.Contains("退出码 7") &&
               CollectionHealthScheduler.TaskState(liveTask, out _) == "running" &&
               CollectionHealthScheduler.TaskState(cleanTask, out var cleanReason) == "succeeded" &&
               cleanReason!.Contains("dataState"),
            "Task outcome comes from the latest settled exit code only; exit 0 still points at dataState");
        assert(CollectionHealthScheduler.TaskState(disabledTask, out _) == "paused" &&
               CollectionHealthScheduler.TaskState(neverRanTask, out _) == "unknown" &&
               CollectionHealthScheduler.TaskState(brokenTask, out var brokenReason) == "unknown" &&
               brokenReason!.Contains("实例记录不可读"),
            "A disabled task without an instance is paused, an enabled one without an instance is unknown, and an unreadable instance list is unknown");
        assert(CollectionHealthScheduler.Verdict("succeeded", [failedTask], out _) == "failed" &&
               CollectionHealthScheduler.Verdict("succeeded", [liveTask], out _) == "running" &&
               CollectionHealthScheduler.Verdict("succeeded", [cleanTask], out _) == "succeeded" &&
               CollectionHealthScheduler.Verdict(null, [cleanTask], out _) == "unknown" &&
               CollectionHealthScheduler.Verdict(null, [disabledTask], out _) == "paused" &&
               CollectionHealthScheduler.Verdict(null, [], out _) == "unknown",
            "A failed instance is red, a live instance is blue, exit code 0 only keeps the database verdict, and a disabled task without evidence is paused");
        // A disabled manual one-shot must not override the scheduled collector of the same module.
        var manualFailed = CollectionHealthScheduler.Map(SchedTask("t7",
            "yfn_new/yfn_top100.py --capability top100", disabled: true, settled: true, exit: 5,
            startedAt: stamp.AddDays(-3)));
        var scheduledClean = CollectionHealthScheduler.Map(SchedTask("t8",
            "yfn_new/yfn_top100.py --capability top100 --scheduled", settled: true, exit: 0));
        assert(CollectionHealthScheduler.Verdict("succeeded", [manualFailed, scheduledClean], out _) == "succeeded",
            "A stale disabled manual one-shot never turns the scheduled collector's row red");
        assert(CollectionHealthScheduler.Counts([failedTask, liveTask,
                   CollectionHealthScheduler.Map(SchedTask("t9", "yfn_new/yfn_phase_audit.py"))]).TaskCount == 3 &&
               CollectionHealthScheduler.Counts([CollectionHealthScheduler.Map(
                   SchedTask("t9", "yfn_new/yfn_phase_audit.py"))]).Unmapped == 1,
            "The task count is the actual distinct task ids and an unmappable command is counted, never invented");

        // ---------------------------------------------------------------- ERP runs bound to task instances
        var boundHealth = Build(stamp, today, [], [], null,
        [
            ViewScope("010", "failed", error: "HTTP_500", startedAt: stamp.AddDays(-10),
                publishedAt: stamp.AddDays(-10)),
            ViewScope("010", "published", isPublished: true, publishedAt: stamp, projectedAt: stamp,
                projectedRows: 5, account: "acct-b", scope: "s2"),
            ViewScope("011", "published", isPublished: true, publishedAt: stamp.AddDays(-10), projectedAt: stamp,
                projectedRows: 5, startedAt: stamp.AddDays(-10)),
            ViewScope("012", "captured"),
            ViewScope("013", "published", isPublished: true, publishedAt: stamp, projectedAt: stamp,
                projectedRows: 5),
        ],
        new CollectionScheduler.SchedulerHealthSnapshot(null, null, "Asia/Shanghai", "2026-03-10T09:01:00+08:00",
        [
            SchedTask("t10", "yfn_new/yfn_raw.py --interface 010 --mode daily --profile daily", settled: true,
                exit: 0, startedAt: stamp.AddHours(-5)),
            SchedTask("t11", "yfn_new/yfn_raw.py --interface 011 --mode daily --profile daily", settled: true,
                exit: 0, startedAt: stamp.AddHours(-5)),
            SchedTask("t12", "yfn_new/yfn_raw.py --interface 012 --mode daily --profile daily", settled: true,
                exit: 0, startedAt: stamp.AddHours(-5)),
            SchedTask("t13", "yfn_new/yfn_raw.py --interface 013 --mode daily --profile daily", settled: true,
                exit: 1, startedAt: stamp.AddHours(-5)),
        ]));
        assert(boundHealth.Rows.Single(row => row.InterfaceId == "010").State == "succeeded" &&
               boundHealth.Rows.Single(row => row.InterfaceId == "010").Reason!.Contains("1 个范围本次没有新批次"),
            "An old failed scope does not condemn a new clean run, and the skipped scope is stated");
        assert(boundHealth.Rows.Single(row => row.InterfaceId == "011").State == "unknown" &&
               boundHealth.Rows.Single(row => row.InterfaceId == "011").Reason!.Contains("已发布或被跳过"),
            "A run that produced no new batch (already published scope) is unknown, never failed");
        assert(boundHealth.Rows.Single(row => row.InterfaceId == "012").State == "partial" &&
               boundHealth.Rows.Single(row => row.InterfaceId == "012").Reason!.Contains("尚未发布"),
            "A captured batch inside the run window is partial");
        var failedTaskRow = boundHealth.Rows.Single(row => row.InterfaceId == "013");
        var failedTaskView = boundHealth.Scheduler.Tasks.Single(task => task.TaskId == "t13");
        assert(failedTaskRow.State == "failed" &&
               failedTaskView.State == "failed" && failedTaskView.DataState == "succeeded" &&
               boundHealth.Scheduler.Tasks.Single(task => task.TaskId == "t10").State == "succeeded" &&
               boundHealth.Scheduler.Tasks.Single(task => task.TaskId == "t10").DataState == "succeeded" &&
               boundHealth.Scheduler.Tasks.Single(task => task.TaskId == "t10").InterfaceIds.SequenceEqual(["010"]),
            "Task outcome and data verdict are separate: a failed task can still have published data, and each task names its interface");
        assert(boundHealth.Scheduler.Tasks.All(task => task.Kind == CollectionHealthScheduler.RawInterfaceKind) &&
               boundHealth.Scheduler.TaskCount == 4 && boundHealth.Scheduler.UnmappedInterfaces == 0 &&
               boundHealth.Scheduler.Tasks.Single(task => task.TaskId == "t10").ScheduleKind == "cron" &&
               boundHealth.Scheduler.Instances.Count == 4 && boundHealth.Summary.TaskCount == 4,
            "The scheduler block lists every real task with its own outcome, schedule and interface array");

        // A real task inventory: raw interfaces, MCP modules, maintenance tasks and one obsolete one-shot.
        var inventory = Build(stamp, today, [], [], null, [],
            new CollectionScheduler.SchedulerHealthSnapshot(null, null, "Asia/Shanghai", "2026-03-10T09:01:00+08:00",
            [
                SchedTask("1", "yfn_new/yfn_raw.py --interface 001 --mode daily --profile daily", settled: true,
                    exit: 0),
                SchedTask("38", "yfn_new/yfn_raw.py --interface 058 --mode daily", disabled: true, instanceId: null),
                SchedTask("107", "yfn_new/yfn_project.py --config /ql/data/yfn-new-private/reporting_runtime.json",
                    settled: true, exit: 0),
                SchedTask("125", "yfn_new/yfn_translation.py", settled: true, exit: 0),
                SchedTask("114", CollectionScheduler.FixedCommandPrefix + "todaySpSales", disabled: true,
                    schedule: null),
                SchedTask("112", "yfn_new/108-daily-smoke.py", disabled: true, schedule: null),
            ]));
        assert(inventory.Scheduler.TaskCount == 6 && inventory.Scheduler.UnmappedInterfaces == 4 &&
               inventory.Scheduler.Tasks.Single(task => task.TaskId == "38").State == "paused" &&
               inventory.Scheduler.Tasks.Count(task => task.Kind == CollectionHealthScheduler.ProjectionKind) == 1 &&
               inventory.Scheduler.Tasks.Count(task => task.Kind == CollectionHealthScheduler.TranslationKind) == 1 &&
               inventory.Scheduler.Tasks.Count(task => task.Kind == CollectionHealthScheduler.FixedWindowKind) == 1 &&
               inventory.Scheduler.Tasks.Single(task => task.TaskId == "112").Kind ==
                   CollectionHealthScheduler.UnmappedKind &&
               inventory.Scheduler.Tasks.Single(task => task.TaskId == "114").ScheduleKind == "manual",
            "All 118-host-style task kinds are listed: raw interfaces, projection, translation, fixed window and unmapped one-shots");

        var schedulerDown = Build(stamp, today, [], [], null,
            [ViewScope("001", "published", isPublished: true, publishedAt: stamp, projectedAt: stamp,
                projectedRows: 5)],
            CollectionScheduler.SchedulerHealthSnapshot.Unavailable("qinglongUnavailable", "凭据不可用"));
        assert(!schedulerDown.Scheduler.Readable && schedulerDown.Scheduler.TaskCount is null &&
               schedulerDown.Scheduler.Reason!.Contains("凭据不可用") && schedulerDown.Summary.TaskCount is null &&
               schedulerDown.Rows.All(row => row.TaskCount is null) && schedulerDown.Rows[0].State == "succeeded",
            "An unreadable scheduler is reported as such: task counts stay null and no row is inferred from it");

        // ---------------------------------------------------------------- watchlist expectation metadata
        var expectationsSql = OperationsStore.ExpectationsSql;
        assert(expectationsSql.StartsWith("SELECT ", StringComparison.Ordinal) &&
               expectationsSql.Contains("jsonb_array_length(c.enabled_pairs)") &&
               expectationsSql.Contains("count(*) FILTER (WHERE enabled)") &&
               expectationsSql.Contains("FROM ops.keyword_monitor_configuration c") &&
               expectationsSql.Contains("FROM ops.competitor_monitor_configuration") &&
               // The authoritative liveness comes from the same soft-removal columns the collectors read, so a removed
               // project or site is not an expected scope any more.
               expectationsSql.Contains("JOIN ops.project p ON p.project_id", StringComparison.Ordinal) &&
               expectationsSql.Contains("JOIN ops.project_site s ON s.project_id", StringComparison.Ordinal) &&
               expectationsSql.Contains("p.removed_at IS NULL AND s.removed_at IS NULL", StringComparison.Ordinal) &&
               expectationsSql.Contains("AS active", StringComparison.Ordinal) &&
               !expectationsSql.Contains("secret", StringComparison.OrdinalIgnoreCase) &&
               !expectationsSql.Contains("credential", StringComparison.OrdinalIgnoreCase) &&
               !expectationsSql.Contains("INSERT", StringComparison.OrdinalIgnoreCase) &&
               !expectationsSql.Contains("UPDATE ", StringComparison.OrdinalIgnoreCase),
            "The watchlist expectation is a read-only count/boolean query on the two monitor configurations plus the "
                + "project/site liveness flags");

        // ---------------------------------------------------------------- migration + read-only SQL contract
        static string? MigrationText(string name)
        {
            var directory = new DirectoryInfo(AppContext.BaseDirectory);
            while (directory is not null &&
                   !Directory.Exists(Path.Combine(directory.FullName, "database", "migrations")))
                directory = directory.Parent;
            if (directory is null) return null;
            var path = Path.Combine(directory.FullName, "database", "migrations", name);
            return File.Exists(path) ? File.ReadAllText(path) : null;
        }
        var migration = MigrationText("0034_collection_health.sql");
        assert(migration is not null && migration.Contains("BEGIN;") && migration.Contains("COMMIT;") &&
               migration.Contains("SET LOCAL lock_timeout") &&
               migration.Contains("SET LOCAL statement_timeout") &&
               migration.Contains("CREATE VIEW mart.collection_health_interface") &&
               migration.Contains("GRANT SELECT ON mart.collection_health_interface TO yfn_reader;") &&
               !migration.Contains("GRANT SELECT ON raw.") && !migration.Contains("INSERT INTO") &&
               !migration.Contains("jsonb") && !migration.Contains("error_message") &&
               migration.Contains("latest_is_published") && migration.Contains("projection_warning_count"),
            "0034 is transactional and guarded, grants the one mart view to yfn_reader only and exposes no payload/request/error body");
        assert(ErpViewSql.Contains("FROM mart.collection_health_interface") && !ErpViewSql.Contains("raw.") &&
               !ErpViewSql.Contains("core.") && ErpViewSql.Contains("latest_is_published") &&
               EvidenceStatements.All(sql => sql.StartsWith("SELECT ", StringComparison.Ordinal)) &&
               EvidenceStatements.All(sql => !sql.Contains("INSERT", StringComparison.OrdinalIgnoreCase)),
            "Collection health reads only mart views at request time: no raw/core table, no write and no reconcile path");
    }

    // Counts any outgoing request so a refused credential can be proven to make no call at all.
    private sealed class RecordingHandler : HttpMessageHandler
    {
        public int Calls { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            Calls++;
            return Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.OK));
        }
    }

    // Captures the outgoing User-Agent and answers a fixed status/body, so the provider error identity can be checked
    // without any network access.
    private sealed class StatusHandler : HttpMessageHandler
    {
        private readonly System.Net.HttpStatusCode _status;
        private readonly string _body;

        public StatusHandler(System.Net.HttpStatusCode status, string body)
        {
            _status = status;
            _body = body;
        }

        public int Calls { get; private set; }
        public string? LastUserAgent { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            Calls++;
            LastUserAgent = request.Headers.TryGetValues("User-Agent", out var values)
                ? string.Join(" ", values)
                : null;
            return Task.FromResult(new HttpResponseMessage(_status)
            {
                Content = new StringContent(_body, System.Text.Encoding.UTF8, "application/json"),
            });
        }
    }

    // Answers a non-success status with a body that carries no Content-Length (what the client sees for a chunked reply)
    // and records how many bytes the caller actually pulled, so the error reader's own stream bound is verified rather
    // than assumed from a header.
    private sealed class ChunkedStatusHandler : HttpMessageHandler
    {
        private readonly System.Net.HttpStatusCode _status;
        private readonly CountingStream _stream;

        public ChunkedStatusHandler(System.Net.HttpStatusCode status, byte[] body)
        {
            _status = status;
            _stream = new CountingStream(body);
        }

        public long? SentContentLength { get; private set; }
        public long BytesServed => _stream.BytesRead;
        public bool ContentLengthWasAbsent => SentContentLength is null;

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            var content = new StreamContent(_stream);
            content.Headers.ContentLength = null;
            SentContentLength = content.Headers.ContentLength;
            return Task.FromResult(new HttpResponseMessage(_status) { Content = content });
        }
    }

    // Read-only counting body stream: the counter stays readable after the response (and the stream) is disposed, so the
    // check can prove the error reader stopped at its own bound instead of reading a whole oversized body.
    private sealed class CountingStream(byte[] body) : Stream
    {
        private readonly MemoryStream _inner = new(body, writable: false);

        public long BytesRead { get; private set; }

        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => body.Length;
        public override long Position
        {
            get => BytesRead;
            set => throw new NotSupportedException();
        }

        public override int Read(byte[] buffer, int offset, int count)
        {
            var read = _inner.Read(buffer, offset, count);
            BytesRead += read;
            return read;
        }

        public override int Read(Span<byte> buffer)
        {
            var read = _inner.Read(buffer);
            BytesRead += read;
            return read;
        }

        public override void Flush() { }
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }
}
