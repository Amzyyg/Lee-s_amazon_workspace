# amz-asin-analysis — windows, coverage and sales/profit arithmetic (Section 6)
上级索引：[amz-asin-analysis-contract.md](amz-asin-analysis-contract.md)（Section 编号对照见索引末尾的子契约表）。

## 6. Windows, coverage, and sales/profit arithmetic

### 6.1 Date windows

| Key | Inclusive dates | Role |
|---|---|---|
| `d` | D | Evaluation day |
| `prev_day` | D-1 | Previous-day comparison |
| `prev_7d` | D-7..D-1 | Clean seven-day baseline, excluding D |
| `prev_14d` | D-14..D-1 | Clean 14-day baseline and breakeven ACOAS basis |
| `same_weekday` | D-7 | Last week's same weekday |
| `same_weekday_4w` | D-7, D-14, D-21, D-28 | Additional weekday average when available; label sample count |
| `recent_7d` | D-6..D | Current seven-day period for the weekly bridge |
| `prior_7d` | D-13..D-7 | Disjoint preceding seven-day period for the weekly bridge |
| `ad_14d` | D-13..D | Display/rank target and search-term 14-day spend |
| `ad_baseline_14d` | D-14..D-1 | Initial own-ASIN CVR baseline |
| `ad_baseline_30d` | D-30..D-1 | Own-ASIN CVR extension when 14-day sample is insufficient |

“近7日 vs 前7日” means `recent_7d` totals versus `prior_7d` totals; it is not an overlapping comparison with `prev_7d`. Every table/bridge labels its dates. Do not shift ad windows silently to another ASIN's or marketplace's latest data date.

### 6.2 Coverage versus zero

When `table_status.coverage.state == 'available'`, use `reporting_coverage` for exact account, market, business date, `interface_code='072'`, normalized `dimension='asin'`, selected current publication/batch, and successful projection. A published row alone without `projected_at` is not projected coverage. Inconsistent projection counts or relevant warnings must not be accepted as complete. Apply this separately to every mapped sibling market before summing regional units; fetch covers all such markets, not only the target. An available empty coverage array does not activate file fallback.

- Covered/projected date with no row for the target ASIN: confirmed zero sales units/orders for that date. Do not extend that absence rule to inventory, promotions, or ad report kinds. Do not invent nullable financial measures from missing fields on an existing row.
- In coverage-available mode, an unprojected date is missing, never zero; if D is unprojected, show one short top note and halt core judgment while retaining independent detail. In file fallback with omitted coverage, the explicit-row rule below determines D eligibility.
- Missing D-1 or D-7: render missing values, never crash or replace them with another date.
- Missing days/fields make dependent aggregates partial or unavailable. A partial observed sum/average may be shown with its actual coverage, but cannot masquerade as a full-window baseline or authorize a definitive action.
- Complete daily averages use all calendar days including confirmed zero-sale days; never divide only by days with ASIN rows.

File-mode exception is explicit and limited: when coverage is unavailable because optional `--coverage` was omitted (`reason='not_provided'`), dates carrying valid scoped 072/asin sales rows count as covered row-bearing dates. No-row dates stay missing/unknown, NEVER confirmed zero; D without a valid row halts core judgment. Rows still must have the fields required for each computed measure. Apply this same row-bearing rule per sibling market when deriving regional demand from file inputs. This fallback does not override an available coverage table, an explicitly failed coverage input, or a live fetch's denied core coverage relation.

### 6.3 Metrics and decomposition

Expose all 13 raw measures in the multi-period detail: `units, orders, sales, actual_sales, net_profit, impressions, clicks, ad_spend, ad_orders, ad_sales, refunds, refund_amount, returns`.

Derived ratios use sums of numerators divided by sums of denominators: units/order, net margin (`net_profit/sales`), ACOAS (`ad_spend/sales`), ACOS (`ad_spend/ad_sales`), pre-discount sales/unit, realized price (`actual_sales/units`), realization ratio (`actual_sales/sales`), refund rate (`refunds/orders`), ad-order share, CTR, CPC, and ad CVR. Zero/nonpositive or missing denominators yield null where a business ratio is undefined.

Show orders versus units/order and ad versus non-ad order difference (`orders-ad_orders`). A negative difference remains visible as an attribution/period mismatch, not clamped to zero or interpreted as negative natural traffic. Explain stock availability, actual listed price snapshots, realized discounts, and applicable observed promotions. Never invent Sessions, Page Views, whole-site CVR, Buy Box, historical price changes, procurement costs, or first-leg cost breakdowns.

### 6.4 Money bridge: complete arithmetic without invented fee categories

Provide BOTH `D vs prev_7d daily average` and `recent_7d totals vs prior_7d totals`, same currency, with no intermediate display rounding. Let U=units, R=actual_sales, N=net_profit, A=ad_spend, F=refund_amount; subscripts 0/1 mean baseline/current on the same daily-average or total basis.

Audited exact display bridge (Chinese labels are fixed):

- `销量变动（按基期实收单价）`: `(U1-U0) * (R0/U0)` — realized-revenue movement, not observed marginal profit.
- `实收均价与折扣变动`: `U1 * (R1/U1 - R0/U0)`, with the zero-unit case below.
- `广告花费变动`: `-(A1-A0)`.
- `退款金额变动`: `-(F1-F0)`.
- `其他费用与结算残差`: `(N1-N0) - volume - price_discount - ad_spend - refunds`.

The five lines reconcile exactly to the actual net-profit change. Net profit already includes advertising and refunds; do not subtract them again from the reported net profit. The residual is a balancing amount, not a separately observed fee, procurement charge, or head-haul estimate. Refunds/realized receipts can reflect different accounting timing; show the arithmetic movement without claiming a proven independent causal deduction. Do not split discounts further without observed data.

When `U0 > 0, U1 == 0, R1 == 0`, retain `Volume = -R0`, set price/discount contribution to 0 with the local note `当日0件无成交单价变动`, and calculate the residual normally; no current unit price is fabricated. If `U0 == 0` or `U1 == 0, R1 != 0`, leave volume/price components null but retain observable `Δactual_sales`, ad-spend/refund effects, and `net_residual = ΔN - Δactual_sales - ad_effect - refund_effect` where inputs exist. Do not claim a complete five-factor reconciliation when its split is undefined. Missing required inputs leave only dependent factors null. Always show a calculable residual, never hide it behind a 20% threshold.

Compute with Decimal and serialize unrounded amounts as exact decimal strings in `facts.json`, not float-rounded JSON numbers. For complete bridges, round the first four displayed factors and `ΔN` to 0.01 using one documented rounding rule; set the displayed residual to rounded `ΔN` minus those four rounded factors. Retain the raw residual and a separate internal `rounding_adjustment` (display residual minus independently rounded raw residual). This assigns only the penny difference to the displayed residual, makes displayed totals equal exactly, and preserves both the raw residual and full precision for audit. Apply the same rule to both formats and both windows.

The researched C# bridge is a separate net-profit-per-unit identity, not this requested five-line bridge. It may be a cross-check, but must not be copied under incompatible field labels or added as extra contribution.
