using ClosedXML.Excel;
using Yfn.Workbench.Api.Modules;
using static Yfn.Workbench.Api.Modules.SalesPersonnel;

namespace Yfn.Workbench.Checks;

public static class SalesPersonnelChecks
{
    public static void Run(Action<bool, string> assert)
    {
        var clock = System.Diagnostics.Stopwatch.StartNew();
        Console.WriteLine("sales-personnel: parsing real reference");
        var reference = Path.Combine(Directory.GetCurrentDirectory(), "参考", "AD运营划分-9月.xlsx");
        var book = SalesPersonnelWorkbook.Read(File.ReadAllBytes(reference), Path.GetFileName(reference), "旭球三组");
        Console.WriteLine($"sales-personnel: parsed {book.Rows.Length} retained rows in {clock.Elapsed.TotalSeconds:F1}s");
        assert(book.TotalRows == 2377 && book.Columns.Length == 15 && book.MissingFields.Length == 0 && book.Errors.Length == 0,
            "Real reference sheet parsed with all columns");
        assert(book.Mapping["sequence"] == 2 && book.Mapping["sku"] == 3 && book.Mapping["operatorName"] == 13,
            "Actual headers override inaccurate letter description");
        assert(book.Rows.Length > 0 && book.Rows.All(x => x.OperatorGroup == "旭球三组") && book.Rows.Length + book.FilteredRows == book.TotalRows,
            "Only selected group retained without losing original file");
        assert(book.Rows.All(x => MonthText(x.Month) == "2026-09") && book.Rows.All(x => x.Cells.Length == 15),
            "Excel dates define month and all cell values retained");
        assert(book.DiscoveredOperators.Length > book.Rows.Select(x => x.OperatorName).Distinct().Count(),
            "Operator candidates discovered across whole sheet, not just target group");
        var duplicateHeaders = new[] { new SpColumn(1, "日期"), new SpColumn(2, "运营"), new SpColumn(3, "运营") };
        assert(!SalesPersonnelWorkbook.DetectMapping(duplicateHeaders).ContainsKey("operatorName"), "Ambiguous headers require mapping");

        var a = book.Rows[0] with { RowId = "a", ImportId = "test", Sku = "SKU1", Asin = "ASIN1", Shop = "Shop1", Site = "DE", OperatorName = "A" };
        var b = a with { RowId = "b", Site = "FR", OperatorName = "B" };
        var c = a with { RowId = "c", Sku = "SKU2", Asin = "ASIN2", OperatorName = "A" };
        var previous = a with { Month = a.Month.AddMonths(-1), OperatorName = "Previous" };
        var views = Views([a, b, c], [previous, previous with { Shop = "OtherShop", OperatorName = "Wrong" }]);
        assert(views.Single(x => x.RowId == "a") is { PreviousStatus: "matched", PreviousOperator: "Previous" } &&
               views.Single(x => x.RowId == "b").PreviousStatus == "missing", "Previous match is exact and site/shop isolated");
        assert(views.Where(x => x.RowId != "c").All(x => x.SkuConflict && x.AsinConflict) && !views.Single(x => x.RowId == "c").SkuConflict,
            "Both SKU/ASIN conflicts use full month and retain site rows");
        assert(Views([a], [previous, previous with { OperatorName = "Other" }])[0] is { PreviousStatus: "conflict", PreviousOperator: null },
            "Conflicting prior operators never chosen arbitrarily");
        assert(Views([a], [previous with { Month = previous.Month.AddMonths(-1) }])[0].PreviousStatus == "missing",
            "Missing calendar month never falls back to older month");
        var selected = SelectRows([a, b, c], ["b"], a.Month, a.OperatorGroup);
        var assigned = SalesPersonnelStore.AssignOperator(selected.Single(), "C", book.Mapping);
        assert(assigned.Site == "FR" && assigned.OperatorName == "C" && assigned.Cells[12] == "C" && a.OperatorName == "A" &&
               assigned.Cells.Where((_, i) => i != 12).SequenceEqual(b.Cells.Where((_, i) => i != 12)), "Exact selected site changes only operator cell");
        bool Refuses(Action action, string code)
        {
            try { action(); return false; } catch (SalesPersonnelException ex) { return ex.Code == code; }
        }
        assert(Refuses(() => SelectRows([a, b], ["a", "missing"], a.Month, a.OperatorGroup), "rowScopeMismatch"),
            "Entire batch rejected if one row is outside scope");
        var settings = new SpSettings("3", a.OperatorGroup, ["A", "B"], ["A"], ["B"]);
        assert(Refuses(() => SelectedOperator("B", settings), "operatorNotSelected") && Refuses(() => Revision("2", settings), "staleRevision"),
            "Only selected operators and latest revisions accepted");

        var realRows = book.Rows.Select((r, i) => r with { RowId = "r" + i, ImportId = "test" }).ToArray();
        var edited = SalesPersonnelStore.AssignOperator(realRows[0], "CHECK_ONLY", book.Mapping);
        var manualCells = realRows[^1].Cells.ToArray();
        manualCells[book.Mapping["sku"] - 1] = "CHECK_NEW_SKU";
        var manual = FromCells("manual", "test", null, manualCells, book.Mapping);
        var exportedRows = new[] { edited }.Concat(realRows.Skip(2)).Append(manual).ToArray();
        var template = new SpImport("test", book.FileName, book.Bytes, book.SheetName, book.HeaderRow, book.Columns, book.Mapping, a.OperatorGroup);
        Console.WriteLine($"sales-personnel: exporting real reference at {clock.Elapsed.TotalSeconds:F1}s");
        var exported = SalesPersonnelWorkbook.Export(template, exportedRows);
        Console.WriteLine($"sales-personnel: export ready at {clock.Elapsed.TotalSeconds:F1}s");
        using var original = new XLWorkbook(new MemoryStream(book.Bytes));
        using var output = new XLWorkbook(new MemoryStream(exported));
        var sheet = output.Worksheet(book.SheetName);
        var scratch = Environment.GetEnvironmentVariable("PI_SCRATCH_DIR") ?? throw new InvalidOperationException("Scratch directory required");
        var directory = Path.Combine(scratch, "sales-personnel-backend");
        Directory.CreateDirectory(directory);
        File.WriteAllBytes(Path.Combine(directory, "reference-roundtrip-check.xlsx"), exported);
        Console.WriteLine($"sales-personnel: output sheets={output.Worksheets.Count} rows={sheet.LastRowUsed()!.RowNumber()} cols={sheet.LastColumnUsed()!.ColumnNumber()} expectedRows={exportedRows.Length + book.HeaderRow}");
        assert(output.Worksheets.Count == 1 && sheet.LastRowUsed()!.RowNumber() == exportedRows.Length + book.HeaderRow &&
               sheet.LastColumnUsed()!.ColumnNumber() == 15, "Export contains exactly retained and added rows, no hidden foreign groups");
        assert(Enumerable.Range(1, 15).All(i => SalesPersonnelWorkbook.CellText(sheet.Cell(1, i)) == book.Columns[i - 1].Name),
            "Export preserves all original headers and column order");
        assert(Enumerable.Range(0, exportedRows.Length).All(i => Enumerable.Range(1, 15).All(col =>
                SalesPersonnelWorkbook.CellText(sheet.Cell(book.HeaderRow + 1 + i, col)) == exportedRows[i].Cells[col - 1])),
            "Reference export roundtrip preserves every saved cell, including edited/deleted/added data");
        var originalSheet = original.Worksheet(book.SheetName);
        assert(sheet.Column(1).Width == originalSheet.Column(1).Width &&
               sheet.Cell(2, 1).Style.Equals(originalSheet.Cell(realRows[0].SourceRow!.Value, 1).Style),
            "Reference column width and source cell style preserved");
        assert(sheet.Cell(2, 5).HasFormula && sheet.Cell(2, 5).FormulaR1C1 == originalSheet.Cell(realRows[0].SourceRow!.Value, 5).FormulaR1C1,
            "Unchanged formula and its relative references preserved");
        assert(SalesPersonnelWorkbook.Read(exported, "checked.xlsx", "旭球三组").Rows.Length == exportedRows.Length,
            "Export can be re-imported with original mapping");
        Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(new { referenceRows = book.TotalRows, retainedRows = book.Rows.Length,
            filteredRows = book.FilteredRows, discoveredOperators = book.DiscoveredOperators.Length, months = book.Rows.Select(r => MonthText(r.Month)).Distinct(),
            exportRows = exportedRows.Length, originalFileModified = false }));
    }
}
