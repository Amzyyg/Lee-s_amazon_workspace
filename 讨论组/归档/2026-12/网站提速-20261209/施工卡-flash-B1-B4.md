# Work card: speed phase A — batches B1a–B1f, then B4 (Flash)

Mode: work, level medium. The construction plan is `讨论组/网站提速-20261209/sol-施工图.md`. Do ONLY checklist items 1–6 (B1a–B1f) and item 14 (B4), in that order. Items 7–13 are NOT yours (another writer is editing i18n / shell files).

Editable files: exactly the paths named in items 1–6 and 14 (plus the new file `src/views/operations/keywordMonitoring/rankExportRange.ts`). Nothing else. Do not touch `src/i18n/*`, `src/styles/*`, `src/components/shell/*`.

Rules: behaviour, options, Chinese text and rejection handling of every confirmation stay identical. No business logic changes.

Before B1a, record the baseline first-paint preload bytes (method in the plan's "Check and stop", last bullets) from the CURRENT `frontend/dist/index.html` after one `npm run build`; after B1f record it again. Write both numbers (JS/CSS subtotals) to `tmp/网站提速测量-20261209/preload-bytes.md`.

Checks: exactly the commands listed in the plan's "Check and stop" for B1a–e, B1f and B4. Stop at the first failing check and report.

Reply format per subagent-rules work section; also give the before/after preload bytes.
