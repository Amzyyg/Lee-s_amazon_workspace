using System.Data;
using System.Globalization;
using System.Text.Json;
using Npgsql;
using NpgsqlTypes;
using static Yfn.Workbench.Api.Modules.SalesPersonnel;

namespace Yfn.Workbench.Api.Modules;

public sealed record SpUpload(byte[] Bytes, string FileName, string? SheetName, int HeaderRow,
    Dictionary<string, int>? Mapping);

public sealed partial class SalesPersonnelStore(OperationsStore operations)
{
    private sealed record Session(NpgsqlConnection Connection, NpgsqlTransaction Transaction, SpSettings Settings,
        CancellationToken Ct)
    {
        public string NextRevision => Next(Settings.Revision);
        public NpgsqlCommand Command(string sql, params (string Name, object Value)[] parameters)
        {
            var command = new NpgsqlCommand(sql, Connection, Transaction);
            foreach (var (name, value) in parameters) command.Parameters.AddWithValue(name, value);
            return command;
        }
    }
    private sealed record Change(object Result, object? Before, object? After);

    private async Task<T> Read<T>(Func<Session, Task<T>> action, CancellationToken ct)
    {
        await using var connection = await operations.OpenAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        await using (var readOnly = new NpgsqlCommand("SET TRANSACTION READ ONLY", connection, transaction))
            await readOnly.ExecuteNonQueryAsync(ct);
        var settings = await Settings(connection, transaction, false, ct);
        var result = await action(new(connection, transaction, settings, ct));
        await transaction.CommitAsync(ct);
        return result;
    }

    private async Task<object> Write(string? revision, string actor, string action, Func<Session, Task<Change>> change,
        CancellationToken ct)
    {
        await using var connection = await operations.OpenAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        var settings = await Settings(connection, transaction, true, ct);
        Revision(revision, settings);
        var session = new Session(connection, transaction, settings, ct);
        var result = await change(session);
        await using (var bump = session.Command("UPDATE ops.sales_personnel_settings SET revision=revision+1 WHERE singleton"))
            await bump.ExecuteNonQueryAsync(ct);
        await using (var audit = session.Command("INSERT INTO ops.sales_personnel_audit(revision,actor,action,before_data,after_data) " +
                   "VALUES(@revision,@actor,@action,CAST(@before AS jsonb),CAST(@after AS jsonb))",
                   ("revision", long.Parse(session.NextRevision, CultureInfo.InvariantCulture)), ("actor", actor), ("action", action),
                   ("before", JsonSerializer.Serialize(result.Before, Json)), ("after", JsonSerializer.Serialize(result.After, Json))))
            await audit.ExecuteNonQueryAsync(ct);
        await transaction.CommitAsync(ct);
        return result.Result;
    }

    private static async Task<SpSettings> Settings(NpgsqlConnection connection, NpgsqlTransaction transaction,
        bool locked, CancellationToken ct)
    {
        await using var command = new NpgsqlCommand("SELECT revision,target_group,known_operators,selected_operators,pending_operators " +
            "FROM ops.sales_personnel_settings WHERE singleton" + (locked ? " FOR UPDATE" : ""), connection, transaction);
        await using var reader = await command.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct)) throw new SalesPersonnelException(503, "moduleNotReady", "运营管理配置缺失，请核对 0033 迁移。");
        return new(reader.GetInt64(0).ToString(CultureInfo.InvariantCulture), reader.GetString(1),
            reader.GetFieldValue<string[]>(2), reader.GetFieldValue<string[]>(3), reader.GetFieldValue<string[]>(4));
    }

    public Task<SpSettings> SettingsAsync(CancellationToken ct) => Read(s => Task.FromResult(s.Settings), ct);

    private static async Task<Dictionary<DateOnly, int>> MonthCounts(Session s)
    {
        await using var command = s.Command("SELECT month,count(*)::int FROM mart.sales_personnel_row " +
            "WHERE operator_group=@group GROUP BY month ORDER BY month DESC", ("group", s.Settings.TargetGroup));
        await using var reader = await command.ExecuteReaderAsync(s.Ct);
        var result = new Dictionary<DateOnly, int>();
        while (await reader.ReadAsync(s.Ct)) result.Add(reader.GetFieldValue<DateOnly>(0), reader.GetInt32(1));
        return result;
    }

    public Task<object> MonthsAsync(CancellationToken ct) => Read<object>(async s =>
    {
        var counts = await MonthCounts(s);
        return new { s.Settings.Revision, s.Settings.TargetGroup,
            months = counts.OrderByDescending(x => x.Key).Select(x => new { month = MonthText(x.Key), rowCount = x.Value }) };
    }, ct);

    private static SpWorkbook Parse(SpUpload upload, string group) => SalesPersonnelWorkbook.Read(upload.Bytes,
        upload.FileName, group, upload.SheetName, upload.HeaderRow, upload.Mapping);

    public Task<object> PreviewAsync(SpUpload upload, CancellationToken ct) => Read<object>(async s =>
    {
        var book = Parse(upload, s.Settings.TargetGroup);
        var counts = await MonthCounts(s);
        return new
        {
            s.Settings.Revision, s.Settings.TargetGroup, book.FileName, book.Sheets, book.SheetName, book.HeaderRow,
            book.Columns, book.Mapping, book.MissingFields, book.TotalRows, retainedRows = book.Rows.Length, book.FilteredRows,
            months = book.Rows.GroupBy(x => x.Month).OrderBy(g => g.Key).Select(g => new
                { month = MonthText(g.Key), incomingRows = g.Count(), existingRows = counts.GetValueOrDefault(g.Key) }),
            book.DiscoveredOperators,
            newOperators = book.DiscoveredOperators.Except(s.Settings.KnownOperators, StringComparer.Ordinal).ToArray(),
            sampleRows = book.Rows.Take(10).Select(r => new { r.SourceRow, month = MonthText(r.Month), r.Sequence,
                r.Sku, r.Asin, r.ParentAsin, r.Shop, r.Site, r.OperatorName, r.OperatorGroup }), book.Errors
        };
    }, ct);

    private const string RowColumns = "row_id,import_id,source_row,month,sequence_value,sort_sequence,sku,asin,parent_asin,shop,site,operator_name,operator_group,cells::text";
    private static async Task<SpRow[]> Rows(Session s, DateOnly[]? months = null, string? rowId = null)
    {
        await using var command = s.Command("SELECT " + RowColumns + " FROM mart.sales_personnel_row WHERE operator_group=@group" +
            (months is null ? "" : " AND month=ANY(@months)") + (rowId is null ? "" : " AND row_id=@id") +
            " ORDER BY sort_sequence NULLS LAST,created_at,row_id LIMIT @limit",
            ("group", s.Settings.TargetGroup), ("limit", MaxRows + 1));
        if (months is not null) command.Parameters.AddWithValue("months", months);
        if (rowId is not null) command.Parameters.AddWithValue("id", rowId);
        await using var reader = await command.ExecuteReaderAsync(s.Ct);
        var rows = new List<SpRow>();
        while (await reader.ReadAsync(s.Ct)) rows.Add(new(reader.GetString(0), reader.GetString(1),
            reader.IsDBNull(2) ? null : reader.GetInt32(2), reader.GetFieldValue<DateOnly>(3), reader.GetString(4),
            reader.IsDBNull(5) ? null : reader.GetDecimal(5), reader.GetString(6), reader.GetString(7), reader.GetString(8),
            reader.GetString(9), reader.GetString(10), reader.GetString(11), reader.GetString(12),
            JsonSerializer.Deserialize<string[]>(reader.GetString(13), Json)!));
        if (rows.Count > MaxRows) throw Bad("tooManyRows", "本次范围超过 50,000 行，请缩小月份范围；未返回截断数据。");
        return rows.ToArray();
    }

    private static async Task<SpImport> ImportFile(Session s, string id, bool withBytes = false)
    {
        await using var command = s.Command("SELECT import_id,file_name," + (withBytes ? "workbook" : "NULL::bytea") +
            ",sheet_name,header_row,columns::text,mapping::text,target_group FROM raw.sales_personnel_import " +
            "WHERE import_id=@id AND target_group=@group", ("id", id), ("group", s.Settings.TargetGroup));
        await using var reader = await command.ExecuteReaderAsync(s.Ct);
        if (!await reader.ReadAsync(s.Ct)) throw new SalesPersonnelException(404, "importNotFound", "当前运营组未找到原始导入文件。");
        return new(reader.GetString(0), reader.GetString(1), withBytes ? reader.GetFieldValue<byte[]>(2) : [],
            reader.GetString(3), reader.GetInt32(4), JsonSerializer.Deserialize<SpColumn[]>(reader.GetString(5), Json)!,
            JsonSerializer.Deserialize<Dictionary<string, int>>(reader.GetString(6), Json)!, reader.GetString(7));
    }

    public Task<object> RowsAsync(string? monthText, CancellationToken ct) => Read<object>(async s =>
    {
        var month = Month(monthText);
        var rows = await Rows(s, [month]);
        var previous = await Rows(s, [month.AddMonths(-1)]);
        var imports = new List<object>();
        foreach (var group in rows.GroupBy(r => r.ImportId))
        {
            var import = await ImportFile(s, group.Key);
            imports.Add(new { import.ImportId, import.FileName, rowCount = group.Count() });
        }
        return new { s.Settings.Revision, s.Settings.TargetGroup, month = MonthText(month),
            previousMonth = MonthText(month.AddMonths(-1)), rows = Views(rows, previous), imports, totalRows = rows.Length };
    }, ct);

    public Task<object> DetailAsync(string rowId, CancellationToken ct) => Read<object>(async s =>
    {
        var row = (await Rows(s, rowId: rowId)).SingleOrDefault()
            ?? throw new SalesPersonnelException(404, "rowNotFound", "当前运营组未找到该明细。");
        var template = await ImportFile(s, row.ImportId);
        var current = await Rows(s, [row.Month]);
        var previous = await Rows(s, [row.Month.AddMonths(-1)]);
        return new { s.Settings.Revision, row = Views(current, previous).Single(x => x.RowId == rowId),
            template.Columns, template.Mapping, row.Cells };
    }, ct);

    public async Task<SpDownload> ExportAsync(string? monthList, string? revision, CancellationToken ct)
    {
        var months = (monthList ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries).Select(Month).Distinct().Order().ToArray();
        if (months.Length == 0) throw Bad("invalidMonth", "请选择导出月份。");
        var files = await Read(async s =>
        {
            Revision(revision, s.Settings);
            var rows = await Rows(s, months);
            var result = new List<(SpImport, SpRow[])>();
            foreach (var group in rows.GroupBy(x => x.ImportId).OrderBy(x => x.Key, StringComparer.Ordinal))
                result.Add((await ImportFile(s, group.Key, true), group.ToArray()));
            return result.ToArray();
        }, ct);
        ct.ThrowIfCancellationRequested();
        return SalesPersonnelWorkbook.Download(files, months.Select(MonthText).ToArray());
    }

    private const string InsertRowSql = "INSERT INTO core.sales_personnel_row(row_id,import_id,source_row,month,sequence_value,sort_sequence," +
        "sku,asin,parent_asin,shop,site,operator_name,operator_group,cells) VALUES(@id,@import,@source,@month,@sequence,@sort," +
        "@sku,@asin,@parent,@shop,@site,@operator,@group,@cells)";
    private const string UpdateRowSql = "UPDATE core.sales_personnel_row SET month=@month,sequence_value=@sequence,sort_sequence=@sort," +
        "sku=@sku,asin=@asin,parent_asin=@parent,shop=@shop,site=@site,operator_name=@operator,operator_group=@group," +
        "cells=@cells,updated_at=now() WHERE row_id=@id";
    private static void RowParameters(NpgsqlParameterCollection p, SpRow r)
    {
        p.AddWithValue("id", r.RowId); p.AddWithValue("import", r.ImportId);
        p.Add("source", NpgsqlDbType.Integer).Value = (object?)r.SourceRow ?? DBNull.Value;
        p.AddWithValue("month", r.Month); p.AddWithValue("sequence", r.Sequence);
        p.Add("sort", NpgsqlDbType.Numeric).Value = (object?)r.SortSequence ?? DBNull.Value;
        p.AddWithValue("sku", r.Sku); p.AddWithValue("asin", r.Asin); p.AddWithValue("parent", r.ParentAsin);
        p.AddWithValue("shop", r.Shop); p.AddWithValue("site", r.Site); p.AddWithValue("operator", r.OperatorName);
        p.AddWithValue("group", r.OperatorGroup);
        p.AddWithValue("cells", NpgsqlDbType.Jsonb, JsonSerializer.Serialize(r.Cells, Json));
    }
    private static async Task SaveRows(Session s, SpRow[] rows, bool insert)
    {
        foreach (var chunk in rows.Chunk(500))
        {
            await using var batch = new NpgsqlBatch(s.Connection, s.Transaction);
            foreach (var row in chunk)
            {
                var command = new NpgsqlBatchCommand(insert ? InsertRowSql : UpdateRowSql);
                RowParameters(command.Parameters, row);
                batch.BatchCommands.Add(command);
            }
            await batch.ExecuteNonQueryAsync(s.Ct);
        }
    }
    private static async Task DeleteRows(Session s, SpRow[] rows)
    {
        await using var command = s.Command("DELETE FROM core.sales_personnel_row WHERE row_id=ANY(@ids) AND operator_group=@group",
            ("ids", rows.Select(x => x.RowId).ToArray()), ("group", s.Settings.TargetGroup));
        await command.ExecuteNonQueryAsync(s.Ct);
    }
}
