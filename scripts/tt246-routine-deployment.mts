import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { makeHarness } from './harness.mts';

if (process.env.TT89_DISPOSABLE_DATABASE !== '1' || !process.env.DATABASE_URL || !process.env.BASE) throw new Error('Exclusive disposable database and server required');
const db = new pg.Client({connectionString: process.env.DATABASE_URL});
const {test, finish} = makeHarness('tt246-routine-deployment');
const migration = await readFile(new URL('../src/db/migrations/tt244-routine-generation.sql', import.meta.url), 'utf8');
const base = process.env.BASE;
async function request(path:string, body:unknown) {
  const r = await fetch(base + path, {method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(body)});
  return {status:r.status, body:await r.json()};
}
await db.connect();
let id=0;
try {
  const made=await request('/api/routines',{name:`TT246 ${Date.now()}`,trigger:'manual',actions:[{cmd:'open',arg:'notes'}]});
  assert.equal(made.status,200); id=made.body.row.id;
  await test('migration repairs an existing nullable UUID column and absent default',{},async()=>{
    try {
      await db.query('ALTER TABLE public.routines ALTER COLUMN generation DROP NOT NULL, ALTER COLUMN generation DROP DEFAULT');
      await db.query('UPDATE public.routines SET generation=NULL WHERE id=$1',[id]);
      await db.query(migration);
      const meta=await db.query("SELECT attnotnull, pg_get_expr(adbin,adrelid) AS def FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attrelid='public.routines'::regclass AND a.attname='generation'");
      assert.equal(meta.rows[0].attnotnull,true); assert.match(meta.rows[0].def??'',/gen_random_uuid\(\)/);
      const row=await db.query('SELECT generation FROM public.routines WHERE id=$1',[id]); assert.ok(row.rows[0].generation);
      const created=await request('/api/routines',{name:`TT246 legacy insert ${Date.now()}`,trigger:'manual',actions:[{cmd:'open',arg:'notes'}]});
      assert.equal(created.status,200); assert.ok(created.body.row.generation);
      await fetch(`${base}/api/routines?id=${created.body.row.id}`,{method:'DELETE'});
    } finally {
      // Restore the sandbox even against an older migration that doesn't repair it.
      await db.query('UPDATE public.routines SET generation=gen_random_uuid() WHERE generation IS NULL');
      await db.query('ALTER TABLE public.routines ALTER COLUMN generation SET DEFAULT gen_random_uuid(), ALTER COLUMN generation SET NOT NULL');
      await db.query(migration);
    }
  });
  await test('incompatible existing column aborts migration without rewriting row data',{},async()=>{
    const before=(await db.query('SELECT generation::text AS generation,enabled FROM public.routines WHERE id=$1',[id])).rows[0];
    try {
      await db.query('ALTER TABLE public.routines ALTER COLUMN generation DROP DEFAULT, ALTER COLUMN generation TYPE text USING generation::text');
      await assert.rejects(db.query(migration), /generation must be a writable uuid column/);
      await db.query('ROLLBACK');
      assert.deepEqual((await db.query('SELECT generation,enabled FROM public.routines WHERE id=$1',[id])).rows[0],before);
    } finally {
      await db.query('ROLLBACK');
      await db.query('ALTER TABLE public.routines ALTER COLUMN generation TYPE uuid USING generation::uuid');
      await db.query(migration);
    }
  });
  await test('conditional lookalike trigger is rejected rather than silently allowing ABA',{},async()=>{
    const before=(await db.query('SELECT generation,enabled FROM public.routines WHERE id=$1',[id])).rows[0];
    try {
      await db.query('DROP TRIGGER ost_routine_generation_guard ON public.routines');
      await db.query('CREATE TRIGGER ost_routine_generation_guard BEFORE INSERT OR UPDATE ON public.routines FOR EACH ROW WHEN (false) EXECUTE FUNCTION public.ost_routine_generation_guard_fn()');
      const r=await request('/api/routines/guarded',{id,enabled:!before.enabled,generation:before.generation});
      assert.equal(r.status,409);
      const after=(await db.query('SELECT generation,enabled FROM public.routines WHERE id=$1',[id])).rows[0];
      assert.deepEqual(after,before);
    } finally { await db.query(migration); }
  });
  await test('column-specific lookalike trigger is rejected',{},async()=>{
    const before=(await db.query('SELECT generation,enabled FROM public.routines WHERE id=$1',[id])).rows[0];
    try {
      await db.query('DROP TRIGGER ost_routine_generation_guard ON public.routines');
      await db.query('CREATE TRIGGER ost_routine_generation_guard BEFORE INSERT OR UPDATE OF enabled ON public.routines FOR EACH ROW EXECUTE FUNCTION public.ost_routine_generation_guard_fn()');
      const r=await request('/api/routines/guarded',{id,enabled:!before.enabled,generation:before.generation});
      assert.equal(r.status,409);
      assert.deepEqual((await db.query('SELECT generation,enabled FROM public.routines WHERE id=$1',[id])).rows[0],before);
    } finally { await db.query(migration); }
  });
} finally {
  if(id) await fetch(`${base}/api/routines?id=${id}`,{method:'DELETE'});
  await db.end(); finish();
}
