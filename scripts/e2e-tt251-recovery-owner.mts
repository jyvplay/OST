import assert from 'node:assert/strict';
import { expect } from 'playwright/test';
import { disposableShell } from './tt132-fixture.mts';
import { makeHarness } from './harness.mts';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Workbook } from '../src/lib/formula/engine.ts';
import { workbookToJson } from '../src/lib/formula/workbook-json.ts';
import { writeXlsxWorkbook } from '../src/lib/formula/xlsx.ts';
import { sealDraft, packDraftText } from '../src/lib/office/draft-seal.ts';
import { draftPathFor, encodeDraft } from '../src/lib/doc-lifecycle.ts';

const fx = await disposableShell(), {test,finish} = makeHarness('e2e-tt251-recovery-owner');
const cleanup: string[] = [], stamp=Date.now();
try {
 const dir=mkdtempSync(join(tmpdir(),'tt251-')); let doc: Uint8Array; let originalDoc: Uint8Array;
 try { const file=join(dir,'doc.docx'); execFileSync('/home/user/tools/venv/bin/python',['-c',"import docx,sys; d=docx.Document(); d.add_paragraph('TT251 recovered content'); d.save(sys.argv[1])",file]); doc=readFileSync(file); execFileSync('/home/user/tools/venv/bin/python',['-c',"import docx,sys; d=docx.Document(); d.add_paragraph('TT251 original content'); d.save(sys.argv[1])",file]); originalDoc=readFileSync(file); } finally { rmSync(dir,{recursive:true,force:true}); }
 const wb=new Workbook(); wb.sheet().setCell(0,0,'251'); wb.recalculate();
 const originalWb=new Workbook(); originalWb.sheet().setCell(0,0,'1'); originalWb.recalculate();
 const sheet=writeXlsxWorkbook(originalWb);
 const draftSheet=await packDraftText(JSON.stringify({workbook:workbookToJson(wb),active:'Sheet1'}));
 for (const kind of ['writer','sheet'] as const) {
  const paths=[0,1].map(i=>`/Documents/tt251-${kind}-${i}-${stamp}.${kind==='writer'?'docx':'xlsx'}`);
  for (const path of paths) {
   const dp=draftPathFor(kind,path); cleanup.push(path,dp);
   await fx.api('POST','/api/fs',{op:'upload',path,content:Buffer.from(kind==='writer'?originalDoc:sheet).toString('base64'),mime:'application/octet-stream'});
   const payload=sealDraft(kind==='writer'?doc:draftSheet,{password:'draft-password',key:null});
   await fx.api('POST','/api/fs',{op:'write',path:dp,content:encodeDraft({v:1,kind,path,title:'test',savedAt:Date.now(),baseSha:null,encoding:'sealed',payload}),reason:'recovery-draft'});
  }
  for (const target of ['active','queued'] as const) await test(`${kind}: closing ${target} recovery owner preserves the other`,{},async()=>{
   const state=await fx.api<{row?:{revision?:number}}>('GET','/api/state?id=default');
   await fx.api('PUT','/api/state',{id:'default',revision:Number(state.row?.revision??1)+1000,state:{windows:paths.map((path,i)=>({id:`w${i+1}`,module:kind,title:kind,x:18+i*100,y:16+i*60,w:900,h:810,z:10+i,workspace:1,props:{path}})),focus:'w2',workspaces:[{id:1,name:'Main'}],activeWorkspace:1,nextZ:30}});
   const ctx=await fx.context(),page=await ctx.newPage();try {
    await fx.ready(page,kind); const wins=[1,2].map(i=>page.locator(`[data-win-id="w${i}"]`));
    for(const w of wins) await expect(w.getByTestId('recover-restore')).toBeVisible({timeout:25000});
    await wins[0].getByTestId('recover-restore').evaluate((el:HTMLElement)=>el.click());
    const prompt=page.getByTestId('ask-dialog'); await expect(prompt).toBeVisible();
    await wins[1].getByTestId('recover-restore').evaluate((el:HTMLElement)=>el.click());
    await expect(page.getByTestId('ask-waiting')).toHaveText('1 more waiting');
    const oldId=await prompt.getAttribute('data-ask-id'); const closing=target==='active'?0:1, other=1-closing;
    await wins[closing].getByRole('button',{name:'Close window'}).first().evaluate((el:HTMLElement)=>el.click());
    await expect(wins[closing]).toHaveCount(0);
    await expect(prompt.locator('h2')).toContainText(paths[other].split('/').pop()!);
    if(target==='active') assert.notEqual(await prompt.getAttribute('data-ask-id'),oldId);
    else {assert.equal(await prompt.getAttribute('data-ask-id'),oldId); await expect(page.getByTestId('ask-waiting')).toHaveCount(0);}
    await prompt.getByTestId('ask-input-value').fill('draft-password'); await prompt.getByTestId('ask-input-value').press('Enter');
    await expect(prompt).toHaveCount(0,{timeout:25000});
    if(kind==='writer') await expect(wins[other].getByTestId('writer-body')).toContainText('TT251 recovered content',{timeout:25000});
    else await expect(wins[other].locator('[data-cell="A1"]')).toHaveText('251',{timeout:25000});
    await expect(wins[other].getByTestId(kind==='writer'?'writer-status':'sheet-status')).toContainText(/restored/i,{timeout:25000});
    const remaining=await fx.api<{node?:unknown}>('GET',`/api/fs?op=read&path=${encodeURIComponent(draftPathFor(kind,paths[closing]))}`); assert.ok(remaining.node,'closed owner draft must survive');
   } finally {await ctx.close();}
  });
  // Held-out attack: a live owner must be able to retry after wrong password and Escape.
  await test(`${kind}: live owner can cancel and retry recovery`,{},async()=>{
   const state=await fx.api<{row?:{revision?:number}}>('GET','/api/state?id=default');
   await fx.api('PUT','/api/state',{id:'default',revision:Number(state.row?.revision??1)+1000,state:{windows:[{id:'w1',module:kind,title:kind,x:18,y:16,w:900,h:810,z:10,workspace:1,props:{path:paths[0]}}],focus:'w1',workspaces:[{id:1,name:'Main'}],activeWorkspace:1,nextZ:30}});
   const ctx=await fx.context(), page=await ctx.newPage(); try {
    await fx.ready(page,kind); const win=page.locator('[data-win-id="w1"]'), restore=win.getByTestId('recover-restore'), prompt=page.getByTestId('ask-dialog');
    await expect(restore).toBeVisible({timeout:25000}); await restore.click(); await expect(prompt).toBeVisible();
    await prompt.getByTestId('ask-input-value').fill('wrong'); await prompt.getByTestId('ask-input-value').press('Enter');
    await expect(prompt.getByTestId('ask-error')).toBeVisible(); await page.keyboard.press('Escape');
    await expect(prompt).toHaveCount(0); await expect(restore).toBeVisible(); await restore.click();
    await prompt.getByTestId('ask-input-value').fill('draft-password'); await prompt.getByTestId('ask-input-value').press('Enter');
    await expect(win.getByTestId(kind==='writer'?'writer-status':'sheet-status')).toContainText(/restored/i,{timeout:25000});
    if(kind==='writer') await expect(win.getByTestId('writer-body')).toContainText('TT251 recovered content');
    else await expect(win.locator('[data-cell="A1"]')).toHaveText('251');
   } finally { await ctx.close(); }
  });
 }
} finally {for(const path of cleanup) await fx.api('POST','/api/fs',{op:'purge',path}).catch(()=>{}); await fx.close(); finish();}
