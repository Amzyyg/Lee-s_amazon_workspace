// From the project root, run with psql on PATH against a disposable PG17 database at 0036.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const args = ['-XAtq', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-h', '127.0.0.1', '-d', 'ad_batch_rehearsal'];
const env = { ...process.env, PGOPTIONS: '-c statement_timeout=12s -c lc_messages=C' };
const migrations = 'database/migrations/';
const install = migrations + '0037_reporting_ad_effective_batch_table.sql';
const build = migrations + '0038_reporting_ad_fact_market_index.sql';
const cutover = migrations + '0039_reporting_ad_daily_switch.sql';
const remove = 'database/rollbacks/0037_down.sql';
const index = 'core.reporting_ad_fact_market_index';
function execute(input, expectedError) {
    const result = spawnSync('psql', args, { env, input, encoding: 'utf8', timeout: 18000 });
    if (result.error) throw result.error;
    if (expectedError) {
        assert.equal(result.status, 3, result.stderr);
        assert.match(result.stderr, expectedError);
        console.log(result.stderr.split('\n').find(line => line.includes('ERROR:')).trim());
    } else assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
}
function start(name, input) {
    const child = spawn('psql', args, { env: { ...env, PGAPPNAME: name } });
    let error = '';
    child.stderr.on('data', chunk => { error += chunk; });
    child.stdout.resume();
    const done = new Promise((resolve, reject) => {
        child.on('error', reject);
        child.on('close', status => resolve({status, error}));
    });
    child.stdin.write(input + '\n');
    return { child, done };
}
async function waitFor(sql) {
    const deadline = Date.now() + 6000;
    while (execute(sql) !== 't') {
        if (Date.now() > deadline) throw Error('Timed out waiting for ' + sql);
        await sleep(30);
    }
}
async function held(sql, finish, during) {
    const session = start('ad_maintenance_holder', `BEGIN;\n${sql}\nSELECT pg_advisory_xact_lock(370038);`);
    try {
        await waitFor(`SELECT EXISTS(SELECT FROM pg_locks WHERE locktype='advisory' AND objid=370038 AND granted AND pid IN (SELECT pid FROM pg_stat_activity WHERE application_name='ad_maintenance_holder'))`);
        await during();
        session.child.stdin.end(finish + '\nCOMMIT;\n');
        const result = await session.done;
        assert.equal(result.status, 0, result.error);
    } finally { session.child.kill(); }
}
function equality(label) {
    const counts = execute(`SELECT (SELECT count(*) FROM (TABLE mart.reporting_ad_daily EXCEPT ALL TABLE mart.reporting_ad_daily_v2) a),
        (SELECT count(*) FROM (TABLE mart.reporting_ad_daily_v2 EXCEPT ALL TABLE mart.reporting_ad_daily) b),drift_count FROM mart.reporting_ad_effective_drift;`);
    assert.equal(counts, '0|0|0');
    console.log(label, 'old_only|v2_only|drift', counts);
}
function rangePublication(id, during) {
    const source = id + 100;
    return held(`SET LOCAL ROLE yfn_collector;
        INSERT INTO raw.collection_batch(batch_id,dataset,source_account,scope_key,endpoint,scope) OVERRIDING SYSTEM VALUE VALUES
        (${source},'sp_campaign','overlap','range:fixture','/fixture','{}'),(${id},'sp_campaign','overlap','day','/fixture','{}');
        INSERT INTO raw.api_040_adsspcampaigns_query(batch_id,page_no,request_parameters,payload,http_status)
        VALUES (${source},1,'{}','{}',200),(${id},1,'{}','{}',200);`,
        `SELECT batch_id FROM raw.current_batch WHERE dataset='sp_campaign' AND source_account='overlap' AND scope_key='day' FOR UPDATE;
        UPDATE raw.collection_batch SET status='published',finished_at=now(),page_count=1,row_count=0 WHERE batch_id=${id};
        INSERT INTO raw.current_batch(dataset,source_account,scope_key,batch_id) VALUES('sp_campaign','overlap','day',${id})
        ON CONFLICT(dataset,source_account,scope_key) DO UPDATE SET batch_id=excluded.batch_id,published_at=now();
        DELETE FROM raw.api_040_adsspcampaigns_query WHERE batch_id=${id-1};
        UPDATE raw.collection_batch SET status='captured',finished_at=now(),page_count=1 WHERE batch_id=${source};`, during);
}
assert.equal(execute(`SELECT inet_server_addr()=inet '127.0.0.1' AND current_database()='ad_batch_rehearsal' AND current_setting('server_version_num')::int/10000=17
    AND to_regclass('core.reporting_ad_effective_batch') IS NULL AND to_regclass('${index}') IS NULL AND NOT EXISTS(SELECT FROM raw.collection_batch);`), 't');
execute('GRANT USAGE ON SCHEMA raw,core TO yfn_collector; GRANT SELECT,INSERT,UPDATE ON raw.collection_batch TO yfn_collector;');
await rangePublication(810, () => execute(`\\i ${install}`, /55P03:.*collection_batch/));
assert.equal(execute("SELECT to_regclass('core.reporting_ad_effective_batch') IS NULL, batch_id FROM raw.current_batch;"), 't|810');
execute(`\\i ${install}`);
execute(`INSERT INTO core.reporting_ad_daily(batch_id,page_no,row_no,raw_path,interface_code,ad_type,report_kind,business_date,market_id,campaign_id,currency_source,clicks)
    VALUES(810,1,1,'{}','040','SP','campaign','2026-12-01','49','overlap','fixture',17);
    INSERT INTO core.reporting_batch(batch_id,interface_code,row_count) VALUES(810,'040',1);`);
equality('install retry after publication 810');
await rangePublication(811, () => execute(`\\i ${remove}`, /55P03:.*collection_batch/));
assert.equal(execute('SELECT batch_id FROM raw.current_batch;'), '811');
equality('refused removal; publication 811 committed');
await rangePublication(812, () => {
    execute('TRUNCATE core.reporting_batch;', /55P03:.*collection_batch/);
    execute('BEGIN; LOCK TABLE raw.collection_batch, raw.current_batch, core.reporting_batch IN ACCESS EXCLUSIVE MODE NOWAIT; TRUNCATE core.reporting_batch; COMMIT;', /55P03:.*collection_batch/);
});
assert.equal(execute('SELECT batch_id FROM raw.current_batch;'), '812');
assert.equal(execute('SELECT batch_id FROM core.reporting_batch;'), '810');
equality('direct and ordered truncate aborted; marker 810 preserved');
execute('BEGIN; LOCK TABLE raw.collection_batch, raw.current_batch, core.reporting_batch IN ACCESS EXCLUSIVE MODE NOWAIT; TRUNCATE core.reporting_batch; COMMIT;');
assert.equal(execute('SELECT count(*) FROM core.reporting_batch;'), '0');
equality('ordered truncate retry');
execute(`\\i ${remove}`);
assert.equal(execute("SELECT to_regclass('core.reporting_ad_effective_batch') IS NULL;"), 't');
execute(`\\i ${install}`);
const before = execute("SELECT pg_get_viewdef('mart.reporting_ad_daily'::regclass);");
execute(`CREATE INDEX reporting_ad_fact_market_index ON core.reporting_ad_daily(clicks);`);
const foreignDefinition = execute(`SELECT pg_get_indexdef('${index}'::regclass);`);
execute(`\\i ${build}`, /P0001:.*mismatched/);
execute(`\\i ${cutover}`, /P0001:.*mismatched/);
assert.equal(execute(`SELECT pg_get_indexdef('${index}'::regclass);`), foreignDefinition);
execute(`ALTER INDEX ${index} RENAME TO ad_overlap_unrelated_index;`);
await held('LOCK TABLE core.reporting_ad_daily IN ROW EXCLUSIVE MODE;', '', async () => {
    const builder = start('ad_cancel_index_fixture', `\\i ${build}`);
    builder.child.stdin.end();
    try {
        await waitFor(`SELECT EXISTS(SELECT FROM pg_stat_progress_create_index p JOIN pg_stat_activity a USING(pid)
            WHERE a.application_name='ad_cancel_index_fixture' AND phase='waiting for writers before build' AND index_relid=to_regclass('${index}'))`);
        assert.equal(execute("SELECT pg_cancel_backend(pid) FROM pg_stat_activity WHERE application_name='ad_cancel_index_fixture';"), 't');
        const result = await builder.done;
        assert.equal(result.status, 3, result.error);
        assert.match(result.error, /57014:/);
    } finally { builder.child.kill(); }
});
const flags = `SELECT indisready,indisvalid FROM pg_index WHERE indexrelid='${index}'::regclass;`;
assert.equal(execute(flags), 'f|f');
execute(`\\i ${build}`, /P0001:.*unusable/);
execute(`\\i ${cutover}`, /P0001:.*unusable/);
assert.equal(execute("SELECT pg_get_viewdef('mart.reporting_ad_daily'::regclass);"), before);
execute(`REINDEX INDEX CONCURRENTLY ${index};`);
execute(`\\i ${build}`);
assert.equal(execute(flags), 't|t');
assert.equal(execute("SELECT to_regclass('core.ad_overlap_unrelated_index') IS NOT NULL;"), 't');
equality('0038 recovered 00 -> 11, unrelated index preserved');
execute(`\\i ${cutover}`);
console.log('0039 cutover after successful validation');
