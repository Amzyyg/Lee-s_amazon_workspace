using System.Globalization;
using Yfn.Workbench.Api.Modules;

namespace Yfn.Workbench.Checks;

// Offline checks reconciling the VOC report statistics with the approved 50-item sample.
public static class VocReportChecks
{
    public static void Run(Action<bool, string> assert)
    {
        var sample = Sample();
        var report = sample.Report;
        var europe = report.Europe!;
        assert(report.Items.Length == 50 && europe.TextCount == 50 && europe.PercentAllowed,
            "The Europe block covers all 50 sample texts of 30 or more");

        var expectedThemes = new (string Name, int Reviews, int Comments, string Severity)[]
        {
            ("断裂破损", 2, 6, "severe"),
            ("接伸缩杆后不工作", 1, 3, "severe"),
            ("链条脱落、松动", 3, 2, "severe"),
            ("电锯切不动", 2, 2, "severe"),
            ("说明书看不懂或不符", 2, 1, "moderate"),
            ("修枝剪卡住或不工作", 0, 3, "severe"),
            ("充电器问题", 3, 0, "severe"),
            ("随箱扳手尺寸不对", 2, 0, "moderate"),
        };
        var themeNames = sample.ThemeNames;
        var expectedSet = expectedThemes.Select(theme => theme.Name).ToHashSet(StringComparer.Ordinal);
        var ranked = europe.FixFirst.Where(theme => expectedSet.Contains(themeNames[theme.ThemeId])).ToArray();
        assert(ranked.Select(theme => themeNames[theme.ThemeId])
                .SequenceEqual(expectedThemes.Select(theme => theme.Name)),
            "The eight themes keep the sample relative order");
        var themesByName = ranked.ToDictionary(theme => themeNames[theme.ThemeId]);
        assert(themesByName.Count == expectedThemes.Length && expectedThemes.All(expected =>
                themesByName.TryGetValue(expected.Name, out var actual) &&
                actual.ReviewCount == expected.Reviews && actual.CommentCount == expected.Comments &&
                actual.MaxSeverity == expected.Severity),
            "Theme review and return-comment counts reconcile with the sample");

        var partsByName = europe.PartReputation.ToDictionary(row => sample.PartNames[row.PartId]);
        var expectedParts = new (string Part, int Good, int Bad)[]
        {
            ("整机", 12, 4), ("修枝剪", 10, 5), ("伸缩杆", 2, 9), ("电池", 8, 2), ("电锯", 4, 6),
            ("价格", 6, 0), ("链条", 0, 5), ("手柄", 0, 3), ("充电器", 0, 3), ("说明书", 0, 3),
            ("张紧螺丝", 0, 2), ("随箱扳手", 0, 2), ("开关", 0, 1), ("电池支架", 0, 1), ("手提箱", 0, 1),
            ("油箱盖", 0, 1),
        };
        assert(partsByName.Count == expectedParts.Length && expectedParts.All(expected =>
                partsByName.TryGetValue(expected.Part, out var actual) &&
                actual.PraiseTexts == expected.Good && actual.IssueTexts == expected.Bad),
            "Part praise and issue counts reconcile with the sample");

        var praiseByName = europe.Praise.ToDictionary(row =>
            (sample.PartNames[row.PartId], sample.PraiseNames[row.PraiseId]));
        var expectedPraise = new (string Part, string Label, int Count)[]
        {
            ("修枝剪", "好用", 10), ("电池", "耐用够用", 8), ("整机", "总体满意", 7), ("价格", "性价比高", 6),
            ("电锯", "好用", 4), ("整机", "操作轻便", 3), ("伸缩杆", "稳固好用", 2), ("整机", "切割快", 1),
            ("整机", "与描述一致", 1),
        };
        assert(praiseByName.Count == expectedPraise.Length && expectedPraise.All(expected =>
                praiseByName.TryGetValue((expected.Part, expected.Label), out var actual) &&
                actual.TextCount == expected.Count && actual.ItemRefs.Length == expected.Count),
            "Part praise counts reconcile with the sample");

        var expectedMonths = new (string Month, int High, int Low, int Comments)[]
        {
            ("2025-11", 1, 0, 2), ("2025-12", 0, 0, 3), ("2026-02", 2, 1, 0), ("2026-03", 3, 2, 0),
            ("2026-04", 3, 1, 4), ("2026-05", 4, 1, 1), ("2026-06", 1, 0, 1), ("2026-08", 2, 2, 0),
            ("2026-09", 2, 1, 1), ("2026-10", 4, 2, 1), ("2026-11", 2, 1, 1), ("2026-12", 0, 0, 1),
        };
        assert(europe.Timing.Months
                .Select(row => (row.Month, row.HighStarReviews, row.LowStarReviews, row.ReturnComments))
                .SequenceEqual(expectedMonths),
            "Monthly review and return-comment counts reconcile with the sample");

        var expectedStages = new (string Stage, int SevereTexts)[]
        {
            ("首次使用", 9), ("使用中", 7), ("未写明", 4), ("开箱", 3), ("前两次使用", 2),
        };
        assert(europe.Timing.Stages.Select(row => (row.Stage, row.SevereTexts)).SequenceEqual(expectedStages),
            "Severe issue stages reconcile with the sample");

        var expectedHidden = new (string Id, int Star, string[] Issues)[]
        {
            ("R03", 5, ["伸缩杆 · 晃动"]),
            ("R04", 5, ["电池 · 容量低于标称", "伸缩杆 · 偏重", "修枝剪 · 缺少照明"]),
            ("R08", 5, ["伸缩杆 · 长度不够"]),
            ("R10", 5, ["充电器 · 发热、充电慢"]),
            ("R11", 4, ["电锯 · 材质廉价", "伸缩杆 · 长度不够"]),
            ("R20", 4, ["说明书 · 缺少说明"]),
            ("R30", 5, ["充电器 · 无法使用"]),
        };
        var hiddenById = europe.HiddenInGoodReviews.Select(row =>
        {
            var id = sample.IdsByRef[row.ItemRef];
            var issues = row.MentionIndexes.Select(index => sample.MentionLabelsById[id][index]).ToArray();
            return (Id: id, row.Star, Issues: issues);
        }).ToDictionary(row => row.Id);
        assert(hiddenById.Count == expectedHidden.Length && expectedHidden.All(expected =>
                hiddenById.TryGetValue(expected.Id, out var actual) &&
                actual.Star == expected.Star && actual.Issues.SequenceEqual(expected.Issues)),
            "Hidden issues of 4-5 star reviews reconcile with the sample");

        var expectedMismatches = new (string Id, string? Code)[]
        {
            ("T04", "仓库损坏"), ("T05", "不兼容"), ("T08", "仓库损坏"), ("T10", "与描述不符"),
        };
        var mismatches = europe.Returns.Mismatches.Select(row =>
            (Id: sample.IdsByRef[row.ItemRef], row.Code, row.ActualReason)).ToArray();
        assert(mismatches.Select(row => (row.Id, row.Code)).SequenceEqual(expectedMismatches) &&
               mismatches.All(row => row.ActualReason == "x"),
            "Return reason mismatches reconcile with the sample");

        var selected = report.Selected;
        var selectedRefs = selected.FixFirst.SelectMany(theme => theme.ItemRefs)
            .Concat(selected.Returns.Mismatches.Select(row => row.ItemRef))
            .Concat(selected.Praise.SelectMany(row => row.ItemRefs))
            .Concat(selected.Scenes.SelectMany(row => row.ItemRefs))
            .Concat(selected.HiddenInGoodReviews.Select(row => row.ItemRef))
            .ToArray();
        var marketByRef = report.Items.ToDictionary(item => item.ItemRef, item => item.Market);
        assert(selected.TextCount == 15 && !selected.PercentAllowed,
            "The DE block has 15 texts and no percentage");
        assert(selectedRefs.Length > 0 && selectedRefs.All(itemRef =>
                marketByRef.TryGetValue(itemRef, out var market) && market == "DE"),
            "No item of another market appears in any DE block ref");

        // Synthetic: a needsReview mention stays on the item but never counts in the block.
        var reviewTags = new Tags();
        var reviewPart = reviewTags.Tag("part", "part", reviewTags.Parts);
        var reviewIssue = reviewTags.Tag("issue", "issue", reviewTags.Issues);
        var reviewTheme = reviewTags.Tag("theme", "theme", reviewTags.Themes);
        var reviewPraise = reviewTags.Tag("praise", "praise", reviewTags.Praises);
        var reviewRefA = new VocItemRef("review", "S1", "x");
        var reviewRefB = new VocItemRef("review", "S2", "x");
        var reviewAnalyses = new Dictionary<VocItemRef, VocAnalysis>
        {
            [reviewRefA] = new("x", "x", "首次使用", [], null,
            [
                new VocMention("negative", reviewPart, reviewIssue, null, reviewTheme, "severe", "x", true),
                new VocMention("positive", reviewPart, null, reviewPraise, null, null, "x", true),
            ]),
            [reviewRefB] = new("x", "x", "首次使用", [], null,
            [
                new VocMention("negative", reviewPart, reviewIssue, null, reviewTheme, "severe", "x", false),
            ]),
        };
        var reviewTexts = new[]
        {
            new VocSourceText(reviewRefA, "DE", new DateOnly(2026, 1, 2), 5, null, "x", "x", "complete"),
            new VocSourceText(reviewRefB, "DE", new DateOnly(2026, 1, 3), 1, null, "x", "x", "complete"),
        };
        var reviewReport = VocReportBuilder.Build(SingleScope, new VocCoverage([], null), reviewTexts,
            reviewAnalyses, reviewTags.All, [new VocReturnMarket("DE", 0m, [], [])], null);
        var blocked = reviewReport.Selected;
        assert(reviewReport.Items.Length == 2 && blocked.TextCount == 2 &&
               reviewReport.Items[0].Analysis!.Mentions.Length == 2 &&
               reviewReport.Items[0].Analysis!.Mentions.All(mention => mention.NeedsReview) &&
               blocked.FixFirst.Length == 1 && blocked.FixFirst[0].ReviewCount == 1 &&
               blocked.FixFirst[0].CommentCount == 0 && blocked.FixFirst[0].ItemRefs.Length == 1 &&
               blocked.PartReputation.Length == 1 && blocked.PartReputation[0].PraiseTexts == 0 &&
               blocked.PartReputation[0].IssueTexts == 1 && blocked.Praise.Length == 0 &&
               blocked.HiddenInGoodReviews.Length == 0,
            "A needsReview mention is not counted but its item stays in the report");

        // Synthetic: a merged tag counts once under its target.
        var mergeTags = new Tags();
        var mergePart = mergeTags.Tag("part", "part", mergeTags.Parts);
        var mergeIssue = mergeTags.Tag("issue", "issue", mergeTags.Issues);
        var mergeTheme = mergeTags.Tag("theme", "theme", mergeTags.Themes);
        var oldIssue = mergeTags.Tag("issue", "old issue", mergeTags.Issues, mergeIssue);
        var oldTheme = mergeTags.Tag("theme", "old theme", mergeTags.Themes, mergeTheme);
        var mergeRefA = new VocItemRef("review", "M1", "x");
        var mergeRefB = new VocItemRef("review", "M2", "x");
        var mergeAnalyses = new Dictionary<VocItemRef, VocAnalysis>
        {
            [mergeRefA] = new("x", "x", "首次使用", [], null,
                [new VocMention("negative", mergePart, oldIssue, null, oldTheme, "severe", "x", false)]),
            [mergeRefB] = new("x", "x", "首次使用", [], null,
                [new VocMention("negative", mergePart, mergeIssue, null, mergeTheme, "severe", "x", false)]),
        };
        var mergeTexts = new[]
        {
            new VocSourceText(mergeRefA, "DE", new DateOnly(2026, 2, 1), 1, null, "x", "x", "complete"),
            new VocSourceText(mergeRefB, "DE", new DateOnly(2026, 2, 2), 1, null, "x", "x", "complete"),
        };
        var mergeReport = VocReportBuilder.Build(SingleScope, new VocCoverage([], null), mergeTexts,
            mergeAnalyses, mergeTags.All, [new VocReturnMarket("DE", 0m, [], [])], null);
        var merged = mergeReport.Selected;
        assert(merged.FixFirst.Length == 1 && merged.FixFirst[0].ThemeId == mergeTheme &&
               merged.FixFirst[0].ReviewCount == 2 && merged.FixFirst[0].ItemRefs.Length == 2 &&
               merged.FixFirst[0].Pairs.Length == 1 && merged.FixFirst[0].Pairs[0].IssueId == mergeIssue &&
               merged.FixFirst[0].Pairs[0].TextCount == 2 &&
               mergeReport.Tags.Any(tag => tag.Id == mergeTheme) && mergeReport.Tags.Any(tag => tag.Id == mergeIssue) &&
               mergeReport.Tags.All(tag => tag.Id != oldTheme && tag.Id != oldIssue),
            "A merged tag counts once under its target");
    }

    private static readonly VocScope SampleScope = new("B0FJRL952J", "4G6426Y_2-EU", null, "DE",
        ["BE", "ES", "FR", "IT", "NL", "SE"], new DateOnly(2025, 11, 14), new DateOnly(2026, 12, 2),
        new DateOnly(2026, 12, 23));
    private static readonly VocScope SingleScope = SampleScope with { OtherMarkets = [] };
    private static readonly VocReturnMarket[] SampleReturns =
    [
        new("DE", 25m, [], []), new("BE", 0m, [], []), new("ES", 10m, [], []), new("FR", 14m, [], []),
        new("IT", 17m, [], []), new("NL", 1m, [], []), new("SE", 3m, [], []),
    ];

    private static readonly (string Theme, string[] Pairs)[] ThemeGroups =
    [
        ("断裂破损", ["手柄 断裂", "电池支架 断裂", "电锯 断裂", "整机 断裂"]),
        ("链条脱落、松动", ["链条 脱落", "链条 松动", "张紧螺丝 松动", "张紧螺丝 难调节"]),
        ("接伸缩杆后不工作", ["伸缩杆 连接后不工作"]),
        ("修枝剪卡住或不工作", ["修枝剪 卡住或不工作"]),
        ("电锯切不动", ["电锯 切割无力", "整机 切割无力"]),
        ("说明书看不懂或不符", ["说明书 看不懂", "说明书 与实物不符", "说明书 缺少说明"]),
        ("充电器问题", ["充电器 无法使用", "充电器 来货损坏", "充电器 发热、充电慢"]),
        ("随箱扳手尺寸不对", ["随箱扳手 尺寸不符"]),
    ];

    // id|source|market|date|star|reason|stage|scene|mentions(part label polarity severity;)|mismatch code.
    private static readonly string[] ItemRows =
    [
        "R01|review|DE|2026-09-13|2||使用中||链条 脱落 负 3;张紧螺丝 难调节 负 2;伸缩杆 稳固好用 正 0;修枝剪 好用 正 0;电池 耐用够用 正 0|",
        "R02|review|DE|2026-08-02|5||使用中|花园日常修剪|修枝剪 好用 正 0;电锯 好用 正 0;价格 性价比高 正 0|",
        "R03|review|DE|2026-06-27|5||使用中||伸缩杆 晃动 负 1;价格 性价比高 正 0;电池 耐用够用 正 0;电锯 好用 正 0|",
        "R04|review|DE|2026-04-13|5||使用中|大花园、修剪高树|电池 容量低于标称 负 2;伸缩杆 偏重 负 1;修枝剪 缺少照明 负 1;电锯 好用 正 0;修枝剪 好用 正 0|",
        "R05|review|DE|2026-04-12|4||未写明||整机 操作轻便 正 0|",
        "R06|review|DE|2026-04-01|5||未写明||整机 总体满意 正 0|",
        "R07|review|DE|2025-11-25|5||未写明||价格 性价比高 正 0|",
        "T01|return_comment|DE|2026-09-17||质量不行|使用中||链条 脱落 负 3;电锯 切割无力 负 3|",
        "T02|return_comment|DE|2026-05-13||有缺陷|使用中||伸缩杆 连接后不工作 负 3|",
        "T03|return_comment|DE|2026-04-20||有缺陷|首次使用||手柄 断裂 负 3|",
        "T04|return_comment|DE|2026-04-09||仓库损坏|开箱||手柄 断裂 负 3|仓库损坏",
        "T05|return_comment|DE|2025-12-18||不兼容|首次使用||电锯 断裂 负 3;伸缩杆 连接后不工作 负 3|不兼容",
        "T06|return_comment|DE|2025-12-16||有缺陷|未写明||开关 失灵 负 3|",
        "T07|return_comment|DE|2025-11-25||有缺陷|使用中||伸缩杆 连接后不工作 负 3|",
        "T08|return_comment|DE|2025-11-14||仓库损坏|未写明||修枝剪 卡住或不工作 负 3|仓库损坏",
        "R08|review|ES|2026-11-22|5||首次使用||伸缩杆 长度不够 负 1;修枝剪 好用 正 0;电池 耐用够用 正 0|",
        "R09|review|ES|2026-05-15|1||未写明||整机 切割无力 负 3|",
        "R10|review|ES|2026-03-19|5||使用中||充电器 发热、充电慢 负 2;修枝剪 好用 正 0;价格 性价比高 正 0|",
        "R11|review|ES|2026-03-04|4||使用中||电锯 材质廉价 负 1;伸缩杆 长度不够 负 1;修枝剪 好用 正 0;电锯 好用 正 0;电池 耐用够用 正 0|",
        "R12|review|ES|2026-03-04|1||前两次使用||链条 脱落 负 3;随箱扳手 尺寸不符 负 2;张紧螺丝 松动 负 2;电池 固定不牢 负 2|",
        "R13|review|ES|2026-03-03|5||未写明|送礼|整机 总体满意 正 0|",
        "R14|review|ES|2026-02-20|5||未写明||整机 总体满意 正 0|",
        "T09|return_comment|ES|2025-12-31||质量不行|前两次使用||电池支架 断裂 负 3|",
        "R15|review|FR|2026-10-07|2||开箱||手提箱 未包含 负 1|",
        "R16|review|FR|2026-10-03|5||未写明||整机 总体满意 正 0|",
        "R17|review|FR|2026-09-30|5||未写明||整机 总体满意 正 0|",
        "R18|review|FR|2026-08-19|2||首次使用||链条 松动 负 3;修枝剪 好用 正 0|",
        "R19|review|FR|2026-05-15|5||使用中|整天作业|电池 耐用够用 正 0;修枝剪 好用 正 0;整机 操作轻便 正 0|",
        "R20|review|FR|2026-05-14|4||首次使用||说明书 缺少说明 负 2|",
        "R21|review|FR|2026-05-09|5||使用中||整机 切割快 正 0;电池 耐用够用 正 0|",
        "R22|review|FR|2026-03-18|1||首次使用||电锯 内部零件松脱 负 3|",
        "T10|return_comment|FR|2026-12-02||与描述不符|开箱||修枝剪 缺件 负 3|与描述不符",
        "T11|return_comment|FR|2026-06-29||有缺陷|首次使用||修枝剪 卡住或不工作 负 3;说明书 与实物不符 负 2|",
        "T12|return_comment|FR|2026-04-09||有缺陷|首次使用||整机 断裂 负 3|",
        "R23|review|IT|2026-10-27|5||未写明||价格 性价比高 正 0|",
        "R24|review|IT|2026-10-22|2||使用中||电锯 切割无力 负 3;随箱扳手 尺寸不符 负 2;伸缩杆 难收回 负 1;修枝剪 好用 正 0|",
        "R25|review|IT|2026-10-12|5||开箱||整机 与描述一致 正 0|",
        "R26|review|IT|2026-10-11|5||未写明||整机 总体满意 正 0|",
        "R27|review|IT|2026-09-08|5||使用中|自己打理花园、不爬梯子|伸缩杆 稳固好用 正 0|",
        "R28|review|IT|2026-04-14|2||首次使用||说明书 看不懂 负 2|",
        "R29|review|IT|2026-02-27|1||开箱||伸缩杆 连接后不工作 负 3;充电器 来货损坏 负 2;油箱盖 做工差 负 2|",
        "R30|review|IT|2026-02-25|5||首次使用||充电器 无法使用 负 3;整机 总体满意 正 0|",
        "T13|return_comment|IT|2026-11-13||质量不行|使用中||电锯 切割无力 负 3|",
        "T14|return_comment|IT|2026-10-30||质量不行|首次使用||手柄 断裂 负 3|",
        "T15|return_comment|IT|2026-04-30||有缺陷|使用中||链条 脱落 负 3;修枝剪 卡住或不工作 负 3|",
        "R31|review|NL|2026-11-12|5||使用中||电池 耐用够用 正 0|",
        "R32|review|SE|2026-11-04|1||首次使用||整机 断裂 负 3|",
        "R33|review|SE|2026-08-28|2||未写明||整机 断裂 负 3|",
        "R34|review|SE|2026-08-21|5||使用中||电池 耐用够用 正 0;价格 性价比高 正 0|",
        "R35|review|SE|2026-05-09|5||使用中||修枝剪 好用 正 0;整机 操作轻便 正 0|",
    ];

    private static string ThemeOf(string part, string label)
    {
        var pair = part + " " + label;
        foreach (var group in ThemeGroups)
            if (group.Pairs.Contains(pair, StringComparer.Ordinal))
                return group.Theme;
        return part + " · " + label;
    }

    private static string Severity(string value) => value switch
    {
        "3" => "severe",
        "2" => "moderate",
        "1" => "minor",
        _ => throw new ArgumentOutOfRangeException(nameof(value)),
    };

    private static Fixture Sample()
    {
        var tags = new Tags();
        var texts = new List<VocSourceText>();
        var analyses = new Dictionary<VocItemRef, VocAnalysis>();
        var idsByRef = new Dictionary<VocItemRef, string>();
        var mentionLabels = new Dictionary<string, string[]>();
        foreach (var row in ItemRows)
        {
            var fields = row.Split('|');
            var id = fields[0];
            var itemRef = new VocItemRef(fields[1], id, "x");
            var star = fields[4].Length == 0 ? (int?)null : int.Parse(fields[4], CultureInfo.InvariantCulture);
            var mentionSpecs = fields[8].Split(';');
            var mentions = new VocMention[mentionSpecs.Length];
            var labels = new string[mentionSpecs.Length];
            for (var index = 0; index < mentionSpecs.Length; index++)
            {
                var pieces = mentionSpecs[index].Split(' ');
                var part = pieces[0];
                var label = pieces[1];
                labels[index] = part + " · " + label;
                var partId = tags.Tag("part", part, tags.Parts);
                if (pieces[2] == "正")
                {
                    mentions[index] = new VocMention("positive", partId, null,
                        tags.Tag("praise", label, tags.Praises), null, null, "x", false);
                }
                else
                {
                    mentions[index] = new VocMention("negative", partId, tags.Tag("issue", label, tags.Issues),
                        null, tags.Tag("theme", ThemeOf(part, label), tags.Themes), Severity(pieces[3]), "x", false);
                }
            }
            var scenes = fields[7].Length == 0 ? Array.Empty<string>() : new[] { fields[7] };
            var mismatch = fields[9].Length == 0 ? null : new VocReasonMismatch("x");
            analyses[itemRef] = new VocAnalysis("x", "x", fields[6], scenes, mismatch, mentions);
            texts.Add(new VocSourceText(itemRef, fields[2],
                DateOnly.ParseExact(fields[3], "yyyy-MM-dd", CultureInfo.InvariantCulture), star,
                fields[5].Length == 0 ? null : fields[5], "x", "x", "complete"));
            idsByRef[itemRef] = id;
            mentionLabels[id] = labels;
        }
        var report = VocReportBuilder.Build(SampleScope, new VocCoverage([], null), texts, analyses, tags.All,
            SampleReturns, null);
        return new Fixture(report, tags.Parts, tags.Praises, tags.Themes, idsByRef, mentionLabels);
    }

    private sealed record Fixture(VocReport Report, Dictionary<Guid, string> PartNames,
        Dictionary<Guid, string> PraiseNames, Dictionary<Guid, string> ThemeNames,
        Dictionary<VocItemRef, string> IdsByRef, Dictionary<string, string[]> MentionLabelsById);

    private sealed class Tags
    {
        private readonly List<VocTag> _tags = [];
        public Dictionary<Guid, string> Parts { get; } = [];
        public Dictionary<Guid, string> Issues { get; } = [];
        public Dictionary<Guid, string> Praises { get; } = [];
        public Dictionary<Guid, string> Themes { get; } = [];
        public VocTag[] All => _tags.ToArray();

        public Guid Tag(string kind, string name, Dictionary<Guid, string> map, Guid? mergedInto = null)
        {
            foreach (var pair in map)
                if (pair.Value == name)
                    return pair.Key;
            var id = new Guid($"00000000-0000-0000-0000-{_tags.Count + 1:D12}");
            _tags.Add(new VocTag(id, kind, name, [], "", null, "active", mergedInto));
            map[id] = name;
            return id;
        }
    }
}
