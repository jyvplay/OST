import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { needsCsvFormulaPrefix } from '../src/lib/csv-formula.ts';
import { writeCsv, unescapeFormulaCell } from '../src/lib/csv.ts';
import { emptyContact, toCsv } from '../src/lib/contacts-core.ts';
import { makeHarness } from './harness.mts';
const { test, finish } = makeHarness('tt257-csv-safety');
const dangerous = ['=1+1','+1','-2','@SUM(A1)','\tplain','\rplain','\nplain',' \tplain','  =1+1',' \t-1+cmd','＝1+1',' ＋1','－2','＠x','\uFEFF=1', '=1,"\n+2'];
const safe = ['', 'plain', 'hello,=1', 'ordinary - note', "'already text", '😀'];
await test('guard classification includes controls, whitespace and locale variants', {}, () => {
  for (const s of dangerous) assert.equal(needsCsvFormulaPrefix(s), true, JSON.stringify(s));
  for (const s of safe) assert.equal(needsCsvFormulaPrefix(s), false, JSON.stringify(s));
});
await test('independent Python CSV parser preserves cells and prefix through both exports', {}, () => {
  const values = [...dangerous, ...safe];
  const file = writeCsv([values]);
  const book = values.map((value, i) => ({ ...emptyContact(String(i)), fn:value }));
  const contactFile = toCsv(book);
  const python = `import csv,io,json,sys\na,b=json.load(sys.stdin)\nprint(json.dumps([list(csv.reader(io.StringIO(x,newline=''))) for x in (a,b)]))`;
  const p = spawnSync('python3', ['-c', python], {input: JSON.stringify([file.text, contactFile]), encoding:'utf8'});
  assert.equal(p.status, 0, p.stderr);
  const [generic, contacts]: string[][][] = JSON.parse(p.stdout);
  const expected = values.map(v => needsCsvFormulaPrefix(v) ? "'" + v : v);
  assert.deepEqual(generic, [expected]);
  assert.deepEqual(contacts.slice(1).map(row => row[0]), expected);
  assert.deepEqual(file.guarded, dangerous.map((_, col) => ({row:0,col})));
  for (const v of dangerous) assert.equal(unescapeFormulaCell("'" + v), v);
});
await test('opt out and alternate delimiters remain explicit', {}, () => {
  assert.equal(writeCsv([['=1+1']], {guardFormulas:false}).text, '=1+1\r\n');
  assert.equal(writeCsv([['a;b', ' =1']], {delimiter:';'}).text, '"a;b";\' =1\r\n');
});
finish();
