## Conclusion
I changed my mind on both. Trial the full session layer first. Ship both research agents together. Neither runtime has proved optimal.

## Evidence
The existing loop checks tool membership (agent/business/pi.mjs:125) and restart marks interrupted runs (agent/research/sessions.mjs:48–49). Owning it means maintaining per-agent MCP isolation and allowlists, adding compaction and rebuilding resumable history. The full layer still needs explicit MCP loading (事实底稿.md §底座) and application login, admission and payment checks.

Both agents share routing and admission (agent/research/handler.mjs:7,447–449). Splitting releases duplicates stream, stop and recovery integration tests across two paths.

Proposed stable interface, with unchanged definitions, events and reports

- run(definition, frozenSettings, history, guardedTools, signal, emit) → structuredReport
- resume(sessionId, cursor) → existing events

## Open disagreement
Proposed trial, no measurements yet. Replay one identical long category fixture with stubbed model and MCP 20 times per runtime, two concurrent runs. Force compaction, reconnect, stop and restart after simulated payment. Require identical reports and event order, third run rejected, zero unauthorized or duplicate calls and successful follow-up. Measure peak RSS above idle and p95 request-to-first-text and stop-to-slot-release times. Prefer full sessions if all checks pass and each metric stays within 110% of the passing application baseline. Otherwise keep the passing loop or block both if neither passes. Discard trial adapters and temporary histories.

AGREE: Trial full sessions and ship both agents. / DISAGREE: Declaring a winner before measurement.