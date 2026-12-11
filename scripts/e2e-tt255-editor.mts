import assert from "node:assert/strict";
import { launchChromium } from "./browser-launch.mts";
import { makeHarness } from "./harness.mts";
if (process.env.TT89_DISPOSABLE_DATABASE !== "1" || !process.env.DATABASE_URL || !process.env.BASE) throw new Error("Exclusive disposable server/database and BASE required");
const base = process.env.BASE;
const { test, finish } = makeHarness("e2e-tt255-editor");
async function request(method: string, path: string, data?: unknown) {
  const response = await fetch(base + path, {method, headers:{"content-type":"application/json"}, body:data === undefined ? undefined : JSON.stringify(data)});
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  return response.json();
}
const path = `/tt255-editor-${process.pid}.txt`;
const browser = await launchChromium();
let context: Awaited<ReturnType<typeof browser.newContext>> | undefined;
try {
  await request("POST", "/api/fs", {op:"write", path, content:"İ x X\n😀x", reason:"e2e-tt255"});
  const row = await request("GET", "/api/state?id=default");
  await request("PUT", "/api/state", {id:"default", revision:Number(row.row?.revision ?? 1)+1000, state:{windows:[{id:"tt255",module:"editor",title:"Editor",x:20,y:20,w:1200,h:850,z:10,workspace:1,props:{path}}],focus:"tt255",workspaces:[{id:1,name:"Main"}],activeWorkspace:1,nextZ:30}});
  context = await browser.newContext({viewport:{width:1400,height:1000}});
  const page = await context.newPage(); page.setDefaultTimeout(20000);
  await page.goto(base,{waitUntil:"domcontentloaded"});
  const win = page.locator('[data-win-id="tt255"]');
  const area = win.locator("textarea").first();
  await area.waitFor();
  await page.waitForFunction(() => (document.querySelector('[data-win-id="tt255"] textarea') as HTMLTextAreaElement)?.value === "İ x X\n😀x");
  await test("Unicode search selects exact original text after expanding case fold", {}, async () => {
    await win.getByLabel("Find text").fill("x");
    await area.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0,0));
    await win.getByRole("button",{name:"Next match"}).click();
    assert.deepEqual(await area.evaluate((el: HTMLTextAreaElement) => [el.selectionStart,el.selectionEnd,el.value.slice(el.selectionStart,el.selectionEnd)]),[2,3,"x"]);
    await win.getByRole("button",{name:"Next match"}).click();
    assert.deepEqual(await area.evaluate((el: HTMLTextAreaElement) => [el.selectionStart,el.selectionEnd,el.value.slice(el.selectionStart,el.selectionEnd)]),[4,5,"X"]);
  });
  await test("replace changes the selected second match, not the first", {}, async () => {
    await win.getByLabel("Replace with").fill("!");
    await win.getByRole("button",{name:"Replace",exact:true}).click();
    await page.waitForFunction(() => (document.querySelector('[data-win-id="tt255"] textarea') as HTMLTextAreaElement)?.value === "İ x !\n😀x");
    assert.deepEqual(await area.evaluate((el: HTMLTextAreaElement) => [el.selectionStart,el.selectionEnd]),[5,5]);
    await area.fill("İ x X\n😀x");
  });
  await test("replace all changes only matching original characters", {}, async () => {
    await win.getByLabel("Replace with").fill("!");
    await win.getByRole("button",{name:"Replace all",exact:true}).click();
    await page.waitForFunction(() => (document.querySelector('[data-win-id="tt255"] textarea') as HTMLTextAreaElement)?.value === "İ ! !\n😀!");
  });
  await test("over limit replace refuses without altering the buffer", {}, async () => {
    const text = "x".repeat(10001);
    await area.fill(text);
    await win.getByRole("button",{name:"Replace all",exact:true}).click();
    assert.equal(await area.inputValue(),text);
    assert.match(await win.getByRole("status").last().innerText(), /narrow the search/);
  });
} finally {
  await context?.close(); await browser.close();
}
finish();
