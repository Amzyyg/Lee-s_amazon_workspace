import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readdirSync, readFileSync, lstatSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { AgentError } from './errors.mjs';

export const WORKFLOW_LIMITS = Object.freeze({ maxInputBytes: 8 * 1024 * 1024, maxTaskBytes: 128 * 1024 * 1024, maxPreviewChars: 200000 });
const root = fileURLToPath(new URL('../resources/workflows/alexa-v1/', import.meta.url));
const inputs = {
  'select-prepare': ['questions.json'], 'select-finish': ['prepared.json', 'decisions.json'],
  'report-prepare': ['market.json', 'own.json'], 'report-finish': ['prepared.json', 'analysis.json', 'question-set.json'],
  'report-check': ['prepared.json', 'analysis.json', 'question-set.json'],
};
const outputs = {
  'select-prepare': ['prepared.json'], 'select-finish': ['selection.json', 'top5-original.txt', 'top5-zh.txt'],
  'report-prepare': ['prepared.json', 'review.md'],
  'report-check': ['validation.json'],
  'report-finish': ['report.md', 'report.html', 'evidence.json', 'analysis.json', 'coverage.json', '类目QA清单.tsv', '提问作答矩阵.tsv', '问题点提及矩阵.tsv', '提及归属审计.tsv'],
};
const error = (code, message, status = 422) => new AgentError(status, code, message);
const environment = () => Object.fromEntries(['SystemRoot', 'WINDIR'].filter(k => process.env[k]).map(k => [k, process.env[k]]));
export class WorkflowExecutor {
  constructor({ directory, python = process.env.YFN_WORKFLOW_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), timeoutMs = 60000 } = {}) {
    this.directory = join(directory, 'workflow-jobs'); this.python = python; this.timeoutMs = timeoutMs; this.capability = null; this.active = new Set();
  }
  runtime() {
    if (!this.capability) {
      const probe = spawnSync(this.python, ['-I', '-B', '-c', 'import sys; print(int(sys.version_info >= (3, 10)))'], { timeout: 5000, maxBuffer: 1024, windowsHide: true, env: environment(), encoding: 'utf8', shell: false });
      const available = probe.status === 0 && probe.stdout?.trim() === '1';
      this.capability = { available, reason: available ? null : '固定脚本需要 Python 3.10+；请由宿主配置 YFN_WORKFLOW_PYTHON 或 runtime.workflowPython 后重启 Agent。', executionMode: 'restricted-trusted-python', limits: WORKFLOW_LIMITS };
    }
    return structuredClone(this.capability);
  }
  cleanup(cutoff) {
    if (!existsSync(this.directory)) return;
    for (const name of readdirSync(this.directory)) {
      if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(name)) continue;
      const path = join(this.directory, name), info = lstatSync(path);
      if (!this.active.has(path) && info.isDirectory() && !info.isSymbolicLink() && info.mtimeMs <= cutoff) rmSync(path, { recursive: true, force: true });
    }
  }
  async execute(entry, files, signal) {
    if (!Object.hasOwn(inputs, entry) || !files || Object.keys(files).some(name => !inputs[entry].includes(name))) throw error('workflowInvalidInput', '未登记的脚本入口或输入文件。', 400);
    if (!this.runtime().available) throw error('workflowRunnerUnavailable', this.runtime().reason, 503);
    if (signal?.aborted) throw error('workflowCancelled', '工作流已停止。', 409);
    const job = join(this.directory, randomUUID());
    this.active.add(job);
    try {
      mkdirSync(join(job, 'in'), { recursive: true }); mkdirSync(join(job, 'out'));
      for (const [name, content] of Object.entries(files)) {
        if (typeof content !== 'string' || Buffer.byteLength(content) > 32 * 1024 * 1024) throw error('workflowInvalidInput', '脚本输入超过支持容量。', 400);
        writeFileSync(join(job, 'in', name), content, { flag: 'wx', mode: 0o400 });
      }
      await new Promise((resolve, reject) => {
        let issue = null, size = 0;
        const child = spawn(this.python, ['-I', '-B', join(root, 'host.py'), entry, job], { cwd: job, shell: false, windowsHide: true, env: environment(), stdio: ['ignore', 'pipe', 'pipe'] });
        const stop = reason => { issue ??= reason; child.kill('SIGKILL'); };
        const abort = () => stop(error('workflowCancelled', '工作流已停止。', 409));
        const timer = setTimeout(() => stop(error('workflowExecutionFailed', '固定脚本执行超时，未自动重试。', 500)), this.timeoutMs);
        signal?.addEventListener('abort', abort, { once: true }); if (signal?.aborted) abort();
        const collect = part => { size += part.length; if (size > 64 * 1024) stop(error('workflowExecutionFailed', '固定脚本日志超过上限。', 500)); };
        child.stdout.on('data', collect); child.stderr.on('data', collect);
        child.on('error', () => { issue ??= error('workflowRunnerUnavailable', '无法启动固定脚本运行器。', 503); });
        child.on('close', code => {
          clearTimeout(timer); signal?.removeEventListener('abort', abort);
          if (issue) reject(issue);
          else if (code !== 0) reject(error(entry.endsWith('prepare') ? 'workflowInvalidInput' : 'workflowOutputInvalid', entry.endsWith('prepare') ? '输入结构或已知范围不符合 Alexa 脚本约定；请检查数组、ASIN、问题/答案字段及范围。' : '结构化分析未通过全量映射、精确引用或报告校验；中间结果已保留，未生成正式报告。', entry.endsWith('prepare') ? 400 : 422));
          else resolve();
        });
      });
      if (signal?.aborted) throw error('workflowCancelled', '工作流已停止。', 409);
      const names = readdirSync(join(job, 'out'));
      if (JSON.stringify([...names].sort()) !== JSON.stringify([...outputs[entry]].sort())) throw error('workflowOutputInvalid', '脚本输出文件集合不完整。');
      let total = 0;
      return Object.fromEntries(names.map(name => {
        const path = join(job, 'out', name), info = lstatSync(path);
        total += info.size;
        if (!info.isFile() || info.isSymbolicLink() || total > 32 * 1024 * 1024) throw error('workflowOutputInvalid', '脚本输出超出允许范围。');
        return [name, readFileSync(path, 'utf8')];
      }));
    } finally { this.active.delete(job); rmSync(job, { recursive: true, force: true }); }
  }
}
