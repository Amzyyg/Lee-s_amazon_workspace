// SSH-only askpass; do not execute manually. Values stay in the private pipe.
const fs = require('node:fs');
const path = require('node:path');
try {
  if (!/password:/i.test(process.argv[2] || '')) process.exit(1);
  const c = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../private/new-server/ssh.local.json'), 'utf8').replace(/^\uFEFF/, ''));
  if (!c.password || /[\r\n]/.test(c.password)) process.exit(1);
  process.stdout.write(c.password + '\n');
} catch { process.exit(1); }
