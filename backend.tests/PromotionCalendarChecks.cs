using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Checks;

public static class PromotionCalendarChecks
{
    public static void Run(Action<bool, string> assert)
    {
        Dictionary<string, object?> Row() => new() {
            ["kind"] = "coupon", ["source_account"] = "account-A", ["market_id"] = "49",
            ["scope_base"] = "scope", ["entity_key"] = "1", ["source_id"] = "1", ["product_ordinal"] = 1L,
            ["starts_at"] = "2026-09-28 00:00:00", ["ends_at"] = "2026-10-03 23:59:59",
            ["mapping_confirmed"] = true, ["observed_at"] = DateTime.UtcNow, ["discount"] = "0"
        };
        var row = Row(); var mapped = PromotionCalendarQueries.Map(row);
        assert(mapped.StartDay == "2026-09-28" && mapped.EndDay == "2026-10-03", "Source dates are not shifted");
        assert(mapped.Discount == "0" && mapped.DiscountCurrency is null, "Zero and unknown currency preserved");
        row["source_account"] = "account-B";
        assert(PromotionCalendarQueries.Map(row).ActivityKey != mapped.ActivityKey, "Activity identities isolate accounts");
        row = Row(); row["market_id"] = "50";
        assert(PromotionCalendarQueries.Map(row).ActivityKey != mapped.ActivityKey, "Activity identities isolate shops");
        row = Row(); row["product_ordinal"] = 2L;
        var second = PromotionCalendarQueries.Map(row);
        assert(second.ActivityKey == mapped.ActivityKey && second.Key != mapped.Key, "Product identity does not multiply activity identity");
        row = Row(); row["starts_at"] = null;
        assert(PromotionCalendarQueries.Map(row).DateIssue == "missingDate", "Missing date stays unscheduled");
        row = Row(); row["ends_at"] = "2026-09-27 00:00:00";
        assert(PromotionCalendarQueries.Map(row).DateIssue == "invalidRange", "Reversed source range stays unscheduled");
        row = Row(); row["mapping_confirmed"] = false;
        assert(PromotionCalendarQueries.Map(row).StartDay is null && PromotionCalendarQueries.Map(row).DateIssue == "schemaUnconfirmed",
            "Unconfirmed source cannot get calendar dates");
        var today = new DateOnly(2026, 10, 31);
        var window = PromotionCalendarQueries.DateWindow("", today)!.Value;
        assert(window.Start == new DateOnly(2026, 10, 30) && window.End == new DateOnly(2026, 11, 28), "Default window is yesterday plus 29 days");
        var month = PromotionCalendarQueries.DateWindow("2026-10", today)!.Value;
        assert(month.Start == new DateOnly(2026, 10, 1) && month.End == today, "Explicit month remains a full calendar month");
        assert(PromotionCalendarQueries.DateWindow("2026-13", today) is null, "Invalid month rejected");
        var statuses = PromotionCalendarQueries.DefaultStatuses.Split(',');
        bool Visible(Dictionary<string, object?> r) => PromotionCalendarQueries.Visible(PromotionCalendarQueries.Map(r), today, window.Start, window.End, statuses);
        row = Row(); row["starts_at"] = "2026-10-29 00:00:00"; row["ends_at"] = "2026-11-05 23:59:59";
        foreach (var state in new[] { "Running", "ACTIVE", "APPROVED", "ACTIVE_WITH_SUPPRESSIONS", "SUPPRESSED" }) {
            row["source_status"] = state; assert(Visible(row), "Default includes " + state);
        }
        foreach (var state in new[] { "ENDED", "Expired", "CANCELLED", "CANCELED", "DRAFT" }) {
            row["source_status"] = state; assert(!Visible(row), "Default hides " + state);
        }
        row["source_status"] = "ACTIVE"; row["ends_at"] = "2026-10-30 23:59:59";
        assert(!Visible(row), "Past end date is hidden even when source status is still active");
        row["ends_at"] = "2026-10-31 23:59:59";
        assert(Visible(row), "Activity ending today is retained");
        row["source_status"] = "DRAFT";
        assert(PromotionCalendarQueries.Visible(PromotionCalendarQueries.Map(row), today, window.Start, window.End, ["draft"]), "Draft can be selected explicitly");
        row["source_status"] = "CANCELLED";
        assert(!PromotionCalendarQueries.Visible(PromotionCalendarQueries.Map(row), today, window.Start, window.End, ["closed"]), "Cancelled cannot be exposed through the filter");
    }
}
