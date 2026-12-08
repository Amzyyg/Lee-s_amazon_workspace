using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Checks;

// Offline checks of the keyword-monitoring module: the two immutable entry commands, the refusal ladder of an
// immediate manual refresh, the observed-date rule of the rank matrix and the configuration normalization. No
// database, network, scheduler or provider call.
public static class KeywordMonitoringChecks
{
    public static void Run(Action<bool, string> assert)
    {
        // TWO local definitions of ONE collector file, distinguished by the single flag; the daily entry is never used
        // for a manual request because it walks every configured scope.
        assert(CollectionScheduler.KeywordMonitoringScheduledCommand == "yfn_new/yfn_keyword_monitoring.py",
            "The daily keyword command is the unchanged cron entry");
        assert(CollectionScheduler.KeywordMonitoringManualCommand == "yfn_new/yfn_keyword_monitoring.py --manual",
            "The manual keyword command is the same script with one immutable flag");
        assert(CollectionScheduler.KeywordMonitoringManualCommand.StartsWith(
                CollectionScheduler.KeywordMonitoringScheduledCommand + " ", StringComparison.Ordinal),
            "The manual entry reuses the daily script instead of a second collector");
        assert(CollectionScheduler.KeywordMonitoringCapability == KeywordMonitoringQueries.ModuleKey,
            "The scheduler capability and the request module key are one identity");
        assert(CollectionScheduler.KeywordMonitoringEvent == "keywordMonitoring.complete",
            "The completion record of one request has one documented event name");

        // Refusal ladder: paused, missing lists, empty selection, no credential and an open run each refuse before any
        // billable call; only a complete, enabled, selected, keyed and idle scope may be dispatched.
        var asin = "B012345678";
        var pair = new KeywordMonitoringQueries.Pair(asin, "key1");
        var empty = new KeywordMonitoringQueries.Configuration("prj_1", "DE", [], [], [], false, null);
        var enabled = new KeywordMonitoringQueries.Configuration("prj_1", "DE", [asin], ["key1"], [pair], true, null);
        var paused = enabled with { Enabled = false };
        var unselected = enabled with { EnabledPairs = [] };
        var selectedOnly = new KeywordMonitoringQueries.Pair(asin, "gone");
        var stalePair = enabled with { EnabledPairs = [selectedOnly] };
        assert(KeywordMonitoringQueries.RefreshRefusal(empty, true, false)?.Code == "noConfiguration",
            "An empty scope refuses before anything is dispatched");
        assert(KeywordMonitoringQueries.RefreshRefusal(paused, true, false)?.Code == "keywordMonitoringPaused",
            "A paused scope refuses even with a usable key: a manual request never bypasses the switch");
        assert(KeywordMonitoringQueries.RefreshRefusal(unselected, true, false)?.Code == "noSelectedPairs",
            "A scope whose combinations are all off refuses instead of collecting the Cartesian product");
        assert(KeywordMonitoringQueries.RefreshRefusal(stalePair, true, false)?.Code == "noSelectedPairs",
            "A selection that no longer matches the saved lists is not collectable");
        assert(KeywordMonitoringQueries.RefreshRefusal(enabled, false, false)?.Code == "credentialsMissing",
            "No active key for the selected source refuses before the scheduler is asked");
        assert(KeywordMonitoringQueries.RefreshRefusal(enabled, true, true)?.Code == "activeRun",
            "An open run of the scope refuses a second start, including the same day's scheduled run");
        assert(KeywordMonitoringQueries.RefreshRefusal(enabled, true, false) is null,
            "A complete, enabled, selected, keyed and idle scope is dispatchable");
        assert(KeywordMonitoringQueries.ResolveProvider(null) == "sorftime-legacy", "New configurations default to Sorftime");
        assert(KeywordMonitoringQueries.ResolveProvider(null, "xydc") == "xydc", "An omitted source preserves an existing choice");
        assert(KeywordMonitoringQueries.ResolveProvider("xydc", "sorftime-legacy") == "xydc", "An explicit Xiyou selection is kept");
        assert(KeywordMonitoringQueries.ProviderInterface("sorftime-legacy") == "sorftime-legacy:product_ranking_trend_by_keyword" &&
               KeywordMonitoringQueries.ProviderInterface("xydc") == "xydc:get_asin_keyword_rank_trends", "Request identity follows the selected source");
        assert(KeywordMonitoringQueries.Positions.SequenceEqual(["or", "sbv"]), "Only organic and video placements are exposed");
        assert(KeywordMonitoringQueries.RefreshRefusal(paused, false, true)?.Code == "keywordMonitoringPaused",
            "The pause is checked before credentials and the open run, so the operator sees the real blocker");

        // Observed dates: only source dates that carry at least one usable ranking value of any listed ASIN. Three
        // ASINs where two are empty must start at the third ASIN's first real date, never at the range start.
        Dictionary<string, object?> Row(string asin, string date, object? total, object? page, object? pageRank) =>
            new(StringComparer.Ordinal)
            {
                ["asin"] = asin, ["date"] = date, ["total_rank"] = total, ["page"] = page, ["page_rank"] = pageRank,
            };
        var emptyRows = KeywordMonitoringQueries.ObservedDates([
            Row("B000000001", "2026-10-15", null, null, null),
            Row("B000000002", "2026-10-15", null, null, null),
            Row("B000000003", "2026-10-15", null, null, null),
        ]);
        assert(emptyRows.Length == 0, "A range without any collected value has no date column at all");

        var firstReal = KeywordMonitoringQueries.ObservedDates([
            Row("B000000001", "2026-10-15", null, null, null),
            Row("B000000001", "2026-10-16", null, null, null),
            Row("B000000002", "2026-10-16", null, null, null),
            Row("B000000003", "2026-10-16", null, null, null),
            Row("B000000003", "2026-10-17", 12, 1, 12),
            Row("B000000003", "2026-10-18", null, 2, 7),
        ]);
        assert(firstReal.SequenceEqual(["2026-10-17", "2026-10-18"]),
            "The axis starts at the first date any listed ASIN really has a value on");

        var pageOnly = KeywordMonitoringQueries.ObservedDates([Row(asin, "2026-10-20", null, 3, 4)]);
        assert(pageOnly.SequenceEqual(["2026-10-20"]),
            "A known page/page_rank without a total rank is real data and keeps its date");

        var gap = KeywordMonitoringQueries.ObservedDates([
            Row(asin, "2026-10-18", 5, 1, 5),
            Row(asin, "2026-10-20", 6, 1, 6),
        ]);
        assert(gap.SequenceEqual(["2026-10-18", "2026-10-20"]),
            "A missing day between two real dates gets no fabricated column");

        var unordered = KeywordMonitoringQueries.ObservedDates([
            Row(asin, "2026-10-21", 6, 1, 6),
            Row(asin, "2026-10-19", 5, 1, 5),
            Row(asin, "2026-10-21", 7, 1, 7),
        ]);
        assert(unordered.SequenceEqual(["2026-10-19", "2026-10-21"]),
            "Dates are distinct and ascending whatever order the rows arrive in");

        Dictionary<string, object?> HistoryRow(string target, string date, string provider, object? total, object? page, object? pageRank)
        {
            var row = Row(target, date, total, page, pageRank);
            row["provider_id"] = provider;
            row["observed_time"] = date + " 05:10";
            return row;
        }
        var oldOnly = HistoryRow(asin, "2026-10-18", "xydc", 8, 1, 8);
        var xiyouOverlap = HistoryRow(asin, "2026-10-20", "xydc", 7, 1, 7);
        var sorftimeOverlap = HistoryRow(asin, "2026-10-20", "sorftime-legacy", null, 2, 57);
        var otherAsin = HistoryRow("B000000001", "2026-10-20", "xydc", 3, 1, 3);
        var sorftimeOnly = HistoryRow(asin, "2026-10-22", "sorftime-legacy", null, 1, 2);
        Dictionary<string, object?>[] history = [xiyouOverlap, sorftimeOnly, otherAsin, oldOnly, sorftimeOverlap,
            HistoryRow(asin, "2026-10-18", "sorftime-legacy", null, null, null),
            HistoryRow(asin, "2026-10-23", "unknown", 1, 1, 1)];
        var merged = KeywordMonitoringQueries.MergeRankHistory(history);
        assert(merged.Length == 4, "Display merges provider history into one usable row per ASIN/date");
        assert(merged.Contains(oldOnly), "Xiyou-only history remains visible after selecting Sorftime for collection");
        assert(merged.Contains(sorftimeOverlap) && !merged.Contains(xiyouOverlap), "Sorftime wins overlapping cells regardless of input order");
        assert(sorftimeOverlap["total_rank"] is null && (int)sorftimeOverlap["page"]! == 2 && (int)sorftimeOverlap["page_rank"]! == 57,
            "Prefer the whole Sorftime row without borrowing Xiyou's total rank or page");
        assert(merged.Contains(otherAsin) && merged.Contains(sorftimeOnly), "Other ASINs and Sorftime-only dates remain independent");
        assert(KeywordMonitoringQueries.MergeRankHistory(history.Reverse()).SequenceEqual(merged), "Display precedence and ordering do not depend on query row order");
        assert(KeywordMonitoringQueries.ObservedDates(merged).SequenceEqual(["2026-10-18", "2026-10-20", "2026-10-22"]),
            "Combined history keeps real source dates without filling missing days");
        assert(KeywordMonitoringQueries.MergeRankHistory([]).Length == 0, "Empty history stays empty");
        assert(KeywordMonitoringQueries.MergeRankHistory([HistoryRow(asin, "2026-10-18", "sorftime-legacy", null, null, null)]).Length == 0,
            "An empty source row creates neither a value nor a date");

        var naturalRows = new[] { HistoryRow(asin, "2026-11-03", "xydc", 7, 1, 7) };
        KeywordMonitoringQueries.NaturalFailure[] checks = [
            new(asin, "2026-11-03", "noData", "old_check"),
            new(asin, "2026-11-04", "noData", "check_1"),
            new(asin, "2026-11-05", "requestFailed", "check_1")];
        var failures = KeywordMonitoringQueries.VisibleNaturalFailures(naturalRows, checks, "or");
        assert(failures.Length == 2 && failures[0].Date == "2026-11-04", "Real ranks override old missing markers; only checked missing dates fail");
        assert(KeywordMonitoringQueries.DisplayDates(naturalRows, failures).SequenceEqual(["2026-11-03", "2026-11-04", "2026-11-05"]),
            "A supplemented November 3 and failed November 4/5 all remain visible without fake ranks");
        assert(naturalRows.Length == 1 && failures[1].Reason == "requestFailed" && failures[0].Reason == "noData",
            "Transport failures and successful requests with no data remain distinct metadata");
        assert(KeywordMonitoringQueries.VisibleNaturalFailures(naturalRows, checks, "sbv").Length == 0,
            "Video dates do not inherit natural-rank failure markers");
        assert(KeywordMonitoringQueries.VisibleNaturalFailures(naturalRows, [], "or").Length == 0,
            "Uncollected dates never become failures");
        assert(KeywordMonitoringQueries.DisplayDates([], []).Length == 0, "No observations or checks means no invented dates");
        assert(KeywordMonitoringQueries.VisibleNaturalFailures(naturalRows, [new("B000000001", "2026-11-03", "notSent", "check_2")], "or").Length == 1,
            "One ASIN's real row cannot conceal another ASIN's missing date");
        assert(!KeywordMonitoringQueries.AcceptsCollectionPolicy(new("p", "DE")), "Old clients cannot accept the new extra-call budget silently");
        assert(!KeywordMonitoringQueries.AcceptsCollectionPolicy(new("p", "DE", "unknown")), "An unknown collection policy is not accepted");
        assert(KeywordMonitoringQueries.AcceptsCollectionPolicy(new("p", "DE", KeywordMonitoringQueries.NaturalGapPolicy)), "The new confirmed collection policy is accepted explicitly");
        var intent = new RequestInsert("request", "p", "DE", "keywordMonitoring", "manual", "sorftime-legacy", "tool", DateTimeOffset.UtcNow, 1, "task", [], [KeywordMonitoringQueries.NaturalGapPolicy]);
        assert(intent.InitialNotes!.SequenceEqual([KeywordMonitoringQueries.NaturalGapPolicy]), "The supplement policy is captured with the accepted request");

        // Product images: exactly one entry per configured ASIN, in configuration order, and only from the image
        // sources this scope really stores. Precedence is same-project+site competitor snapshot, then same-project+site
        // Top100 snapshot, then same-site listing; a configured ASIN without any stored image stays null. The latest
        // row of a source arrives first from the batched statement, so a duplicate of one source never adds an entry.
        var imageAsins = new[] { "B000000001", "B000000002" };
        var mapped = KeywordMonitoringQueries.ProductImages(imageAsins, [
            new("B000000002", 3, " https://img.example/b2-listing.jpg "),
            new("B000000001", 2, "https://img.example/b1-top100.jpg"),
            new("B000000001", 1, "https://img.example/b1-competitor.jpg"),
            new("B999999999", 1, "https://img.example/not-configured.jpg"),
        ]);
        assert(mapped.Length == 2 && mapped[0].Asin == imageAsins[0] && mapped[1].Asin == imageAsins[1],
            "Exactly one image entry per configured ASIN, in configuration order");
        assert(mapped[0].ImageUrl == "https://img.example/b1-competitor.jpg",
            "The same-scope competitor snapshot wins over Top100 and the listing");
        assert(mapped[1].ImageUrl == "https://img.example/b2-listing.jpg",
            "A stored listing URL is returned trimmed when no snapshot has one");

        var sourceFallback = KeywordMonitoringQueries.ProductImages(["B000000003"], [
            new("B000000003", 1, "javascript:alert(1)"),
            new("B000000003", 2, "https://img.example/top100.jpg"),
            new("B000000003", 3, "https://img.example/listing.jpg"),
        ]);
        assert(sourceFallback.Length == 1 && sourceFallback[0].ImageUrl == "https://img.example/top100.jpg",
            "A stored value that is not HTTP(S) is not an image: the next source is used instead of a fabricated URL");

        var duplicated = KeywordMonitoringQueries.ProductImages(["B000000004"], [
            new("B000000004", 1, "https://img.example/latest.jpg"),
            new("B000000004", 1, "https://img.example/older.jpg"),
        ]);
        assert(duplicated.Length == 1 && duplicated[0].ImageUrl == "https://img.example/latest.jpg",
            "A duplicate of one source keeps the first (latest) row and never emits a second entry");

        var noImage = KeywordMonitoringQueries.ProductImages(["B000000005"], [
            new("B000000005", 1, "   "),
            new("B000000005", 2, null),
            new("B000000005", 3, "not a url"),
        ]);
        assert(noImage.Length == 1 && noImage[0].ImageUrl is null,
            "Blank, null and malformed stored values produce null rather than a placeholder");
        assert(KeywordMonitoringQueries.ProductImages([], [new("B000000001", 1, "https://img.example/x.jpg")]).Length == 0,
            "An empty configuration has no image entries and never reads an image source");
        assert(KeywordMonitoringQueries.ImageSiteCountryCodes("UK").SequenceEqual(["UK", "GB"]),
            "The UK site accepts the GB shop country spelling the provider table already documents");
        assert(KeywordMonitoringQueries.ImageSiteCountryCodes("DE").SequenceEqual(["DE"]),
            "Every other site compares only its own shop-country code");

        // Site boundary and exact child identity: an entry for another ASIN (including a differently cased spelling)
        // never fills a configured ASIN.
        var siteBoundary = KeywordMonitoringQueries.ProductImages(["B000000006", "B000000007"], [
            new("b000000006", 1, "https://img.example/lowercase.jpg"),
            new("B000000007", 1, "https://img.example/other-site.jpg"),
        ]);
        assert(siteBoundary[0].ImageUrl is null,
            "Only an exactly matching ASIN is accepted; the statement itself filters by project, site and shop country");
        assert(siteBoundary[1].ImageUrl == "https://img.example/other-site.jpg",
            "A row of another configured ASIN never fills this one, while its own row is still used");

        // Absence of an instance is authoritative only when the task reports no instance at all, or when the full list
        // was compared with a RECORDED baseline and nothing new appeared. An empty baseline next to existing instances
        // cannot prove that none of them belongs to this request, and an added instance is never absence.
        assert(CollectionScheduler.NoInstanceIsAuthoritative(0, 0, 0),
            "A task with no instance at all is authoritative absence even without a baseline");
        assert(CollectionScheduler.NoInstanceIsAuthoritative(5, 0, 3),
            "Nothing new against a recorded baseline is authoritative absence");
        assert(!CollectionScheduler.NoInstanceIsAuthoritative(5, 0, 0),
            "An empty baseline next to existing instances proves nothing");
        assert(!CollectionScheduler.NoInstanceIsAuthoritative(5, 1, 0) &&
            !CollectionScheduler.NoInstanceIsAuthoritative(5, 1, 3),
            "A new instance is never treated as absence");
        assert(!CollectionScheduler.NoInstanceIsAuthoritative(5, 2, 3),
            "Several new instances are ambiguous, never absence");

        // The bounded non-start policy only applies to a request that provably never started: still pending, no start
        // time, no bound instance, authoritative absence and past the grace. Everything else stays open.
        var requestedAt = new DateTimeOffset(2026, 10, 30, 1, 0, 0, TimeSpan.Zero);
        RequestRecord Request(string state, DateTimeOffset? startedAt = null, long? instanceId = null) => new()
        {
            RequestId = "kmq_unstarted", ProjectId = "prj_1", SiteCode = "DE", ModuleKey = "keywordMonitoring",
            Channel = "manual", State = state, RequestedAt = requestedAt, RequestedWeeks = 1,
            StartedAt = startedAt, InstanceId = instanceId,
        };
        var unstarted = Request("pending");
        var grace = TimeSpan.FromMinutes(15);
        assert(KeywordMonitoringQueries.CanCloseAsNeverStarted(unstarted, true, grace + TimeSpan.FromMinutes(1)),
            "A pending row with no start/instance evidence and authoritative absence may be closed after the grace");
        assert(!KeywordMonitoringQueries.CanCloseAsNeverStarted(unstarted, true, grace - TimeSpan.FromMinutes(1)),
            "The same row stays open inside the grace");
        assert(!KeywordMonitoringQueries.CanCloseAsNeverStarted(unstarted, false, TimeSpan.FromHours(6)),
            "An ambiguous or unreadable outcome keeps an old unbound request open: time alone is never eligibility");
        assert(!KeywordMonitoringQueries.CanCloseAsNeverStarted(Request("processing"), true, TimeSpan.FromHours(6)),
            "A request the collector already claimed stays open even when no instance is visible");
        assert(!KeywordMonitoringQueries.CanCloseAsNeverStarted(
                Request("pending", startedAt: requestedAt.AddMinutes(1)), true, TimeSpan.FromHours(6)),
            "A row that recorded a start stays open");
        assert(!KeywordMonitoringQueries.CanCloseAsNeverStarted(
                Request("pending", instanceId: 4242), true, TimeSpan.FromHours(6)),
            "A row bound to an instance stays open");
        assert(!KeywordMonitoringQueries.CanCloseAsNeverStarted(Request("completed"), true, TimeSpan.FromHours(6)),
            "A terminal row is never reopened or overwritten by the non-start policy");
        // Configuration normalization is unchanged: ASIN upper-cased and deduplicated, keywords trimmed and deduped
        // case-insensitively, and an invalid ASIN or a control character refused.
        var (normalizedAsins, normalizedKeywords) = KeywordMonitoringQueries.Normalize(
            new KeywordMonitoringQueries.ConfigurationWrite([" b012345678 ", "B012345678"], [" Key1 ", "key1"], true));
        assert(normalizedAsins.SequenceEqual(["B012345678"]) && normalizedKeywords.SequenceEqual(["Key1"]),
            "Saved lists are normalized and deduplicated");
        foreach (var rejected in new[]
                 {
                     new KeywordMonitoringQueries.ConfigurationWrite(["SHORT"], ["key1"], true),
                     new KeywordMonitoringQueries.ConfigurationWrite([asin], ["bad\u0001keyword"], true),
                     new KeywordMonitoringQueries.ConfigurationWrite([], [], true),
                    new KeywordMonitoringQueries.ConfigurationWrite([asin], ["key1"], true, ProviderId: "sellersprite"),
                 })
        {
            try
            {
                KeywordMonitoringQueries.Normalize(rejected);
                assert(false, "An invalid configuration must be refused");
            }
            catch (ArgumentException)
            {
                assert(true, "An invalid configuration is refused");
            }
        }
    }
}
