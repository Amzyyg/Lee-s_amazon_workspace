using System.Globalization;
using System.IO.Compression;
using ClosedXML.Excel;
using static Yfn.Workbench.Api.Modules.SalesPersonnel;

namespace Yfn.Workbench.Api.Modules;

public static partial class SalesPersonnelWorkbook
{
    private static readonly Dictionary<string, string[]> Aliases = new(StringComparer.Ordinal)
    {
        ["date"] = ["日期", "业务日期", "月份", "年月", "date", "month"],
        ["sequence"] = ["序号", "编号", "sequence", "no", "序列号"],
        ["sku"] = ["sku", "商品sku", "产品sku", "卖家sku", "msku"],
        ["asin"] = ["asin", "子asin"],
        ["parentAsin"] = ["父asin", "parentasin"],
        ["shop"] = ["店铺", "店铺名称", "shop", "storename"],
        ["site"] = ["站点", "销售站点", "site", "marketplace"],
        ["operatorName"] = ["运营", "运营人员", "运营名称", "负责人", "operator", "owner"],
        ["operatorGroup"] = ["运营组", "运营分组", "运营小组", "operatorgroup", "team"]
    };
    private static string HeaderKey(string name) => string.Concat(name.Where(c => !char.IsWhiteSpace(c) && c != '_')).ToLowerInvariant();

    public static SpWorkbook Read(byte[] bytes, string fileName, string targetGroup, string? sheetName = null,
        int headerRow = 1, Dictionary<string, int>? explicitMapping = null)
    {
        if (bytes.Length == 0 || bytes.Length > MaxFileBytes || !fileName.EndsWith(".xlsx", StringComparison.OrdinalIgnoreCase))
            throw Bad("invalidFile", "请选择非空 XLSX 文件，大小不超过 20 MiB。");
        using (var archive = new ZipArchive(new MemoryStream(bytes), ZipArchiveMode.Read))
        {
            if (archive.Entries.Sum(x => x.Length) > 200L * 1024 * 1024)
                throw Bad("fileTooLarge", "Excel 解压内容超过 200 MiB，请缩小文件后上传。");
        }
        using var workbook = new XLWorkbook(new MemoryStream(bytes));
        var sheets = workbook.Worksheets.Select(x => x.Name).ToArray();
        if (sheets.Length == 0) throw Bad("emptyWorkbook", "文件没有工作表。");
        sheetName = string.IsNullOrEmpty(sheetName) ? sheets[0] : sheetName;
        if (!sheets.Contains(sheetName, StringComparer.Ordinal)) throw Bad("invalidSheet", "所选工作表不存在。");
        var sheet = workbook.Worksheet(sheetName);
        var lastRow = sheet.LastRowUsed(XLCellsUsedOptions.Contents)?.RowNumber() ?? 0;
        var width = sheet.LastColumnUsed(XLCellsUsedOptions.Contents)?.ColumnNumber() ?? 0;
        if (headerRow < 1 || headerRow > lastRow) throw Bad("invalidHeader", "表头行超出工作表有效范围。");
        if (width == 0 || width > MaxColumns || lastRow - headerRow > MaxRows)
            throw Bad("sheetTooLarge", "工作表最多支持 256 列和 50,000 行明细，请按月拆分文件。");
        var columns = Enumerable.Range(1, width).Select(i => new SpColumn(i, CellText(sheet.Cell(headerRow, i)))).ToArray();
        var mapping = explicitMapping is null ? DetectMapping(columns) : new Dictionary<string, int>(explicitMapping);
        if (mapping.Any(x => !Fields.Contains(x.Key) || x.Value < 1 || x.Value > width) || mapping.Values.Distinct().Count() != mapping.Count)
            throw Bad("invalidMapping", "字段映射必须指向不同的有效列，不能重复或超出列范围。");
        var missing = RequiredFields.Where(field => !mapping.ContainsKey(field)).ToArray();
        var rows = new List<SpRow>();
        var names = new List<string>();
        var errors = new List<string>();
        var total = 0;
        var filtered = 0;
        for (var r = headerRow + 1; r <= lastRow; r++)
        {
            var cells = Enumerable.Range(1, width).Select(c => CellText(sheet.Cell(r, c))).ToArray();
            if (cells.All(string.IsNullOrWhiteSpace)) continue;
            total++;
            if (mapping.TryGetValue("operatorName", out var op)) names.Add(cells[op - 1]);
            if (missing.Length != 0) continue;
            if (cells[mapping["operatorGroup"] - 1].Trim() != targetGroup) { filtered++; continue; }
            try { rows.Add(FromCells("", "", r, cells, mapping)); }
            catch (SalesPersonnelException ex) when (ex.Code == "invalidDate") { errors.Add(ex.Message); }
        }
        if (missing.Length == 0 && rows.Count == 0 && errors.Count == 0)
            errors.Add("当前运营组没有可入库的明细，请检查运营组配置与映射。");
        return new(fileName, bytes, sheets, sheetName, headerRow, columns, mapping, missing, total, filtered,
            rows.ToArray(), Names(names), errors.ToArray());
    }

    public static Dictionary<string, int> DetectMapping(SpColumn[] columns)
    {
        var mapping = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var (field, aliases) in Aliases)
        {
            var matches = columns.Where(c => aliases.Contains(HeaderKey(c.Name))).ToArray();
            if (matches.Length == 1) mapping[field] = matches[0].Index;
        }
        return mapping;
    }

    public static string CellText(IXLCell cell)
    {
        // Reading Value on a formula cell can execute/recalculate it; cached evidence is sufficient for import.
        var value = cell.HasFormula ? cell.CachedValue : cell.Value;
        return value.Type == XLDataType.DateTime
            ? value.GetDateTime().ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)
            : value.ToString(CultureInfo.InvariantCulture);
    }

    public static SpDownload Download((SpImport Template, SpRow[] Rows)[] files, string[] months)
    {
        if (files.Length == 0) throw Bad("nothingToExport", "所选月份没有可导出的数据。");
        string Name(int i) => $"{i + 1:D2}-{string.Concat(Path.GetFileNameWithoutExtension(files[i].Template.FileName).Where(c => char.IsLetterOrDigit(c) || c is '-' or '_'))}-核对.xlsx";
        if (files.Length == 1)
            return new(Export(files[0].Template, files[0].Rows),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", Name(0));
        using var output = new MemoryStream();
        using (var archive = new ZipArchive(output, ZipArchiveMode.Create, leaveOpen: true))
        {
            for (var i = 0; i < files.Length; i++)
            {
                var entry = archive.CreateEntry(Name(i));
                using var stream = entry.Open();
                stream.Write(Export(files[i].Template, files[i].Rows));
            }
        }
        return new(output.ToArray(), "application/zip", $"运营核对-{months[0]}至{months[^1]}.zip");
    }
}
