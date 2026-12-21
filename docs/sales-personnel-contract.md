# Sales personnel allocation — implementation contract

历史与整理前全文：[archive/2026-12-sales-personnel-contract.md](archive/2026-12-sales-personnel-contract.md)（日常不读）。

状态：迁移 0033 已执行一次；本地与服务器 API/UI 已启用。服务器联合发布 `fix-20261105T152135Z` 于 2026-11-05 23:23 +08 上线 `/sales-personnel`（入口：基础资料 → 销售人员）。服务器设置/月份/明细与只读 XLSX 预览通过（2,377 总 / 492 保留 / 1,885 过滤），设置未变、未提交导入；联合验收 45 项服务器检查与 13 个生产解析响应通过，证据 `tmp/joint-release-20261105/`。真实 CRUD / 导出下载及浏览器 / Excel 视觉仍未验。数据库/Redis/服务器预览凭据已轮换，网站登录未变；青龙应用凭据轮换因管理员能力未确认仍受阻，见[交接](./HANDOFF.md)。

## Confirmed scope

Independent finance spreadsheet allocation module. No ERP writes, collectors or AI.

The provided XLSX has one worksheet, 2,377 data rows, 15 columns: date=A, sequence=B, SKU=C, ASIN=I, parent ASIN=J, shop=K, site=L, operator=M, operator group=N. Actual header names override the inaccurate positional sequence description. Initial target group is Unicode `\u65ed\u7403\u4e09\u7ec4`.

User confirmed:
- Filter other groups out of the imported business dataset, never erase historical groups. Preserve the original upload as raw evidence.
- Discover operators across the entire uploaded sheet. New names require acknowledgement; only selected names may be assigned manually. Persist selections.
- Existing month import: explicit replace, append or cancel. Replace affects only incoming months within the active group. No automatic replacement.
- Previous month means the immediately preceding calendar month, exact SKU + ASIN + shop + site within the same group. Display evidence only, never overwrite current operator. Missing/conflicting matches are explicit.

## API /api/sales-personnel

All JSON camelCase. Global module revision is a decimal **string**. Every mutation supplies `revision` from the latest response. Stale state returns HTTP409 `{blockCode:"staleRevision",detail,context:{currentRevision}}`. Reload rather than automatically replaying writes. GETs and exports are read-only. Other errors use problem `{title,detail}`; missing migration/configuration returns 503 with clear detail. No current user identity exists; audit actor is `local-preview` or `server-preview`, never a fabricated real user.

### Settings

GET `/settings` -> `{revision,targetGroup,knownOperators:string[],selectedOperators:string[],pendingOperators:string[]}`.
PUT `/settings` body `{revision,targetGroup,selectedOperators:string[],acknowledgedOperators:string[]}` -> same payload. Acknowledgement removes only named pending entries, selecting a pending entry also acknowledges it. Known names originate from committed uploads; not arbitrary text. Changing group only changes subsequent processing/view scope.

### Import: XLSX only (20 MiB, 50,000 data rows, 256 columns)

POST `/imports/preview`, multipart: `file`, optional `sheetName`, `headerRow` (1-based, default 1), `mapping` (JSON object; 1-based column indices).
Response:
```
{
 revision,targetGroup,fileName,sheets:string[],sheetName,headerRow,
 columns:[{index:number,name:string}],
 mapping:{date?:number,sequence?:number,sku?:number,asin?:number,parentAsin?:number,shop?:number,site?:number,operatorName?:number,operatorGroup?:number},
 missingFields:string[], totalRows:number, retainedRows:number, filteredRows:number,
 months:[{month:"YYYY-MM",incomingRows:number,existingRows:number}],
 discoveredOperators:string[],newOperators:string[],
 sampleRows:[{sourceRow:number,month,sequence,sku,asin,parentAsin,shop,site,operatorName,operatorGroup}],
 errors:string[]
}
```
`parentAsin` is optional, all other mappings required. Mapping UI allows explicit adjustment and re-preview when headers change. Missing/ambiguous headers are not silently assigned by position. Invalid target-group dates produce errors and block commit. No data is persisted by preview. Preview does not modify settings or create candidates. Changing file/sheet/header/mapping invalidates the current preview.

POST `/imports`, same multipart + `revision` + `mode` (`reject` default, `replace`, `append`). All validation reruns before an atomic transaction. Existing months with reject ->409 `duplicateMonths` (context.months). Success `{revision,importId,months:string[],importedRows:number,filteredRows:number,newOperators:string[]}`. File/selected sheet/all original columns retained. Successful import updates known/pending operators (not selected). Re-read settings and months afterwards.

### Browse

GET `/months` -> `{revision,targetGroup,months:[{month,rowCount:number}]}` latest first.
GET `/rows?month=YYYY-MM` -> `{revision,targetGroup,month,previousMonth,rows:Row[],imports:[{importId,fileName,rowCount:number}],totalRows:number}`. Complete selected-month rows, up to 50k (reject over limit, never truncated). Default sorted by numeric sequence then stable source ordering.
```
Row = {rowId,importId,sourceRow:number|null,month,sequence:string,sku,asin,parentAsin,shop,site,operatorName,operatorGroup,
 previousOperator:string|null,previousStatus:"matched"|"missing"|"conflict",previousCandidates:string[],
 skuConflict:boolean,asinConflict:boolean}
```
Strings may be empty. Blank SKU/ASIN do not form artificial groups. Missing prior identity components ->missing. Previous candidates include actual distinct names; conflicting names are never resolved arbitrarily.
Frontend supports sequence / SKU / ASIN grouping (sites remain separate rows), highlighting conflicting operator names and an anomalies toggle (either conflict under sequence mode, corresponding conflict under grouped mode). Grouping is presentational, never merges records. Filters (operator/shop/site/search), local pagination if needed, and exact row selection. Keep whole-group selection and site-specific selection explicit; do not accidentally select only a page when promising a group. Clear selection on month/group change. Previous operator column is display-only; exports keep source columns.

### Mutations and row maintenance

PATCH `/operators` JSON `{revision,month,rowIds:string[],operatorName}` -> `{revision,changedRows:number}`. Row IDs are authoritative; backend checks ALL belong to selected month and active group. Whole SKU/ASIN selection resolves to exact IDs from the full month in frontend. Single-row dropdown and batch selector only selectedOperators. No implicit transfer of later/earlier months.
DELETE `/rows` JSON `{revision,month,rowIds:string[]}` -> `{revision,deletedRows:number}`. Explicit confirmation.
DELETE `/months/{month}?revision=...` -> `{revision,deletedRows:number}`. Deletes active-group business rows only, preserves original upload/audit and other months/groups. Explicit confirmation.
GET `/rows/{rowId}` -> `{revision,row:Row,columns:[{index,name}],mapping,cells:string[]}`. cells array is zero-based in original column order; mapping indices remain 1-based.
PUT `/rows/{rowId}` JSON `{revision,cells:string[]}` -> `{revision,rowId,month}`. Edits all original column values. Date determines month. Active group required, changed operator must be selected. Existing formula cells that are not edited remain formulas; manual text is not executed as a formula.
POST `/rows` JSON `{revision,templateImportId,cells:string[]}` -> `{revision,rowId,month}`. Add using an existing import's columns/styles/mapping. Active group required, operator must be selected. Frontend can use a selected existing row as the template (GET detail), clear/edit its values and submit; never insert automatically. Manual row creation requires at least one import template.

### Export

GET `/export?months=YYYY-MM,YYYY-MM&revision=...` -> binary attachment. One source import => XLSX; multiple source imports => ZIP of XLSX files, each retains its own source columns/header/style rather than combining incompatible templates. Export only selected active-group rows and selected months, in original order, applying saved edits and including manually added rows. Export selected data worksheet, not unrelated worksheets. No interface-only columns added. Preserve unedited cell values/types/formulas and column order/styles as supported by XLSX library. No formulas recalculated on server. Use filename from Content-Disposition. UI provides one-month default and explicit multi-month selection, loading/failure state and download. No auto export on saving. Scope cannot change during pending mutation/export.

## Persistence and acceptance

New migration 0033 only: raw upload bytes/metadata, core allocation rows including all cell values, ops settings/audit, mart row read projection. Reuse OperationsConfig connection for this explicitly user-authored module, never broaden ERP reader writes. Global revision lock serializes module mutations; audit and mutation commit together. No database schema created at API startup.

## 补充说明（现行）

- 导出以原 OOXML 包为基础重排行，使用现成公式解析器一次映射行引用；保留未编辑单元格的缓存值、公式、样式、列宽与外部链接，批注及其 VML 坐标随行移动/删除。服务器不重算公式、不访问外链。手动写入的 `=` 开头内容作为文字，不执行。
- 文件支持范围：XLSX，20 MiB、256列、50,000数据行；多月一次读取/导出合计最多50,000行。跨行数组/数据表公式目前明确拒绝导出，需先在 Excel 转为值；本次参考表的普通/共享公式通过。未证明所有未来复杂模板、图表/图片锚点或 Excel/WPS 视觉完全一致。
- 编辑提交绑定实际加载的明细版本；过期409、网络超时或数据库写入结果未知时须刷新核对，不自动重放操作。配置与写入均有全局版本锁，修改与审计同事务；`local-preview/server-preview` 不是实名用户。
- 必要检查：真实参考 XLSX 解析与导出回读；后端离线检查可用 `--only sales-personnel` 只跑本模块；前端契约/模型测试及一次构建。逐次验证与失败记录见归档。
