namespace Yfn.Workbench.Api.Modules;

public sealed record VocPreviewRequest(string Input, string Market, DateOnly? From, DateOnly? To);
public sealed record VocPreviewResponse(VocVariant[] Variants, VocScope? Scope, VocCoverage? Coverage,
    VocTextStatus? TextStatus);
public sealed record VocVariant(string Asin, string Sku, string? ParentAsin, string? Title);
public sealed record VocScope(string Asin, string Sku, string? Title, string Market, string[] OtherMarkets,
    DateOnly From, DateOnly To, DateOnly AsOf);
public sealed record VocTextStatus(int New, int Complete);
public sealed record VocTextsRequest(VocScope Scope, string? Cursor);
public sealed record VocTextsResponse(VocSourceText[] Items, string? NextCursor);
public sealed record VocItemRef(string Source, string SourceKey, string TextHash);
public sealed record VocSourceText(VocItemRef ItemRef, string Market, DateOnly? Date, int? Star,
    string? ReasonCode, string? ProductTitle, string Text, string Status);
public sealed record VocTagsResponse(VocTag[] Tags);
public sealed record VocTag(Guid Id, string Kind, string Name, string[] Synonyms, string Definition,
    string? IssueCategory, string Status, Guid? MergedInto);
public sealed record VocAnalysesRequest(VocScope Scope, string Model, VocAnalysisEntry[] Items);
public sealed record VocAnalysisEntry(VocItemRef ItemRef, VocAnalysisInput Analysis);
public sealed record VocAnalysesResponse(VocItemRef[] Stored, VocItemRef[] AlreadyComplete);
public sealed record VocReportRequest(VocScope Scope);
public sealed record VocError(string Code, string Reason, string? Detail = null);

public sealed record VocAnalysis(string TranslationZh, string Sentiment, string Stage, string[] Scenes,
    VocReasonMismatch? ReasonMismatch, VocMention[] Mentions);
public sealed record VocReasonMismatch(string ActualReason);
public sealed record VocMention(string Polarity, Guid PartId, Guid? IssueId, Guid? PraiseId, Guid? ThemeId,
    string? Severity, string Quote, bool NeedsReview);
public sealed record VocAnalysisInput(string TranslationZh, string Sentiment, string Stage, string[] Scenes,
    VocReasonMismatch? ReasonMismatch, VocMentionInput[] Mentions);
public sealed record VocMentionInput(string Polarity, VocTagRef Part, VocTagRef? Issue, VocTagRef? Praise,
    VocTagRef? Theme, string? Severity, string Quote, bool NeedsReview);
public sealed record VocTagRef(Guid? Id, VocTagProposal? Proposal);
public sealed record VocTagProposal(string Kind, string Name, string Definition, string? IssueCategory,
    Guid? SameAsId);

public sealed record VocCoverage(VocMarketCoverage[] Markets, VocMarketCoverage? Europe);
public sealed record VocMarketCoverage(string Market, int ReviewTexts, int ReturnComments, DateOnly? ReviewFrom,
    DateOnly? ReviewTo, DateOnly? CommentFrom, DateOnly? CommentTo, IReadOnlyDictionary<string, int> StarCounts,
    decimal? ReturnedUnits, decimal? OrderedUnits, decimal? MatchedUnits, decimal? MatchRate, VocCohort Cohort);
public sealed record VocCohort(int MatureDays, decimal? OrderedUnits, decimal? ReturnedUnits, decimal? ReturnRate,
    string? Suppressed);
public sealed record VocReport(VocScope Scope, VocCoverage Coverage, VocBlock Selected, VocBlock? Europe,
    VocItem[] Items, VocTag[] Tags, VocAmazonHealth? AmazonHealth);
public sealed record VocAmazonHealth(string? Health, decimal? NcxRate, decimal? NcxCount, decimal? OrderCount,
    DateOnly? AsOf);
public sealed record VocItem(VocItemRef ItemRef, string Market, DateOnly? Date, int? Star, string? ReasonCode,
    string? ProductTitle, string Text, string Status, VocAnalysis? Analysis);
public sealed record VocBlock(int TextCount, bool PercentAllowed, VocThemeRank[] FixFirst,
    VocPartReputation[] PartReputation, VocReturns Returns, VocTiming Timing, VocPraise[] Praise,
    VocScene[] Scenes, VocHiddenIssue[] HiddenInGoodReviews);
public sealed record VocThemeRank(Guid ThemeId, int ReviewCount, int CommentCount, string MaxSeverity,
    VocThemeMarket[] ByMarket, VocThemePair[] Pairs, VocItemRef[] ItemRefs);
public sealed record VocThemeMarket(string Market, int ReviewCount, int CommentCount);
public sealed record VocThemePair(Guid PartId, Guid IssueId, int TextCount);
public sealed record VocPartReputation(Guid PartId, int PraiseTexts, int IssueTexts);
public sealed record VocReturns(VocReturnMarket[] ByMarket, VocMismatchItem[] Mismatches);
public sealed record VocReturnMarket(string Market, decimal? ReturnedUnits, VocReturnReason[] Reasons,
    VocReturnReason[] Dispositions);
public sealed record VocReturnReason(string? Code, decimal? Units);
public sealed record VocMismatchItem(VocItemRef ItemRef, string? Code, string ActualReason);
public sealed record VocTiming(VocTimingStage[] Stages, VocTimingMonth[] Months);
public sealed record VocTimingStage(string Stage, int SevereTexts);
public sealed record VocTimingMonth(string Month, int HighStarReviews, int LowStarReviews, int ReturnComments);
public sealed record VocPraise(Guid PartId, Guid PraiseId, int TextCount, VocItemRef[] ItemRefs);
public sealed record VocScene(string Scene, int TextCount, VocItemRef[] ItemRefs);
public sealed record VocHiddenIssue(VocItemRef ItemRef, int Star, int[] MentionIndexes);
