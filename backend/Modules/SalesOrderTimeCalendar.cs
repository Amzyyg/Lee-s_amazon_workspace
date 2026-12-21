namespace Yfn.Workbench.Api.Modules;

public static partial class SalesOrderTimeQueries
{
    private sealed record Promotion(string Id, string Name, string[] CountryCodes, DateOnly Start, DateOnly End);
    private static readonly string[] EuropeSites = ["DE", "UK", "FR", "IT", "ES", "NL", "BE", "SE", "PL", "IE"];
    private static readonly Promotion[] Promotions = [
        new("prime-day-2025", "Prime Day 2025（欧洲参考日期）", EuropeSites, new(2025, 7, 8), new(2025, 7, 11)),
        new("big-deal-days-2025", "Prime Big Deal Days 2025（欧洲参考日期）", EuropeSites, new(2025, 10, 7), new(2025, 10, 8)),
        new("black-friday-2025", "Black Friday Week 2025（欧洲参考日期）", EuropeSites, new(2025, 11, 20), new(2025, 12, 1)),
        new("prime-day-2026", "Prime Day 2026（欧洲参考日期）", EuropeSites, new(2026, 6, 23), new(2026, 6, 26)),
        new("big-deal-days-2026", "Prime Big Deal Days 2026（欧洲参考日期）", EuropeSites, new(2026, 10, 6), new(2026, 10, 7)),
        new("black-friday-2026", "Black Friday Week 2026（欧洲参考日期）", EuropeSites, new(2026, 11, 19), new(2026, 11, 30))
    ];

    private static DateOnly[] ExclusionDates(SalesOrderTimeQuery q, string[] codes) => !q.ExcludePromotions ? [] :
        Promotions.Where(p => p.CountryCodes.Intersect(codes).Any() && (q.PromotionIds?.Contains(p.Id) ?? true))
            .SelectMany(p => Enumerable.Range(0, p.End.DayNumber - p.Start.DayNumber + 1).Select(p.Start.AddDays))
            .Distinct().Order().ToArray();

    private sealed record Period(string Mode, int? Weeks, DateOnly? RequestedStart, DateOnly? RequestedEnd,
        DateOnly? Start, DateOnly? End, int CalendarDays, int[] WeekdayCounts, DateOnly[] ExcludedDates);

    private static Period MakePeriod(SalesOrderTimeQuery q, DateOnly? requestedStart, DateOnly? requestedEnd,
        DateOnly? start, DateOnly? end, DateOnly[] exclusions)
    {
        var days = start.HasValue && end.HasValue ? end.Value.DayNumber - start.Value.DayNumber + 1 : 0;
        var weekdays = Enumerable.Repeat(days / 7, 7).ToArray();
        var firstWeekday = ((int)start.GetValueOrDefault().DayOfWeek + 6) % 7;
        for (var i = 0; i < days % 7; i++) weekdays[(firstWeekday + i) % 7]++;
        var removed = exclusions.Where(d => d >= start && d <= end).ToArray();
        foreach (var date in removed) weekdays[((int)date.DayOfWeek + 6) % 7]--;
        return new(q.PeriodMode, q.PeriodMode == "week" ? q.Weeks : null, requestedStart, requestedEnd,
            start, end, days - removed.Length, weekdays, removed);
    }

    private static Period CurrentPeriod(SalesOrderTimeQuery q, DateOnly from, DateOnly to, DateOnly? finished, DateOnly[] excluded)
    {
        if (q.PeriodMode == "week")
        {
            var end = finished?.AddDays(-(int)finished.Value.DayOfWeek);
            return MakePeriod(q, null, null, end?.AddDays(1 - 7 * q.Weeks!.Value), end, excluded);
        }
        if (!finished.HasValue || finished < from) return MakePeriod(q, from, to, null, null, excluded);
        return MakePeriod(q, from, to, from, finished < to ? finished : to, excluded);
    }

    private static Period ComparisonPeriod(SalesOrderTimeQuery q, Period current, DateOnly[] excluded)
    {
        if (q.PeriodMode == "week")
        {
            var shift = q.Compare == "lastYear" ? -364 : -7 * q.Weeks!.Value;
            return MakePeriod(q, null, null, current.Start?.AddDays(shift), current.End?.AddDays(shift), excluded);
        }
        var first = current.RequestedStart!.Value;
        var last = current.RequestedEnd!.Value;
        var months = q.Compare == "lastYear" ? 12 : (last.Year - first.Year) * 12 + last.Month - first.Month + 1;
        if (months > (first.Year - 1) * 12 + first.Month - 1) return MakePeriod(q, null, null, null, null, excluded);
        var start = first.AddMonths(-months);
        var end = MonthEnd(last.AddMonths(-months));
        if (current.End is not DateOnly effective) return MakePeriod(q, start, end, null, null, excluded);
        var elapsed = effective.DayNumber - first.DayNumber;
        var through = effective == last ? end : start.AddDays(Math.Min(elapsed, end.DayNumber - start.DayNumber));
        return MakePeriod(q, start, end, start, through, excluded);
    }

    private readonly record struct Count(long Orders, long Units)
    {
        public static Count operator +(Count left, Count right) => new(left.Orders + right.Orders, left.Units + right.Units);
    }
    private sealed record SiteBlock(Count[][] Cells, Count Total, Count MissingHour);
    private sealed record Block(Count[][] Cells, Count[] ByHour, Count[] ByWeekday, Count Total, Count MissingHour, Period Period)
    {
        public SiteBlock Site() => new(Cells, Total, MissingHour);
    }

    private static Count RowCount(Dictionary<string, object?> row) => new(Convert.ToInt64(row["orders"]), Convert.ToInt64(row["units"]));

    private static Block Distribution(IEnumerable<Dictionary<string, object?>> rows, Period period)
    {
        var cells = Enumerable.Range(0, 7).Select(_ => new Count[24]).ToArray();
        var byHour = new Count[24];
        var byWeekday = new Count[7];
        Count total = default, missing = default;
        foreach (var row in rows)
        {
            var count = RowCount(row);
            total += count;
            if (row["hour"] is int hour)
            {
                var day = (int)row["weekday"]!;
                cells[day][hour] += count;
                byWeekday[day] += count;
                byHour[hour] += count;
            }
            else missing += count;
        }
        return new(cells, byHour, byWeekday, total, missing, period);
    }
}
