import assert from 'node:assert/strict';
import { expect } from 'playwright/test';
import { disposableShell } from './tt132-fixture.mts';
import { makeHarness } from './harness.mts';
import { Workbook } from '../src/lib/formula/engine.ts';
import { writeXlsxWorkbook } from '../src/lib/formula/xlsx.ts';
import { encryptOffice } from '../src/lib/office/offcrypto.ts';
const fx=await disposableShell(),{test,finish}=makeHarness('e2e-tt249-prompt-owner');
const stamp=Date.now(),paths=[`/Documents/tt249-a-${stamp}.xlsx`,`/Documents/tt249-b-${stamp}.xlsx`];
try {
 const wb=new Workbook();wb.sheet().setCell(0,0,'1');wb.recalculate();const bytes=Buffer.from(encryptOffice(writeXlsxWorkbook(wb),'test-password')).toString('base64');
 for(const path of paths)await fx.api('POST','/api/fs',{op:'upload',path,content:bytes,mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
 const state=await fx.api<{row?:{revision?:number}}>('GET','/api/state?id=default');
 await fx.api('PUT','/api/state',{id:'default',revision:Number(state.row?.revision??1)+1000,state:{windows:paths.map((path,i)=>({id:`w${i+1}`,module:'sheet',title:'Spreadsheet',x:18+i*100,y:16+i*60,w:900,h:810,z:10+i,workspace:1,props:{path}})),focus:'w2',workspaces:[{id:1,name:'Main'}],activeWorkspace:1,nextZ:30}});
 await test('closing one owner cancels only its open or queued prompt',{},async()=>{
  const ctx=await fx.context(),page=await ctx.newPage();try{
   await fx.ready(page,'sheet');const prompt=page.getByTestId('ask-dialog');await expect(prompt).toBeVisible({timeout:25000});
   // Both genuine sheets must have queued a password prompt before the attack.
   await expect(page.getByTestId('ask-waiting')).toHaveText('1 more waiting',{timeout:25000});
   const title=await prompt.locator('h2').innerText();const active=paths.findIndex(p=>title.includes(p.split('/').pop()!));assert.ok(active>=0);
   const other=1-active;const oldId=await prompt.getAttribute('data-ask-id');
   // Dispatch the real close control programmatically because the modal correctly blocks pointer access behind it.
   await page.locator(`[data-win-id="w${active+1}"]`).getByRole('button',{name:'Close window'}).first().evaluate((button:HTMLElement)=>button.click());
   await expect(page.locator(`[data-win-id="w${active+1}"]`)).toHaveCount(0);
   await expect(prompt.locator('h2')).toContainText(paths[other].split('/').pop()!);
   assert.notEqual(await prompt.getAttribute('data-ask-id'),oldId);
   await prompt.getByTestId('ask-input-value').fill('test-password');await prompt.getByTestId('ask-input-value').press('Enter');
   await expect(prompt).toHaveCount(0,{timeout:25000});
   await expect(page.locator(`[data-win-id="w${other+1}"]`).getByTestId('sheet-status')).toContainText('password-protected',{timeout:25000});
  }finally{await ctx.close();}
 });
}finally{for(const path of paths)await fx.api('POST','/api/fs',{op:'purge',path}).catch(()=>{});await fx.close();finish();}
