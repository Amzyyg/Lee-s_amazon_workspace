# sales-personnel-contract 原文存档（2026-12-18 整理前全文）
日常不读，仅供追溯。现行版本见 [../sales-personnel-contract.md](../sales-personnel-contract.md)。

# Sales personnel allocation — implementation contract

Status: migration 0033 applied once; local and server API/UI enabled. Joint server release `fix-20261105T152135Z` went live 2026-11-05 23:23 +08 at `/sales-personnel`; current local API PID21348. Server settings/months/rows and read-only XLSX preview passed (2,377 total / 492 retained / 1,885 filtered), settings unchanged, no import commit. Joint acceptance: 45 server checks and 13 production-parser responses passed. Database/Redis/server-preview credentials rotated; website login unchanged; Qinglong application rotation remains blocked by unconfirmed admin capability. See `tmp/joint-release-20261105/` and `docs/HANDOFF.md`. Real CRUD/export download and browser/Excel visual acceptance remain unverified; source-phase restrictions below are historical, not the latest deployment authorization.

## Confirmed scope

Independent finance spreadsheet allocation module. Parent implements backend; Claude Sonnet implements frontend. No ERP writes, collectors, AI, browser, Git, private configuration edits, remote commands or unrelated improvements.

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

Necessary checks only: real reference XLSX parsing and export readback; focused backend checks for month matching/conflict/site-specific mutation semantics; focused frontend contract/model tests and one final build. No browser or broad suite. Runtime/SQL remains unverified until migration and activation are separately authorized.

## 本轮交付与使用说明

- 入口：基础资料 → 销售人员，`/sales-personnel`。主代理后端，Claude Sonnet 前端；没有修改 ERP 采集链、业绩目标或其他业务页面。
- 先设置运营组（默认旭球三组），选择 XLSX 上传并预览。参考文件真实表头为 B 列序号、C 列 SKU；自动映射优先于文字中的固定列号，表头变化可调整工作表、表头行和映射后重新预览。
- 已存在月份必须明确选覆盖/追加/取消。覆盖只影响本次上传涉及的月份与当前运营组；其他历史组保留。全部原始文件及列留存，非目标组不进入业务结果。
- 导入后在运营设置中确认新人员并保存多选名单。上月运营按上一自然月、同组、SKU＋ASIN＋店铺＋站点精确匹配，只显示，不自动覆盖。
- 按序号、SKU、ASIN查看；异常按钮和姓名高亮统一使用后端规则。支持整组、组内站点、单行和跨页精确选择，修改运营只能选已保存名单。增删改查、月份删除、全部原列编辑均已接线。
- 导出当前月或多个所选月；单一源文件为 XLSX，多来源为 ZIP，每个文件保持各自模板，不强行拼接不同列结构。仅导出所选数据工作表和当前组所选月份；界面操作列、上月运营列不写入原表。
- 导出以原 OOXML 包为基础重排行，使用现成公式解析器一次映射行引用；保留未编辑单元格的缓存值、公式、样式、列宽与外部链接，批注及其 VML 坐标随行移动/删除。服务器不重算公式、不访问外链。手动写入的 `=` 开头内容作为文字，不执行。
- 文件支持范围：XLSX，20 MiB、256列、50,000数据行；多月一次读取/导出合计最多50,000行。跨行数组/数据表公式目前明确拒绝导出，需先在 Excel 转为值；本次参考表的普通/共享公式通过。未证明所有未来复杂模板、图表/图片锚点或 Excel/WPS 视觉完全一致。
- 编辑提交绑定实际加载的明细版本；过期409、网络超时或数据库写入结果未知时须刷新核对，不自动重放操作。配置与写入均有全局版本锁，修改与审计同事务；`local-preview/server-preview` 不是实名用户。

### 已执行验证

- 后端 Release 编译：0警告0错误；仅 `--only sales-personnel`：**19项通过**，网络0、数据库连接0。
- 真实参考表：2,377行、15列、2026-09；旭球三组492行、过滤1,885行、发现37个运营名。含一次运营修改、一次删除、一次新增的导出回读：492条明细＋表头、15列；全部单元格值、表头顺序、代表性列宽/样式及公式相对引用通过。参考文件未修改。最终单次解析约3秒、导出约1.4秒，不代表线上全范围性能。
- 初版公式删行路径超时；第二版约119秒且样式检查失败；最终原包行投影修正。随后发现原 `M1201` 批注造成回读虚假尾行，已按真实引用移动/删除后通过。失败记录保留，未删除断言或改小验收数据绕过问题。
- Sonnet 前端：最终模块24/24；导航31/31来自初次集成；最终 `npm.cmd run build` 含vue-tsc通过。父代理核对请求/响应形状与三处具体接口偏差后仅续接原代理修正，没有额外审查代理或浏览器。
- 日志/中间文件在本会话scratch的 `sales-personnel-backend/`、`sales-personnel-frontend/`。后端最终 `build-final.log`、`checks-final.log` 与 `reference-roundtrip-check.xlsx`；前端 `test-sp-2.log`、`build-2.log`。

### 源码交付阶段的启用边界（历史，已由下方记录取代）

源码及构建完成不等于功能已上线。`database/migrations/0033_sales_personnel.sql` 仅新增文件，**尚未执行**；新后端未启动或切换，线上版本不包含本功能。尚未验证真实 SQL/权限/事务、HTTP上传与入库、浏览器点击/下载及Excel视觉。实际使用前需另行授权数据库迁移与新版应用启用；本轮无服务器、数据库业务写入、采集、付费、Git、浏览器、私有配置修改。

### 本地实际启用（2026-11-05 18:53 +08）

- 用户单独确认允许现有服务器数据库0033迁移，网页/API仍只在本地。0033已一次提交并只读核对4表/1视图、索引序列、最小权限、真实应用及reader角色读取；默认旭球三组/revision1，导入/明细/日志0，数据库未重启。
- 本机API已切为PID24480，运行 `tmp/ads-global-fix-activation/api-20261105-184857`，依据新deps包含20个公开文件。Vite与现有隧道保持，未发布/重启服务器网页/API，未重新构建或跑套件。
- 入口 **http://127.0.0.1:5174/sales-personnel**。7次本地请求全部成功，5份JSON经前端实际parser；上传预览保留492/2377行、15列、37新运营，预览前后设置一致，未提交导入。当前无业务数据属尚未导入，不是接口失败。
- 本轮只验证真实读取和上传预览；实际入库/修改/删除/导出下载、浏览器和Excel视觉仍未验。服务依赖当前PI后台宿主，不是开机自启服务。
- 分步TXT见 `docs/release/sales-personnel/01…05-*.txt`，结果在 `tmp/sales-personnel-activation/`。本轮私有配置回显安全事件已告知、凭据未轮换，详见最新HANDOFF；不能将功能启用视作安全问题已解决。
