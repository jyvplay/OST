// Reproducible microbenchmark, not a browser or whole-gate benchmark.
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { findMatches } from "../src/lib/editor-find.ts";
function previous(text: string, query: string) {
  const hay = text.toLowerCase(), needle = query.toLowerCase();
  const out: Array<[number,number,number]> = []; let from = 0;
  for (;;) {
    const index = hay.indexOf(needle, from); if (index < 0) break;
    const before = text.slice(0,index);
    out.push([index,before.split("\n").length,index-before.lastIndexOf("\n")]);
    from = index + needle.length; if (out.length >= 10000) break;
  }
  return out;
}
const text = ("some ordinary words on a line with x\n".repeat(8000));
const old = () => previous(text,"x");
const current = () => findMatches(text,"x").map(m => [m.index,m.line,m.column]);
assert.deepEqual(current(), old());
old(); current();
function sample(fn: () => unknown) { const a:number[]=[]; for (let i=0;i<5;i++) { const start=performance.now(); fn(); a.push(performance.now()-start); } return a.sort((a,b)=>a-b); }
const a=sample(old), b=sample(current);
console.log(JSON.stringify({node:process.version, inputUtf16:text.length, matches:8000, samples:5, oldMs:a, currentMs:b, medianSpeedup:a[2]/b[2]},null,2));
