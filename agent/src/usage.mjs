// Session token/context/cache telemetry. Field semantics are fixed in docs/agent/USAGE-CONTRACT.md;
// read that contract before changing any number here.
//
// The Pi SDK assistant message `usage.input` EXCLUDES cache traffic (see @earendil-works/pi-ai
// openai-completions parseChunkUsage: prompt_tokens - cached_tokens - cache_write_tokens), while the
// frontend contract wants prompt totals. The SDK also defaults absent usage/cache fields to 0, so a
// zero cache field is never treated as proof of a cache miss or write; it stays unknown and the
// cache hit rate is withheld instead of being reported from biased data.

export const USAGE_VERSION = 1;
export const CONTEXT_BASIS = 'sdk-estimate';

const FIELDS = ['input', 'output', 'cacheRead', 'cacheWrite'];

function known(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function cacheTokens(value) {
  const parsed = known(value);
  return parsed !== null && parsed > 0 ? parsed : null;
}

// One assistant call: prompt total (cache included), output and known cache detail.
// Returns null for absent, all-zero or invalid usage, which is counted as unavailable instead of 0.
export function callUsage(usage) {
  if (!usage || typeof usage !== 'object' || Array.isArray(usage)) return null;
  for (const name of FIELDS) {
    if (usage[name] === undefined || usage[name] === null) continue;
    if (known(usage[name]) === null) return null;
  }
  const input = known(usage.input);
  const output = known(usage.output);
  if (input === null || output === null) return null;
  const cacheRead = cacheTokens(usage.cacheRead);
  const cacheWrite = cacheTokens(usage.cacheWrite);
  if (input === 0 && output === 0 && cacheRead === null && cacheWrite === null) return null;
  return { input: input + (cacheRead ?? 0) + (cacheWrite ?? 0), output, cacheRead, cacheWrite };
}

export function emptyTotals() {
  return { input: null, output: null, cacheRead: null, cacheWrite: null, total: null, cacheHitRate: null, recordedCalls: 0, unavailableCalls: 0, coverage: 'recorded' };
}

function add(total, value) {
  return value === null ? total : (total ?? 0) + value;
}

function assistantMessages(entries, idFilter) {
  const seen = new Set();
  const found = [];
  for (const entry of entries ?? []) {
    if (!entry || entry.type !== 'message' || entry.message?.role !== 'assistant' || entry.id === undefined) continue;
    if (idFilter && !idFilter.has(entry.id)) continue;
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    found.push(entry.message);
  }
  return found;
}

// Totals over assistant messages. Cumulative fields only sum known quantities; the cache hit rate
// is reported only when every assistant call yielded usable usage with known cache reads and the prompt total is usable.
export function aggregateUsage(entries, idFilter = null) {
  const messages = assistantMessages(entries, idFilter);
  if (!messages.length) return null;
  const totals = emptyTotals();
  let cacheReadComplete = true;
  for (const message of messages) {
    const call = callUsage(message.usage);
    if (!call) { totals.unavailableCalls++; continue; }
    totals.recordedCalls++;
    if (call.cacheRead === null) cacheReadComplete = false;
    totals.input = add(totals.input, call.input);
    totals.output = add(totals.output, call.output);
    totals.cacheRead = add(totals.cacheRead, call.cacheRead);
    totals.cacheWrite = add(totals.cacheWrite, call.cacheWrite);
  }
  if (totals.input !== null && totals.output !== null) totals.total = totals.input + totals.output;
  if (cacheReadComplete && totals.unavailableCalls === 0 && totals.cacheRead !== null && totals.input !== null && totals.input > 0) {
    const rate = totals.cacheRead / totals.input;
    totals.cacheHitRate = rate >= 0 && rate <= 1 ? rate : null;
  }
  return totals;
}

// Context size as returned by session.getContextUsage() in the same run, plus our configured limits.
export function runtimeContext(measurement, model, policy) {
  if (!measurement || typeof measurement !== 'object') return null;
  const limit = Number.isSafeInteger(measurement.contextWindow) && measurement.contextWindow > 0 ? measurement.contextWindow : model?.contextWindow;
  const reserve = policy?.reserveTokens;
  if (!Number.isSafeInteger(limit) || limit <= 0 || !Number.isSafeInteger(reserve) || reserve < 0) return null;
  const tokens = known(measurement.tokens);
  return { used: tokens === null ? null : Math.round(tokens), limit, reserve };
}
function validBreakdown(value) {
  if (!value || value.basis !== 'host-estimate' || typeof value.complete !== 'boolean' || typeof value.note !== 'string') return false;
  const parts = ['system', 'conversation', 'tools', 'knowledge'];
  return [...parts, 'total'].every(key => Number.isSafeInteger(value[key]) && value[key] >= 0) && parts.reduce((sum, key) => sum + value[key], 0) === value.total;
}

// Persisted measurement for one channel/model, so a later view can verify it still applies.
export function contextSnapshot({ measurement, channelId, modelId, measuredAt }) {
  if (!measurement || typeof measurement !== 'object') return null;
  const { limit, reserve } = measurement;
  if (!Number.isSafeInteger(limit) || limit <= 0 || !Number.isSafeInteger(reserve) || reserve < 0) return null;
  if (typeof channelId !== 'string' || typeof modelId !== 'string' || typeof measuredAt !== 'string') return null;
  const used = measurement.used === null ? null : known(measurement.used);
  return { used: used === null ? null : Math.round(used), limit, reserve, channelId, modelId, measuredAt, ...(validBreakdown(measurement.breakdown) ? { breakdown: structuredClone(measurement.breakdown) } : {}) };
}

// Context is shown only when the snapshot came from the currently selected channel/model and the
// currently configured limits, and when the SDK produced a token estimate after the latest compaction.
export function contextView(snapshot, limits) {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const { used, limit, reserve, channelId, modelId, measuredAt } = snapshot;
  if (!Number.isSafeInteger(used) || used < 0) return null;
  if (!limits || channelId !== limits.channelId || modelId !== limits.modelId) return null;
  if (limit !== limits.limit || reserve !== limits.reserve || typeof measuredAt !== 'string') return null;
  return {
    used, limit, remaining: Math.max(0, limit - used), reserve, available: Math.max(0, limit - reserve - used),
    basis: CONTEXT_BASIS, modelId, channelId, measuredAt,
    ...(validBreakdown(snapshot.breakdown) ? { breakdown: structuredClone(snapshot.breakdown) } : {}),
  };
}

// Optional Session.usage. Cumulative comes from the persisted assistant entries themselves, so a
// reload cannot inflate totals; lastTurn covers every assistant entry added by the last round.
export function sessionUsage({ entries, snapshot = null, limits = null }) {
  const ids = Array.isArray(snapshot?.lastTurnEntryIds) ? new Set(snapshot.lastTurnEntryIds.filter(id => typeof id === 'string')) : null;
  return {
    version: USAGE_VERSION,
    cumulative: aggregateUsage(entries) ?? emptyTotals(),
    lastTurn: ids?.size ? aggregateUsage(entries, ids) : null,
    context: contextView(snapshot?.context, limits),
  };
}
