using System.Text.Json;
using static Yfn.Workbench.Api.Modules.SalesPersonnel;

namespace Yfn.Workbench.Api.Modules;

public sealed partial class SalesPersonnelStore
{
    public Task<object> SaveSettingsAsync(SpSettingsWrite body, string actor, CancellationToken ct) =>
        Write(body.Revision, actor, "settingsSaved", async s =>
        {
            var group = body.TargetGroup?.Trim();
            if (string.IsNullOrEmpty(group) || group.Length > 200 || body.SelectedOperators is null || body.AcknowledgedOperators is null)
                throw Bad("invalidSettings", "请填写运营组并提交运营名单及确认名单。");
            var selected = Names(body.SelectedOperators);
            var acknowledged = Names(body.AcknowledgedOperators.Concat(selected));
            if (selected.Concat(acknowledged).Except(s.Settings.KnownOperators, StringComparer.Ordinal).Any())
                throw Bad("unknownOperator", "运营名称必须来自已导入文件，不能添加未发现的姓名。");
            var after = s.Settings with { Revision = s.NextRevision, TargetGroup = group, SelectedOperators = selected,
                PendingOperators = s.Settings.PendingOperators.Except(acknowledged, StringComparer.Ordinal).ToArray() };
            await using var command = s.Command("UPDATE ops.sales_personnel_settings SET target_group=@group," +
                "selected_operators=@selected,pending_operators=@pending WHERE singleton",
                ("group", group), ("selected", selected), ("pending", after.PendingOperators));
            await command.ExecuteNonQueryAsync(ct);
            return new Change(after, s.Settings, after);
        }, ct);

    public async Task<object> ImportAsync(SpUpload upload, string? revision, string mode, string actor, CancellationToken ct)
    {
        if (mode is not ("reject" or "replace" or "append")) throw Bad("invalidImportMode", "请选择取消、覆盖本次月份或追加。");
        var before = await SettingsAsync(ct);
        Revision(revision, before);
        var book = Parse(upload, before.TargetGroup);
        if (book.MissingFields.Length > 0) throw Bad("missingColumns", "请先完成字段映射：" + string.Join(", ", book.MissingFields));
        if (book.Errors.Length > 0) throw Bad("invalidWorkbookRows", string.Join("\n", book.Errors.Take(20)));
        if (book.Rows.Length == 0) throw Bad("noTargetRows", "当前运营组没有可入库记录。");
        return await Write(revision, actor, "fileImported", async s =>
        {
            var months = book.Rows.Select(x => x.Month).Distinct().Order().ToArray();
            var counts = await MonthCounts(s);
            var duplicates = months.Where(m => counts.GetValueOrDefault(m) > 0).ToArray();
            if (mode == "reject" && duplicates.Length > 0)
                throw new SalesPersonnelException(409, "duplicateMonths", "这些月份已有数据，请明确选择覆盖、追加或取消。",
                    new { months = duplicates.Select(MonthText).ToArray() });
            foreach (var incoming in book.Rows.GroupBy(x => x.Month))
                if (incoming.Count() + (mode == "replace" ? 0 : counts.GetValueOrDefault(incoming.Key)) > MaxRows)
                    throw Bad("tooManyRows", "追加后单月将超过 50,000 行，请先整理当月数据。");
            var removed = new List<SpRow>();
            if (mode == "replace")
                foreach (var month in months)
                {
                    var oldRows = await Rows(s, [month]);
                    removed.AddRange(oldRows);
                    await DeleteRows(s, oldRows);
                }
            var id = "spi_" + Guid.NewGuid().ToString("N");
            await using (var command = s.Command("INSERT INTO raw.sales_personnel_import(import_id,file_name,workbook,sheet_name," +
                    "header_row,columns,mapping,target_group) VALUES(@id,@file,@bytes,@sheet,@header,CAST(@columns AS jsonb),CAST(@mapping AS jsonb),@group)",
                    ("id", id), ("file", book.FileName), ("bytes", book.Bytes), ("sheet", book.SheetName), ("header", book.HeaderRow),
                    ("columns", JsonSerializer.Serialize(book.Columns, Json)), ("mapping", JsonSerializer.Serialize(book.Mapping, Json)),
                    ("group", s.Settings.TargetGroup)))
                await command.ExecuteNonQueryAsync(ct);
            var inserted = book.Rows.Select(x => x with { RowId = "spr_" + Guid.NewGuid().ToString("N"), ImportId = id }).ToArray();
            await SaveRows(s, inserted, true);
            var newNames = book.DiscoveredOperators.Except(s.Settings.KnownOperators, StringComparer.Ordinal).ToArray();
            var known = Names(s.Settings.KnownOperators.Concat(newNames));
            var pending = Names(s.Settings.PendingOperators.Concat(newNames));
            await using (var command = s.Command("UPDATE ops.sales_personnel_settings SET known_operators=@known,pending_operators=@pending WHERE singleton",
                    ("known", known), ("pending", pending))) await command.ExecuteNonQueryAsync(ct);
            var result = new { revision = s.NextRevision, importId = id, months = months.Select(MonthText).ToArray(),
                importedRows = inserted.Length, book.FilteredRows, newOperators = newNames };
            return new Change(result, new { removedRows = removed, settings = s.Settings }, new { import = result, mode, known, pending });
        }, ct);
    }

    public static SpRow AssignOperator(SpRow row, string name, IReadOnlyDictionary<string, int> mapping)
    {
        var cells = row.Cells.ToArray();
        cells[mapping["operatorName"] - 1] = name;
        return row with { OperatorName = name, Cells = cells };
    }

    public Task<object> AssignAsync(SpOperatorsWrite body, string actor, CancellationToken ct) =>
        Write(body.Revision, actor, "operatorsAssigned", async s =>
        {
            SelectedOperator(body.OperatorName, s.Settings);
            var month = Month(body.Month);
            var selected = SelectRows(await Rows(s, [month]), body.RowIds, month, s.Settings.TargetGroup);
            var changed = new List<SpRow>();
            foreach (var group in selected.GroupBy(x => x.ImportId))
            {
                var template = await ImportFile(s, group.Key);
                changed.AddRange(group.Select(row => AssignOperator(row, body.OperatorName!, template.Mapping)));
            }
            await SaveRows(s, changed.ToArray(), false);
            return new Change(new { revision = s.NextRevision, changedRows = changed.Count },
                selected.Select(x => new { x.RowId, x.OperatorName }), changed.Select(x => new { x.RowId, x.OperatorName }));
        }, ct);

    public Task<object> DeleteAsync(SpDeleteWrite body, string actor, CancellationToken ct) =>
        Write(body.Revision, actor, "rowsDeleted", async s =>
        {
            var month = Month(body.Month);
            var selected = SelectRows(await Rows(s, [month]), body.RowIds, month, s.Settings.TargetGroup);
            await DeleteRows(s, selected);
            return new Change(new { revision = s.NextRevision, deletedRows = selected.Length }, selected, null);
        }, ct);

    public Task<object> DeleteMonthAsync(string monthText, string? revision, string actor, CancellationToken ct) =>
        Write(revision, actor, "monthDeleted", async s =>
        {
            var month = Month(monthText);
            var rows = await Rows(s, [month]);
            await DeleteRows(s, rows);
            return new Change(new { revision = s.NextRevision, deletedRows = rows.Length }, rows, new { month = monthText, s.Settings.TargetGroup });
        }, ct);

    public Task<object> SaveRowAsync(string? rowId, SpCellsWrite body, string actor, CancellationToken ct) =>
        Write(body.Revision, actor, rowId is null ? "rowCreated" : "rowEdited", async s =>
        {
            SpRow? old = null;
            if (rowId is not null)
                old = (await Rows(s, rowId: rowId)).SingleOrDefault()
                    ?? throw new SalesPersonnelException(404, "rowNotFound", "当前运营组未找到该记录。");
            var importId = old?.ImportId ?? body.TemplateImportId;
            if (string.IsNullOrWhiteSpace(importId)) throw Bad("templateRequired", "新增记录需要选择已导入表格作为列结构模板。");
            var template = await ImportFile(s, importId);
            if (body.Cells is null || body.Cells.Length != template.Columns.Length || body.Cells.Any(x => x is null || x.Length > 32767))
                throw Bad("invalidCells", "单元格数量必须与原始列一致，每个单元格最多 32,767 字符。");
            var row = FromCells(old?.RowId ?? "spr_" + Guid.NewGuid().ToString("N"), importId,
                old?.SourceRow, body.Cells, template.Mapping);
            if (row.OperatorGroup != s.Settings.TargetGroup) throw Bad("groupMismatch", "不能通过编辑将记录移到其他运营组。");
            if (old is null || old.OperatorName != row.OperatorName) SelectedOperator(row.OperatorName, s.Settings);
            if (old is null || old.Month != row.Month)
            {
                var counts = await MonthCounts(s);
                if (counts.GetValueOrDefault(row.Month) >= MaxRows) throw Bad("tooManyRows", "目标月份已达到 50,000 行上限。");
            }
            await SaveRows(s, [row], old is null);
            return new Change(new { revision = s.NextRevision, row.RowId, month = MonthText(row.Month) }, old, row);
        }, ct);
}
