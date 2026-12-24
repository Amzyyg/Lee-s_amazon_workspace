# R01 · Astra（主会话按回信原文代存，成员未自行落盘）

**Conclusion** — Upgrade the model library, retain the application loop. Preserve login, paid confirmation, two shared slots, streaming, cancellation and interrupted-run recovery. Reconsider full sessions if equivalent tests show lower maintenance and memory costs.
1. Register identity, prompts, tools, settings, input schema and report renderer. Allow custom collection, calculations and evidence validation. Reconsider if a third module requires framework edits.
2. Global defaults with agent overrides. Freeze resolved settings per run, retain credentials server-side, immediately honor revocation. Test mid-run changes.
3. Render both formats from one immutable report. Use escaped templates, sandboxed HTML and restrictive CSP. Reject numeric divergence or executable input.
4. Keep `research/sessions.mjs` and `metrics.mjs`, extract shared controls from `business/server.mjs`, rewrite workspace views. Defer dashboard deletion pending scope confirmation (简报.md, 待用户定).
5. Limit execution to two, queue to zero, evict idle feeds, cap cached bytes and archive inactive sessions. Measure RSS, latency and disk growth under realistic workloads before choosing quotas.
6. Ship category research end-to-end first, preserve independent product access, then migrate product research and add VOC (简报.md, 已有决定).

**Evidence / Open disagreement** — `agent/research/handler.mjs:392,407–408` caps each feed at 12 frames, but feed count remains unbounded. Restart interruption already exists (`agent/research/sessions.mjs:48–49`). Shared admission exists (`agent/business/server.mjs:173–175,222`).

AGREE: One workbench, independent specialists, shared controls. / DISAGREE: Full session migration before measured parity, or deleting shared infrastructure.
