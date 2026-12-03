"use client";
/**
 * Writer (TT46) — on-device WYSIWYG word processor over a lossless WordprocessingML engine.
 * - .docx opens, edits and saves in the browser (no server round-trip of document content); untouched parts and
 *   paragraphs are written back byte-for-byte, edited paragraphs keep every property the editor does not change.
 * - Paged view (page size/margins from the document), headers/footers with PAGE/NUMPAGES, footnotes, comments,
 *   tracked changes (accept/reject all), lists, tables, images, hyperlinks, styles, find/replace, undo/redo,
 *   page setup, print/PDF, navigation pane, word count, AutoSave. Legacy .fdoc files still open.
 */
import { AppBanner, BannerGroup } from "@/components/AppBanner";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fz, useUiUnit } from "@/lib/uiscale";
import { api, post } from "@/lib/api";
import { toB64, fromB64 } from "@/lib/crypto";
import { useShell, type ModuleProps } from "../shell-context";
import { Badge, Btn } from "../ui";
import { RecoveryBanner, openSealedWithPrompt, useDocLifecycle, useRecoveryOffer } from "../doc-lifecycle-ui";
import { restoredProtection, sealDraft } from "@/lib/office/draft-seal";
import { askPassword, isEncryptedOffice, lockedProtection, saveBlocked, sealPackage, unlockOffice, type Protection } from "@/lib/office/unlock";
import { allParas, blankWord, effectivePara, makeImage, paraText, readWord, resizeImage, writeWord, type Block, type Para, type Tok, type WordDoc } from "@/lib/office/wordml";
import * as E from "@/lib/office/wordedit";
import { wordConversionLoss, wordToMarkdown, wordToText } from "@/lib/office/convert-word";
import { markdownToDocx } from "@/lib/office/md2docx";
import { askExport, downloadAs } from "@/lib/office/export-ask";
import * as WS from "@/lib/office/wordspell";
import { goalStatus } from "@/lib/word-goal";
import { readingTimeText } from "@/lib/read-time";
import type { Speller } from "@/lib/spell/hunspell";
import { addUserWord, loadSpeller, paintSpell, readSkipUpper, readSpellMode, readUserWords, removeUserWord, SPELL_CSS, writeSkipUpper, writeSpellMode, type SpellMode } from "@/lib/spell/client";
import SpellPanel from "./writer/SpellPanel";
import { addHfPicture, removeHf, setDifferentFirst, setHf, type HfAlign, type HfKind, type HfLine, type HfType } from "@/lib/office/hdrftr";
import type { XEl } from "@/lib/office/xmltree";
import { domToPos, geomOf, makeState, paginate, posToDom, renderBlocks, renderPara, cssFont } from "./writer/view";
import { countableRangeText, countWordDoc, countWriterText } from "@/lib/office/wordcount";

import { fidelity, writerDocumentView, writerToolbarView, writerPaneView, type HeaderFooterView, type WriterUiView, type WriterPaneKind as Panel, type WriterPop } from "@/lib/office/word-ui";
export { fidelity } from "@/lib/office/word-ui";
const MIME_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const FONTS = ["Calibri", "Cambria", "Arial", "Times New Roman", "Georgia", "Verdana", "Courier New", "Consolas", "Segoe UI", "Aptos"];
const SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];
const HIGHLIGHTS = ["yellow", "green", "cyan", "magenta", "red", "lightGray"];

/** hf: header/footer state (parts are replaced, never mutated, by setHf — a shallow copy is a true snapshot) */
interface Snap { blocks: Block[]; sel: E.Range | null; notes?: WordDoc["notes"]; hf?: { parts: Map<string, Block[]>; sect?: XEl; page: WordDoc["page"] } }
// the final sectPr is copy-on-write (hdrftr.editSect / setPageSetup), so the snapshot holds it by reference — a clone would
// not be the node in the restored block list and writeWord would then emit a second <w:sectPr>
const hfSnap = (d: WordDoc): Snap["hf"] => ({ parts: new Map(d.parts), sect: d.finalSect, page: { ...d.page } });

export default function WriterModule({ win }: ModuleProps) {
  const shell = useShell();
  const unit = useUiUnit();
  const [path, setPath] = useState<string>((win.props.path as string) ?? "");
  const docRef = useRef<WordDoc | null>(null);
  /** TT47: set while the open document came from a password-protected file (Fusion decrypts but cannot re-encrypt). */
  /** TT47/48: password protection of the open document (password kept in this window's memory only). */
  const encRef = useRef<Protection | null>(null);
  const [locked, setLocked] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const [noteGen, setNoteGen] = useState(0);
  const pagesRef = useRef<HTMLDivElement | null>(null);
  const selRef = useRef<E.Range | null>(null);
  const pendingFmt = useRef<Record<string, unknown> | null>(null);
  const undo = useRef<Snap[]>([]), redo = useRef<Snap[]>([]);
  const lastTyping = useRef(0);
  const composing = useRef<E.Range | null>(null);
  const [ver, setVer] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState("");
  const [zoom, setZoom] = useState<number | null>(null);
  const [pages, setPages] = useState(1);
  const [layoutGen, setLayoutGen] = useState(0); // TT61: bumps after every relayout (page headers / footers are rebuilt; their spelling marks are repainted)
  const [panel, updatePanel] = useState<Panel>("none");
  const activePanel = useRef<Panel>("none");
  const [wordCountOpen, setWordCountOpen] = useState(false);
  const [wordCountSelection, setWordCountSelection] = useState("");
  const [wordCountTotal, setWordCountTotal] = useState(() => countWriterText(""));
  const [wordCountNotes, setWordCountNotes] = useState(() => countWriterText(""));
  const [wordCountSelected, setWordCountSelected] = useState(() => countWriterText(""));
  const wordCountButtonRef = useRef<HTMLButtonElement | null>(null), wordCountCloseRef = useRef<HTMLButtonElement | null>(null);
  const [pop, updatePop] = useState<WriterPop>("");
  const activePop = useRef<WriterPop>("");
  const [popVal, setPopVal] = useState(""); const [popVal2, setPopVal2] = useState("");
  const [find, setFind] = useState({ q: "", r: "", matchCase: false, wholeWord: false, at: -1 });
  const [imgSel, setImgSel] = useState<{ pid: string; off: number; w: number; h: number } | null>(null);
  const [autosave, setAutosave] = useState(false);
  const [docGen, setDocGen] = useState(0); // bumps when a new document (or page geometry) must be fully rendered
  const hfPushRef = useRef({ top: 0, bottom: 0 }); const [hfPush, setHfPush] = useState({ top: 0, bottom: 0 }); // TT73: room tall headers / footers need
  const [hfGen, setHfGen] = useState(0); // bumps when undo/redo changed headers/footers (the panel reloads; the caret is NOT reset)
  const fileInput = useRef<HTMLInputElement | null>(null), imgInput = useRef<HTMLInputElement | null>(null);
  const z = zoom ?? unit;
  const [view, setView] = useState<WriterUiView | null>(null);
  const publishedUi = useRef<WriterUiView | null>(null);
  const publishedModel = useRef<WordDoc | null>(null), modelIdentity = useRef(0);
  // Model IO and native selection events publish real immutable display data.
  // React does NOT read the mutable WordDoc (or a ref alias) while rendering.
  const publishUi = useCallback((full = true) => {
    const d = docRef.current; if (!d) return;
    const previous = publishedUi.current;
    const replaced = publishedModel.current !== d;
    if (replaced) { publishedModel.current = d; modelIdentity.current++; }
    const snapshot: WriterUiView = {
      identity: modelIdentity.current,
      document: full || replaced || !previous ? writerDocumentView(d) : previous.document,
      toolbar: writerToolbarView(d, selRef.current, pendingFmt.current),
      pane: full || replaced || !previous || previous.pane.kind !== activePanel.current || previous.pane.pop !== activePop.current ? writerPaneView(d, activePanel.current, activePop.current) : previous.pane,
      undoCount: undo.current.length, redoCount: redo.current.length,
      autosaveBlocked: !!(encRef.current && !encRef.current.password),
    };
    publishedUi.current = snapshot; setView(snapshot);
  }, []);
  const setPanel = useCallback((value: Panel) => { activePanel.current = value; updatePanel(value); publishUi(false); }, [publishUi]);
  const setPop = useCallback((value: WriterPop) => { activePop.current = value; updatePop(value); publishUi(false); }, [publishUi]);
  const bump = useCallback(() => { publishUi(); setVer(v => v + 1); }, [publishUi]);

  /* ------------------------------------------------------------ rendering */
  const layoutTimer = useRef<number | null>(null);
  const relayout = useCallback(() => {
    const doc = docRef.current, root = rootRef.current, pg = pagesRef.current;
    if (!doc || !root || !pg) return;
    // TT73: two passes at most — the first measures the rendered headers / footers; when they need more room than the
    // margins give (a logo in the header), the body is paginated again below / above them (Word's rule)
    for (let pass = 0; pass < 2; pass++) {
    const g = geomOf(doc, 24, hfPushRef.current);
    const n = paginate(root, g);
    setPages(n);
    // page boxes + headers/footers
    pg.replaceChildren();
    const hdrRid = (i: number) => (i === 0 && doc.page.titlePg ? doc.page.firstHeaderRid : doc.page.headerRid);
    const ftrRid = (i: number) => (i === 0 && doc.page.titlePg ? doc.page.firstFooterRid : doc.page.footerRid);
    for (let i = 0; i < n; i++) {
      const box = document.createElement("div");
      box.className = "wpage"; box.style.cssText = `position:absolute;left:0;top:${i * (g.pageH + g.gap)}px;width:${g.pageW}px;height:${g.pageH}px`;
      box.dataset.page = String(i + 1);
      for (const [rid, isHdr] of [[hdrRid(i), true], [ftrRid(i), false]] as const) {
        const blocks = rid ? doc.parts.get(rid) : undefined;
        if (!blocks) continue;
        const hf = document.createElement("div");
        hf.className = isHdr ? "whdr" : "wftr"; hf.dataset.rid = rid!;
        hf.style.cssText = `position:absolute;left:${g.left}px;right:${g.right}px;${isHdr ? `top:${doc.page.header / 15}px` : `bottom:${doc.page.footer / 15}px`};pointer-events:none;color:#333`;
        const st = makeState(doc, blocks, false); st.page = { n: i + 1, total: n };
        renderBlocks(st, blocks, hf);
        box.appendChild(hf);
      }
      pg.appendChild(box);
    }
    pg.style.height = `${n * (g.pageH + g.gap)}px`;
    let needTop = 0, needBottom = 0;
    pg.querySelectorAll<HTMLElement>(".whdr").forEach((h) => { needTop = Math.max(needTop, doc.page.header / 15 + h.offsetHeight); });
    pg.querySelectorAll<HTMLElement>(".wftr").forEach((h) => { needBottom = Math.max(needBottom, doc.page.footer / 15 + h.offsetHeight); });
    const next = { top: Math.ceil(needTop), bottom: Math.ceil(needBottom) };
    const cur = hfPushRef.current;
    if (next.top === cur.top && next.bottom === cur.bottom) break;
    hfPushRef.current = next; setHfPush(next);
    }
    setLayoutGen((x) => x + 1);
  }, []);
  const scheduleLayout = useCallback(() => { if (layoutTimer.current) window.clearTimeout(layoutTimer.current); layoutTimer.current = window.setTimeout(relayout, 120); }, [relayout]);

  const renderAll = useCallback(() => {
    const doc = docRef.current, root = rootRef.current;
    if (!doc || !root) return;
    root.querySelectorAll("img").forEach((i) => { if (i.src.startsWith("blob:")) URL.revokeObjectURL(i.src); });
    root.replaceChildren();
    const st = makeState(doc, doc.blocks);
    renderBlocks(st, doc.blocks, root);
    // footnotes / endnotes (view; kept verbatim on save)
    // TT58: only notes still referenced from the text, footnotes first then endnotes, each in reference order
    const notes = doc.notes.filter((n) => st.noteNo.has(`${n.type}:${n.id}`) && allParas(n.blocks).some((p) => paraText(p).trim()))
      .sort((a, b) => (a.type === b.type ? st.noteNo.get(`${a.type}:${a.id}`)! - st.noteNo.get(`${b.type}:${b.id}`)! : a.type === "footnote" ? -1 : 1));
    if (notes.length) {
      const sec = document.createElement("div"); sec.className = "wnotes"; sec.contentEditable = "false";
      const h = document.createElement("div"); h.className = "wnotes-h"; h.textContent = "Notes"; sec.appendChild(h);
      for (const n of notes) {
        const row = document.createElement("div"); row.className = "wnote";
        const num = st.noteNo.get(`${n.type}:${n.id}`);
        const b = document.createElement("sup"); b.textContent = n.type === "endnote" ? toRomanLower(num ?? 0) : String(num ?? n.id); row.appendChild(b);
        const nst = makeState(doc, n.blocks, false);
        const inner = document.createElement("div"); renderBlocks(nst, n.blocks, inner); row.appendChild(inner);
        sec.appendChild(row);
      }
      root.appendChild(sec);
    }
    relayout();
  }, [relayout]);
  const renderParaOnly = useCallback((pid: string) => {
    const doc = docRef.current, root = rootRef.current;
    if (!doc || !root) return;
    const old = root.querySelector(`[data-pid="${pid}"]`);
    const p = E.paraById(doc, pid);
    if (!old || !p) { renderAll(); return; }
    old.replaceWith(renderPara(makeState(doc, doc.blocks), p));
    scheduleLayout();
  }, [renderAll, scheduleLayout]);

  const setSel = useCallback((r: E.Range | null) => {
    selRef.current = r;
    const root = rootRef.current; if (!r || !root) return;
    const a = posToDom(root, r.a), b = posToDom(root, r.b);
    if (!a || !b) return;
    const s = window.getSelection(); if (!s) return;
    try { s.setBaseAndExtent(a.node, a.offset, b.node, b.offset); } catch { /* node detached */ }
    // keep the caret visible
    const el = (b.node.nodeType === 1 ? b.node : b.node.parentElement) as HTMLElement | null;
    el?.scrollIntoView?.({ block: "nearest" });
  }, []);
  const readSel = useCallback((): E.Range | null => {
    const s = window.getSelection(); const root = rootRef.current;
    if (!s || !s.rangeCount || !root || !root.contains(s.anchorNode)) return selRef.current;
    const a = domToPos(s.anchorNode!, s.anchorOffset), b = domToPos(s.focusNode!, s.focusOffset);
    if (!a || !b) return selRef.current;
    return { a, b };
  }, []);
  const curSel = (): E.Range => {
    const r = readSel() ?? selRef.current;
    if (r) return r;
    const ps = allParas(docRef.current!.blocks); const last = ps[ps.length - 1];
    return { a: { pid: last.id, off: E.plen(last) }, b: { pid: last.id, off: E.plen(last) } };
  };
  const collapsed = (r: E.Range) => r.a.pid === r.b.pid && r.a.off === r.b.off;

  /* ------------------------------------------------------------ history */
  const authorName = () => String(shell.settings["profile.name"] ?? "Fusion user");
  const snapshot = (typing = false) => {
    const doc = docRef.current!; const now = Date.now();
    doc.track.author = authorName(); // revisions recorded by this edit carry the profile name (as comments do)
    if (typing && now - lastTyping.current < 1200 && undo.current.length) { lastTyping.current = now; return; }
    lastTyping.current = typing ? now : 0;
    undo.current.push({ blocks: E.cloneBlocks(doc.blocks), sel: selRef.current, hf: hfSnap(doc), notes: doc.notes.slice() });
    if (undo.current.length > 200) undo.current.shift();
    redo.current = [];
  };
  const restore = (from: React.MutableRefObject<Snap[]>, to: React.MutableRefObject<Snap[]>) => {
    const doc = docRef.current!; const s = from.current.pop(); if (!s) return;
    to.current.push({ blocks: E.cloneBlocks(doc.blocks), sel: selRef.current, hf: hfSnap(doc), notes: doc.notes.slice() });
    doc.blocks = s.blocks;
    // TT58: notes are replaced, never mutated, so the array copy restores their text; a restored set is written on save
    if (s.notes && (s.notes.length !== doc.notes.length || s.notes.some((n, i) => n !== doc.notes[i]))) { doc.notes = s.notes; doc.notesTouched = true; }
    if (s.hf) {
      // only touch header/footer state when this step actually changed it: a full re-render (docGen) here would run
      // after setSel below and drop the caret on every ordinary Ctrl+Z (regression caught by e2e-tt46)
      const hfChanged = s.hf.parts.size !== doc.parts.size || [...s.hf.parts].some(([rid, b]) => doc.parts.get(rid) !== b)
        || s.hf.sect !== doc.finalSect;
      if (hfChanged) {
        for (const [rid, b] of s.hf.parts) if (doc.parts.get(rid) !== b) doc.hf.dirty.add(rid);
        doc.parts = new Map(s.hf.parts); doc.finalSect = s.hf.sect; doc.page = { ...s.hf.page };
        setHfGen((g) => g + 1);
      }
    }
    for (const p of allParas(doc.blocks)) p.dirty = true; // conservative: restored paragraphs regenerate (still lossless per run)
    renderAll(); if (s.sel) setSel(s.sel); setDirty(true); bump();
  };
  const changed = (pid?: string, sel?: E.Range | null) => {
    if (pid) renderParaOnly(pid); else renderAll();
    if (sel) setSel(sel);
    setDirty(true); bump();
  };

  /* ------------------------------------------------------------ TT59 spelling */
  const [spellMode, setSpellModeS] = useState<SpellMode>(() => readSpellMode());
  const [skipUpper, setSkipUpperS] = useState<boolean>(() => readSkipUpper());
  const [speller, setSpeller] = useState<Speller | null>(null);
  const [spellErr, setSpellErr] = useState("");
  const [spellGen, setSpellGen] = useState(0);
  const [issues, setIssues] = useState<WS.SpellIssue[]>([]);
  const [spellIdx, setSpellIdx] = useState(0);
  const [userWords, setUserWords] = useState<string[]>(() => readUserWords());
  const [spellMenu, setSpellMenu] = useState<{ x: number; y: number; issue: WS.SpellIssue; sugs: string[] } | null>(null);
  const ignoreAll = useRef(new Set<string>()), ignoreOnce = useRef(new Set<string>());
  const issuesRef = useRef<WS.SpellIssue[]>([]);
  const setSpellMode = (m: SpellMode) => { writeSpellMode(m); setSpellModeS(m); };
  const setSkipUpper = (v: boolean) => { writeSkipUpper(v); setSkipUpperS(v); };
  useEffect(() => {
    if (spellMode !== "fusion" || speller) return;
    let live = true;
    loadSpeller().then((sp) => { if (live) setSpeller(sp); }).catch((e) => { if (live) setSpellErr(`Spelling dictionary could not be loaded: ${(e as Error).message}`); });
    return () => { live = false; };
  }, [spellMode, speller]);
  useEffect(() => {
    const owner = `writer-${win.id}`;
    if (!loaded || spellMode !== "fusion" || !speller) { paintSpell(owner, [], []); const t0 = window.setTimeout(() => { issuesRef.current = []; setIssues([]); }, 0); return () => window.clearTimeout(t0); }
    let recheck = 0;
    const t = window.setTimeout(() => {
      const doc = docRef.current, root = rootRef.current; if (!doc || !root) return;
      // TT60: headers / footers and notes are proofed too (listed after the main text)
      let list = WS.allIssues(doc, speller, { skipUpper, ignoreAll: ignoreAll.current, ignoreOnce: ignoreOnce.current });
      // the word being typed is not flagged while typing continues (Word); TT59 fix: once typing pauses it IS flagged
      // (before, nothing re-ran the check, so a misspelled last word stayed unmarked until the next edit)
      const r = selRef.current; const age = Date.now() - lastTyping.current;
      if (r && r.a.pid === r.b.pid && r.a.off === r.b.off && age < 1500) {
        const n0 = list.length; list = list.filter((i) => !(i.pid === r.a.pid && r.a.off === i.off + i.len));
        if (list.length !== n0) recheck = window.setTimeout(() => setSpellGen((g) => g + 1), 1550 - age);
      }
      issuesRef.current = list; setIssues(list);
    }, 300);
    return () => { window.clearTimeout(t); window.clearTimeout(recheck); };
  }, [ver, docGen, loaded, spellMode, speller, skipUpper, spellGen, win.id]);
  // paint after React committed the issue list (ranges are built from the live DOM)
  useEffect(() => {
    const owner = `writer-${win.id}`, root = rootRef.current;
    if (!root || spellMode !== "fusion") { paintSpell(owner, [], []); return; }
    const mk1 = (host: HTMLElement, i: WS.SpellIssue) => {
      const a = posToDom(host, { pid: i.pid, off: i.off }), b = posToDom(host, { pid: i.pid, off: i.off + i.len });
      if (!a || !b) return null;
      try { const rg = document.createRange(); rg.setStart(a.node, a.offset); rg.setEnd(b.node, b.offset); return rg; } catch { return null; }
    };
    // TT61: a header / footer issue is marked on every page that shows that part (each page has its own rendered copy)
    const mk = (i: WS.SpellIssue): Range[] => {
      const h = i.story ? /^hf:(.+)$/.exec(i.story) : null;
      if (!h) { const rg = mk1(root, i); return rg ? [rg] : []; }
      const hosts = Array.from(pagesRef.current?.querySelectorAll<HTMLElement>(".whdr, .wftr") ?? []).filter((el) => el.dataset.rid === h[1]);
      return hosts.map((el) => mk1(el, i)).filter((x): x is Range => !!x);
    };
    const sp: Range[] = [], rp: Range[] = [], cur: Range[] = [];
    issues.forEach((i) => { for (const rg of mk(i)) (i.kind === "repeat" ? rp : sp).push(rg); });
    if (panel === "spell" && issues.length) cur.push(...mk(issues[Math.min(spellIdx, issues.length - 1)]));
    root.dataset.spellIssues = String(issues.length);
    paintSpell(owner, sp, rp, cur);
  }, [issues, panel, spellIdx, spellMode, win.id, layoutGen]);
  useEffect(() => () => paintSpell(`writer-${win.id}`, [], []), [win.id]);
  const spellContext = (i: WS.SpellIssue) => {
    const p = WS.issuePara(docRef.current!, i); const t = p ? WS.proofText(p).replace(/[\u0000\ufffc]/g, " ") : i.word;
    const b0 = Math.max(0, i.off - 48), a1 = Math.min(t.length, i.off + i.len + 48);
    return { before: (b0 > 0 ? "…" : "") + t.slice(b0, i.off).replace(/^\S*\s/, b0 > 0 ? "" : "$&"), word: t.slice(i.off, i.off + i.len), after: t.slice(i.off + i.len, a1) + (a1 < t.length ? "…" : "") };
  };
  const goIssue = (i: WS.SpellIssue) => {
    // a header / footer / note issue is shown (scrolled to where it is drawn) but the caret stays in the main text
    if (i.story) { rootRef.current?.querySelector(`[data-pid="${i.pid}"]`)?.scrollIntoView({ block: "center" }); return; }
    const r = { a: { pid: i.pid, off: i.off }, b: { pid: i.pid, off: i.off + i.len } };
    rootRef.current?.querySelector(`[data-pid="${i.pid}"]`)?.scrollIntoView({ block: "center" });
    setSel(r);
  };
  const fixIssue = (i: WS.SpellIssue, to: string) => {
    const d = docRef.current!; snapshot();
    const at = WS.fixIssue(d, i, to);
    if (i.story) { changed(); setHfGen((g) => g + 1); } else changed(i.pid, { a: at, b: at });
    setSpellMenu(null);
    setStatus(i.kind === "repeat" ? `Deleted repeated word “${i.word.trim()}”` : `Changed “${i.word}” to “${to}”`);
  };
  const fixAll = (i: WS.SpellIssue, to: string) => {
    const d = docRef.current!; snapshot();
    const n = WS.changeAll(d, speller!, i.word, to, { skipUpper, ignoreAll: ignoreAll.current, ignoreOnce: ignoreOnce.current });
    changed(); setSpellMenu(null); setStatus(`Changed ${n} occurrence(s) of “${i.word}” to “${to}”`);
  };
  const ignoreIssue = (i: WS.SpellIssue, all: boolean) => {
    if (all) ignoreAll.current.add(i.word.replace(/’/g, "'")); else ignoreOnce.current.add(WS.issueKey(i));
    setSpellMenu(null); setSpellGen((g) => g + 1);
    setStatus(all ? `Ignoring “${i.word}” in this document` : `Ignored this occurrence of “${i.word}”`);
  };
  const addWord = (i: WS.SpellIssue) => {
    if (!addUserWord(i.word.replace(/’/g, "'"))) { setStatus("That cannot be added to the dictionary"); return; }
    setUserWords(readUserWords()); setSpellMenu(null); setSpellGen((g) => g + 1); setStatus(`Added “${i.word}” to your dictionary`);
  };
  const nextIssue = () => {
    const list = issuesRef.current; if (!list.length) { setStatus(spellMode === "fusion" ? "No spelling issues" : "Fusion spell checking is off"); return; }
    const r = curSel(); const ord = E.order(docRef.current!);
    const after = (i: WS.SpellIssue) => (ord.get(i.pid) ?? 0) > (ord.get(r.b.pid) ?? 0) || (i.pid === r.b.pid && i.off >= r.b.off);
    const j = Math.max(0, list.findIndex(after)); setSpellIdx(j); goIssue(list[j]);
  };
  const onSpellContext = (e: React.MouseEvent) => {
    if (spellMode !== "fusion" || !speller || !issuesRef.current.length) return;
    const cr = (document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }).caretRangeFromPoint?.(e.clientX, e.clientY);
    const pos = cr ? domToPos(cr.startContainer, cr.startOffset) : readSel()?.a;
    const hit = pos ? WS.issueAt(issuesRef.current, pos) : undefined;
    if (!hit) return;
    e.preventDefault();
    setSpellMenu({ x: e.clientX, y: e.clientY, issue: hit, sugs: hit.kind === "spell" ? speller.suggest(hit.word, 5) : [] });
  };

  /* ------------------------------------------------------------ load / save */
  const loadBytes = useCallback(async (bytes: Uint8Array, name: string, srcPath = "", signal?: AbortSignal) => {
    if (signal?.aborted) return;
    let enc = "";
    if (isEncryptedOffice(bytes)) {
      // TT47: password-protected .docx — decrypted on this device (MS-OFFCRYPTO Agile/Standard); TT48: saves re-encrypt
      encRef.current = lockedProtection(srcPath); // set first: even a cancelled/failed open must never save plaintext over it
      const u = await unlockOffice(bytes, name, signal);
      if (signal?.aborted) return;
      if (!u) throw new Error("it is password-protected and no password was entered");
      encRef.current = { ...encRef.current, password: u.password };
      bytes = u.bytes; enc = ` · password-protected (${u.method}${u.integrity === "verified" ? ", integrity verified" : ""}) — saves stay encrypted with the same password`;
    } else encRef.current = null;
    setLocked(!!encRef.current?.password);
    const d = await readWord(bytes, name);
    if (signal?.aborted) return;
    docRef.current = d; undo.current = []; redo.current = [];
    const fid = fidelity(d);
    setStatus(`Opened ${name} · lossless engine${fid ? ` · view-only: ${fid}` : ""}${d.warnings.length ? ` · ${d.warnings.length} warning(s)` : ""}${enc}`);
    setLoaded(true); setDirty(false); bump();
    setDocGen((g) => g + 1);
  }, [bump]);

  useEffect(() => {
    let live = true;
    const owner = new AbortController();
    (async () => {
      try {
        if (path.toLowerCase().endsWith(".docx")) {
          const r = await api<{ node: { content: string; encoding?: string } }>(`/api/fs?op=read&path=${encodeURIComponent(path)}`);
          const bytes = r.node.encoding === "base64" ? fromB64(r.node.content) : new TextEncoder().encode(r.node.content);
          if (live) await loadBytes(bytes, path.split("/").pop() ?? "document.docx", path, owner.signal);
          return;
        }
        const d = await blankWord(path ? path.split("/").pop()!.replace(/\.[^.]+$/, "") : "Untitled");
        if (path.toLowerCase().endsWith(".fdoc")) {
          // legacy native format (TT≤45): JSON { title, blocks:[{kind:"paragraph",style,runs}|{kind:"table",rows}] }
          try {
            const r = await api<{ node: { content: string } }>(`/api/fs?op=read&path=${encodeURIComponent(path)}`);
            if (!live) return;
            importLegacy(d, JSON.parse(r.node.content));
            setStatus("Opened legacy .fdoc — Save writes a .docx alongside it");
          } catch { /* new file */ }
        } else if (!path) seedWelcome(d);
        if (!live) return;
        docRef.current = d; setLoaded(true); bump();
        setDocGen((g) => g + 1);
      } catch (e) {
        if (!live) return;
        shell.toast(`Could not open document: ${String((e as Error).message)}`, "bad");
        const d = await blankWord(); if (!live) return; docRef.current = d; setLoaded(true); bump(); setDocGen((g) => g + 1);
      }
    })();
    return () => { live = false; owner.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const savedHook = useRef<(p: string) => Promise<void>>(async () => undefined);
  const saveTo = useCallback(async (dest0: string): Promise<boolean> => {
    const doc = docRef.current!;
    const dest = dest0; const prot = encRef.current;
    if (saveBlocked(prot, dest)) { setStatus("Not saved — this password-protected file was not unlocked; the original is unchanged"); return false; }
    const plain = await writeWord(doc);
    if (prot?.password) { setStatus(prot.key ? "Encrypting…" : "Encrypting (deriving the key from your password)…"); await new Promise((r) => setTimeout(r, 30)); }
    let bytes: Uint8Array; let sealed = false;
    try { const r = sealPackage(plain, prot); bytes = r.bytes; sealed = r.encrypted; }
    catch (e) { shell.toast(`Not saved: ${(e as Error).message}`, "bad"); return false; }
    // removing the password is explicit (Password… dialog): only then may plaintext replace the encrypted original
    const replaceEncrypted = !!(prot?.removed && dest === prot.path);
    try { await post("/api/fs", { op: "upload", path: dest, content: toB64(bytes), mime: MIME_DOCX, replaceEncrypted }); }
    catch (e) { shell.toast(`Not saved: ${(e as Error).message}`, "bad"); return false; }
    if (prot?.removed) { encRef.current = null; setLocked(false); }
    else if (prot && sealed) prot.path = dest;
    // edited paragraphs stay dirty: their original XML is not replaced, so they must be re-serialised on the next save too
    setDirty(false); setStatus(`Saved ${dest} (${(bytes.length / 1024).toFixed(1)} KB, lossless${sealed ? ", encrypted with your password — AES-256" : replaceEncrypted ? ", password removed" : ""})`); shell.bumpRefresh();
    await savedHook.current(dest).catch(() => undefined); // TT69 FF-15: drafts of this document are no longer needed
    if (dest !== path) { setPath(dest); shell.dispatch({ t: "setProps", id: win.id, props: { path: dest, title: dest.split("/").pop() } }); }
    return true;
  }, [path, shell, win.id]);
  const save = useCallback(async (): Promise<boolean> => {
    if (!docRef.current) return false;
    if (path.toLowerCase().endsWith(".docx")) return saveTo(path);
    setPopVal(path ? path.replace(/\.[^./]+$/, ".docx") : `/Documents/${(docRef.current.title || "Document").replace(/[\\/:*?"<>|]/g, "").trim() || "Document"}.docx`);
    setPop("saveas");
    return false;
  }, [path, saveTo, setPop]);
  // TT69 FF-15: close / Quit / Close all / leaving the page ask first; drafts are the bytes Save would write
  const life = useDocLifecycle({
    winId: win.id, kind: "writer", path, dirty, version: ver,
    title: path ? path.split("/").pop()! : "Untitled document",
    recoverable: true, // TT70: protected documents keep a draft too — sealed with their password (makeDraft)
    save,
    makeDraft: async () => {
      const d = docRef.current; const prot = encRef.current; if (!d) return null;
      if (prot?.password) {
        // an encrypted .docx under the document's own password (MS-OFFCRYPTO Agile); the key derivation is cached
        const k = { password: prot.password, key: prot.key };
        const payload = sealDraft(await writeWord(d), k);
        if (encRef.current === prot) prot.key = k.key;
        return { encoding: "sealed", payload };
      }
      if (prot && !prot.removed) return null; // still locked (never unlocked): nothing may be written in plaintext
      return { encoding: "base64", payload: toB64(await writeWord(d)) };
    },
  });
  useEffect(() => { savedHook.current = life.saved; }, [life.saved]);
  const recovery = useRecoveryOffer("writer", path, loaded);
  const restoreDraft = async () => {
    const signal = recovery.ownerSignal(); if (!signal || signal.aborted) return;
    const o = recovery.take(); if (!o) return;
    const name = path ? path.split("/").pop()! : "Untitled.docx";
    const prev = encRef.current;
    try {
      let bytes: Uint8Array; let pw: string | null = null;
      if (o.draft.encoding === "sealed") {
        const r = await openSealedWithPrompt(o.draft.payload, prev?.password ?? null, name, signal);
        if (signal.aborted) return;
        if (!r) { recovery.untake(o); return; }
        bytes = r.bytes; pw = r.password;
      } else bytes = fromB64(o.draft.payload);
      await loadBytes(bytes, name, path, signal);
      if (signal.aborted) return;
      // TT70: restoring never weakens the file's protection. loadBytes saw plaintext and cleared it, so put it back:
      // the file's current protection wins; an unprotected file adopts the password the draft was sealed with.
      encRef.current = restoredProtection(prev, pw, path);
      setLocked(!!encRef.current?.password);
      setDirty(true); bump();
      setStatus(`Restored the recovery draft from ${o.at} — not saved yet${o.stale ? " (the file had changed since the draft)" : ""}`);
    } catch (e) { if (!signal.aborted) shell.toast(`Could not restore the draft: ${(e as Error).message}`, "bad"); }
  };
  useEffect(() => {
    if (!autosave || !dirty || !path.toLowerCase().endsWith(".docx") || (encRef.current && !encRef.current.password)) return;
    const t = window.setTimeout(() => { void saveTo(path); }, 4000);
    return () => window.clearTimeout(t);
  }, [autosave, dirty, path, saveTo, ver]);

  const download = async () => {
    const doc = docRef.current!;
    if (saveBlocked(encRef.current, encRef.current?.path ?? "")) { setStatus("Not downloaded — the password-protected file was not unlocked"); return; }
    let bytes: Uint8Array;
    try { bytes = sealPackage(await writeWord(doc), encRef.current).bytes; } // a protected document downloads encrypted
    catch (e) { shell.toast(`Not downloaded: ${(e as Error).message}`, "bad"); return; }
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: MIME_DOCX }));
    a.download = (path.split("/").pop() || `${doc.title || "Document"}.docx`).replace(/\.fdoc$/i, ".docx"); a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  // TT74 (FF-02): every export shows its itemised loss report first; Markdown / text come from the converter verified
  // against mammoth (D1), run on exactly what Save would write (writeWord → readWord), not on the screen.
  const exportAs = async (kind: "md" | "txt" | "html") => {
    const doc = docRef.current!; const root = rootRef.current!;
    const stem = (path.split("/").pop() || doc.title || "Document").replace(/\.[^.]+$/, "");
    let bytes: Uint8Array;
    try { bytes = await writeWord(doc); } catch (e) { shell.toast(`Not exported: ${(e as Error).message}`, "bad"); return; }
    let loss = await wordConversionLoss(bytes, kind);
    if (kind === "html") loss = [...loss.slice(0, -1), "page size, margins and pagination (one continuous page)"];
    const name = await askExport(kind === "md" ? "Markdown" : kind === "txt" ? "plain text" : "HTML", `${stem}.${kind}`, loss, kind);
    if (!name) return;
    let body: string;
    if (kind === "html") body = `<!doctype html><meta charset="utf-8"><title>${esc(doc.title)}</title><body style="max-width:48rem;margin:2rem auto">${cleanHtml(root)}</body>`;
    else { const d2 = await readWord(bytes, `${stem}.docx`); body = kind === "md" ? wordToMarkdown(d2) : wordToText(d2); }
    downloadAs(name, body, kind === "md" ? "text/markdown" : kind === "txt" ? "text/plain" : "text/html");
    setStatus(`Exported ${name} — ${loss.length} kind(s) of content not carried over`);
  };
  const mdInput = useRef<HTMLInputElement>(null);
  const importMarkdown = async (f: File) => {
    if (dirty && (await shell.askSave(win.id)) === "cancelled") return;
    const r = await markdownToDocx(await f.text(), { rawHtml: "basic" });
    const stem = f.name.replace(/\.[^.]+$/, "");
    const d = await readWord(r.bytes, `${stem}.docx`);
    life.rotateUntitled(); docRef.current = d; setPath(""); encRef.current = null; setLocked(false); undo.current = []; setDirty(true); bump(); setDocGen((g) => g + 1);
    setStatus(`Converted ${f.name} to a Word document (not saved yet)${r.loss.length ? ` — not carried over: ${r.loss.join("; ")}` : ""}`);
    if (r.loss.length) shell.toast(`Markdown import: ${r.loss.length} kind(s) of content not carried over (see the status bar)`, "warn");
  };
  const print = () => {
    const doc = docRef.current!; const root = rootRef.current!; const p = doc.page;
    const w = window.open("", "_blank", "noopener=no,width=900,height=1000");
    if (!w) { shell.toast("Allow pop-ups to print / save as PDF", "warn"); return; }
    w.document.write(`<!doctype html><meta charset="utf-8"><title>${esc(doc.title)}</title><style>@page{size:${p.w / 1440}in ${p.h / 1440}in;margin:${p.top / 1440}in ${p.right / 1440}in ${p.bottom / 1440}in ${p.left / 1440}in}body{margin:0}${PRINT_CSS}</style><body>${cleanHtml(root)}</body>`);
    w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
  };

  /* ------------------------------------------------------------ editing primitives */
  const typeText = (text: string) => {
    const d = docRef.current!; let r = curSel();
    // Capture structural invalidation BEFORE collapsing the deleted range.
    // Otherwise single-line replacement across paragraphs leaves removed
    // paragraphs/tables in the DOM, and native End can select a dead model ID.
    const crossesParagraphs = r.a.pid !== r.b.pid;
    snapshot(true);
    let at = r.a;
    if (!collapsed(r)) { at = E.deleteForReplace(d, r); r = { a: at, b: at }; }
    const lines = text.replace(/\r\n?/g, "\n").split("\n");
    let pos = at;
    const multi = lines.length > 1;
    lines.forEach((line, i) => { if (i > 0) pos = E.splitParagraph(d, pos); if (line) pos = E.insertText(d, pos, line, pendingFmt.current ?? undefined); });
    pendingFmt.current = null;
    changed(multi || crossesParagraphs || at.pid !== r.b.pid ? undefined : pos.pid, { a: pos, b: pos });
  };
  const delRange = (r: E.Range, forward = false) => { snapshot(true); const at = forward ? E.deleteForward(docRef.current!, r) : E.deleteRange(docRef.current!, r); changed(undefined, { a: at, b: at }); };

  const onBeforeInput = useCallback((ev: InputEvent) => {
    const d = docRef.current; if (!d) return;
    const t = ev.inputType;
    if (t === "insertCompositionText") return; // IME: committed on compositionend
    ev.preventDefault();
    const r = curSel();
    const target = ev.getTargetRanges?.()[0];
    const tr = target ? (() => { const a = domToPos(target.startContainer, target.startOffset), b = domToPos(target.endContainer, target.endOffset); return a && b ? { a, b } : null; })() : null;
    switch (t) {
      case "insertText": case "insertReplacementText": {
        const text = ev.data ?? ev.dataTransfer?.getData("text/plain") ?? "";
        if (t === "insertReplacementText" && tr) setSel(tr);
        typeText(text); break;
      }
      case "insertParagraph": {
        snapshot(); let at = r.a; if (!collapsed(r)) at = E.deleteRange(d, r);
        const np = E.splitParagraph(d, at); changed(undefined, { a: np, b: np }); break;
      }
      case "insertLineBreak": typeText("\n"); break;
      case "deleteContentBackward": case "deleteContentForward": case "deleteWordBackward": case "deleteWordForward": case "deleteSoftLineBackward": case "deleteSoftLineForward": case "deleteHardLineBackward": case "deleteHardLineForward": case "deleteContent": case "deleteByCut": {
        if (!collapsed(r)) { delRange(r); break; }
        if (tr && !collapsed(tr)) { delRange(tr, t.includes("Forward")); break; }
        const back = t.includes("Backward");
        const p = E.paraById(d, r.a.pid)!;
        if (back) {
          if (r.a.off > 0) delRange({ a: { pid: p.id, off: r.a.off - 1 }, b: r.a });
          else { snapshot(); const at = E.joinBackward(d, p.id); if (at) changed(undefined, { a: at, b: at }); }
        } else {
          if (r.a.off < E.plen(p)) delRange({ a: r.a, b: { pid: p.id, off: r.a.off + 1 } }, true);
          else { const ps = allParas(d.blocks); const nx = ps[ps.indexOf(p) + 1]; if (nx) delRange({ a: r.a, b: { pid: nx.id, off: 0 } }, true); }
        }
        break;
      }
      case "formatBold": toggleFmt("b"); break;
      case "formatItalic": toggleFmt("i"); break;
      case "formatUnderline": toggleFmt("u"); break;
      case "historyUndo": restore(undo, redo); break;
      case "historyRedo": restore(redo, undo); break;
      default: break; // paste/drop are handled by their own events; other input types are ignored
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggleFmt(k: "b" | "i" | "u" | "s" | "va-sup" | "va-sub") {
    const d = docRef.current!; const r = curSel(); const f = E.fmtAt(d, r);
    const key = k.startsWith("va") ? "va" : k;
    const val = k === "va-sup" ? (f.va === "superscript" ? null : "superscript") : k === "va-sub" ? (f.va === "subscript" ? null : "subscript") : k === "u" ? (f.u && f.u !== "none" ? null : "single") : !f[k as "b"];
    const v = val === false ? false : val;
    if (collapsed(r)) { pendingFmt.current = { ...(pendingFmt.current ?? {}), [key]: v === null ? undefined : v }; publishUi(false); return; }
    snapshot(); E.applyFmt(d, r, { [key]: v }); changed(undefined, r);
  };
  const applyRunFmt = (patch: Record<string, unknown>) => {
    const d = docRef.current!; const r = curSel();
    if (collapsed(r)) { pendingFmt.current = { ...(pendingFmt.current ?? {}), ...patch }; publishUi(false); rootRef.current?.focus(); setSel(r); return; }
    snapshot(); E.applyFmt(d, r, patch); changed(undefined, r);
  };
  const paraOp = (fn: (d: WordDoc, r: E.Range) => void) => { const d = docRef.current!; const r = curSel(); snapshot(); fn(d, r); changed(undefined, r); };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey; const k = e.key.toLowerCase();
    if (mod && k === "s") { e.preventDefault(); void save(); return; }
    if (mod && k === "z" && !e.shiftKey) { e.preventDefault(); restore(undo, redo); return; }
    if (mod && (k === "y" || (k === "z" && e.shiftKey))) { e.preventDefault(); restore(redo, undo); return; }
    if (mod && k === "b") { e.preventDefault(); toggleFmt("b"); return; }
    if (mod && k === "i") { e.preventDefault(); toggleFmt("i"); return; }
    if (mod && k === "u") { e.preventDefault(); toggleFmt("u"); return; }
    if (mod && !e.altKey && k === "f") { e.preventDefault(); setPanel("find"); return; }
    if (mod && k === "k") { e.preventDefault(); openLink(); return; }
    // Word: Ctrl+Alt+F footnote, Ctrl+Alt+D endnote
    if (mod && e.altKey && (k === "f" || k === "d" || e.code === "KeyF" || e.code === "KeyD")) { e.preventDefault(); addNote(k === "d" || e.code === "KeyD" ? "endnote" : "footnote"); return; }
    if (mod && e.key === "Enter") { e.preventDefault(); const d = docRef.current!; snapshot(); const at = E.insertPageBreak(d, curSel().b); changed(undefined, { a: at, b: at }); return; }
    if (mod && e.shiftKey && k === "e") { e.preventDefault(); toggleTrack(); return; }
    if (mod && ["l", "e", "r", "j"].includes(k)) { e.preventDefault(); paraOp((d, r) => E.setParaProps(d, r, { align: { l: "left", e: "center", r: "right", j: "justify" }[k] })); return; }
    if (e.key === "Tab") {
      e.preventDefault();
      const d = docRef.current!; const r = curSel(); const w = E.locate(d, r.a.pid);
      if (w?.cell && w.row && w.table) { // next / previous cell
        const cells = allParas(d.blocks).filter((p) => { const x = E.locate(d, p.id); return !!x && x.table === w.table && x.cell?.blocks[0] === p; });
        const cur = cells.findIndex((p) => E.locate(d, p.id)?.cell === w.cell);
        const nx = cells[cur + (e.shiftKey ? -1 : 1)];
        if (nx) setSel({ a: { pid: nx.id, off: 0 }, b: { pid: nx.id, off: E.plen(nx) } });
        else if (!e.shiftKey) { snapshot(); E.tableRowOp(d, r.a.pid, "below"); changed(); const again = allParas(d.blocks).filter((p) => E.locate(d, p.id)?.table === w.table); const last = again[again.length - cellsInRow(w.row)]; if (last) setSel({ a: { pid: last.id, off: 0 }, b: { pid: last.id, off: 0 } }); }
        return;
      }
      if (E.paraById(d, r.a.pid)?.p.num || effectivePara(d, E.paraById(d, r.a.pid)!).num) { paraOp((dd, rr) => E.indent(dd, rr, e.shiftKey ? -1 : 1)); return; }
      typeText("\t");
    }
  };
  const onPaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const html = e.clipboardData.getData("text/html"), text = e.clipboardData.getData("text/plain");
    const d = docRef.current!;
    if (html) {
      const parsed = htmlToParas(html);
      if (parsed.length) {
        snapshot(); let r = curSel(); let pos = r.a; if (!collapsed(r)) pos = E.deleteRange(d, r);
        parsed.forEach((para, i) => {
          if (i > 0) { pos = E.splitParagraph(d, pos); const np = E.paraById(d, pos.pid)!; np.p = { ...np.p, style: undefined, num: undefined }; }
          const p = E.paraById(d, pos.pid)!;
          if (para.style) { E.setStyle(d, { a: pos, b: pos }, para.style); }
          if (para.list) p.p = { ...p.p, num: { id: para.list === "bullet" ? "~bullet" : "~decimal", lvl: 0 } };
          for (const run of para.runs) { const start = pos; pos = E.insertText(d, pos, run.text); if (pos.off > start.off) E.applyFmt(d, { a: start, b: pos }, { b: run.b ? true : null, i: run.i ? true : null, u: run.u ? "single" : null }); if (run.href && /^(https?:|mailto:|#)/i.test(run.href)) E.setLink(d, { a: start, b: pos }, run.href); }
        });
        r = { a: pos, b: pos }; changed(undefined, r); return;
      }
    }
    if (text) typeText(text);
  };
  const onCut = (e: React.ClipboardEvent) => {
    const r = curSel(); if (collapsed(r)) return;
    e.preventDefault();
    const s = window.getSelection();
    e.clipboardData.setData("text/plain", E.textInRange(docRef.current!, r));
    if (s && s.rangeCount) { const div = document.createElement("div"); div.appendChild(s.getRangeAt(0).cloneContents()); e.clipboardData.setData("text/html", div.innerHTML); }
    delRange(r);
  };
  const onCopy = (e: React.ClipboardEvent) => {
    const r = curSel(); if (collapsed(r)) return;
    e.preventDefault();
    const s = window.getSelection();
    e.clipboardData.setData("text/plain", E.textInRange(docRef.current!, r));
    if (s && s.rangeCount) { const div = document.createElement("div"); div.appendChild(s.getRangeAt(0).cloneContents()); e.clipboardData.setData("text/html", div.innerHTML); }
  };
  const onClick = (e: React.MouseEvent) => {
    const t = e.target as HTMLElement;
    const link = t.closest("[data-href]") as HTMLElement | null;
    if (link && (e.ctrlKey || e.metaKey)) {
      const href = link.dataset.href ?? "";
      if (href.startsWith("#")) { const bm = rootRef.current?.querySelector(`[data-kind="bookmark"]`); bm?.scrollIntoView(); }
      else if (/^https?:/i.test(href)) shell.open("browser", { url: href });
      return;
    }
    if (t.tagName === "IMG" && t.dataset.ti !== undefined) {
      const pe = t.closest("[data-pid]") as HTMLElement;
      setImgSel({ pid: pe.dataset.pid!, off: Number(t.dataset.o), w: Math.round(t.getBoundingClientRect().width / z), h: Math.round(t.getBoundingClientRect().height / z) });
      rootRef.current?.querySelectorAll(".wimg-sel").forEach((x) => x.classList.remove("wimg-sel")); t.classList.add("wimg-sel");
    } else if (imgSel) { setImgSel(null); rootRef.current?.querySelectorAll(".wimg-sel").forEach((x) => x.classList.remove("wimg-sel")); }
  };

  useEffect(() => {
    const root = rootRef.current; if (!root || !loaded) return;
    const bi = (e: Event) => onBeforeInput(e as InputEvent);
    const cs = () => { composing.current = curSel(); };
    const ce = (e: CompositionEvent) => {
      const r = composing.current; composing.current = null;
      if (!r) return;
      const d = docRef.current!; snapshot(true);
      let at = r.a; if (!collapsed(r)) at = E.deleteRange(d, r);
      const pos = e.data ? E.insertText(d, at, e.data) : at;
      changed(undefined, { a: pos, b: pos });
    };
    root.addEventListener("beforeinput", bi);
    root.addEventListener("compositionstart", cs);
    root.addEventListener("compositionend", ce as EventListener);
    const sc = () => { const s = window.getSelection(); if (s && root.contains(s.anchorNode)) { const r = readSel(); if (r) { selRef.current = r; publishUi(false); } } };
    document.addEventListener("selectionchange", sc);
    return () => { root.removeEventListener("beforeinput", bi); root.removeEventListener("compositionstart", cs); root.removeEventListener("compositionend", ce as EventListener); document.removeEventListener("selectionchange", sc); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);
  useEffect(() => { if (loaded && docGen) renderAll(); }, [docGen, loaded, renderAll]);
  useEffect(() => { if (loaded) relayout(); }, [z, loaded, relayout]);

  /* ------------------------------------------------------------ commands */
  const openLink = () => { const d = docRef.current!; const r = curSel(); const p = E.paraById(d, r.a.pid); const run = p ? E.runAt(p, r.a.off) : undefined; setPopVal(run?.link?.href ?? (run?.link?.anchor ? `#${run.link.anchor}` : "https://")); setPop("link"); };
  const applyLink = (url: string | null) => {
    const r = curSel(); setPop("");
    if (url && !/^(https?:\/\/|mailto:|#)/i.test(url)) { shell.toast("Links must start with http(s)://, mailto: or #bookmark", "warn"); return; }
    if (collapsed(r) && url) { const d = docRef.current!; snapshot(); const end = E.insertText(d, r.a, url.replace(/^mailto:/, "")); E.setLink(d, { a: r.a, b: end }, url); changed(undefined, { a: end, b: end }); return; }
    paraOp((d, rr) => E.setLink(d, rr, url));
  };
  const insertTable = (rows: number, cols: number) => { const d = docRef.current!; const r = curSel(); snapshot(); const t = E.insertTableAfter(d, r.b.pid, Math.max(1, Math.min(50, rows)), Math.max(1, Math.min(20, cols))); setPop(""); changed(); if (t) { const p = allParas([t])[0]; setSel({ a: { pid: p.id, off: 0 }, b: { pid: p.id, off: 0 } }); } };
  const tableOp = (op: "above" | "below" | "rdel" | "left" | "right" | "cdel") => { const d = docRef.current!; const r = curSel(); snapshot(); const ok = op === "above" || op === "below" ? E.tableRowOp(d, r.a.pid, op) : op === "rdel" ? E.tableRowOp(d, r.a.pid, "delete") : E.tableColOp(d, r.a.pid, op === "cdel" ? "delete" : op); if (ok) { changed(); if (d.track.on && (op === "left" || op === "right" || op === "cdel")) setStatus(op === "cdel" ? "Column marked deleted \u2014 review it in Changes" : "Column inserted as a tracked change \u2014 review it in Changes"); } else if (d.track.on && (op === "left" || op === "right" || op === "cdel")) shell.toast(E.COLUMN_TRACK_REFUSAL, "warn"); };
  const insertImageFile = async (f: File) => {
    const d = docRef.current!; const data = new Uint8Array(await f.arrayBuffer());
    if (data.length > 20 * 1024 * 1024) { shell.toast("Images over 20 MB are refused", "warn"); return; }
    const mime = f.type || "image/png";
    if (!/^image\/(png|jpeg|gif|svg\+xml)$/.test(mime)) { shell.toast("Insert PNG, JPEG, GIF or SVG images", "warn"); return; }
    const dims = await new Promise<{ w: number; h: number }>((res) => { const im = new Image(); im.onload = () => res({ w: im.naturalWidth || 300, h: im.naturalHeight || 200 }); im.onerror = () => res({ w: 300, h: 200 }); im.src = URL.createObjectURL(new Blob([data], { type: mime })); });
    const maxW = (d.page.w - d.page.left - d.page.right) / 15;
    const k = Math.min(1, maxW / dims.w);
    const tok = makeImage(d, data, mime, Math.round(dims.w * k), Math.round(dims.h * k), f.name.replace(/\.[^.]+$/, ""));
    snapshot(); const at = E.insertToken(d, curSel().b, tok); changed(undefined, { a: at, b: at });
  };
  const resizeSelImage = (w: number) => {
    if (!imgSel) return; const d = docRef.current!; const p = E.paraById(d, imgSel.pid); if (!p) return;
    let acc = 0; for (const it of p.content) { if (acc === imgSel.off && it.t === "k" && it.kind === "image") { snapshot(); const ratio = imgSel.h / Math.max(1, imgSel.w); resizeImage(it as Tok, w, Math.round(w * ratio)); p.dirty = true; setImgSel({ ...imgSel, w, h: Math.round(w * ratio) }); changed(p.id); return; } acc += E.ilen(it); }
  };
  const addComment = (text: string) => { if (!text.trim()) return; const d = docRef.current!; const r = curSel(); snapshot(); E.addComment(d, collapsed(r) ? { a: { ...r.a, off: Math.max(0, r.a.off - 1) }, b: r.b } : r, text.trim(), String(shell.settings["profile.name"] ?? "Fusion user")); setPop(""); setPanel("review"); changed(); };
  const runFind = (dir: 1 | -1) => {
    const d = docRef.current!; const hits = E.findText(d, find.q, find);
    if (!hits.length) { setStatus(`“${find.q}” not found`); return; }
    const at = (find.at + dir + hits.length) % hits.length; setFind({ ...find, at });
    const h = hits[at]; rootRef.current?.focus(); setSel({ a: { pid: h.pid, off: h.off }, b: { pid: h.pid, off: h.off + h.len } }); setStatus(`Match ${at + 1} of ${hits.length}`);
  };
  const replaceOne = () => {
    const d = docRef.current!; const r = curSel(); const cur = E.textInRange(d, r);
    if (cur && (find.matchCase ? cur === find.q : cur.toLowerCase() === find.q.toLowerCase())) { snapshot(); const at = E.deleteRange(d, r); const end = E.insertText(d, at, find.r); changed(undefined, { a: end, b: end }); }
    runFind(1);
  };
  const replaceAll = () => { const d = docRef.current!; snapshot(); const n = E.replaceAll(d, find.q, find.r, find); changed(); setStatus(`Replaced ${n} occurrence(s)`); };
  /* TT56 Track Changes: record own edits as w:ins / w:del, review each change */
  const toggleTrack = () => { const d = docRef.current!; E.setTracking(d, !d.track.on, authorName()); setDirty(true); bump(); setStatus(d.track.on ? "Track Changes on: edits are recorded as revisions" : "Track Changes off"); };
  const goChange = (c: E.Change) => {
    // TT65: a header / footer / note change has no caret position in the main text — bring its paragraph into view (headers
    // are drawn on the page) and name where it is
    if (c.story) { rootRef.current?.querySelector(`[data-pid="${c.pid}"]`)?.scrollIntoView({ block: "center" }); setStatus(`${c.where}: ${c.kind === "ins" ? "inserted" : c.kind === "del" ? "deleted" : "changed"} ${c.text.slice(0, 60)}`); return; }
    const p = E.paraById(docRef.current!, c.pid); if (!p) return; const at = { pid: c.pid, off: Math.min(c.off, E.plen(p)) }; setSel({ a: at, b: at }); rootRef.current?.querySelector(`[data-pid="${c.pid}"]`)?.scrollIntoView({ block: "center" }); };
  const stepChange = (dir: 1 | -1) => {
    const d = docRef.current!; const list = E.revisions(d); if (!list.length) { setStatus("No tracked changes"); return; }
    const o = E.order(d); const r = curSel(); const here = (o.get(r.a.pid) ?? 0) * 1e6 + r.a.off;
    // story changes (headers / footers, then notes) come after the main text, in list order — as Word's Next does
    const key = (c: E.Change) => (c.story ? 1e15 + list.indexOf(c) : (o.get(c.pid) ?? 0) * 1e6 + c.off);
    const c = dir > 0 ? (list.find((x) => key(x) > here) ?? list[0]) : ([...list].reverse().find((x) => key(x) < here) ?? list[list.length - 1]);
    goChange(c); if (!c.story) setStatus(`${c.text.startsWith("[Table cell merge]") ? `Cell merge (${c.detail})` : c.kind === "ins" ? "Inserted" : c.kind === "fmt" ? `Formatted (${c.detail})` : c.kind === "para" ? `Paragraph (${c.detail})` : "Deleted"}${c.author ? ` by ${c.author}` : ""}: ${c.text.slice(0, 60)}`);
  };
  /* TT58 footnotes / endnotes */
  const addNote = (kind: "footnote" | "endnote") => {
    const d = docRef.current!; const r = curSel(); snapshot();
    const { pos } = E.insertNote(d, r.b, kind, "");
    changed(undefined, { a: pos, b: pos }); setPanel("notes"); setNoteGen((g) => g + 1);
    setStatus(`${kind === "footnote" ? "Footnote" : "Endnote"} inserted: type its text in the Notes panel`);
    requestAnimationFrame(() => { const ta = shellRef.current?.querySelectorAll<HTMLTextAreaElement>('[data-testid="writer-notes"] textarea'); const all = E.listNotes(d); const i = all.findIndex((n) => n.pid === pos.pid && n.off === pos.off - 1); ta?.[i >= 0 ? i : (ta.length - 1)]?.focus(); });
  };
  const commitNote = (kind: "footnote" | "endnote", id: string, text: string) => {
    const d = docRef.current!; const cur = d.notes.find((n) => n.type === kind && n.id === id); if (!cur || E.noteTextOf(cur.blocks) === text) return;
    const label = kind === "footnote" ? "Footnote" : "Endnote";
    snapshot(); const how = E.editNoteText(d, kind, id, text);
    // TT65: "refused" = the edit cuts into a field / content control while its changes must be kept (tracked) — nothing changed
    if (how === "refused") { undo.current.pop(); setNoteGen((g) => g + 1); setStatus(`${label} not changed: the edit cuts into a field or content control, which can't be recorded as a tracked change. Edit around it, or turn off Track Changes.`); return; }
    changed(); setStatus(`${label} updated${how === "tracked" ? " — recorded as tracked changes" : how === "plain" ? " — rewritten as plain text (it held a field / content control in the edited span)" : ""}`);
  };
  const removeNote = (n: E.NoteInfo) => { const d = docRef.current!; snapshot(); E.deleteNote(d, n.type, n.id); changed(); setNoteGen((g) => g + 1); setStatus(`${n.type === "footnote" ? "Footnote" : "Endnote"} deleted`); };
  const goNote = (n: E.NoteInfo) => { const at = { pid: n.pid, off: n.off + 1 }; setSel({ a: at, b: at }); rootRef.current?.querySelector(`[data-pid="${n.pid}"]`)?.scrollIntoView({ block: "center" }); rootRef.current?.focus(); };
  const resolveOne = (c: E.Change, accept: boolean) => {
    const d = docRef.current!; snapshot(); const ok = E.resolveOne(d, c.key, accept); changed(); if (c.story) { setHfGen((g) => g + 1); setNoteGen((g) => g + 1); } setStatus(ok ? `${accept ? "Accepted" : "Rejected"} 1 change` : "That change no longer exists");
    // TT57: the pressed button disappears with its change — keep focus inside Writer (next change, else the page) so Ctrl+S etc. still work
    requestAnimationFrame(() => { const next = shellRef.current?.querySelector<HTMLElement>('[data-testid="writer-changes"] [role=listitem] button'); (next ?? rootRef.current)?.focus(); });
  };
  const resolve = (accept: boolean) => { const d = docRef.current!; snapshot(); const n = E.resolveChanges(d, accept); changed(); setHfGen((g) => g + 1); setNoteGen((g) => g + 1); setStatus(`${accept ? "Accepted" : "Rejected"} ${n} change(s)`); };

  /* UI data is published by the model and selection events above. */
  const [goalStart, setGoalStart] = useState<number | null>(null);
  const [goalTarget, setGoalTarget] = useState(300);
  const openWordCount = () => {
    const d = docRef.current;
    const s = window.getSelection(), root = rootRef.current;
    const r = readSel();
    const modelSel = d && r && !collapsed(r) ? countableRangeText(d, r) : "";
    const selected = modelSel || (s && root && root.contains(s.anchorNode) && root.contains(s.focusNode) ? s.toString() : "");
    const dc = d ? countWordDoc(d) : { ...countWriterText(""), notes: countWriterText(""), withNotes: countWriterText("") };
    setWordCountSelection(selected); setWordCountTotal(dc); setWordCountNotes(dc.notes); setWordCountSelected(countWriterText(selected)); setWordCountOpen(true);
  };
  const closeWordCount = () => { setWordCountOpen(false); requestAnimationFrame(() => wordCountButtonRef.current?.focus()); };
  if (!loaded || !view) return <div style={{ padding: 16 }}>Opening document…</div>;
  const doc = view.document;
  const { fmt, para: curPara, inTable } = view.toolbar;
  const counts = doc.counts, headings = view.pane.headings;
  const g = geomOf(doc, 24, hfPush);
  const styleId = curPara?.p.style ?? doc.styles[0]?.id;
  const changes = view.pane.changes, notes = view.pane.notes;
  const mixed = (k: string) => fmt?.mixed.has(k);
  const tb = (on: boolean | undefined) => ({ variant: (on ? "primary" : "ghost") as "primary" | "ghost" });

  return (
    <div className="writer" ref={shellRef} style={{ display: "flex", flexDirection: "column", minHeight: 0, height: "100%" }} data-testid="writer"
      onKeyDown={(e) => {
        if (!e.defaultPrevented && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s") { e.preventDefault(); void save(); }
        // TT59 Word keys: F7 opens the Spelling pane, Alt+F7 jumps to the next spelling issue after the cursor
        if (e.key === "F7" && !e.ctrlKey && !e.metaKey) { e.preventDefault(); if (e.altKey) nextIssue(); else setPanel("spell"); }
        if (e.key === "Escape" && spellMenu) { e.preventDefault(); setSpellMenu(null); }
      }}>
      <style>{WRITER_CSS + SPELL_CSS}</style>
      {/* ---------- TT80 banner: Fusion's own menus (Keep · Tweak · Look · Put · Polish · Glance) over ONE tool strip */}
      <AppBanner label="Writer" status={<><label style={{ fontSize: fz(12), display: "flex", gap: 4, alignItems: "center" }}><input type="checkbox" checked={autosave} onChange={(e) => setAutosave(e.target.checked)} disabled={!path.toLowerCase().endsWith(".docx") || view.autosaveBlocked} aria-label="AutoSave" />AutoSave</label></>}>
        <BannerGroup name="Keep">
          <Btn variant="ghost" data-testid="writer-new" onClick={async () => { if (dirty && (await shell.askSave(win.id)) === "cancelled") return; life.rotateUntitled(); const d = await blankWord(); docRef.current = d; setPath(""); encRef.current = null; setLocked(false); undo.current = []; setDirty(false); bump(); setDocGen((g) => g + 1); }}>New</Btn>
          <Btn variant="ghost" onClick={() => fileInput.current?.click()}>Open…</Btn>
          <input ref={fileInput} type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { await loadBytes(new Uint8Array(await f.arrayBuffer()), f.name, ""); setPath(""); } catch (err) { shell.toast(`Cannot open ${f.name}: ${(err as Error).message}`, "bad"); } e.target.value = ""; }} />
          <Btn data-testid="writer-save" onClick={() => void save()}>{dirty ? "Save •" : "Save"}</Btn>
        </BannerGroup>
        <BannerGroup name="Tweak">
          <Btn variant="ghost" disabled={!view.undoCount} onClick={() => restore(undo, redo)} aria-label="Undo">Undo</Btn>
          <Btn variant="ghost" disabled={!view.redoCount} onClick={() => restore(redo, undo)} aria-label="Redo">Redo</Btn>
          {(["find"] as Panel[]).map((p) => <Btn key={p} {...tb(panel === p)} title={p === "spell" ? "Spelling (F7; Alt+F7 next issue)" : undefined} onClick={() => setPanel(panel === p ? "none" : p)}>{{ nav: "Navigation", find: "Find", review: "Review", spell: "Spelling", notes: "Notes", page: "Layout", hf: "Header & footer", none: "" }[p]}</Btn>)}
        </BannerGroup>
        <BannerGroup name="Look" keepFocus>
          <select className="fs-select" aria-label="Paragraph style" value={styleId} style={{ width: fz(140) }} onChange={(e) => paraOp((d, r) => E.setStyle(d, r, e.target.value))}>
          {doc.styles.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select className="fs-select" aria-label="Font" value={mixed("font") ? "" : fmt?.font ?? ""} style={{ width: fz(130) }} onChange={(e) => applyRunFmt({ font: e.target.value })}>
          <option value="" disabled>{mixed("font") ? "(mixed)" : "Font"}</option>
          {[...new Set([...(fmt?.font ? [fmt.font] : []), ...FONTS])].map((f) => <option key={f} value={f} style={{ fontFamily: cssFont(f) }}>{f}</option>)}
          </select>
          <select className="fs-select" aria-label="Font size" value={mixed("sz") ? "" : String((fmt?.sz ?? 22) / 2)} style={{ width: fz(64) }} onChange={(e) => applyRunFmt({ sz: Math.round(Number(e.target.value) * 2) })}>
          <option value="" disabled>–</option>
          {[...new Set([...(fmt?.sz ? [fmt.sz / 2] : []), ...SIZES])].sort((a, b) => a - b).map((s) => <option key={s} value={String(s)}>{s}</option>)}
          </select>
          <Btn {...tb(!!fmt?.b && !mixed("b"))} aria-label="Bold" aria-pressed={!!fmt?.b} onClick={() => toggleFmt("b")}><b>B</b></Btn>
          <Btn {...tb(!!fmt?.i && !mixed("i"))} aria-label="Italic" aria-pressed={!!fmt?.i} onClick={() => toggleFmt("i")}><i>I</i></Btn>
          <Btn {...tb(!!fmt?.u && fmt.u !== "none" && !mixed("u"))} aria-label="Underline" aria-pressed={!!fmt?.u} onClick={() => toggleFmt("u")}><u>U</u></Btn>
          <Btn {...tb(!!fmt?.s)} aria-label="Strikethrough" onClick={() => toggleFmt("s")}><s>S</s></Btn>
          <Btn {...tb(fmt?.va === "superscript")} aria-label="x² superscript" title="Superscript" onClick={() => toggleFmt("va-sup")}>x²</Btn>
          <Btn {...tb(fmt?.va === "subscript")} aria-label="x₂ subscript" title="Subscript" onClick={() => toggleFmt("va-sub")}>x₂</Btn>
          <label title="Text colour" style={{ display: "flex", alignItems: "center" }}><input type="color" aria-label="Text colour" value={`#${fmt?.color && /^[0-9a-f]{6}$/i.test(fmt.color) ? fmt.color : "000000"}`} onChange={(e) => applyRunFmt({ color: e.target.value.slice(1).toUpperCase() })} style={{ width: fz(28), height: fz(24), border: "none", background: "none" }} /></label>
          <select className="fs-select" aria-label="Highlight" value={fmt?.hl ?? ""} style={{ width: fz(96) }} onChange={(e) => applyRunFmt({ hl: e.target.value || null })}>
          <option value="">No highlight</option>{HIGHLIGHTS.map((h) => <option key={h} value={h}>{h}</option>)}
          </select>
          {(["left", "center", "right", "justify"] as const).map((a) => <Btn key={a} {...tb(view.toolbar.align === a)} aria-label={`Align ${a}`} onClick={() => paraOp((d, r) => E.setParaProps(d, r, { align: a }))}><AlignIcon a={a} /></Btn>)}
          <select className="fs-select" aria-label="Line spacing" value={String(curPara?.p.line ? curPara.p.line / 240 : "")} style={{ width: fz(70) }} onChange={(e) => paraOp((d, r) => E.setParaProps(d, r, { line: Math.round(Number(e.target.value) * 240), lineRule: "auto" }))}>
          <option value="" disabled>Spacing</option>{[1, 1.15, 1.5, 2, 2.5, 3].map((v) => <option key={v} value={String(v)}>{v.toFixed(2)}</option>)}
          </select>
          <Btn {...tb(!!curPara && view.toolbar.listKind === "bullet")} aria-label="Bulleted list" onClick={() => paraOp((d, r) => E.toggleList(d, r, "bullet"))}>• List</Btn>
          <Btn {...tb(!!curPara && view.toolbar.listKind === "number")} aria-label="1. List (numbered)" title="Numbered list" onClick={() => paraOp((d, r) => E.toggleList(d, r, "number"))}>1. List</Btn>
          <Btn variant="ghost" aria-label="Decrease indent" onClick={() => paraOp((d, r) => E.indent(d, r, -1))}>⇤</Btn>
          <Btn variant="ghost" aria-label="Increase indent" onClick={() => paraOp((d, r) => E.indent(d, r, 1))}>⇥</Btn>
          <Btn variant="ghost" aria-label="Clear formatting" onClick={() => paraOp((d, r) => E.applyFmt(d, r, { b: null, i: null, u: null, s: null, sz: null, font: null, color: null, hl: null, va: null, caps: null, smallCaps: null, shd: null }))}>Clear</Btn>
          {(["page", "hf"] as Panel[]).map((p) => <Btn key={p} {...tb(panel === p)} title={p === "spell" ? "Spelling (F7; Alt+F7 next issue)" : undefined} onClick={() => setPanel(panel === p ? "none" : p)}>{{ nav: "Navigation", find: "Find", review: "Review", spell: "Spelling", notes: "Notes", page: "Layout", hf: "Header & footer", none: "" }[p]}</Btn>)}
        </BannerGroup>
        <BannerGroup name="Put" keepFocus>
          <Btn variant="ghost" onClick={openLink}>Link</Btn>
          <Btn variant="ghost" onClick={() => imgInput.current?.click()}>Image</Btn>
          <input ref={imgInput} type="file" accept="image/png,image/jpeg,image/gif,image/svg+xml" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void insertImageFile(f); e.target.value = ""; }} />
          <Btn variant="ghost" onClick={() => { setPopVal("3"); setPopVal2("3"); setPop("table"); }}>Table</Btn>
          <Btn variant="ghost" onClick={() => { const d = docRef.current!; snapshot(); const at = E.insertPageBreak(d, curSel().b); changed(undefined, { a: at, b: at }); }}>Page break</Btn>
          <Btn variant="ghost" onClick={() => { setPopVal(""); setPop("comment"); }}>Comment</Btn>
          <Btn variant="ghost" onClick={() => addNote("footnote")} title="Insert a footnote at the cursor (Ctrl+Alt+F)">Footnote</Btn>
        </BannerGroup>
        <BannerGroup name="Polish">
          {(["review", "spell", "notes"] as Panel[]).map((p) => <Btn key={p} {...tb(panel === p)} title={p === "spell" ? "Spelling (F7; Alt+F7 next issue)" : undefined} onClick={() => setPanel(panel === p ? "none" : p)}>{{ nav: "Navigation", find: "Find", review: "Review", spell: "Spelling", notes: "Notes", page: "Layout", hf: "Header & footer", none: "" }[p]}</Btn>)}
        </BannerGroup>
        <BannerGroup name="Glance">
          {(["nav"] as Panel[]).map((p) => <Btn key={p} {...tb(panel === p)} title={p === "spell" ? "Spelling (F7; Alt+F7 next issue)" : undefined} onClick={() => setPanel(panel === p ? "none" : p)}>{{ nav: "Navigation", find: "Find", review: "Review", spell: "Spelling", notes: "Notes", page: "Layout", hf: "Header & footer", none: "" }[p]}</Btn>)}
          <select className="fs-select" aria-label="Zoom" value={String(Math.round(z * 100))} style={{ width: fz(72) }} onChange={(e) => setZoom(Number(e.target.value) / 100)}>
          {[...new Set([50, 75, 100, 125, 150, 175, 200, 250, Math.round(unit * 100)])].sort((a, b) => a - b).map((v) => <option key={v} value={String(v)}>{v}%</option>)}
          </select>
        </BannerGroup>
        <BannerGroup name="Keep">
          <Btn variant="ghost" onClick={() => { setPopVal(path || `/Documents/${doc.title || "Document"}.docx`); setPop("saveas"); }}>Save as…</Btn>
          <Btn variant="ghost" onClick={() => void download()}>Download</Btn>
          <Btn variant="ghost" onClick={print}>Print / PDF</Btn>
          <Btn variant="ghost" data-testid="writer-password" aria-pressed={locked} onClick={async () => {
          if (saveBlocked(encRef.current, encRef.current?.path ?? "")) { setStatus("Unlock the file first (reopen it and enter its password)"); return; }
          const np = await askPassword(path.split("/").pop() || docRef.current?.title || "Document", encRef.current, path);
          if (!np) return;
          encRef.current = np; setLocked(!!np.password); setDirty(true); bump();
          setStatus(np.password ? "Password set — the next save encrypts the file (AES-256)" : "Password removed — the next save writes the file without encryption");
          }}>{locked ? "Password: on" : "Password…"}</Btn>
          <Btn variant="ghost" data-testid="writer-export-md" onClick={() => void exportAs("md")}>Markdown</Btn>
          <Btn variant="ghost" onClick={() => void exportAs("html")}>HTML</Btn>
          <Btn variant="ghost" data-testid="writer-export-txt" onClick={() => void exportAs("txt")}>Text</Btn>
          <Btn variant="ghost" data-testid="writer-import-md" title="Open a Markdown file as a new Word document" onClick={() => mdInput.current?.click()}>From Markdown…</Btn>
          <input ref={mdInput} type="file" accept=".md,.markdown,text/markdown" hidden data-testid="writer-md-file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importMarkdown(f); }} />
        </BannerGroup>
      </AppBanner>
      {/* ---------- contextual rows */}
      {(inTable || imgSel) && (
        <div className="fs-row" style={{ padding: "3px 6px", gap: 4, borderBottom: "1px solid var(--fs-border)", alignItems: "center", flexWrap: "wrap", fontSize: fz(12) }} onMouseDown={(e) => { if ((e.target as HTMLElement).tagName === "BUTTON") e.preventDefault(); }}>
          {inTable && <><span style={{ opacity: 0.7 }}>Table:</span>
            <Btn variant="ghost" onClick={() => tableOp("above")}>Row above</Btn><Btn variant="ghost" onClick={() => tableOp("below")}>Row below</Btn>
            <Btn variant="ghost" onClick={() => tableOp("left")}>Column left</Btn><Btn variant="ghost" onClick={() => tableOp("right")}>Column right</Btn>
            <Btn variant="ghost" onClick={() => tableOp("rdel")}>Delete row</Btn><Btn variant="ghost" onClick={() => tableOp("cdel")}>Delete column</Btn></>}
          {imgSel && <><span style={{ opacity: 0.7 }}>Picture width (px):</span>
            <input className="fs-input" type="number" min={16} max={2000} value={imgSel.w} aria-label="Picture width" style={{ width: fz(80) }} onChange={(e) => resizeSelImage(Math.max(16, Math.min(2000, Number(e.target.value) || 16)))} />
            <span style={{ opacity: 0.7 }}>× {imgSel.h} (aspect locked)</span></>}
        </div>
      )}
      <RecoveryBanner offer={recovery.offer} onRestore={() => void restoreDraft()} onDiscard={() => void recovery.discard()} />
      {pop && (
        <div className="fs-row wpop" style={{ padding: 6, gap: 6, borderBottom: "1px solid var(--fs-border)", alignItems: "center", flexWrap: "wrap" }}>
          {pop === "link" && <><span>Link to</span><input className="fs-input" autoFocus aria-label="Link address" value={popVal} onChange={(e) => setPopVal(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") applyLink(popVal); if (e.key === "Escape") setPop(""); }} style={{ width: fz(320) }} /><Btn onClick={() => applyLink(popVal)}>Apply</Btn><Btn variant="ghost" onClick={() => applyLink(null)}>Remove link</Btn></>}
          {pop === "table" && <><span>Insert table</span><input className="fs-input" type="number" min={1} max={50} aria-label="Rows" value={popVal} onChange={(e) => setPopVal(e.target.value)} style={{ width: fz(60) }} /><span>rows ×</span><input className="fs-input" type="number" min={1} max={20} aria-label="Columns" value={popVal2} onChange={(e) => setPopVal2(e.target.value)} style={{ width: fz(60) }} /><span>columns</span><Btn onClick={() => insertTable(Number(popVal) || 1, Number(popVal2) || 1)}>Insert</Btn></>}
          {pop === "comment" && <><span>Comment</span><input className="fs-input" autoFocus aria-label="Comment text" value={popVal} onChange={(e) => setPopVal(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addComment(popVal); if (e.key === "Escape") setPop(""); }} style={{ width: fz(360) }} /><Btn onClick={() => addComment(popVal)}>Add</Btn></>}
          {pop === "saveas" && <><span>Save as</span><input className="fs-input" autoFocus aria-label="Save path" value={popVal} onChange={(e) => setPopVal(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { const p = popVal.toLowerCase().endsWith(".docx") ? popVal : `${popVal}.docx`; setPop(""); void saveTo(p); } }} style={{ width: fz(340) }} />
            <Btn onClick={() => { const p = popVal.toLowerCase().endsWith(".docx") ? popVal : `${popVal}.docx`; setPop(""); void saveTo(p); }}>Save .docx</Btn>
            <span style={{ fontSize: fz(12), opacity: 0.8 }} data-testid="writer-fidelity">Fidelity: lossless — every part of the original package is kept{view.pane.fidelity ? `; shown read-only: ${view.pane.fidelity}` : ""}.</span></>}
          <Btn variant="ghost" onClick={() => setPop("")}>Cancel</Btn>
        </div>
      )}
      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
        {panel === "nav" && (
          <div className="wside" aria-label="Navigation pane">
            <div className="wside-h">Headings</div>
            {headings.length ? headings.map(({ id, level, text }) => <button key={id} className="wnav" style={{ paddingLeft: 6 + (level - 1) * 12 }} onClick={() => { rootRef.current?.querySelector(`[data-pid="${id}"]`)?.scrollIntoView({ block: "start" }); setSel({ a: { pid: id, off: 0 }, b: { pid: id, off: 0 } }); }}>{text}</button>) : <div style={{ opacity: 0.7, padding: 6 }}>No headings. Apply Heading 1–3 to build an outline.</div>}
          </div>
        )}
        {/* ---------- pages */}
        <div className="wcanvas" role="region" aria-label="Document pages" tabIndex={0} style={{ flex: 1, overflow: "auto", background: "var(--fs-surface-2, #e9ecef)", padding: 24 }}>
          <div style={{ width: g.pageW * z, height: pages * (g.pageH + g.gap) * z, margin: "0 auto", position: "relative" }}>
            <div style={{ transform: `scale(${z})`, transformOrigin: "0 0", width: g.pageW, position: "absolute", left: 0, top: 0 }}>
              <div ref={pagesRef} className="wpages" style={{ position: "absolute", left: 0, top: 0, width: g.pageW }} aria-hidden />
              <div ref={rootRef} className="wdoc" contentEditable suppressContentEditableWarning spellCheck={spellMode === "browser"} onContextMenu={onSpellContext} role="textbox" aria-multiline aria-label="Document body"
                style={{ position: "absolute", left: g.left, top: g.top, width: g.pageW - g.left - g.right, outline: "none", color: "#111", caretColor: "#111" }}
                onKeyDown={onKeyDown} onPaste={onPaste} onCut={onCut} onCopy={onCopy} onClick={onClick} onDrop={(e) => e.preventDefault()} data-testid="writer-body" />
            </div>
          </div>
        </div>
        {panel !== "none" && panel !== "nav" && (
          <div className="wside" style={{ width: fz(290) }}>
            {panel === "find" && <>
              <div className="wside-h">Find and replace</div>
              <input className="fs-input" autoFocus aria-label="Find" placeholder="Find" value={find.q} onChange={(e) => setFind({ ...find, q: e.target.value, at: -1 })} onKeyDown={(e) => { if (e.key === "Enter") runFind(e.shiftKey ? -1 : 1); }} />
              <input className="fs-input" aria-label="Replace with" placeholder="Replace with" value={find.r} onChange={(e) => setFind({ ...find, r: e.target.value })} />
              <label><input type="checkbox" checked={find.matchCase} onChange={(e) => setFind({ ...find, matchCase: e.target.checked })} /> Match case</label>
              <label><input type="checkbox" checked={find.wholeWord} onChange={(e) => setFind({ ...find, wholeWord: e.target.checked })} /> Whole words</label>
              <div className="fs-row" style={{ gap: 4, flexWrap: "wrap" }}><Btn onClick={() => runFind(1)}>Next</Btn><Btn variant="ghost" onClick={() => runFind(-1)}>Previous</Btn><Btn variant="ghost" onClick={replaceOne}>Replace</Btn><Btn variant="ghost" onClick={replaceAll}>Replace all</Btn></div>
            </>}
            {panel === "review" && <>
              <div className="fs-row" style={{ gap: 6, alignItems: "center" }}>
                <Btn {...tb(doc.track.on)} aria-pressed={doc.track.on} onClick={toggleTrack} data-testid="writer-track" title="Record edits as tracked changes (Ctrl+Shift+E)">Track changes</Btn>
              </div>
              <div className="wside-h">Tracked changes ({changes.length})</div>
              <div className="fs-row" style={{ gap: 4, flexWrap: "wrap" }}>
                <Btn variant="ghost" disabled={!changes.length} onClick={() => stepChange(-1)}>Previous</Btn><Btn variant="ghost" disabled={!changes.length} onClick={() => stepChange(1)}>Next</Btn>
                <Btn disabled={!changes.length} onClick={() => resolve(true)}>Accept all</Btn><Btn variant="ghost" disabled={!changes.length} onClick={() => resolve(false)}>Reject all</Btn>
              </div>
              <div role="list" aria-label="Tracked changes" data-testid="writer-changes">
                {changes.slice(0, 200).map((c, i) => <div role="listitem" key={c.key} className={`wchg wchg-${c.kind}`} data-key={c.key}>
                  <button className="wchg-go" onClick={() => goChange(c)}>{c.where ? <span data-testid="writer-change-where" className="wchg-where">{c.where} · </span> : null}<b>{c.text.startsWith("[Table cell merge]") ? "Cell merge" : c.kind === "ins" ? "Inserted" : c.kind === "fmt" ? "Formatted" : c.kind === "para" ? "Paragraph" : "Deleted"}</b>{c.detail ? <span data-testid="writer-change-detail">: {c.detail}</span> : null}{c.author ? ` · ${c.author}` : ""}{c.date ? <span style={{ opacity: 0.7 }}> · {c.date.slice(0, 10)}</span> : null}<span className="wchg-t">{c.text.slice(0, 120) || "(formatting / empty)"}</span></button>
                  <div className="fs-row" style={{ gap: 4 }}><Btn variant="ghost" onClick={() => resolveOne(c, true)}>Accept<span className="sr-only"> change {i + 1}</span></Btn><Btn variant="ghost" onClick={() => resolveOne(c, false)}>Reject<span className="sr-only"> change {i + 1}</span></Btn></div>
                </div>)}
              </div>
              {changes.length > 200 && <div style={{ opacity: 0.75 }}>Showing the first 200 of {changes.length}; Accept all / Reject all cover every change.</div>}
              <div className="wside-h" style={{ marginTop: 10 }}>Comments ({view.pane.comments.length})</div>
              <Btn variant="ghost" onClick={() => { setPopVal(""); setPop("comment"); }}>New comment on selection</Btn>
              {view.pane.comments.map((c) => <button key={c.id} className="wcom" onClick={() => { const m = rootRef.current?.querySelector(`[data-cids~="${c.id}"], .wcmt[data-cids*="${c.id}"]`); m?.scrollIntoView({ block: "center" }); }}><b>{c.author || "Unknown"}</b>{c.date ? <span style={{ opacity: 0.6 }}> · {c.date.slice(0, 10)}</span> : null}<div>{c.text}</div></button>)}
            </>}
            {panel === "spell" && <SpellPanel issues={issues} idx={spellIdx} setIdx={setSpellIdx} sp={speller}
              loading={spellErr || (spellMode === "fusion" && !speller ? "Loading the English (US) dictionary…" : "")}
              context={spellContext} mode={spellMode} setMode={setSpellMode} skipUpper={skipUpper} setSkipUpper={setSkipUpper}
              onGo={goIssue} onChange={fixIssue} onChangeAll={fixAll} onIgnoreOnce={(i) => ignoreIssue(i, false)} onIgnoreAll={(i) => ignoreIssue(i, true)} onAdd={addWord}
              userWords={userWords} onRemoveWord={(w) => { removeUserWord(w); setUserWords(readUserWords()); setSpellGen((g) => g + 1); }} />}
            {panel === "notes" && <>
              <div className="wside-h">Footnotes &amp; endnotes ({notes.length})</div>
              <div className="fs-row" style={{ gap: 4, flexWrap: "wrap" }}>
                <Btn onClick={() => addNote("footnote")}>Insert footnote</Btn><Btn variant="ghost" onClick={() => addNote("endnote")}>Insert endnote</Btn>
              </div>
              {!notes.length && <div style={{ opacity: 0.75 }}>No notes yet. Put the cursor after a word and press Insert footnote (Ctrl+Alt+F).</div>}
              <div role="list" aria-label="Notes" data-testid="writer-notes">
                {notes.map((n) => { const name = `${n.type === "footnote" ? "Footnote" : "Endnote"} ${n.type === "endnote" ? toRomanLower(n.n) : n.n}`; return <div role="listitem" key={`${n.type}:${n.id}`} className="wnote-edit" data-note={`${n.type}:${n.id}`}>
                  <label style={{ display: "flex", flexDirection: "column", gap: 2 }}><b>{name}</b>
                    <textarea className="fs-input" rows={2} aria-label={`${name} text`} defaultValue={n.text} key={`${n.type}:${n.id}:${noteGen}`}
                      onBlur={(e) => commitNote(n.type, n.id, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commitNote(n.type, n.id, (e.target as HTMLTextAreaElement).value); } }} /></label>
                  <div className="fs-row" style={{ gap: 4 }}><Btn variant="ghost" onClick={() => goNote(n)}>Go to<span className="sr-only"> {name}</span></Btn><Btn variant="ghost" onClick={() => removeNote(n)}>Delete<span className="sr-only"> {name}</span></Btn></div>
                </div>; })}
              </div>
            </>}
            {panel === "hf" && view.pane.headers && <HeaderFooter key={view.identity} page={doc.page} headers={view.pane.headers} gen={docGen * 100000 + hfGen} onApply={(fn) => { if (publishedUi.current?.identity !== view.identity) throw new Error("The document changed; choose the picture again."); snapshot(); try { fn(docRef.current!); } catch (e) { undo.current.pop(); throw e; } setDirty(true); bump(); setDocGen((g) => g + 1); }} />}
            {panel === "page" && <PageSetup key={view.identity} page={doc.page} onApply={(o) => { snapshot(); E.setPageSetup(docRef.current!, o); setDirty(true); bump(); setDocGen((g) => g + 1); }} />}
          </div>
        )}
      </div>
      {/* TT59: portalled to <body> — inside the (transformed) window a fixed menu was offset by the window position and
          its autoFocus scrolled the window body, so the pointer no longer matched the text */}
      {spellMenu && typeof document !== "undefined" && createPortal(<>
        <div style={{ position: "fixed", inset: 0, zIndex: 9998 }} onMouseDown={() => setSpellMenu(null)} onContextMenu={(e) => { e.preventDefault(); setSpellMenu(null); }} />
        <div role="menu" aria-label={`Spelling: ${spellMenu.issue.word}`} className="wspell-menu" data-testid="spell-menu" style={{ position: "fixed", left: Math.max(4, Math.min(spellMenu.x, window.innerWidth - 230)), top: Math.max(4, Math.min(spellMenu.y, window.innerHeight - 320)), zIndex: 9999 }}
          onKeyDown={(e) => {
            const items = [...(e.currentTarget.querySelectorAll("[role=menuitem]") as NodeListOf<HTMLElement>)]; const k = items.indexOf(document.activeElement as HTMLElement);
            if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); items[(k + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus(); }
            if (e.key === "Escape") { e.preventDefault(); setSpellMenu(null); rootRef.current?.focus(); }
          }}>
          {spellMenu.issue.kind === "repeat" ? <button role="menuitem" autoFocus onClick={() => fixIssue(spellMenu.issue, "")}>Delete repeated word</button>
            : spellMenu.sugs.length ? spellMenu.sugs.map((s, k) => <button key={s} role="menuitem" autoFocus={k === 0} className="wspell-menu-sug" onClick={() => fixIssue(spellMenu.issue, s)}>{s}</button>)
            : <button role="menuitem" autoFocus disabled>(no suggestions)</button>}
          <hr />
          <button role="menuitem" onClick={() => ignoreIssue(spellMenu.issue, spellMenu.issue.kind === "spell")}>{spellMenu.issue.kind === "spell" ? "Ignore All" : "Ignore"}</button>
          {spellMenu.issue.kind === "spell" && <button role="menuitem" onClick={() => addWord(spellMenu.issue)}>Add to Dictionary</button>}
          <button role="menuitem" onClick={() => { const j = issuesRef.current.indexOf(spellMenu.issue); setSpellIdx(Math.max(0, j)); setPanel("spell"); setSpellMenu(null); }}>Spelling…</button>
        </div>
      </>, document.body)}
      {wordCountOpen && typeof document !== "undefined" && createPortal(
        <div style={{ position: "fixed", inset: 0, zIndex: 10000, background: "rgba(0,0,0,.35)", display: "grid", placeItems: "center", padding: 16 }} onMouseDown={(e) => { if (e.target === e.currentTarget) closeWordCount(); }} onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") { e.preventDefault(); closeWordCount(); }
          else if (e.key === "Tab") {
            const controls = [...e.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled]),input:not([disabled])")].filter(el => el.getClientRects().length > 0);
            const index = controls.indexOf(document.activeElement as HTMLElement);
            e.preventDefault(); controls[(index + (e.shiftKey ? -1 : 1) + controls.length) % controls.length]?.focus();
          }
        }}>
          <section role="dialog" aria-modal="true" aria-label="Word Count" data-testid="writer-word-count" style={{ width: "min(360px, 100%)", padding: 18, borderRadius: 12, color: "var(--fs-ink, #17212b)", background: "var(--fs-surface, #fff)", boxShadow: "0 12px 48px rgba(0,0,0,.3)" }}>
            <div className="fs-row" style={{ justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}><h2 style={{ margin: 0, fontSize: fz(18) }}>Word Count</h2><button ref={wordCountCloseRef} type="button" autoFocus aria-label="Close Word Count" onClick={closeWordCount}>Close</button></div>
            <div className="fs-row" style={{ gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
              {goalStart !== null ? <span data-testid="writer-goal"><Badge tone={goalStatus(goalStart, counts.words, goalTarget).done ? "ok" : "info"}>{goalStatus(goalStart, counts.words, goalTarget).written}/{goalTarget} words this session{goalStatus(goalStart, counts.words, goalTarget).done ? " · done" : ""}</Badge></span> : null}
              <Btn variant="ghost" style={{ color: "var(--fs-ink, #17212b)" }} onClick={() => setGoalStart(goalStart === null ? counts.words : null)} data-testid={goalStart === null ? "writer-goal-start" : "writer-goal-end"}>{goalStart === null ? "Set session goal" : "End goal"}</Btn>
              <label style={{ fontSize: fz(11) }}>Target <input className="fs-input" style={{ width: fz(56) }} type="number" min={1} value={goalTarget} aria-label="Session word goal target" onChange={(e) => setGoalTarget(Math.max(1, Number(e.target.value) || 1))} /></label>
            </div>
            <dl style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "7px 16px", margin: 0 }}>
              {countRow("Pages", pages, "writer-count-pages")}{countRow("Words", wordCountTotal.words, "writer-count-words")}{countRow("Characters (with spaces)", wordCountTotal.characters, "writer-count-chars")}{countRow("Characters (without spaces)", wordCountTotal.charactersNoSpaces, "writer-count-chars-no-spaces")}{countRow("Paragraphs", wordCountTotal.paragraphs, "writer-count-paragraphs")}{countRow("Lines", wordCountTotal.lines, "writer-count-lines")}{countRow("Reading time", readingTimeText(wordCountTotal.words), "writer-read-time")}
              {(wordCountNotes.words > 0 || wordCountNotes.characters > 0) && countRow("Footnotes & endnotes (words)", wordCountNotes.words, "writer-count-notes-words")}
            </dl>
            {wordCountSelection.trim() && <><h3 style={{ fontSize: fz(14), margin: "16px 0 8px" }}>Selection</h3><dl style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "7px 16px", margin: 0 }}>{countRow("Words", wordCountSelected.words, "writer-selection-words")}{countRow("Characters (with spaces)", wordCountSelected.characters, "writer-selection-chars")}{countRow("Characters (without spaces)", wordCountSelected.charactersNoSpaces, "writer-selection-chars-no-spaces")}</dl></>}
            <div style={{ marginTop: 14, fontSize: fz(11), opacity: .75 }}>Counts are based on the document text currently loaded in Writer.</div>
          </section>
        </div>, document.body)}
      <div className="fs-row" style={{ padding: "3px 8px", gap: 12, rowGap: 3, flexWrap: "wrap", borderTop: "1px solid var(--fs-border)", fontSize: fz(12), opacity: 0.85 }} aria-live="polite">
        {doc.track.on && <button className="wtrack-chip" onClick={toggleTrack} data-testid="writer-track-chip" title="Track Changes is on — click to turn off (Ctrl+Shift+E)">Tracking changes</button>}
        {spellMode === "fusion" && speller && <button className="wspell-chip" data-testid="writer-spell-chip" onClick={() => setPanel("spell")} title="Spelling (F7)">{issues.length ? `${issues.length} spelling issue${issues.length === 1 ? "" : "s"}` : "No spelling issues"}</button>}
        <span data-testid="writer-pages">Page count: {pages}</span><span data-testid="writer-words">{counts.words} words</span><span>{counts.chars} characters</span>
        <button ref={wordCountButtonRef} type="button" data-testid="writer-word-count-open" onMouseDown={(e) => e.preventDefault()} onClick={openWordCount} title="Open document and selection word counts">Word count…</button>
        <span style={{ flex: "1 1 180px", minWidth: 120, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} data-testid="writer-status">{status}</span>
        <span title={path || "unsaved"} style={{ maxWidth: "min(40%, 260px)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{path || "unsaved"}</span>
      </div>
    </div>
  );
}

/* ================================================================ helpers */
function countRow(label: string, value: string | number, id: string) {
  return <div style={{ display: "contents" }} key={id}><dt style={{ fontWeight: 600 }}>{label}</dt><dd data-testid={id} style={{ margin: 0, textAlign: "right" }}>{value}</dd></div>;
}
function cellsInRow(r: { items: unknown[] }) { return r.items.filter((c) => (c as { t?: string }).t === "tc").length; }
const toRomanLower = (n: number) => { const m: [number, string][] = [[10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]]; let s = ""; for (const [v, r] of m) while (n >= v) { s += r; n -= v; } return s; };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
function importLegacy(d: WordDoc, m: { title?: string; blocks?: { kind: string; style?: string; runs?: { text: string; bold?: boolean; italic?: boolean; underline?: boolean }[]; rows?: string[][] }[] }) {
  if (!m || !Array.isArray(m.blocks)) return;
  d.title = m.title ?? d.title;
  const first = allParas(d.blocks)[0];
  let pos: E.Pos = { pid: first.id, off: 0 };
  m.blocks.forEach((b, i) => {
    if (b.kind === "table" && b.rows?.length) {
      const t = E.insertTableAfter(d, pos.pid, b.rows.length, Math.max(...b.rows.map((r) => r.length)));
      if (t) { const ps = allParas([t]); let k = 0; for (const row of b.rows) for (let c = 0; c < t.grid.length; c++) { const p = ps[k++]; if (p && row[c]) E.insertText(d, { pid: p.id, off: 0 }, row[c]); } const after = allParas(d.blocks); pos = { pid: after[after.indexOf(ps[ps.length - 1]) + 1].id, off: 0 }; }
      return;
    }
    if (i > 0 && E.plen(E.paraById(d, pos.pid)!) > 0) pos = E.splitParagraph(d, pos);
    const style = b.style === "ListBullet" ? undefined : b.style;
    if (style && style !== "Normal") E.setStyle(d, { a: pos, b: pos }, style);
    if (b.style === "ListBullet") { const p = E.paraById(d, pos.pid)!; p.p = { ...p.p, num: { id: "~bullet", lvl: 0 } }; }
    for (const r of b.runs ?? []) { const s = pos; pos = E.insertText(d, pos, r.text); if (pos.off > s.off) E.applyFmt(d, { a: s, b: pos }, { b: r.bold ? true : null, i: r.italic ? true : null, u: r.underline ? "single" : null }); }
  });
}
function seedWelcome(d: WordDoc) {
  importLegacy(d, { title: "Welcome to Writer", blocks: [
    { kind: "paragraph", style: "Title", runs: [{ text: "Welcome to Writer" }] },
    { kind: "paragraph", style: "Normal", runs: [{ text: "Everything here is a real Word document. Open any " }, { text: ".docx", bold: true }, { text: " and it is edited on this device and saved back without losing the parts Writer does not display." }] },
    { kind: "paragraph", style: "Heading1", runs: [{ text: "Try it" }] },
    { kind: "paragraph", style: "ListBullet", runs: [{ text: "Select text and press Ctrl+B, Ctrl+I or Ctrl+U" }] },
    { kind: "paragraph", style: "ListBullet", runs: [{ text: "Insert a table, an image, a link or a comment from the toolbar" }] },
    { kind: "paragraph", style: "ListBullet", runs: [{ text: "Ctrl+Enter starts a new page; Print / PDF uses the document's page size" }] },
    { kind: "table", rows: [["Feature", "Saved to .docx"], ["Styles, lists, tables", "Yes"], ["Images, links, comments", "Yes"]] },
  ] });
}
/** Converts clipboard HTML into paragraphs with basic formatting (b/i/u/links, h1–h3, li). */
function htmlToParas(html: string): { style?: string; list?: "bullet" | "number"; runs: { text: string; b?: boolean; i?: boolean; u?: boolean; href?: string }[] }[] {
  const dom = new DOMParser().parseFromString(html, "text/html");
  const out: { style?: string; list?: "bullet" | "number"; runs: { text: string; b?: boolean; i?: boolean; u?: boolean; href?: string }[] }[] = [];
  let cur: (typeof out)[number] | null = null;
  const BLOCK = /^(P|DIV|H[1-6]|LI|TR|BLOCKQUOTE|PRE|TABLE|UL|OL|SECTION|ARTICLE)$/;
  const walk = (n: Node, f: { b?: boolean; i?: boolean; u?: boolean; href?: string }, list?: "bullet" | "number") => {
    if (n.nodeType === 3) { const t = (n as Text).data.replace(/\s+/g, " "); if (!t.trim() && !cur) return; if (!cur) { cur = { runs: [] }; out.push(cur); } cur.runs.push({ text: t, ...f }); return; }
    if (n.nodeType !== 1) return;
    const e = n as HTMLElement; const tag = e.tagName;
    if (tag === "STYLE" || tag === "SCRIPT" || tag === "HEAD") return;
    if (tag === "BR") { cur = null; return; }
    const st = e.getAttribute("style") ?? "";
    const nf = { ...f, b: f.b || tag === "B" || tag === "STRONG" || /font-weight:\s*(bold|[6-9]00)/.test(st), i: f.i || tag === "I" || tag === "EM" || /font-style:\s*italic/.test(st), u: f.u || tag === "U" || /text-decoration[^;]*underline/.test(st), href: tag === "A" ? e.getAttribute("href") ?? undefined : f.href };
    const nl = tag === "UL" ? "bullet" : tag === "OL" ? "number" : list;
    if (BLOCK.test(tag)) {
      cur = null;
      if (tag !== "UL" && tag !== "OL" && tag !== "TABLE") { cur = { runs: [], style: /^H([1-3])$/.test(tag) ? `Heading${tag[1]}` : tag === "BLOCKQUOTE" ? "Quote" : undefined, list: tag === "LI" ? nl : undefined }; out.push(cur); }
      e.childNodes.forEach((c) => walk(c, nf, nl));
      cur = null; return;
    }
    e.childNodes.forEach((c) => walk(c, nf, nl));
  };
  walk(dom.body, {});
  return out.map((p) => ({ ...p, runs: p.runs.map((r, i, a) => ({ ...r, text: i === 0 ? r.text.replace(/^\s+/, "") : i === a.length - 1 ? r.text.replace(/\s+$/, "") : r.text })).filter((r) => r.text) })).filter((p) => p.runs.length || p.style);
}
function cleanHtml(root: HTMLElement): string {
  const c = root.cloneNode(true) as HTMLElement;
  c.querySelectorAll(".wpg-sp").forEach((e) => e.remove());
  c.querySelectorAll("[style]").forEach((e) => { (e as HTMLElement).style.marginTop = (e as HTMLElement).style.marginTop && (e as HTMLElement).classList.contains("wp") ? "" : (e as HTMLElement).style.marginTop; });
  c.querySelectorAll("[contenteditable]").forEach((e) => e.removeAttribute("contenteditable"));
  c.querySelectorAll("img").forEach((img) => { /* blob: URLs die with the window; inline them */ try { const cv = document.createElement("canvas"); const src = root.querySelector(`img[data-ti="${img.dataset.ti}"]`) as HTMLImageElement | null; if (src && src.complete) { cv.width = src.naturalWidth; cv.height = src.naturalHeight; cv.getContext("2d")!.drawImage(src, 0, 0); img.src = cv.toDataURL("image/png"); } } catch { /* tainted */ } });
  c.querySelectorAll("[data-kind=page]").forEach((e) => { (e as HTMLElement).style.cssText = "display:block;break-after:page"; });
  return `<style>${PRINT_CSS}</style>${c.innerHTML}`;
}
function AlignIcon({ a }: { a: "left" | "center" | "right" | "justify" }) {
  const rows = [14, 10, 14, 8];
  return <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden>{rows.map((w, i) => { const ww = a === "justify" ? 14 : w; const x = a === "left" || a === "justify" ? 1 : a === "right" ? 15 - ww : (16 - ww) / 2; return <rect key={i} x={x} y={1 + i * 3.3} width={ww} height="1.6" rx="0.8" fill="currentColor" />; })}</svg>;
}
/** TT49: header & footer editor (src/lib/office/hdrftr.ts). One row per paragraph; locked rows are kept verbatim. */
function HeaderFooter({ page, headers, gen, onApply }: { page: WordDoc["page"]; headers: HeaderFooterView; gen: number; onApply: (fn: (d: WordDoc) => void) => void }) {
  const [kind, setKind] = useState<HfKind>("header");
  const [type, setType] = useState<HfType>("default");
  const load = (k: HfKind, t: HfType) => headers[k][t];
  const [edit, setEdit] = useState<{ gen: number; kind: HfKind; type: HfType; lines: HfLine[] } | null>(null);
  const lines = edit && edit.gen === gen && edit.kind === kind && edit.type === type ? edit.lines : load(kind, type);
  const setLines = (value: HfLine[]) => setEdit({ gen, kind, type, lines: value });
  const [focus, setFocus] = useState<{ i: number; at: number } | null>(null);
  const first = page.titlePg ?? false;
  const switchTo = (k: HfKind, t: HfType) => { setKind(k); setType(t); setEdit(null); setFocus(null); };
  const [refusal, setRefusal] = useState("");
  // onApply runs synchronously; TT65: a tracked edit that can't be recorded throws before changing anything — say why, keep the typed lines
  const apply = (fn: (d: WordDoc) => void) => { try { onApply(fn); } catch (e) { setRefusal(e instanceof Error ? e.message : String(e)); return; } setRefusal(""); setEdit(null); };
  const exists = load(kind, type).length > 0;
  const insert = (tok: string) => {
    const i = focus && !lines[focus.i]?.locked ? focus.i : lines.findIndex((l) => !l.locked);
    if (i < 0) { setLines([...lines, { text: tok, align: "center" }]); return; }
    const at = focus && focus.i === i ? focus.at : lines[i].text.length;
    setLines(lines.map((l, j) => (j === i ? { ...l, text: l.text.slice(0, at) + tok + l.text.slice(at) } : l))); setFocus({ i, at: at + tok.length });
  };
  const name = `${type === "first" ? "First-page " : ""}${kind}`;
  /* TT73: a picture (logo) in the header / footer — its relationship goes in that part's own .rels (hdrftr.addHfPicture) */
  const picRef = useRef<HTMLInputElement>(null);
  const addPicture = async (f: File) => {
    const mime = f.type; const data = new Uint8Array(await f.arrayBuffer());
    if (!/^image\/(png|jpeg|gif)$/.test(mime) || data.length > 5 * 1024 * 1024) { setRefusal("Header and footer pictures must be PNG, JPEG or GIF, up to 5 MB"); return; }
    const dims = await new Promise<{ w: number; h: number }>((res) => { const im = new Image(); const u = URL.createObjectURL(new Blob([data], { type: mime })); im.onload = () => { URL.revokeObjectURL(u); res({ w: im.naturalWidth || 200, h: im.naturalHeight || 60 }); }; im.onerror = () => { URL.revokeObjectURL(u); res({ w: 200, h: 60 }); }; im.src = u; });
    const ls = lines; const align = ls.at(-1)?.align ?? "left";
    apply((d) => { const maxW = (d.page.w - d.page.left - d.page.right) / 15, k = Math.min(1, 96 / dims.h, maxW / dims.w); if (ls.length) setHf(d, kind, type, ls); addHfPicture(d, kind, type, data, mime, Math.max(1, Math.round(dims.w * k)), Math.max(1, Math.round(dims.h * k)), f.name.replace(/\.[^.]+$/, ""), align); });
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }} data-testid="hf-panel">
      <div className="wside-h">Header &amp; footer</div>
      {refusal && <div role="alert" data-testid="hf-refusal" style={{ fontSize: "0.9em" }}>{refusal}</div>}
      <div className="fs-row" style={{ gap: 4, flexWrap: "wrap" }} role="tablist" aria-label="Header or footer">
        {(["header", "footer"] as const).map((k) => (["default", ...(first ? ["first"] : [])] as HfType[]).map((t) => (
          <Btn key={k + t} variant={kind === k && type === t ? "primary" : "ghost"} role="tab" aria-selected={kind === k && type === t} onClick={() => switchTo(k, t)}>{t === "first" ? `First-page ${k}` : k[0].toUpperCase() + k.slice(1)}</Btn>
        )))}
      </div>
      <label><input type="checkbox" checked={first} aria-label="Different first page" onChange={(e) => { const on = e.target.checked; apply((d) => setDifferentFirst(d, on)); if (!on && type === "first") switchTo(kind, "default"); }} /> Different first page</label>
      {!exists && <div style={{ fontSize: fz(12), opacity: 0.75 }}>This document has no {name} yet — type below and Apply to add one.</div>}
      {lines.map((l, i) => (
        <div key={l.id ?? `n${i}`} className="fs-row" style={{ gap: 4, alignItems: "center" }} data-testid="hf-line">
          {l.locked ? <span style={{ flex: 1, fontSize: fz(12), opacity: 0.8 }} title="Kept exactly as in the document">{l.text || "(empty)"} <em>· {l.label} — kept as is</em></span>
            : <input className="fs-input" style={{ flex: "1 1 10em", minWidth: "8em" }} aria-label={`${name} line ${i + 1}`} value={l.text} maxLength={2000}
              onChange={(e) => { const v = e.target.value; setLines(lines.map((x, j) => (j === i ? { ...x, text: v } : x))); setFocus({ i, at: e.target.selectionStart ?? v.length }); }}
              onSelect={(e) => setFocus({ i, at: e.currentTarget.selectionStart ?? 0 })} />}
          <select className="fs-select" style={{ flex: "0 0 auto", width: "auto" }} aria-label={`${name} line ${i + 1} alignment`} value={l.align ?? "left"} disabled={l.locked} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, align: e.target.value as HfAlign } : x)))}>
            <option value="left">Left</option><option value="center">Centre</option><option value="right">Right</option>
          </select>
          <Btn variant="ghost" aria-label={`Remove ${name} line ${i + 1}`} onClick={() => setLines(lines.filter((_, j) => j !== i))}>×</Btn>
        </div>
      ))}
      <div className="fs-row" style={{ gap: 4, flexWrap: "wrap" }}>
        <Btn variant="ghost" onClick={() => setLines([...lines, { text: "", align: lines.at(-1)?.align ?? "left" }])}>Add line</Btn>
        <Btn variant="ghost" onClick={() => insert("{PAGE}")}>Insert page number</Btn>
        <Btn variant="ghost" onClick={() => insert("{NUMPAGES}")}>Insert page count</Btn>
        <Btn variant="ghost" title="Tab moves focus in a text box, so this inserts a column tab (centre / right column in a three-part header)" onClick={() => insert("\t")}>Insert tab</Btn>
        <Btn variant="ghost" title="Adds a PNG, JPEG or GIF (a logo) as a new line, at most one inch tall; typed line edits are applied first" onClick={() => picRef.current?.click()}>Insert picture…</Btn>
        <input ref={picRef} type="file" accept="image/png,image/jpeg,image/gif" hidden data-testid="hf-picture-input" aria-label={`Picture for the ${name}`} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void addPicture(f); }} />
      </div>
      <div className="fs-row" style={{ gap: 4 }}>
        <Btn onClick={() => { const ls = lines; apply((d) => { setHf(d, kind, type, ls); }); }}>Apply {name}</Btn>
        {exists && <Btn variant="ghost" onClick={() => apply((d) => removeHf(d, kind, type))}>Remove {name}</Btn>}
      </div>
      <div style={{ fontSize: fz(12), opacity: 0.75 }}>{"{PAGE}"} and {"{NUMPAGES}"} become live page fields. Pictures, other fields and links in a line keep it locked so they are never flattened. Applies to the document&apos;s last section (sections without their own header use it, as in Word).</div>
    </div>
  );
}

function PageSetup({ page: p, onApply }: { page: WordDoc["page"]; onApply: (o: { paper?: string; landscape?: boolean; margins?: { top: number; right: number; bottom: number; left: number } }) => void }) {
  const cur = Object.entries(E.PAPER).find(([, [w, h]]) => (Math.abs(w - Math.min(p.w, p.h)) < 30 && Math.abs(h - Math.max(p.w, p.h)) < 30))?.[0] ?? "Custom";
  const [m, setM] = useState({ top: p.top / 1440, right: p.right / 1440, bottom: p.bottom / 1440, left: p.left / 1440 });
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div className="wside-h">Page setup</div>
      <label>Paper <select className="fs-select" value={cur} onChange={(e) => onApply({ paper: e.target.value })} aria-label="Paper size">{[...Object.keys(E.PAPER), ...(cur === "Custom" ? ["Custom"] : [])].map((k) => <option key={k}>{k}</option>)}</select></label>
      <label>Orientation <select className="fs-select" value={p.landscape || p.w > p.h ? "landscape" : "portrait"} onChange={(e) => onApply({ landscape: e.target.value === "landscape" })} aria-label="Orientation"><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label>
      <div className="wside-h">Margins (inches)</div>
      {(["top", "right", "bottom", "left"] as const).map((k) => <label key={k} style={{ display: "flex", justifyContent: "space-between" }}>{k[0].toUpperCase() + k.slice(1)} <input className="fs-input" type="number" step={0.05} min={0} max={4} value={m[k]} aria-label={`${k} margin`} onChange={(e) => setM({ ...m, [k]: Number(e.target.value) })} style={{ width: 80 }} /></label>)}
      <Btn onClick={() => onApply({ margins: { top: Math.round(m.top * 1440), right: Math.round(m.right * 1440), bottom: Math.round(m.bottom * 1440), left: Math.round(m.left * 1440) } })}>Apply margins</Btn>
      <div style={{ fontSize: fz(12), opacity: 0.75 }}>{(p.w / 1440).toFixed(2)}″ × {(p.h / 1440).toFixed(2)}″ · {p.cols && p.cols > 1 ? `${p.cols} columns (shown as one)` : "1 column"}</div>
    </div>
  );
}
const PRINT_CSS = `.wp{margin:0}.wtbl{border-collapse:collapse;table-layout:fixed;margin:2px 0}.wtbl td{vertical-align:top;padding:2px 6px}.wtbl-b td{border:1px solid #444}.wtok-fieldcode,.wtok-bookmark,.wtok-comment{display:none}.wtok-note{vertical-align:super;font-size:70%}.wtok-del{text-decoration:line-through;color:#b00020}.wtok-ins{text-decoration:underline;color:#0a5}.wlink{color:#0563c1;text-decoration:underline}.wnotes{border-top:1px solid #999;margin-top:18px;padding-top:6px;font-size:9pt}.wnotes-h{font-weight:600}`;
const WRITER_CSS = `
.wspell-sug{text-align:left;padding:4px 8px;border-radius:6px;border:1px solid transparent;background:transparent;color:inherit;font:inherit;cursor:pointer;min-height:28px}
.wspell-sug:hover{background:var(--fs-hover,rgba(0,0,0,.06))}
.wspell-sug.on{border-color:var(--fs-accent,#2563eb);background:var(--fs-accent-soft,rgba(37,99,235,.10));font-weight:600}
.wspell-link{background:none;border:0;padding:2px 0;color:var(--fs-accent,#2563eb);text-align:left;cursor:pointer;font:inherit;text-decoration:underline}
.wspell-chip{background:none;border:0;padding:0;color:inherit;font:inherit;cursor:pointer;text-decoration:underline dotted}
.wspell-menu{min-width:190px;padding:4px;border-radius:10px;border:1px solid var(--fs-border,#ccc);background:var(--fs-panel-solid,#fff);color:var(--fs-text,#111);box-shadow:0 10px 30px rgba(0,0,0,.18);display:flex;flex-direction:column}
.wspell-menu button{text-align:left;padding:6px 10px;min-height:32px;border:0;border-radius:6px;background:transparent;color:inherit;font:inherit;cursor:pointer}
.wspell-menu button:hover,.wspell-menu button:focus-visible{background:var(--fs-accent-soft,rgba(37,99,235,.12));outline:none}
.wspell-menu .wspell-menu-sug{font-weight:600}
.wspell-menu hr{border:0;border-top:1px solid var(--fs-border,#ddd);margin:4px 0}
.writer .wpage{background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.18),0 6px 18px rgba(0,0,0,.08);border-radius:2px}
.writer .wdoc{font-family:${cssFont("Calibri")};font-size:11pt;line-height:1.17}
.writer .wdoc .wp{margin:0;min-height:1em}
.writer .wtbl{border-collapse:collapse;table-layout:fixed;margin:2px 0}
.writer .wtbl td{vertical-align:top;padding:2px 6px;border:1px dashed #d0d4da}
.writer .wtbl.wtbl-b td{border:1px solid #444}
.writer .wtok-fieldcode,.writer .wtok-bookmark,.writer .wtok-comment,.writer .wtok-page,.writer .wtok-column{display:inline-block;width:0;overflow:hidden;vertical-align:baseline}
.writer .wtok-page{display:inline-block;width:100%;border-top:1px dashed #9aa4b2;height:0;margin-top:4px}
.writer .wtok-note{vertical-align:super;font-size:70%;color:#1f4fbf;cursor:help;padding:0 1px}
.writer .wtok-commentRef{display:inline-block;width:8px;height:8px;border-radius:50%;background:#f2b705;vertical-align:super;margin:0 1px}
.writer .wtok-del{text-decoration:line-through;color:#b00020}
.writer .wtok-ins{text-decoration:underline;color:#0a7a3f}
.writer .wtok-math,.writer .wtok-box,.writer .wtok-field,.writer .wtok-other,.writer .wtok-sym{background:#eef2f7;border-radius:3px;padding:0 2px}
.writer .wtok:empty:not(img):not(.wtok-page):not(.wtok-commentRef){display:inline;padding:0;background:none;width:0}
.writer .wtok-image{display:inline-block}
.writer .wtok-noprev{display:inline-flex;align-items:center;justify-content:center;background:#f3f4f6;border:1px dashed #9ca3af;color:#4b5563;font-size:9pt}
.writer img.wimg-sel{outline:2px solid #2563eb;outline-offset:1px}
.writer .wlink{color:#0563c1;text-decoration:underline;cursor:text}
.writer .wcmt{background:rgba(242,183,5,.22)}
.writer .wbox{border-left:2px solid #c7d2fe;padding-left:3px}
.writer .wopq{background:#f3f4f6;color:#4b5563;border:1px dashed #cbd5e1;padding:2px 6px;margin:2px 0;font-size:9pt;border-radius:3px}
.writer .wnotes{border-top:1px solid #9ca3af;margin-top:18px;padding-top:6px;font-size:9pt;color:#222}
.writer .wnotes-h{font-weight:600;margin-bottom:4px}.writer .wnote{display:flex;gap:6px}.writer .wnote>sup{font-size:7.5pt;line-height:1.3;min-width:1.1em;text-align:right;vertical-align:baseline;font-weight:600}
.writer .wside{width:220px;overflow:auto;border-left:1px solid var(--fs-border);border-right:1px solid var(--fs-border);padding:8px;display:flex;flex-direction:column;gap:6px;font-size:${fz(13)}}
.writer .wside-h{font-weight:600;opacity:.85}
.writer .wnav{all:unset;cursor:pointer;padding:3px 6px;border-radius:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.writer .wnav:hover,.writer .wcom:hover{background:var(--fs-hover, rgba(0,0,0,.06))}
.writer .wcom{all:unset;cursor:pointer;display:block;padding:6px;border-radius:6px;border:1px solid var(--fs-border)}
.writer .sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
.writer .wchg-go{display:block;width:100%;text-align:left;background:none;border:0;padding:0;color:inherit;font:inherit;cursor:pointer}
.writer .wchg-t{display:block;overflow-wrap:anywhere}
.writer .wtrack-chip{border:1px solid #b00020;color:#8a0019;background:#fff4f6;border-radius:999px;padding:0 8px;font:inherit;cursor:pointer}
.writer .wchg{padding:4px 6px;border-radius:6px;border-left:3px solid #0a7a3f;background:rgba(10,122,63,.06)}
.writer .wchg-del{border-left-color:#b00020;background:rgba(176,0,32,.06)}
.writer .wsep{width:1px;align-self:stretch;background:var(--fs-border);margin:0 2px}
`;
