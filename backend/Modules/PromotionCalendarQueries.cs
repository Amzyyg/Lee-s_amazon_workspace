using System.Data;
using System.Globalization;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Yfn.Workbench.Api.Infrastructure;
using static Yfn.Workbench.Api.Infrastructure.ReadQueries;

namespace Yfn.Workbench.Api.Modules;

public static class PromotionCalendarQueries
{
    private static readonly string[] Kinds = ["deal", "coupon", "prime", "promotion"];
    private static readonly string[] StatusGroups = ["active", "waiting", "attention", "draft", "unknown"];
    public const string DefaultStatuses = "active,waiting,attention";
    public static void MapPromotionCalendarQueries(this WebApplication app) =>
        app.MapGet("/api/operations/promotion-calendar", Get);

    public sealed record CalendarEvent(string Key, string ActivityKey, string Kind, string SourceId,
        string? ActivityId, string? Name, string SourceAccount, string? MarketId, string? ShopName,
        string? Country, string? Asin, string? Msku, string? ProductTitle, string? Status,
        string? StartsAt, string? EndsAt, string? StartDay, string? EndDay, string? DateIssue,
        string? Discount, string? DiscountType, string? DiscountCurrency, string? DealType,
        string? SourceUpdatedAt, string? ObservedAt, bool MappingConfirmed, string StatusGroup, string? ImageUrl);

    public static DateTime? SourceDate(string? value) => DateTime.TryParseExact(value,
        ["yyyy-MM-dd HH:mm:ss", "yyyy-MM-dd'T'HH:mm:ss", "yyyy-MM-dd"],
        CultureInfo.InvariantCulture, DateTimeStyles.None, out var date) ? date : null;

    public static string StatusGroup(string? status) => status?.Trim().ToUpperInvariant() switch
    {
        "RUNNING" or "ACTIVE" => "active",
        "APPROVED" => "waiting",
        "ACTIVE_WITH_SUPPRESSIONS" or "SUPPRESSED" => "attention",
        "DRAFT" => "draft",
        "ENDED" or "EXPIRED" or "CANCELLED" or "CANCELED" => "closed",
        _ => "unknown"
    };

    public static (DateOnly Start, DateOnly End)? DateWindow(string month, DateOnly today)
    {
        if (month.Length == 0) return (today.AddDays(-1), today.AddDays(28));
        if (!DateOnly.TryParseExact(month + "-01", "yyyy-MM-dd", CultureInfo.InvariantCulture,
                DateTimeStyles.None, out var first) || first.Year is < 1900 or > 9998) return null;
        return (first, first.AddMonths(1).AddDays(-1));
    }

    public static bool Visible(CalendarEvent e, DateOnly today, DateOnly first, DateOnly last, string[] statuses)
    {
        // Source terminal states always win; date expiry also hides stale nonterminal source statuses.
        if (e.StatusGroup == "closed" || !statuses.Contains(e.StatusGroup)) return false;
        if (SourceDate(e.EndsAt) is { } end && DateOnly.FromDateTime(end) < today) return false;
        return e.DateIssue is not null ||
            string.CompareOrdinal(e.StartDay, last.ToString("yyyy-MM-dd")) <= 0 &&
            string.CompareOrdinal(e.EndDay, first.ToString("yyyy-MM-dd")) >= 0;
    }

    private static string Identity(params string?[] parts) => JsonSerializer.Serialize(parts);
    public static CalendarEvent Map(Dictionary<string, object?> r)
    {
        var start = SourceDate(r.S("starts_at"));
        var end = SourceDate(r.S("ends_at"));
        var confirmed = (bool)r["mapping_confirmed"]!;
        var issue = !confirmed ? "schemaUnconfirmed" : start is null || end is null
            ? "missingDate" : end < start ? "invalidRange" : null;
        var activityKey = Identity(r.S("source_account"), r.S("market_id"), r.S("kind"), r.S("scope_base"), r.S("entity_key"));
        return new CalendarEvent(Identity(activityKey, r.S("product_ordinal")), activityKey,
            r.S("kind")!, r.S("source_id")!, r.S("activity_id"), r.S("activity_name"),
            r.S("source_account")!, r.S("market_id"), r.S("shop_name"), r.S("country"),
            r.S("asin"), r.S("msku"), r.S("product_title"), r.S("source_status"),
            r.S("starts_at"), r.S("ends_at"), issue is null ? start!.Value.ToString("yyyy-MM-dd") : null,
            issue is null ? end!.Value.ToString("yyyy-MM-dd") : null, issue,
            r.S("discount"), r.S("discount_type"), r.S("discount_currency"), r.S("deal_type"),
            r.S("source_updated_at"), r["observed_at"] is DateTime stamp ? stamp.ToString("O") : null,
            confirmed, StatusGroup(r.S("source_status")), null);
    }

    private static async Task<IResult> Get(WorkbenchDbContext db, CancellationToken ct,
        string? month = null, string kind = "all", string sourceAccount = "", string marketId = "",
        string asin = "", int page = 1, int pageSize = 25, string statuses = DefaultStatuses)
    {
        month = month?.Trim() ?? "";
        var today = DateOnly.FromDateTime(DateTimeOffset.UtcNow.ToOffset(TimeSpan.FromHours(8)).DateTime);
        var window = DateWindow(month, today);
        var selectedStatuses = statuses.Split(',', StringSplitOptions.TrimEntries).Distinct().ToArray();
        if (window is null || (kind != "all" && !Kinds.Contains(kind)) || page is < 1 or > 100000 ||
            pageSize is not (25 or 50 or 100) || sourceAccount.Length > 200 || marketId.Length > 100 || asin.Length > 100 ||
            selectedStatuses.Any(s => !StatusGroups.Contains(s)) ||
            (sourceAccount.Length == 0) != (marketId.Length == 0))
            return Results.BadRequest(new { title = "Invalid promotion calendar query" });
        asin = asin.Trim();
        var (first, last) = window.Value;
        var startDay = first.ToString("yyyy-MM-dd");
        var endDay = last.ToString("yyyy-MM-dd");
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var installed = (await Rows(db, "SELECT to_regclass('mart.promotion_calendar_event')::text AS events, " +
            "to_regclass('mart.promotion_calendar_source')::text AS sources", null, ct))[0];
        if (installed["events"] is null || installed["sources"] is null)
            return Results.Problem(title: "促销日历尚未启用", detail: "需要应用0026只读视图迁移并启用新版API。",
                statusCode: StatusCodes.Status503ServiceUnavailable);

        var args = new Dictionary<string, object?> { ["account"] = sourceAccount, ["market"] = marketId, ["kind"] = kind, ["asin"] = asin };
        var sourceRows = await Rows(db, "SELECT kind,max(published_at) AS published_at FROM mart.promotion_calendar_source " +
            "WHERE (@account='' OR source_account=@account AND market_id=@market) GROUP BY kind", args, ct);
        var shops = await Rows(db, "SELECT source_account,market_id,market_name,country_code FROM mart.shops ORDER BY market_name,source_account,market_id", null, ct);
        var raw = await Rows(db, "SELECT * FROM mart.promotion_calendar_event " +
            "WHERE (@account='' OR source_account=@account AND market_id=@market) AND (@kind='all' OR kind=@kind) " +
            "AND (@asin='' OR strpos(upper(asin),upper(@asin))>0)", args, ct);
        var events = raw.Select(Map).Where(e => Visible(e, today, first, last, selectedStatuses)).ToArray();
        var groups = events.GroupBy(e => Identity(e.SourceAccount, e.MarketId, e.Asin))
            .OrderBy(g => g.First().ShopName, StringComparer.Ordinal).ThenBy(g => g.Key, StringComparer.Ordinal).ToArray();
        var pageGroups = groups.Skip((page - 1) * pageSize).Take(pageSize).ToArray();
        var images = new Dictionary<string, string?>();
        if (pageGroups.Length > 0)
        {
            var keys = pageGroups.Select(g => new { source_account = g.First().SourceAccount, market_id = g.First().MarketId, asin = g.First().Asin });
            var imageRows = await Rows(db, """
                SELECT k.source_account,k.market_id,k.asin,img.image_url
                FROM jsonb_to_recordset(@keys::jsonb) AS k(source_account text,market_id text,asin text)
                LEFT JOIN LATERAL (
                    SELECT l.image_url FROM mart.listings l
                    WHERE l.source_account=k.source_account AND l.market_id=k.market_id AND l.asin=k.asin
                      AND l.image_url ~* '^https?://'
                    ORDER BY l.published_at DESC,l.listing_id DESC LIMIT 1
                ) img ON true
                """, new Dictionary<string, object?> { ["keys"] = JsonSerializer.Serialize(keys) }, ct);
            foreach (var image in imageRows)
                images[Identity(image.S("source_account"), image.S("market_id"), image.S("asin"))] = image.S("image_url");
        }
        await tx.CommitAsync(ct);
        var rows = pageGroups.Select(g => new {
            key = g.Key, sourceAccount = g.First().SourceAccount, marketId = g.First().MarketId,
            shopName = g.First().ShopName, country = g.First().Country, asin = g.First().Asin,
            imageUrl = images.GetValueOrDefault(g.Key),
            events = g.OrderBy(e => e.StartDay, StringComparer.Ordinal).ThenBy(e => e.Key, StringComparer.Ordinal)
                .Select(e => e with { ImageUrl = images.GetValueOrDefault(g.Key) }).ToArray()
        });
        return Results.Ok(new {
            queryEcho = new { month, kind, sourceAccount, marketId, asin, page, pageSize, statuses = string.Join(',', selectedStatuses) },
            startDay, endDay, businessDate = today.ToString("yyyy-MM-dd"),
            rows, totalGroups = groups.Length,
            activityCount = events.Select(e => e.ActivityKey).Distinct().Count(),
            undatedActivityCount = events.Where(e => e.DateIssue is not null).Select(e => e.ActivityKey).Distinct().Count(),
            sources = Kinds.Select(k => new {
                kind = k, publishedAt = sourceRows.FirstOrDefault(r => r.S("kind") == k)?["published_at"],
                mappingConfirmed = k is "coupon" or "deal",
                activityCount = events.Where(e => e.Kind == k).Select(e => e.ActivityKey).Distinct().Count()
            }),
            shops = shops.Select(s => new { sourceAccount = s.S("source_account"), marketId = s.S("market_id"),
                name = s.S("market_name") ?? s.S("market_id"), country = s.S("country_code") }),
            completeness = "observedOnly", dateBasis = "sourceCalendarDate"
        });
    }
}
