using System.Globalization;
using System.Xml.Linq;
using ClosedXML.Excel;
using ClosedXML.Parser;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Spreadsheet;
using static Yfn.Workbench.Api.Modules.SalesPersonnel;

namespace Yfn.Workbench.Api.Modules;

public static partial class SalesPersonnelWorkbook
{
    // Keep the original package/styles. Repeated ClosedXML row deletion rewrites thousands of formulas and
    // normalizes source styles; a single row projection preserves the reference workbook without recalculation.
    public static byte[] Export(SpImport template, SpRow[] rows)
    {
        if (rows.Length == 0 || rows.Any(r => r.ImportId != template.ImportId || r.Cells.Length != template.Columns.Length))
            throw Bad("exportScopeMismatch", "导出行与原始文件不一致。");
        using var sourceBook = new XLWorkbook(new MemoryStream(template.Workbook));
        var source = sourceBook.Worksheet(template.SheetName);
        var originalLast = source.LastRowUsed(XLCellsUsedOptions.Contents)!.RowNumber();
        var ordered = rows.OrderBy(r => r.SourceRow ?? int.MaxValue).ThenBy(r => r.RowId, StringComparer.Ordinal).ToArray();
        var keep = ordered.Where(r => r.SourceRow.HasValue).Select(r => r.SourceRow!.Value).ToArray();
        var visitor = new ExportReferences(template.SheetName, template.HeaderRow, originalLast, keep);
        using var output = new MemoryStream();
        output.Write(template.Workbook);
        output.Position = 0;
        using (var package = SpreadsheetDocument.Open(output, true))
        {
            var workbookPart = package.WorkbookPart!;
            var sheets = workbookPart.Workbook.Sheets!;
            var chosen = sheets.Elements<Sheet>().Single(s => s.Name?.Value == template.SheetName);
            var chosenIndex = sheets.Elements<Sheet>().ToList().IndexOf(chosen);
            var part = (WorksheetPart)workbookPart.GetPartById(chosen.Id!);
            var worksheet = part.Worksheet;
            var data = worksheet.GetFirstChild<SheetData>()!;
            var originalRows = data.Elements<Row>().ToDictionary(r => (int)r.RowIndex!.Value);
            var projected = new List<Row>();
            foreach (var row in originalRows.Where(x => x.Key <= template.HeaderRow).OrderBy(x => x.Key))
                projected.Add(ProjectRow(row.Value, row.Key, row.Key, null));
            var manualStyleRow = keep.Length > 0 ? keep[0] : template.HeaderRow + 1;
            for (var i = 0; i < ordered.Length; i++)
            {
                var entry = ordered[i];
                var oldNumber = entry.SourceRow ?? manualStyleRow;
                var original = originalRows.GetValueOrDefault(oldNumber) ?? new Row { RowIndex = (uint)oldNumber };
                projected.Add(ProjectRow(original, oldNumber, template.HeaderRow + i + 1, entry));
            }
            data.RemoveAllChildren();
            data.Append(projected);
            var extent = $"A{template.HeaderRow}:{XLHelper.GetColumnLetterFromNumber(template.Columns.Length)}{template.HeaderRow + rows.Length}";
            if (worksheet.GetFirstChild<SheetDimension>() is { } dimension)
                dimension.Reference = $"A1:{XLHelper.GetColumnLetterFromNumber(template.Columns.Length)}{template.HeaderRow + rows.Length}";
            if (worksheet.GetFirstChild<AutoFilter>() is { } filter) filter.Reference = extent;
            if (worksheet.GetFirstChild<MergeCells>() is { } merges)
                foreach (var merge in merges.Elements<MergeCell>().ToArray())
                {
                    var mapped = visitor.Range(merge.Reference!.Value!);
                    if (mapped is null) merge.Remove(); else merge.Reference = mapped;
                }
            foreach (var cf in worksheet.Elements<ConditionalFormatting>())
                cf.SequenceOfReferences = ProjectRanges(cf.SequenceOfReferences);
            foreach (var validation in worksheet.Descendants<DataValidation>())
                validation.SequenceOfReferences = ProjectRanges(validation.SequenceOfReferences);
            foreach (var hyperlink in worksheet.Descendants<Hyperlink>().ToArray())
            {
                var mapped = visitor.Range(hyperlink.Reference!.Value!);
                if (mapped is null) hyperlink.Remove(); else hyperlink.Reference = mapped;
            }
            foreach (var table in part.TableDefinitionParts)
            {
                var mapped = visitor.Range(table.Table.Reference!.Value!);
                if (mapped is not null)
                {
                    table.Table.Reference = mapped;
                    if (table.Table.AutoFilter is { } tf) tf.Reference = mapped;
                    table.Table.Save();
                }
            }
            foreach (var name in workbookPart.Workbook.DefinedNames?.Elements<DefinedName>().ToArray() ?? [])
            {
                if (name.LocalSheetId is { } local && local.Value != chosenIndex) { name.Remove(); continue; }
                if (name.LocalSheetId is not null) name.LocalSheetId = 0;
                name.Text = FormulaConverter.ModifyA1(name.Text, template.SheetName, 1, 1, visitor);
            }
            foreach (var other in sheets.Elements<Sheet>().Where(s => s != chosen).ToArray())
            {
                workbookPart.DeletePart(other.Id!);
                other.Remove();
            }
            foreach (var view in workbookPart.Workbook.BookViews?.Elements<WorkbookView>() ?? [])
            { view.ActiveTab = 0; view.FirstSheet = 0; }
            if (workbookPart.CalculationChainPart is { } chain) workbookPart.DeletePart(chain);
            ProjectComments(part, visitor);
            worksheet.Save();
            workbookPart.Workbook.Save();

            ListValue<StringValue>? ProjectRanges(ListValue<StringValue>? ranges)
            {
                if (ranges?.InnerText is not { } references) return ranges;
                var mapped = references.Split(' ', StringSplitOptions.RemoveEmptyEntries)
                    .Select(visitor.Range).Where(x => x is not null);
                return new ListValue<StringValue> { InnerText = string.Join(" ", mapped) };
            }
            Row ProjectRow(Row original, int oldNumber, int newNumber, SpRow? entry)
            {
                var result = (Row)original.CloneNode(true);
                result.RowIndex = (uint)newNumber;
                var cells = result.Elements<Cell>().ToDictionary(c => Column(c.CellReference!.Value!));
                if (entry is not null)
                    for (var col = 1; col <= entry.Cells.Length; col++)
                        if (!cells.ContainsKey(col)) cells[col] = new Cell();
                foreach (var (col, cell) in cells)
                {
                    cell.CellReference = XLHelper.GetColumnLetterFromNumber(col) + newNumber;
                    var sourceCell = source.Cell(oldNumber, col);
                    if (entry is not null && col <= entry.Cells.Length &&
                        (entry.SourceRow is null || CellText(sourceCell) != entry.Cells[col - 1]))
                        SetLiteral(cell, entry.Cells[col - 1], sourceCell.DataType, sourceBook.Use1904DateSystem);
                    else if (cell.CellFormula is not null)
                    {
                        if (cell.CellFormula.FormulaType?.Value == CellFormulaValues.Array || cell.CellFormula.FormulaType?.Value == CellFormulaValues.DataTable)
                            throw Bad("unsupportedArrayFormula", "当前导出暂不支持跨行数组/数据表公式，请将此类公式转换为值后上传。");
                        cell.CellFormula = new CellFormula(FormulaConverter.ModifyA1(sourceCell.FormulaA1,
                            template.SheetName, oldNumber, col, visitor));
                    }
                }
                result.RemoveAllChildren<Cell>();
                foreach (var cell in cells.OrderByDescending(x => x.Key)) result.PrependChild(cell.Value);
                return result;
            }
        }
        return output.ToArray();
    }

    private static void ProjectComments(WorksheetPart part, ExportReferences visitor)
    {
        if (part.WorksheetCommentsPart is not { } commentsPart) return;
        foreach (var comment in commentsPart.Comments.Descendants<Comment>().ToArray())
        {
            var mapped = visitor.Range(comment.Reference!.Value!);
            if (mapped is null) comment.Remove(); else comment.Reference = mapped;
        }
        commentsPart.Comments.Save();
        XNamespace excel = "urn:schemas-microsoft-com:office:excel";
        foreach (var vml in part.VmlDrawingParts)
        {
            XDocument document;
            using (var input = vml.GetStream()) document = XDocument.Load(input);
            foreach (var note in document.Descendants(excel + "ClientData").Where(x => (string?)x.Attribute("ObjectType") == "Note").ToArray())
            {
                var row = note.Element(excel + "Row")!;
                var col = note.Element(excel + "Column")!;
                var oldRow = int.Parse(row.Value, CultureInfo.InvariantCulture);
                var address = XLHelper.GetColumnLetterFromNumber(int.Parse(col.Value, CultureInfo.InvariantCulture) + 1) + (oldRow + 1);
                var mapped = visitor.Range(address);
                if (mapped is null) { note.Parent!.Remove(); continue; }
                var next = int.Parse(new string(mapped.Where(char.IsDigit).ToArray()), CultureInfo.InvariantCulture) - 1;
                row.Value = next.ToString(CultureInfo.InvariantCulture);
                if (note.Element(excel + "Anchor") is { } anchor)
                {
                    var values = anchor.Value.Split(',').Select(x => int.Parse(x.Trim(), CultureInfo.InvariantCulture)).ToArray();
                    values[2] = Math.Max(0, values[2] + next - oldRow);
                    values[6] = Math.Max(0, values[6] + next - oldRow);
                    anchor.Value = string.Join(", ", values);
                }
            }
            using var output = vml.GetStream(FileMode.Create, FileAccess.Write);
            document.Save(output);
        }
    }

    private static int Column(string address) => XLHelper.GetColumnNumberFromLetter(new string(address.TakeWhile(char.IsLetter).ToArray()));
    private static void SetLiteral(Cell cell, string text, XLDataType originalType, bool date1904)
    {
        cell.CellFormula = null;
        cell.CellValue = null;
        cell.InlineString = null;
        if (originalType == XLDataType.DateTime && DateTime.TryParseExact(text,
                ["yyyy-MM-dd", "yyyy/M/d", "yyyy/MM/dd", "yyyy-M-d", "yyyyMMdd", "yyyy-MM", "yyyy/M", "yyyy年M月d日", "yyyy年M月"],
                CultureInfo.InvariantCulture, DateTimeStyles.None, out var date))
        {
            cell.DataType = CellValues.Number;
            cell.CellValue = new CellValue((date.ToOADate() - (date1904 ? 1462 : 0)).ToString(CultureInfo.InvariantCulture));
        }
        else if (originalType == XLDataType.Number && double.TryParse(text, NumberStyles.Float | NumberStyles.AllowThousands,
                     CultureInfo.InvariantCulture, out var number) && double.IsFinite(number))
        {
            cell.DataType = CellValues.Number;
            cell.CellValue = new CellValue(number.ToString("R", CultureInfo.InvariantCulture));
        }
        else if (originalType == XLDataType.Boolean && bool.TryParse(text, out var boolean))
        {
            cell.DataType = CellValues.Boolean;
            cell.CellValue = new CellValue(boolean ? "1" : "0");
        }
        else
        {
            cell.DataType = CellValues.InlineString;
            cell.InlineString = new InlineString(new Text(text) { Space = SpaceProcessingModeValues.Preserve });
        }
    }
    private sealed class ExportReferences(string sheet, int header, int last, int[] kept) : RefModVisitor,
        IAstFactory<TransformedSymbol, TransformedSymbol, ModContext>
    {
        private readonly int[] _kept = kept.Order().ToArray();
        public string? Range(string text)
        {
            var reference = ReferenceParser.ParseA1(text);
            return Map(reference)?.GetDisplayStringA1();
        }
        public new TransformedSymbol Reference(ModContext context, SymbolRange range, ReferenceArea reference) =>
            TransformedSymbol.ToText(context.Formula, range, Map(reference)?.GetDisplayStringA1() ?? "#REF!");
        private ReferenceArea? Map(ReferenceArea area)
        {
            if (area.First.RowType == ReferenceAxisType.None) return area; // Whole columns remain whole columns.
            var first = area.First.RowValue;
            var second = area.Second.RowValue;
            var low = Math.Min(first, second);
            var high = Math.Max(first, second);
            int? Project(int old, bool ceiling)
            {
                if (old <= header) return old;
                if (old > last) return old - (last - header - _kept.Length);
                var index = Array.BinarySearch(_kept, old);
                if (index >= 0) return header + index + 1;
                index = ceiling ? ~index : ~index - 1;
                if (index < 0 || index >= _kept.Length || _kept[index] < low || _kept[index] > high) return null;
                return header + index + 1;
            }
            var lower = Project(low, true);
            var upper = Project(high, false);
            if (lower is null || upper is null) return null;
            RowCol Remap(RowCol cell, int row) => new(cell.RowType, row, cell.ColumnType, cell.ColumnValue, ReferenceStyle.A1);
            return new ReferenceArea(Remap(area.First, first <= second ? lower.Value : upper.Value),
                Remap(area.Second, first <= second ? upper.Value : lower.Value));
        }
        public new TransformedSymbol SheetReference(ModContext context, SymbolRange range, string referencedSheet, ReferenceArea reference)
        {
            var mapped = referencedSheet == sheet ? Map(reference) : null;
            return TransformedSymbol.ToText(context.Formula, range,
                mapped is { } area ? "'" + sheet.Replace("'", "''") + "'!" + area.GetDisplayStringA1() : "#REF!");
        }
        public new TransformedSymbol Reference3D(ModContext context, SymbolRange range, string first, string lastSheet, ReferenceArea reference) =>
            first == sheet && lastSheet == sheet ? SheetReference(context, range, sheet, reference)
                : TransformedSymbol.ToText(context.Formula, range, "#REF!");
    }
}
