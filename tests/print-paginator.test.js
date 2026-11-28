"use strict";

// Print pagination core tests: block flow with splitting, chapter page
// breaks, recto chapter openers (blank verso insertion to a fixpoint),
// even page count enforcement, and physical folio numbering.

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const exportSrc = fs.readFileSync(path.join(ROOT, "scripts", "export.html"), "utf8");
const utilsSrc = fs.readFileSync(path.join(ROOT, "scripts", "utils.html"), "utf8");

function extractFunction(src, name) {
  const marker = "function " + name + "(";
  const startIdx = src.indexOf(marker);
  if (startIdx === -1) throw new Error("function not found: " + name);
  const braceIdx = src.indexOf("{", startIdx);
  let depth = 0;
  let i = braceIdx;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") {
      depth--;
      if (depth === 0) break;
    }
  }
  return src.slice(startIdx, i + 1);
}

const code = [
  extractFunction(exportSrc, "paginateFlow_"),
  extractFunction(exportSrc, "bookPrintGeometry_"),
  extractFunction(exportSrc, "bookPrintTextOrigin_"),
  extractFunction(exportSrc, "bookHeadText_"),
  extractFunction(exportSrc, "bookPrintPageHtml_"),
  extractFunction(utilsSrc, "escapeHtml"),
].join("\n\n");

const api = new Function(code + "\nreturn { paginateFlow_, bookPrintGeometry_, bookPrintTextOrigin_, bookHeadText_, bookPrintPageHtml_ };")();

let passed = 0;
let failed = 0;

function log(name, ok, detail) {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "ok   " : "FAIL ") + name + (ok || !detail ? "" : " :: " + detail));
}

const pg = api.paginateFlow_;

// --- basic flow ---
log("blocks fill pages in order", (function () {
  const r = pg([100, 100, 100], 250, {});
  return r.pages.length === 2 &&
    r.pages[0].firstBlock === 0 && r.pages[0].lastBlock === 1 &&
    r.pages[1].firstBlock === 2 && r.pages[1].lastBlock === 2;
})());
log("tall block splits across pages", (function () {
  const r = pg([600], 250, {});
  return r.pages.length === 3 &&
    r.pages.every(p => p.firstBlock === 0 && p.lastBlock === 0) &&
    !r.pages.some(p => p.blank);
})());
log("split block continues on the next page", (function () {
  const r = pg([400, 100], 250, {});
  // 400px block: page 1 (250) + page 2 (150); the 100px block fits on page 2
  return r.pages.length === 2 &&
    r.pages[0].lastBlock === 0 && r.pages[1].firstBlock === 0 && r.pages[1].lastBlock === 1;
})());
log("zero-height block still lands", (function () {
  const r = pg([100, 0, 100], 250, {});
  return r.pages.length === 1 && r.pages[0].lastBlock === 2;
})());
log("empty input yields one page", pg([], 250, {}).pages.length === 1);

// --- chapter breaks ---
log("chapter start forces a fresh page", (function () {
  const r = pg([100, 100, 100], 250, { chapterStarts: [1] });
  return r.pages.length === 2 &&
    r.pages[0].firstBlock === 0 && r.pages[0].lastBlock === 0 &&
    r.pages[1].firstBlock === 1;
})());
log("chapter folio = physical page number", (function () {
  const r = pg([100, 100, 100], 250, { chapterStarts: [1] });
  return r.chapterFolios[1] === 2 && !(0 in r.chapterFolios);
})());

// --- recto chapter openers ---
log("recto start: blank before a verso opener", (function () {
  // chapter at block 1 lands on page 2 (index 1 = verso) -> blank inserted
  const r = pg([100, 100, 100], 250, { chapterStarts: [1], rectoStart: true });
  return r.pages.length === 3 &&
    r.pages[1].blank === true &&
    r.pages[2].firstBlock === 1 &&
    r.chapterFolios[1] === 3;
})());
log("recto start: no blank when opener is already recto", (function () {
  // chapter at block 0 = page 1 (recto) - nothing inserted
  const r = pg([100, 100], 250, { chapterStarts: [0], rectoStart: true });
  return r.pages.length === 1 && !r.pages.some(p => p.blank) && r.chapterFolios[0] === 1;
})());
log("recto start: fixpoint for cascading parities", (function () {
  // chapters at blocks 1 and 2: both force fresh pages (pages 2 and 3);
  // page 2 is verso -> blank -> chapter 2 moves to page 4 (verso) -> blank ...
  const r = pg([50, 50, 50], 250, { chapterStarts: [1, 2], rectoStart: true });
  const opens = r.pages.map((p, i) => p.blank ? "B" : (p.firstBlock === 1 || p.firstBlock === 2) ? "C" : "T").join("");
  // both openers must sit on odd physical pages (even indexes)
  const c1 = r.pages.findIndex(p => !p.blank && p.firstBlock === 1);
  const c2 = r.pages.findIndex(p => !p.blank && p.firstBlock === 2);
  return c1 % 2 === 0 && c2 % 2 === 0 && r.pages[c1 - 1].blank === true && r.pages[c2 - 1].blank === true;
})());
log("blank pages carry no blocks", (function () {
  const r = pg([100, 100, 100], 250, { chapterStarts: [1], rectoStart: true, evenCount: true });
  return r.pages.filter(p => p.blank).every(p => p.firstBlock === -1 && p.lastBlock === -1);
})());
log("recto openers use physical folios after blanks", (function () {
  const r = pg([100, 100, 100], 250, { chapterStarts: [1], rectoStart: true });
  return r.chapterFolios[1] === 3 && r.pages.length === 3;
})());

// --- even page count ---
log("even count appends a trailing blank", (function () {
  // three 200px blocks on 250px pages = 3 pages (blocks move whole)
  const r = pg([200, 200, 200], 250, { evenCount: true });
  return r.pages.length === 4 && r.pages[3].blank === true;
})());
log("even count leaves an even total alone", (function () {
  const r = pg([200, 200], 250, { evenCount: true });
  return r.pages.length === 2 && !r.pages.some(p => p.blank);
})());
log("even count runs after recto blanks", (function () {
  // 3 pages + 1 recto blank = 4 (even) -> no trailing blank added
  const r = pg([200, 200, 200], 250, { chapterStarts: [1], rectoStart: true, evenCount: true });
  return r.pages.length === 4 && r.pages.filter(p => p.blank).length === 1;
})());

// --- folio map ---
log("folios number every physical page from 1", (function () {
  const r = pg([200, 200, 200], 250, { chapterStarts: [2], evenCount: true });
  return r.chapterFolios[2] === 3;
})());
log("chapter folios map every opener", (function () {
  const r = pg([50, 50, 50, 50], 250, { chapterStarts: [0, 2], rectoStart: true });
  return 0 in r.chapterFolios && 2 in r.chapterFolios &&
    r.chapterFolios[0] % 2 === 1 && r.chapterFolios[2] % 2 === 1;
})());

// --- parts (pixel-exact slices for split blocks) ---
log("parts record exact slices for splits", (function () {
  const r = pg([400], 250, {});
  return r.pages.length === 2 &&
    r.pages[0].parts.length === 1 && r.pages[0].parts[0].from === 0 && r.pages[0].parts[0].h === 250 &&
    r.pages[1].parts[0].from === 250 && r.pages[1].parts[0].h === 150;
})());
log("parts stack whole blocks in order", (function () {
  const r = pg([100, 100, 40], 250, {});
  return r.pages[0].parts.length === 3 &&
    r.pages[0].parts[0].h === 100 &&
    r.pages[0].parts[2].from === 0 && r.pages[0].parts[2].h === 40;
})());
log("whole-move block parts land on their own page", (function () {
  const r = pg([100, 100, 100], 250, {});
  return r.pages[1].parts.length === 1 && r.pages[1].parts[0].block === 2 && r.pages[1].parts[0].from === 0;
})());

// --- front-matter breaks (fresh page, no recto blank) ---
log("front-matter breaks force fresh pages", (function () {
  const r = pg([100, 100], 250, { pageBreaks: [1] });
  return r.pages.length === 2 && r.pages[1].firstBlock === 1;
})());
log("front-matter breaks get no recto blank", (function () {
  const r = pg([100, 100], 250, { pageBreaks: [1], rectoStart: true });
  return r.pages.length === 2 && !r.pages.some(p => p.blank);
})());

// --- print geometry (trim + bleed, 1in = 96px) ---
const geo = api.bookPrintGeometry_({ trimW: 6, trimH: 9, gutter: 0.75, marginOuter: 0.5, marginTop: 0.5, marginBottom: 0.5, bleed: true });
log("geometry: bleed page grows on three edges", geo.pageW === 588 && geo.pageH === 888);
log("geometry: text block = trim minus margins", geo.textW === 456 && geo.textH === 768);
log("geometry: no bleed page equals trim", (function () {
  const g = api.bookPrintGeometry_({ trimW: 6, trimH: 9, gutter: 0.75, marginOuter: 0.5, marginTop: 0.5, marginBottom: 0.5, bleed: false });
  return g.pageW === 576 && g.pageH === 864 && g.bleedOut === 0;
})());
log("text origin: recto binds left (gutter there)", (function () {
  const o = api.bookPrintTextOrigin_(geo, "recto");
  return o.left === 72 && o.top === 60; // 0.75in gutter; 0.125 bleed + 0.5 margin
})());
log("text origin: verso mirrors to the other edge", (function () {
  const o = api.bookPrintTextOrigin_(geo, "verso");
  return o.left === 60; // 0.125 bleed + 0.5 outer
})());

// --- page emitter (slices + furniture) ---
const fblocks = [
  { html: "<p>front</p>", h: 100, isFront: true, isChapterStart: false, chapterIndex: -1 },
  { html: "<h1>One</h1>", h: 100, isFront: false, isChapterStart: true, chapterIndex: 0 },
  { html: "<p>body</p>", h: 100, isFront: false, isChapterStart: false, chapterIndex: 0 }
];
const fps = { runningHeads: "author-title", folioPos: "bottom-center", gutter: 0.75, marginOuter: 0.5, marginTop: 0.5, marginBottom: 0.5, trimW: 6, trimH: 9, bleed: true, chapterStart: "right" };
const fgeo = api.bookPrintGeometry_(fps);
const fflow = pg([100, 100, 100], 100, { chapterStarts: [1], pageBreaks: [0] });
log("emitter: slices clip with pixel offsets", (function () {
  const html = api.bookPrintPageHtml_(fflow.pages[0], 0, fblocks, fgeo, fps, { title: "T", author: "A" });
  return html.indexOf("class='pg-part'") !== -1 && html.indexOf("margin-top:-0px") !== -1 &&
    html.indexOf("data-folio='1'") !== -1 && html.indexOf("data-parity='recto'") !== -1;
})());
log("emitter: front matter gets no head or folio", (function () {
  const html = api.bookPrintPageHtml_(fflow.pages[0], 0, fblocks, fgeo, fps, { title: "T", author: "A" });
  return html.indexOf("pg-head") === -1 && html.indexOf("pg-folio") === -1;
})());
log("emitter: chapter opener keeps folio, drops head", (function () {
  const html = api.bookPrintPageHtml_(fflow.pages[1], 1, fblocks, fgeo, fps, { title: "T", author: "A" });
  return html.indexOf("pg-head") === -1 && html.indexOf("class='pg-folio'") !== -1 &&
    html.indexOf(">2</div>") !== -1;
})());
log("emitter: body page carries the running head", (function () {
  // page index 2 -> folio 3 -> recto -> head = title for author-title mode
  const html = api.bookPrintPageHtml_(fflow.pages[2], 2, fblocks, fgeo, fps, { title: "T", author: "A" });
  return html.indexOf("pg-head") !== -1 && html.indexOf(">T</div>") !== -1;
})());
log("emitter: outside folio aligns per parity", (function () {
  const ps2 = Object.assign({}, fps, { folioPos: "bottom-outside" });
  const r = api.bookPrintPageHtml_(fflow.pages[2], 2, fblocks, fgeo, ps2, { title: "T", author: "A" });
  const v = api.bookPrintPageHtml_(fflow.pages[2], 3, fblocks, fgeo, ps2, { title: "T", author: "A" });
  return r.indexOf("text-align:right") !== -1 && v.indexOf("text-align:left") !== -1;
})());
log("emitter: blank pages print nothing", (function () {
  const html = api.bookPrintPageHtml_({ firstBlock: -1, lastBlock: -1, blank: true, parts: [] }, 3, fblocks, fgeo, fps, { title: "T", author: "A" });
  return html.indexOf("blank") !== -1 && html.indexOf("pg-head") === -1 && html.indexOf("pg-folio") === -1 && html.indexOf("pg-part") === -1;
})());

// --- print document (two-pass TOC, self-contained output) ---
log("two-pass pagination rebuilds the TOC", exportSrc.indexOf("function bookPrintFlow_") !== -1 &&
  exportSrc.indexOf('tocMode: "folios", chapterFolios: folios') !== -1 &&
  exportSrc.indexOf("bookPrintMeasure_(build(folios), geo, typeClasses)") !== -1);
log("emitted blocks carry the real TOC folios", exportSrc.indexOf("blocks = m2.blocks;") !== -1 &&
  exportSrc.indexOf("Either way the EMITTED blocks come from pass 2") !== -1);
log("print TOC folios are fixed width", exportSrc.indexOf(".toc-folio { min-width: 2.5em; text-align: right; font-variant-numeric: tabular-nums; }") !== -1 &&
  exportSrc.indexOf(".toc-dots") !== -1);
log("print doc stamps pages at trim+bleed", exportSrc.indexOf("@page { size: ") !== -1 &&
  exportSrc.indexOf("function bookPrintPageHtml_") !== -1 &&
  exportSrc.indexOf("break-after: page") !== -1);
log("print doc embeds woff2 fonts", exportSrc.indexOf("function bookFontFacesBase64_") !== -1 &&
  exportSrc.indexOf("format('woff2')") !== -1 &&
  exportSrc.indexOf("url(data:font/woff2;base64,") !== -1);
log("print download wired", exportSrc.indexOf("function downloadPrintInterior_") !== -1 &&
  exportSrc.indexOf("-print-interior.html") !== -1);
log("print shares the book assembly", exportSrc.indexOf("function bookContentHtml_") !== -1 &&
  exportSrc.indexOf('book = bookContentHtml_({') !== -1);
log("print slices use flow-root wrappers", exportSrc.indexOf("<div class='bwrap'>") !== -1 &&
  exportSrc.indexOf(".bwrap { display: flow-root; }") !== -1);

console.log(passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
