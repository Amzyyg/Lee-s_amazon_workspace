export class AgentError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export function invalid(message) { throw new AgentError(400, 'invalidInput', message); }
export function publicError(error) {
  return error instanceof AgentError
    ? error
    : new AgentError(503, 'agentUnavailable', 'Agent 服务暂不可用，请检查本地服务或配置。');
}
