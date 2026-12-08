'use strict';

// Fixed local synchronization transport for the search-term translation automation.
//
// The API process starts this file with the exact translation-only snapshot on stdin. It validates the payload, reads the
// nonsecret SSH connection file at runtime, and runs the fixed deployed helper inside the Qinglong container:
//
//   node deploy/translation-sync.cjs            (stdin: {revision,targetLanguage,configPath,keys})
//     -> <sshExecutable> (default: Git-for-Windows ssh on win32, otherwise `ssh`), strict known_hosts + ed25519 +
//        askpass, no redirect, no insecure fallback
//       -> sudo -n docker exec -i yfn-qinglong <venv python> /ql/data/scripts/yfn_new/translation_sync.py
//         -> atomically writes /ql/data/yfn-new-private/translation-keys.json (0600)
//
// Key material travels over stdin only: it is never placed in an argument vector, an environment variable, a log line, a
// receipt or the process stdout. Only the helper's bounded acknowledgement {revision,count} is echoed to stdout. There is
// no retry and no fallback: any problem exits non-zero with a fixed error code on stderr, which leaves the durable
// revision pending and therefore pauses the remote worker.
//
// Usage (the API does this itself; run it by hand only for a manual diagnostic):
//   node .\deploy\translation-sync.cjs < snapshot.json

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const MAX_INPUT_BYTES = 1024 * 1024;
const MAX_STDOUT_BYTES = 8 * 1024;
const MAX_KEYS = 100;
const REVISION = /^rev_[0-9]{1,12}$/;
const HOST = /^[A-Za-z0-9._-]{1,253}$/;
const USER = /^[A-Za-z0-9_.-]{1,64}$/;
const CONTAINER = /^[A-Za-z0-9_.-]{1,64}$/;
const ABSOLUTE_PATH = /^\/[A-Za-z0-9_./-]{1,200}$/;
const DEFAULT_CONTAINER = 'yfn-qinglong';
const DEFAULT_PYTHON = '/ql/data/yfn-new-private/venv/bin/python';
const DEFAULT_HELPER = '/ql/data/scripts/yfn_new/translation_sync.py';
// The tested host runs the Git-for-Windows OpenSSH build; its MSYS path translation and shell make it the only ssh that
// can run the existing askpass .sh. The Windows system ssh.exe cannot run that script, so the default is pinned here and
// can be overridden per host by the nonsecret `sshExecutable` field (never by PATH lookups on win32).
const GIT_SSH = 'C:/Program Files/Git/usr/bin/ssh.exe';
const DEFAULT_SSH_EXECUTABLE = process.platform === 'win32' ? GIT_SSH : 'ssh';

function fail(code) {
  process.stderr.write(JSON.stringify({ error: code }) + '\n');
  process.exitCode = 1;
}

function isAbsoluteFilePath(value) {
  return typeof value === 'string' && value.length > 0 && path.isAbsolute(value);
}

function isMsysSsh(executable) {
  return process.platform === 'win32' && (/[\\/]git[\\/]/i.test(executable) || /msys/i.test(executable));
}

// Git-for-Windows ssh translates POSIX arguments through MSYS, so a Windows known_hosts / askpass / identity path must be
// passed as C:/... -> /c/... . The same conversion is used for the option value and for the environment, consistently.
function sshPath(executable, value) {
  if (!isMsysSsh(executable)) return value;
  return value.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, drive) => '/' + drive.toLowerCase());
}

function validSshExecutable(value) {
  if (typeof value !== 'string' || value.length === 0 || value !== value.trim()) return false;
  if (value === 'ssh') return true;
  return path.isAbsolute(value);
}

function validKey(key) {
  if (!key || typeof key !== 'object' || Array.isArray(key)) return false;
  const names = Object.keys(key).sort().join(',');
  if (names !== 'baseUrl,channel,enabled,id,model,priority,secret') return false;
  if (typeof key.id !== 'string' || key.id.length < 1 || key.id.length > 64) return false;
  if (typeof key.channel !== 'string' || key.channel.length < 1 || key.channel.length > 100) return false;
  if (typeof key.model !== 'string' || key.model.length < 1 || key.model.length > 200) return false;
  if (typeof key.baseUrl !== 'string' || !/^https:\/\/[^\s?#]+$/i.test(key.baseUrl)) return false;
  if (typeof key.secret !== 'string' || key.secret.length < 8 || key.secret.length > 4096) return false;
  if (typeof key.enabled !== 'boolean') return false;
  if (!Number.isInteger(key.priority) || key.priority < 1 || key.priority > 10000) return false;
  return true;
}

function readConfig(configPath) {
  if (!isAbsoluteFilePath(configPath)) throw new Error('SYNC_CONFIG_INVALID');
  let text;
  try {
    text = fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, '');
  } catch (error) {
    throw new Error('SYNC_CONFIG_UNREADABLE');
  }
  let config;
  try {
    config = JSON.parse(text);
  } catch (error) {
    throw new Error('SYNC_CONFIG_INVALID');
  }
  if (!config || typeof config !== 'object') throw new Error('SYNC_CONFIG_INVALID');
  const host = String(config.host || '');
  const user = String(config.user || '');
  const port = Number(config.port || 22);
  const knownHostsFile = String(config.knownHostsFile || '');
  const askpass = config.askpass === undefined || config.askpass === null ? null : String(config.askpass);
  const identityFile = config.identityFile === undefined || config.identityFile === null
    ? null : String(config.identityFile);
  const sshExecutable = config.sshExecutable === undefined || config.sshExecutable === null
    ? DEFAULT_SSH_EXECUTABLE : String(config.sshExecutable);
  const container = String(config.container || DEFAULT_CONTAINER);
  const python = String(config.python || DEFAULT_PYTHON);
  const helper = String(config.helper || DEFAULT_HELPER);
  const timeoutSeconds = Math.min(Math.max(Number(config.timeoutSeconds || 120), 15), 600);
  if (!HOST.test(host) || !USER.test(user) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('SYNC_CONFIG_INVALID');
  }
  if (!validSshExecutable(sshExecutable)) throw new Error('SYNC_CONFIG_INVALID');
  if (!isAbsoluteFilePath(knownHostsFile)) throw new Error('SYNC_CONFIG_INVALID');
  if (askpass !== null && !isAbsoluteFilePath(askpass)) throw new Error('SYNC_CONFIG_INVALID');
  if (identityFile !== null && !isAbsoluteFilePath(identityFile)) throw new Error('SYNC_CONFIG_INVALID');
  if (!CONTAINER.test(container) || !ABSOLUTE_PATH.test(python) || !ABSOLUTE_PATH.test(helper)) {
    throw new Error('SYNC_CONFIG_INVALID');
  }
  return { host, user, port, knownHostsFile, askpass, identityFile, sshExecutable, container, python, helper,
    timeoutSeconds };
}

function sshArguments(config) {
  const args = [
    '-T',
    '-F', '/dev/null',
    '-p', String(config.port),
    '-l', config.user,
    '-o', 'BatchMode=no',
    '-o', 'StrictHostKeyChecking=yes',
    '-o', 'UserKnownHostsFile=' + sshPath(config.sshExecutable, config.knownHostsFile),
    '-o', 'GlobalKnownHostsFile=/dev/null',
    '-o', 'HostKeyAlgorithms=ssh-ed25519',
    '-o', 'PreferredAuthentications=publickey,password',
    '-o', 'KbdInteractiveAuthentication=no',
    '-o', 'NumberOfPasswordPrompts=1',
    '-o', 'IdentitiesOnly=yes',
    '-o', 'ForwardAgent=no',
    '-o', 'ClearAllForwardings=yes',
    '-o', 'RequestTTY=no',
    '-o', 'ConnectTimeout=15',
  ];
  if (config.identityFile) args.push('-i', sshPath(config.sshExecutable, config.identityFile));
  // The remote command is one fixed argv string; no payload value is ever interpolated into it.
  args.push(config.host,
    'sudo -n docker exec -i ' + config.container + ' ' + config.python + ' ' + config.helper);
  return args;
}

function run(payloadText) {
  let payload;
  try {
    payload = JSON.parse(payloadText);
  } catch (error) {
    fail('SYNC_INPUT_INVALID');
    return;
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return fail('SYNC_INPUT_INVALID');
  if (!REVISION.test(String(payload.revision || ''))) return fail('SYNC_INPUT_INVALID');
  if (payload.targetLanguage !== 'zh-CN') return fail('SYNC_INPUT_INVALID');
  if (!Array.isArray(payload.keys) || payload.keys.length > MAX_KEYS || !payload.keys.every(validKey)) {
    return fail('SYNC_INPUT_INVALID');
  }

  let config;
  try {
    config = readConfig(payload.configPath);
  } catch (error) {
    return fail(error.message);
  }

  const environment = Object.assign({}, process.env);
  // Askpass is used only when the nonsecret connection file names it; otherwise any inherited askpass is removed so no
  // interactive prompt can hang the API.
  if (config.askpass) {
    environment.SSH_ASKPASS = sshPath(config.sshExecutable, config.askpass);
    environment.SSH_ASKPASS_REQUIRE = 'force';
    environment.DISPLAY = environment.DISPLAY || ':0';
  } else {
    delete environment.SSH_ASKPASS;
    delete environment.SSH_ASKPASS_REQUIRE;
  }

  const args = sshArguments(config);
  const child = cp.spawn(config.sshExecutable, args,
    { stdio: ['pipe', 'pipe', 'pipe'], env: environment, windowsHide: true });
  const stdout = [];
  let stdoutBytes = 0;
  let stderrBytes = 0;
  let settled = false;
  const timer = setTimeout(function () {
    if (settled) return;
    settled = true;
    try { child.kill('SIGKILL'); } catch (error) { /* already gone */ }
    fail('SYNC_TIMEOUT');
  }, config.timeoutSeconds * 1000);

  child.stdout.on('data', function (chunk) {
    stdoutBytes += chunk.length;
    if (stdoutBytes > MAX_STDOUT_BYTES) {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        try { child.kill('SIGKILL'); } catch (error) { /* already gone */ }
        fail('SYNC_STDOUT_TOO_LARGE');
      }
      return;
    }
    stdout.push(chunk);
  });
  child.stderr.on('data', function (chunk) {
    // Remote/SSH diagnostics can contain host names or paths. They are counted, never printed or stored.
    stderrBytes += chunk.length;
  });
  child.on('error', function () {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    fail('SYNC_SSH_UNAVAILABLE');
  });
  child.on('close', function (code) {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    if (code !== 0) return fail('SYNC_REMOTE_FAILED');
    const text = Buffer.concat(stdout).toString('utf8').trim();
    let ack;
    try {
      ack = JSON.parse(text);
    } catch (error) {
      return fail('SYNC_ACK_INVALID');
    }
    if (!ack || typeof ack !== 'object' || Object.keys(ack).sort().join(',') !== 'count,revision') {
      return fail('SYNC_ACK_INVALID');
    }
    if (typeof ack.revision !== 'string' || ack.revision !== payload.revision ||
        !Number.isInteger(ack.count) || ack.count !== payload.keys.length) {
      return fail('SYNC_ACK_MISMATCH');
    }
    void stderrBytes;
    process.stdout.write(JSON.stringify({ revision: ack.revision, count: ack.count }) + '\n');
  });

  // The snapshot goes to stdin only; the transport closes stdin so the helper finishes reading it.
  child.stdin.on('error', function () { /* the close handler reports the outcome */ });
  child.stdin.end(payloadText);
}

const chunks = [];
let size = 0;
process.stdin.on('data', function (chunk) {
  size += chunk.length;
  if (size > MAX_INPUT_BYTES) {
    chunks.length = 0;
    process.stdin.destroy();
    fail('SYNC_INPUT_TOO_LARGE');
    return;
  }
  chunks.push(chunk);
});
process.stdin.on('end', function () {
  if (process.exitCode) return;
  run(Buffer.concat(chunks).toString('utf8'));
});
process.stdin.on('error', function () {
  if (!process.exitCode) fail('SYNC_INPUT_UNREADABLE');
});
