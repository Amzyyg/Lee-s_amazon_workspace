# Overview anomalies refinement (2026-10-31)

Status: implemented and ENABLED on2026-10-31 17:51 +08, API PID16116, Vite/tunnel unchanged. EU output restored with remaining genuine partial coverage. Detailed evidence and limits below.

## User requests

- Compact header: combine Turnover / Net profit / Advertising tabs, data endDate, read-only refresh, region/rule/ASIN filters in the page top area. No repeated large date/context bands. Responsive wrapping allowed; preserve query state, explicit ASIN submit and stale-request isolation.
- No technical campaign IDs or source_account text in visible rows (including fallback titles). Keep technical identity internally for keys/filtering. Campaign show shop and site labels instead of numeric marketplace IDs. Read labels via exact account+market mapping, not display-name joins.
- Window cells show only 7 days /14 days. Full dates remain once in compact top context/help/title, not repeated per row.
- Daily units colors: zero always red; first nonzero neutral; subsequent known nonzero greater than previous calendar day's known units green, lower orange, equal neutral. Missing current or previous remains unknown/neutral, never compare across a missing day. Example 3,0,2,4,1,0,0 => neutral,red,green,green,orange,red,red. Preserve decimal strings and accessible description; no backend business threshold recalculation in frontend.
- Four-day no-sales alert should not show irrelevant older missing dates in its evidence cell. Preserve original 3/7/14 demand weights for 90/15-day stock rules; do not silently substitute 3/7 only. Separate triggered-rule evidence from inability to compute other stock rules.
- EU unavailable needs actual data diagnosis/fix, not suppression of warnings or fabricated rows/zero values. Do not change inventory multiplication/account boundaries/currencies.

## Confirmed evidence

Current real API B0FQBLVFFN: available36; daily10-24..10-30 =1,1,0,0,0,0,0; zeroSalesDays5; only ruleCodes noSales4d; weightedDailyUnits/sellableDays null; coverage partial/missing10-17,10-18. Thus matched noSales4d is proven, older dates affect ONLY weighted stock-days computation.
Current EU latest-day sales POST (`/api/sales/salesAnalysis/query`, source salesAnalysis, dimension fixed asin,10-30) has total280; sample market49/B0HF4WY17J units14 EUR; market76 sameASIN units1 PLN; market52/B0FGMZ9XXP units8 EUR. First page200, not exhaustive history. Shops20 exact account+market/warehouse mappings. Market49 = store AZ01EU, countryDE/name Germany; include real shop/site labels, no guessed identity.
Current anomaly EU has0 results,554/554 unassessable. Current expected cohort blindly includes all listing marketplaces for an ASIN. Need inspect complete publication semantics before changing absent row handling.
PowerShell POST once returned401; Node fetch with JSON and Origin header to existing Vite proxy returned200. No key read/printed. A raw072 preview of2 pages was historical seller_sku8-24, NOT evidence of current asin publication.

## Additive backend DTO changes agreed for frontend parallel work

`campaign` adds nullable `shopName`, `siteCode`, `siteName`, `marketName`, looked up by exact sourceAccount+marketId in mart.shops. Existing fields stay unchanged. Frontend accepts absent additive fields from old runtime as null and displays 'shop/site unavailable', not raw IDs. Campaign name fallback is a localized unnamed label, not numeric ID.

Each row adds optional `ruleCoverage: { ruleCode:string; state:'complete'|'partial'|'unavailable'; missingDates:string[]; reasonCodes:string[] }[]` for triggered rules. Existing row.coverage remains broader metrics/evaluation evidence. noSales4d triggered proof covers latest4 known zero days (sufficient proof); stock rules use their14-day required units. UI shows proof for matched rules, and a short separate 'stock days unavailable' hint if weighted demand unavailable. Older dates of untriggered rules stay in expandable full evidence/help, not as apparent contradiction of confirmed noSales alert. Old runtime fallback can derive noSales4d proof only if explicit latest4 dated dailySales units=0 and available>10; never infer zero from null. Otherwise use existing row.coverage honestly.

## EU backend investigation boundary

Backend owner may create bounded read-only diagnostic runner under scratch; parent executes it with current config in-process, no secrets sent to subagent. Read marts first and exact stored raw publication only via permitted data-browser function if needed. No DB writes/migration/collection or source-filter exclusions to fake completeness. Parent owns any decision to change absent-record semantics based on actual evidence. Exact finding and proposed correction must be reported, not guessed.

## UI presentation

Keep partial/incomplete state and concise localized reason/count visible; move verbose English backend notes/full dates/formulas into collapsed details rather than a large always-open warning block. Do not present unknown results as healthy. Keep table headers visible even for empty EU state; genuine no-evidence can remain empty with honest explanation, not synthetic anomaly rows. Existing sticky headers/table max-height remain.

## Roles and verification

Frontend owner edits only frontend anomalies feature/API/types/i18n and focused tests; no shared global shell redesign. Backend owner edits only anomaly backend/tests and scratch diagnostic scripts. Parent owns docs and operational checks. Fresh designated agents, English communication, no Git/dependencies/credentials/browser for delegates. Parent browser allowed only read-only presentation. No runtime switch or DB migration included automatically in this implementation brief.

Build/test only relevant: frontend build + anomalies; backend build+overview-anomalies if changed. Parent one scoped acceptance, exact evidence and actual parser test. Preserve unrelated changes including recent global tabs/sticky tables and parallel Hermes documentation.

## Confirmed EU root cause and approved correction

- User separately authorized activation and one controlled server-side raw-batch READ ONLY diagnosis after reader dataset_preview timed out (SQLSTATE57014). Direct query targeted current batch460872/day10-30;8 pages7x100+49 each total749, no market/ASIN filter in request. Selected-shop raw333=mart333, EXCEPT ALL account-targeted market/ASIN/SKU/MSKU/units differences0. Evidence scratch/anomaly-refinement/direct-proof.json. No DB writes/permission changes or collection.
- Source072 is a complete unfiltered daily report, not a Cartesian listing-market grid. Some ASINs have real rows at7 markets but none at other listing markets. Requiring a row at every listing market nulls every EU day although report rows and physical inventory exist.
- New daily assembly may SUM actual same-account/region/ASIN report rows when the exact unfiltered asin/YUAN publication is complete and projected-row count equals actual unfiltered mart batch facts. Require unique day/account scope and known publication; unknown warnings/restrictive scope/conflicts/count mismatch fail the gate. Existing known outside-selected-markets warning is grounded by this raw parity; missing currency remains a monetary gap.
- At least one REAL regional ASIN row per day remains required: a wholly absent ASIN day is NOT zero-filled. No synthetic per-market records, no partial-row money replacement, no inventory multiplication. With no trusted publication gate retain conservative old behavior. ASIN filters cannot alter gate/fact counts or numeric results.
- This supersedes the assumption that every listing marketplace must independently have a072 ASIN row, not the original thresholds, weights, regional currency or missing-whole-day policy.

## Delivery and activation

- UI compact toolbar, hidden technical IDs/account, shop/site labels,7/14-day text, daily colours and independent triggered-rule proof implemented. First-calendar-day colour corrected in one fresh Sonnet fix; frontend75 checks/build passed, sticky35passed. Backend176checks/Release0warnings0errors; parent parser samples passed.
- Raw reader preview failed with57014; one explicitly authorized direct current-batch read confirmed8pages749raw/333selected/333mart with0identity-unit differences. No migration/permission change/collection. Gate-based region aggregation preserves whole-ASIN-day absence and amount nulls.
- API switched from25004 to16116 at `tmp/anomaly-refinement-activation/deploy-20261031-174633/api`. First switch stopped old API but did not start new (no process/log, cause unproved); after independent absence check start-only succeeded. Persistent task8f432ce1-6fad-4754-8edf-df53499e0633, no autostart. Runtime only PID/timestamp updated/readback, Vite17388/tunnel2876unchanged.
- LiveEU turnover48/profit138/ads270, all200/partial; four real responses parsed by production frontend. B0FQBLVFFN stock36/five zero days has complete noSales4d proof despite missing earlier14day inputs. EU sampleB0F3D8Z6ZB stock156/units3d1,7d2,14d3 ->weighted0.292857…/days532.682926… independently matched via existing sales API.
- Browser actual labels AZ01EU·Germany(DE), no campaignId/account text, windows7/14days only, collapsed notes; sample390/1440 no overflow, red zeros and neutral equal first days, older gaps collapsed. Not full historical completeness or all-row original-source audit. Genuine missing dates remain partial.
- Receipts `tmp/anomaly-refinement-activation/{prepared,verified,integration-verified,activated}.json`; commands refine01–07 (05b recovery). User flagged excessive duration; diagnostics/delegations were overlong. Stop expanding checks once scoped acceptance passes.

## Follow-up: ad click gates, compact tables and ASIN thumbnails

- Confirmed user change: lowCvr requires clicks>20 AND CVR<2%; new zeroOrderWatch requires10<clicks<20 AND adOrders=0 (label零单观察). Exact10/20 excluded; existing>30zero-order/CPA/TACOS unchanged. Both7/14windows apply. Source/region/date rules unchanged.
- Campaign additive products:[{asin,imageUrl,title}] maps one-to-one to same-window campaign.asins; exact account+market+ASIN Listing evidence only, null image if unavailable. Old runtime frontends accept missing products; no extra collection or client cross-account joins.
- All anomaly tables get balanced compact widths, smaller cell/image density, readable full numeric values, existing sticky headers/pinned columns preserved. Regional ASIN images remain; campaign ASIN rows gain thumbnails and failure placeholder.
- User authorized activation after focused checks. No new data diagnostics/migration/dependencies; backend/frontend assigned disjoint fresh-agent tasks. Delivery pending this increment.
- Follow-up DELIVERED18:20: lowCvr77rows,zeroOrderWatch33rows verified against real operands;109products with matched image URLs, parser preserved products. Backend209checks/frontend77+build passed. Browser four-table density/sticky/numeric-overflow checks passed,watch31images loaded. API21400 from12-file `tmp/anomaly-ads-density/deploy-20261031-181609/api`, old16116 stopped in separate foreground step then persistent hostb1c4e28a-9f6e-4ab1-8912-f3e0660ebd98 started once. No migration/collection/credentials change; partial coverage remains. Frontend temporary artifacts moved from mistaken project scratch/ to session scratch. No remaining implementation blocker.
