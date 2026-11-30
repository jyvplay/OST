import assert from 'node:assert/strict';
import { expect } from 'playwright/test';
import { disposableShell } from './tt132-fixture.mts';
import { makeHarness } from './harness.mts';
if (!process.env.TT246_OLD_BASE) throw new Error('TT246_OLD_BASE must point to the actual previous-version server on the same exclusive disposable DB');
const old=process.env.TT246_OLD_BASE, fx=await disposableShell(),{test,finish}=makeHarness('e2e-tt246-rolling');
let id=0;
try {
 const name=`TT246 rolling ${Date.now()}`;
 const made=await fx.api<{row:{id:number;generation:string}}>('POST','/api/routines',{name,trigger:'manual',actions:[{cmd:'open',arg:'notes'}]});id=made.row.id;
 await test('previous server returns no generation, rejects guarded route, and legacy writes rotate current generation',{},async()=>{
  const read=await fetch(old+'/api/routines'), data=await read.json();assert.equal(read.status,200);
  const prior=data.rows.find((r:{id:number})=>r.id===id);assert.ok(prior);assert.equal(Object.hasOwn(prior,'generation'),false);
  const response=await fetch(old+'/api/routines/guarded',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id,enabled:false,generation:made.row.generation})});
  assert.equal(response.status,404);
  const patch=await fetch(old+'/api/routines',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({id,enabled:false})});assert.equal(patch.status,200);
  const now=await fx.api<{rows:{id:number;generation:string;enabled:boolean}[]}>('GET','/api/routines');const row=now.rows.find(r=>r.id===id)!;assert.equal(row.enabled,false);assert.notEqual(row.generation,made.row.generation);
 });
 await test('current browser disables toggling when actual previous server provides the list',{},async()=>{
  await fx.windows('routines');const context=await fx.context(),page=await context.newPage();let writes=0;
  try {
   await page.route('**/api/routines',async route=>{
    if(route.request().method()!=='GET'){writes++;return route.continue();}
    const response=await route.fetch({url:old+'/api/routines'});await route.fulfill({response});
   });
   await page.route('**/api/routines/guarded',async route=>{writes++;await route.continue();});
   await fx.ready(page,'routines');const row=page.locator('.fs-row').filter({has:page.getByText(name,{exact:true})});
   await expect(row.getByRole('button',{name:'Enable',exact:true})).toBeDisabled();
   await expect(page.getByRole('alert').filter({hasText:'Routine toggles unavailable'})).toBeVisible();
   assert.equal(writes,0);
  } finally {await context.close();}
 });
} finally {if(id)await fx.api('DELETE',`/api/routines?id=${id}`);await fx.close();finish();}
