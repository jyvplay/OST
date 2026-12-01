import assert from 'node:assert/strict';
import { askForm, askText, answerAsk, cancelAllAsks, currentAsk, askQueueLength } from '../src/lib/ask.ts';
import { makeHarness } from './harness.mts';
const {test,finish}=makeHarness('tt249-ask-abort');
try {
 await test('pre-aborted request never enters the queue',{},async()=>{const a=new AbortController();a.abort();const p=askText('cancelled','',{signal:a.signal});try{assert.equal(askQueueLength(),0);assert.equal(await p,null);}finally{cancelAllAsks();}});
 await test('aborting the queued owner leaves the active owner untouched',{},async()=>{const a=new AbortController(),b=new AbortController();const p=askText('first','',{signal:a.signal}),q=askText('second','',{signal:b.signal});const id=currentAsk()!.id;b.abort();assert.equal(await q,null);assert.equal(currentAsk()!.id,id);answerAsk(id,{value:'yes'});assert.equal(await p,'yes');assert.equal(askQueueLength(),0);});
 await test('aborting the active owner reveals the next request',{},async()=>{const a=new AbortController();const p=askText('first','',{signal:a.signal}),q=askText('second');a.abort();assert.equal(await p,null);assert.equal(currentAsk()!.title,'second');answerAsk(currentAsk()!.id,{value:'ok'});assert.equal(await q,'ok');});
 await test('abort inside validation cannot remove a different queued request',{},async()=>{const a=new AbortController();const p=askForm({title:'first',fields:[{name:'x',label:'x'}],signal:a.signal,validate:()=>{a.abort();return null;}});const q=askText('second');answerAsk(currentAsk()!.id,{x:'x'});assert.equal(await p,null);assert.equal(currentAsk()?.title,'second');answerAsk(currentAsk()!.id,{value:'ok'});assert.equal(await q,'ok');});
 await test('abort after settlement cannot cancel a later request',{},async()=>{const a=new AbortController();const p=askText('first','',{signal:a.signal});answerAsk(currentAsk()!.id,{value:'done'});assert.equal(await p,'done');const q=askText('second');a.abort();assert.equal(currentAsk()?.title,'second');answerAsk(currentAsk()!.id,null);assert.equal(await q,null);});
}finally{cancelAllAsks();finish();}
