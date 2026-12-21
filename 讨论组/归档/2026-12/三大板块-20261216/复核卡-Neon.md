# Neon · Interaction & Copy Review of Carbon's 3 Workbench Re-planning Prototypes

Mode: `review`. Review **ONLY** `讨论组/三大板块-20261216/板块规划方案.html` against this card and `tools/agent/subagent-rules.md` (sections `all` + `review`). Make **NO** edits. No Git, browser, servers, DB, `private/`, or subagents. Report concrete bugs/copy/interaction defects sorted `severe / medium / low` with `file:line` and quoted Chinese text, max 15 lines (or 1 line if clean).

## Checklist to audit across `data-design="a"`, `"b"`, `"c"` (Light & Dark)
1. **Color ban**: Zero residual green, teal, emerald, or mint anywhere (CSS variables, hex/rgb/hsl, inline SVG fills/strokes, positive badges, dark mode). Positive changes must use blue + explicit `↑`/`+`.
2. **Kettu Canvas packaging contract**: Initial `data-design` (`a`/`b`/`c`) and `data-theme` (`light`/`dark`) on `<html>` must NOT be overwritten on startup; hiding `#design-switch` via `html[data-kettu-frame="1"]` or `[hidden]` must leave zero blank gap or broken `100vh` height.
3. **Business & copy accuracy**:
   - Shop (`AZ01`/`AZ12`), sales site (`DE`/`UK`/`FR`), and inventory region (`EU`/`UK`) are never conflated.
   - CNY (`¥`/`万`) vs local currency (`€`/`£`) and ratios (CVR 3–5%, net margin, TACOS) are internally consistent; unassigned/missing (`未分配`/`—`) is distinct from `0`.
   - Operator response time (e.g., 48h action) is clearly distinguished from supply-chain recovery/transit time; `经营 Agent` is only a launcher shortcut, not redesigned; visible `示例数据` marker present.
4. **Interaction & layout**:
   - Every visible tab, perspective toggle (Version B `管理视角 / 运营视角`), rail flyout, row drill-down, EU→shop diagnosis picker (Version C), filter/sort, theme switch, and `Escape` close actually works in inline JS without runtime errors or dead controls.
   - No clipped text, overlapping sticky headers, or whole-page horizontal overflow at `1440×900`, `1280×800`, and `980px`.
