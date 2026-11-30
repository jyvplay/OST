import assert from 'node:assert/strict';
import { expect } from 'playwright/test';
import pg from 'pg';
import { disposableShell } from './tt132-fixture.mts';
import { makeHarness } from './harness.mts';
const {test,finish}=makeHarness('e2e-tt241-routine-timeout');
const fx=await disposableShell(), db=new pg.Client({connectionString:process.env.DATABASE_URL});let id=0, locked=false;
try {
 await db.connect();const name=`TT241 timeout ${Date.now()}`;
 const result=await fx.api<{row:{id:number}}>('POST','/api/routines',{name,trigger:'manual',actions:[{cmd:'open',arg:'notes'}]});id=result.row.id;
 await fx.windows('routines');const context=await fx.context(), page=await context.newPage();await fx.ready(page,'routines');
 const row=page.locator('.fs-row').filter({has:page.getByText(name,{exact:true})});await expect(row).toHaveCount(1);
 await test('a real blocked update times out, warns, and can still commit later',{},async()=>{
  await db.query('BEGIN');locked=true;await db.query('SELECT id FROM routines WHERE id=$1 FOR UPDATE',[id]);
  try {
   const pending=page.waitForRequest(r=>r.url().endsWith('/api/routines/guarded') && r.method()==='POST');
   await row.getByRole('button',{name:'Disable',exact:true}).click();await pending;
   // PostgreSQL confirms another session is waiting on this transaction, not a fabricated network response.
   await expect.poll(async()=>Number((await db.query('SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))',[db.processID])).rows[0].n),{timeout:5000}).toBeGreaterThan(0);
   await expect(row.getByRole('button',{name:'Disable',exact:true})).toBeDisabled();
   await expect(page.getByRole('alert').filter({hasText:`Change to "${name}" was not confirmed`})).toBeVisible({timeout:16000});
   await expect(page.getByRole('alert').filter({hasText:'may still complete'})).toBeVisible();
   await expect(row.getByRole('button',{name:'Disable',exact:true})).toBeEnabled({timeout:15000});
   await db.query('COMMIT');locked=false;
   await expect.poll(async()=>Boolean((await db.query('SELECT enabled FROM routines WHERE id=$1',[id])).rows[0]?.enabled),{timeout:10000}).toBe(false);
   await expect(page.getByRole('alert').filter({hasText:'may still complete'})).toBeVisible();
  } finally { if(locked){await db.query('ROLLBACK');locked=false;} }
 });
 await context.close();
}finally{if(locked)await db.query('ROLLBACK');if(id)await fx.api('DELETE',`/api/routines?id=${id}`);await db.end();await fx.close();finish();}
