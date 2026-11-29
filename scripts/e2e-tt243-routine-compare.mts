import assert from 'node:assert/strict';
import { expect } from 'playwright/test';
import { disposableShell } from './tt132-fixture.mts';
import { makeHarness } from './harness.mts';
const fx=await disposableShell(),{test,finish}=makeHarness('e2e-tt243-routine-compare');let id=0;
try{
 const name=`TT243 compare ${Date.now()}`;const created=await fx.api<{row:{id:number}}>('POST','/api/routines',{name,trigger:'manual',actions:[{cmd:'open',arg:'notes'}]});id=created.row.id;
 await fx.windows('routines');const c1=await fx.context(),c2=await fx.context(),p1=await c1.newPage(),p2=await c2.newPage();await fx.ready(p1,'routines');await fx.ready(p2,'routines');
 const row=(p:typeof p1)=>p.locator('.fs-row').filter({has:p.getByText(name,{exact:true})});
 await test('two real panels reject a stale toggle and preserve the first change',{},async()=>{
  await expect(row(p1).getByRole('button',{name:'Disable',exact:true})).toBeVisible();await expect(row(p2).getByRole('button',{name:'Disable',exact:true})).toBeVisible();
  await row(p1).getByRole('button',{name:'Disable',exact:true}).click();await expect(row(p1).getByRole('button',{name:'Enable',exact:true})).toBeVisible();
  await expect(row(p2).getByRole('button',{name:'Disable',exact:true})).toBeVisible();const response=p2.waitForResponse(r=>r.url().endsWith('/api/routines')&&r.request().method()==='PATCH');
  await row(p2).getByRole('button',{name:'Disable',exact:true}).click();assert.equal((await response).status(),409);
  await expect(p2.getByRole('alert').filter({hasText:`Change to "${name}" was not confirmed`})).toBeVisible();
  await expect(row(p2).getByRole('button',{name:'Enable',exact:true})).toBeVisible();const rows=await fx.api<{rows:{id:number;enabled:boolean}[]}>('GET','/api/routines');assert.equal(rows.rows.find(r=>r.id===id)?.enabled,false);
 });
 await c1.close();await c2.close();
}finally{if(id)await fx.api('DELETE',`/api/routines?id=${id}`);await fx.close();finish();}
