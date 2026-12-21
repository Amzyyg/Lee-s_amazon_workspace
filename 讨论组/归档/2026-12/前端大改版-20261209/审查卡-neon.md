# Review card: Neon reviews Carbon's chosen design (carbon-C)

Mode: review (read-only). Only write `讨论组/前端大改版-20261209/neon-审-carbon-C.md`.

The user picked `讨论组/前端大改版-20261209/carbon-C.html` (方案说明: `carbon-方案.md` section "方案 C") as the style for a full-site redesign of `frontend/` (Vue 3 + Element Plus + ECharts, ~430 .vue files, tokens in `frontend/src/styles/tokens.css`).

Review ONLY interaction and copy (交互和文案) plus implementability, not taste. Output ≤30 lines, Chinese, a numbered problem list, each: 位置 / 问题 / 建议 (one line). Cover at least:
1. Contrast/legibility of numbers, muted text, disabled states, focus rings on the dim palette (rough WCAG check of the hex values).
2. 58px icon+2-char dock: can all ~33 entries (see `frontend/src/config/navigation.ts`) get unambiguous 2-char labels? List a proposed 2-char label for each group/entry that is hard.
3. Heat-matrix colors: readable for color-blind users? Any need for a sign/arrow besides color?
4. Overlay states (select / date range / dialog): anything Element Plus cannot do with CSS variables alone.
5. Anything in the mockup that implies showing stale/previous data first (forbidden by the user).
Time limit 20 minutes.
