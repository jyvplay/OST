import assert from 'node:assert/strict';
import { parseCsv, writeCsv, csvPreview, CSV_MAX_BYTES, CSV_MAX_FIELD, CSV_MAX_ROWS } from '../src/lib/csv.ts';
import { makeHarness } from './harness.mts';
const { test, finish } = makeHarness('tt256-csv');
await test('empty last cells and blank rows survive serialization', {}, () => {
  for (const rows of [[['']], [['a'], ['']], [['a'], [''], ['']], [['a','']], [['','b']], [['x\ny'], ['']]]) {
    assert.deepEqual(parseCsv(writeCsv(rows, {guardFormulas:false}).text, {delimiter:','}).rows, rows);
  }
  assert.deepEqual(parseCsv('', {delimiter:','}).rows, []);
  assert.deepEqual(parseCsv('""', {delimiter:','}).rows, [['']]);
});
await test('row limit is exact and detects only omitted rows', {}, () => {
  for (const [input, limit, rows, truncated] of [
    ['a\nb\n', 1, [['a']], true], ['a\n', 1, [['a']], false],
    ['a', 0, [], true], ['', 0, [], false], ['a\n\n', 1, [['a']], true],
    ['a\nb', 1, [['a']], true], ['a\n""', 1, [['a']], true],
  ] as const) {
    const r = parseCsv(input, {delimiter:',', limitRows:limit});
    assert.deepEqual(r.rows, rows); assert.equal(r.truncated, truncated);
  }
  for (const limitRows of [-1, 1.5, NaN, CSV_MAX_ROWS + 1]) assert.throws(() => parseCsv('a', {limitRows}));
});
await test('field limit covers quoted, unquoted and literal quotes', {}, () => {
  assert.equal(parseCsv('x'.repeat(CSV_MAX_FIELD)).rows[0][0].length, CSV_MAX_FIELD);
  assert.throws(() => parseCsv('x'.repeat(CSV_MAX_FIELD + 1)));
  assert.throws(() => parseCsv('"' + 'x'.repeat(CSV_MAX_FIELD + 1) + '"'));
  assert.throws(() => parseCsv('"' + '""'.repeat(CSV_MAX_FIELD + 1) + '"')); 
});
await test('UTF-8 byte count and preview omissions', {}, () => {
  assert.equal(parseCsv('\uFEFFé😀').bytes, 9);
  assert.throws(() => parseCsv('é'.repeat(CSV_MAX_BYTES / 2 + 1)), /byte limit/);
  assert.deepEqual(csvPreview([['a','b'], ['1','2','3']], 1, 1), {rows:[['a']], hiddenRows:1, hiddenCols:2, columnWidths:[4]});
  assert.equal(csvPreview([], 0, 0).hiddenCols, 0);
});
finish();
