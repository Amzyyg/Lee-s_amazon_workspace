// Run: node --test backend.tests/amazon-monitor-intraday.test.mjs. No network or real database.
// Execute the production windows, event source selection and page_keys on in-memory SQLite;
// adapt only the PostgreSQL schema prefix, timestamp cast and case-insensitive search syntax.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

const source = readFileSync(new URL('../backend/Modules/AmazonMonitorShopDay.cs', import.meta.url), 'utf8')
const scope = source.match(/ShopRunScope = "([^"]+)"/)[1]
const core = source.match(/ShopMembership = \$\$"""([\s\S]*?)"""/)[1].replace('{{ShopRunScope}}', scope)
const page = source.match(/var sql = ShopMembership \+ \$\$"""([\s\S]*?),\s*page_rows AS/)[1]
const dialect = sql => sql.replaceAll('public.', '').replaceAll('r.created_at::timestamptz','julianday(r.created_at)')
const d='2026-11-18', y='2026-11-17'
function fixture() {
  const db = new DatabaseSync(':memory:')
  db.exec('CREATE TABLE runs(id PRIMARY KEY,run_date,created_at,state,listing_complete,error,shop_id,target_type,site,seller); CREATE TABLE products(run_id,asin,is_listing,PRIMARY KEY(run_id,asin));')
  const args={target:'a',site:'de',seller:'s',date:d,prev:y}
  function run(id,date,hour,items,full=true,opts={}) {
    db.prepare('INSERT INTO runs VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,date,`${date}T${hour}:00:00Z`,full?'completed':'running',1,opts.error??'',opts.shop??'a','shop',opts.site??'de',opts.seller??'s')
    for (const asin of items) db.prepare('INSERT INTO products VALUES(?,?,1)').run(id,asin)
  }
  function rows(view, limit=100, offset=0, search='%') {
    const column={all:'all_seq',added:'added_seq',removed:'removed_seq'}[view]
    const sql = dialect(core+page.replace('{{sourceSeq}}',`l.${column}`).replace('{{filter}}',' AND p.asin LIKE @search')+' SELECT * FROM page_keys ORDER BY asin')
    return db.prepare(sql).all({...args,limit,offset,search}).map(r=>[r.asin,r.run_id,r.added])
  }
  return {db,run,rows}
}

test('six runs: latest values, independent deduplicated event sets, source rows before filtering and paging', () => {
  const {run,rows,db} = fixture()
  run('boundary',y,'23',['STAY','GONE','BACK'])
  run('r1',d,'01',['STAY','BACK']); run('r2',d,'02',['STAY']); run('r3',d,'03',['STAY','BACK'])
  run('r4',d,'04',['STAY','ASIN3']); run('r5',d,'05',['STAY','ASIN3','BACK']); run('r6',d,'06',['BACK','STAY'])
  run('foreign',d,'23',['OTHER'],true,{shop:'other'}); run('wrong-site',d,'23',['FOREIGN'],true,{site:'fr'}); run('wrong-seller',d,'23',['FOREIGN'],true,{seller:'x'})
  db.prepare('INSERT INTO products VALUES(?,?,0)').run('r6','VARIANT')
  assert.deepEqual(rows('all'),[['BACK','r6',1],['STAY','r6',0]])
  assert.deepEqual(rows('added'),[['ASIN3','r4',1],['BACK','r5',1]])
  assert.deepEqual(rows('removed'),[['ASIN3','r5',1],['BACK','r3',1],['GONE','boundary',0]])
  assert.deepEqual(rows('removed',1,1),[['BACK','r3',1]])
  assert.deepEqual(rows('added',1,0,'%3'),[['ASIN3','r4',1]])
  db.close()
})

test('no previous day: do not mark first list all new; use intraday evidence and ignore partial misses', () => {
  const {db,run,rows} = fixture()
  run('too-old','2026-11-16','01',[]); run('r1',d,'01',['A']); run('partial',d,'02',['B'],false)
  assert.deepEqual(rows('all'),[['B','partial',1]]); assert.deepEqual(rows('added'),[['B','partial',1]]); assert.deepEqual(rows('removed'),[])
  run('failed',d,'03',[],true,{error:'failed'}); assert.deepEqual(rows('all'),[]); assert.deepEqual(rows('removed'),[])
  run('r4',d,'04',[]); assert.deepEqual(rows('removed'),[['A','r1',0],['B','partial',1]]); assert.deepEqual(rows('all'),[])
  db.close()
})

test('previous-day events are not counted again; a stable ID breaks equal capture times', () => {
  const {db,run,rows} = fixture()
  run('old',y,'01',['OLD']); run('end',y,'22',[]); run('r-a',d,'05',['B']); run('r-z',d,'05',['A'])
  assert.deepEqual(rows('all'),[['A','r-z',1]]); assert.deepEqual(rows('removed'),[['B','r-a',1]])
  db.close()
})
