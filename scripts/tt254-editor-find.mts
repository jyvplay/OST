import assert from "node:assert/strict";
import { makeHarness } from "./harness.mts";
import { EDITOR_FIND_LIMIT, findMatches, replaceAll, replaceOne } from "../src/lib/editor-find.ts";
const { test, finish } = makeHarness("tt254-editor-find");
await test("Unicode expansion before a match never shifts its offset", {}, () => {
  assert.deepEqual(findMatches("İ x X", "x").map(m => [m.index, m.length]), [[2,1],[4,1]]);
  assert.equal(replaceAll("İ x X", "x", "!").text, "İ ! !");
});
await test("simple Unicode folding uses original positions", {}, () => {
  assert.equal(replaceAll("K k K", "k", "!").text, "! ! !");
  assert.equal(replaceAll("K k K", "k", "!", true).text, "K ! K");
  assert.equal(findMatches("ß", "ss").length, 0);
});
await test("literal special characters, slashes, newlines and backslashes", {}, () => {
  for (const q of [".*", "[x]", "\\", "a\nb", "/", "$"]) {
    assert.equal(replaceAll(`before ${q} after`, q, "$&").text, "before $& after");
  }
});
await test("line and column account for newlines inside prior match", {}, () => {
  assert.deepEqual(findMatches("a\nb!a\nb", "a\nb").map(m => [m.line,m.column]), [[1,1],[2,3]]);
});
await test("astral text preserves UTF-16 positions and selected length", {}, () => {
  assert.deepEqual(findMatches("😀x 😀X", "😀x").map(m => [m.index,m.length,m.column]), [[0,3,1],[4,3,5]]);
  assert.equal(replaceOne("😀x 😀X", "😀x", "z", 2).text, "😀x z");
});
await test("non-overlapping matches and nth bounds", {}, () => {
  assert.equal(replaceAll("aaaaa", "aa", "X").text, "XXa");
  assert.equal(replaceOne("aaaaa", "aa", "X", 3).count, 0);
  assert.throws(() => findMatches("abc", ""), /Type something/);
});
await test("limit is exact and overflow refuses replacement rather than partial mutation", {}, () => {
  assert.equal(findMatches("x".repeat(EDITOR_FIND_LIMIT), "x").length, EDITOR_FIND_LIMIT);
  assert.throws(() => replaceAll("x".repeat(EDITOR_FIND_LIMIT + 1), "x", "y"), /narrow the search/);
});
await test("line positions agree with independent prefix oracle", {}, () => {
  let seed = 9; const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  for (let trial = 0; trial < 100; trial++) {
    let text = ""; for (let i = 0; i < 500; i++) text += ["a", "b", "\n", "İ", "😀"][next() % 5];
    for (const m of findMatches(text, "a")) {
      const prefix = text.slice(0,m.index);
      assert.equal(m.line, prefix.split("\n").length);
      assert.equal(m.column, m.index - prefix.lastIndexOf("\n"));
      assert.equal(text.slice(m.index,m.index+m.length), "a");
    }
  }
});
finish();
