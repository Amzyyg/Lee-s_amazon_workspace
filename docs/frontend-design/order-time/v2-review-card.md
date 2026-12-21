# Review card: order-time v2 mockup — interaction & copy (Carbon, 2026-12-12)

Review `docs/frontend-design/order-time/v2-mockup.html` against its brief `docs/frontend-design/order-time/v2-card.md` (read both; `v2-notes.md` for Neon's open questions). Read-only except the output file below.

Check, with concrete line numbers:
1. Every item 1–9 of the brief is present and actually reachable by clicking (not just drawn); every 演示用 state renders.
2. Interaction problems: confusing control order, dead or misleading controls, states that contradict each other (e.g. 分站对比 with one site, 变化 view without comparison, 日均单 in merged multi-site), drawer/tooltip overlap, unreadable at 1440 px.
3. Business-copy problems: anything that implies "raise/lower bids" instead of "值得测试的时段"; wrong time-zone/Beijing-time/DST wording; denominators that do not match the brief (one shared denominator; 日均单 = cell ÷ count of that weekday after exclusions); unclear Chinese labels.
4. Colour: no green anywhere; blue sequential scale; blue/orange only for change.
5. Give your answer to Neon's 4 open questions (one line each).

Output: write `docs/frontend-design/order-time/v2-review.md`, max 25 lines, issues sorted 严重/中/低 with line numbers, then the 4 answers. Reply ≤10 lines in English.
