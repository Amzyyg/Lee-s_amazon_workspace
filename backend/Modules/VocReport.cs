using System.Globalization;

namespace Yfn.Workbench.Api.Modules;

public static class VocReportBuilder
{
    public static VocReport Build(VocScope scope, VocCoverage coverage, IReadOnlyList<VocSourceText> texts,
        IReadOnlyDictionary<VocItemRef, VocAnalysis> analyses, IReadOnlyList<VocTag> tags,
        IReadOnlyList<VocReturnMarket> returnBreakdowns, VocAmazonHealth? amazonHealth)
    {
        string[] markets = [scope.Market, .. scope.OtherMarkets];
        var tagsById = tags.ToDictionary(tag => tag.Id);
        var usedTags = new HashSet<Guid>();
        var items = texts.Where(text => markets.Contains(text.Market)).DistinctBy(text => text.ItemRef)
            .Select(text =>
            {
                var analysis = analyses.GetValueOrDefault(text.ItemRef);
                if (analysis is not null)
                {
                    analysis = analysis with
                    {
                        Mentions = analysis.Mentions.Select(mention => mention with
                        {
                            PartId = CanonicalId(mention.PartId, tagsById, usedTags)!.Value,
                            IssueId = CanonicalId(mention.IssueId, tagsById, usedTags),
                            PraiseId = CanonicalId(mention.PraiseId, tagsById, usedTags),
                            ThemeId = CanonicalId(mention.ThemeId, tagsById, usedTags)
                        }).ToArray()
                    };
                }
                return new VocItem(text.ItemRef, text.Market, text.Date, text.Star, text.ReasonCode, text.ProductTitle,
                    text.Text, analysis is null ? "new" : "complete", analysis);
            }).ToArray();
        var returnsByMarket = returnBreakdowns.ToDictionary(row => row.Market);
        var selected = BuildBlock(items.Where(item => item.Market == scope.Market).ToArray(),
            [scope.Market], returnsByMarket);
        var europe = scope.OtherMarkets.Length == 0 ? null : BuildBlock(items, markets, returnsByMarket);
        return new VocReport(scope, coverage, selected, europe, items,
            tags.Where(tag => usedTags.Contains(tag.Id)).ToArray(), amazonHealth);
    }

    private static Guid? CanonicalId(Guid? id, IReadOnlyDictionary<Guid, VocTag> tags, HashSet<Guid> used)
    {
        if (id is null)
            return null;

        var tag = tags[id.Value];
        for (var remaining = tags.Count; remaining > 0; remaining--)
        {
            if (tag.MergedInto is not Guid target)
            {
                used.Add(tag.Id);
                return tag.Id;
            }
            tag = tags[target];
        }
        throw new InvalidOperationException("VOC tag merge chain contains a cycle.");
    }

    private static VocBlock BuildBlock(VocItem[] items, string[] markets,
        IReadOnlyDictionary<string, VocReturnMarket> returnBreakdowns)
    {
        var mentions = items.Where(item => item.Analysis is not null).SelectMany(item =>
            item.Analysis!.Mentions.Select((mention, index) => new CountedMention(item, mention, index)))
            .Where(entry => !entry.Mention.NeedsReview).ToArray();
        var negative = mentions.Where(entry => entry.Mention.Polarity == "negative").ToArray();
        var praise = mentions.Where(entry => entry.Mention.Polarity == "positive")
            .GroupBy(entry => (entry.Mention.PartId, PraiseId: entry.Mention.PraiseId!.Value))
            .Select(group =>
            {
                var refs = ItemRefs(group);
                return new VocPraise(group.Key.PartId, group.Key.PraiseId, refs.Length, refs);
            }).OrderByDescending(entry => entry.TextCount).ThenBy(entry => entry.PartId)
            .ThenBy(entry => entry.PraiseId).ToArray();

        var reputation = mentions.GroupBy(entry => entry.Mention.PartId)
            .Select(group => new VocPartReputation(group.Key,
                ItemRefs(group.Where(entry => entry.Mention.Polarity == "positive")).Length,
                ItemRefs(group.Where(entry => entry.Mention.Polarity == "negative")).Length))
            .OrderByDescending(part => part.PraiseTexts + part.IssueTexts).ThenBy(part => part.PartId).ToArray();

        var mismatches = items.Where(item => IsReturn(item) && item.Analysis?.ReasonMismatch is not null)
            .Select(item => new VocMismatchItem(item.ItemRef, item.ReasonCode,
                item.Analysis!.ReasonMismatch!.ActualReason)).ToArray();
        var scenes = items.Where(item => item.Analysis is not null)
            .SelectMany(item => item.Analysis!.Scenes.Select(scene => (Scene: scene, item.ItemRef)))
            .GroupBy(entry => entry.Scene, StringComparer.Ordinal)
            .Select(group =>
            {
                var refs = group.Select(entry => entry.ItemRef).Distinct().ToArray();
                return new VocScene(group.Key, refs.Length, refs);
            }).OrderByDescending(scene => scene.TextCount).ThenBy(scene => scene.Scene, StringComparer.Ordinal).ToArray();
        var hidden = negative.Where(entry => IsReview(entry.Item) && entry.Item.Star is >= 4 and <= 5)
            .GroupBy(entry => entry.Item.ItemRef)
            .Select(group => new VocHiddenIssue(group.Key, group.First().Item.Star!.Value,
                group.Select(entry => entry.Index).ToArray())).ToArray();

        return new VocBlock(items.Length, items.Length >= 30, BuildThemeRanks(negative, markets), reputation,
            new VocReturns(markets.Select(market => returnBreakdowns[market]).ToArray(), mismatches),
            BuildTiming(items, negative), praise, scenes, hidden);
    }

    private static VocThemeRank[] BuildThemeRanks(CountedMention[] negative, string[] markets) =>
        negative.GroupBy(entry => entry.Mention.ThemeId!.Value)
            .Select(group =>
            {
                var refs = ItemRefs(group);
                var byMarket = group.ToLookup(entry => entry.Item.Market);
                var marketCounts = markets.Where(market => byMarket.Contains(market)).Select(market =>
                {
                    var marketRefs = ItemRefs(byMarket[market]);
                    return new VocThemeMarket(market, marketRefs.Count(key => key.Source == "review"),
                        marketRefs.Count(key => key.Source == "return_comment"));
                }).ToArray();
                var pairs = group.GroupBy(entry => (entry.Mention.PartId, IssueId: entry.Mention.IssueId!.Value))
                    .Select(pair => new VocThemePair(pair.Key.PartId, pair.Key.IssueId, ItemRefs(pair).Length))
                    .OrderByDescending(pair => pair.TextCount).ThenBy(pair => pair.PartId)
                    .ThenBy(pair => pair.IssueId).ToArray();
                var severity = group.Select(entry => entry.Mention.Severity!).MaxBy(SeverityRank)!;
                return new VocThemeRank(group.Key, refs.Count(key => key.Source == "review"),
                    refs.Count(key => key.Source == "return_comment"), severity, marketCounts, pairs, refs);
            }).OrderByDescending(theme => theme.ReviewCount > 0 && theme.CommentCount > 0)
            .ThenByDescending(theme => theme.CommentCount).ThenByDescending(theme => theme.ReviewCount)
            .ThenBy(theme => theme.ThemeId).ToArray();

    private static int SeverityRank(string severity) => severity switch
    {
        "severe" => 3,
        "moderate" => 2,
        "minor" => 1,
        _ => throw new ArgumentOutOfRangeException(nameof(severity))
    };

    private static VocTiming BuildTiming(VocItem[] items, CountedMention[] negative)
    {
        var stages = negative.Where(entry => entry.Mention.Severity == "severe")
            .Select(entry => entry.Item).DistinctBy(item => item.ItemRef).GroupBy(item => item.Analysis!.Stage)
            .Select(group => new VocTimingStage(group.Key, group.Count()))
            .OrderByDescending(stage => stage.SevereTexts).ThenBy(stage => stage.Stage, StringComparer.Ordinal).ToArray();
        var months = items.Where(item => item.Date.HasValue)
            .GroupBy(item => item.Date!.Value.ToString("yyyy-MM", CultureInfo.InvariantCulture))
            .OrderBy(group => group.Key, StringComparer.Ordinal)
            .Select(group => new VocTimingMonth(group.Key,
                group.Count(item => IsReview(item) && item.Star is >= 4 and <= 5),
                group.Count(item => IsReview(item) && item.Star is >= 1 and <= 3), group.Count(IsReturn))).ToArray();
        return new VocTiming(stages, months);
    }

    private sealed record CountedMention(VocItem Item, VocMention Mention, int Index);

    private static VocItemRef[] ItemRefs(IEnumerable<CountedMention> mentions) =>
        mentions.Select(entry => entry.Item.ItemRef).Distinct().ToArray();

    private static bool IsReview(VocItem item) => item.ItemRef.Source == "review";

    private static bool IsReturn(VocItem item) => item.ItemRef.Source == "return_comment";
}
