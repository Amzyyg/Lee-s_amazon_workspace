using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Yfn.Workbench.Api.Infrastructure;
using JevEvidence = Yfn.Workbench.Api.Modules.JevJudgementQueries.JevEvidence;
using JevScope = Yfn.Workbench.Api.Modules.JevJudgementQueries.JevScope;
using JevTermEvidence = Yfn.Workbench.Api.Modules.JevJudgementQueries.JevTermEvidence;
using JevTermExclusion = Yfn.Workbench.Api.Modules.JevJudgementQueries.JevTermExclusion;
using JevTitle = Yfn.Workbench.Api.Modules.JevJudgementQueries.JevTitle;
using JevWindowCell = Yfn.Workbench.Api.Modules.JevJudgementQueries.JevWindowCell;
using JevSite = Yfn.Workbench.Api.Modules.JevJudgementQueries.JevSite;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Checks;

// Offline checks for the JEV search-term judgement feature. No network, no DNS, no database and no paid model call: the
// provider is a fake HttpMessageHandler, the result cache is an in-memory fake and every evidence value is synthetic.
// Passing these checks does NOT prove a live JEV call, a real Key, relay response compatibility or an applied migration.
public static class JevJudgementChecks
{
    public static void Run(Action<bool, string> assert)
    {
        // ---------------------------------------------------------------- windows: D-2 anchor, inclusive, d60 only for JEV
        var march = new DateOnly(2026, 3, 1);
        var marchWindows = JevJudgement.Windows(new DateOnly(2026, 3, 5), new DateOnly(2026, 3, 10), march);
        assert(marchWindows.Count == 4 && marchWindows[0].Id == "selected" &&
               marchWindows[0].Start == new DateOnly(2026, 3, 5) && marchWindows[0].End == new DateOnly(2026, 3, 10),
            "The selected window is exactly the applied page range");
        assert(marchWindows[1] == new JevWindow("d7", new DateOnly(2026, 2, 21), new DateOnly(2026, 2, 27)) &&
               marchWindows[2] == new JevWindow("d30", new DateOnly(2026, 1, 29), new DateOnly(2026, 2, 27)) &&
               marchWindows[3] == new JevWindow("d60", new DateOnly(2025, 12, 30), new DateOnly(2026, 2, 27)),
            "Rolling 7/30/60 windows are inclusive and end two days before the anchor across month and year boundaries");
        assert(marchWindows[1].End < marchWindows[0].Start,
            "A selected range after the anchor is disjoint from every rolling window (no assumed upper bound)");
        var january = new DateOnly(2026, 1, 3);
        var januaryWindows = JevJudgement.Windows(new DateOnly(2025, 11, 20), new DateOnly(2025, 11, 30), january);
        assert(januaryWindows[3].Start == new DateOnly(2025, 11, 3) && januaryWindows[3].End == new DateOnly(2026, 1, 1),
            "A 60-day window crossing a year boundary keeps inclusive day boundaries");
        assert(AdvertisingTermQueries.ShanghaiDate(new DateTime(2026, 2, 28, 16, 1, 0, DateTimeKind.Utc)) == march &&
               AdvertisingTermQueries.ShanghaiDate(new DateTime(2026, 2, 28, 15, 59, 0, DateTimeKind.Utc)) ==
               new DateOnly(2026, 2, 28),
            "The Asia/Shanghai anchor (not the selected end) is the only rolling-window anchor");

        // ---------------------------------------------------------------- exact original spelling identity
        var (terms, termCode, _) = JevJudgement.NormalizeTerms(
            [" Blue  Ring ", "blue ring", "ring blue", "BLUE  RING", "Blue  Ring"]);
        assert(termCode is null && terms is not null &&
               terms.SequenceEqual(["Blue  Ring", "blue ring", "ring blue", "BLUE  RING"]),
            "Only surrounding whitespace is trimmed: case, internal spacing and word order stay part of the identity");
        assert(JevJudgement.NormalizeTerms(["a"]).Terms!.Length == 1 &&
               JevJudgement.NormalizeTerms([]).Code == "invalidTerms" &&
               JevJudgement.NormalizeTerms(Enumerable.Range(0, 11).Select(i => "t" + i).ToArray()).Code == "tooManyTerms" &&
               JevJudgement.NormalizeTerms([new string('x', 501)]).Code == "termTooLong" &&
               JevJudgement.NormalizeTerms([""]).Code == "invalidTerms",
            "A judge request is bounded to 1..10 distinct non-empty spellings of at most 500 characters");
        assert(!JevJudgement.SameTerm(" Blue Ring", "blue ring") && JevJudgement.SameTerm(" Blue Ring ", "Blue Ring"),
            "Term matching is ordinal on the trimmed text, never a word-multiset key");
        // The published spelling identity and the evidence query must trim the SAME characters: NormalizeTerms admits
        // " Blue Ring " as "Blue Ring", so SearchRows has to select that published row instead of silently dropping it.
        assert(JevJudgement.TermTrimChars.SequenceEqual(
                   Enumerable.Range(0, char.MaxValue + 1).Select(value => (char)value).Where(char.IsWhiteSpace)) &&
               JevJudgement.TermTrimText.Contains('\t') && JevJudgement.TermTrimText.Contains(' '),
            "The term trim set is exactly what string.Trim() removes, tabs included, and is bound to the SQL filter as one set");
        assert(JevJudgement.TrimTerm("\t Blue  Ring \u3000") == "Blue  Ring" &&
               JevJudgement.TrimTerm(" Blue Ring ") == "Blue Ring" &&
               JevJudgement.TrimTerm("blue ring") != JevJudgement.TrimTerm("Blue  Ring"),
            "Only surrounding whitespace is trimmed; case, internal spacing and word order keep their own identity");
        var evidenceSql = JevJudgementQueries.SearchRowsSql;
        var evidenceArgs = JevJudgementQueries.SearchRowsArguments("account-1", "market-1", "SP", ["campaign-1"],
            ["Blue  Ring", "blue ring"], new DateOnly(2026, 3, 5), new DateOnly(2026, 3, 10),
            new DateOnly(2025, 12, 30), new DateOnly(2026, 2, 27));
        assert(evidenceSql.Contains("AND campaign_id=ANY(@campaigns) AND btrim(search_term,@termtrim)=ANY(@terms)",
                   StringComparison.Ordinal) &&
               !evidenceSql.Contains("search_term=ANY(@terms)", StringComparison.Ordinal) &&
               !evidenceSql.Contains("lower(", StringComparison.OrdinalIgnoreCase) &&
               !evidenceSql.Contains("string_agg", StringComparison.OrdinalIgnoreCase),
            "The evidence query selects the requested exact spellings after trimming, never by lowercasing or reordering");
        assert(evidenceArgs["termtrim"] as string == JevJudgement.TermTrimText &&
               evidenceArgs["terms"] is string[] requested && requested.SequenceEqual(["Blue  Ring", "blue ring"]) &&
               evidenceArgs["adtype"] as string == "SP" &&
               evidenceArgs["campaigns"] is string[] campaignIds && campaignIds.SequenceEqual(["campaign-1"]),
            "The real statement is bound with the same trim character set and the untrimmed requested spellings");
        // Every parameter the real statement uses is bound by the production arguments, so the trim set cannot disappear.
        foreach (var parameter in Regex.Matches(evidenceSql, "@(\\w+)").Select(match => match.Groups[1].Value)
                     .Distinct(StringComparer.Ordinal))
            assert(evidenceArgs.ContainsKey(parameter),
                $"The evidence statement parameter @{parameter} is bound by SearchRowsArguments");
        assert(JevJudgement.QuestionKey(0) == "q0" && JevJudgement.QuestionKey(9) == "q9",
            "Question names inside one request are stable q0..q9");

        // ---------------------------------------------------------------- coverage per own ad type
        assert(JevJudgement.SearchTermInterfaceCodes("SP").SequenceEqual(["052", "053"]) &&
               JevJudgement.SearchTermInterfaceCodes("SB").SequenceEqual(["050"]) &&
               JevJudgement.SearchTermInterfaceCodes("SD").Length == 0,
            "Coverage codes belong to the campaign's own ad type; SD has no search-term interface");
        var start = new DateOnly(2026, 2, 26);
        var end = new DateOnly(2026, 2, 28);
        Dictionary<string, object?> CoverageRow(string code, DateOnly day, bool projected) => new()
        {
            ["interface_code"] = code, ["business_date"] = day,
            ["projected_at"] = projected ? new DateTime(2026, 3, 1, 0, 0, 0, DateTimeKind.Utc) : null,
        };
        var complete = JevJudgement.Coverage(Enumerable.Range(0, 3).SelectMany(day => new[]
        {
            CoverageRow("052", start.AddDays(day), true), CoverageRow("053", start.AddDays(day), true),
        }), ["052", "053"], start, end);
        var partialCoverage = JevJudgement.Coverage(new[]
        {
            CoverageRow("052", start, true), CoverageRow("053", start, true),
            CoverageRow("052", start.AddDays(1), true), CoverageRow("053", start.AddDays(1), true),
            CoverageRow("052", start.AddDays(2), true), CoverageRow("053", start.AddDays(2), false),
        }, ["052", "053"], start, end);
        var unavailableCoverage = JevJudgement.Coverage([], ["052", "053"], start, end);
        assert(complete.State == "complete" && complete.ExpectedDays == 3 && complete.CoveredDays == 3 &&
               complete.MissingDates.Count == 0,
            "A fully projected window is complete with inclusive expected days");
        assert(partialCoverage.State == "partial" && partialCoverage.CoveredDays == 2 &&
               partialCoverage.MissingDates.SequenceEqual(["2026-02-28"]),
            "A partially projected window lists the real missing dates instead of inventing zeros");
        assert(unavailableCoverage.State == "unavailable" && unavailableCoverage.CoveredDays == 0 &&
               JevJudgement.Coverage([], [], start, end).State == "unavailable",
            "No published coverage, or no expected code, is unavailable rather than complete");

        // ---------------------------------------------------------------- native-currency aggregation
        Dictionary<string, object?> Row(decimal? cost, decimal? sales, decimal? orders, decimal? clicks,
            decimal? impressions, string? currency = "USD") => new()
        {
            ["cost"] = cost, ["ad_sales"] = sales, ["ad_orders"] = orders, ["clicks"] = clicks,
            ["impressions"] = impressions, ["currency"] = currency,
        };
        var empty = JevJudgement.Aggregate([]);
        assert(empty.State == "noRecord" && empty.RowCount == 0 && empty.Metrics["cost"] is null && empty.Currency is null,
            "A covered window without a published row for this spelling is noRecord, not a zero");
        var summed = JevJudgement.Aggregate([Row(1.5m, 6m, 1m, 3m, 100m), Row(2.5m, 4m, 1m, 1m, 100m)]);
        assert(summed.State == "present" && summed.RowCount == 2 && summed.Currency == "USD" &&
               summed.Metrics["cost"] == 4m && summed.Metrics["clicks"] == 4m && summed.Metrics["adSales"] == 10m &&
               summed.Metrics["cpc"] == 1m && summed.Metrics["roas"] == 2.5m && summed.Metrics["ctr"] == 0.02m,
            "Window ratios come from summed operands, never from averaged per-row ratios");
        var mixedCurrency = JevJudgement.Aggregate([Row(1m, 2m, 1m, 1m, 10m, "USD"), Row(3m, 5m, 1m, 1m, 10m, "EUR")]);
        assert(mixedCurrency.CurrencyMixed && !mixedCurrency.CurrencyUnknown &&
               mixedCurrency.Currency is null && mixedCurrency.Metrics["cost"] is null &&
               mixedCurrency.Metrics["adSales"] is null && mixedCurrency.Metrics["acos"] is null &&
               mixedCurrency.Metrics["impressions"] == 20m && mixedCurrency.Metrics["adOrders"] == 2m,
            "Currencies are never summed: counts stay usable while every monetary value becomes unknown");
        var unknown = JevJudgement.Aggregate([Row(1m, 2m, 1m, 1m, 10m), Row(null, 2m, 1m, 1m, null)]);
        assert(unknown.Metrics["cost"] is null && unknown.Metrics["ctr"] is null && unknown.Metrics["cvr"] == 1m,
            "A missing operand stays unknown instead of turning into zero; a derivable ratio is still computed");
        var zeros = JevJudgement.Aggregate([Row(0m, 0m, 0m, 0m, 100m)]);
        assert(zeros.Metrics["cost"] == 0m && zeros.Metrics["acos"] is null && zeros.Metrics["roas"] is null,
            "A published zero is kept, while a ratio with a zero denominator stays unknown");
        // A blank/missing currency makes money unknown even next to ONE known code: it is a distinct reason from mixed.
        var knownPlusMissing = JevJudgement.Aggregate([Row(1m, 2m, 1m, 1m, 10m, "USD"), Row(3m, 6m, 1m, 1m, 10m, "")]);
        assert(knownPlusMissing.CurrencyUnknown && !knownPlusMissing.CurrencyMixed &&
               knownPlusMissing.Currency is null && knownPlusMissing.Metrics["cost"] is null &&
               knownPlusMissing.Metrics["adSales"] is null && knownPlusMissing.Metrics["acos"] is null &&
               knownPlusMissing.Metrics["cpc"] is null && knownPlusMissing.Metrics["roas"] is null &&
               knownPlusMissing.Metrics["impressions"] == 20m && knownPlusMissing.Metrics["adOrders"] == 2m &&
               knownPlusMissing.Metrics["ctr"] == 0.1m,
            "A blank currency makes money and money-derived ratios unknown even beside one known code; counts stay valid");
        var allMissing = JevJudgement.Aggregate([Row(1m, 2m, 1m, 1m, 10m, null), Row(3m, 4m, 1m, 1m, 10m, "  ")]);
        assert(allMissing.CurrencyUnknown && !allMissing.CurrencyMixed && allMissing.Currency is null &&
               allMissing.Metrics["cost"] is null && allMissing.Metrics["adSales"] is null &&
               allMissing.Metrics["impressions"] == 20m && allMissing.Metrics["cvr"] == 1m,
            "All-missing currency keeps counts and ratios of counts but never produces a money total");
        var cell = JevJudgement.WindowState(new JevCoverageState("partial", 7, 5, ["2026-02-26"]), summed);
        assert(cell == "uncovered" &&
               JevJudgement.WindowState(new JevCoverageState("complete", 7, 7, []), empty) == "noRecord" &&
               JevJudgement.WindowState(new JevCoverageState("complete", 7, 7, []), summed) == "present",
            "An incompletely projected window is uncovered, a covered empty one noRecord, a covered measured one present");
        // The selected period is classified by the same rule: an incomplete selected range is uncovered and keeps its
        // real (partial) metrics visible.
        var partialSelected = new JevWindowCell(new JevWindow("selected", start, end),
            new JevCoverageState("partial", 3, 2, ["2026-02-28"]), summed);
        var partialPayload = JsonDocument.Parse(
            JsonSerializer.Serialize(JevJudgementQueries.WindowPayload(partialSelected))).RootElement;
        assert(partialPayload.GetProperty("state").GetString() == "uncovered",
            "A partially covered selected period is uncovered: " + partialPayload.GetProperty("state").GetString());
        assert(decimal.Parse(partialPayload.GetProperty("metrics").GetProperty("cost").GetString()!,
                   System.Globalization.CultureInfo.InvariantCulture) == 4m,
            "Real partial metrics stay visible instead of being hidden");
        assert(partialPayload.GetProperty("coverage").GetProperty("coveredDays").GetInt32() == 2,
            "Coverage gap is reported separately: " + partialPayload.GetProperty("coverage").GetProperty("coveredDays").GetInt32());
        var productPayload = JsonDocument.Parse(
            JsonSerializer.Serialize(JevJudgementQueries.ProductPayload(Evidence()))).RootElement;
        var missingCountry = JsonDocument.Parse(JsonSerializer.Serialize(JevJudgementQueries.ProductPayload(
            Evidence() with { Site = new JevSite("market-1", null, null) }))).RootElement;
        assert(productPayload.GetProperty("asin").GetString() == "B0AAA" &&
               productPayload.GetProperty("titles")[0].GetProperty("source").GetString() == "mart.listings" &&
               productPayload.GetProperty("site").GetProperty("countryCode").GetString() == "US" &&
               missingCountry.GetProperty("site").GetProperty("countryCode").ValueKind == JsonValueKind.Null &&
               missingCountry.GetProperty("site").GetProperty("countryKnown").GetBoolean() == false,
            "The product/site block carries ASIN, title source and real country; a missing country is explicit null");


        // Coverage only counts the relevant interface codes and days: another code, date or account row cannot complete it.
        var unrelated = JevJudgement.Coverage(new[]
        {
            CoverageRow("052", start, true), CoverageRow("053", start, true),
            CoverageRow("052", start.AddDays(1), true), CoverageRow("053", start.AddDays(1), true),
            CoverageRow("052", start.AddDays(2), true), CoverageRow("053", start.AddDays(2), true),
            CoverageRow("050", start, true), CoverageRow("050", end.AddDays(5), true),
        }, ["052", "053"], start, end);
        assert(unrelated.State == "complete" && unrelated.CoveredDays == 3,
            "Rows of another interface code or another day never complete a window");
        var projectionRows = new[]
        {
            new Dictionary<string, object?>
            {
                ["interface_code"] = "052", ["business_date"] = start,
                ["projected_at"] = new DateTime(2026, 3, 1, 0, 0, 0, DateTimeKind.Utc),
                ["warnings"] = new[] { "SYN-PROJECTION-WARNING" },
            },
            new Dictionary<string, object?>
            {
                ["interface_code"] = "050", ["business_date"] = start,
                ["projected_at"] = new DateTime(2026, 3, 1, 0, 0, 0, DateTimeKind.Utc),
                ["warnings"] = new[] { "OTHER-ADTYPE-WARNING" },
            },
        };
        var projection = JevJudgement.ProjectionWarnings(projectionRows, ["052", "053"], start, end);
        assert(projection.SequenceEqual(["SYN-PROJECTION-WARNING"]),
            "Only the recorded warnings of the relevant code+date rows are surfaced");

        // Source identity: a missing or conflicting source account/ad type is rejected, never the first row.
        assert(JevJudgement.ResolveSourceIdentity([("account-1", "SP"), ("account-1", "SP")]).SourceAccount == "account-1" &&
               JevJudgement.ResolveSourceIdentity([("account-1", "SP"), ("account-2", "SP")]).Reason == "ambiguous" &&
               JevJudgement.ResolveSourceIdentity([("account-1", "SP"), ("", "SP")]).Reason == "missing" &&
               JevJudgement.ResolveSourceIdentity([("account-1", null)]).Reason == "missing",
            "A scope has exactly one exact source account + ad type; blank identity and conflicts are rejected");

        // Product membership: duplicate product rows must not multiply anything, and a mixed group is one group.
        var products = new (string Campaign, string? Group, string Asin)[]
        {
            ("campaign-1", "group-1", "B0AAA"), ("campaign-1", "group-1", "B0AAA"),
            ("campaign-1", "group-1", "b0aaa"), ("campaign-1", "group-2", "B0AAA"),
            ("campaign-1", "group-2", "B0BBB"), ("campaign-2", "group-3", "B0AAA"),
            ("campaign-other", "group-4", "B0ZZZ"),
        };
        var groupAsins = JevJudgement.GroupAsins(products, ["campaign-1", "campaign-2"]);
        assert(groupAsins.Count == 3 && groupAsins[("campaign-1", "group-1")].Count == 1 &&
               groupAsins[("campaign-1", "group-2")].Count == 2 &&
               !groupAsins.ContainsKey(("campaign-other", "group-4")),
            "Duplicate product rows collapse to one membership set and unrelated campaigns are excluded");
        // A product row without a group id is not a membership key and cannot associate a null search-term group.
        var nullGroupProducts = new (string Campaign, string? Group, string Asin)[]
        {
            ("campaign-1", null, "B0AAA"), ("campaign-1", "  ", "B0AAA"), ("campaign-1", "group-1", "B0AAA"),
        };
        var nullGroupAsins = JevJudgement.GroupAsins(nullGroupProducts, ["campaign-1"]);
        var nullAssociated = JevJudgement.AssociatedGroups(nullGroupAsins, "B0AAA");
        assert(nullGroupAsins.Count == 1 && !nullGroupAsins.ContainsKey(("campaign-1", null)) &&
               !nullGroupAsins.ContainsKey(("campaign-1", "")) &&
               nullAssociated.SetEquals([("campaign-1", "group-1")]),
            "Null/blank product groups are never membership or association keys");
        // The same campaign/group ids in ANOTHER source account or ad type must not leak into the scoped evidence.
        ProductAsinEvidence Product(string account, string adType, string campaign, string? group, string asin) =>
            new(account, "market-1", adType, campaign, group, asin, null, null, null);
        var rawProducts = new[]
        {
            Product("account-1", "SP", "campaign-1", "group-1", "B0AAA"),
            Product("account-1", "SP", "campaign-1", "group-2", "B0BBB"),
            Product("account-2", "SP", "campaign-1", "group-2", "B0AAA"),
            Product("account-1", "SB", "campaign-1", "group-1", "B0AAA"),
            Product("account-2", "SP", "campaign-9", "group-1", "B0AAA"),
        };
        var scopedProducts = JevJudgement.ScopedProductEvidence(rawProducts, "account-1", "market-1", "SP");
        var scopedGroups = JevJudgement.GroupAsins(
            scopedProducts.Select(row => (row.CampaignId, row.AdGroupId, row.Asin ?? "")), ["campaign-1"]);
        assert(scopedProducts.Length == 2 && scopedGroups.Count == 2 &&
               !scopedGroups[("campaign-1", "group-2")].Contains("B0AAA"),
            "Product evidence of another account/ad type with the same campaign/group ids is excluded before membership");
        assert(JevJudgement.HasUsableTitle(["", "  "]) == false && JevJudgement.HasUsableTitle([null, "Title"]) &&
               JevJudgement.HasUsableWindow([empty]) == false && JevJudgement.HasUsableWindow([summed]),
            "Gates only decide from real evidence: no title or no usable measured row");

        // ---------------------------------------------------------------- provider scope (exact bases only)
        var official = JevEndpoints.Resolve("https://api.typesafe.ai/v1/", "jev-1.14.0");
        var relay = JevEndpoints.Resolve("https://emrank.tech/v1", "typesafe/jev-1.13.0");
        assert(official.Supported && official.Provider == "typesafe" && official.Uri!.ToString() ==
               "https://api.typesafe.ai/v1/systemone",
            "The official preset resolves to POST /systemone from the authoritative Base URL");
        assert(relay.Supported && relay.Provider == "emrank" && relay.Uri!.ToString() ==
               "https://emrank.tech/v1/decisions",
            "The relay preset resolves to POST /decisions from the authoritative Base URL");
        assert(!JevEndpoints.Resolve("https://api.example.test/v1", "jev-1.14.0").Supported &&
               JevEndpoints.Resolve("https://api.typesafe.ai/v1", "jev-1.14.0").Reason is null &&
               !JevEndpoints.Resolve("https://api.typesafe.ai/v1", "typesafe/jev-1.13.0").Supported &&
               !JevEndpoints.Resolve("https://emrank.tech/v1", "jev-1.14.0").Supported &&
               JevEndpoints.Resolve("https://api.typesafe.ai/v1", "jev-1.14.0").Reason is null &&
               JevEndpoints.Resolve("http://api.typesafe.ai/v1", "jev-1.14.0").Supported == false,
            "A custom endpoint or a mismatched model is unsupported and never redirected to another provider");

        // ---------------------------------------------------------------- strict Choice answer contract
        var questions = new Dictionary<string, JevQuestion>(StringComparer.Ordinal)
        {
            ["q0"] = new("Only q0.", ["relevant", "irrelevant", "uncertain"],
                new Dictionary<string, string> { ["relevant"] = "r", ["irrelevant"] = "i", ["uncertain"] = "u" }),
            ["q1"] = new("Only q1.", ["conversionSupported", "wasteRisk", "mixed", "insufficientEvidence"],
                new Dictionary<string, string>
                {
                    ["conversionSupported"] = "c", ["wasteRisk"] = "w", ["mixed"] = "m",
                    ["insufficientEvidence"] = "x",
                }),
        };
        const string validBody = """
            {"model":"jev-1.14.0-20260101","answers":{
              "q0":{"type":"choice","choice":"relevant","confidence":0.82,"probabilities":{"relevant":0.82,"irrelevant":0.05,"uncertain":0.13}},
              "q1":{"type":"choice","choice":"mixed","confidence":0.6,"probabilities":{"conversionSupported":0.2,"wasteRisk":0.2,"mixed":0.6,"insufficientEvidence":0.0}}},
             "usage":{"input_tokens":120,"output_tokens":7}}
            """;
        assert(JevChoiceParser.TryParse(validBody, questions, out var parsed) && parsed.Succeeded &&
               parsed.ReturnedModel == "jev-1.14.0-20260101" && parsed.Answers["q0"].Confidence == 0.82 &&
               parsed.Answers["q0"].Probabilities["uncertain"] == 0.13 && parsed.Answers["q1"].Choice == "mixed" &&
               parsed.Answers["q1"].Confidence == 0.6 && parsed.InputTokens == 120 && parsed.OutputTokens == 7,
            "A valid Choice response keeps the actual returned model, confidence and probabilities separately");
        string Mutate(string from, string to) => validBody.Replace(from, to, StringComparison.Ordinal);
        assert(!JevChoiceParser.TryParse(Mutate("\"q1\":{\"type\":\"choice\"", "\"q1\":{\"type\":\"choiceX\""), questions, out _) ||
               !JevChoiceParser.TryParse(Mutate("\"mixed\":0.6", "\"mixed\":0.6,\"unknown\":0.01"), questions, out _),
            "An unknown label or an extra probability key is malformed");
        assert(!JevChoiceParser.TryParse(Mutate("\"choice\":\"mixed\"", "\"choice\":\"waste\""), questions, out _) &&
               !JevChoiceParser.TryParse(Mutate("\"confidence\":0.82", "\"confidence\":1.82"), questions, out _) &&
               !JevChoiceParser.TryParse(Mutate("\"relevant\":0.82,\"irrelevant\":0.05,\"uncertain\":0.13",
                   "\"relevant\":0.82,\"irrelevant\":0.05"), questions, out _) &&
               !JevChoiceParser.TryParse(
                   "{\"model\":\"m\",\"answers\":{\"q0\":{\"type\":\"choice\",\"choice\":\"relevant\"," +
                   "\"confidence\":0.5,\"probabilities\":{\"relevant\":0.5,\"irrelevant\":0.2,\"uncertain\":0.3}}}}",
                   questions, out _),
            "A missing answer, an out-of-range confidence or a missing label fails instead of mapping to a label");
        assert(!JevChoiceParser.TryParse("{\"answers\":{}}", questions, out _) &&
               !JevChoiceParser.TryParse("not json", questions, out _) &&
               !JevChoiceParser.TryParse(Mutate("\"input_tokens\":120", "\"input_tokens\":\"120\""), questions, out _),
            "A malformed root, missing model or malformed usage is a visible failure");
        assert(JevChoiceParser.TryParse(Mutate("\"confidence\":0.82", "\"confidence\":0.0"), questions, out var zeroConfidence) &&
               zeroConfidence.Answers["q0"].Confidence == 0 &&
               zeroConfidence.Answers["q0"].Probabilities["relevant"] == 0.82,
            "A returned confidence of 0 is kept as returned and never replaced by a probability");

        // ---------------------------------------------------------------- transport: path, bearer, no retry
        var provider = new FakeProvider();
        var client = new JevChoiceClient(new HttpClient(provider), PublicResolver);
        var credential = Credential("mc_jev_official", "TypeSafe", "https://api.typesafe.ai/v1", "jev-1.14.0", "SYN-JEV-KEY-1");
        var semanticQuestion = new Dictionary<string, JevQuestion>(StringComparer.Ordinal)
        {
            ["q0"] = new("Only q0.", JevJudgement.SemanticLabels,
                new Dictionary<string, string> { ["relevant"] = "r", ["irrelevant"] = "i", ["uncertain"] = "u" }),
        };
        provider.Respond = (call, _) => ChoiceResponse(call.Body);
        var direct = client.AskAsync(credential, JevEndpoints.Resolve(credential.BaseUrl, credential.Model),
            new { site = "market-1", items = new Dictionary<string, object> { ["q0"] = new { term = "Blue Ring" } } },
            semanticQuestion, CancellationToken.None).GetAwaiter().GetResult();
        assert(direct.Succeeded && provider.Calls.Count == 1 &&
               provider.Calls[0].Url == "https://api.typesafe.ai/v1/systemone" &&
               provider.Calls[0].Bearer == "Bearer SYN-JEV-KEY-1" &&
               JsonDocument.Parse(provider.Calls[0].Body).RootElement.GetProperty("questions").GetProperty("q0")
                   .GetProperty("type").GetString() == "choice",
            "One POST per call to /systemone with the bearer key of the selected credential and a Choice question");
        provider.Calls.Clear();
        provider.Respond = (_, _) => new HttpResponseMessage(HttpStatusCode.ServiceUnavailable);
        var unavailable = client.AskAsync(credential, JevEndpoints.Resolve(credential.BaseUrl, credential.Model),
            new { }, semanticQuestion, CancellationToken.None).GetAwaiter().GetResult();
        assert(!unavailable.Succeeded && unavailable.ErrorCode == "httpStatus" &&
               unavailable.UpstreamStatusCode == 503 && provider.Calls.Count == 1,
            "A non-success status preserves the actual upstream HTTP code with no automatic retry");
        provider.Respond = (_, _) => new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent("{\"answers\":{}}", Encoding.UTF8, "application/json"),
        };
        assert(client.AskAsync(credential, JevEndpoints.Resolve(credential.BaseUrl, credential.Model), new { },
                semanticQuestion, CancellationToken.None).GetAwaiter().GetResult().ErrorCode == "malformed",
            "A malformed provider body is reported, never mapped to a label");
        provider.Respond = (call, _) => ChoiceResponse(call.Body);
        var relayCredential = Credential("mc_jev_relay", "Emrank", "https://emrank.tech/v1", "typesafe/jev-1.13.0",
            "SYN-RELAY-KEY");
        var relayCall = client.AskAsync(relayCredential,
            JevEndpoints.Resolve(relayCredential.BaseUrl, relayCredential.Model), new { },
            semanticQuestion, CancellationToken.None).GetAwaiter().GetResult();
        assert(relayCall.Succeeded && provider.Calls[^1].Url == "https://emrank.tech/v1/decisions" &&
               provider.Calls[^1].Bearer == "Bearer SYN-RELAY-KEY",
            "The relay credential posts to /decisions with its own key; the official key is never sent there");
        var commandcodeCredential = Credential("mc_commandcode", "Emrank", JevEndpoints.RelayBase,
            "commandcode/jev-1.14.0", "SYN-COMMANDCODE-KEY");
        var commandcodeCall = client.AskAsync(commandcodeCredential,
            JevEndpoints.Resolve(commandcodeCredential.BaseUrl, commandcodeCredential.Model), new { },
            semanticQuestion, CancellationToken.None).GetAwaiter().GetResult();
        assert(commandcodeCall.Succeeded && provider.Calls[^1].Url == "https://emrank.tech/v1/decisions" &&
               provider.Calls[^1].Bearer == "Bearer SYN-COMMANDCODE-KEY" &&
               JsonDocument.Parse(provider.Calls[^1].Body).RootElement.GetProperty("model").GetString() ==
               "commandcode/jev-1.14.0",
            "The existing commandcode model is sent verbatim through Emrank Choice with its own credential");
        var blockedCalls = 0;
        var blockedProvider = new FakeProvider();
        var blockedClient = new JevChoiceClient(new HttpClient(blockedProvider), PrivateResolver);
        var blocked = blockedClient.AskAsync(credential, JevEndpoints.Resolve(credential.BaseUrl, credential.Model),
            new { }, semanticQuestion, CancellationToken.None).GetAwaiter().GetResult();
        assert(!blocked.Succeeded && blocked.ErrorCode == "blockedEndpoint" && blockedProvider.Calls.Count == blockedCalls,
            "A host resolving to a private address is refused before any request is sent");

        // ---------------------------------------------------------------- orchestration: cache, gates, independence, save
        var evidence = Evidence();
        var store = new FakeStore();
        provider.Calls.Clear();
        provider.Respond = (call, _) => ChoiceResponse(call.Body);
        var first = JevJudgementQueries.RunAsync(evidence, credential, store, client, CancellationToken.None)
            .GetAwaiter().GetResult();
        assert(provider.Calls.Count == 2 && store.ReadCalls == 1 && store.SaveCalls == 2 &&
               first.Persisted == "saved" && !first.Partial && !first.PersistFailed,
            "One judge request makes one call per column, after the storage read, and saves each column before the next call");
        assert(first.Decisions[("Blue Ring", "semantic")].Status == "judged" &&
               first.Decisions[("Blue Ring", "data")].Status == "judged" &&
               first.Decisions[("No Data Term", "data")].Status == "gated" &&
               first.Decisions[("No Data Term", "data")].Label == "insufficientEvidence" &&
               first.Decisions[("No Data Term", "data")].Confidence is null &&
               first.Decisions[("No Data Term", "data")].Origin == "noUsableData",
            "Empty measured data is a deterministic insufficientEvidence gate with no model confidence");
        assert(first.Decisions[("No Data Term", "semantic")].Status == "judged",
            "A semantic judgement is independent of the other column's gate");
        var semanticCall = provider.Calls.First(call => call.Body.Contains("\"relevant\"", StringComparison.Ordinal));
        var dataCall = provider.Calls.First(call => call.Body.Contains("\"wasteRisk\"", StringComparison.Ordinal));
        var semanticState = JsonDocument.Parse(semanticCall.Body).RootElement.GetProperty("state");
        var dataState = JsonDocument.Parse(dataCall.Body).RootElement.GetProperty("state");
        assert(!semanticState.GetRawText().Contains("metrics", StringComparison.Ordinal) &&
               !semanticState.GetRawText().Contains("cost", StringComparison.Ordinal) &&
               semanticState.GetProperty("product").GetProperty("titles").GetArrayLength() == 1 &&
               semanticState.GetProperty("site").GetProperty("marketId").GetString() == "market-1" &&
               semanticState.GetProperty("site").GetProperty("countryCode").GetString() == "US",
            "The semantic request carries titles plus truthful site metadata only, never a performance figure");
        assert(dataState.GetProperty("attribution").GetProperty("mixedAsinGroups").GetInt32() == 1 &&
               dataState.GetProperty("attribution").GetProperty("mixedAsinCampaigns").GetInt32() == 1 &&
               dataState.GetProperty("attribution").GetProperty("otherAsinGroups").GetInt32() == 1 &&
               dataState.GetProperty("items").GetProperty("q0").GetProperty("windows").GetArrayLength() == 4,
            "The data request carries four windows plus the mixed/other attribution counts");
        var dataWindows = dataState.GetProperty("items").GetProperty("q0").GetProperty("windows");
        assert(dataWindows[0].GetProperty("metrics").GetProperty("cost").GetString() == "4" &&
               dataWindows[0].GetProperty("currency").GetString() == "USD" &&
               dataWindows[0].GetProperty("currencyUnknown").GetBoolean() == false &&
               dataWindows[2].GetProperty("metrics").GetProperty("cost").ValueKind == JsonValueKind.Null,
            "The provider receives native-currency decimal strings and the real unknown of an uncovered window");
        assert(store.Saved.Count == 3 && store.Saved.All(row =>
                   !JsonSerializer.Serialize(row).Contains("SYN-JEV-KEY-1", StringComparison.Ordinal)) &&
               store.Saved.All(row => row.RequestedModel == "jev-1.14.0" && row.Provider == "typesafe" &&
                   row.Endpoint == "https://api.typesafe.ai/v1/systemone" &&
                   row.PromptVersion == JevJudgement.PromptVersion && row.Fingerprint.Length == 64),
            "Saved rows carry model/provider/endpoint/prompt provenance and never a secret or credential snapshot");

        provider.Calls.Clear();
        var second = JevJudgementQueries.RunAsync(evidence, credential, store, client, CancellationToken.None)
            .GetAwaiter().GetResult();
        assert(provider.Calls.Count == 0 && second.Cached.Count == 3 &&
               second.Decisions.Values.Count(item => item.Status == "cached") == 3 &&
               second.Decisions[("No Data Term", "data")].Status == "gated" &&
               second.Persisted == "notNeeded",
            "Identical current evidence is reused from the result cache without any provider call, while the " +
            "deterministic gate stays a gate");
        // The semantic fingerprint is title/site-only, so a changed window metric invalidates the data column only.
        provider.Calls.Clear();
        JevJudgementQueries.RunAsync(Evidence(selectedCost: 9m), credential, store, client, CancellationToken.None)
            .GetAwaiter().GetResult();
        assert(provider.Calls.Count == 1 &&
               provider.Calls[0].Body.Contains("\"wasteRisk\"", StringComparison.Ordinal),
            "A changed window metric invalidates the data column; the title-only semantic answer is reused");
        // A changed per-term exclusion/identity is part of the data fingerprint and is judged again (never a stale reuse).
        provider.Calls.Clear();
        JevJudgementQueries.RunAsync(Evidence(selectedCost: 9m, otherExclusion: 2), credential, store, client,
            CancellationToken.None).GetAwaiter().GetResult();
        assert(provider.Calls.Count == 1 &&
               provider.Calls[0].Body.Contains("\"wasteRisk\"", StringComparison.Ordinal),
            "Per-term exclusion/associated identity is part of the data decision fingerprint");
        // A changed site/country is part of the semantic (and data) fingerprint: nothing is reused across sites.
        provider.Calls.Clear();
        JevJudgementQueries.RunAsync(Evidence(selectedCost: 9m) with
        {
            Site = new JevSite("market-1", "SYNTHETIC SHOP", "GB"),
        }, credential, store, client, CancellationToken.None).GetAwaiter().GetResult();
        assert(provider.Calls.Count == 2 &&
               provider.Calls.Any(call => call.Body.Contains("\"relevant\"", StringComparison.Ordinal)),
            "A changed site/country invalidates the semantic (and data) fingerprint");

        var missingStorage = new FakeStore { ReadFailure = new JevStorageUnavailableException("jevStorageUnavailable", "no table") };
        provider.Calls.Clear();
        var storageFailed = false;
        try
        {
            JevJudgementQueries.RunAsync(evidence, credential, missingStorage, client, CancellationToken.None)
                .GetAwaiter().GetResult();
        }
        catch (JevStorageUnavailableException) { storageFailed = true; }
        assert(storageFailed && provider.Calls.Count == 0,
            "Unusable storage fails before any paid provider call (no empty-cache success)");

        var saveFailure = new FakeStore { SaveFailure = new JevStorageUnavailableException("jevStorageUnavailable", "write") };
        provider.Calls.Clear();
        var uncertain = JevJudgementQueries.RunAsync(evidence, credential, saveFailure, client, CancellationToken.None)
            .GetAwaiter().GetResult();
        assert(uncertain.PersistFailed && uncertain.PersistReason is not null && uncertain.Persisted == "failed" &&
               provider.Calls.Count == 1 &&
               uncertain.Decisions[("Blue Ring", "data")].Origin == "notAttempted" &&
               uncertain.Failed.Any(item => item.Code == "notAttempted"),
            "A save failure is an uncertain (paid) outcome and stops before the next paid column call");

        // A failed/unknown FIRST column stops the batch: the second column is explicitly not attempted, never billed.
        var partialStore = new FakeStore();
        var partialProvider = new FakeProvider();
        partialProvider.Respond = (call, _) => call.Body.Contains("\"relevant\"", StringComparison.Ordinal)
            ? new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("{\"model\":\"m\",\"answers\":{}}", Encoding.UTF8, "application/json"),
            }
            : ChoiceResponse(call.Body);
        var partialClient = new JevChoiceClient(new HttpClient(partialProvider), PublicResolver);
        var partial = JevJudgementQueries.RunAsync(evidence, credential, partialStore, partialClient,
            CancellationToken.None).GetAwaiter().GetResult();
        assert(partial.Partial && partial.Decisions[("Blue Ring", "semantic")].Status == "failed" &&
               partial.Decisions[("Blue Ring", "semantic")].Origin == "malformed" &&
               partial.Decisions[("Blue Ring", "data")].Status == "missing" &&
               partial.Decisions[("Blue Ring", "data")].Origin == "notAttempted" &&
               partialProvider.Calls.Count == 1 && partialStore.Saved.Count == 0,
            "A failed semantic provider outcome stops the batch: the data column is not attempted or billed");

        partialProvider.Calls.Clear();
        partialProvider.Respond = (_, _) => new HttpResponseMessage(HttpStatusCode.Unauthorized);
        var rejected = JevJudgementQueries.RunAsync(evidence, credential, new FakeStore(), partialClient,
            CancellationToken.None).GetAwaiter().GetResult();
        assert(rejected.Decisions[("Blue Ring", "semantic")].Reason!.Contains("HTTP 401") &&
               rejected.Decisions[("Blue Ring", "data")].Status == "missing" &&
               partialProvider.Calls.Count == 1,
            "The user receives HTTP 401 as the reason and the unsent column is not a failed model call");

        // Semantic succeeds and is saved, then the data column fails: the saved semantic result is kept.
        var keepStore = new FakeStore();
        var keepProvider = new FakeProvider();
        keepProvider.Respond = (call, _) => call.Body.Contains("\"relevant\"", StringComparison.Ordinal)
            ? ChoiceResponse(call.Body)
            : new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("{\"model\":\"m\",\"answers\":{}}", Encoding.UTF8, "application/json"),
            };
        var keepClient = new JevChoiceClient(new HttpClient(keepProvider), PublicResolver);
        var keep = JevJudgementQueries.RunAsync(evidence, credential, keepStore, keepClient, CancellationToken.None)
            .GetAwaiter().GetResult();
        assert(keepStore.Saved.Count == 2 && keep.Persisted == "saved" && keep.Partial &&
               keep.Decisions[("Blue Ring", "semantic")].Status == "judged" &&
               keep.Decisions[("Blue Ring", "data")].Origin == "malformed" && keepProvider.Calls.Count == 2,
            "A succeeded and saved first column stays available when the second column fails");

        // Semantic succeeds and is saved, then the data request is cancelled: the paid semantic column is not lost.
        var cancelStore = new FakeStore();
        using var cancelSource = new CancellationTokenSource();
        var cancelProvider = new FakeProvider();
        cancelProvider.Respond = (call, _) =>
        {
            if (call.Body.Contains("\"wasteRisk\"", StringComparison.Ordinal)) cancelSource.Cancel();
            return ChoiceResponse(call.Body);
        };
        var cancelClient = new JevChoiceClient(new HttpClient(cancelProvider), PublicResolver);
        var cancelThrew = false;
        try
        {
            JevJudgementQueries.RunAsync(evidence, credential, cancelStore, cancelClient, cancelSource.Token)
                .GetAwaiter().GetResult();
        }
        catch (OperationCanceledException) { cancelThrew = true; }
        assert(cancelThrew && cancelStore.SaveCalls == 1 && cancelStore.Saved.Count == 2 &&
               cancelStore.Saved.All(row => row.Kind == "semantic"),
            "The semantic column is saved before the data call, so cancelling the data call cannot lose it");

        var cancelled = false;
        try
        {
            JevJudgementQueries.RunAsync(evidence, credential, new FakeStore(), client,
                new CancellationToken(canceled: true)).GetAwaiter().GetResult();
        }
        catch (OperationCanceledException) { cancelled = true; }
        assert(cancelled, "Cancellation propagates instead of being converted into a judgement");

        // ---------------------------------------------------------------- model settings state
        assert(ModelSettingsQueries.JevStatus == "implemented",
            "The source-implemented JEV state is `implemented`, never a claim of connected/ready");
    }

    private static ModelCredential Credential(string id, string channel, string baseUrl, string model, string secret) =>
        new()
        {
            Id = id, Purpose = "jev", Channel = channel, BaseUrl = baseUrl, Model = model, Secret = secret,
            SecretHint = "****" + secret[^4..], Enabled = true, Priority = 1,
        };

    private static Task<IPAddress[]> PublicResolver(string _, CancellationToken __) =>
        Task.FromResult(new[] { IPAddress.Parse("93.184.216.34") });

    private static Task<IPAddress[]> PrivateResolver(string _, CancellationToken __) =>
        Task.FromResult(new[] { IPAddress.Parse("10.0.0.7") });

    private static HttpResponseMessage ChoiceResponse(string requestBody)
    {
        using var document = JsonDocument.Parse(requestBody);
        var questions = document.RootElement.GetProperty("questions");
        var answers = new Dictionary<string, object>(StringComparer.Ordinal);
        foreach (var question in questions.EnumerateObject())
        {
            var labels = question.Value.GetProperty("criteria").EnumerateObject().Select(pair => pair.Name).ToArray();
            var chosen = labels[0];
            var probabilities = labels.ToDictionary(label => label,
                label => label == chosen ? 0.7 : Math.Round(0.3 / Math.Max(1, labels.Length - 1), 4),
                StringComparer.Ordinal);
            answers[question.Name] = new
            {
                type = "choice", choice = chosen, confidence = 0.71, probabilities,
            };
        }
        return new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent(JsonSerializer.Serialize(new
            {
                model = "jev-1.14.0-synthetic", answers, usage = new { input_tokens = 90, output_tokens = 12 },
            }), Encoding.UTF8, "application/json"),
        };
    }

    private static JevWindowMetrics Measured(decimal cost, string? currency = "USD") =>
        new("present", new Dictionary<string, decimal?>(StringComparer.Ordinal)
        {
            ["impressions"] = 100m, ["clicks"] = 2m, ["cost"] = cost, ["adOrders"] = 1m, ["adSales"] = 8m,
            ["ctr"] = 0.02m, ["cvr"] = 0.5m, ["acos"] = cost / 8m, ["cpc"] = cost / 2m, ["roas"] = 8m / cost,
        }, currency, false, currency is null, 2);

    private static JevWindowMetrics NoRows() => JevJudgement.Aggregate([]);

    private static JevEvidence Evidence(decimal selectedCost = 4m, int unknownExclusion = 1, int otherExclusion = 1)
    {
        var selected = new JevWindow("selected", new DateOnly(2026, 3, 5), new DateOnly(2026, 3, 10));
        var d7 = new JevWindow("d7", new DateOnly(2026, 2, 21), new DateOnly(2026, 2, 27));
        var d30 = new JevWindow("d30", new DateOnly(2026, 1, 29), new DateOnly(2026, 2, 27));
        var d60 = new JevWindow("d60", new DateOnly(2025, 12, 30), new DateOnly(2026, 2, 27));
        var complete = new JevCoverageState("complete", 7, 7, []);
        var partialCoverage = new JevCoverageState("partial", 7, 5, ["2026-02-26", "2026-02-27"]);
        var cells = new[]
        {
            new JevWindowCell(selected, complete, Measured(selectedCost)),
            new JevWindowCell(d7, complete, Measured(2m)),
            new JevWindowCell(d30, partialCoverage, NoRows()),
            new JevWindowCell(d60, complete, Measured(6m)),
        };
        var terms = new Dictionary<string, JevTermEvidence>(StringComparer.Ordinal)
        {
            ["Blue Ring"] = new("Blue Ring", cells, new JevTermExclusion(otherExclusion, 0)),
            ["No Data Term"] = new("No Data Term",
                cells.Select(cell => new JevWindowCell(cell.Window, cell.Coverage, NoRows())).ToArray(),
                new JevTermExclusion(0, unknownExclusion)),
        };
        var groupAsins = new Dictionary<(string Campaign, string? Group), HashSet<string>>
        {
            [("campaign-1", "group-1")] = new(StringComparer.Ordinal) { "B0AAA" },
            [("campaign-1", "group-2")] = new(StringComparer.Ordinal) { "B0AAA", "B0BBB" },
            [("campaign-1", "group-3")] = new(StringComparer.Ordinal) { "B0BBB" },
        };
        var associated = new HashSet<(string Campaign, string? Group)>
        {
            ("campaign-1", "group-1"), ("campaign-1", "group-2"),
        };
        return new JevEvidence(new JevScope("market-1", "campaign-1", new DateOnly(2026, 3, 5),
                new DateOnly(2026, 3, 10), null, null, null, "B0AAA", "mc_jev_official", ["Blue Ring", "No Data Term"]),
            "account-1", "SP", "B0AAA", "resolved", ["B0AAA", "B0BBB"],
            new JevSite("market-1", "SYNTHETIC SHOP", "US"),
            [new JevTitle("SYNTHETIC PRODUCT TITLE", "mart.listings", "2026-03-01")],
            cells, ["campaign-1"], groupAsins, associated, 1, 1, 1, 0, [], terms, ["synthetic warning"]);
    }

    private sealed class FakeProvider : HttpMessageHandler
    {
        public List<(string Url, string Bearer, string Body)> Calls { get; } = [];

        public Func<(string Url, string Bearer, string Body), int, HttpResponseMessage> Respond { get; set; } =
            (_, _) => new HttpResponseMessage(HttpStatusCode.ServiceUnavailable);

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            var body = request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken);
            var bearer = request.Headers.TryGetValues("Authorization", out var values)
                ? string.Join(" ", values)
                : "";
            var call = (Url: request.RequestUri!.ToString(), Bearer: bearer, Body: body);
            Calls.Add(call);
            return Respond(call, Calls.Count);
        }
    }

    private sealed class FakeStore : IJevJudgementStore
    {
        public Dictionary<string, StoredJevDecision> Values { get; } = new(StringComparer.Ordinal);
        public List<NewJevDecision> Saved { get; } = [];
        public Exception? ReadFailure { get; set; }
        public Exception? SaveFailure { get; set; }
        public int ReadCalls { get; private set; }
        public int SaveCalls { get; private set; }

        public Task<IReadOnlyDictionary<string, StoredJevDecision>> ReadAsync(IReadOnlyList<string> fingerprints,
            CancellationToken ct)
        {
            ReadCalls++;
            if (ReadFailure is not null) throw ReadFailure;
            IReadOnlyDictionary<string, StoredJevDecision> found = fingerprints.Where(Values.ContainsKey)
                .ToDictionary(key => key, key => Values[key], StringComparer.Ordinal);
            return Task.FromResult(found);
        }

        public Task SaveAsync(IReadOnlyList<NewJevDecision> decisions, CancellationToken ct)
        {
            SaveCalls++;
            if (SaveFailure is not null) throw SaveFailure;
            foreach (var row in decisions)
            {
                Saved.Add(row);
                Values[row.Fingerprint] = new StoredJevDecision(row.ResultId, row.Fingerprint, row.Kind, row.Term,
                    row.Label, row.Confidence, row.Probabilities, row.RequestedModel, row.ReturnedModel, row.Provider,
                    row.Endpoint, row.PromptVersion, row.InputTokens, row.OutputTokens, DateTime.UtcNow);
            }
            return Task.CompletedTask;
        }
    }
}
