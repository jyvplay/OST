import assert from 'node:assert/strict';
import { expect } from 'playwright/test';
import pg from 'pg';
import { disposableShell } from './tt132-fixture.mts';
import { makeHarness } from './harness.mts';
const {test,finish}=makeHarness('e2e-tt242-routine-warnings'),fx=await disposableShell();
const ids:number[]=[], stamp=Date.now(), names=['A','B','C'].map(x=>`TT242 ${x} ${stamp}`);
try {
 for(const name of names){const v=await fx.api<{row:{id:number}}>('POST','/api/routines',{name,trigger:'manual',actions:[{cmd:'open',arg:'notes'}]});ids.push(v.row.id);}
 await fx.windows('routines');const context=await fx.context(),page=await context.newPage();await fx.ready(page,'routines');
 const row=(i:number)=>page.locator('.fs-row').filter({has:page.getByText(names[i],{exact:true})});
 const warning=(i:number)=>page.getByRole('alert').filter({hasText:`Change to "${names[i]}" was not confirmed`});
 for(let i=0;i<3;i++)await expect(row(i)).toHaveCount(1);
 await test('a successful unrelated toggle does not erase an earlier unconfirmed warning',{},async()=>{
  await fx.api('DELETE',`/api/routines?id=${ids[0]}`);
  const failed=page.waitForResponse(r=>r.url().endsWith('/api/routines/guarded')&&r.request().method()==='POST');await row(0).getByRole('button',{name:'Disable',exact:true}).click();assert.equal((await failed).status(),409);await expect(warning(0)).toBeVisible();
  await row(2).getByRole('button',{name:'Disable',exact:true}).click();await expect(row(2).getByRole('button',{name:'Enable',exact:true})).toBeVisible();
  await expect(warning(0)).toBeVisible();
 });
 await test('independent warnings survive and can be dismissed separately with keyboard',{},async()=>{
  await fx.api('DELETE',`/api/routines?id=${ids[1]}`);
  const failed=page.waitForResponse(r=>r.url().endsWith('/api/routines/guarded')&&r.request().method()==='POST');await row(1).getByRole('button',{name:'Disable',exact:true}).click();assert.equal((await failed).status(),409);
  await expect(warning(0)).toBeVisible();await expect(warning(1)).toBeVisible();
  const dismiss=page.getByRole('button',{name:`Dismiss warning for ${names[0]} (id ${ids[0]})`,exact:false});await dismiss.focus();await dismiss.press('Enter');
  await expect(warning(0)).toHaveCount(0);await expect(warning(1)).toBeVisible();
 });
 await test('two timed-out requests to one routine retain separately dismissible notices',{},async()=>{
  const db=new pg.Client({connectionString:process.env.DATABASE_URL});await db.connect();let locked=false;
  try{
   await db.query('BEGIN');locked=true;await db.query('SELECT id FROM routines WHERE id=$1 FOR UPDATE',[ids[2]]);
   for(let n=1;n<=2;n++){
    await row(2).getByRole('button',{name:'Enable',exact:true}).click();
    await expect(warning(2)).toHaveCount(n,{timeout:16000});
    await expect(row(2).getByRole('button',{name:'Enable',exact:true})).toBeEnabled({timeout:15000});
   }
   const dismiss=page.getByRole('button',{name:`Dismiss warning for ${names[2]} (id ${ids[2]})`,exact:false});await expect(dismiss).toHaveCount(2);
   await dismiss.first().focus();await dismiss.first().press('Space');await expect(warning(2)).toHaveCount(1);await expect(warning(1)).toBeVisible();
   await db.query('COMMIT');locked=false;
   await expect.poll(async()=>Boolean((await db.query('SELECT enabled FROM routines WHERE id=$1',[ids[2]])).rows[0]?.enabled),{timeout:10000}).toBe(true);
  }finally{if(locked)await db.query('ROLLBACK');await db.end();}
 });
 await context.close();
}finally{for(const id of ids)await fx.api('DELETE',`/api/routines?id=${id}`);await fx.close();finish();}
