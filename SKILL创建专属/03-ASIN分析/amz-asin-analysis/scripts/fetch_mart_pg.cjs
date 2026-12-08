'use strict';

// Internal transport: only business values arrive through private stdin.
const fs = require('node:fs');
const tls = require('node:tls');

function tlsOptions(env) {
  const mode = env.PGSSLMODE;
  if (mode === 'disable') return false;
  if (mode === 'require') return { rejectUnauthorized: false };
  if (mode !== 'verify-ca' && mode !== 'verify-full') throw new Error('Unsupported TLS mode');
  const options = { rejectUnauthorized: true };
  if (env.PGSSLROOTCERT) options.ca = fs.readFileSync(env.PGSSLROOTCERT);
  if (mode === 'verify-ca') options.checkServerIdentity = () => undefined;
  else options.checkServerIdentity = (_hostname, certificate) => tls.checkServerIdentity(env.PGHOST, certificate);
  // A nonempty CA path must actually be usable even before connecting.
  tls.createSecureContext(options);
  return options;
}

function bind(sql, bindings) {
  const values = [];
  const text = sql.replace(/@([a-z_]+)/g, (_token, name) => {
    if (!Object.hasOwn(bindings, name)) throw new Error('Missing binding');
    return '$' + values.push(bindings[name]);
  });
  return { text, values };
}

async function run(Client, plan, env) {
  let client;
  let operation = 'connection';
  try {
    if (!env.PGPASSWORD || !env.PGPASSWORD.trim()) throw new Error('Explicit runtime password is required');
    client = new Client({ host: env.PGHOST, port: Number(env.PGPORT), database: env.PGDATABASE,
      user: env.PGUSER, password: env.PGPASSWORD, connectionTimeoutMillis: 10000,
      ssl: tlsOptions(env), enableChannelBinding: false });
    await client.connect();
    operation = 'setup';
    for (const command of plan.start) await client.query(command);
    operation = 'precheck';
    const grants = (await client.query(plan.precheck)).rows[0];
    for (const core of plan.core) if (grants[core] !== true) {
      operation = core;
      throw Object.assign(new Error('Core permission denied'), { code: '42501' });
    }
    const result = {};
    for (const [name, permission, sql] of plan.queries) {
      operation = name;
      if (grants[permission] !== true) {
        result[name] = null;
        continue;
      }
      const optional = !plan.core.includes(permission);
      if (optional) await client.query('SAVEPOINT optional_mart');
      try {
        const payload = (await client.query(bind(sql, plan.bindings))).rows[0].payload;
        plan.bindings[name] = result[name] = payload;
      } catch (error) {
        if (!optional || error.code !== '42501') throw error;
        await client.query('ROLLBACK TO SAVEPOINT optional_mart');
        result[name] = null;
      }
      if (optional) await client.query('RELEASE SAVEPOINT optional_mart');
    }
    operation = 'commit';
    await client.query('COMMIT');
    return result;
  } catch (error) {
    return { error: { operation, sqlstate: /^[0-9A-Z]{5}$/.test(error.code || '') ? error.code : null } };
  } finally {
    if (client) await client.end().catch(() => undefined);
  }
}

async function main() {
  let resolved;
  try { resolved = require.resolve('pg'); }
  catch (error) { process.exitCode = error.code === 'MODULE_NOT_FOUND' ? 2 : 1; return; }
  const { Client } = require(resolved);
  if (typeof Client !== 'function') { process.exitCode = 1; return; }
  if (process.argv[2] === '--probe') return;
  const path = require('node:path').join(__dirname, 'mart-query-program.json');
  const plan = JSON.parse(fs.readFileSync(path, 'utf8'));
  const supplied = JSON.parse(fs.readFileSync(0, 'utf8'));
  plan.bindings = Object.fromEntries(plan.queries.map(([name]) => [name, '[]']));
  for (const key of ['account', 'market', 'asin', 'start', 'end']) {
    if (typeof supplied[key] !== 'string' || !supplied[key]) throw new Error('Invalid scope');
    plan.bindings[key] = supplied[key];
  }
  const result = await run(Client, plan, process.env);
  process.stdout.write(JSON.stringify(result));
  if (result.error) process.exitCode = 1;
}

if (require.main === module) main().catch(() => { process.exitCode = 1; });
