import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { makeHarness } from './harness.mts';
const {test,finish}=makeHarness('tt238-receipt-provenance');
const dir=mkdtempSync(join(tmpdir(),'tt238-')), id=`tt238-fixture-${process.pid}`, script=resolve('scripts',`${id}.mts`), receipt=resolve('docs/test-results',`${id}.json`);
const run=(extra:Record<string,string>={})=>spawnSync('bash',['scripts/run-fast.sh',id,id],{cwd:process.cwd(),env:{...process.env,JOBS:'2',FAST_LOG_DIR:join(dir,'logs'),TT238_MARKER:join(dir,'marker'),...extra},encoding:'utf8',timeout:30000});
const outputs=(stdout:string)=>{const match=/^Full pure suite logs: (.+)$/m.exec(stdout);assert.ok(match,stdout);return match[1];};
try {
 mkdirSync(resolve('docs/test-results'),{recursive:true});
 writeFileSync(script,`import { existsSync, writeFileSync } from 'node:fs';\nimport { makeHarness } from './harness.mts';\nconst {test,finish}=makeHarness('${id}');\nif (!existsSync(process.env.TT238_MARKER!)) {writeFileSync(process.env.TT238_MARKER!,'1'); await test('actual case',{},()=>{}); finish();} else {console.log('  ✓ actual case'); console.log('1 passed, 0 failed');}\n`,{flag:'wx'});
 await test('a second invocation without finish cannot inherit the first receipt',{},()=>{
  const result=run();assert.equal(result.status,0,result.stdout+result.stderr);const files=readdirSync(outputs(result.stdout)).filter(s=>s.endsWith('.receipt.json'));assert.equal(files.length,1,`expected only the invocation that finished to write a receipt: ${files}`);
 });
 await test('partial harness runs do not create occurrence receipts',{},()=>{
  rmSync(join(dir,'marker'),{force:true});const result=run({HARNESS_ONLY:'actual'});assert.equal(result.status,0,result.stdout+result.stderr);assert.equal(readdirSync(outputs(result.stdout)).filter(s=>s.endsWith('.receipt.json')).length,0);
 });
 await test('normal repeated executions both write their own receipts',{},()=>{
  writeFileSync(script,`import { makeHarness } from './harness.mts'; const {test,finish}=makeHarness('${id}'); await test('actual case',{},()=>{}); finish();\n`);
  const result=run();assert.equal(result.status,0,result.stdout+result.stderr);const out=outputs(result.stdout), files=readdirSync(out).filter(s=>s.endsWith('.receipt.json'));assert.equal(files.length,2);for(const f of files){const r=JSON.parse(readFileSync(join(out,f),'utf8'));assert.equal(r.suite,id);assert.equal(r.results.length,1);assert.equal(r.results[0].pass,true);}
 });
 await test('preexisting occurrence receipt cannot be overwritten',{},()=>{
  const path=join(dir,'collision.json');writeFileSync(path,'original');
  const result=spawnSync(process.execPath,['--use-system-ca','--experimental-strip-types','--no-warnings','--import','./scripts/register-hook.mjs',script],{cwd:process.cwd(),env:{...process.env,FAST_RECEIPT_PATH:path,FAST_RECEIPT_SUITE:id},encoding:'utf8',timeout:15000});
  assert.notEqual(result.status,0,result.stdout+result.stderr);assert.equal(readFileSync(path,'utf8'),'original');
 });
}finally{rmSync(script,{force:true});rmSync(receipt,{force:true});rmSync(dir,{recursive:true,force:true});finish();}
