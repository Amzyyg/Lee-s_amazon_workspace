import { AgentError } from './errors.mjs';
export class RunBudget {
  constructor(limits, signal, acceptedAt = null) {
    this.limits = limits; this.steps = 0; this.reads = 0; this.delegations = 0; this.resourceCharacters = 0; this.issue = null;
    this.deadlineAt = limits.timeoutSeconds === null ? null : (acceptedAt ? Date.parse(acceptedAt) : Date.now()) + limits.timeoutSeconds * 1000;
    this.controller = new AbortController(); this.signal = this.controller.signal;
    this.cancel = () => this.controller.abort(); this.parent = signal; signal?.addEventListener('abort', this.cancel, { once: true }); if (signal?.aborted) this.cancel();
    this.timer = this.deadlineAt === null ? null : setTimeout(() => { this.issue = { code: 'requestTimeout', message: '本次任务总时限已到，主子运行均已停止。' }; this.cancel(); }, Math.max(0, this.deadlineAt - Date.now()));
  }
  check() { if (this.issue) throw new AgentError(409, this.issue.code, this.issue.message); if (this.signal.aborted) throw new AgentError(409, 'cancelled', '运行已停止。'); }
  claim(kind) { this.check(); const limit = kind === 'steps' ? this.limits.maxModelSteps : this.limits.maxBusinessReads; if (limit !== null && this[kind] >= limit) { this.issue = { code: kind === 'steps' ? 'stepLimit' : 'businessReadLimit', message: '主子运行的共享额度已耗尽。' }; this.cancel(); this.check(); } this[kind]++; }
  resource(count, limit) { this.check(); if (this.resourceCharacters + count > limit) throw new AgentError(409, 'assetContextLimit', '本轮资源上下文预算已到；请缩小读取或继续追问。'); this.resourceCharacters += count; }
  remainingMs() { this.check(); return this.deadlineAt === null ? null : Math.max(1, this.deadlineAt - Date.now()); }
  snapshot() { return { steps: this.steps, reads: this.reads, delegations: this.delegations, resourceCharacters: this.resourceCharacters, deadlineAt: this.deadlineAt }; }
  dispose() { if (this.timer) clearTimeout(this.timer); this.parent?.removeEventListener('abort', this.cancel); }
}
