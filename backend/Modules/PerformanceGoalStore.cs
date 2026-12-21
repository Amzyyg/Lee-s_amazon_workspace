using System.Globalization;
using System.Text.Json;
using Npgsql;
using NpgsqlTypes;

[assembly: System.Runtime.CompilerServices.InternalsVisibleTo("Yfn.Workbench.Checks")]

namespace Yfn.Workbench.Api.Modules;

// Rows read back from ops.performance_goal_*; the API never invents a person, a month or an amount on read.
public sealed record GoalPersonRow(string PersonId, string DisplayName, string State, long Revision,
    DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt);

public sealed record GoalIdentityRow(string MappingId, string PersonId, string SourceAccount, string OwnerName,
    DateOnly FromMonth, DateOnly? ToMonth);

public sealed record GoalPlanRow(int Year, string PersonId, int[] Months, long Revision, DateTimeOffset UpdatedAt);

public sealed record GoalTargetRow(int Year, int Month, string PersonId, decimal? SalesTarget, decimal? ProfitTarget,
    string State, string? TransferId, string? TransferredToPersonId);

public sealed record GoalAuditRow(long AuditId, DateTimeOffset OccurredAt, string Actor, string Action, int? Year,
    int? Month, string? PersonId, string? RelatedPersonId, long? Revision, string Reason, string? BeforeJson,
    string? AfterJson);

public sealed record GoalAuditPage(GoalAuditRow[] Rows, bool HasMore);

public sealed record GoalAuditFilter(int? Year, string? PersonId, string? Action, int Limit, int Offset, string? Operator = null);

public sealed record GoalRosterEntry(string PersonId, int[] Months, long? Revision);

public sealed record GoalTargetCell(int Month, decimal? SalesTarget, decimal? ProfitTarget);

public sealed record QuarterSheetRowWrite(string Operator, long ExpectedRevision, IReadOnlyList<GoalTargetCell> Cells);

public sealed record GoalTargetEntry(string PersonId, long? Revision, GoalTargetCell[] Cells);

public sealed record GoalTargetSaveResult(GoalPlanRow[] Plans, GoalTargetRow[] Targets);

public sealed record GoalTransferWrite(string FromPersonId, string ToPersonId, DateOnly FromMonth,
    DateOnly ThroughMonth, string Reason, long? FromRevision, long? ToRevision);

public sealed record GoalTransferResult(string TransferId, int Year, string FromPersonId, string ToPersonId,
    DateOnly FromMonth, DateOnly ThroughMonth, GoalTargetCell[] Cells, GoalPlanRow SourcePlan,
    GoalPlanRow DestinationPlan, GoalPlanRow[] Plans);

// 409: the write lost against a concurrent change, or the requested operation would overwrite/duplicate recorded
// truth. `Context` carries the current revision or the offending months so the UI can explain it.
public sealed class PerformanceGoalConflictException(string code, string message, object? context = null)
    : Exception(message)
{
    public string Code { get; } = code;
    public object? Context { get; } = context;
}

public sealed record GoalYearRow(int Year, int People, int Participating);

// Everything a quarter sheet reads in one consistent snapshot: the directory, this year's plans and targets, and the
// stored roster sources (every saved quarter snapshot plus every frozen seed name) needed to resolve any requested
// quarter, including a prior-year reference quarter.
public sealed record GoalQuarterSnapshot(List<GoalPersonRow> People, List<GoalPlanRow> Plans, List<GoalTargetRow> Targets,
    List<QuarterRosterSnapshot> Rosters, List<QuarterRosterSeedEntry> Seeds);

public sealed record GoalIdentityResult(GoalIdentityRow Identity, long PersonRevision);

// 400: the body is shaped correctly but the values cannot be applied (e.g. a missing revision on an existing plan,
// or a transfer that is not in the unstarted future). Kept separate from conflicts so the status is honest.
public sealed class PerformanceGoalValidationException(string code, string message) : Exception(message)
{
    public string Code { get; } = code;
}

public sealed class PerformanceGoalNotFoundException(string code, string message) : Exception(message)
{
    public string Code { get; } = code;
}

// Persistence of the goals module. Goals, membership, transfers and audit live in the dedicated configuration
// connection (same role as the operations dashboard: yfn_ops_app); actuals are NOT read here - they are read from
// mart through the Workbench reader so a writer role never gains a business read and the reader never gains a write.
//
// Every write opens one transaction and appends its audit row before committing, so a target/membership/transfer
// change and its before/after evidence can never disagree. Missing tables or missing grants surface as an explicit
// 503 (see Map), never as an empty configuration that looks like "no goals yet".
public sealed class PerformanceGoalStore
{
    private readonly OperationsStore _operations;

    public PerformanceGoalStore(OperationsStore operations) => _operations = operations;

    public bool Available => _operations.Available;

    public string? Problem => _operations.Problem;

    private static async Task<T> Map<T>(Func<Task<T>> action)
    {
        try
        {
            return await action();
        }
        catch (PostgresException ex) when (ex.SqlState == "42P01")
        {
            throw new OperationsStore.StoreUnavailableException(
                "性能目标数据表尚未创建（0029 迁移未执行）。请按 docs/performance-goals.md 执行 0029 迁移后重试。");
        }
        catch (PostgresException ex) when (ex.SqlState == "42501")
        {
            throw new OperationsStore.StoreUnavailableException(
                "配置写入角色缺少性能目标表的预期权限（0029 迁移授权）。请核对 yfn_ops_app 的授权。");
        }
    }

    private string RequireProblem() => _operations.Problem ?? "配置写入连接不可用。";

    // ------------------------------------------------------------------ reads

    public Task<List<GoalPersonRow>> ListPersonsAsync(CancellationToken ct) => Map(async () =>
    {
        if (!Available) throw new OperationsStore.StoreUnavailableException(RequireProblem());
        await using var connection = await _operations.OpenAsync(ct);
        return await ReadPersonsAsync(connection, null, ct);
    });

    internal Task<(List<GoalPersonRow> People, List<GoalPlanRow> Plans, List<GoalTargetRow> Targets)> ReadQuarterTargetsAsync(
        int year, CancellationToken ct) => Map(async () =>
    {
        if (!Available) throw new OperationsStore.StoreUnavailableException(RequireProblem());
        await using var connection = await _operations.OpenAsync(ct);
        await using var tx = await connection.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var people = await ReadPersonsAsync(connection, tx, ct);
        var plans = await ReadPlansAsync(connection, tx, year, ct);
        var targets = await ReadTargetsAsync(connection, tx, year, ct);
        await tx.CommitAsync(ct);
        return (people, plans, targets);
    });

    // The whole quarter sheet in one repeatable-read snapshot: people, this year's plans and targets, and every stored
    // roster source. Which roster a quarter (or a prior-year reference quarter) actually uses stays a pure decision in
    // PerformanceQuarterRules. ReadQuarterTargetsAsync keeps its signature for existing callers.
    internal Task<GoalQuarterSnapshot> ReadQuarterSnapshotAsync(int year, CancellationToken ct) => Map(async () =>
    {
        if (!Available) throw new OperationsStore.StoreUnavailableException(RequireProblem());
        await using var connection = await _operations.OpenAsync(ct);
        await using var tx = await connection.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var people = await ReadPersonsAsync(connection, tx, ct);
        var plans = await ReadPlansAsync(connection, tx, year, ct);
        var targets = await ReadTargetsAsync(connection, tx, year, ct);
        var (rosters, seeds) = await ReadRosterSourcesAsync(connection, tx, ct);
        await tx.CommitAsync(ct);
        return new GoalQuarterSnapshot(people, plans, targets, rosters, seeds);
    });

    // Roster sources on a caller-supplied transaction, so a save resolves the predecessor it is about to change inside
    // its own snapshot instead of opening a second connection that could see a different one.
    internal static async Task<(List<QuarterRosterSnapshot> Rosters, List<QuarterRosterSeedEntry> Seeds)>
        ReadRosterSourcesAsync(NpgsqlConnection connection, NpgsqlTransaction? tx, CancellationToken ct)
    {
        var rosters = new List<QuarterRosterSnapshot>();
        await using (var command = new NpgsqlCommand(
            "SELECT year, quarter, revision, active_names, removed_names FROM ops.performance_goal_quarter_roster " +
            "ORDER BY year, quarter", connection, tx))
        {
            await using var reader = await command.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
                rosters.Add(new QuarterRosterSnapshot(reader.GetInt32(0), reader.GetInt16(1), reader.GetInt64(2),
                    reader.GetFieldValue<string[]>(3), reader.GetFieldValue<string[]>(4)));
        }

        var seeds = new List<QuarterRosterSeedEntry>();
        await using (var command = new NpgsqlCommand(
            "SELECT seed_year, operator_name FROM ops.performance_goal_roster_seed ORDER BY seed_year, operator_name",
            connection, tx))
        {
            await using var reader = await command.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
                seeds.Add(new QuarterRosterSeedEntry(reader.GetInt32(0), reader.GetString(1)));
        }

        return (rosters, seeds);
    }

    private static async Task<List<GoalPersonRow>> ReadPersonsAsync(NpgsqlConnection connection, NpgsqlTransaction? tx, CancellationToken ct)
    {
        await using var command = new NpgsqlCommand(
            "SELECT person_id, display_name, state, revision, created_at, updated_at " +
            "FROM ops.performance_goal_person ORDER BY created_at ASC, person_id ASC", connection, tx);
        await using var reader = await command.ExecuteReaderAsync(ct);
        var rows = new List<GoalPersonRow>();
        while (await reader.ReadAsync(ct))
            rows.Add(new GoalPersonRow(reader.GetString(0), reader.GetString(1), reader.GetString(2),
                reader.GetInt64(3), reader.GetFieldValue<DateTimeOffset>(4), reader.GetFieldValue<DateTimeOffset>(5)));
        return rows;
    }

    public Task<List<GoalIdentityRow>> ListSourceIdentitiesAsync(CancellationToken ct) => Map(async () =>
    {
        if (!Available) throw new OperationsStore.StoreUnavailableException(RequireProblem());
        await using var connection = await _operations.OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "SELECT mapping_id, person_id, source_account, owner_name, from_month, to_month " +
            "FROM ops.performance_goal_source_identity ORDER BY person_id, source_account, owner_name, from_month", connection);
        await using var reader = await command.ExecuteReaderAsync(ct);
        var rows = new List<GoalIdentityRow>();
        while (await reader.ReadAsync(ct))
            rows.Add(new GoalIdentityRow(reader.GetString(0), reader.GetString(1), reader.GetString(2),
                reader.GetString(3), reader.GetFieldValue<DateOnly>(4),
                reader.IsDBNull(5) ? null : reader.GetFieldValue<DateOnly>(5)));
        return rows;
    });

    public Task<List<GoalPlanRow>> ListPlanRowsAsync(int year, CancellationToken ct) => Map(async () =>
    {
        if (!Available) throw new OperationsStore.StoreUnavailableException(RequireProblem());
        await using var connection = await _operations.OpenAsync(ct);
        return await ReadPlansAsync(connection, null, year, ct);
    });

    public Task<List<GoalTargetRow>> ListTargetsAsync(int year, CancellationToken ct) => Map(async () =>
    {
        if (!Available) throw new OperationsStore.StoreUnavailableException(RequireProblem());
        await using var connection = await _operations.OpenAsync(ct);
        return await ReadTargetsAsync(connection, null, year, ct);
    });

    // Years that already carry a plan row, so the year selector never invents a history that is not stored.
    public Task<List<GoalYearRow>> ListPlanYearsAsync(CancellationToken ct) => Map(async () =>
    {
        if (!Available) throw new OperationsStore.StoreUnavailableException(RequireProblem());
        await using var connection = await _operations.OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "SELECT year, count(*)::int AS people, count(*) FILTER (WHERE cardinality(months) > 0)::int AS participating " +
            "FROM ops.performance_goal_plan GROUP BY year ORDER BY year DESC", connection);
        await using var reader = await command.ExecuteReaderAsync(ct);
        var rows = new List<GoalYearRow>();
        while (await reader.ReadAsync(ct))
            rows.Add(new GoalYearRow(reader.GetInt32(0), reader.GetInt32(1), reader.GetInt32(2)));
        return rows;
    });

    // Years that already carry a stored quarter roster, so QuarterContext can offer them without the annual roster years
    // above changing.
    public Task<List<int>> ListRosterYearsAsync(CancellationToken ct) => Map(async () =>
    {
        if (!Available) throw new OperationsStore.StoreUnavailableException(RequireProblem());
        await using var connection = await _operations.OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "SELECT DISTINCT year FROM ops.performance_goal_quarter_roster ORDER BY year DESC", connection);
        await using var reader = await command.ExecuteReaderAsync(ct);
        var years = new List<int>();
        while (await reader.ReadAsync(ct)) years.Add(reader.GetInt32(0));
        return years;
    });

    public Task<GoalAuditPage> QueryAuditAsync(GoalAuditFilter filter, CancellationToken ct) => Map(async () =>
    {
        if (!Available) throw new OperationsStore.StoreUnavailableException(RequireProblem());
        await using var connection = await _operations.OpenAsync(ct);
        var sql = "SELECT audit_id, occurred_at, actor, action, year, month, person_id, related_person_id, revision, " +
                  "reason, before::text, after::text FROM ops.performance_goal_audit a WHERE true";
        await using var command = new NpgsqlCommand { Connection = connection };
        if (filter.Year is { } year)
        {
            sql += " AND year = @year";
            command.Parameters.AddWithValue("year", year);
        }
        if (filter.PersonId is { } personId)
        {
            sql += " AND (person_id = @personId OR related_person_id = @personId)";
            command.Parameters.AddWithValue("personId", personId);
        }
        if (filter.Action is { } action)
        {
            sql += " AND action = @action";
            command.Parameters.AddWithValue("action", action);
        }
        if (filter.Operator is { } name)
        {
            sql += " AND (EXISTS (SELECT 1 FROM ops.performance_goal_person p WHERE p.person_id = a.person_id " +
                   "AND p.display_name = @operator) OR a.before->>'operator' = @operator OR a.after->>'operator' = @operator)";
            command.Parameters.AddWithValue("operator", name);
        }
        sql += " ORDER BY occurred_at DESC, audit_id DESC LIMIT @take OFFSET @skip";
        command.CommandText = sql;
        command.Parameters.AddWithValue("take", filter.Limit + 1);
        command.Parameters.AddWithValue("skip", filter.Offset);
        await using var reader = await command.ExecuteReaderAsync(ct);
        var rows = new List<GoalAuditRow>();
        while (await reader.ReadAsync(ct))
            rows.Add(new GoalAuditRow(reader.GetInt64(0), reader.GetFieldValue<DateTimeOffset>(1), reader.GetString(2),
                reader.GetString(3), reader.IsDBNull(4) ? null : reader.GetInt32(4),
                reader.IsDBNull(5) ? null : (int)reader.GetInt16(5),
                reader.IsDBNull(6) ? null : reader.GetString(6), reader.IsDBNull(7) ? null : reader.GetString(7),
                reader.IsDBNull(8) ? null : reader.GetInt64(8), reader.GetString(9),
                reader.IsDBNull(10) ? null : reader.GetString(10), reader.IsDBNull(11) ? null : reader.GetString(11)));
        var hasMore = rows.Count > filter.Limit;
        return new GoalAuditPage(hasMore ? rows.Take(filter.Limit).ToArray() : [.. rows], hasMore);
    });

    private static async Task<List<GoalPlanRow>> ReadPlansAsync(NpgsqlConnection connection, NpgsqlTransaction? tx,
        int year, CancellationToken ct, string[]? ids = null)
    {
        await using var command = new NpgsqlCommand(
            "SELECT year, person_id, months, revision, updated_at FROM ops.performance_goal_plan " +
            "WHERE year = @year" + (ids is null ? " ORDER BY person_id" : " AND person_id = ANY(@ids) ORDER BY person_id FOR UPDATE"), connection, tx);
        command.Parameters.AddWithValue("year", year);
        if (ids is not null) command.Parameters.AddWithValue("ids", ids);
        await using var reader = await command.ExecuteReaderAsync(ct);
        var rows = new List<GoalPlanRow>();
        while (await reader.ReadAsync(ct))
            rows.Add(new GoalPlanRow(reader.GetInt32(0), reader.GetString(1),
                reader.GetFieldValue<short[]>(2).Select(month => (int)month).ToArray(), reader.GetInt64(3),
                reader.GetFieldValue<DateTimeOffset>(4)));
        return rows;
    }

    private static async Task<List<GoalTargetRow>> ReadTargetsAsync(NpgsqlConnection connection,
        NpgsqlTransaction? tx, int year, CancellationToken ct, string[]? ids = null)
    {
        await using var command = new NpgsqlCommand(
            "SELECT year, month, person_id, sales_target, profit_target, state, transfer_id, transferred_to_person_id " +
            "FROM ops.performance_goal_target WHERE year = @year" + (ids is null ? "" : " AND person_id = ANY(@ids)") +
            " ORDER BY person_id, month", connection, tx);
        command.Parameters.AddWithValue("year", year);
        if (ids is not null) command.Parameters.AddWithValue("ids", ids);
        await using var reader = await command.ExecuteReaderAsync(ct);
        var rows = new List<GoalTargetRow>();
        while (await reader.ReadAsync(ct))
            rows.Add(new GoalTargetRow(reader.GetInt32(0), reader.GetInt16(1), reader.GetString(2),
                reader.IsDBNull(3) ? null : reader.GetDecimal(3), reader.IsDBNull(4) ? null : reader.GetDecimal(4),
                reader.GetString(5), reader.IsDBNull(6) ? null : reader.GetString(6),
                reader.IsDBNull(7) ? null : reader.GetString(7)));
        return rows;
    }

    private static async Task<GoalPersonRow?> FindPersonAsync(NpgsqlConnection connection, NpgsqlTransaction? tx,
        string personId, bool forUpdate, CancellationToken ct)
    {
        await using var command = new NpgsqlCommand(
            "SELECT person_id, display_name, state, revision, created_at, updated_at FROM ops.performance_goal_person " +
            "WHERE person_id = @id" + (forUpdate ? " FOR UPDATE" : ""), connection, tx);
        command.Parameters.AddWithValue("id", personId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct)
            ? new GoalPersonRow(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetInt64(3),
                reader.GetFieldValue<DateTimeOffset>(4), reader.GetFieldValue<DateTimeOffset>(5))
            : null;
    }

    private static async Task<List<GoalIdentityRow>> ReadClaimsAsync(NpgsqlConnection connection, NpgsqlTransaction? tx,
        string? personId, string? account, string? owner, CancellationToken ct)
    {
        var sql = "SELECT mapping_id, person_id, source_account, owner_name, from_month, to_month " +
                  "FROM ops.performance_goal_source_identity WHERE true";
        await using var command = new NpgsqlCommand { Connection = connection, Transaction = tx };
        if (personId is not null)
        {
            sql += " AND person_id = @person";
            command.Parameters.AddWithValue("person", personId);
        }
        if (account is not null && owner is not null)
        {
            sql += " AND source_account = @account AND owner_name = @owner";
            command.Parameters.AddWithValue("account", account);
            command.Parameters.AddWithValue("owner", owner);
        }
        sql += " ORDER BY person_id, source_account, owner_name, from_month";
        command.CommandText = sql;
        await using var reader = await command.ExecuteReaderAsync(ct);
        var rows = new List<GoalIdentityRow>();
        while (await reader.ReadAsync(ct))
            rows.Add(new GoalIdentityRow(reader.GetString(0), reader.GetString(1), reader.GetString(2),
                reader.GetString(3), reader.GetFieldValue<DateOnly>(4),
                reader.IsDBNull(5) ? null : reader.GetFieldValue<DateOnly>(5)));
        return rows;
    }

    // ------------------------------------------------------------------ person directory

    public Task<GoalPersonRow> CreatePersonAsync(string displayName, string reason, CancellationToken ct) => Map(async () =>
    {
        if (!Available) throw new OperationsStore.StoreUnavailableException(RequireProblem());
        var personId = "pgp_" + Guid.NewGuid().ToString("N");
        var now = DateTimeOffset.UtcNow;
        await using var connection = await _operations.OpenAsync(ct);
        await using var tx = await connection.BeginTransactionAsync(ct);
        displayName = displayName.Trim(' ');
        await LockOperatorsAsync(connection, tx, [displayName], ct);
        await using (var insert = new NpgsqlCommand(
            "INSERT INTO ops.performance_goal_person (person_id, display_name, state, revision, created_at, updated_at) " +
            "VALUES (@id, @name, 'active', 1, @now, @now)", connection, tx))
        {
            insert.Parameters.AddWithValue("id", personId);
            insert.Parameters.AddWithValue("name", displayName);
            insert.Parameters.AddWithValue("now", now);
            await insert.ExecuteNonQueryAsync(ct);
        }
        await AppendAuditAsync(connection, tx, "personCreated", null, null, personId, null, 1, reason,
            null, Json(new { displayName, state = "active", revision = 1 }), ct);
        await tx.CommitAsync(ct);
        return new GoalPersonRow(personId, displayName, "active", 1, now, now);
    });

    public Task<GoalPersonRow> UpdatePersonAsync(string personId, long? expectedRevision, string? displayName,
        string? state, string reason, CancellationToken ct) => Map(async () =>
    {
        if (!Available) throw new OperationsStore.StoreUnavailableException(RequireProblem());
        var now = DateTimeOffset.UtcNow;
        await using var connection = await _operations.OpenAsync(ct);
        await using var tx = await connection.BeginTransactionAsync(ct);
        var observed = await FindPersonAsync(connection, tx, personId, false, ct)
            ?? throw new PerformanceGoalNotFoundException("personNotFound", "人员不存在。");
        displayName = displayName?.Trim(' ');
        await LockOperatorsAsync(connection, tx, [observed.DisplayName, displayName ?? observed.DisplayName], ct);
        var person = await FindPersonAsync(connection, tx, personId, true, ct)
            ?? throw new PerformanceGoalNotFoundException("personNotFound", "人员不存在。");
        if (observed.DisplayName != person.DisplayName)
            throw new PerformanceGoalConflictException("staleRevision", "人员名称已变化，请刷新后重试。",
                new { personId, year = (int?)null, currentRevision = person.Revision });
        CheckRevision(person.Revision, expectedRevision, "修改人员必须提供当前 revision。",
            new { personId, year = (int?)null, currentRevision = person.Revision });
        var newName = displayName ?? person.DisplayName;
        var newState = state ?? person.State;
        if (newName == person.DisplayName && newState == person.State)
        {
            await tx.CommitAsync(ct);
            return person;
        }
        await using (var update = new NpgsqlCommand(
            "UPDATE ops.performance_goal_person SET display_name = @name, state = @state, revision = revision + 1, " +
            "updated_at = @now WHERE person_id = @id", connection, tx))
        {
            update.Parameters.AddWithValue("name", newName);
            update.Parameters.AddWithValue("state", newState);
            update.Parameters.AddWithValue("now", now);
            update.Parameters.AddWithValue("id", personId);
            await update.ExecuteNonQueryAsync(ct);
        }
        await AppendAuditAsync(connection, tx, "personUpdated", null, null, personId, null, person.Revision + 1, reason,
            Json(new { displayName = person.DisplayName, state = person.State, revision = person.Revision }),
            Json(new { displayName = newName, state = newState, revision = person.Revision + 1 }), ct);
        await tx.CommitAsync(ct);
        return person with { DisplayName = newName, State = newState, Revision = person.Revision + 1, UpdatedAt = now };
    });

    public Task<GoalIdentityResult> AddSourceIdentityAsync(string personId, long? expectedRevision, string sourceAccount,
        string ownerName, DateOnly fromMonth, DateOnly? toMonth, string reason, CancellationToken ct) => Map(async () =>
    {
        if (!Available) throw new OperationsStore.StoreUnavailableException(RequireProblem());
        var now = DateTimeOffset.UtcNow;
        await using var connection = await _operations.OpenAsync(ct);
        await using var tx = await connection.BeginTransactionAsync(ct);
        var person = await FindPersonAsync(connection, tx, personId, true, ct)
            ?? throw new PerformanceGoalNotFoundException("personNotFound", "人员不存在。");
        CheckRevision(person.Revision, expectedRevision, "修改人员必须提供当前 revision。",
            new { personId, year = (int?)null, currentRevision = person.Revision });

        // The overlap check below is a read-then-insert, so it is only exact if every writer of this exact identity
        // serializes here first. The transaction-scoped advisory lock is shared by all connections of every process and
        // released by COMMIT/ROLLBACK, so two different people cannot both see a free window and both insert.
        await LockIdentityAsync(connection, tx, sourceAccount, ownerName, ct);

        var existing = await ReadClaimsAsync(connection, tx, null, sourceAccount, ownerName, ct);
        foreach (var claim in existing)
        {
            if (!Overlaps(claim.FromMonth, claim.ToMonth, fromMonth, toMonth)) continue;
            throw new PerformanceGoalConflictException("sourceIdentityOverlap",
                "该来源账户与历史负责人在同一业务月份已被（同一或其他人员的）声明占用，请先结束旧声明或换一个起始月份。",
                new
                {
                    personId = claim.PersonId, mappingId = claim.MappingId, fromMonth = PerformanceGoals.FormatMonth(claim.FromMonth),
                    toMonth = claim.ToMonth is { } claimTo ? PerformanceGoals.FormatMonth(claimTo) : null,
                });
        }

        var mappingId = "pgi_" + Guid.NewGuid().ToString("N");
        await using (var insert = new NpgsqlCommand(
            "INSERT INTO ops.performance_goal_source_identity (mapping_id, person_id, source_account, owner_name, " +
            "from_month, to_month, created_at, updated_at) VALUES (@id, @person, @account, @owner, @from, @to, @now, @now)",
            connection, tx))
        {
            insert.Parameters.AddWithValue("id", mappingId);
            insert.Parameters.AddWithValue("person", personId);
            insert.Parameters.AddWithValue("account", sourceAccount);
            insert.Parameters.AddWithValue("owner", ownerName);
            insert.Parameters.AddWithValue("from", fromMonth);
            insert.Parameters.AddWithValue("to", (object?)toMonth ?? DBNull.Value);
            insert.Parameters.AddWithValue("now", now);
            await insert.ExecuteNonQueryAsync(ct);
        }
        await BumpPersonRevisionAsync(connection, tx, personId, now, ct);
        var claims = await ReadClaimsAsync(connection, tx, personId, sourceAccount, ownerName, ct);
        await AppendAuditAsync(connection, tx, "sourceIdentityAdded", null, null, personId, null, person.Revision + 1,
            reason,
            Json(new { claims = existing.Select(ClaimJson).ToArray() }),
            Json(new { claims = claims.Select(ClaimJson).ToArray() }), ct);
        await tx.CommitAsync(ct);
        return new GoalIdentityResult(claims.First(claim => claim.MappingId == mappingId), person.Revision + 1);
    });

    public Task<GoalIdentityResult> EndSourceIdentityAsync(string personId, string mappingId, long? expectedRevision,
        DateOnly lastClaimedMonth, string reason, CancellationToken ct) => Map(async () =>
    {
        if (!Available) throw new OperationsStore.StoreUnavailableException(RequireProblem());
        var now = DateTimeOffset.UtcNow;
        await using var connection = await _operations.OpenAsync(ct);
        await using var tx = await connection.BeginTransactionAsync(ct);
        var person = await FindPersonAsync(connection, tx, personId, true, ct)
            ?? throw new PerformanceGoalNotFoundException("personNotFound", "人员不存在。");
        CheckRevision(person.Revision, expectedRevision, "修改人员必须提供当前 revision。",
            new { personId, year = (int?)null, currentRevision = person.Revision });

        GoalIdentityRow mapping;
        await using (var command = new NpgsqlCommand(
            "SELECT mapping_id, person_id, source_account, owner_name, from_month, to_month " +
            "FROM ops.performance_goal_source_identity WHERE mapping_id = @id AND person_id = @person",
            connection, tx))
        {
            command.Parameters.AddWithValue("id", mappingId);
            command.Parameters.AddWithValue("person", personId);
            await using var reader = await command.ExecuteReaderAsync(ct);
            if (!await reader.ReadAsync(ct))
                throw new PerformanceGoalNotFoundException("identityNotFound", "历史销售身份声明不存在。");
            mapping = new GoalIdentityRow(reader.GetString(0), reader.GetString(1), reader.GetString(2),
                reader.GetString(3), reader.GetFieldValue<DateOnly>(4),
                reader.IsDBNull(5) ? null : reader.GetFieldValue<DateOnly>(5));
        }

        // Ending a claim narrows it, so it cannot create a cross-person overlap; it still takes the same identity lock
        // (after the person row, the ordering add/end share) so an add of the same identity either sees the narrowed
        // window or is rejected, and neither path can deadlock on the other's row.
        await LockIdentityAsync(connection, tx, mapping.SourceAccount, mapping.OwnerName, ct);
        if (mapping.ToMonth is not null)
            throw new PerformanceGoalConflictException("identityAlreadyEnded", "该历史销售身份声明已经结束，不能重复结束。",
                new { personId, mappingId });
        if (lastClaimedMonth < mapping.FromMonth)
            throw new PerformanceGoalValidationException("invalidEndMonth", "结束月份不能早于声明的起始月份。");
        var before = mapping;
        await using (var update = new NpgsqlCommand(
            "UPDATE ops.performance_goal_source_identity SET to_month = @to, updated_at = @now " +
            "WHERE mapping_id = @id AND to_month IS NULL", connection, tx))
        {
            update.Parameters.AddWithValue("to", lastClaimedMonth);
            update.Parameters.AddWithValue("now", now);
            update.Parameters.AddWithValue("id", mappingId);
            await update.ExecuteNonQueryAsync(ct);
        }
        await BumpPersonRevisionAsync(connection, tx, personId, now, ct);
        var claims = await ReadClaimsAsync(connection, tx, personId, mapping.SourceAccount, mapping.OwnerName, ct);
        await AppendAuditAsync(connection, tx, "sourceIdentityEnded", null, null, personId, null, person.Revision + 1,
            reason, Json(new { claims = new[] { ClaimJson(before) } }),
            Json(new { claims = claims.Select(ClaimJson).ToArray() }), ct);
        await tx.CommitAsync(ct);
        return new GoalIdentityResult(mapping with { ToMonth = lastClaimedMonth }, person.Revision + 1);
    });

    private static bool Overlaps(DateOnly from1, DateOnly? to1, DateOnly from2, DateOnly? to2) =>
        PerformanceGoalIdentityRules.Overlaps(from1, to1, from2, to2);

    // Transaction-scoped PostgreSQL advisory lock on one exact (source account, historical owner) identity. It is
    // released by COMMIT/ROLLBACK, shared by every connection/process, and derived through the same stable hash function
    // the translation locks use; the namespace-prefixed key guarantees it can never collide with them. Writers take the
    // person row first and then this key, in that order, so two identity paths can queue but never deadlock.
    private static async Task LockIdentityAsync(NpgsqlConnection connection, NpgsqlTransaction tx,
        string sourceAccount, string ownerName, CancellationToken ct)
    {
        await using var command = new NpgsqlCommand(
            "SELECT pg_advisory_xact_lock(hashtextextended(@key, 0))", connection, tx);
        command.Parameters.AddWithValue("key", PerformanceGoalIdentityRules.LockKey(sourceAccount, ownerName));
        await command.ExecuteNonQueryAsync(ct);
    }

    private static void CheckRevision(long current, long? expected, string requiredDetail, object context)
    {
        var state = PerformanceGoalRevisions.State(current, expected);
        if (state == PerformanceGoalRevisions.Required)
            throw new PerformanceGoalValidationException("revisionRequired", requiredDetail);
        if (state == PerformanceGoalRevisions.Stale)
            throw new PerformanceGoalConflictException("staleRevision", "已被其他操作修改，请刷新后重试。", context);
    }

    private static object ClaimJson(GoalIdentityRow claim) => new
    {
        mappingId = claim.MappingId, sourceAccount = claim.SourceAccount, ownerName = claim.OwnerName,
        fromMonth = PerformanceGoals.FormatMonth(claim.FromMonth),
        toMonth = claim.ToMonth is { } to ? PerformanceGoals.FormatMonth(to) : null,
    };

    private static async Task BumpPersonRevisionAsync(NpgsqlConnection connection, NpgsqlTransaction tx,
        string personId, DateTimeOffset now, CancellationToken ct)
    {
        await using var command = new NpgsqlCommand(
            "UPDATE ops.performance_goal_person SET revision = revision + 1, updated_at = @now WHERE person_id = @id",
            connection, tx);
        command.Parameters.AddWithValue("now", now);
        command.Parameters.AddWithValue("id", personId);
        await command.ExecuteNonQueryAsync(ct);
    }

    // ------------------------------------------------------------------ annual roster

    public Task<GoalPlanRow[]> SaveRosterAsync(int year, IReadOnlyList<GoalRosterEntry> entries, string reason,
        CancellationToken ct) => Map(async () =>
    {
        if (!Available) throw new OperationsStore.StoreUnavailableException(RequireProblem());
        var now = DateTimeOffset.UtcNow;
        await using var connection = await _operations.OpenAsync(ct);
        await using var tx = await connection.BeginTransactionAsync(ct);
        await LockPlanYearAsync(connection, tx, year, ct);
        // Lock the whole year first, so a roster change and a target save cannot interleave into a lost update.
        await using (var lockCommand = new NpgsqlCommand(
            "SELECT person_id FROM ops.performance_goal_plan WHERE year = @year FOR UPDATE", connection, tx))
        {
            lockCommand.Parameters.AddWithValue("year", year);
            await lockCommand.ExecuteNonQueryAsync(ct);
        }
        var plans = (await ReadPlansAsync(connection, tx, year, ct)).ToDictionary(plan => plan.PersonId, StringComparer.Ordinal);
        foreach (var entry in entries)
        {
            var person = await FindPersonAsync(connection, tx, entry.PersonId, false, ct)
                ?? throw new PerformanceGoalNotFoundException("personNotFound", "人员不存在。");
            if (!plans.TryGetValue(entry.PersonId, out var plan))
            {
                if (entry.Months.Length == 0) continue;
                if (person.State != "active")
                    throw new PerformanceGoalConflictException("personInactive", "已停用的人员不能被加入年度名单。",
                        new { personId = entry.PersonId, year });
                await using var insert = new NpgsqlCommand(
                    "INSERT INTO ops.performance_goal_plan (year, person_id, months, revision, created_at, updated_at) " +
                    "VALUES (@year, @person, @months, 1, @now, @now)", connection, tx);
                insert.Parameters.AddWithValue("year", year);
                insert.Parameters.AddWithValue("person", entry.PersonId);
                insert.Parameters.AddWithValue("months", NpgsqlDbType.Smallint | NpgsqlDbType.Array,
                    entry.Months.Select(month => (short)month).ToArray());
                insert.Parameters.AddWithValue("now", now);
                await insert.ExecuteNonQueryAsync(ct);
                await AppendAuditAsync(connection, tx, "rosterChanged", year, null, entry.PersonId, null, 1, reason,
                    Json(new { months = Array.Empty<int>(), revision = 0 }),
                    Json(new { months = entry.Months, revision = 1 }), ct);
                plans[entry.PersonId] = new GoalPlanRow(year, entry.PersonId, entry.Months, 1, now);
                continue;
            }
            CheckRevision(plan.Revision, entry.Revision, "修改年度名单必须提供该人员的当前 revision。",
                new { personId = entry.PersonId, year, currentRevision = plan.Revision });
            if (plan.Months.SequenceEqual(entry.Months)) continue;

            var removed = plan.Months.Except(entry.Months).ToArray();
            if (removed.Length > 0)
            {
                await using var check = new NpgsqlCommand(
                    "SELECT month FROM ops.performance_goal_target WHERE year = @year AND person_id = @person " +
                    "AND month = ANY(@months) AND (sales_target IS NOT NULL OR profit_target IS NOT NULL) ORDER BY month",
                    connection, tx);
                check.Parameters.AddWithValue("year", year);
                check.Parameters.AddWithValue("person", entry.PersonId);
                check.Parameters.AddWithValue("months", NpgsqlDbType.Smallint | NpgsqlDbType.Array,
                    removed.Select(month => (short)month).ToArray());
                var blocked = new List<int>();
                await using (var reader = await check.ExecuteReaderAsync(ct))
                    while (await reader.ReadAsync(ct)) blocked.Add(reader.GetInt16(0));
                if (blocked.Count > 0)
                    throw new PerformanceGoalConflictException("monthHasTargets",
                        "这些月份已有目标金额，不能直接取消参与；请先清空目标、改用明确的转移，或把人员留在本年名单。",
                        new { personId = entry.PersonId, year, months = blocked.ToArray() });
            }

            await using (var update = new NpgsqlCommand(
                "UPDATE ops.performance_goal_plan SET months = @months, revision = revision + 1, updated_at = @now " +
                "WHERE year = @year AND person_id = @person", connection, tx))
            {
                update.Parameters.AddWithValue("months", NpgsqlDbType.Smallint | NpgsqlDbType.Array,
                    entry.Months.Select(month => (short)month).ToArray());
                update.Parameters.AddWithValue("now", now);
                update.Parameters.AddWithValue("year", year);
                update.Parameters.AddWithValue("person", entry.PersonId);
                await update.ExecuteNonQueryAsync(ct);
            }
            await AppendAuditAsync(connection, tx, "rosterChanged", year, null, entry.PersonId, null, plan.Revision + 1,
                reason, Json(new { months = plan.Months, revision = plan.Revision }),
                Json(new { months = entry.Months, revision = plan.Revision + 1 }), ct);
            plans[entry.PersonId] = plan with { Months = entry.Months, Revision = plan.Revision + 1, UpdatedAt = now };
        }
        await tx.CommitAsync(ct);
        return plans.Values.OrderBy(plan => plan.PersonId, StringComparer.Ordinal).ToArray();
    });

    // ------------------------------------------------------------------ monthly targets

    public Task<GoalTargetSaveResult> SaveTargetsAsync(int year, IReadOnlyList<GoalTargetEntry> entries, string reason,
        CancellationToken ct) => Map(async () =>
    {
        if (!Available) throw new OperationsStore.StoreUnavailableException(RequireProblem());
        var now = DateTimeOffset.UtcNow;
        await using var connection = await _operations.OpenAsync(ct);
        await using var tx = await connection.BeginTransactionAsync(ct);
        await LockPlanYearAsync(connection, tx, year, ct);
        await using (var lockCommand = new NpgsqlCommand(
            "SELECT person_id FROM ops.performance_goal_plan WHERE year = @year FOR UPDATE", connection, tx))
        {
            lockCommand.Parameters.AddWithValue("year", year);
            await lockCommand.ExecuteNonQueryAsync(ct);
        }
        var plans = (await ReadPlansAsync(connection, tx, year, ct)).ToDictionary(plan => plan.PersonId, StringComparer.Ordinal);
        // Lock every target row of the year: the write is all-or-nothing and must not lose a concurrent cell.
        await using (var lockCommand = new NpgsqlCommand(
            "SELECT target_id FROM ops.performance_goal_target WHERE year = @year FOR UPDATE", connection, tx))
        {
            lockCommand.Parameters.AddWithValue("year", year);
            await lockCommand.ExecuteNonQueryAsync(ct);
        }
        var targets = (await ReadTargetsAsync(connection, tx, year, ct))
            .ToDictionary(target => (target.PersonId, target.Month));

        foreach (var entry in entries)
        {
            if (!plans.TryGetValue(entry.PersonId, out var plan))
                throw new PerformanceGoalConflictException("personNotInYear", "该人员不在所选年度的名单中。",
                    new { personId = entry.PersonId, year });
            CheckRevision(plan.Revision, entry.Revision, "保存目标必须提供该人员的当前 revision。",
                new { personId = entry.PersonId, year, currentRevision = plan.Revision });
            if (entry.Cells.Length == 0) continue;
            if (entry.Cells.Any(cell => !plan.Months.Contains(cell.Month)))
                throw new PerformanceGoalValidationException("monthNotParticipating", "只能填写该人员在当年已选择的月份。");

            var changes = new List<(GoalTargetCell Cell, GoalTargetRow? Before)>();
            foreach (var cell in entry.Cells)
            {
                targets.TryGetValue((entry.PersonId, cell.Month), out var before);
                if (before is { State: "transferred" })
                    throw new PerformanceGoalConflictException("monthTransferred", "该月份的目标已通过转移交给其他人员，不能再直接修改。",
                        new { personId = entry.PersonId, year, months = new[] { cell.Month } });
                if (before is not null && before.SalesTarget == cell.SalesTarget && before.ProfitTarget == cell.ProfitTarget)
                    continue;
                changes.Add((cell, before));
            }
            if (changes.Count == 0) continue;

            foreach (var (cell, _) in changes)
            {
                await using var upsert = new NpgsqlCommand(
                    "INSERT INTO ops.performance_goal_target (target_id, year, month, person_id, sales_target, profit_target, " +
                    "state, created_at, updated_at) VALUES (@id, @year, @month, @person, @sales, @profit, 'active', @now, @now) " +
                    "ON CONFLICT (year, month, person_id) DO UPDATE SET sales_target = EXCLUDED.sales_target, " +
                    "profit_target = EXCLUDED.profit_target, updated_at = EXCLUDED.updated_at", connection, tx);
                upsert.Parameters.AddWithValue("id", "pgt_" + Guid.NewGuid().ToString("N"));
                upsert.Parameters.AddWithValue("year", year);
                upsert.Parameters.AddWithValue("month", (short)cell.Month);
                upsert.Parameters.AddWithValue("person", entry.PersonId);
                upsert.Parameters.Add(new NpgsqlParameter("sales", NpgsqlDbType.Numeric)
                    { Value = (object?)cell.SalesTarget ?? DBNull.Value });
                upsert.Parameters.Add(new NpgsqlParameter("profit", NpgsqlDbType.Numeric)
                    { Value = (object?)cell.ProfitTarget ?? DBNull.Value });
                upsert.Parameters.AddWithValue("now", now);
                await upsert.ExecuteNonQueryAsync(ct);
            }
            await using (var bump = new NpgsqlCommand(
                "UPDATE ops.performance_goal_plan SET revision = revision + 1, updated_at = @now " +
                "WHERE year = @year AND person_id = @person", connection, tx))
            {
                bump.Parameters.AddWithValue("now", now);
                bump.Parameters.AddWithValue("year", year);
                bump.Parameters.AddWithValue("person", entry.PersonId);
                await bump.ExecuteNonQueryAsync(ct);
            }
            var beforeCells = changes.Select(change => new
            {
                month = change.Cell.Month,
                salesTarget = PerformanceGoals.FormatTarget(change.Before?.SalesTarget),
                profitTarget = PerformanceGoals.FormatTarget(change.Before?.ProfitTarget),
            }).ToArray();
            var afterCells = changes.Select(change => new
            {
                month = change.Cell.Month,
                salesTarget = PerformanceGoals.FormatTarget(change.Cell.SalesTarget),
                profitTarget = PerformanceGoals.FormatTarget(change.Cell.ProfitTarget),
            }).ToArray();
            await AppendAuditAsync(connection, tx, "targetsSaved", year, null, entry.PersonId, null, plan.Revision + 1,
                reason, Json(new { revision = plan.Revision, months = beforeCells }),
                Json(new { revision = plan.Revision + 1, months = afterCells }), ct);
            plans[entry.PersonId] = plan with { Revision = plan.Revision + 1, UpdatedAt = now };
        }
        var savedPlans = await ReadPlansAsync(connection, tx, year, ct);
        var savedTargets = await ReadTargetsAsync(connection, tx, year, ct);
        await tx.CommitAsync(ct);
        return new GoalTargetSaveResult([.. savedPlans], [.. savedTargets]);
    });

    // ------------------------------------------------------------------ explicit transfer of unstarted future targets

    public Task<GoalTransferResult> TransferAsync(GoalTransferWrite write, DateOnly today, CancellationToken ct) =>
        Map(async () =>
        {
            if (!Available) throw new OperationsStore.StoreUnavailableException(RequireProblem());
            if (write.FromPersonId == write.ToPersonId)
                throw new PerformanceGoalValidationException("samePerson", "转出与转入必须是不同的人员。");
            if (write.FromMonth.Year != write.ThroughMonth.Year)
                throw new PerformanceGoalValidationException("transferSpansYears",
                    "转移必须发生在同一个自然年度内（年度名单彼此独立）。");
            var firstTransferable = PerformanceGoals.MonthStart(today).AddMonths(1);
            if (write.FromMonth < firstTransferable)
                throw new PerformanceGoalValidationException("transferNotFuture",
                    "只能转移尚未开始的未来月份（不做事中按比例折算，当月及更早的目标不能转移）。");
            if (write.ThroughMonth < write.FromMonth)
                throw new PerformanceGoalValidationException("reversedTransfer", "转移的结束月份早于起始月份。");

            var year = write.FromMonth.Year;
            var months = PerformanceGoals.MonthsBetween(write.FromMonth, write.ThroughMonth)
                .Select(month => month.Month).ToArray();
            var now = DateTimeOffset.UtcNow;
            await using var connection = await _operations.OpenAsync(ct);
            await using var tx = await connection.BeginTransactionAsync(ct);
            await LockPlanYearAsync(connection, tx, year, ct);
            await using (var lockCommand = new NpgsqlCommand(
                "SELECT person_id FROM ops.performance_goal_plan WHERE year = @year FOR UPDATE", connection, tx))
            {
                lockCommand.Parameters.AddWithValue("year", year);
                await lockCommand.ExecuteNonQueryAsync(ct);
            }
            var plans = (await ReadPlansAsync(connection, tx, year, ct)).ToDictionary(plan => plan.PersonId, StringComparer.Ordinal);
            var sourcePlan = plans.GetValueOrDefault(write.FromPersonId)
                ?? throw new PerformanceGoalConflictException("sourceNotParticipating", "转出人员不在该年度名单中。",
                    new { personId = write.FromPersonId, year });
            var destinationPlan = plans.GetValueOrDefault(write.ToPersonId)
                ?? throw new PerformanceGoalConflictException("destinationNotParticipating", "转入人员不在该年度名单中。",
                    new { personId = write.ToPersonId, year });
            // Both plan rows are now locked. Compare both mandatory plan revisions here, before the target rows are
            // read and before any target/membership/transfer/audit change, so a stale UI can never be resolved by
            // silently proceeding from the freshly read revision.
            var revisionGate = PerformanceGoalTransfers.CheckRevisions(
                write.FromPersonId, new GoalTransferRevision(write.FromRevision, sourcePlan.Revision),
                write.ToPersonId, new GoalTransferRevision(write.ToRevision, destinationPlan.Revision));
            if (revisionGate.MissingPersonId is { } missingRevisionPerson)
                throw new PerformanceGoalValidationException(PerformanceGoalTransfers.RevisionRequired,
                    $"转移必须带回转出与转入人员 {year} 年计划的当前 revision（fromRevision / toRevision，正数）。");
            if (revisionGate.StalePersonId is { } staleRevisionPerson)
                throw new PerformanceGoalConflictException(PerformanceGoalTransfers.StaleRevision,
                    "转出或转入人员的年度计划版本已变化（可能已被他处修改），本次转移没有写入任何目标、名单、转移或审计。",
                    new { personId = staleRevisionPerson, year, currentRevision = revisionGate.CurrentRevision });
            await using (var lockCommand = new NpgsqlCommand(
                "SELECT target_id FROM ops.performance_goal_target WHERE year = @year FOR UPDATE", connection, tx))
            {
                lockCommand.Parameters.AddWithValue("year", year);
                await lockCommand.ExecuteNonQueryAsync(ct);
            }
            var targets = (await ReadTargetsAsync(connection, tx, year, ct))
                .Where(target => target.State == "active" && months.Contains(target.Month))
                .ToArray();
            var sourceTargets = targets.Where(target => target.PersonId == write.FromPersonId).ToArray();
            var decision = PerformanceGoalTransfers.Validate(new GoalTransferCheck(months, sourcePlan.Months,
                destinationPlan.Months,
                sourceTargets.Where(target => target.SalesTarget is not null || target.ProfitTarget is not null)
                    .Select(target => target.Month).ToArray(),
                targets.Where(target => target.PersonId == write.ToPersonId &&
                        (target.SalesTarget is not null || target.ProfitTarget is not null))
                    .Select(target => target.Month).ToArray()));
            foreach (var error in decision.Errors)
            {
                switch (error)
                {
                    case PerformanceGoalTransfers.SourceNotParticipating:
                        throw new PerformanceGoalConflictException(error, "转出人员在这些月份没有参与。",
                            new { personId = write.FromPersonId, year, months });
                    case PerformanceGoalTransfers.DestinationNotParticipating:
                        throw new PerformanceGoalConflictException(error,
                            "转入人员没有参与转移区间内的全部月份，请先在年度名单中补齐这些月份。",
                            new { personId = write.ToPersonId, year, months = decision.DestinationMissingMonths });
                    case PerformanceGoalTransfers.DestinationHasTargets:
                        throw new PerformanceGoalConflictException(error,
                            "转入人员在这些未来月份已经有目标金额；为避免覆盖，请先确认并清空或改用其他月份。",
                            new { personId = write.ToPersonId, year, months = decision.DestinationBlockedMonths });
                    default:
                        throw new PerformanceGoalConflictException(PerformanceGoalTransfers.NoTargets,
                            "转移区间内没有可转移的目标金额（全部未填写）。",
                            new { personId = write.FromPersonId, year, months });
                }
            }

            var transferId = "pgx_" + Guid.NewGuid().ToString("N");
            var cells = sourceTargets.OrderBy(target => target.Month).Select(target => new GoalTargetCell(target.Month,
                target.SalesTarget, target.ProfitTarget)).ToArray();
            var cellsJson = Json(cells.Select(cell => new
            {
                month = cell.Month,
                salesTarget = PerformanceGoals.FormatTarget(cell.SalesTarget),
                profitTarget = PerformanceGoals.FormatTarget(cell.ProfitTarget),
            }).ToArray());
            await using (var insert = new NpgsqlCommand(
                "INSERT INTO ops.performance_goal_transfer (transfer_id, year, from_person_id, to_person_id, from_month, " +
                "through_month, reason, actor, cells, created_at) VALUES (@id, @year, @from, @to, @fromMonth, @throughMonth, " +
                "@reason, @actor, @cells, @now)", connection, tx))
            {
                insert.Parameters.AddWithValue("id", transferId);
                insert.Parameters.AddWithValue("year", year);
                insert.Parameters.AddWithValue("from", write.FromPersonId);
                insert.Parameters.AddWithValue("to", write.ToPersonId);
                insert.Parameters.AddWithValue("fromMonth", write.FromMonth);
                insert.Parameters.AddWithValue("throughMonth", write.ThroughMonth);
                insert.Parameters.AddWithValue("reason", write.Reason);
                insert.Parameters.AddWithValue("actor", PerformanceGoals.Actor);
                insert.Parameters.AddWithValue("cells", NpgsqlDbType.Jsonb, cellsJson);
                insert.Parameters.AddWithValue("now", now);
                await insert.ExecuteNonQueryAsync(ct);
            }
            foreach (var target in sourceTargets)
            {
                await using (var mark = new NpgsqlCommand(
                    "UPDATE ops.performance_goal_target SET state = 'transferred', transfer_id = @transfer, " +
                    "transferred_to_person_id = @to, updated_at = @now " +
                    "WHERE year = @year AND month = @month AND person_id = @person AND state = 'active'", connection, tx))
                {
                    mark.Parameters.AddWithValue("transfer", transferId);
                    mark.Parameters.AddWithValue("to", write.ToPersonId);
                    mark.Parameters.AddWithValue("now", now);
                    mark.Parameters.AddWithValue("year", year);
                    mark.Parameters.AddWithValue("month", (short)target.Month);
                    mark.Parameters.AddWithValue("person", write.FromPersonId);
                    await mark.ExecuteNonQueryAsync(ct);
                }
                await using (var upsert = new NpgsqlCommand(
                    "INSERT INTO ops.performance_goal_target (target_id, year, month, person_id, sales_target, profit_target, " +
                    "state, created_at, updated_at) VALUES (@id, @year, @month, @person, @sales, @profit, 'active', @now, @now) " +
                    "ON CONFLICT (year, month, person_id) DO UPDATE SET sales_target = EXCLUDED.sales_target, " +
                    "profit_target = EXCLUDED.profit_target, updated_at = EXCLUDED.updated_at", connection, tx))
                {
                    upsert.Parameters.AddWithValue("id", "pgt_" + Guid.NewGuid().ToString("N"));
                    upsert.Parameters.AddWithValue("year", year);
                    upsert.Parameters.AddWithValue("month", (short)target.Month);
                    upsert.Parameters.AddWithValue("person", write.ToPersonId);
                    upsert.Parameters.Add(new NpgsqlParameter("sales", NpgsqlDbType.Numeric)
                        { Value = (object?)target.SalesTarget ?? DBNull.Value });
                    upsert.Parameters.Add(new NpgsqlParameter("profit", NpgsqlDbType.Numeric)
                        { Value = (object?)target.ProfitTarget ?? DBNull.Value });
                    upsert.Parameters.AddWithValue("now", now);
                    await upsert.ExecuteNonQueryAsync(ct);
                }
            }
            var remaining = decision.SourceRemainingMonths;
            await using (var update = new NpgsqlCommand(
                "UPDATE ops.performance_goal_plan SET months = @months, revision = revision + 1, updated_at = @now " +
                "WHERE year = @year AND person_id = @person", connection, tx))
            {
                update.Parameters.AddWithValue("months", NpgsqlDbType.Smallint | NpgsqlDbType.Array,
                    remaining.Select(month => (short)month).ToArray());
                update.Parameters.AddWithValue("now", now);
                update.Parameters.AddWithValue("year", year);
                update.Parameters.AddWithValue("person", write.FromPersonId);
                await update.ExecuteNonQueryAsync(ct);
            }
            await using (var bump = new NpgsqlCommand(
                "UPDATE ops.performance_goal_plan SET revision = revision + 1, updated_at = @now " +
                "WHERE year = @year AND person_id = @person", connection, tx))
            {
                bump.Parameters.AddWithValue("now", now);
                bump.Parameters.AddWithValue("year", year);
                bump.Parameters.AddWithValue("person", write.ToPersonId);
                await bump.ExecuteNonQueryAsync(ct);
            }
            var evidence = Json(new
            {
                transferId, fromMonth = PerformanceGoals.FormatMonth(write.FromMonth),
                throughMonth = PerformanceGoals.FormatMonth(write.ThroughMonth), cells = cells.Select(cell => new
                {
                    month = cell.Month,
                    salesTarget = PerformanceGoals.FormatTarget(cell.SalesTarget),
                    profitTarget = PerformanceGoals.FormatTarget(cell.ProfitTarget),
                }).ToArray(),
            });
            await AppendAuditAsync(connection, tx, "transferOut", year, null, write.FromPersonId, write.ToPersonId,
                sourcePlan.Revision + 1, write.Reason,
                Json(new { months = sourcePlan.Months, revision = sourcePlan.Revision }), evidence, ct);
            await AppendAuditAsync(connection, tx, "transferIn", year, null, write.ToPersonId, write.FromPersonId,
                destinationPlan.Revision + 1, write.Reason,
                Json(new { months = destinationPlan.Months, revision = destinationPlan.Revision }), evidence, ct);
            var savedPlans = await ReadPlansAsync(connection, tx, year, ct);
            await tx.CommitAsync(ct);
            var updatedSource = savedPlans.First(plan => plan.PersonId == write.FromPersonId);
            var updatedDestination = savedPlans.First(plan => plan.PersonId == write.ToPersonId);
            return new GoalTransferResult(transferId, year, write.FromPersonId, write.ToPersonId, write.FromMonth,
                write.ThroughMonth, cells, updatedSource, updatedDestination, [.. savedPlans]);
        });

    // ------------------------------------------------------------------ audit

    internal static GoalPersonRow Canonical(IEnumerable<GoalPersonRow> people) => people
        .OrderByDescending(p => p.State == "active").ThenBy(p => p.CreatedAt)
        .ThenBy(p => p.PersonId, StringComparer.Ordinal).First();

    private static async Task LockOperatorsAsync(NpgsqlConnection connection, NpgsqlTransaction tx,
        IEnumerable<string> names, CancellationToken ct)
    {
        foreach (var name in names.Select(n => n.Trim(' ')).Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal))
            await LockKeyAsync(connection, tx, PerformanceQuarterRules.OperatorLockKey(name), ct);
    }

    // Serialize all plan writers before locking person rows or touching plan foreign keys.
    private static Task LockPlanYearAsync(NpgsqlConnection connection, NpgsqlTransaction tx, int year, CancellationToken ct) =>
        LockKeyAsync(connection, tx, "ops.performance_goal_plan_year:" + year.ToString(CultureInfo.InvariantCulture), ct);

    private static async Task LockKeyAsync(NpgsqlConnection connection, NpgsqlTransaction tx, string key, CancellationToken ct)
    {
        await using var command = new NpgsqlCommand("SELECT pg_advisory_xact_lock(hashtext(@key))", connection, tx);
        command.Parameters.AddWithValue("key", key);
        await command.ExecuteNonQueryAsync(ct);
    }

    internal static (bool RequiresSave, GoalTargetCell[] Changed, GoalTargetRow[] Exposed) EvaluateSheetRowDiff(
        GoalPersonRow? person, GoalPlanRow? plan, IReadOnlyDictionary<(string, int), GoalTargetRow> yearTargets,
        IReadOnlyList<GoalTargetCell> submittedCells)
    {
        GoalTargetRow? Existing(int month) => person is null ? null : yearTargets.GetValueOrDefault((person.PersonId, month));
        bool Participates(int month) => plan?.Months.Contains(month) == true;
        var changed = submittedCells.Where(c => !Participates(c.Month) || (Existing(c.Month) switch
        {
            null => c.SalesTarget is not null || c.ProfitTarget is not null,
            { State: "active", TransferId: null, TransferredToPersonId: null } old =>
                old.SalesTarget != c.SalesTarget || old.ProfitTarget != c.ProfitTarget,
            _ => true,
        })).ToArray();
        var submittedMonths = submittedCells.Select(c => c.Month).ToHashSet();
        var exposed = PerformanceGoals.AllMonths.Where(m => !Participates(m) && !submittedMonths.Contains(m))
            .Select(Existing).OfType<GoalTargetRow>()
            .Where(t => t.State == "active" && (t.SalesTarget is not null || t.ProfitTarget is not null)).ToArray();
        return (person?.State != "active" || !PerformanceGoals.AllMonths.All(Participates) || changed.Length > 0, changed, exposed);
    }

    public Task<PerformanceSheetSaveResponse> SaveQuarterSheetAsync(int year, int quarter, string reason,
        QuarterRosterDelta? roster, IReadOnlyList<QuarterSheetRowWrite> rows, CancellationToken ct) => Map(async () =>
    {
        if (!Available) throw new OperationsStore.StoreUnavailableException(RequireProblem());
        await using var connection = await _operations.OpenAsync(ct);
        await using var tx = await connection.BeginTransactionAsync(ct);
        // The roster source decision comes first and under the shared roster lock, so two quarter saves can never resolve
        // different predecessors and then both materialize them; the operator and plan-year locks follow in their
        // existing order.
        await LockKeyAsync(connection, tx, RosterLockKey, ct);
        await LockOperatorsAsync(connection, tx, rows.Select(row => row.Operator).Distinct(StringComparer.Ordinal), ct);
        await LockPlanYearAsync(connection, tx, year, ct);

        var (rosters, seeds) = await ReadRosterSourcesAsync(connection, tx, ct);
        var effective = PerformanceQuarterRules.ResolveQuarterRoster(year, quarter, rosters, seeds);
        var baselineRevision = PerformanceQuarterRules.RosterToken(effective.Source);
        QuarterRosterChange? membership = null;
        if (roster is not null)
        {
            if (!string.Equals(roster.RosterRevision, baselineRevision, StringComparison.Ordinal))
                throw StaleRoster(year, quarter, baselineRevision);
            if (!PerformanceQuarterRules.TryRosterDelta(effective.Removed, roster.RosterRevision, roster.Add, roster.Remove,
                    out var delta, out var error))
                throw new PerformanceGoalValidationException(error, error switch
                {
                    "rosterRevisionRequired" => "保存名单必须带回本季度的 rosterRevision。",
                    "duplicateRosterName" => "同一负责人不能在名单改动里重复出现。",
                    "overlappingRosterChange" => "同一负责人不能既加入名单又移出名单。",
                    _ => "名单里的负责人名称无效。",
                });
            membership = PerformanceQuarterRules.ApplyRosterDelta(effective.Active, effective.Removed, delta);
        }

        var resultActive = membership?.Active ?? effective.Active;
        var resultRemoved = membership?.Removed ?? effective.Removed;
        var wasActive = effective.Active.ToHashSet(StringComparer.Ordinal);
        var willBeActive = resultActive.ToHashSet(StringComparer.Ordinal);
        foreach (var row in rows)
        {
            if (wasActive.Contains(row.Operator) || willBeActive.Contains(row.Operator)) continue;
            // Without a roster edit this is a legacy target-only write whose member left the roster: the token is stale.
            if (roster is null) throw StaleRoster(year, quarter, baselineRevision);
            throw new PerformanceGoalValidationException("operatorNotInRoster",
                $"负责人「{row.Operator}」不在本季度名单中；请先在名单中加入，再填写目标。");
        }

        // Every moved name keeps its own audit row; the canonical person links it when the name still resolves to one.
        var rosterEvents = new List<(string Name, string Action, string Before, string After)>();
        if (membership is not null)
        {
            foreach (var name in membership.Removed)
                if (!effective.Removed.Contains(name, StringComparer.Ordinal))
                    rosterEvents.Add((name, "quarterRosterRemoved", "active", "removed"));
            foreach (var name in membership.Active)
            {
                if (effective.Active.Contains(name, StringComparer.Ordinal)) continue;
                var restored = effective.Removed.Contains(name, StringComparer.Ordinal);
                rosterEvents.Add((name, restored ? "quarterRosterRestored" : "quarterRosterAdded",
                    restored ? "removed" : "outside", "active"));
            }
        }

        var names = rows.Select(row => row.Operator).Concat(rosterEvents.Select(entry => entry.Name))
            .Distinct(StringComparer.Ordinal).ToArray();
        var people = new List<GoalPersonRow>();
        await using (var command = new NpgsqlCommand("""
            SELECT person_id, display_name, state, revision, created_at, updated_at
            FROM ops.performance_goal_person WHERE display_name = ANY(@names) ORDER BY person_id FOR UPDATE
            """, connection, tx))
        {
            command.Parameters.AddWithValue("names", names);
            await using var reader = await command.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
                people.Add(new(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetInt64(3),
                    reader.GetFieldValue<DateTimeOffset>(4), reader.GetFieldValue<DateTimeOffset>(5)));
        }
        var ids = people.Select(p => p.PersonId).ToArray();
        var plans = (await ReadPlansAsync(connection, tx, year, ct, ids)).ToDictionary(p => p.PersonId);
        var targets = (await ReadTargetsAsync(connection, tx, year, ct, ids)).ToDictionary(t => (t.PersonId, t.Month));
        var groups = people.ToLookup(p => p.DisplayName, StringComparer.Ordinal);
        var canonical = groups.ToDictionary(g => g.Key, Canonical, StringComparer.Ordinal);
        foreach (var row in rows)
        {
            var person = canonical.GetValueOrDefault(row.Operator);
            var revision = person is null ? 0 : plans.GetValueOrDefault(person.PersonId)?.Revision ?? 0;
            if (row.ExpectedRevision != revision)
                throw new PerformanceGoalConflictException("staleRevision", $"负责人「{row.Operator}」的目标版本已变化，请刷新后重试。",
                    new { @operator = row.Operator, currentRevision = revision.ToString(CultureInfo.InvariantCulture) });
        }
        foreach (var row in rows)
        {
            if (groups[row.Operator].Any(p => p != canonical[row.Operator] && plans.TryGetValue(p.PersonId, out var plan)
                && row.Cells.Any(c => plan.Months.Contains(c.Month) && targets.GetValueOrDefault((p.PersonId, c.Month)) is { State: "active" } t
                    && (t.SalesTarget is not null || t.ProfitTarget is not null))))
                throw new PerformanceGoalConflictException("duplicateTargetIdentity", $"负责人「{row.Operator}」存在同名历史目标冲突，无法覆盖冲突月份。",
                    new { @operator = row.Operator, year, quarter });
        }
        var revisions = new List<PerformanceSavedRevisionDto>();
        var warnings = new List<string>();
        var savedOperators = 0;
        var savedMonths = 0;
        foreach (var row in rows)
        {
            var person = canonical.GetValueOrDefault(row.Operator);
            var id = person?.PersonId ?? "pgp_" + Guid.NewGuid().ToString("N");
            var plan = plans.GetValueOrDefault(id);
            var revision = plan?.Revision ?? 0;
            var (requiresSave, changed, exposed) = EvaluateSheetRowDiff(person, plan, targets, row.Cells);
            if (requiresSave)
            {
                savedOperators++;
                savedMonths += changed.Length;
                if (person?.State != "active")
                {
                    await using var command = new NpgsqlCommand(person is null ? """
                        INSERT INTO ops.performance_goal_person (person_id, display_name, state, revision) VALUES (@id, @name, 'active', 1)
                        """ : """
                        UPDATE ops.performance_goal_person SET state = 'active', revision = revision + 1, updated_at = now() WHERE person_id = @id
                        """, connection, tx);
                    command.Parameters.AddWithValue("id", id);
                    if (person is null) command.Parameters.AddWithValue("name", row.Operator);
                    await command.ExecuteNonQueryAsync(ct);
                    var personRevision = (person?.Revision ?? 0) + 1;
                    await AppendAuditAsync(connection, tx, person is null ? "personCreated" : "personUpdated", null, null,
                        id, null, personRevision, reason, person is null ? null : Json(new { displayName = row.Operator, state = person.State, revision = person.Revision }),
                        Json(new { displayName = row.Operator, state = "active", revision = personRevision }), ct);
                }
                if (exposed.Length > 0) warnings.Add($"负责人「{row.Operator}」扩展为全年参与，未在本次提交中的 {string.Join("、", exposed.Select(t => t.Month))} 月原有目标现已纳入统计。");
                await using (var command = new NpgsqlCommand("""
                    INSERT INTO ops.performance_goal_plan (year, person_id, months, revision) VALUES (@year, @id, @months, 1)
                    ON CONFLICT (year, person_id) DO UPDATE SET months = EXCLUDED.months,
                      revision = ops.performance_goal_plan.revision + 1, updated_at = now()
                    RETURNING revision
                    """, connection, tx))
                {
                    command.Parameters.AddWithValue("year", year);
                    command.Parameters.AddWithValue("id", id);
                    command.Parameters.AddWithValue("months", PerformanceGoals.AllMonths.Select(m => (short)m).ToArray());
                    revision = (long)(await command.ExecuteScalarAsync(ct))!;
                }
                foreach (var cell in changed.OrderBy(c => c.Month))
                {
                    if (cell.SalesTarget is null && cell.ProfitTarget is null && !targets.ContainsKey((id, cell.Month))) continue;
                    await using var command = new NpgsqlCommand("""
                        INSERT INTO ops.performance_goal_target (target_id, year, month, person_id, sales_target, profit_target, state)
                        VALUES (@target, @year, @month, @id, @sales, @profit, 'active')
                        ON CONFLICT (year, month, person_id) DO UPDATE SET sales_target = EXCLUDED.sales_target,
                          profit_target = EXCLUDED.profit_target, state = 'active', transfer_id = NULL,
                          transferred_to_person_id = NULL, updated_at = now()
                        """, connection, tx);
                    command.Parameters.AddWithValue("target", "pgt_" + Guid.NewGuid().ToString("N"));
                    command.Parameters.AddWithValue("year", year);
                    command.Parameters.AddWithValue("month", (short)cell.Month);
                    command.Parameters.AddWithValue("id", id);
                    command.Parameters.AddWithValue("sales", NpgsqlDbType.Numeric, (object?)cell.SalesTarget ?? DBNull.Value);
                    command.Parameters.AddWithValue("profit", NpgsqlDbType.Numeric, (object?)cell.ProfitTarget ?? DBNull.Value);
                    await command.ExecuteNonQueryAsync(ct);
                }
                await AppendAuditAsync(connection, tx, "targetsSaved", year, changed.Length == 1 ? changed[0].Month : null,
                    id, null, revision, reason, Json(new { @operator = row.Operator, months = plan?.Months ?? [],
                        cells = changed.Select(c => new { month = c.Month, cell = targets.GetValueOrDefault((id, c.Month)) }) }),
                    Json(new { @operator = row.Operator, months = PerformanceGoals.AllMonths, cells = changed, exposed }), ct);
            }
            revisions.Add(new(row.Operator, id, revision.ToString(CultureInfo.InvariantCulture)));
        }
        // The snapshot is pinned by the first effective save of the quarter: any membership change, or the first target
        // write against an unsaved source. A later target-only save of a saved quarter leaves its revision untouched.
        var savedSource = effective.Source;
        var membershipSaved = membership is { Changed: > 0 };
        var localSaved = effective.Source.Kind == PerformanceQuarterRules.RosterSourceSaved;
        if (membershipSaved || (savedOperators > 0 && !localSaved))
            savedSource = await WriteQuarterRosterAsync(connection, tx, year, quarter, resultActive, resultRemoved,
                localSaved, ct);

        foreach (var entry in rosterEvents)
        {
            var personId = canonical.TryGetValue(entry.Name, out var person) ? person.PersonId : null;
            await AppendAuditAsync(connection, tx, entry.Action, year, null, personId, null, savedSource.Revision, reason,
                Json(new { quarter, @operator = entry.Name, status = entry.Before }),
                Json(new { quarter, @operator = entry.Name, status = entry.After }), ct);
        }

        await tx.CommitAsync(ct);
        return new PerformanceSheetSaveResponse(year, quarter, savedOperators, savedMonths, revisions,
            PerformanceQuarterRules.RosterToken(savedSource), membership?.Changed ?? 0, warnings);
    });

    // One shared advisory lock for every quarter save: a first materialization in any quarter must not race another
    // quarter's source decision, and it is taken before the operator and plan-year locks, never inside them.
    private const string RosterLockKey = "ops.performance_goal_quarter_roster";

    private static PerformanceGoalConflictException StaleRoster(int year, int quarter, string currentRosterRevision) =>
        new("staleRosterRevision", "本季度名单的来源已变化，请加载最新后重试。",
            new { year, quarter, currentRosterRevision });

    // The local snapshot of one quarter: the complete resulting member set, revision 1 for the first materialization and
    // one more per effective membership change. The arrays keep the ordinal order the migration's predicate requires.
    private static async Task<QuarterRosterSource> WriteQuarterRosterAsync(NpgsqlConnection connection,
        NpgsqlTransaction tx, int year, int quarter, IReadOnlyList<string> active, IReadOnlyList<string> removed, bool bump,
        CancellationToken ct)
    {
        await using var command = new NpgsqlCommand(bump ? """
            UPDATE ops.performance_goal_quarter_roster
            SET active_names = @active, removed_names = @removed, revision = revision + 1, updated_at = now()
            WHERE year = @year AND quarter = @quarter RETURNING revision
            """ : """
            INSERT INTO ops.performance_goal_quarter_roster (year, quarter, revision, active_names, removed_names)
            VALUES (@year, @quarter, 1, @active, @removed) RETURNING revision
            """, connection, tx);
        command.Parameters.AddWithValue("year", year);
        command.Parameters.AddWithValue("quarter", (short)quarter);
        command.Parameters.AddWithValue("active", NpgsqlDbType.Text | NpgsqlDbType.Array, active.ToArray());
        command.Parameters.AddWithValue("removed", NpgsqlDbType.Text | NpgsqlDbType.Array, removed.ToArray());
        var revision = (long)(await command.ExecuteScalarAsync(ct))!;
        return new QuarterRosterSource(PerformanceQuarterRules.RosterSourceSaved, year, quarter, revision);
    }

    private static async Task AppendAuditAsync(NpgsqlConnection connection, NpgsqlTransaction tx, string action,
        int? year, int? month, string? personId, string? relatedPersonId, long? revision, string reason, string? before,
        string? after, CancellationToken ct)
    {
        await using var command = new NpgsqlCommand(
            "INSERT INTO ops.performance_goal_audit (occurred_at, actor, action, year, month, person_id, " +
            "related_person_id, revision, reason, before, after) VALUES (@now, @actor, @action, @year, @month, @person, " +
            "@related, @revision, @reason, @before, @after)", connection, tx);
        command.Parameters.AddWithValue("now", DateTimeOffset.UtcNow);
        command.Parameters.AddWithValue("actor", PerformanceGoals.Actor);
        command.Parameters.AddWithValue("action", action);
        command.Parameters.AddWithValue("year", (object?)year ?? DBNull.Value);
        command.Parameters.AddWithValue("month", (object?)(month is { } value ? (short)value : null) ?? DBNull.Value);
        command.Parameters.AddWithValue("person", (object?)personId ?? DBNull.Value);
        command.Parameters.AddWithValue("related", (object?)relatedPersonId ?? DBNull.Value);
        command.Parameters.AddWithValue("revision", (object?)revision ?? DBNull.Value);
        command.Parameters.AddWithValue("reason", reason);
        command.Parameters.AddWithValue("before", NpgsqlDbType.Jsonb, (object?)before ?? DBNull.Value);
        command.Parameters.AddWithValue("after", NpgsqlDbType.Jsonb, (object?)after ?? DBNull.Value);
        await command.ExecuteNonQueryAsync(ct);
    }

    private static string Json(object value) => JsonSerializer.Serialize(value);

    internal static string Moment(DateTimeOffset value) =>
        value.ToOffset(TimeSpan.FromHours(8)).ToString("yyyy-MM-ddTHH:mm:sszzz", CultureInfo.InvariantCulture);
}
