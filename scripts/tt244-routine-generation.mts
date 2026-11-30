import assert from 'node:assert/strict';
import pg from 'pg';
import { readFile } from 'node:fs/promises';
import { makeHarness } from './harness.mts';
if(process.env.TT89_DISPOSABLE_DATABASE!=='1'||!process.env.DATABASE_URL||!process.env.BASE)throw new Error('Exclusive disposable database and server required');
const {test,finish}=makeHarness('tt244-routine-generation'),base=process.env.BASE,db=new pg.Client({connectionString:process.env.DATABASE_URL});
async function req(method:string,body?:unknown){const r=await fetch(base+'/api/routines',{method,headers:{'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:await r.json()};}
await db.connect();const made=await req('POST',{name:`TT244 ${Date.now()}`,trigger:'manual',actions:[{cmd:'open',arg:'notes'}]});if(made.status!==200)throw new Error('fixture failed');const id:number=made.body.row.id;
async function row(){return (await req('GET')).body.rows.find((r:{id:number})=>r.id===id);}
async function generation(){const v=(await row()).generation;assert.match(v??'',/^[0-9a-f-]{36}$/i,'missing generation');return v;}
async function change(enabled:boolean,g:string){const r=await fetch(base+'/api/routines/guarded',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id,enabled,generation:g})});return {status:r.status,body:await r.json()};}
try{
 await test('guarded toggle changes the row and rotates its generation',{},async()=>{await req('PATCH',{id,enabled:true});const g=await generation(),r=await change(false,g);assert.equal(r.status,200);const next=await generation();assert.notEqual(next,g);assert.equal((await row()).enabled,false);});
 await test('ABA through legacy HTTP writes invalidates the earlier generation',{},async()=>{await req('PATCH',{id,enabled:true});const g=await generation();await req('PATCH',{id,enabled:false});await req('PATCH',{id,enabled:true});assert.equal((await change(false,g)).status,409);assert.equal((await row()).enabled,true);});
 await test('ordinary SQL writer and same-value updates rotate generation',{},async()=>{const g=await generation();await db.query('UPDATE routines SET enabled=enabled WHERE id=$1',[id]);assert.notEqual(await generation(),g);assert.equal((await change(false,g)).status,409);});
 await test('disabled guard fails closed even with the current generation',{},async()=>{const g=await generation();let disabled=false;try{await db.query('ALTER TABLE routines DISABLE TRIGGER ost_routine_generation_guard');disabled=true;assert.equal((await change(false,g)).status,409);}finally{if(disabled)await db.query('ALTER TABLE routines ENABLE TRIGGER ost_routine_generation_guard');}});
 await test('malformed token is rejected without changing the row',{},async()=>{const before=await row();assert.equal((await change(!before.enabled,'invalid')).status,400);assert.deepEqual(await row(),before);});
 await test('two concurrent writes using one generation have one winner',{},async()=>{await req('PATCH',{id,enabled:true});const g=await generation(),result=await Promise.all([change(false,g),change(false,g)]);assert.deepEqual(result.map(x=>x.status).sort(),[200,409]);assert.equal((await row()).enabled,false);});
 await test('reinstalling the migration invalidates previously observed tokens',{},async()=>{const before=await row(),g=await generation();await db.query(await readFile(new URL('../src/db/migrations/tt244-routine-generation.sql',import.meta.url),'utf8'));const after=await row();assert.notEqual(after.generation,g);assert.equal(after.enabled,before.enabled);assert.equal((await change(!before.enabled,g)).status,409);});
}finally{await fetch(`${base}/api/routines?id=${id}`,{method:'DELETE'});await db.end();finish();}
