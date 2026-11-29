import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { makeHarness } from './harness.mts';
const {test,finish}=makeHarness('tt237-duplicate-audit');
const root=mkdtempSync(join(tmpdir(),'tt237-audit-')), gate=join(root,'gate'), pure=join(gate,'pure','run'), receipts=join(root,'docs','test-results');
const auditor=resolve('scripts/review-gate-logs.mjs');
mkdirSync(pure,{recursive:true});mkdirSync(receipts,{recursive:true});mkdirSync(join(root,'scripts'),{recursive:true});writeFileSync(join(root,'scripts','review-gate-logs.mjs'),readFileSync(auditor));
const at=new Date().toISOString(), saved=(suite:string)=>JSON.stringify({suite,at,results:[{suite,name:'case',pass:true}]});
for(const suite of ['dupe','tt126-regressions','a','b']){writeFileSync(join(root,'scripts',suite+'.mts'),`makeHarness("${suite}");\n`);writeFileSync(join(receipts,suite+'.json'),saved(suite));}
writeFileSync(join(root,'scripts','run-gate.sh'),'PURE="dupe dupe"\nLANE_A="a"\nLANE_B="b"\n');
const body='  ✓ case\n1 passed, 0 failed\n';
writeFileSync(join(pure,'dupe.log'),body);for(const n of ['tt126-regressions','a','b'])writeFileSync(join(gate,n+'.log'),body);
const main=join(root,'main.log'),metrics=join(root,'metrics.json'),output=join(root,'out.json');
writeFileSync(main,`Full suite logs: ${gate}\nFull pure suite logs: ${pure}\nGATE PASSED\n`);
writeFileSync(metrics,JSON.stringify({exitCode:0,log:main,startedAt:new Date(Date.now()-60000).toISOString(),finishedAt:new Date(Date.now()+60000).toISOString()}));
const run=()=>spawnSync(process.execPath,[auditor,main,metrics,output],{cwd:root,encoding:'utf8',timeout:15000});
try {
 await test('duplicate canonical log alone cannot prove two executions',{},()=>{const result=run();assert.notEqual(result.status,0,`auditor incorrectly accepted one reused log: ${result.stdout}`);});
 await test('separate logs and receipts are independently required',{},()=>{
  for(const id of ['101','102']){writeFileSync(join(pure,`dupe.${id}.log`),body);writeFileSync(join(pure,`dupe.${id}.receipt.json`),saved('dupe'));}
  const ok=run();assert.equal(ok.status,0,ok.stdout+ok.stderr);const result=JSON.parse(readFileSync(output,'utf8'));const two=result.records.filter((r:{suite:string;lane:string})=>r.suite==='dupe'&&r.lane==='pure');assert.equal(two.length,2);assert.notEqual(two[0].path,two[1].path);assert.notEqual(two[0].receiptPath,two[1].receiptPath);
  writeFileSync(join(pure,'dupe.102.receipt.json'),JSON.stringify({suite:'dupe',at,results:[{suite:'dupe',name:'different',pass:true}]}));const tampered=run();assert.notEqual(tampered.status,0,'re-audit must reject a changed occurrence receipt');
  rmSync(join(pure,'dupe.102.receipt.json'));const fail=run();assert.notEqual(fail.status,0,fail.stdout+fail.stderr);
  writeFileSync(join(pure,'dupe.102.receipt.json'),saved('dupe'));writeFileSync(join(pure,'dupe.102.log'),'1 passed, 0 failed\n');
  const changed=run();assert.notEqual(changed.status,0,'missing individual passing case line must fail audit');
 });
}finally{rmSync(root,{recursive:true,force:true});finish();}
