/** Independent CPython csv reader/writer, deterministic generated fixtures. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { parseCsv, writeCsv } from '../src/lib/csv.ts';
import { makeHarness } from './harness.mts';
const { test, finish } = makeHarness('tt256-csv-oracle');
await test('generated CSV agrees with Python csv in both directions', {}, () => {
  let seed = 256;
  const rand = (n: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n);
  const chars = ['a', ',', '"', '\n', '\r', ' ', 'é', '😀', '='];
  const books: string[][][] = [];
  for (let i = 0; i < 300; i++) {
    const rows: string[][] = [];
    for (let r = 0, nr = 1 + rand(5); r < nr; r++) {
      const row: string[] = [];
      for (let c = 0, nc = 1 + rand(5); c < nc; c++) {
        let v = ''; for (let j = 0, len = rand(12); j < len; j++) v += chars[rand(chars.length)];
        row.push(v);
      }
      rows.push(row);
    }
    books.push(rows);
  }
  const python = `import csv, io, json, sys\nbooks=json.load(sys.stdin)\nout=[]\nfor rows in books:\n s=io.StringIO(newline=''); csv.writer(s, lineterminator='\\r\\n').writerows(rows)\n out.append(s.getvalue())\njson.dump(out, sys.stdout, ensure_ascii=False)`;
  const p = spawnSync('python3', ['-c', python], {input: JSON.stringify(books), encoding:'utf8', maxBuffer: 10_000_000});
  assert.equal(p.status, 0, p.stderr);
  const encoded: string[] = JSON.parse(p.stdout);
  for (let i = 0; i < books.length; i++) assert.deepEqual(parseCsv(encoded[i], {delimiter:','}).rows, books[i], `Python writer case ${i}`);
  const reader = `import csv,io,json,sys\nitems=json.load(sys.stdin)\njson.dump([list(csv.reader(io.StringIO(s,newline=''))) for s in items],sys.stdout,ensure_ascii=False)`;
  const q = spawnSync('python3', ['-c', reader], {input:JSON.stringify(books.map(rows => writeCsv(rows,{guardFormulas:false}).text)),encoding:'utf8',maxBuffer:10_000_000});
  assert.equal(q.status, 0, q.stderr);
  assert.deepEqual(JSON.parse(q.stdout), books);
});
finish();
