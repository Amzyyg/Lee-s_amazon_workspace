using System.Globalization;
using System.Text.Json;

namespace Yfn.Workbench.Api.Modules;

public sealed class SalesPersonnelException(int status, string code, string detail, object? context = null)
    : Exception(detail)
{
    public int Status { get; } = status;
    public string Code { get; } = code;
    public object? Context { get; } = context;
}

public sealed record SpSettings(string Revision, string TargetGroup, string[] KnownOperators,
    string[] SelectedOperators, string[] PendingOperators);
public sealed record SpColumn(int Index, string Name);
public sealed record SpRow(string RowId, string ImportId, int? SourceRow, DateOnly Month, string Sequence,
    decimal? SortSequence, string Sku, string Asin, string ParentAsin, string Shop, string Site,
    string OperatorName, string OperatorGroup, string[] Cells);
public sealed record SpRowView(string RowId, string ImportId, int? SourceRow, string Month, string Sequence,
    string Sku, string Asin, string ParentAsin, string Shop, string Site, string OperatorName, string OperatorGroup,
    string? PreviousOperator, string PreviousStatus, string[] PreviousCandidates, bool SkuConflict, bool AsinConflict);
public sealed record SpImport(string ImportId, string FileName, byte[] Workbook, string SheetName, int HeaderRow,
    SpColumn[] Columns, Dictionary<string, int> Mapping, string TargetGroup);
public sealed record SpWorkbook(string FileName, byte[] Bytes, string[] Sheets, string SheetName, int HeaderRow,
    SpColumn[] Columns, Dictionary<string, int> Mapping, string[] MissingFields, int TotalRows, int FilteredRows,
    SpRow[] Rows, string[] DiscoveredOperators, string[] Errors);
public sealed record SpSettingsWrite(string? Revision, string? TargetGroup, string[]? SelectedOperators,
    string[]? AcknowledgedOperators);
public sealed record SpOperatorsWrite(string? Revision, string? Month, string[]? RowIds, string? OperatorName);
public sealed record SpDeleteWrite(string? Revision, string? Month, string[]? RowIds);
public sealed record SpCellsWrite(string? Revision, string[]? Cells, string? TemplateImportId);
public sealed record SpDownload(byte[] Bytes, string ContentType, string FileName);

public static class SalesPersonnel
{
    public const int MaxRows = 50000;
    public const int MaxColumns = 256;
    public const int MaxFileBytes = 20 * 1024 * 1024;
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    public static readonly string[] RequiredFields =
        ["date", "sequence", "sku", "asin", "shop", "site", "operatorName", "operatorGroup"];
    public static readonly string[] Fields = [..RequiredFields, "parentAsin"];

    public static SalesPersonnelException Bad(string code, string detail) => new(400, code, detail);
    public static string MonthText(DateOnly month) => month.ToString("yyyy-MM", CultureInfo.InvariantCulture);
    public static DateOnly Month(string? text)
    {
        if (!DateOnly.TryParseExact(text + "-01", "yyyy-MM-dd", CultureInfo.InvariantCulture,
                DateTimeStyles.None, out var value)) throw Bad("invalidMonth", "月份必须为 YYYY-MM。");
        return value;
    }
    public static string Next(string revision) => (long.Parse(revision, CultureInfo.InvariantCulture) + 1)
        .ToString(CultureInfo.InvariantCulture);
    public static void Revision(string? expected, SpSettings settings)
    {
        if (!long.TryParse(expected, NumberStyles.None, CultureInfo.InvariantCulture, out var value) || value < 1)
            throw Bad("revisionRequired", "请先读取最新数据版本。");
        if (expected != settings.Revision)
            throw new SalesPersonnelException(409, "staleRevision", "数据已变化，请刷新后重新确认，未执行本次修改。",
                new { currentRevision = settings.Revision });
    }
    public static void SelectedOperator(string? name, SpSettings settings)
    {
        if (string.IsNullOrWhiteSpace(name) || !settings.SelectedOperators.Contains(name, StringComparer.Ordinal))
            throw Bad("operatorNotSelected", "修改运营必须从已勾选保存的运营名单中选择。");
    }
    public static string[] Names(IEnumerable<string> names) => names.Where(x => !string.IsNullOrWhiteSpace(x))
        .Select(x => x.Trim()).Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal).ToArray();

    public static SpRow FromCells(string rowId, string importId, int? sourceRow, string[] cells,
        IReadOnlyDictionary<string, int> mapping)
    {
        string Get(string field) => mapping.TryGetValue(field, out var index) ? cells[index - 1].Trim() : "";
        var dateText = Get("date");
        DateOnly date;
        if (DateOnly.TryParseExact(dateText,
                ["yyyy-MM-dd", "yyyy/M/d", "yyyy/MM/dd", "yyyy-M-d", "yyyyMMdd", "yyyy-MM", "yyyy/M", "yyyy年M月d日", "yyyy年M月"],
                CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed)) date = parsed;
        else if (double.TryParse(dateText, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var serial)
                 && serial >= 1 && serial < 2958466)
            date = DateOnly.FromDateTime(DateTime.FromOADate(serial));
        else throw Bad("invalidDate", $"第 {sourceRow?.ToString() ?? "新增"} 行日期无法识别：{dateText}。请使用明确的年月日或 Excel 日期。");
        var sequence = Get("sequence");
        decimal? sort = decimal.TryParse(sequence, NumberStyles.Number, CultureInfo.InvariantCulture, out var n) ? n : null;
        return new(rowId, importId, sourceRow, new(date.Year, date.Month, 1), sequence, sort,
            Get("sku"), Get("asin"), Get("parentAsin"), Get("shop"), Get("site"), Get("operatorName"), Get("operatorGroup"), cells);
    }

    public static SpRow[] SelectRows(SpRow[] rows, string[]? rowIds, DateOnly month, string group)
    {
        if (rowIds is not { Length: > 0 } || rowIds.Length > MaxRows || rowIds.Any(string.IsNullOrWhiteSpace))
            throw Bad("invalidRows", "请选择需要处理的明细行。");
        var wanted = rowIds.ToHashSet(StringComparer.Ordinal);
        var selected = rows.Where(x => wanted.Contains(x.RowId) && x.Month == month && x.OperatorGroup == group).ToArray();
        if (selected.Length != wanted.Count)
            throw Bad("rowScopeMismatch", "所选记录不全属于当前月份和运营组，未执行任何修改。");
        return selected;
    }

    public static SpRowView[] Views(IEnumerable<SpRow> current, IEnumerable<SpRow> previous)
    {
        var rows = current.ToArray();
        var prior = previous.Where(HasIdentity).GroupBy(Identity)
            .ToDictionary(g => g.Key, g => g.Select(x => x.OperatorName).Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal).ToArray());
        var skuConflicts = rows.Where(x => x.Sku.Length > 0).GroupBy(x => (x.Month, x.OperatorGroup, x.Sku))
            .Where(g => g.Select(x => x.OperatorName).Distinct(StringComparer.Ordinal).Skip(1).Any()).Select(g => g.Key).ToHashSet();
        var asinConflicts = rows.Where(x => x.Asin.Length > 0).GroupBy(x => (x.Month, x.OperatorGroup, x.Asin))
            .Where(g => g.Select(x => x.OperatorName).Distinct(StringComparer.Ordinal).Skip(1).Any()).Select(g => g.Key).ToHashSet();
        return rows.OrderBy(x => x.SortSequence is null).ThenBy(x => x.SortSequence)
            .ThenBy(x => x.ImportId, StringComparer.Ordinal).ThenBy(x => x.SourceRow ?? int.MaxValue)
            .ThenBy(x => x.RowId, StringComparer.Ordinal).Select(row =>
            {
                var key = (row.Month.AddMonths(-1), row.OperatorGroup, row.Sku, row.Asin, row.Shop, row.Site);
                var names = HasIdentity(row) && prior.TryGetValue(key, out var found) ? found : [];
                var status = names.Length > 1 ? "conflict" : names.Length == 1 && names[0].Length > 0 ? "matched" : "missing";
                return new SpRowView(row.RowId, row.ImportId, row.SourceRow, MonthText(row.Month), row.Sequence,
                    row.Sku, row.Asin, row.ParentAsin, row.Shop, row.Site, row.OperatorName, row.OperatorGroup,
                    status == "matched" ? names[0] : null, status, names,
                    skuConflicts.Contains((row.Month, row.OperatorGroup, row.Sku)),
                    asinConflicts.Contains((row.Month, row.OperatorGroup, row.Asin)));
            }).ToArray();
    }
    private static bool HasIdentity(SpRow row) => row.Sku.Length > 0 && row.Asin.Length > 0 && row.Shop.Length > 0 && row.Site.Length > 0;
    private static (DateOnly, string, string, string, string, string) Identity(SpRow row) =>
        (row.Month, row.OperatorGroup, row.Sku, row.Asin, row.Shop, row.Site);
}
