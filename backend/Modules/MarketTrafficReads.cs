using System.Data;
using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

// Read model of the market traffic module. It reads only the published mart objects of migration 0016 through the
// existing reader connection: no raw payload is projected at query time, no provider is contacted and no Qinglong
// task is touched. One keyword is one series, a missing week stays missing (it is never zero-filled) and a real zero
// stays zero.
public static class MarketTrafficReads
{
    private const string WeekView = "mart.market_traffic_week";
    private const string Publication = "mart.market_traffic_publication";
    private const string InstalledReason =
        "运营看板的市场流量数据层尚未安装：database/migrations/0016_operations_dashboard.sql 未应用。";

    public sealed record SourceWeek(string PeriodFrom, string PeriodTo);

    public sealed record WeekPoint(string PeriodFrom, string PeriodTo, string? SearchVolume, string VolumeState,
        string? Rank, string RankState);

    public sealed record KeywordSeries(string KeywordId, string KeywordText, string ProviderId, WeekPoint[] Points,
        SourceWeek? LatestAvailableWeek, SourceWeek[] MissingWeeks);

    public sealed record PublicationState(bool Installed, string? UnavailableReason, SourceWeek? Latest, long WeekCount,
        string? AsOf);

    public sealed record ReadResult(bool Installed, string? UnavailableReason, KeywordSeries[] Series,
        SourceWeek[] Weeks, SourceWeek? LatestAvailableWeek, long WeekCount, string? AsOf);

    // Honest latest-availability of one scope+provider. It never invents a week: an absent publication row means
    // nothing has been published for this scope yet.
    public static async Task<PublicationState> ReadPublicationAsync(WorkbenchDbContext db, string projectId,
        string siteCode, string? providerId, CancellationToken ct)
    {
        var installed = await InstalledAsync(db, ct);
        if (!installed) return new PublicationState(false, InstalledReason, null, 0, null);
        if (providerId is null) return new PublicationState(true, null, null, 0, null);

        var args = new Dictionary<string, object?>
        {
            ["project"] = projectId, ["site"] = siteCode, ["provider"] = providerId,
        };
        var row = (await Rows(db,
            "SELECT to_char(latest_period_from, 'YYYY-MM-DD') AS latest_from, " +
            "to_char(latest_period_to, 'YYYY-MM-DD') AS latest_to, week_count, updated_at " +
            "FROM " + Publication + " WHERE project_id = @project AND site_code = @site AND provider_id = @provider",
            args, ct)).FirstOrDefault();
        if (row is null) return new PublicationState(true, null, null, 0, null);

        SourceWeek? latest = null;
        var latestFrom = row.S("latest_from") ?? "";
        var latestTo = row.S("latest_to") ?? "";
        if (latestFrom.Length == 10 && latestTo.Length == 10) latest = new SourceWeek(latestFrom, latestTo);
        return new PublicationState(true, null, latest, Convert.ToInt64(row["week_count"], CultureInfo.InvariantCulture),
            Moment(row["updated_at"]));
    }


    public static async Task<ReadResult> ReadAsync(WorkbenchDbContext db, string projectId, string siteCode,
        string providerId, IReadOnlyList<(string KeywordId, string Keyword)> keywords, int weeks, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var publication = await ReadPublicationAsync(db, projectId, siteCode, providerId, ct);
        if (!publication.Installed)
        {
            await tx.CommitAsync(ct);
            return new ReadResult(false, publication.UnavailableReason, [], [], null, 0, null);
        }

        var args = new Dictionary<string, object?>
        {
            ["project"] = projectId, ["site"] = siteCode, ["provider"] = providerId, ["take"] = weeks,
        };

        // The requested window is the latest N stored source weeks of this scope and provider. They are the weeks the
        // provider actually reported; they are never derived from a cron time or from a local calendar week.
        var weekRows = await Rows(db,
            "SELECT DISTINCT to_char(period_from, 'YYYY-MM-DD') AS period_from, " +
            "to_char(period_to, 'YYYY-MM-DD') AS period_to FROM " + WeekView +
            " WHERE project_id = @project AND site_code = @site AND provider_id = @provider" +
            " ORDER BY period_from DESC, period_to DESC LIMIT @take", args, ct);
        var selected = weekRows
            .Select(row => new SourceWeek(row.S("period_from") ?? "", row.S("period_to") ?? ""))
            .Where(week => week.PeriodFrom.Length == 10 && week.PeriodTo.Length == 10)
            .OrderBy(week => week.PeriodFrom, StringComparer.Ordinal)
            .ThenBy(week => week.PeriodTo, StringComparer.Ordinal)
            .ToList();

        var rowsByKeyword = new Dictionary<string, Dictionary<string, Dictionary<string, object?>>>(StringComparer.Ordinal);
        if (selected.Count > 0)
        {
            args["oldest"] = DateOnly.ParseExact(selected[0].PeriodFrom, "yyyy-MM-dd", CultureInfo.InvariantCulture);
            var rows = await Rows(db,
                "SELECT keyword_text, to_char(period_from, 'YYYY-MM-DD') AS period_from, " +
                "to_char(period_to, 'YYYY-MM-DD') AS period_to, search_volume, aba_rank " +
                "FROM " + WeekView +
                " WHERE project_id = @project AND site_code = @site AND provider_id = @provider" +
                " AND period_from >= @oldest", args, ct);
            foreach (var row in rows)
            {
                var keyword = row.S("keyword_text") ?? "";
                if (!rowsByKeyword.TryGetValue(keyword, out var byPeriod))
                    rowsByKeyword[keyword] = byPeriod = new Dictionary<string, Dictionary<string, object?>>(StringComparer.Ordinal);
                byPeriod[(row.S("period_from") ?? "") + "\u001f" + (row.S("period_to") ?? "")] = row;
            }
        }
        await tx.CommitAsync(ct);

        var series = new List<KeywordSeries>();
        foreach (var (keywordId, keywordText) in keywords)
        {
            var byPeriod = rowsByKeyword.GetValueOrDefault(keywordText);
            var points = new List<WeekPoint>();
            var missing = new List<SourceWeek>();
            foreach (var week in selected)
            {
                if (byPeriod is not null && byPeriod.TryGetValue(week.PeriodFrom + "\u001f" + week.PeriodTo, out var row))
                {
                    var volume = row.N("search_volume");
                    var rank = row.N("aba_rank");
                    points.Add(new WeekPoint(week.PeriodFrom, week.PeriodTo, Decimal(volume),
                        volume is null ? "missing" : volume == 0 ? "zero" : "present",
                        Decimal(rank), rank is null ? "missing" : "present"));
                }
                else
                {
                    // An absent week is not a zero: it is enumerated as a missing week and has no point.
                    missing.Add(week);
                }
            }
            var keywordLatest = points.Count > 0 ? new SourceWeek(points[^1].PeriodFrom, points[^1].PeriodTo) : null;
            series.Add(new KeywordSeries(keywordId, keywordText, providerId, [.. points], keywordLatest, [.. missing]));
        }

        return new ReadResult(true, null, [.. series], [.. selected], publication.Latest, publication.WeekCount,
            publication.AsOf);
    }

    private static async Task<bool> InstalledAsync(WorkbenchDbContext db, CancellationToken ct)
    {
        // Both lookups are cast to text: the read helper returns object values and an Npgsql regclass value cannot be
        // read as object. A missing object stays NULL, which is the honest "data layer not installed" case.
        var installed = (await Rows(db,
            "SELECT to_regclass('" + WeekView + "')::text AS week_view, " +
            "to_regclass('" + Publication + "')::text AS publication", null, ct))[0];
        return installed["week_view"] is not null && installed["publication"] is not null;
    }

    private static string? Moment(object? value) =>
        value is DateTime moment ? moment.ToString("yyyy-MM-ddTHH:mm:ssK", CultureInfo.InvariantCulture) : null;
}
