import assert from 'node:assert/strict';
import { expect } from 'playwright/test';
import { disposableShell } from './tt132-fixture.mts';
import { makeHarness } from './harness.mts';
const {test,finish}=makeHarness('e2e-tt240-routine-toggle');
const fx=await disposableShell();let id=0;
try {
 const name=`TT240 toggle ${Date.now()}`;
 const created=await fx.api<{row:{id:number}}>('POST','/api/routines',{name,trigger:'manual',actions:[{cmd:'open',arg:'notes'}]});id=created.row.id;
 await fx.windows('routines');const context=await fx.context();const page=await context.newPage();await fx.ready(page,'routines');
 const row=page.locator('.fs-row').filter({has:page.getByText(name,{exact:true})});
 await test('real UI toggle updates the selected database row in both directions',{},async()=>{
  await expect(row).toHaveCount(1);await row.getByRole('button',{name:'Disable',exact:true}).click();await expect(row.getByRole('button',{name:'Enable',exact:true})).toBeVisible();
  let rows=await fx.api<{rows:{id:number;enabled:boolean}[]}>('GET','/api/routines');assert.equal(rows.rows.find(r=>r.id===id)?.enabled,false);
  await row.getByRole('button',{name:'Enable',exact:true}).click();await expect(row.getByRole('button',{name:'Disable',exact:true})).toBeVisible();
  rows=await fx.api('GET','/api/routines');assert.equal(rows.rows.find(r=>r.id===id)?.enabled,true);
 });
 await test('deleted row is not reported as toggled and uncertainty remains visible after refresh',{},async()=>{
  await fx.api('DELETE',`/api/routines?id=${id}`);const response=page.waitForResponse(r=>r.url().endsWith('/api/routines/guarded')&&r.request().method()==='POST');
  await row.getByRole('button',{name:'Disable',exact:true}).click();assert.equal((await response).status(),409);
  await expect(page.getByRole('alert').filter({hasText:`Change to "${name}" was not confirmed`})).toBeVisible();await expect(row).toHaveCount(0);
 });
 await context.close();
}finally{if(id)await fx.api('DELETE',`/api/routines?id=${id}`);await fx.close();finish();}
