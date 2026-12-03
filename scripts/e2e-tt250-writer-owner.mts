import assert from 'node:assert/strict';
import { expect } from 'playwright/test';
import { disposableShell } from './tt132-fixture.mts';
import { makeHarness } from './harness.mts';
import { execFileSync } from 'node:child_process';
import { mkdtempSync,readFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encryptOffice } from '../src/lib/office/offcrypto.ts';
const fx=await disposableShell(),{test,finish}=makeHarness('e2e-tt250-writer-owner');
const stamp=Date.now(),paths=[`/Documents/tt250-a-${stamp}.docx`,`/Documents/tt250-b-${stamp}.docx`];
try {
 const dir=mkdtempSync(join(tmpdir(),'tt250-'));let plain:Uint8Array;try{const file=join(dir,'input.docx');execFileSync('/home/user/tools/venv/bin/python',['-c',"import docx,sys; d=docx.Document(); d.add_paragraph('TT250 document'); d.save(sys.argv[1])",file]);plain=readFileSync(file);}finally{rmSync(dir,{recursive:true,force:true});}const bytes=Buffer.from(encryptOffice(plain,'test-password')).toString('base64');
 for(const path of paths)await fx.api('POST','/api/fs',{op:'upload',path,content:bytes,mime:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
 for(const target of ['active','queued'] as const) await test(`closing the ${target} writer preserves the other prompt`,{},async()=>{
 const state=await fx.api<{row?:{revision?:number}}>('GET','/api/state?id=default');
 await fx.api('PUT','/api/state',{id:'default',revision:Number(state.row?.revision??1)+1000,state:{windows:paths.map((path,i)=>({id:`w${i+1}`,module:'writer',title:'Writer',x:18+i*100,y:16+i*60,w:900,h:810,z:10+i,workspace:1,props:{path}})),focus:'w2',workspaces:[{id:1,name:'Main'}],activeWorkspace:1,nextZ:30}});
  const ctx=await fx.context(),page=await ctx.newPage();try{
   await fx.ready(page,'writer');const prompt=page.getByTestId('ask-dialog');await expect(prompt).toBeVisible({timeout:25000});
   // Both genuine writers must have queued a password prompt before the attack.
   await expect(page.getByTestId('ask-waiting')).toHaveText('1 more waiting',{timeout:25000});
   const title=await prompt.locator('h2').innerText();const active=paths.findIndex(p=>title.includes(p.split('/').pop()!));assert.ok(active>=0);
   const closing=target==='active'?active:1-active, other=1-closing;const oldId=await prompt.getAttribute('data-ask-id');
   // Dispatch the real close control programmatically because the modal correctly blocks pointer access behind it.
   await page.locator(`[data-win-id="w${closing+1}"]`).getByRole('button',{name:'Close window'}).first().evaluate((button:HTMLElement)=>button.click());
   await expect(page.locator(`[data-win-id="w${closing+1}"]`)).toHaveCount(0);
   await expect(prompt.locator('h2')).toContainText(paths[other].split('/').pop()!);
   if(target==='active')assert.notEqual(await prompt.getAttribute('data-ask-id'),oldId);
   else {assert.equal(await prompt.getAttribute('data-ask-id'),oldId);await expect(page.getByTestId('ask-waiting')).toHaveCount(0);}
   await prompt.getByTestId('ask-input-value').fill('test-password');await prompt.getByTestId('ask-input-value').press('Enter');
   await expect(prompt).toHaveCount(0,{timeout:25000});
   await expect(page.locator(`[data-win-id="w${other+1}"]`).getByTestId('writer-body')).toContainText('TT250 document',{timeout:25000});
  }finally{await ctx.close();}
 });
}finally{for(const path of paths)await fx.api('POST','/api/fs',{op:'purge',path}).catch(()=>{});await fx.close();finish();}
