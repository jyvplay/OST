import assert from 'node:assert/strict';
import { makeHarness } from './harness.mts';
if(process.env.TT89_DISPOSABLE_DATABASE!=='1'||!process.env.DATABASE_URL||!process.env.BASE)throw new Error('Exclusive disposable server/database required');
const {test,finish}=makeHarness('tt243-routine-compare'),base=process.env.BASE;
async function req(method:string,body?:unknown){const r=await fetch(base+'/api/routines',{method,headers:{'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:await r.json()};}
const made=await req('POST',{name:`TT243 ${Date.now()}`,trigger:'manual',actions:[{cmd:'open',arg:'notes'}]});if(made.status!==200)throw new Error('fixture creation failed');const id:number=made.body.row.id;
const enabled=async()=>{const r=await req('GET');return r.body.rows.find((x:{id:number})=>x.id===id)?.enabled;};
try{
 await test('stale observed state cannot overwrite a newer different state',{},async()=>{await req('PATCH',{id,enabled:true});assert.equal((await req('PATCH',{id,enabled:false,expectedEnabled:true})).status,200);assert.equal((await req('PATCH',{id,enabled:true,expectedEnabled:true})).status,409);assert.equal(await enabled(),false);});
 await test('two real concurrent changes from the same state have one winner',{},async()=>{await req('PATCH',{id,enabled:true});const rs=await Promise.all([req('PATCH',{id,enabled:false,expectedEnabled:true}),req('PATCH',{id,enabled:false,expectedEnabled:true})]);assert.deepEqual(rs.map(r=>r.status).sort(),[200,409]);assert.equal(await enabled(),false);});
 await test('invalid precondition is rejected without mutation',{},async()=>{await req('PATCH',{id,enabled:true});for(const expectedEnabled of [null,'true',0,{},[]]){assert.equal((await req('PATCH',{id,enabled:false,expectedEnabled})).status,400);assert.equal(await enabled(),true);}});
 await test('conditional missing row conflicts without changing another row',{},async()=>{await req('PATCH',{id,enabled:true});const r=await req('PATCH',{id:2147483647,enabled:false,expectedEnabled:true});assert.equal(r.status,409);assert.equal(await enabled(),true);});
 await test('legacy clients without precondition remain supported',{},async()=>{assert.equal((await req('PATCH',{id,enabled:false})).status,200);assert.equal(await enabled(),false);});
 await test('changed then restored boolean is an ABA boundary, not a revision',{},async()=>{await req('PATCH',{id,enabled:true});await req('PATCH',{id,enabled:false});await req('PATCH',{id,enabled:true});assert.equal((await req('PATCH',{id,enabled:false,expectedEnabled:true})).status,200);assert.equal(await enabled(),false);});
 await test('same-value updates do not advance an implicit version',{},async()=>{await req('PATCH',{id,enabled:true});const rs=await Promise.all([req('PATCH',{id,enabled:true,expectedEnabled:true}),req('PATCH',{id,enabled:true,expectedEnabled:true})]);assert.deepEqual(rs.map(r=>r.status).sort(),[200,200]);});
}finally{await fetch(`${base}/api/routines?id=${id}`,{method:'DELETE'});finish();}
