import assert from 'node:assert/strict';
import { expect } from 'playwright/test';
import { disposableShell } from './tt132-fixture.mts';
import { makeHarness } from './harness.mts';
import { Workbook } from '../src/lib/formula/engine.ts';
import { writeXlsxWorkbook } from '../src/lib/formula/xlsx.ts';
import { encryptOffice } from '../src/lib/office/offcrypto.ts';

const fx=await disposableShell(),{test,finish}=makeHarness('e2e-tt248-sheet-stale-load');
const path=`/Documents/tt248-${Date.now()}.xlsx`;
async function deadline<T>(promise:Promise<T>):Promise<T>{let timer:ReturnType<typeof setTimeout>;try{return await Promise.race([promise,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error('request not captured')),12000);})]);}finally{clearTimeout(timer!);}}
try {
 const wb=new Workbook();wb.sheet().setCell(0,0,'1');wb.recalculate();
 await fx.api('POST','/api/fs',{op:'upload',path,content:Buffer.from(encryptOffice(writeXlsxWorkbook(wb),'test-password')).toString('base64'),mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
 for(const stage of ['import','read'] as const) await test(`a delayed encrypted ${stage} cannot open a password dialog after its window closes`,{},async()=>{
  const current=await fx.api<{row?:{revision?:number}}>('GET','/api/state?id=default');
  await fx.api('PUT','/api/state',{id:'default',revision:Number(current.row?.revision??1)+1000,state:{windows:[{id:'w1',module:'sheet',title:'Spreadsheet',x:18,y:16,w:1150,h:810,z:10,workspace:1,props:{path}}],focus:'w1',workspaces:[{id:1,name:'Main'}],activeWorkspace:1,nextZ:30}});
  const ctx=await fx.context(),page=await ctx.newPage();let release!:()=>void,captured!:()=>void;
  const hold=new Promise<void>(r=>release=r),seen=new Promise<void>(r=>captured=r);const pending:Promise<void>[]=[];let n=0;
  try {
   await page.addInitScript(()=>{(window as unknown as {tt248Asks:number}).tt248Asks=0;new MutationObserver(()=>{if(document.querySelector('[data-testid="ask-dialog"]'))(window as unknown as {tt248Asks:number}).tt248Asks++;}).observe(document,{childList:true,subtree:true});});
   await page.route(stage==='import'?'**/api/sheet':'**/api/fs?*',async route=>{
    const req=route.request(),u=new URL(req.url());
    const match=stage==='import' ? req.method()==='POST'&&req.postDataJSON()?.op==='importXlsx'&&req.postDataJSON()?.path===path : req.method()==='GET'&&u.searchParams.get('op')==='read'&&u.searchParams.get('path')===path;
    if(!match)return route.continue();
    const work=(async()=>{const response=await route.fetch();assert.equal(stage==='import'?response.status()>=400:response.status()===200,true);n++;captured();await hold;await route.fulfill({response});})();pending.push(work);await work;
   });
   await fx.ready(page,'sheet');await deadline(seen);
   await page.locator('[data-win-id="w1"]').getByRole('button',{name:'Close window'}).first().click();
   await expect(page.locator('[data-win-id="w1"]')).toHaveCount(0);
   release();await Promise.all(pending);assert.ok(n>=1);
   // Bound the absence observation after the real response is delivered.
   await page.waitForTimeout(1000);
   assert.equal(await page.evaluate(()=>(window as unknown as {tt248Asks:number}).tt248Asks),0);
   await expect(page.getByTestId('ask-dialog')).toHaveCount(0);
  }finally{release();await ctx.close();}
 });
}finally{await fx.api('POST','/api/fs',{op:'purge',path}).catch(()=>{});await fx.close();finish();}
