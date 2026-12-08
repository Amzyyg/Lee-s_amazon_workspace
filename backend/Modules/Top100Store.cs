using System.Globalization;
using Npgsql;

namespace Yfn.Workbench.Api.Modules;

// Top100 configuration and run shell of the operations dashboard. Same dedicated configuration connection as
// OperationsStore (role yfn_ops_app, schema ops only): the API writes only ops.top100_configuration, ops.top100_run
// and the request row of a run. Raw evidence, snapshots and their normalized rows are written exclusively by the
// collector; this class never reads a raw payload, a secret or a mart view.
//
// "One current configuration per scope" is a database rule (partial unique index) and the edit path updates the same
// row, so the identity never changes on an edit. Deletion is soft: snapshots keep their immutable provenance.
public sealed class Top100Store
{
    private readonly OperationsStore _operations;

    public Top100Store(OperationsStore operations) => _operations = operations;

    public string? Problem => _operations.Problem;

    public bool Available => _operations.Available;

    // ------------------------------------------------------------------ configuration

    private const string ConfigurationColumns =
        "config_id, project_id, site_code, label, provider_id, category_node_id, category_path, enabled, " +
        "created_at, updated_at, removed_at";

    public async Task<Top100ConfigurationRecord?> FindConfigurationAsync(string projectId, string siteCode,
        CancellationToken ct)
    {
        await using var connection = await _operations.OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "SELECT " + ConfigurationColumns + " FROM ops.top100_configuration " +
            "WHERE project_id = @project AND site_code = @site AND removed_at IS NULL", connection);
        command.Parameters.AddWithValue("project", projectId);
        command.Parameters.AddWithValue("site", siteCode);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? Configuration(reader) : null;
    }

    public async Task<Top100ConfigurationRecord?> FindConfigurationByIdAsync(string configId, CancellationToken ct)
    {
        await using var connection = await _operations.OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "SELECT " + ConfigurationColumns + " FROM ops.top100_configuration WHERE config_id = @id", connection);
        command.Parameters.AddWithValue("id", configId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? Configuration(reader) : null;
    }

    // A save is an upsert of the CURRENT configuration of the scope: an existing row keeps its identity, a removed or
    // absent one gets a new identity. The partial unique index refuses a second current row, so the write fails
    // closed if two saves race instead of leaving two configurations.
    public async Task<Top100ConfigurationRecord> SaveConfigurationAsync(string projectId, string siteCode,
        Top100ConfigurationWrite write, CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        var configId = "top100cfg_" + Guid.NewGuid().ToString("N");
        await using var connection = await _operations.OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "INSERT INTO ops.top100_configuration (config_id, project_id, site_code, label, provider_id, " +
            "category_node_id, category_path, enabled, created_at, updated_at) " +
            "VALUES (@id, @project, @site, @label, @provider, @node, @path, @enabled, @now, @now) " +
            "ON CONFLICT (project_id, site_code) WHERE removed_at IS NULL DO UPDATE SET " +
            "label = EXCLUDED.label, provider_id = EXCLUDED.provider_id, category_node_id = EXCLUDED.category_node_id, " +
            "category_path = EXCLUDED.category_path, enabled = EXCLUDED.enabled, updated_at = EXCLUDED.updated_at " +
            "RETURNING " + ConfigurationColumns, connection);
        command.Parameters.AddWithValue("id", configId);
        command.Parameters.AddWithValue("project", projectId);
        command.Parameters.AddWithValue("site", siteCode);
        command.Parameters.AddWithValue("label", write.Label);
        command.Parameters.AddWithValue("provider", write.ProviderId);
        command.Parameters.AddWithValue("node", write.CategoryNodeId);
        command.Parameters.AddWithValue("path", (object?)write.CategoryPath ?? DBNull.Value);
        command.Parameters.AddWithValue("enabled", write.Enabled);
        command.Parameters.AddWithValue("now", now);
        await using var reader = await command.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct))
            throw new OperationsStore.StoreUnavailableException("Top100 配置写入后无法读取。");
        return Configuration(reader);
    }

    // Pause / resume only: the provider and category stay exactly as they were.
    public async Task<Top100ConfigurationRecord?> SetEnabledAsync(string configId, bool enabled, CancellationToken ct)
        => await UpdateAsync(configId, "enabled = @enabled", ct, ("enabled", enabled));

    // Cooperative stop of an active collection of this scope: the collector observes stop_requested_at between
    // outbound calls. A request that is still pending is also marked so the collector stops before its first call.
    public async Task RequestStopAsync(string configId, DateTimeOffset now, CancellationToken ct)
    {
        await using var connection = await _operations.OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "UPDATE ops.top100_run r SET stop_requested_at = coalesce(r.stop_requested_at, @now) " +
            "FROM ops.refresh_request q " +
            "WHERE r.request_id = q.request_id AND r.config_id = @config AND q.state IN ('pending', 'processing')",
            connection);
        command.Parameters.AddWithValue("now", now);
        command.Parameters.AddWithValue("config", configId);
        await command.ExecuteNonQueryAsync(ct);
    }

    public async Task<bool> RequestStopRunAsync(string runId, DateTimeOffset now, CancellationToken ct)
    {
        await using var connection = await _operations.OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "UPDATE ops.top100_run r SET stop_requested_at = coalesce(r.stop_requested_at, @now) " +
            "FROM ops.refresh_request q " +
            "WHERE r.request_id = q.request_id AND r.run_id = @run AND q.state IN ('pending', 'processing')",
            connection);
        command.Parameters.AddWithValue("now", now);
        command.Parameters.AddWithValue("run", runId);
        return await command.ExecuteNonQueryAsync(ct) > 0;
    }

    public async Task<Top100ConfigurationRecord?> RemoveConfigurationAsync(string configId, DateTimeOffset now,
        CancellationToken ct)
        => await UpdateAsync(configId, "removed_at = @now, enabled = false", ct, ("now", now));

    private async Task<Top100ConfigurationRecord?> UpdateAsync(string configId, string set, CancellationToken ct,
        params (string Name, object Value)[] args)
    {
        await using var connection = await _operations.OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "UPDATE ops.top100_configuration SET " + set + ", updated_at = @touched " +
            "WHERE config_id = @id AND removed_at IS NULL RETURNING " + ConfigurationColumns, connection);
        foreach (var (name, value) in args) command.Parameters.AddWithValue(name, value);
        command.Parameters.AddWithValue("touched", DateTimeOffset.UtcNow);
        command.Parameters.AddWithValue("id", configId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? Configuration(reader) : null;
    }

    private static Top100ConfigurationRecord Configuration(NpgsqlDataReader reader) => new(
        reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetString(4),
        reader.GetString(5), reader.IsDBNull(6) ? null : reader.GetString(6), reader.GetBoolean(7),
        reader.GetFieldValue<DateTimeOffset>(8), reader.GetFieldValue<DateTimeOffset>(9),
        reader.IsDBNull(10) ? null : reader.GetFieldValue<DateTimeOffset>(10));

    // ------------------------------------------------------------------ runs

    // The run shell reads ops only. The published snapshot of a run is NOT joined here: yfn_ops_app holds no privilege
    // on core.* or mart.*, and a LEFT JOIN on core.top100_snapshot made every run query fail with insufficient_privilege
    // once 0020 was applied. The API resolves the snapshot id from the read model (mart, through yfn_reader) instead.
    private const string RunSelect =
        "SELECT q.request_id, r.run_id, q.project_id, q.site_code, q.channel, q.provider_id, q.interface_id, q.state, " +
        "q.requested_at, q.started_at, q.finished_at, q.error_code, q.error_message, q.notes, q.progress::text, " +
        "r.config_id, r.label_at_request, r.category_node_id_at_request, r.category_path_at_request, " +
        "q.business_date, r.stop_requested_at, q.instance_id " +
        "FROM ops.top100_run r " +
        "JOIN ops.refresh_request q ON q.request_id = r.request_id ";

    public async Task<List<Top100RunRecord>> ListRunsAsync(string projectId, string siteCode, int limit,
        CancellationToken ct)
    {
        var runs = await QueryRunsAsync(RunSelect + "WHERE r.project_id = @project AND r.site_code = @site " +
            "ORDER BY q.requested_at DESC, q.request_id DESC LIMIT @take", ct,
            ("project", projectId), ("site", siteCode), ("take", limit));
        return runs;
    }

    public async Task<Top100RunRecord?> FindRunAsync(string runId, CancellationToken ct) =>
        (await QueryRunsAsync(RunSelect + "WHERE r.run_id = @run LIMIT 1", ct, ("run", runId))).FirstOrDefault();

    public async Task<Top100RunRecord?> FindOpenRunAsync(string projectId, string siteCode, CancellationToken ct) =>
        (await QueryRunsAsync(RunSelect + "WHERE r.project_id = @project AND r.site_code = @site " +
            "AND q.state IN ('pending', 'processing') LIMIT 1", ct, ("project", projectId), ("site", siteCode)))
            .FirstOrDefault();

    public async Task<List<Top100RunRecord>> ListOpenRunsAsync(CancellationToken ct) =>
        await QueryRunsAsync(RunSelect + "WHERE q.state IN ('pending', 'processing') ORDER BY q.requested_at ASC", ct);

    // The request row and its Top100 shell are written before the single run request, so an aborted HTTP call leaves
    // a reconcilable record. The open-run unique index is the "one open run per scope+module" guard.
    public async Task<Top100RunRecord> InsertRunAsync(Top100RunInsert insert, CancellationToken ct)
    {
        await using var connection = await _operations.OpenAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await using (var command = new NpgsqlCommand(
            "INSERT INTO ops.refresh_request (request_id, project_id, site_code, module_key, channel, provider_id, " +
            "interface_id, state, requested_at, requested_weeks, task_id, baseline_instance_ids, business_date) " +
            "VALUES (@request, @project, @site, 'top100', @channel, @provider, @interface, 'pending', @now, 1, @task, " +
            "@baseline, @date)", connection, transaction))
        {
            command.Parameters.AddWithValue("request", insert.RequestId);
            command.Parameters.AddWithValue("project", insert.ProjectId);
            command.Parameters.AddWithValue("site", insert.SiteCode);
            command.Parameters.AddWithValue("channel", insert.Channel);
            command.Parameters.AddWithValue("provider", insert.ProviderId);
            command.Parameters.AddWithValue("interface", insert.InterfaceId);
            command.Parameters.AddWithValue("now", insert.RequestedAt);
            command.Parameters.AddWithValue("task", (object?)insert.TaskId ?? DBNull.Value);
            command.Parameters.AddWithValue("baseline", insert.BaselineInstanceIds);
            command.Parameters.AddWithValue("date", insert.BusinessDate);
            try { await command.ExecuteNonQueryAsync(ct); }
            catch (PostgresException ex) when (ex.SqlState == "23505")
            {
                throw new OperationsStore.RequestConflictException();
            }
        }

        await using (var command = new NpgsqlCommand(
            "INSERT INTO ops.top100_run (run_id, request_id, project_id, site_code, config_id, provider_id, " +
            "interface_id, label_at_request, category_node_id_at_request, category_path_at_request, business_date, " +
            "created_at) VALUES (@run, @request, @project, @site, @config, @provider, @interface, @label, @node, " +
            "@path, @date, @now)", connection, transaction))
        {
            command.Parameters.AddWithValue("run", insert.RunId);
            command.Parameters.AddWithValue("request", insert.RequestId);
            command.Parameters.AddWithValue("project", insert.ProjectId);
            command.Parameters.AddWithValue("site", insert.SiteCode);
            command.Parameters.AddWithValue("config", insert.ConfigId);
            command.Parameters.AddWithValue("provider", insert.ProviderId);
            command.Parameters.AddWithValue("interface", insert.InterfaceId);
            command.Parameters.AddWithValue("label", insert.Label);
            command.Parameters.AddWithValue("node", insert.CategoryNodeId);
            command.Parameters.AddWithValue("path", (object?)insert.CategoryPath ?? DBNull.Value);
            command.Parameters.AddWithValue("date", insert.BusinessDate);
            command.Parameters.AddWithValue("now", insert.RequestedAt);
            await command.ExecuteNonQueryAsync(ct);
        }

        await transaction.CommitAsync(ct);
        return await FindRunAsync(insert.RunId, ct)
            ?? throw new OperationsStore.StoreUnavailableException("Top100 运行写入后无法读取。");
    }

    public async Task RecordLaunchAsync(string requestId, long[] baselineInstanceIds, long? instanceId,
        CancellationToken ct)
    {
        await using var connection = await _operations.OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "UPDATE ops.refresh_request SET baseline_instance_ids = @baseline, instance_id = @instance " +
            "WHERE request_id = @request", connection);
        command.Parameters.AddWithValue("baseline", baselineInstanceIds);
        command.Parameters.AddWithValue("instance", (object?)instanceId ?? DBNull.Value);
        command.Parameters.AddWithValue("request", requestId);
        await command.ExecuteNonQueryAsync(ct);
    }

    // Reconcile an open Top100 run from verified evidence. A stop that the collector confirmed ends 'stopped'; any
    // terminal row without a verified record is 'failed' with the reason the evidence gave.
    //
    // `stopped` IS a real value of ops.refresh_request.state: migration 0020 widens the CHECK constraint so the API and
    // the collector can write exactly one terminal state. The shared run filters accept it, so a stopped row never
    // disappears from the central history.
    public async Task FinalizeRunAsync(Top100RunFinal final, CancellationToken ct)
    {
        await using var connection = await _operations.OpenAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await using (var command = new NpgsqlCommand(
            "UPDATE ops.refresh_request SET state = @state, finished_at = @finished, " +
            "started_at = coalesce(started_at, @started), error_code = @errorCode, error_message = @errorMessage, " +
            "notes = @notes, progress = @progress " +
            "WHERE request_id = @request AND state IN ('pending', 'processing')", connection, transaction))
        {
            command.Parameters.AddWithValue("state", final.State);
            command.Parameters.AddWithValue("finished", final.FinishedAt);
            command.Parameters.AddWithValue("started", (object?)final.StartedAt ?? DBNull.Value);
            command.Parameters.AddWithValue("errorCode", (object?)final.ErrorCode ?? DBNull.Value);
            command.Parameters.AddWithValue("errorMessage", (object?)final.ErrorMessage ?? DBNull.Value);
            command.Parameters.AddWithValue("notes", final.Notes);
            command.Parameters.AddWithValue("progress", (object?)final.Progress ?? DBNull.Value);
            command.Parameters.AddWithValue("request", final.RequestId);
            await command.ExecuteNonQueryAsync(ct);
        }

        if (final.Stopped)
        {
            // A stopped run also leaves the configuration paused: it was paused by the user or stopped explicitly, and
            // the next daily schedule must not silently resume it.
            await using var command = new NpgsqlCommand(
                "UPDATE ops.top100_configuration SET enabled = false, updated_at = @now " +
                "WHERE config_id = (SELECT config_id FROM ops.top100_run WHERE run_id = @run) AND removed_at IS NULL",
                connection, transaction);
            command.Parameters.AddWithValue("now", DateTimeOffset.UtcNow);
            command.Parameters.AddWithValue("run", final.RunId);
            await command.ExecuteNonQueryAsync(ct);
        }

        await transaction.CommitAsync(ct);
    }

    private async Task<List<Top100RunRecord>> QueryRunsAsync(string sql, CancellationToken ct,
        params (string Name, object? Value)[] args)
    {
        await using var connection = await _operations.OpenAsync(ct);
        await using var command = new NpgsqlCommand(sql, connection);
        foreach (var (name, value) in args) command.Parameters.AddWithValue(name, value ?? DBNull.Value);
        var runs = new List<Top100RunRecord>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            runs.Add(new Top100RunRecord
            {
                RequestId = reader.GetString(0),
                RunId = reader.GetString(1),
                ProjectId = reader.GetString(2),
                SiteCode = reader.GetString(3),
                Channel = reader.GetString(4),
                ProviderId = reader.IsDBNull(5) ? null : reader.GetString(5),
                InterfaceId = reader.IsDBNull(6) ? null : reader.GetString(6),
                State = reader.GetString(7),
                RequestedAt = reader.GetFieldValue<DateTimeOffset>(8),
                StartedAt = reader.IsDBNull(9) ? null : reader.GetFieldValue<DateTimeOffset>(9),
                FinishedAt = reader.IsDBNull(10) ? null : reader.GetFieldValue<DateTimeOffset>(10),
                ErrorCode = reader.IsDBNull(11) ? null : reader.GetString(11),
                ErrorMessage = reader.IsDBNull(12) ? null : reader.GetString(12),
                Notes = reader.IsDBNull(13) ? [] : reader.GetFieldValue<string[]>(13),
                Progress = reader.IsDBNull(14) ? null : reader.GetString(14),
                ConfigId = reader.GetString(15),
                Label = reader.GetString(16),
                CategoryNodeId = reader.GetString(17),
                CategoryPath = reader.IsDBNull(18) ? null : reader.GetString(18),
                BusinessDate = reader.IsDBNull(19) ? null : reader.GetFieldValue<DateOnly>(19),
                StopRequestedAt = reader.IsDBNull(20) ? null : reader.GetFieldValue<DateTimeOffset>(20),
                BoundInstanceId = reader.IsDBNull(21) ? null : reader.GetInt64(21),
            });
        }
        return runs;
    }
}

public sealed record Top100ConfigurationRecord(string ConfigId, string ProjectId, string SiteCode, string Label,
    string ProviderId, string CategoryNodeId, string? CategoryPath, bool Enabled, DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt, DateTimeOffset? RemovedAt)
{
    public string State => RemovedAt is not null ? "removed" : Enabled ? "active" : "paused";
}

public sealed record Top100ConfigurationWrite(string Label, string ProviderId, string CategoryNodeId,
    string? CategoryPath, bool Enabled);

public sealed record Top100RunInsert(string RunId, string RequestId, string ProjectId, string SiteCode, string Channel,
    string ProviderId, string InterfaceId, string ConfigId, string Label, string CategoryNodeId, string? CategoryPath,
    DateOnly BusinessDate, DateTimeOffset RequestedAt, string? TaskId, long[] BaselineInstanceIds);

public sealed record Top100RunFinal(string RunId, string RequestId, string State, DateTimeOffset FinishedAt,
    DateTimeOffset? StartedAt, string? ErrorCode, string? ErrorMessage, string[] Notes, string? Progress, bool Stopped);

public sealed class Top100RunRecord
{
    public string RequestId { get; init; } = "";
    public string RunId { get; init; } = "";
    public string ProjectId { get; init; } = "";
    public string SiteCode { get; init; } = "";
    public string Channel { get; init; } = "";
    public string? ProviderId { get; init; }
    public string? InterfaceId { get; init; }
    public string State { get; init; } = "pending";
    public DateTimeOffset RequestedAt { get; init; }
    public DateTimeOffset? StartedAt { get; init; }
    public DateTimeOffset? FinishedAt { get; init; }
    public string? ErrorCode { get; init; }
    public string? ErrorMessage { get; init; }
    public string[] Notes { get; init; } = [];
    public string? Progress { get; init; }
    public string ConfigId { get; init; } = "";
    public string Label { get; init; } = "";
    public string CategoryNodeId { get; init; } = "";
    public string? CategoryPath { get; init; }
    public DateOnly? BusinessDate { get; init; }
    public DateTimeOffset? StopRequestedAt { get; init; }
    public string? SnapshotId { get; init; }
    public long? BoundInstanceId { get; init; }

    public bool IsOpen => State is "pending" or "processing";
}
