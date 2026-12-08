using System.Globalization;
using System.Text.Json;
using Yfn.Workbench.Api.Infrastructure;

namespace Yfn.Workbench.Api.Modules;

// Operations dashboard API: project/site configuration, per-scope keywords, provider choice, write-only provider
// keys, the market traffic read, refresh dispatch and run/consumption reads.
//
// Isolation: every request names a project and a site, and the site is validated against the sites of that project.
// Nothing is copied, inherited or deduplicated between scopes. Every endpoint except POST /api/operations/runs is a
// pure read that never reaches a provider or the Qinglong scheduler; opening the page or switching tabs therefore
// consumes no provider quota.
//
// The configuration/ledger connection is separate from the reader connection (see OperationsStore). A deployment
// without that connection reports 503 with a reason instead of an empty configuration.
public static class OperationsQueries
{
    public static void MapOperationsQueries(this WebApplication app)
    {
        app.MapGet("/api/operations/options", Options);
        app.MapPost("/api/operations/projects", CreateProject);
        app.MapPatch("/api/operations/projects/{projectId}", UpdateProject);
        app.MapDelete("/api/operations/projects/{projectId}", DeleteProject);
        app.MapGet("/api/operations/scopes/{projectId}/{siteCode}", ReadScope);
        app.MapPost("/api/operations/scopes/{projectId}/{siteCode}/keywords", AddKeywords);
        app.MapDelete("/api/operations/keywords/{keywordId}", RemoveKeyword);

        app.MapPost("/api/operations/scopes/{projectId}/{siteCode}/primary-provider", SetPrimaryProvider);
        app.MapPost("/api/operations/market-traffic/query", QueryMarketTraffic);
        app.MapPost("/api/operations/runs", StartRun);

        // Second, central area: global service credentials plus the run and consumption history of every implemented
        // consumer. No write here takes a project or a site, and no read here contacts a provider or the scheduler.
        app.MapGet("/api/shared-services/options", SharedOptions);
        app.MapPost("/api/shared-services/credentials", CreateCredential);
        app.MapPatch("/api/shared-services/credentials/{credentialId}", UpdateCredential);
        app.MapPost("/api/shared-services/credentials/{credentialId}/disable", DisableCredential);
        app.MapDelete("/api/shared-services/credentials/{credentialId}", DeleteCredential);
        app.MapGet("/api/shared-services/runs", SharedRuns);
        app.MapGet("/api/shared-services/usage", SharedUsage);
    }

    // ------------------------------------------------------------------ request bodies

    public sealed record ProjectWrite(string? Name, string[]? Sites);

    public sealed record KeywordWrite(string[]? Keywords);

    // A credential is global: no project, no site. Priority is its position inside that provider's ring.
    public sealed record CredentialWrite(string? ProviderId, string? Secret, int? Priority);
    public sealed record CredentialUpdate(string? Secret);

    public sealed record ProviderWrite(string? ProviderId);

    public sealed record MarketTrafficWrite(string? ProjectId, string? SiteCode, string[]? KeywordIds, int? Weeks);

    public sealed record RunWrite(string? ProjectId, string? SiteCode, string? ModuleKey);

    // ------------------------------------------------------------------ options

    private static async Task<IResult> Options(OperationsStore store, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        List<ProjectRecord> projects;
        try { projects = await store.ListProjectsAsync(ct); }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }

        var now = DateTimeOffset.UtcNow;
        return Results.Ok(new
        {
            // Projects keep their server order (created_at ascending); the client never re-sorts them.
            projects = projects.Select(project => new
            {
                projectId = project.ProjectId,
                name = project.Name,
                sites = project.Sites.Select(site => new { siteCode = site, label = OperationsCatalog.SiteLabel(site) }).ToArray(),
                createdAt = Moment(project.CreatedAt),
                updatedAt = Moment(project.UpdatedAt),
            }).ToArray(),
            sites = OperationsCatalog.Sites.Select(site => new { siteCode = site.SiteCode, label = site.Label }).ToArray(),
            modules = ModuleDtos(),
            providers = ProviderDtos(),
            metricFamilies = MetricFamilyDtos(),
            maxActiveKeywords = OperationsCatalog.MaxActiveKeywords,
            weeksWindow = new { @default = OperationsCatalog.DefaultWeeks, allowed = new[] { 5, 13, 26, 52 }, max = OperationsCatalog.MaxWeeks },
            businessTimeZone = OperationsCatalog.BusinessTimeZone,
            businessDate = Date(OperationsCatalog.BusinessDate(now)),
            asOf = Moment(now),
        });
    }

    // ------------------------------------------------------------------ projects

    private static async Task<IResult> CreateProject(OperationsStore store, ProjectWrite? body, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        var name = (body?.Name ?? "").Trim();
        if (name.Length is < 1 or > 120) return BadRequest("invalidName", "项目名称必须为 1 到 120 个字符。");
        var sites = body?.Sites;
        if (sites is null || sites.Length == 0) return BadRequest("emptySites", "项目必须至少选择一个站点。");
        if (sites.Any(site => !OperationsCatalog.IsSite(site))) return BadRequest("invalidSite", "站点只能是 UK/DE/FR/IT/ES。");
        var distinct = sites.Distinct(StringComparer.Ordinal).ToArray();

        try
        {
            if (await store.ProjectNameTakenAsync(name, null, ct))
                return Conflict("nameConflict", "项目名称已被使用。");
            // A new project starts every site empty: no keyword, no provider, no key, no stored week.
            var project = await store.CreateProjectAsync(name, distinct, ct);
            return Results.Ok(new
            {
                project = new
                {
                    projectId = project.ProjectId,
                    name = project.Name,
                    sites = project.Sites.Select(site => new { siteCode = site, label = OperationsCatalog.SiteLabel(site) }).ToArray(),
                    createdAt = Moment(project.CreatedAt),
                    updatedAt = Moment(project.UpdatedAt),
                },
            });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
    }

    private static async Task<IResult> UpdateProject(OperationsStore store, string projectId, ProjectWrite? body,
        CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        try
        {
            var project = await store.FindProjectAsync(projectId, ct);
            if (project is null) return NotFound("projectNotFound", "项目不存在或已删除。");

            string? name = null;
            if (body?.Name is not null)
            {
                name = body.Name.Trim();
                if (name.Length is < 1 or > 120) return BadRequest("invalidName", "项目名称必须为 1 到 120 个字符。");
                if (await store.ProjectNameTakenAsync(name, projectId, ct))
                    return Conflict("nameConflict", "项目名称已被使用。");
            }

            IReadOnlyList<string>? sites = null;
            if (body?.Sites is not null)
            {
                if (body.Sites.Length == 0) return BadRequest("emptySites", "项目必须至少选择一个站点。");
                if (body.Sites.Any(site => !OperationsCatalog.IsSite(site)))
                    return BadRequest("invalidSite", "站点只能是 UK/DE/FR/IT/ES。");
                var selectedSites = body.Sites.Distinct(StringComparer.Ordinal).ToArray();
                sites = selectedSites;
                // Deselecting a site is a soft removal. Only a genuinely pending/processing request of a deselected
                // scope delays it; retained keywords, keys, runs and stored weeks never block it and are never deleted.
                var blockedSite = await OpenRequestSiteAsync(store, project, selectedSites, ct);
                if (blockedSite is not null) return Conflict("activeRun", blockedSite);
            }

            var updated = await store.UpdateProjectAsync(projectId, name, sites, ct);
            return Results.Ok(new
            {
                project = new
                {
                    projectId = updated.ProjectId,
                    name = updated.Name,
                    sites = updated.Sites.Select(site => new { siteCode = site, label = OperationsCatalog.SiteLabel(site) }).ToArray(),
                    createdAt = Moment(updated.CreatedAt),
                    updatedAt = Moment(updated.UpdatedAt),
                },
            });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
    }

    private static async Task<IResult> DeleteProject(OperationsStore store, string projectId, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        try
        {
            var project = await store.FindProjectAsync(projectId, ct);
            if (project is null) return NotFound("projectNotFound", "项目不存在或已删除。");
            // Project removal is a soft removal: a scope of this project with a pending/processing request delays it
            // until that run finishes. Trend rows, run rows and ledger rows are kept; they are simply no longer exposed
            // as an active scope by this API, and no other project or site is touched.
            var blocked = await OpenRequestSiteAsync(store, project, null, ct);
            if (blocked is not null) return Conflict("activeRun", blocked);
            await store.RemoveProjectAsync(projectId, ct);
            return Results.Ok(new { removed = true });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
    }

    // The only thing that delays a removal is a genuinely open run of a scope being removed. A null result means no
    // such run exists. `keepSites` names the scopes that stay in the project (null for a whole-project removal).
    private static async Task<string?> OpenRequestSiteAsync(OperationsStore store, ProjectRecord project,
        IReadOnlyCollection<string>? keepSites, CancellationToken ct)
    {
        var open = await store.ListOpenRequestsAsync(project.ProjectId, ct);
        foreach (var request in open)
        {
            if (keepSites is not null && keepSites.Contains(request.SiteCode, StringComparer.Ordinal)) continue;
            return $"站点 {request.SiteCode} 仍有进行中的运行（{request.RequestId}），结束后才能移除。";
        }
        return null;
    }

    // ------------------------------------------------------------------ scope

    private static async Task<IResult> ReadScope(OperationsStore store, CollectionScheduler scheduler, WorkbenchDbContext db,
        string projectId, string siteCode, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        try
        {
            var project = await store.FindProjectAsync(projectId, ct);
            if (project is null) return NotFound("projectNotFound", "项目不存在或已删除。");
            if (!OperationsCatalog.IsSite(siteCode)) return BadRequest("invalidSite", "站点只能是 UK/DE/FR/IT/ES。");
            if (!project.Sites.Contains(siteCode, StringComparer.Ordinal))
                return BadRequest("siteNotInProject", $"站点 {siteCode} 不属于项目「{project.Name}」。");
            var scope = await store.FindScopeAsync(projectId, siteCode, ct);
            if (scope is null || scope.Removed) return NotFound("scopeNotFound", "该站点已从项目移除。");

            var keywords = await store.ListKeywordsAsync(projectId, siteCode, ct);
            var provider = OperationsCatalog.FindProvider(scope.PrimaryProviderId);
            var publication = await MarketTrafficReads.ReadPublicationAsync(db, projectId, siteCode,
                scope.PrimaryProviderId, ct);

            // The dashboard no longer has a runs endpoint: this read reconciles its own open row, so the single
            // current-action indicator (and the 15 s polling of it) reflects the real scheduler instance.
            var candidates = await store.ListRequestsAsync(projectId, siteCode, OperationsCatalog.MarketTrafficModule, 2, ct);
            await ReconcileOpenAsync(store, scheduler, candidates.Where(request => request.IsOpen).ToList(), ct);
            var openRun = await store.FindOpenRequestAsync(projectId, siteCode, OperationsCatalog.MarketTrafficModule, ct);
            var lastRun = (await store.ListRequestsAsync(projectId, siteCode, OperationsCatalog.MarketTrafficModule, 1, ct))
                .FirstOrDefault();

            var activeKeywords = keywords.Count(keyword => keyword.RemovedAt is null);
            var ring = RingCounts(await store.ListCredentialsAsync(ct), scope.PrimaryProviderId);
            var block = ReadinessBlock(activeKeywords, provider, ring?.Active ?? 0, openRun);

            return Results.Ok(new
            {
                scope = new
                {
                    projectId = scope.ProjectId,
                    projectName = project.Name,
                    siteCode = scope.SiteCode,
                    siteLabel = OperationsCatalog.SiteLabel(scope.SiteCode),
                    primaryProviderId = scope.PrimaryProviderId,
                    provider = provider is null ? null : ProviderDto(provider),
                    keywords = keywords.Select(keyword => new
                    {
                        keywordId = keyword.KeywordId,
                        keyword = keyword.Keyword,
                        createdAt = Moment(keyword.CreatedAt),
                        removedAt = keyword.RemovedAt is { } removed ? Moment(removed) : null,
                    }).ToArray(),
                    // Counts of the shared ring of the primary provider only: the dashboard never sees or manages a key.
                    credentials = ring is null
                        ? null
                        : new
                        {
                            providerId = ring.ProviderId,
                            active = ring.Active,
                            invalid = ring.Invalid,
                            disabled = ring.Disabled,
                            total = ring.Total,
                        },
                    modules = ModuleDtos(),
                    metricFamilies = MetricFamilyDtos(),
                    latestAvailableWeek = publication.Latest is null
                        ? null
                        : new { periodFrom = publication.Latest.PeriodFrom, periodTo = publication.Latest.PeriodTo },
                    coverage = new
                    {
                        expectedWeeks = OperationsCatalog.DefaultWeeks,
                        storedWeeks = publication.WeekCount,
                        asOf = publication.AsOf,
                    },
                    readiness = new
                    {
                        activeKeywords,
                        activeCredentials = ring?.Active ?? 0,
                        providerContractState = provider?.ContractState,
                        ready = block is null,
                    },
                    dispatchBlock = block,
                    openRun = openRun is null ? null : RunDto(openRun),
                    lastRun = lastRun is null ? null : RunDto(lastRun),
                    dataLayer = publication.Installed ? "installed" : "unavailable",
                    unavailableReason = publication.UnavailableReason,
                    businessTimeZone = OperationsCatalog.BusinessTimeZone,
                    businessDate = Date(OperationsCatalog.BusinessDate(DateTimeOffset.UtcNow)),
                    asOf = Moment(DateTimeOffset.UtcNow),
                },
            });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
    }

    private static object? ReadinessBlock(int activeKeywords, OperationsCatalog.Provider? provider, int activeCredentials,
        RequestRecord? openRun)
    {
        if (activeKeywords == 0)
            return Block("noKeywords", "尚未配置关键词：刷新会在任何计费调用前被拒绝。");
        if (provider is null)
            return Block("noPrimaryProvider", "尚未选择主数据源：刷新会在任何计费调用前被拒绝。");
        if (!string.Equals(provider.ContractState, "documented", StringComparison.Ordinal))
            return Block("adapterUnconfirmed",
                provider.UnavailableReason ?? "数据源接口契约未确认，已在计费调用前拒绝。");
        if (activeCredentials == 0)
            return Block("credentialsMissing", "主数据源在共享服务中没有可用密钥：刷新会在任何计费调用前被拒绝。");
        if (openRun is not null)
            return Block("activeRun", "此范围已有进行中的运行。");
        return null;
    }

    // ------------------------------------------------------------------ keywords

    private static async Task<IResult> AddKeywords(OperationsStore store, string projectId, string siteCode,
        KeywordWrite? body, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        try
        {
            var project = await store.FindProjectAsync(projectId, ct);
            if (project is null) return NotFound("projectNotFound", "项目不存在或已删除。");
            if (!OperationsCatalog.IsSite(siteCode)) return BadRequest("invalidSite", "站点只能是 UK/DE/FR/IT/ES。");
            if (!project.Sites.Contains(siteCode, StringComparer.Ordinal))
                return BadRequest("siteNotInProject", $"站点 {siteCode} 不属于项目「{project.Name}」。");
            var scope = await store.FindScopeAsync(projectId, siteCode, ct);
            if (scope is null || scope.Removed) return NotFound("scopeNotFound", "该站点已从项目移除。");

            var requested = body?.Keywords;
            if (requested is null || requested.Length == 0)
                return BadRequest("emptyKeywords", "至少需要一个关键词。");
            if (requested.Length > OperationsCatalog.MaxActiveKeywords)
                return BadRequest("tooManyKeywords", $"每个范围最多 {OperationsCatalog.MaxActiveKeywords} 个关键词。");

            var existing = (await store.ListKeywordsAsync(projectId, siteCode, ct))
                .Where(keyword => keyword.RemovedAt is null)
                .Select(keyword => keyword.Keyword)
                .ToHashSet(StringComparer.Ordinal);
            var accepted = new List<string>();
            var rejected = new List<object>();
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (var raw in requested)
            {
                // The literal text is preserved (internal whitespace included); only the ends are trimmed.
                var text = (raw ?? "").Trim();
                if (text.Length == 0) { rejected.Add(new { keyword = raw ?? "", reason = "empty" }); continue; }
                if (text.Length > OperationsCatalog.MaxKeywordLength)
                { rejected.Add(new { keyword = text, reason = "tooLong" }); continue; }
                if (existing.Contains(text) || !seen.Add(text))
                { rejected.Add(new { keyword = text, reason = "duplicate" }); continue; }
                accepted.Add(text);
            }

            if (existing.Count + accepted.Count > OperationsCatalog.MaxActiveKeywords)
                return BadRequest("tooManyKeywords", $"每个范围最多 {OperationsCatalog.MaxActiveKeywords} 个关键词。");

            List<KeywordRecord> created = accepted.Count == 0
                ? []
                : await store.InsertKeywordsAsync(projectId, siteCode, accepted, ct);
            return Results.Ok(new
            {
                created = created.Select(keyword => new
                {
                    keywordId = keyword.KeywordId,
                    keyword = keyword.Keyword,
                    createdAt = Moment(keyword.CreatedAt),
                    removedAt = (string?)null,
                }).ToArray(),
                rejected,
            });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
    }

    private static async Task<IResult> RemoveKeyword(OperationsStore store, string keywordId, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        try
        {
            // Soft removal only: the keyword row and every stored week stay, so history remains explainable.
            var keyword = await store.RemoveKeywordAsync(keywordId, ct);
            if (keyword is null) return NotFound("keywordNotFound", "关键词不存在或已移除。");
            return Results.Ok(new
            {
                keyword = new
                {
                    keywordId = keyword.KeywordId,
                    keyword = keyword.Keyword,
                    createdAt = Moment(keyword.CreatedAt),
                    removedAt = keyword.RemovedAt is { } removed ? Moment(removed) : null,
                },
            });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
    }

    // ------------------------------------------------------------------ primary provider

    private static async Task<IResult> SetPrimaryProvider(OperationsStore store, string projectId, string siteCode,
        ProviderWrite? body, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        try
        {
            var project = await store.FindProjectAsync(projectId, ct);
            if (project is null) return NotFound("projectNotFound", "项目不存在或已删除。");
            if (!OperationsCatalog.IsSite(siteCode)) return BadRequest("invalidSite", "站点只能是 UK/DE/FR/IT/ES。");
            if (!project.Sites.Contains(siteCode, StringComparer.Ordinal))
                return BadRequest("siteNotInProject", $"站点 {siteCode} 不属于项目「{project.Name}」。");
            var scope = await store.FindScopeAsync(projectId, siteCode, ct);
            if (scope is null || scope.Removed) return NotFound("scopeNotFound", "该站点已从项目移除。");
            var providerId = body?.ProviderId;
            if (!OperationsCatalog.IsProvider(providerId)) return BadRequest("invalidProvider", "数据源标识无效。");

            // The primary provider is a scope setting and may be chosen before the shared ring holds a key for it; the
            // scope then reports credentialsMissing instead of failing the write. No other provider is ever called.
            await store.SetPrimaryProviderAsync(projectId, siteCode, providerId!, ct);
            return Results.Ok(new { primaryProviderId = providerId });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
    }

    // ------------------------------------------------------------------ global service credentials
    //
    // One ordered ring per provider, shared by every project, site and module. No route here takes a project or a site,
    // no route reads a secret back, and no route validates a value against a provider (that would consume quota).

    private static async Task<IResult> SharedOptions(OperationsStore store, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        try
        {
            var projects = await store.ListProjectOptionsAsync(ct);
            var credentials = await store.ListCredentialsAsync(ct);
            return Results.Ok(new
            {
                providers = OperationsCatalog.Providers.Select(provider => new
                {
                    providerId = provider.ProviderId,
                    name = provider.Name,
                    interfaceId = provider.InterfaceId,
                    unit = provider.Unit,
                    unitLabel = provider.UnitLabel,
                    countingRule = provider.CountingRule,
                    state = provider.ContractState,
                    unavailableReason = provider.UnavailableReason,
                    credentials = credentials
                        .Where(credential => string.Equals(credential.ProviderId, provider.ProviderId, StringComparison.Ordinal))
                        .Select(CredentialDto).ToArray(),
                    ring = RingCounts(credentials, provider.ProviderId),
                    consumers = OperationsCatalog.ConsumersOf(provider.ProviderId)
                        .Select(consumer => new { moduleKey = consumer.ModuleKey, label = consumer.Label, interfaceId = consumer.InterfaceId })
                        .ToArray(),
                }).ToArray(),
                modules = ModuleDtos(),
                consumers = OperationsCatalog.Consumers.Select(consumer => new
                {
                    moduleKey = consumer.ModuleKey,
                    label = consumer.Label,
                    providerId = consumer.ProviderId,
                    interfaceId = consumer.InterfaceId,
                }).ToArray(),
                // Removed projects and deselected sites are listed with active=false so their history stays filterable.
                projects = projects.Select(project => new
                {
                    projectId = project.ProjectId,
                    name = project.Name,
                    active = project.Active,
                    sites = project.Sites.Select(site => new
                    {
                        siteCode = site.SiteCode,
                        label = OperationsCatalog.SiteLabel(site.SiteCode),
                        active = site.Active,
                    }).ToArray(),
                }).ToArray(),
                sites = OperationsCatalog.Sites.Select(site => new { siteCode = site.SiteCode, label = site.Label }).ToArray(),
                runStates = RunStateOptions,
                channels = new[] { "manual", "schedule" },
                usageLimits = new { dailyMaxDays = DailyUsageMaxDays, weeklyMaxWeeks = WeeklyUsageMaxWeeks },
                businessTimeZone = OperationsCatalog.BusinessTimeZone,
                businessDate = Date(OperationsCatalog.BusinessDate(DateTimeOffset.UtcNow)),
                asOf = Moment(DateTimeOffset.UtcNow),
            });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
    }

    private static async Task<IResult> CreateCredential(OperationsStore store, CredentialWrite? body, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        var providerId = body?.ProviderId;
        if (!OperationsCatalog.IsProvider(providerId)) return BadRequest("invalidProvider", "数据源标识无效。");
        var secret = body?.Secret;
        if (secret is null || secret.Length == 0) return BadRequest("emptySecret", "密钥不能为空。");
        if (secret.Length is < 8 or > 512) return BadRequest("invalidSecret", "密钥长度必须在 8 到 512 个字符之间。");
        if (body!.Priority is { } supplied && supplied < 1)
            return BadRequest("invalidPriority", "优先级必须是不小于 1 的整数。");

        try
        {
            // No duplicate pre-query: the unique constraint on (providerId, secret) is enforced by the atomic insert, which
            // is the only way this role may compare a value it cannot read back.
            var priority = body.Priority ?? await store.NextCredentialPriorityAsync(providerId!, ct);
            // Only the last four characters are ever returned; the secret is written once and never read back.
            var hint = "…" + secret[^4..];
            var credential = await store.InsertCredentialAsync(providerId!, secret, hint, priority, ct);
            return Results.Ok(new { credential = CredentialDto(credential) });
        }
        catch (OperationsStore.DuplicateCredentialException ex) { return Conflict("duplicateSecret", ex.Message); }
        catch (OperationsStore.PriorityConflictException ex) { return Conflict("priorityConflict", ex.Message); }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
    }

    private static async Task<IResult> UpdateCredential(OperationsStore store, string credentialId,
        CredentialUpdate? body, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        var secret = body?.Secret;
        if (string.IsNullOrEmpty(secret)) return BadRequest("emptySecret", "密钥不能为空。");
        if (secret.Length is < 8 or > 512) return BadRequest("invalidSecret", "密钥长度必须在 8 到 512 个字符之间。");
        try
        {
            var credential = await store.UpdateCredentialAsync(credentialId, secret, "…" + secret[^4..], ct);
            if (credential is null) return NotFound("credentialNotFound", "密钥不存在。");
            return Results.Ok(new { credential = CredentialDto(credential) });
        }
        catch (OperationsStore.DuplicateCredentialException ex) { return Conflict("duplicateSecret", ex.Message); }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
    }

    private static async Task<IResult> DeleteCredential(OperationsStore store, string credentialId, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        try
        {
            if (!await store.DeleteCredentialAsync(credentialId, ct))
                return NotFound("credentialNotFound", "密钥不存在。");
            return Results.Ok(new { credentialId, deleted = true });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
    }

    private static async Task<IResult> DisableCredential(OperationsStore store, string credentialId, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        try
        {
            // Soft: the row keeps its identity so run and ledger references stay resolvable.
            var credential = await store.DisableCredentialAsync(credentialId, ct);
            if (credential is null) return NotFound("credentialNotFound", "密钥不存在。");
            return Results.Ok(new { credential = CredentialDto(credential) });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
    }

    // ------------------------------------------------------------------ central runs

    private static async Task<IResult> SharedRuns(OperationsStore store, CollectionScheduler scheduler, string? projectId,
        string? siteCode, string? moduleKey, string? providerId, string? interfaceId, string? state, string? channel,
        int? limit, int? offset, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        var take = limit ?? 50;
        if (take is < 1 or > 200) return BadRequest("invalidLimit", "limit 必须在 1 到 200 之间。");
        var skip = offset ?? 0;
        if (skip < 0) return BadRequest("invalidOffset", "offset 不能为负数。");
        var filter = ParseRunFilter(projectId, siteCode, moduleKey, providerId, interfaceId, state, channel, take, skip);
        if (filter.Error is { } filterError) return BadRequest(filterError.Code, filterError.Detail);

        try
        {
            // Only the rows of this page are reconciled, which bounds the scheduler traffic of one read.
            var first = await store.QueryCentralRunsAsync(filter.Value!, ct);
            await ReconcileOpenAsync(store, scheduler, first.Rows.Where(run => run.IsOpen).ToList(), ct);
            var page = first.HasMore || first.Rows.Any(run => run.IsOpen)
                ? await store.QueryCentralRunsAsync(filter.Value!, ct)
                : first;
            return Results.Ok(new
            {
                runs = page.Rows.Select(RunDto).ToArray(),
                limit = take,
                offset = skip,
                hasMore = page.HasMore,
                queryEcho = new
                {
                    projectId, siteCode, moduleKey, providerId, interfaceId,
                    state = filter.Value!.States, channel,
                },
                businessTimeZone = OperationsCatalog.BusinessTimeZone,
                businessDate = Date(OperationsCatalog.BusinessDate(DateTimeOffset.UtcNow)),
                asOf = Moment(DateTimeOffset.UtcNow),
            });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
    }

    // ------------------------------------------------------------------ central usage

    private static async Task<IResult> SharedUsage(OperationsStore store, string? projectId, string? siteCode,
        string? from, string? to, string? granularity, string? moduleKey, string? providerId, string? interfaceId,
        CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        var mode = granularity ?? "daily";
        if (mode is not ("daily" or "weekly")) return BadRequest("invalidGranularity", "granularity 只能是 daily 或 weekly。");
        if (siteCode is not null && !OperationsCatalog.IsSite(siteCode))
            return BadRequest("invalidSite", "站点只能是 UK/DE/FR/IT/ES。");
        if (moduleKey is not null && !OperationsCatalog.IsModule(moduleKey))
            return BadRequest("invalidModule", "模块标识无效。");
        if (providerId is not null && !OperationsCatalog.IsProvider(providerId))
            return BadRequest("invalidProvider", "数据源标识无效。");
        if (!TryDate(from, out var start) || !TryDate(to, out var end))
            return BadRequest("invalidRange", "from 与 to 必须是 yyyy-MM-dd 日期。");
        if (end < start) return BadRequest("invalidRange", "to 不能早于 from。");
        var days = end.DayNumber - start.DayNumber;
        if (mode == "daily" && days >= DailyUsageMaxDays)
            return BadRequest("invalidRange", $"按日视图最多 {DailyUsageMaxDays} 天。");
        if (mode == "weekly" && days >= WeeklyUsageMaxWeeks * 7)
            return BadRequest("invalidRange", $"按周视图最多 {WeeklyUsageMaxWeeks} 周。");

        try
        {
            var rows = await store.UsageAsync(new UsageFilter(projectId, siteCode, moduleKey, providerId, interfaceId,
                start, end, mode), ct);
            return Results.Ok(new
            {
                granularity = mode,
                // Fact grain: one row per period + project + site + module + provider + interface + unit + charge state.
                rows = rows.Select(row => new
                {
                    periodStart = row.PeriodStart,
                    periodEnd = row.PeriodEnd,
                    projectId = row.ProjectId,
                    siteCode = row.SiteCode,
                    projectName = row.ProjectName,
                    projectActive = row.ProjectActive,
                    siteActive = row.SiteActive,
                    moduleKey = row.ModuleKey,
                    providerId = row.ProviderId,
                    interfaceId = row.InterfaceId,
                    unit = row.Unit,
                    unitLabel = UnitLabel(row.Unit),
                    chargeState = row.ChargeState,
                    // A null quantity means the charge is unknown; it is never rendered as zero.
                    quantity = row.Quantity,
                    attempts = row.Attempts,
                    sentRequests = row.SentRequests,
                    failedSends = row.FailedSends,
                    notSentAttempts = row.NotSentAttempts,
                    notes = row.Notes,
                }).ToArray(),
                appliedFrom = Date(start),
                appliedTo = Date(end),
                queryEcho = new { projectId, siteCode, moduleKey, providerId, interfaceId, granularity = mode, from = Date(start), to = Date(end) },
                businessTimeZone = OperationsCatalog.BusinessTimeZone,
                businessDate = Date(OperationsCatalog.BusinessDate(DateTimeOffset.UtcNow)),
                asOf = Moment(DateTimeOffset.UtcNow),
            });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
    }

    // Public for the offline check (it is reached through the private route handler); it is not a route and it touches
    // no database, provider or scheduler.
    public static (RunFilter? Value, (string Code, string Detail)? Error) ParseRunFilter(string? projectId,
        string? siteCode, string? moduleKey, string? providerId, string? interfaceId, string? state, string? channel,
        int limit, int offset)
    {
        if (siteCode is not null && !OperationsCatalog.IsSite(siteCode))
            return (null, ("invalidSite", "站点只能是 UK/DE/FR/IT/ES。"));
        if (moduleKey is not null && !OperationsCatalog.IsModule(moduleKey))
            return (null, ("invalidModule", "模块标识无效。"));
        if (providerId is not null && !OperationsCatalog.IsAnyProvider(providerId))
            return (null, ("invalidProvider", "数据源标识无效。"));
        if (channel is not null && channel is not ("manual" or "schedule"))
            return (null, ("invalidChannel", "channel 只能是 manual 或 schedule。"));
        string[]? states = null;
        if (state is not null)
        {
            // A comma list is accepted so "in progress" is one request; an unknown state is refused, never dropped.
            // `stopped` is a state the shared table really stores (the collector's cooperatively stopped run), so it is
            // filterable exactly like the four older ones.
            states = state.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            if (states.Length == 0 || states.Any(value => !RunStateOptions.Contains(value, StringComparer.Ordinal)))
                return (null, ("invalidState",
                    "state 只能是 pending、processing、completed、failed、stopped 或以逗号分隔的组合。"));
        }
        return (new RunFilter(projectId, siteCode, moduleKey, providerId, interfaceId, states, channel, limit, offset), null);
    }

    // The states ops.refresh_request really holds: pending/processing while a run is open, then one terminal state.
    // `stopped` is written by the collector when a stop or pause request ended the run before publication. Public so
    // the offline check can prove the advertised list and the accepted filter are the same list.
    public static readonly string[] RunStateOptions = ["pending", "processing", "completed", "failed", "stopped"];

    private const int DailyUsageMaxDays = 92;
    private const int WeeklyUsageMaxWeeks = 26;

    // ------------------------------------------------------------------ market traffic read

    private static async Task<IResult> QueryMarketTraffic(OperationsStore store, WorkbenchDbContext db,
        MarketTrafficWrite? body, CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        var projectId = body?.ProjectId;
        var siteCode = body?.SiteCode;
        if (string.IsNullOrWhiteSpace(projectId) || siteCode is null)
            return BadRequest("invalidBody", "请求必须包含 projectId 与 siteCode。");
        if (!OperationsCatalog.IsSite(siteCode)) return BadRequest("invalidSite", "站点只能是 UK/DE/FR/IT/ES。");
        var weeks = body!.Weeks ?? OperationsCatalog.DefaultWeeks;
        if (weeks is < 1 or > OperationsCatalog.MaxWeeks)
            return BadRequest("invalidWeeks", $"weeks 必须在 1 到 {OperationsCatalog.MaxWeeks} 之间。");
        var keywordIds = body.KeywordIds;
        if (keywordIds is null || keywordIds.Length == 0)
            return BadRequest("emptyKeywords", "至少需要一个关键词。");
        if (keywordIds.Length > OperationsCatalog.MaxActiveKeywords)
            return BadRequest("tooManyKeywords", $"每个范围最多 {OperationsCatalog.MaxActiveKeywords} 个关键词。");
        if (keywordIds.Distinct(StringComparer.Ordinal).Count() != keywordIds.Length)
            return BadRequest("duplicateKeyword", "关键词标识不能重复。");

        try
        {
            var project = await store.FindProjectAsync(projectId, ct);
            if (project is null) return NotFound("projectNotFound", "项目不存在或已删除。");
            if (!project.Sites.Contains(siteCode, StringComparer.Ordinal))
                return BadRequest("siteNotInProject", $"站点 {siteCode} 不属于项目「{project.Name}」。");
            var scope = await store.FindScopeAsync(projectId, siteCode, ct);
            if (scope is null || scope.Removed) return NotFound("scopeNotFound", "该站点已从项目移除。");

            var keywords = await store.ListKeywordsAsync(projectId, siteCode, ct);
            var byId = keywords.ToDictionary(keyword => keyword.KeywordId, StringComparer.Ordinal);
            var requested = new List<(string KeywordId, string Keyword)>();
            foreach (var keywordId in keywordIds)
            {
                if (!byId.TryGetValue(keywordId, out var keyword))
                    return BadRequest("unknownKeyword", $"关键词标识不属于该范围：{keywordId}");
                requested.Add((keyword.KeywordId, keyword.Keyword));
            }

            var provider = OperationsCatalog.FindProvider(scope.PrimaryProviderId);
            if (provider is null)
            {
                // A read never fails because the scope is not configured; it reports that it cannot be answered.
                return Results.Ok(UnavailableBody("noPrimaryProvider", "尚未选择主数据源，无法读取周度数据。",
                    requested, weeks, null));
            }

            var read = await MarketTrafficReads.ReadAsync(db, projectId, siteCode, provider.ProviderId, requested,
                weeks, ct);
            if (!read.Installed)
                return Results.Ok(UnavailableBody("dataLayerNotInstalled",
                    read.UnavailableReason ?? "市场流量数据层尚未安装。", requested, weeks, provider));

            var covered = read.Series.Sum(series => series.Points.Length);
            var missing = read.Series.SelectMany(series => series.MissingWeeks)
                .GroupBy(week => week.PeriodFrom + "\u001f" + week.PeriodTo)
                .Select(group => group.First())
                .OrderBy(week => week.PeriodFrom, StringComparer.Ordinal)
                .ToArray();
            var completeness = read.Weeks.Length == 0
                ? "complete"
                : missing.Length == 0 ? "complete" : "partial";
            var warnings = new List<string>();
            if (read.Weeks.Length == 0) warnings.Add("noStoredWeeks");
            if (missing.Length > 0) warnings.Add("missingSourceWeeks");

            return Results.Ok(new
            {
                queryEcho = new
                {
                    projectId,
                    siteCode,
                    keywordIds = keywordIds,
                    weeks,
                },
                source = "mart.market_traffic_week",
                grain = "project+site+provider+keyword+sourceWeek",
                providerId = provider.ProviderId,
                interfaceId = provider.InterfaceId,
                metric = MetricFamilyDto(OperationsCatalog.AbaFamily),
                metricFamilies = MetricFamilyDtos(),
                // One series per keyword; there is never an aggregate series and never a cross-provider join.
                series = read.Series.Select(series => new
                {
                    keywordId = series.KeywordId,
                    keywordText = series.KeywordText,
                    providerId = series.ProviderId,
                    points = series.Points.Select(point => new
                    {
                        periodFrom = point.PeriodFrom,
                        periodTo = point.PeriodTo,
                        searchVolume = new { value = point.SearchVolume, state = point.VolumeState },
                        rank = new { value = point.Rank, state = point.RankState },
                    }).ToArray(),
                    latestAvailableWeek = series.LatestAvailableWeek is null
                        ? null
                        : new { periodFrom = series.LatestAvailableWeek.PeriodFrom, periodTo = series.LatestAvailableWeek.PeriodTo },
                    missingWeeks = series.MissingWeeks
                        .Select(week => new { periodFrom = week.PeriodFrom, periodTo = week.PeriodTo }).ToArray(),
                }).ToArray(),
                weeks = read.Weeks.Select(week => new { periodFrom = week.PeriodFrom, periodTo = week.PeriodTo }).ToArray(),
                coverage = new
                {
                    expectedWeeks = weeks,
                    coveredWeeks = covered,
                    storedWeeks = read.WeekCount,
                    missingWeeks = missing.Select(week => new { periodFrom = week.PeriodFrom, periodTo = week.PeriodTo }).ToArray(),
                    asOf = read.AsOf,
                },
                latestAvailableWeek = read.LatestAvailableWeek is null
                    ? null
                    : new { periodFrom = read.LatestAvailableWeek.PeriodFrom, periodTo = read.LatestAvailableWeek.PeriodTo },
                completeness,
                warnings = warnings.ToArray(),
                unavailableReason = (string?)null,
                businessTimeZone = OperationsCatalog.BusinessTimeZone,
                asOf = Moment(DateTimeOffset.UtcNow),
            });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
    }

    private static object UnavailableBody(string code, string reason, IReadOnlyList<(string KeywordId, string Keyword)> requested,
        int weeks, OperationsCatalog.Provider? provider) => new
    {
        queryEcho = new { keywordIds = requested.Select(item => item.KeywordId).ToArray(), weeks },
        source = "mart.market_traffic_week",
        grain = "project+site+provider+keyword+sourceWeek",
        providerId = provider?.ProviderId,
        interfaceId = provider?.InterfaceId,
        metric = MetricFamilyDto(OperationsCatalog.AbaFamily),
        metricFamilies = MetricFamilyDtos(),
        series = Array.Empty<object>(),
        weeks = Array.Empty<object>(),
        coverage = new { expectedWeeks = weeks, coveredWeeks = 0, storedWeeks = 0, missingWeeks = Array.Empty<object>(), asOf = (string?)null },
        latestAvailableWeek = (object?)null,
        completeness = "unavailable",
        warnings = new[] { code },
        unavailableReason = reason,
        businessTimeZone = OperationsCatalog.BusinessTimeZone,
        asOf = Moment(DateTimeOffset.UtcNow),
    };

    // ------------------------------------------------------------------ refresh dispatch
    private static async Task<IResult> StartRun(OperationsStore store, CollectionScheduler scheduler, RunWrite? body,
        CancellationToken ct)
    {
        if (!store.Available) return Unavailable(store);
        var projectId = body?.ProjectId;
        var siteCode = body?.SiteCode;
        var moduleKey = body?.ModuleKey;
        if (string.IsNullOrWhiteSpace(projectId) || siteCode is null || moduleKey is null)
            return BadRequest("invalidBody", "请求必须包含 projectId、siteCode 与 moduleKey。");
        if (!OperationsCatalog.IsModule(moduleKey)) return BadRequest("invalidModule", "模块标识无效。");
        var module = OperationsCatalog.FindModule(moduleKey);
        if (!string.Equals(module.State, "implemented", StringComparison.Ordinal))
            return Conflict("moduleNotImplemented", module.UnavailableReason ?? "该模块尚未实现，只有占位标签。");
        // Top100 collections are dispatched by their own endpoint, which needs a category configuration; this ABA
        // dispatch path must never start a Top100 run with a week window.
        if (string.Equals(moduleKey, OperationsCatalog.Top100Module, StringComparison.Ordinal))
            return BadRequest("useTop100Endpoint", "Top100 刷新请使用 /api/operations/top100/refresh。");
        // Keyword monitoring has its own immediate-refresh endpoint (scope, selection, credential ring, scheduler gate and
        // one accepted request identity); this ABA week-window dispatch path must never route it through unrelated code.
        if (moduleKey == KeywordMonitoringQueries.ModuleKey)
            return BadRequest("useKeywordEndpoint", "关键词监控刷新请使用 /api/operations/keyword-monitoring/refresh。");
        // Competitor monitoring has its own immediate-snapshot endpoint (watchlist, credential ring, scheduler gate and
        // one accepted request identity); this week-window dispatch path must never route it through unrelated code.
        if (moduleKey == CompetitorMonitoringQueries.ModuleKey)
            return BadRequest("useCompetitorEndpoint", "竞品监控刷新请使用 /api/operations/competitor-monitoring/refresh。");

        try
        {
            var project = await store.FindProjectAsync(projectId, ct);
            if (project is null) return NotFound("projectNotFound", "项目不存在或已删除。");
            if (!OperationsCatalog.IsSite(siteCode)) return BadRequest("invalidSite", "站点只能是 UK/DE/FR/IT/ES。");
            if (!project.Sites.Contains(siteCode, StringComparer.Ordinal))
                return BadRequest("siteNotInProject", $"站点 {siteCode} 不属于项目「{project.Name}」。");
            var scope = await store.FindScopeAsync(projectId, siteCode, ct);
            if (scope is null || scope.Removed) return NotFound("scopeNotFound", "该站点已从项目移除。");

            var keywords = (await store.ListKeywordsAsync(projectId, siteCode, ct))
                .Where(keyword => keyword.RemovedAt is null).ToList();
            if (keywords.Count == 0)
                return Conflict("noKeywords", "尚未配置关键词：刷新会在任何计费调用前被拒绝。");
            var provider = OperationsCatalog.FindProvider(scope.PrimaryProviderId);
            if (provider is null)
                return Conflict("noPrimaryProvider", "尚未选择主数据源：刷新会在任何计费调用前被拒绝。");
            if (!string.Equals(provider.ContractState, "documented", StringComparison.Ordinal))
                return Conflict("adapterUnconfirmed", provider.UnavailableReason ?? "数据源接口契约未确认，已在计费调用前拒绝。");
            // Readiness reads the shared ring of the primary provider; the collector resolves the same ring, so the
            // dashboard cannot report ready while the collector would have no key.
            var ring = RingCounts(await store.ListCredentialsAsync(ct), provider.ProviderId);
            if ((ring?.Active ?? 0) == 0)
                return Conflict("credentialsMissing", "主数据源在共享服务中没有可用密钥：刷新会在任何计费调用前被拒绝。");

            // Gate first: a refused dispatch writes no request row and performs no billable call.
            var gate = await scheduler.CheckMarketTrafficAsync(ct);
            if (!gate.Pass)
                return Conflict(gate.BlockCode ?? "other", gate.Reason ?? "刷新被拒绝。");

            var open = await store.FindOpenRequestAsync(projectId, siteCode, moduleKey, ct);
            if (open is not null) return Conflict("activeRun", "此范围已有进行中的运行。");

            var requestId = "mtr_" + Guid.NewGuid().ToString("N");
            var requestedAt = DateTimeOffset.UtcNow;
            RequestRecord request;
            try
            {
                // The durable request row is written before the single run request, so an aborted HTTP call leaves a
                // reconcilable record instead of a silent gap.
                request = await store.InsertRequestAsync(new RequestInsert(requestId, projectId, siteCode, moduleKey,
                    "manual", provider.ProviderId, provider.InterfaceId, requestedAt,
                    OperationsCatalog.DefaultWeeks, scheduler.MarketTrafficTaskId, []), ct);
            }
            catch (OperationsStore.RequestConflictException)
            {
                return Conflict("activeRun", "此范围已有进行中的运行。");
            }

            var launch = await scheduler.LaunchMarketTrafficAsync(ct);
            if (launch.StatusCode != 200)
            {
                await store.FinalizeRequestAsync(new RequestFinal(requestId, "failed", DateTimeOffset.UtcNow, null,
                    null, null, launch.BlockCode ?? "other", launch.Reason ?? "刷新被拒绝。",
                    [launch.BlockCode ?? "dispatchRefused"], "[]", null), ct);
                return Conflict(launch.BlockCode ?? "other", launch.Reason ?? "刷新被拒绝。");
            }

            await store.RecordLaunchAsync(requestId, launch.BaselineInstanceIds, launch.InstanceId, ct);
            var stored = await store.FindRequestAsync(requestId, ct) ?? request;
            return Results.Ok(new { run = RunDto(stored), warnings = launch.Warnings });
        }
        catch (OperationsStore.StoreUnavailableException ex) { return Unavailable(ex.SafeMessage); }
    }

    // Open rows are reconciled on read (never by a timer): a bound instance is evaluated from its terminal state and
    // its single completion record, so a pending row cannot stay open once the instance has provably finished.
    private static async Task ReconcileOpenAsync(OperationsStore store, CollectionScheduler scheduler,
        IReadOnlyList<RequestRecord> openRows, CancellationToken ct)
    {
        foreach (var request in openRows)
        {
            if (!request.IsOpen) continue;
            if (!string.Equals(request.ModuleKey, OperationsCatalog.MarketTrafficModule, StringComparison.Ordinal))
                continue;
            var evidence = request.InstanceId is { } instanceId
                ? await scheduler.ReadMarketTrafficEvidenceAsync(instanceId, request.RequestId, request.ProjectId,
                    request.SiteCode, ct)
                : await scheduler.ReadMarketTrafficScheduleEvidenceAsync(request.RequestId, request.ProjectId,
                    request.SiteCode, request.RequestedAt, ct);
            if (evidence is null) continue;

            if (!evidence.Terminal)
            {
                if (evidence.Phase == "processing" && request.State == "pending")
                    await store.MarkRequestProcessingAsync(request, DateTimeOffset.UtcNow, ct);
                continue;
            }

            await store.FinalizeRequestAsync(new RequestFinal(request.RequestId,
                evidence.Verified ? "completed" : "failed",
                ParseMoment(evidence.FinishedAt) ?? DateTimeOffset.UtcNow,
                ParseMoment(evidence.StartedAt),
                evidence.WindowFrom, evidence.WindowTo,
                evidence.Verified ? null : "marketTrafficNotVerified",
                evidence.Verified ? null : evidence.Problem,
                evidence.Notes, MissingWeeksJson(evidence.MissingWeeks), evidence.Progress), ct);
        }
    }

    private static string UnitLabel(string unit) => unit switch
    {
        "credits" => "积分 (Credits)",
        "request" => "次请求",
        "callConsumption" => "调用消耗",
        _ => unit,
    };

    // ------------------------------------------------------------------ DTO helpers

    // Ring health of one provider, computed from the shared table: only counts leave this layer.
    private sealed record RingSummary(string ProviderId, int Active, int Invalid, int Disabled, int Total);

    private static RingSummary? RingCounts(IReadOnlyList<CredentialRecord> credentials, string? providerId)
    {
        if (providerId is null) return null;
        var ring = credentials
            .Where(credential => string.Equals(credential.ProviderId, providerId, StringComparison.Ordinal))
            .ToList();
        return new RingSummary(providerId, ring.Count(credential => credential.State == "active"),
            ring.Count(credential => credential.State == "invalid"),
            ring.Count(credential => credential.State == "disabled"), ring.Count);
    }

    // The only representation any endpoint returns: a masked hint, never the secret.
    private static object CredentialDto(CredentialRecord credential) => new
    {
        credentialId = credential.CredentialId,
        providerId = credential.ProviderId,
        maskedHint = credential.MaskedHint,
        priority = credential.Priority,
        state = credential.State,
        createdAt = Moment(credential.CreatedAt),
        updatedAt = Moment(credential.UpdatedAt),
        lastInvalidAt = credential.LastInvalidAt is { } invalid ? Moment(invalid) : null,
    };

    private static object[] ModuleDtos() => OperationsCatalog.Modules.Select(module => new
    {
        moduleKey = module.ModuleKey,
        label = module.Label,
        state = module.State,
        unavailableReason = module.UnavailableReason,
    }).ToArray();

    // The provider catalogue carries the native unit and the official counting rule; the endpoint value is not
    // returned because a documented endpoint may embed a credential placeholder.
    private static object[] ProviderDtos() => OperationsCatalog.Providers.Select(ProviderDto).ToArray();

    private static object ProviderDto(OperationsCatalog.Provider provider) => new
    {
        providerId = provider.ProviderId,
        name = provider.Name,
        interfaceId = provider.InterfaceId,
        unit = provider.Unit,
        unitLabel = provider.UnitLabel,
        countingRule = provider.CountingRule,
        state = provider.ContractState,
        unavailableReason = provider.UnavailableReason,
    };

    private static object MetricFamilyDto(OperationsCatalog.MetricFamily family) => new
    {
        family = family.Family,
        state = family.State,
        unit = family.Unit,
        axisRole = family.AxisRole,
        unavailableReason = family.UnavailableReason,
    };

    private static object[] MetricFamilyDtos() => OperationsCatalog.MetricFamilies.Select(MetricFamilyDto).ToArray();

    private static object RunDto(RequestRecord request) => new
    {
        runId = request.RequestId,
        moduleKey = request.ModuleKey,
        projectId = request.ProjectId,
        siteCode = request.SiteCode,
        projectName = request.ProjectName,
        projectActive = request.ProjectActive,
        siteActive = request.SiteActive,
        channel = request.Channel,
        interfaceId = request.InterfaceId,
        providerId = request.ProviderId,
        state = request.State,
        requestedAt = Moment(request.RequestedAt),
        startedAt = request.StartedAt is { } started ? Moment(started) : null,
        finishedAt = request.FinishedAt is { } finished ? Moment(finished) : null,
        progress = request.Progress,
        requestedWeeks = request.RequestedWeeks,
        resolvedWindow = request.WindowFrom is { } windowFrom && request.WindowTo is { } windowTo
            ? new { from = windowFrom, to = windowTo }
            : null,
        errorCode = request.ErrorCode,
        errorMessage = request.ErrorMessage,
        notes = request.Notes,
        missingWeeks = MissingWeeks(request.MissingWeeksJson),
        businessTimeZone = OperationsCatalog.BusinessTimeZone,
    };

    private static object Block(string blockCode, string reason) => new { blockCode, unavailableReason = reason };

    private static object[] MissingWeeks(string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.ValueKind != JsonValueKind.Array) return [];
            var weeks = new List<object>();
            foreach (var week in doc.RootElement.EnumerateArray())
            {
                var from = week.ValueKind == JsonValueKind.Object && week.TryGetProperty("periodFrom", out var fromValue)
                    ? fromValue.GetString() : null;
                var to = week.ValueKind == JsonValueKind.Object && week.TryGetProperty("periodTo", out var toValue)
                    ? toValue.GetString() : null;
                if (from is { Length: 10 } && to is { Length: 10 }) weeks.Add(new { periodFrom = from, periodTo = to });
            }
            return [.. weeks];
        }
        catch (JsonException) { return []; }
    }

    private static string MissingWeeksJson(IReadOnlyList<CollectionScheduler.MarketTrafficWeek> weeks) =>
        JsonSerializer.Serialize(weeks.Select(week => new { periodFrom = week.PeriodFrom, periodTo = week.PeriodTo }));

    // Timestamps are presented in the Asia/Shanghai business offset so the client shows one unambiguous +08:00 value.
    private static string Moment(DateTimeOffset value) =>
        value.ToOffset(TimeSpan.FromHours(8)).ToString("yyyy-MM-ddTHH:mm:sszzz", CultureInfo.InvariantCulture);

    private static DateTimeOffset? ParseMoment(string? value) =>
        value is not null && DateTimeOffset.TryParse(value, CultureInfo.InvariantCulture,
            DateTimeStyles.AssumeUniversal, out var parsed) ? parsed : null;

    private static string Date(DateOnly value) => value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static bool TryDate(string? value, out DateOnly date) =>
        DateOnly.TryParseExact(value, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out date);

    private static IResult BadRequest(string code, string detail) =>
        Results.Json(new { title = code, detail }, statusCode: StatusCodes.Status400BadRequest);

    private static IResult NotFound(string code, string detail) =>
        Results.Json(new { title = code, detail }, statusCode: StatusCodes.Status404NotFound);

    private static IResult Conflict(string blockCode, string reason) =>
        Results.Json(new { blockCode, title = blockCode, unavailableReason = reason },
            statusCode: StatusCodes.Status409Conflict);

    private static IResult Unavailable(OperationsStore store) => Unavailable(store.Problem ?? "配置数据层不可用。");

    private static IResult Unavailable(string reason) =>
        Results.Json(new { title = "operationsDataLayerUnavailable", unavailableReason = reason, detail = reason },
            statusCode: StatusCodes.Status503ServiceUnavailable);
}
