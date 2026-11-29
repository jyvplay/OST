import assert from 'node:assert/strict';
import { makeHarness } from './harness.mts';
if (process.env.TT89_DISPOSABLE_DATABASE !== '1' || !process.env.DATABASE_URL || !process.env.BASE) throw new Error('Exclusive disposable database and server required');
const { test, finish }=makeHarness('tt240-routine-patch');
const base=process.env.BASE;
async function req(method:string,path:string,body?:unknown){const r=await fetch(base+path,{method,headers:{'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:await r.json()};}
const created=await req('POST','/api/routines',{name:`tt240-${Date.now()}`,trigger:'manual',actions:[{cmd:'open',arg:'notes'}]});
if(created.status!==200 || !Number.isSafeInteger(created.body.row?.id))throw new Error(`fixture creation failed: ${JSON.stringify(created)}`);
const id:number=created.body.row.id;
const get=async()=>{const r=await req('GET','/api/routines');return r.body.rows.find((x:{id:number})=>x.id===id);};
try {
 await test('missing enabled must not disable an existing routine',{},async()=>{assert.equal((await req('PATCH','/api/routines',{id,enabled:true})).status,200);const r=await req('PATCH','/api/routines',{id});assert.equal(r.status,400);assert.equal((await get()).enabled,true);});
 await test('nonboolean enabled cannot be coerced',{},async()=>{for(const enabled of ['false',null,0,1,{},[]]){const r=await req('PATCH','/api/routines',{id,enabled});assert.equal(r.status,400,JSON.stringify(enabled));assert.equal((await get()).enabled,true);}});
 await test('invalid id must be rejected without mutation',{},async()=>{for(const value of [-1,0,1.5,'1',true,2147483648,null]){const r=await req('PATCH','/api/routines',{id:value,enabled:false});assert.equal(r.status,400,JSON.stringify(value));assert.equal((await get()).enabled,true);}});
 await test('a missing row is not reported as updated',{},async()=>{const r=await req('PATCH','/api/routines',{id:2147483647,enabled:false});assert.equal(r.status,404);assert.equal((await get()).enabled,true);});
 await test('true and false both change the actual row',{},async()=>{for(const enabled of [false,true]){const r=await req('PATCH','/api/routines',{id,enabled});assert.equal(r.status,200);assert.equal((await get()).enabled,enabled);}});
 await test('valid toggle does not alter another routine',{},async()=>{
  const other=await req('POST','/api/routines',{name:`tt240-other-${Date.now()}`,trigger:'manual',actions:[{cmd:'open',arg:'notes'}]});assert.equal(other.status,200);const otherId=other.body.row.id;
  try{assert.equal((await req('PATCH','/api/routines',{id,enabled:false})).status,200);const all=await req('GET','/api/routines');assert.equal(all.body.rows.find((r:{id:number})=>r.id===otherId).enabled,true);assert.equal((await get()).enabled,false);}finally{await req('DELETE',`/api/routines?id=${otherId}`);}
 });
}finally{await req('DELETE',`/api/routines?id=${id}`);finish();}
