import assert from "node:assert/strict";
import { makeHarness } from "./harness.mts";
import { replaceSelectedOrFirst } from "../src/lib/editor-find.ts";
const {test,finish}=makeHarness("tt255-editor-selection");
await test("selected Unicode-folded occurrence is replaced, preserving preceding text",{},()=>{
  const r=replaceSelectedOrFirst("İ x X 😀x","x","!",4,5);
  assert.deepEqual(r,{text:"İ x ! 😀x",count:3,index:2,caret:5});
});
await test("partial and stale selections fall back to the first occurrence",{},()=>{
  assert.equal(replaceSelectedOrFirst("ab ab","ab","X",4,5).text,"X ab");
  assert.equal(replaceSelectedOrFirst("ab ab","ab","X",90,92).text,"X ab");
});
await test("literal empty and supplementary replacement produce correct caret",{},()=>{
  assert.equal(replaceSelectedOrFirst("a a","a","😀",2,3).caret,4);
  assert.equal(replaceSelectedOrFirst("a a","a","",2,3).text,"a ");
  assert.equal(replaceSelectedOrFirst("a a","z","!",1,1).count,0);
});
await test("case and overflow are checked before any replacement",{},()=>{
  assert.equal(replaceSelectedOrFirst("a A","a","!",2,3,true).text,"! A");
  assert.throws(()=>replaceSelectedOrFirst("a".repeat(10001),"a","!",0,1),/narrow the search/);
  assert.throws(()=>replaceSelectedOrFirst("a","","!",0,1),/Type something/);
});
finish();
