using System.Globalization;
using Npgsql;

namespace Yfn.Workbench.Api.Modules;

// Configuration, run state and consumption access for the operations dashboard.
//
// This is a deliberately separate connection from the reader connection: writing configuration must never be
// possible through yfn_reader, and the reader must never be silently elevated. The connection string
// `ConnectionStrings:OperationsConfig` belongs to a dedicated role that only holds privileges on the `ops`
// schema (and, for the secret column, write-only privileges). When it is absent every endpoint that needs it
// fails closed with a 503 instead of pretending there is no configuration.
//
// Market traffic business rows are NOT read here: they live in mart and are read through the existing reader
// connection, so the API never projects raw payloads at query time.
public sealed class OperationsStore
{
    public const string ConnectionName = "OperationsConfig";

    private readonly string? _connectionString;

    public OperationsStore(IConfiguration configuration)
    {
        _connectionString = configuration.GetConnectionString(ConnectionName);
        if (string.IsNullOrWhiteSpace(_connectionString))
            Problem = $"配置写入连接未配置（ConnectionStrings:{ConnectionName}）。运营看板的项目、关键词、数据源密钥与运行记录暂不可读写。";
        else if (!TryParse(_connectionString))
            Problem = $"配置写入连接不是可用的 PostgreSQL 连接字符串（ConnectionStrings:{ConnectionName}）。";
    }

    // Non-null means the configuration connection is not provisioned (deployment blocker); the caller answers 503.
    public string? Problem { get; }

    public bool Available => Problem is null;

    public async Task<NpgsqlConnection> OpenAsync(CancellationToken ct)
    {
        if (_connectionString is null) throw new StoreUnavailableException(Problem ?? "配置写入连接未配置。");
        var connection = new NpgsqlConnection(_connectionString);
        try { await connection.OpenAsync(ct); }
        catch (NpgsqlException ex)
        {
            await connection.DisposeAsync();
            throw new StoreUnavailableException("配置写入连接不可用：" + Safe(ex));
        }
        catch (InvalidOperationException ex)
        {
            await connection.DisposeAsync();
            throw new StoreUnavailableException("配置写入连接不可用：" + Safe(ex));
        }
        return connection;
    }

    private static string Safe(Exception ex) => ex.GetType().Name;

    private static bool TryParse(string connectionString)
    {
        try
        {
            var builder = new NpgsqlConnectionStringBuilder(connectionString);
            return builder.Database is { Length: > 0 } && builder.Host is { Length: > 0 };
        }
        catch (ArgumentException) { return false; }
    }

    // ------------------------------------------------------------------ projects

    public async Task<List<ProjectRecord>> ListProjectsAsync(CancellationToken ct)
    {
        await using var connection = await OpenAsync(ct);
        var projects = new List<ProjectRecord>();
        await using (var command = new NpgsqlCommand(
            "SELECT project_id, name, created_at, updated_at FROM ops.project WHERE removed_at IS NULL " +
            "ORDER BY created_at ASC, project_id ASC", connection))
        await using (var reader = await command.ExecuteReaderAsync(ct))
        {
            while (await reader.ReadAsync(ct))
                projects.Add(new ProjectRecord(reader.GetString(0), reader.GetString(1),
                    reader.GetFieldValue<DateTimeOffset>(2), reader.GetFieldValue<DateTimeOffset>(3), []));
        }

        if (projects.Count == 0) return projects;

        var byId = projects.ToDictionary(p => p.ProjectId, StringComparer.Ordinal);
        await using (var command = new NpgsqlCommand(
            "SELECT project_id, site_code FROM ops.project_site WHERE removed_at IS NULL", connection))
        await using (var reader = await command.ExecuteReaderAsync(ct))
        {
            while (await reader.ReadAsync(ct))
                if (byId.TryGetValue(reader.GetString(0), out var project))
                    project.Sites.Add(reader.GetString(1));
        }

        foreach (var project in projects)
            project.Sites.Sort((left, right) => SiteRank(left).CompareTo(SiteRank(right)));
        return projects;
    }

    private static int SiteRank(string siteCode)
    {
        var index = Array.IndexOf(OperationsCatalog.SiteCodes, siteCode);
        return index < 0 ? int.MaxValue : index;
    }

    public async Task<ProjectRecord?> FindProjectAsync(string projectId, CancellationToken ct)
    {
        var projects = await ListProjectsAsync(ct);
        return projects.FirstOrDefault(p => string.Equals(p.ProjectId, projectId, StringComparison.Ordinal));
    }

    public async Task<bool> ProjectNameTakenAsync(string name, string? exceptProjectId, CancellationToken ct)
    {
        await using var connection = await OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "SELECT 1 FROM ops.project WHERE removed_at IS NULL AND name = @name AND project_id <> @except LIMIT 1",
            connection);
        command.Parameters.AddWithValue("name", name);
        command.Parameters.AddWithValue("except", (object?)exceptProjectId ?? "");
        return await command.ExecuteScalarAsync(ct) is not null;
    }

    public async Task<ProjectRecord> CreateProjectAsync(string name, IReadOnlyList<string> sites, CancellationToken ct)
    {
        var projectId = "prj_" + Guid.NewGuid().ToString("N");
        var now = DateTimeOffset.UtcNow;
        await using var connection = await OpenAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await using (var command = new NpgsqlCommand(
            "INSERT INTO ops.project (project_id, name, created_at, updated_at) VALUES (@id, @name, @now, @now)",
            connection, transaction))
        {
            command.Parameters.AddWithValue("id", projectId);
            command.Parameters.AddWithValue("name", name);
            command.Parameters.AddWithValue("now", now);
            await command.ExecuteNonQueryAsync(ct);
        }
        foreach (var site in sites)
        {
            await using var command = new NpgsqlCommand(
                "INSERT INTO ops.project_site (project_id, site_code, created_at, updated_at) " +
                "VALUES (@id, @site, @now, @now)", connection, transaction);
            command.Parameters.AddWithValue("id", projectId);
            command.Parameters.AddWithValue("site", site);
            command.Parameters.AddWithValue("now", now);
            await command.ExecuteNonQueryAsync(ct);
        }
        await transaction.CommitAsync(ct);
        return new ProjectRecord(projectId, name, now, now, [.. sites]);
    }

    public async Task<ProjectRecord> UpdateProjectAsync(string projectId, string? name, IReadOnlyList<string>? sites,
        CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        await using var connection = await OpenAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        if (name is not null)
        {
            await using var command = new NpgsqlCommand(
                "UPDATE ops.project SET name = @name, updated_at = @now WHERE project_id = @id", connection, transaction);
            command.Parameters.AddWithValue("name", name);
            command.Parameters.AddWithValue("now", now);
            command.Parameters.AddWithValue("id", projectId);
            await command.ExecuteNonQueryAsync(ct);
        }

        if (sites is not null)
        {
            await using (var command = new NpgsqlCommand(
                "UPDATE ops.project_site SET removed_at = @now, updated_at = @now " +
                "WHERE project_id = @id AND removed_at IS NULL AND NOT (site_code = ANY(@sites))", connection, transaction))
            {
                command.Parameters.AddWithValue("now", now);
                command.Parameters.AddWithValue("id", projectId);
                command.Parameters.AddWithValue("sites", sites.ToArray());
                await command.ExecuteNonQueryAsync(ct);
            }
            // Re-adding a previously removed site starts it empty again: no keyword, key, run or week is copied.
            await using (var command = new NpgsqlCommand(
                "UPDATE ops.project_site SET removed_at = NULL, updated_at = @now " +
                "WHERE project_id = @id AND site_code = ANY(@sites) AND removed_at IS NOT NULL", connection, transaction))
            {
                command.Parameters.AddWithValue("now", now);
                command.Parameters.AddWithValue("id", projectId);
                command.Parameters.AddWithValue("sites", sites.ToArray());
                await command.ExecuteNonQueryAsync(ct);
            }
            foreach (var site in sites)
            {
                await using var command = new NpgsqlCommand(
                    "INSERT INTO ops.project_site (project_id, site_code, created_at, updated_at) " +
                    "VALUES (@id, @site, @now, @now) ON CONFLICT (project_id, site_code) DO NOTHING",
                    connection, transaction);
                command.Parameters.AddWithValue("id", projectId);
                command.Parameters.AddWithValue("site", site);
                command.Parameters.AddWithValue("now", now);
                await command.ExecuteNonQueryAsync(ct);
            }
        }
        await transaction.CommitAsync(ct);
        return await FindProjectAsync(projectId, ct) ?? throw new StoreUnavailableException("项目写入后无法读取。");
    }

    public async Task RemoveProjectAsync(string projectId, CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        await using var connection = await OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "UPDATE ops.project SET removed_at = @now, updated_at = @now WHERE project_id = @id AND removed_at IS NULL",
            connection);
        command.Parameters.AddWithValue("now", now);
        command.Parameters.AddWithValue("id", projectId);
        await command.ExecuteNonQueryAsync(ct);
    }

    // ------------------------------------------------------------------ scope

    public async Task<List<string>> ListScopeSitesAsync(string projectId, CancellationToken ct)
    {
        await using var connection = await OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "SELECT site_code FROM ops.project_site WHERE project_id = @id AND removed_at IS NULL", connection);
        command.Parameters.AddWithValue("id", projectId);
        var sites = new List<string>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) sites.Add(reader.GetString(0));
        sites.Sort((left, right) => SiteRank(left).CompareTo(SiteRank(right)));
        return sites;
    }

    public async Task<ScopeRecord?> FindScopeAsync(string projectId, string siteCode, CancellationToken ct)
    {
        await using var connection = await OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "SELECT project_id, site_code, primary_provider_id, removed_at FROM ops.project_site " +
            "WHERE project_id = @id AND site_code = @site", connection);
        command.Parameters.AddWithValue("id", projectId);
        command.Parameters.AddWithValue("site", siteCode);
        await using var reader = await command.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct)) return null;
        return new ScopeRecord(reader.GetString(0), reader.GetString(1),
            reader.IsDBNull(2) ? null : reader.GetString(2), !reader.IsDBNull(3));
    }

    public async Task SetPrimaryProviderAsync(string projectId, string siteCode, string providerId, CancellationToken ct)
    {
        await using var connection = await OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "UPDATE ops.project_site SET primary_provider_id = @provider, updated_at = @now " +
            "WHERE project_id = @id AND site_code = @site AND removed_at IS NULL", connection);
        command.Parameters.AddWithValue("provider", providerId);
        command.Parameters.AddWithValue("now", DateTimeOffset.UtcNow);
        command.Parameters.AddWithValue("id", projectId);
        command.Parameters.AddWithValue("site", siteCode);
        await command.ExecuteNonQueryAsync(ct);
    }


    // ------------------------------------------------------------------ keywords

    public async Task<List<KeywordRecord>> ListKeywordsAsync(string projectId, string siteCode, CancellationToken ct)
    {
        await using var connection = await OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "SELECT keyword_id, keyword, created_at, removed_at FROM ops.traffic_keyword " +
            "WHERE project_id = @id AND site_code = @site ORDER BY created_at ASC, keyword_id ASC", connection);
        command.Parameters.AddWithValue("id", projectId);
        command.Parameters.AddWithValue("site", siteCode);
        var keywords = new List<KeywordRecord>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
            keywords.Add(new KeywordRecord(reader.GetString(0), reader.GetString(1),
                reader.GetFieldValue<DateTimeOffset>(2),
                reader.IsDBNull(3) ? null : reader.GetFieldValue<DateTimeOffset>(3)));
        return keywords;
    }

    public async Task<List<KeywordRecord>> InsertKeywordsAsync(string projectId, string siteCode,
        IReadOnlyList<string> keywords, CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        await using var connection = await OpenAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        var created = new List<KeywordRecord>();
        foreach (var keyword in keywords)
        {
            var keywordId = "kw_" + Guid.NewGuid().ToString("N");
            await using var command = new NpgsqlCommand(
                "INSERT INTO ops.traffic_keyword (keyword_id, project_id, site_code, keyword, created_at, updated_at) " +
                "VALUES (@keywordId, @id, @site, @keyword, @now, @now)", connection, transaction);
            command.Parameters.AddWithValue("keywordId", keywordId);
            command.Parameters.AddWithValue("id", projectId);
            command.Parameters.AddWithValue("site", siteCode);
            command.Parameters.AddWithValue("keyword", keyword);
            command.Parameters.AddWithValue("now", now);
            await command.ExecuteNonQueryAsync(ct);
            created.Add(new KeywordRecord(keywordId, keyword, now, null));
        }
        await transaction.CommitAsync(ct);
        return created;
    }

    public async Task<KeywordRecord?> RemoveKeywordAsync(string keywordId, CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        await using var connection = await OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "UPDATE ops.traffic_keyword SET removed_at = @now, updated_at = @now " +
            "WHERE keyword_id = @id AND removed_at IS NULL " +
            "RETURNING keyword_id, project_id, site_code, keyword, created_at",
            connection);
        command.Parameters.AddWithValue("now", now);
        command.Parameters.AddWithValue("id", keywordId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct)) return null;
        return new KeywordRecord(reader.GetString(0), reader.GetString(3),
            reader.GetFieldValue<DateTimeOffset>(4), now)
        {
            ProjectId = reader.GetString(1),
            SiteCode = reader.GetString(2),
        };
    }

    // ------------------------------------------------------------------ global service credentials
    //
    // A provider credential belongs to the service, not to a project or a site: one ordered ring per provider, shared by
    // every scope and every module. The secret column stays write-only (this role has no SELECT on it), the ring order is
    // deterministic (priority, created_at, credential_id) and only active credentials are used for same-provider failover.

    public async Task<List<CredentialRecord>> ListCredentialsAsync(CancellationToken ct)
    {
        await using var connection = await OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "SELECT credential_id, provider_id, masked_hint, priority, state, created_at, updated_at, last_invalid_at " +
            "FROM ops.service_credential WHERE removed_at IS NULL ORDER BY provider_id ASC, priority ASC, created_at ASC, credential_id ASC",
            connection);
        var credentials = new List<CredentialRecord>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
            credentials.Add(new CredentialRecord(reader.GetString(0), reader.GetString(1), reader.GetString(2),
                reader.GetInt32(3), reader.GetString(4), reader.GetFieldValue<DateTimeOffset>(5),
                reader.GetFieldValue<DateTimeOffset>(6),
                reader.IsDBNull(7) ? null : reader.GetFieldValue<DateTimeOffset>(7)));
        return credentials;
    }

    public async Task<int> NextCredentialPriorityAsync(string providerId, CancellationToken ct)
    {
        await using var connection = await OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "SELECT coalesce(max(priority), 0) FROM ops.service_credential " +
            "WHERE provider_id = @provider AND state <> 'disabled'", connection);
        command.Parameters.AddWithValue("provider", providerId);
        return Convert.ToInt32(await command.ExecuteScalarAsync(ct), CultureInfo.InvariantCulture) + 1;
    }

    // Duplicate keys are refused by the named unique constraint `ux_service_credential_provider_secret` (migration 0018)
    // inside the atomic insert below. There is deliberately no pre-query: the API role has no SELECT privilege on the
    // secret column, and PostgreSQL would also require it for the WHERE clause of such a query.
    private const string DuplicateSecretConstraint = "ux_service_credential_provider_secret";
    private const string PriorityConstraint = "ux_ops_service_credential_priority";

    public async Task<CredentialRecord> InsertCredentialAsync(string providerId, string secret, string maskedHint,
        int priority, CancellationToken ct)
    {
        var credentialId = "sc_" + Guid.NewGuid().ToString("N");
        var now = DateTimeOffset.UtcNow;
        await using var connection = await OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "INSERT INTO ops.service_credential " +
            "(credential_id, provider_id, secret, masked_hint, priority, state, created_at, updated_at) " +
            "VALUES (@id, @provider, @secret, @hint, @priority, 'active', @now, @now)", connection);
        command.Parameters.AddWithValue("id", credentialId);
        command.Parameters.AddWithValue("provider", providerId);
        command.Parameters.AddWithValue("secret", secret);
        command.Parameters.AddWithValue("hint", maskedHint);
        command.Parameters.AddWithValue("priority", priority);
        command.Parameters.AddWithValue("now", now);
        try { await command.ExecuteNonQueryAsync(ct); }
        catch (PostgresException ex) when (ex.SqlState == "23505" &&
            string.Equals(ex.ConstraintName, DuplicateSecretConstraint, StringComparison.Ordinal))
        {
            // Refused in every state, so a disabled or invalid value is never resurrected by re-adding it. The database
            // decides this: the API role cannot read the secret column to check for itself.
            throw new DuplicateCredentialException("该密钥已存在于此数据源，不会被重新加入（可能已停用或已失效）。");
        }
        catch (PostgresException ex) when (ex.SqlState == "23505" &&
            string.Equals(ex.ConstraintName, PriorityConstraint, StringComparison.Ordinal))
        {
            throw new PriorityConflictException($"数据源 {providerId} 已存在优先级 {priority} 的密钥，请留空或换一个优先级。");
        }
        return new CredentialRecord(credentialId, providerId, maskedHint, priority, "active", now, now, null);
    }

    public async Task<CredentialRecord?> UpdateCredentialAsync(string credentialId, string secret, string maskedHint,
        CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        await using var connection = await OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "UPDATE ops.service_credential SET secret = @secret, masked_hint = @hint, updated_at = @now, " +
            "state = CASE WHEN state = 'invalid' THEN 'active' ELSE state END, last_invalid_at = NULL " +
            "WHERE credential_id = @id AND removed_at IS NULL " +
            "RETURNING provider_id, priority, state, created_at", connection);
        command.Parameters.AddWithValue("id", credentialId);
        command.Parameters.AddWithValue("secret", secret);
        command.Parameters.AddWithValue("hint", maskedHint);
        command.Parameters.AddWithValue("now", now);
        try
        {
            await using var reader = await command.ExecuteReaderAsync(ct);
            if (!await reader.ReadAsync(ct)) return null;
            return new CredentialRecord(credentialId, reader.GetString(0), maskedHint, reader.GetInt32(1),
                reader.GetString(2), reader.GetFieldValue<DateTimeOffset>(3), now, null);
        }
        catch (PostgresException ex) when (ex.SqlState == "23505" &&
            string.Equals(ex.ConstraintName, DuplicateSecretConstraint, StringComparison.Ordinal))
        {
            throw new DuplicateCredentialException("该密钥已存在于此数据源，请输入不同的密钥。");
        }
    }

    public async Task<bool> DeleteCredentialAsync(string credentialId, CancellationToken ct)
    {
        await using var connection = await OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "UPDATE ops.service_credential SET secret = NULL, state = 'disabled', removed_at = @now, updated_at = @now " +
            "WHERE credential_id = @id AND removed_at IS NULL", connection);
        command.Parameters.AddWithValue("id", credentialId);
        command.Parameters.AddWithValue("now", DateTimeOffset.UtcNow);
        return await command.ExecuteNonQueryAsync(ct) > 0;
    }

    // Disabling is a soft state change: the row and its identity stay so history and ledger references keep resolving.
    public async Task<CredentialRecord?> DisableCredentialAsync(string credentialId, CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        await using var connection = await OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "UPDATE ops.service_credential SET state = 'disabled', updated_at = @now " +
            "WHERE credential_id = @id AND removed_at IS NULL RETURNING provider_id, masked_hint, priority, state, created_at, last_invalid_at",
            connection);
        command.Parameters.AddWithValue("now", now);
        command.Parameters.AddWithValue("id", credentialId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct)) return null;
        return new CredentialRecord(credentialId, reader.GetString(0), reader.GetString(1), reader.GetInt32(2),
            reader.GetString(3), reader.GetFieldValue<DateTimeOffset>(4), now,
            reader.IsDBNull(5) ? null : reader.GetFieldValue<DateTimeOffset>(5));
    }

    // Projects and sites for the central filter options: soft-removed rows are included (with an active flag) so the
    // history of a removed project or a deselected site stays filterable and readable.
    public async Task<List<ProjectOptionRecord>> ListProjectOptionsAsync(CancellationToken ct)
    {
        await using var connection = await OpenAsync(ct);
        var projects = new List<ProjectOptionRecord>();
        await using (var command = new NpgsqlCommand(
            "SELECT project_id, name, removed_at IS NULL, created_at FROM ops.project " +
            "ORDER BY created_at ASC, project_id ASC", connection))
        await using (var reader = await command.ExecuteReaderAsync(ct))
            while (await reader.ReadAsync(ct))
                projects.Add(new ProjectOptionRecord(reader.GetString(0), reader.GetString(1), reader.GetBoolean(2),
                    reader.GetFieldValue<DateTimeOffset>(3), []));
        if (projects.Count == 0) return projects;

        var byId = projects.ToDictionary(project => project.ProjectId, StringComparer.Ordinal);
        await using (var command = new NpgsqlCommand(
            "SELECT project_id, site_code, removed_at IS NULL FROM ops.project_site", connection))
        await using (var reader = await command.ExecuteReaderAsync(ct))
            while (await reader.ReadAsync(ct))
                if (byId.TryGetValue(reader.GetString(0), out var project))
                    project.Sites.Add(new SiteOptionRecord(reader.GetString(1), reader.GetBoolean(2)));
        foreach (var project in projects)
            project.Sites.Sort((left, right) => SiteRank(left.SiteCode).CompareTo(SiteRank(right.SiteCode)));
        return projects;
    }

    // ------------------------------------------------------------------ refresh requests
    public async Task<RequestRecord> InsertRequestAsync(RequestInsert insert, CancellationToken ct)
    {
        await using var connection = await OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "INSERT INTO ops.refresh_request (request_id, project_id, site_code, module_key, channel, provider_id, " +
            "interface_id, state, requested_at, requested_weeks, task_id, baseline_instance_ids, notes) " +
            "VALUES (@requestId, @projectId, @site, @module, @channel, @provider, @interface, 'pending', @now, " +
            "@weeks, @taskId, @baseline, @notes)", connection);
        command.Parameters.AddWithValue("requestId", insert.RequestId);
        command.Parameters.AddWithValue("projectId", insert.ProjectId);
        command.Parameters.AddWithValue("site", insert.SiteCode);
        command.Parameters.AddWithValue("module", insert.ModuleKey);
        command.Parameters.AddWithValue("channel", insert.Channel);
        command.Parameters.AddWithValue("provider", (object?)insert.ProviderId ?? DBNull.Value);
        command.Parameters.AddWithValue("interface", (object?)insert.InterfaceId ?? DBNull.Value);
        command.Parameters.AddWithValue("now", insert.RequestedAt);
        command.Parameters.AddWithValue("weeks", insert.RequestedWeeks);
        command.Parameters.AddWithValue("taskId", (object?)insert.TaskId ?? DBNull.Value);
        command.Parameters.AddWithValue("baseline", insert.BaselineInstanceIds);
        command.Parameters.AddWithValue("notes", insert.InitialNotes ?? []);
        try { await command.ExecuteNonQueryAsync(ct); }
        catch (PostgresException ex) when (ex.SqlState == "23505") { throw new RequestConflictException(); }
        return new RequestRecord
        {
            RequestId = insert.RequestId, ProjectId = insert.ProjectId, SiteCode = insert.SiteCode,
            ModuleKey = insert.ModuleKey, Channel = insert.Channel, ProviderId = insert.ProviderId,
            InterfaceId = insert.InterfaceId, State = "pending", RequestedAt = insert.RequestedAt,
            RequestedWeeks = insert.RequestedWeeks, TaskId = insert.TaskId, Notes = insert.InitialNotes ?? [],
        };
    }

    public async Task<RequestRecord?> FindOpenRequestAsync(string projectId, string siteCode, string moduleKey,
        CancellationToken ct)
    {
        var rows = await QueryRequestsAsync(
            "SELECT " + RequestColumns + RequestFrom +
            "WHERE r.project_id = @projectId AND r.site_code = @site AND r.module_key = @module " +
            "AND r.state IN ('pending', 'processing') LIMIT 1",
            ct, ("projectId", projectId), ("site", siteCode), ("module", moduleKey));
        return rows.FirstOrDefault();
    }

    public async Task<RequestRecord?> FindRequestAsync(string requestId, CancellationToken ct)
    {
        var rows = await QueryRequestsAsync(
            "SELECT " + RequestColumns + RequestFrom + "WHERE r.request_id = @requestId LIMIT 1",
            ct, ("requestId", requestId));
        return rows.FirstOrDefault();
    }

    public async Task<List<RequestRecord>> ListRequestsAsync(string projectId, string? siteCode, string? moduleKey,
        int limit, CancellationToken ct)
    {
        var sql = "SELECT " + RequestColumns + RequestFrom + "WHERE r.project_id = @projectId";
        var args = new List<(string, object?)> { ("projectId", projectId), ("take", limit) };
        if (siteCode is not null) { sql += " AND r.site_code = @site"; args.Add(("site", siteCode)); }
        if (moduleKey is not null) { sql += " AND r.module_key = @module"; args.Add(("module", moduleKey)); }
        sql += " ORDER BY r.requested_at DESC, r.request_id DESC LIMIT @take";
        return await QueryRequestsAsync(sql, ct, [.. args]);
    }

    public async Task<List<RequestRecord>> ListOpenRequestsAsync(string? projectId, CancellationToken ct)
    {
        var sql = "SELECT " + RequestColumns + RequestFrom + "WHERE r.state IN ('pending', 'processing')";
        var args = new List<(string, object?)>();
        if (projectId is not null) { sql += " AND r.project_id = @projectId"; args.Add(("projectId", projectId)); }
        sql += " ORDER BY r.requested_at ASC";
        return await QueryRequestsAsync(sql, ct, [.. args]);
    }

    // Central history: one page of runs over every project/site, filtered by the facts that are recorded on the row. No
    // aggregation happens here, so attribution stays exact; hasMore is derived from one extra row, never guessed.
    public async Task<RunPage> QueryCentralRunsAsync(RunFilter filter, CancellationToken ct)
    {
        var sql = "SELECT " + RequestColumns + RequestFrom + "WHERE true";
        var args = new List<(string, object?)> { ("take", filter.Limit + 1), ("skip", filter.Offset) };
        if (filter.ProjectId is not null) { sql += " AND r.project_id = @projectId"; args.Add(("projectId", filter.ProjectId)); }
        if (filter.SiteCode is not null) { sql += " AND r.site_code = @site"; args.Add(("site", filter.SiteCode)); }
        if (filter.ModuleKey is not null) { sql += " AND r.module_key = @module"; args.Add(("module", filter.ModuleKey)); }
        if (filter.ProviderId is not null) { sql += " AND r.provider_id = @provider"; args.Add(("provider", filter.ProviderId)); }
        if (filter.InterfaceId is not null) { sql += " AND r.interface_id = @interface"; args.Add(("interface", filter.InterfaceId)); }
        if (filter.Channel is not null) { sql += " AND r.channel = @channel"; args.Add(("channel", filter.Channel)); }
        if (filter.States is { Length: > 0 }) { sql += " AND r.state = ANY(@states)"; args.Add(("states", filter.States)); }
        sql += " ORDER BY r.requested_at DESC, r.request_id DESC LIMIT @take OFFSET @skip";
        var rows = await QueryRequestsAsync(sql, ct, [.. args]);
        var hasMore = rows.Count > filter.Limit;
        return new RunPage(hasMore ? rows.Take(filter.Limit).ToList() : rows, hasMore);
    }

    public async Task MarkRequestProcessingAsync(RequestRecord request, DateTimeOffset startedAt, CancellationToken ct)
    {
        await using var connection = await OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "UPDATE ops.refresh_request SET state = 'processing', started_at = coalesce(started_at, @started) " +
            "WHERE request_id = @requestId AND state = 'pending'", connection);
        command.Parameters.AddWithValue("started", startedAt);
        command.Parameters.AddWithValue("requestId", request.RequestId);
        await command.ExecuteNonQueryAsync(ct);
    }

    // The baseline instance list is recorded so a reconciler can tell which instance is new to this request, and the
    // bound instance is recorded as soon as exactly one new instance appeared after the run request.
    public async Task RecordLaunchAsync(string requestId, long[] baselineInstanceIds, long? instanceId, CancellationToken ct)
    {
        await using var connection = await OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "UPDATE ops.refresh_request SET baseline_instance_ids = @baseline, instance_id = @instance " +
            "WHERE request_id = @requestId", connection);
        command.Parameters.AddWithValue("baseline", baselineInstanceIds);
        command.Parameters.AddWithValue("instance", (object?)instanceId ?? DBNull.Value);
        command.Parameters.AddWithValue("requestId", requestId);
        await command.ExecuteNonQueryAsync(ct);
    }

    public async Task FinalizeRequestAsync(RequestFinal final, CancellationToken ct)
    {
        await using var connection = await OpenAsync(ct);
        await using var command = new NpgsqlCommand(
            "UPDATE ops.refresh_request SET state = @state, finished_at = @finished, started_at = coalesce(started_at, @started), " +
            "resolved_window_from = @from, resolved_window_to = @to, error_code = @errorCode, error_message = @errorMessage, " +
            "notes = @notes, missing_weeks = @missingWeeks::jsonb, progress = @progress " +
            "WHERE request_id = @requestId AND state IN ('pending', 'processing')", connection);
        command.Parameters.AddWithValue("state", final.State);
        command.Parameters.AddWithValue("finished", final.FinishedAt);
        command.Parameters.AddWithValue("started", (object?)final.StartedAt ?? DBNull.Value);
        command.Parameters.AddWithValue("from", (object?)final.WindowFrom ?? DBNull.Value);
        command.Parameters.AddWithValue("to", (object?)final.WindowTo ?? DBNull.Value);
        command.Parameters.AddWithValue("errorCode", (object?)final.ErrorCode ?? DBNull.Value);
        command.Parameters.AddWithValue("errorMessage", (object?)final.ErrorMessage ?? DBNull.Value);
        command.Parameters.AddWithValue("notes", final.Notes);
        command.Parameters.AddWithValue("missingWeeks", final.MissingWeeksJson);
        command.Parameters.AddWithValue("progress", (object?)final.Progress ?? DBNull.Value);
        command.Parameters.AddWithValue("requestId", final.RequestId);
        await command.ExecuteNonQueryAsync(ct);
    }

    // Provenance (projectName/projectActive/siteActive) is derived from the existing soft-removed rows, so a run of a
    // removed project or a deselected site stays readable and filterable instead of becoming an untraceable row.
    private const string RequestColumns =
        "r.request_id, r.project_id, r.site_code, r.module_key, r.channel, r.provider_id, r.interface_id, r.state, " +
        "r.requested_at, r.started_at, r.finished_at, r.requested_weeks, r.resolved_window_from, r.resolved_window_to, " +
        "r.error_code, r.error_message, r.notes, r.missing_weeks::text, r.task_id, r.instance_id, " +
        "r.baseline_instance_ids, r.progress::text, coalesce(p.name, r.project_id) AS project_name, " +
        "(p.project_id IS NOT NULL AND p.removed_at IS NULL) AS project_active, " +
        "(s.site_code IS NOT NULL AND s.removed_at IS NULL) AS site_active";

    private const string RequestFrom =
        " FROM ops.refresh_request r" +
        " LEFT JOIN ops.project p ON p.project_id = r.project_id" +
        " LEFT JOIN ops.project_site s ON s.project_id = r.project_id AND s.site_code = r.site_code ";

    private async Task<List<RequestRecord>> QueryRequestsAsync(string sql, CancellationToken ct,
        params (string Name, object? Value)[] args)
    {
        await using var connection = await OpenAsync(ct);
        await using var command = new NpgsqlCommand(sql, connection);
        foreach (var (name, value) in args) command.Parameters.AddWithValue(name, value ?? DBNull.Value);
        var records = new List<RequestRecord>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            records.Add(new RequestRecord
            {
                RequestId = reader.GetString(0),
                ProjectId = reader.GetString(1),
                SiteCode = reader.GetString(2),
                ModuleKey = reader.GetString(3),
                Channel = reader.GetString(4),
                ProviderId = reader.IsDBNull(5) ? null : reader.GetString(5),
                InterfaceId = reader.IsDBNull(6) ? null : reader.GetString(6),
                State = reader.GetString(7),
                RequestedAt = reader.GetFieldValue<DateTimeOffset>(8),
                StartedAt = reader.IsDBNull(9) ? null : reader.GetFieldValue<DateTimeOffset>(9),
                FinishedAt = reader.IsDBNull(10) ? null : reader.GetFieldValue<DateTimeOffset>(10),
                RequestedWeeks = reader.GetInt32(11),
                WindowFrom = reader.IsDBNull(12) ? null : reader.GetFieldValue<DateOnly>(12).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                WindowTo = reader.IsDBNull(13) ? null : reader.GetFieldValue<DateOnly>(13).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                ErrorCode = reader.IsDBNull(14) ? null : reader.GetString(14),
                ErrorMessage = reader.IsDBNull(15) ? null : reader.GetString(15),
                Notes = reader.IsDBNull(16) ? [] : reader.GetFieldValue<string[]>(16),
                MissingWeeksJson = reader.IsDBNull(17) ? "[]" : reader.GetString(17),
                TaskId = reader.IsDBNull(18) ? null : reader.GetString(18),
                InstanceId = reader.IsDBNull(19) ? null : reader.GetInt64(19),
                BaselineInstanceIds = reader.IsDBNull(20) ? [] : reader.GetFieldValue<long[]>(20),
                Progress = reader.IsDBNull(21) ? null : reader.GetString(21),
                ProjectName = reader.IsDBNull(22) ? null : reader.GetString(22),
                ProjectActive = !reader.IsDBNull(23) && reader.GetBoolean(23),
                SiteActive = !reader.IsDBNull(24) && reader.GetBoolean(24),
            });
        }
        return records;
    }

    // ------------------------------------------------------------------ usage ledger
    //
    // Fact grain per row: period + project + site + module + provider + interface + unit + charge state. Nothing is
    // summed across those dimensions here, so different native units are never combined and one project's history is
    // never folded into an untraceable total. A null quantity means the charge is unknown and is never counted as zero.

    // Public for the offline check: it only builds SQL text and parameters and touches no database.
    public static string UsageSql(UsageFilter filter, out List<(string Name, object? Value)> args)
    {
        var periodStart = filter.Granularity == "weekly"
            ? "date_trunc('week', b.business_date::timestamp)::date"
            : "b.business_date";
        var periodEnd = filter.Granularity == "weekly"
            ? "(date_trunc('week', b.business_date::timestamp)::date + 6)"
            : "b.business_date";
        // Filters are written against the real ledger columns. usage_ledger has NO module_key column: the module of a
        // ledger row comes only from its refresh_request, and the SELECT alias of the scoped CTE is not visible in
        // that CTE's own WHERE clause. The module filter therefore uses the same coalesce expression as the alias.
        const string where =
            " WHERE l.business_date BETWEEN @from AND @to";
        var filters = "";
        args = new List<(string Name, object? Value)> { ("from", filter.From), ("to", filter.To) };
        if (filter.ProjectId is not null) { filters += " AND l.project_id = @projectId"; args.Add(("projectId", filter.ProjectId)); }
        if (filter.SiteCode is not null) { filters += " AND l.site_code = @site"; args.Add(("site", filter.SiteCode)); }
        if (filter.ProviderId is not null) { filters += " AND l.provider_id = @provider"; args.Add(("provider", filter.ProviderId)); }
        if (filter.InterfaceId is not null) { filters += " AND l.interface_id = @interface"; args.Add(("interface", filter.InterfaceId)); }
        if (filter.ModuleKey is not null) { filters += " AND coalesce(r.module_key, 'unknown') = @module"; args.Add(("module", filter.ModuleKey)); }
        // One ledger row per attempt: the notes of that row are aggregated on their own, so no count and no summed
        // quantity is multiplied by the number of notes.
        return
            "WITH scoped AS (" +
            " SELECT l.ledger_id, l.business_date, l.project_id, l.site_code, l.provider_id, l.interface_id, l.unit," +
            " l.charge_state, l.quantity, l.outcome, l.notes, coalesce(r.module_key, 'unknown') AS module_key" +
            " FROM ops.usage_ledger l" +
            " LEFT JOIN ops.refresh_request r ON r.request_id = l.request_id" +
            where + filters +
            "), facts AS (" +
            " SELECT " + periodStart + " AS period_start, " + periodEnd + " AS period_end, b.project_id, b.site_code," +
            " b.module_key, b.provider_id, b.interface_id, b.unit, b.charge_state," +
            " sum(b.quantity) AS quantity, count(*) AS attempts," +
            " count(*) FILTER (WHERE b.outcome IN ('succeeded', 'empty', 'failed')) AS sent_requests," +
            " count(*) FILTER (WHERE b.outcome = 'failed') AS failed_sends," +
            " count(*) FILTER (WHERE b.outcome = 'notSent') AS not_sent_attempts" +
            " FROM scoped b GROUP BY period_start, period_end, b.project_id, b.site_code, b.module_key, b.provider_id," +
            " b.interface_id, b.unit, b.charge_state" +
            "), note_rows AS (" +
            " SELECT " + periodStart + " AS period_start, " + periodEnd + " AS period_end, b.project_id, b.site_code," +
            " b.module_key, b.provider_id, b.interface_id, b.unit, b.charge_state," +
            " array_agg(DISTINCT n.note ORDER BY n.note) FILTER (WHERE n.note IS NOT NULL) AS notes" +
            " FROM scoped b CROSS JOIN LATERAL unnest(b.notes) AS n(note)" +
            " GROUP BY period_start, period_end, b.project_id, b.site_code, b.module_key, b.provider_id, b.interface_id," +
            " b.unit, b.charge_state" +
            ")" +
            " SELECT f.period_start, f.period_end, f.project_id, f.site_code, coalesce(p.name, f.project_id) AS project_name," +
            " (p.project_id IS NOT NULL AND p.removed_at IS NULL) AS project_active," +
            " (s.site_code IS NOT NULL AND s.removed_at IS NULL) AS site_active," +
            " f.module_key, f.provider_id, f.interface_id, f.unit, f.charge_state, f.quantity, f.attempts, f.sent_requests," +
            " f.failed_sends, f.not_sent_attempts, coalesce(n.notes, '{}') AS notes" +
            " FROM facts f" +
            " LEFT JOIN note_rows n USING (period_start, period_end, project_id, site_code, module_key, provider_id," +
            " interface_id, unit, charge_state)" +
            " LEFT JOIN ops.project p ON p.project_id = f.project_id" +
            " LEFT JOIN ops.project_site s ON s.project_id = f.project_id AND s.site_code = f.site_code" +
            " ORDER BY f.period_start DESC, project_name, f.site_code, f.provider_id, f.interface_id, f.unit, f.charge_state";
    }
    public async Task<List<UsageRecord>> UsageAsync(UsageFilter filter, CancellationToken ct)
    {
        // B2 defect fix: the per-row notes array used to be unnested inside this query, so every count and every
        // summed quantity was multiplied by the number of notes on that ledger row. The fact aggregate and the
        // notes aggregate are now computed at the same grain in two separate steps and joined afterwards, which
        // keeps the fact grain (period + project + site + module + provider + interface + unit + charge state).
        var sql = UsageSql(filter, out var args);
        // A statement that fails after the connection opened must still answer the promised 503, never an
        // unhandled 500: the same safe reason as an unavailable connection is used, without the statement text.
        try
        {
            await using var connection = await OpenAsync(ct);
            await using var command = new NpgsqlCommand(sql, connection);
            foreach (var (name, value) in args) command.Parameters.AddWithValue(name, value ?? DBNull.Value);
            var records = new List<UsageRecord>();
            await using var reader = await command.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                records.Add(new UsageRecord(
                    reader.GetFieldValue<DateOnly>(0).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                    reader.GetFieldValue<DateOnly>(1).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                    reader.GetString(2), reader.GetString(3), reader.GetString(4), reader.GetBoolean(5), reader.GetBoolean(6),
                    reader.GetString(7), reader.GetString(8), reader.GetString(9), reader.GetString(10), reader.GetString(11),
                    reader.IsDBNull(12) ? null : Convert.ToDecimal(reader.GetValue(12), CultureInfo.InvariantCulture)
                        .ToString(CultureInfo.InvariantCulture),
                    reader.GetInt64(13), reader.GetInt64(14), reader.GetInt64(15), reader.GetInt64(16),
                    reader.IsDBNull(17) ? [] : reader.GetFieldValue<string[]>(17)));
            }
            return records;
        }
        catch (Exception error) when (IsQueryFailure(error))
        {
            throw StatementUnavailable(error);
        }
    }

    // Connection-level failures already carry their own safe message; a failed statement is reported the same way.
    private static bool IsQueryFailure(Exception error) =>
        error is NpgsqlException or TimeoutException or InvalidOperationException;

    private static StoreUnavailableException StatementUnavailable(Exception error) =>
        new("消耗账本查询不可用：" + Safe(error));

    // ------------------------------------------------------------------ current-month summary (B2)
    //
    // Reads the append-only ledger at its own grain for the current Shanghai natural month and groups per provider
    // and native unit only. The detail query's per-row notes are deliberately NOT expanded here: unnesting them
    // would multiply every count and quantity by the note count. Quantities stay exact decimal strings and a null
    // sum means no recorded usage in that charge state, never zero.
    public async Task<List<MonthlyUsageRecord>> MonthlyUsageAsync(DateOnly from, DateOnly to, CancellationToken ct)
    {
        const string sql =
            "SELECT l.provider_id, l.unit, " +
            "count(*)::bigint AS attempts, " +
            "count(*) FILTER (WHERE l.outcome IN ('succeeded', 'empty', 'failed'))::bigint AS sent_requests, " +
            "count(*) FILTER (WHERE l.outcome = 'failed')::bigint AS failed_sends, " +
            "count(*) FILTER (WHERE l.outcome = 'notSent')::bigint AS not_sent_attempts, " +
            "sum(l.quantity) FILTER (WHERE l.charge_state = 'confirmed') AS confirmed_quantity, " +
            "sum(l.quantity) FILTER (WHERE l.charge_state = 'estimated') AS estimated_quantity, " +
            "count(*) FILTER (WHERE l.charge_state = 'unknown')::bigint AS unknown_attempts, " +
            "count(*) FILTER (WHERE l.charge_state = 'notCharged')::bigint AS not_charged_attempts, " +
            "max(l.sent_at) AS as_of " +
            "FROM ops.usage_ledger l " +
            "WHERE l.business_date BETWEEN @from AND @to " +
            "GROUP BY l.provider_id, l.unit " +
            "ORDER BY l.provider_id, l.unit";
        try
        {
            await using var connection = await OpenAsync(ct);
            await using var command = new NpgsqlCommand(sql, connection);
            command.Parameters.AddWithValue("from", from);
            command.Parameters.AddWithValue("to", to);
            var records = new List<MonthlyUsageRecord>();
            await using var reader = await command.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                records.Add(new MonthlyUsageRecord(reader.GetString(0), reader.GetString(1),
                    reader.GetInt64(2), reader.GetInt64(3), reader.GetInt64(4), reader.GetInt64(5),
                    reader.IsDBNull(6) ? null : Convert.ToDecimal(reader.GetValue(6), CultureInfo.InvariantCulture)
                        .ToString(CultureInfo.InvariantCulture),
                    reader.IsDBNull(7) ? null : Convert.ToDecimal(reader.GetValue(7), CultureInfo.InvariantCulture)
                        .ToString(CultureInfo.InvariantCulture),
                    reader.GetInt64(8), reader.GetInt64(9), Moment(reader, 10)));
            }
            return records;
        }
        catch (Exception error) when (IsQueryFailure(error))
        {
            // A statement that fails after the connection opened is still the same 503 promise, never a raw 500.
            throw StatementUnavailable(error);
        }
    }

    // Npgsql hands a timestamptz back as DateTime or DateTimeOffset depending on the reader call, so both shapes
    // are accepted here and normalised to UTC instead of relying on a blind Convert.
    private static DateTimeOffset? Moment(NpgsqlDataReader reader, int ordinal)
    {
        if (reader.IsDBNull(ordinal)) return null;
        var value = reader.GetValue(ordinal);
        return value switch
        {
            DateTimeOffset offset => offset.ToUniversalTime(),
            DateTime moment => new DateTimeOffset(DateTime.SpecifyKind(moment, DateTimeKind.Utc)),
            _ => null,
        };
    }

    // Npgsql returns a `date` as DateOnly; the shape is mapped explicitly instead of going through Convert.
    private static DateOnly? Day(NpgsqlDataReader reader, int ordinal)
    {
        if (reader.IsDBNull(ordinal)) return null;
        var value = reader.GetValue(ordinal);
        return value switch
        {
            DateOnly day => day,
            DateTime moment => DateOnly.FromDateTime(moment),
            DateTimeOffset offset => DateOnly.FromDateTime(offset.UtcDateTime),
            _ => null,
        };
    }

    // ------------------------------------------------------------------ MCP latest attempt evidence (B3)
    //
    // Read-only metadata of the most recent recorded collection attempt PER PROJECT+SITE+MODULE. The scope identity
    // is selected explicitly: without project_id/site_code one newest attempt of a module would stand in for every
    // scope and a successful project could mask another project's failure. Manual and scheduled requests share the
    // scope on purpose (the newest request decides). Only the attempt's own state, timestamps and resolved window are
    // selected: no credential column, no error message, no payload and no write.
    // Public for the offline check: the statement only reads metadata and is never rewritten.
    public const string AttemptsSql =
        "SELECT DISTINCT ON (r.project_id, r.site_code, r.module_key) " +
        "r.project_id, r.site_code, r.module_key, r.request_id, r.provider_id, r.interface_id, r.state, " +
        "r.requested_at, r.started_at, r.finished_at, r.resolved_window_to, r.error_code, r.progress " +
        "FROM ops.refresh_request r " +
        "WHERE r.module_key = ANY(@modules) " +
        "ORDER BY r.project_id, r.site_code, r.module_key, r.requested_at DESC, r.request_id DESC";


    public async Task<List<CollectionAttemptRecord>> LatestCollectionAttemptsAsync(string[] moduleKeys, CancellationToken ct)
    {
        const string sql = AttemptsSql;
        try
        {
            await using var connection = await OpenAsync(ct);
            await using var command = new NpgsqlCommand(sql, connection);
            command.Parameters.AddWithValue("modules", moduleKeys);
            var records = new List<CollectionAttemptRecord>();
            await using var reader = await command.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                records.Add(new CollectionAttemptRecord(reader.GetString(2), reader.GetString(0), reader.GetString(1),
                    reader.GetString(3), reader.IsDBNull(4) ? null : reader.GetString(4),
                    reader.IsDBNull(5) ? null : reader.GetString(5), reader.GetString(6),
                    Moment(reader, 7), Moment(reader, 8), Moment(reader, 9), Day(reader, 10),
                    reader.IsDBNull(11) ? null : reader.GetString(11),
                    reader.IsDBNull(12) ? null : reader.GetDecimal(12)));
            }
            return records;
        }
        catch (Exception error) when (IsQueryFailure(error))
        {
            throw StatementUnavailable(error);
        }
    }

    // The CURRENT watchlist expectation of the two monitored MCP modules, one row per project+site+module. This is the
    // configuration the collector itself reads, not a derived Cartesian product: the keyword expectation is exactly the
    // stored enabled pair list (an unreadable/empty pair list means no collection), and the competitor expectation is the
    // number of enabled ASINs. `active` is the authoritative project+site liveness taken from ops.project and
    // ops.project_site (both are soft-removed): a project or site that was removed keeps its configuration row, so the
    // active flag is what stops a retired scope from being expected (and degrading the active set) for ever.
    // Counts and booleans only - no keyword text, no ASIN list, no credential, no payload.
    // Public for the offline check: the statement only reads metadata and is never rewritten.
    public const string ExpectationsSql =
        "SELECT 'keywordMonitoring' AS module_key, c.project_id, c.site_code, c.enabled," +
        " CASE WHEN c.enabled THEN jsonb_array_length(c.enabled_pairs) ELSE 0 END AS expected, c.updated_at," +
        " (p.removed_at IS NULL AND s.removed_at IS NULL) AS active" +
        " FROM ops.keyword_monitor_configuration c" +
        " JOIN ops.project p ON p.project_id = c.project_id" +
        " JOIN ops.project_site s ON s.project_id = c.project_id AND s.site_code = c.site_code" +
        " UNION ALL " +
        " SELECT 'competitorMonitoring', g.project_id, g.site_code, g.enabled, g.expected, g.updated_at," +
        " (p.removed_at IS NULL AND s.removed_at IS NULL)" +
        " FROM (SELECT project_id, site_code, coalesce(bool_or(enabled), false) AS enabled," +
        " (count(*) FILTER (WHERE enabled))::integer AS expected, max(updated_at) AS updated_at" +
        " FROM ops.competitor_monitor_configuration GROUP BY project_id, site_code) g" +
        " JOIN ops.project p ON p.project_id = g.project_id" +
        " JOIN ops.project_site s ON s.project_id = g.project_id AND s.site_code = g.site_code";

    public async Task<List<ScopeExpectation>> CollectionExpectationsAsync(CancellationToken ct)
    {
        const string sql = ExpectationsSql;
        try
        {
            await using var connection = await OpenAsync(ct);
            await using var command = new NpgsqlCommand(sql, connection);
            var records = new List<ScopeExpectation>();
            await using var reader = await command.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                records.Add(new ScopeExpectation(reader.GetString(0), reader.GetString(1), reader.GetString(2),
                    reader.GetBoolean(3), reader.GetInt32(4), Moment(reader, 5), reader.GetBoolean(6)));
            }
            return records;
        }
        catch (Exception error) when (IsQueryFailure(error))
        {
            throw StatementUnavailable(error);
        }
    }

    // ------------------------------------------------------------------ exceptions and records
    public sealed class StoreUnavailableException(string message) : Exception(message)
    {
        public string SafeMessage { get; } = message;
    }

    public sealed class RequestConflictException() : Exception("An open request already exists for this scope.");

    public sealed class PriorityConflictException(string message) : Exception(message);

    public sealed class DuplicateCredentialException(string message) : Exception(message);
}

public sealed record ProjectRecord(string ProjectId, string Name, DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt,
    List<string> Sites);

public sealed record ScopeRecord(string ProjectId, string SiteCode, string? PrimaryProviderId, bool Removed);

public sealed record KeywordRecord(string KeywordId, string Keyword, DateTimeOffset CreatedAt, DateTimeOffset? RemovedAt)
{
    public string ProjectId { get; init; } = "";
    public string SiteCode { get; init; } = "";
}

public sealed record CredentialRecord(string CredentialId, string ProviderId, string MaskedHint, int Priority,
    string State, DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt, DateTimeOffset? LastInvalidAt);

public sealed record SiteOptionRecord(string SiteCode, bool Active);

public sealed record ProjectOptionRecord(string ProjectId, string Name, bool Active, DateTimeOffset CreatedAt,
    List<SiteOptionRecord> Sites);

// Filters of the central reads: every dimension is a recorded fact of the row, never a derived guess.
public sealed record RunFilter(string? ProjectId, string? SiteCode, string? ModuleKey, string? ProviderId,
    string? InterfaceId, string[]? States, string? Channel, int Limit, int Offset);

public sealed record RunPage(List<RequestRecord> Rows, bool HasMore);

public sealed record UsageFilter(string? ProjectId, string? SiteCode, string? ModuleKey, string? ProviderId,
    string? InterfaceId, DateOnly From, DateOnly To, string Granularity);


public sealed record RequestInsert(string RequestId, string ProjectId, string SiteCode, string ModuleKey, string Channel,
    string? ProviderId, string? InterfaceId, DateTimeOffset RequestedAt, int RequestedWeeks, string? TaskId,
    long[] BaselineInstanceIds, string[]? InitialNotes = null);

public sealed record RequestFinal(string RequestId, string State, DateTimeOffset FinishedAt, DateTimeOffset? StartedAt,
    string? WindowFrom, string? WindowTo, string? ErrorCode, string? ErrorMessage, string[] Notes,
    string MissingWeeksJson, string? Progress);

public sealed class RequestRecord
{
    public string RequestId { get; init; } = "";
    public string ProjectId { get; init; } = "";
    public string SiteCode { get; init; } = "";
    public string ModuleKey { get; init; } = "";
    public string Channel { get; init; } = "";
    public string? ProviderId { get; init; }
    public string? InterfaceId { get; init; }
    public string State { get; init; } = "pending";
    public DateTimeOffset RequestedAt { get; init; }
    public DateTimeOffset? StartedAt { get; init; }
    public DateTimeOffset? FinishedAt { get; init; }
    public int RequestedWeeks { get; init; }
    public string? WindowFrom { get; init; }
    public string? WindowTo { get; init; }
    public string? ErrorCode { get; init; }
    public string? ErrorMessage { get; init; }
    public string[] Notes { get; init; } = [];
    public string MissingWeeksJson { get; init; } = "[]";
    public string? TaskId { get; init; }
    public long? InstanceId { get; init; }
    public long[] BaselineInstanceIds { get; init; } = [];
    public string? Progress { get; init; }

    // Derived on read from the soft-removed rows: a name that survives removal, and whether the project/site is active.
    public string? ProjectName { get; init; }
    public bool ProjectActive { get; init; }
    public bool SiteActive { get; init; }

    public bool IsOpen => State is "pending" or "processing";
}

public sealed record UsageRecord(string PeriodStart, string PeriodEnd, string ProjectId, string SiteCode,
    string ProjectName, bool ProjectActive, bool SiteActive, string ModuleKey, string ProviderId, string InterfaceId,
    string Unit, string ChargeState, string? Quantity, long Attempts, long SentRequests, long FailedSends,
    long NotSentAttempts, string[] Notes);

// One provider + native-unit fact row of the current-month summary (B2). Quantities are exact decimal strings.
public sealed record MonthlyUsageRecord(string ProviderId, string Unit, long Attempts, long SentRequests,
    long FailedSends, long NotSentAttempts, string? ConfirmedQuantity, string? EstimatedQuantity,
    long UnknownAttempts, long NotChargedAttempts, DateTimeOffset? AsOf);

// Read-only metadata of one recorded collection attempt (B3), always tied to its project+site scope. Only the
// attempt's own state, timestamps, resolved window and the collector's 0..1 progress fraction - never a credential,
// payload or message body.
public sealed record CollectionAttemptRecord(string ModuleKey, string ProjectId, string SiteCode, string RequestId,
    string? ProviderId, string? InterfaceId, string State, DateTimeOffset? RequestedAt, DateTimeOffset? StartedAt,
    DateTimeOffset? FinishedAt, DateOnly? ResolvedWindowTo, string? ErrorCode, decimal? Progress);

// The CURRENT collection expectation of one monitored MCP scope, read from the configuration the collector itself uses.
// Expected is the number of enabled keyword pairs / enabled competitor ASINs; UpdatedAt lets the health read notice that
// the configuration changed after the attempt it is comparing against. Active is the authoritative liveness of the
// project+site (ops.project / ops.project_site are soft-removed): a configuration row of a removed project or site is
// still readable history, but it is not a scope the health read must keep green.
public sealed record ScopeExpectation(string ModuleKey, string ProjectId, string SiteCode, bool Enabled, int Expected,
    DateTimeOffset? UpdatedAt, bool Active = true);
