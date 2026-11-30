"use strict";

// Print interior setup tests: trim presets, resolved geometry (bleed math,
// KDP gutter by page count), print settings defaults and the Previewer's
// print-trim device views.

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const exportSrc = fs.readFileSync(path.join(ROOT, "scripts", "export.html"), "utf8");
const stylesSrc = fs.readFileSync(path.join(ROOT, "Styles.html"), "utf8");
const indexSrc = fs.readFileSync(path.join(ROOT, "Index.html"), "utf8");
const bindEventsSrc = fs.readFileSync(path.join(ROOT, "scripts", "bind-events.html"), "utf8");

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

function extractVar(src, name) {
  const startIdx = src.indexOf("var " + name + " ");
  if (startIdx === -1) throw new Error("var not found: " + name);
  const endIdx = src.indexOf(";", startIdx);
  return src.slice(startIdx, endIdx + 1);
}

const code = [
  extractVar(exportSrc, "BOOK_PRINT_TRIM_PRESETS"),
  extractVar(exportSrc, "BOOK_PAPER_STOCKS"),
  extractFunction(exportSrc, "bookPrintTrim_"),
  extractFunction(exportSrc, "bookPaperStock_"),
  extractFunction(exportSrc, "bookGutterForPages_"),
  extractFunction(exportSrc, "bookPageCountEstimate_"),
  extractFunction(exportSrc, "previewerDeviceSpec_"),
  extractFunction(exportSrc, "bookPrintSetup_"),
  extractFunction(exportSrc, "previewerParity_"),
  extractFunction(exportSrc, "previewerParityMargins_"),
  extractFunction(exportSrc, "previewerSpreadBase_"),
  extractFunction(exportSrc, "bookHeadText_"),
  extractFunction(exportSrc, "numClamp_"),
  extractFunction(exportSrc, "bookCopyrightStyle_"),
  extractFunction(exportSrc, "bookPrintTypeCss_"),
].join("\n\n");

const harness =
  "var __settings = {};\n" +
  "function getBookSettings_() { return __settings; }\n" +
  code + "\n" +
  "return { setSettings(s) { __settings = s; }, BOOK_PRINT_TRIM_PRESETS, BOOK_PAPER_STOCKS, bookPrintTrim_, bookPaperStock_, bookGutterForPages_, bookPageCountEstimate_, previewerDeviceSpec_, bookPrintSetup_, previewerParity_, previewerParityMargins_, previewerSpreadBase_, bookHeadText_, bookCopyrightStyle_, bookPrintTypeCss_ };";

const api = new Function(harness)();

let passed = 0;
let failed = 0;

function log(name, ok, detail) {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "ok   " : "FAIL ") + name + (ok || !detail ? "" : " :: " + detail));
}

// --- trim presets ---
const presets = api.BOOK_PRINT_TRIM_PRESETS;
log("ten trim presets", presets.length === 10);
log("trim ids unique", new Set(presets.map(t => t.id)).size === presets.length);
log("trims have positive sizes", presets.every(t => t.w > 0 && t.h > 0));
log("includes trade trims", ["5x8", "5.5x8.5", "6x9", "7x10", "8.5x11", "8.27x11.69"].every(id =>
  presets.some(t => t.id === id)));
log("default trim is 5.5x8.5", presets[2].id === "5.5x8.5");

// --- bookPrintTrim_ ---
log("trim lookup by id", api.bookPrintTrim_("6x9").w === 6 && api.bookPrintTrim_("6x9").h === 9);
log("unknown trim falls back to 5.5x8.5", api.bookPrintTrim_("nope").id === "5.5x8.5");

// --- previewer device spec ---
log("print: device resolves trim", (function () {
  const s = api.previewerDeviceSpec_("print:6x9");
  return s.kind === "print" && s.trim.w === 6 && s.trim.h === 9;
})());
log("legacy paperback is print 6x9", (function () {
  const s = api.previewerDeviceSpec_("paperback");
  return s.kind === "print" && s.trim.id === "6x9";
})());
log("screen device passes through", api.previewerDeviceSpec_("kindle").kind === "device" &&
  api.previewerDeviceSpec_("kindle").id === "kindle");
log("blank device defaults to ipad", api.previewerDeviceSpec_("").id === "ipad");

// --- resolved print geometry ---
function setup(over, pages) {
  api.setSettings(Object.assign({}, over || {}));
  return api.bookPrintSetup_(pages);
}

const d = setup({});
log("defaults to 5.5x8.5", d.trimW === 5.5 && d.trimH === 8.5);
log("default margins 0.5", d.marginOuter === 0.5 && d.marginTop === 0.5 && d.marginBottom === 0.5);
log("default running heads author/title", d.runningHeads === "author-title");
log("default folio bottom center", d.folioPos === "bottom-center");
log("default chapter start right", d.chapterStart === "right");

const nb = setup({}, 100);
log("no bleed page equals trim", nb.pageW === 5.5 && nb.pageH === 8.5);
const bl = setup({ printBleed: true }, 100);
log("bleed adds 0.125 x 0.25", bl.pageW === 5.625 && bl.pageH === 8.75 && bl.bleed === true);

// --- KDP gutter by page count ---
log("gutter 24-150 pp", setup({}, 100).gutter === 0.375);
log("gutter 151-300 pp", setup({}, 200).gutter === 0.5);
log("gutter 301-500 pp", setup({}, 400).gutter === 0.625);
log("gutter 501-700 pp", setup({}, 600).gutter === 0.75);
log("gutter 701+ pp", setup({}, 800).gutter === 0.875);
log("gutter override wins", setup({ printGutter: "0.75" }, 100).gutter === 0.75);

// --- custom trim + margins ---
log("custom trim honored", (function () {
  const s = setup({ printTrim: "7x10", printMarginOuter: "0.75" }, 300);
  return s.trimW === 7 && s.trimH === 10 && s.marginOuter === 0.75 && s.trimId === "7x10";
})());
log("running heads / folio / chapter start honored", (function () {
  const s = setup({ printRunningHeads: "none", printFolioPos: "bottom-outside", printChapterStart: "any" }, 100);
  return s.runningHeads === "none" && s.folioPos === "bottom-outside" && s.chapterStart === "any";
})());

// --- source / UI guards ---
log("print settings defaulted", exportSrc.indexOf('if (!s.printTrim) s.printTrim = "5.5x8.5";') !== -1 &&
  exportSrc.indexOf('if (s.printBleed === undefined) s.printBleed = false;') !== -1);
log("print fields read live", exportSrc.indexOf('s.printTrim = get("bookSetupPrintTrim")') !== -1 &&
  exportSrc.indexOf('s.printMarginOuter = get("bookSetupPrintMarginOuter")') !== -1 &&
  exportSrc.indexOf('s.printBleed = pbleed') !== -1);
log("print trim select filled", exportSrc.indexOf('fillPrintTrimSelect_("bookSetupPrintTrim")') !== -1 &&
  indexSrc.indexOf('id="bookSetupPrintTrim"') !== -1);
log("print fields in book setup", ["bookSetupPrintGutter", "bookSetupPrintMarginOuter", "bookSetupPrintMarginTop",
  "bookSetupPrintMarginBottom", "bookSetupPrintBleed", "bookSetupPrintRunningHeads",
  "bookSetupPrintFolioPos", "bookSetupPrintChapterStart", "bookSetupPrintPaper"].every(id => indexSrc.indexOf('id="' + id + '"') !== -1));
log("print optgroup in device select", indexSrc.indexOf('id="previewerPrintTrims"') !== -1 &&
  exportSrc.indexOf('ensurePreviewerDeviceOptions_') !== -1);
log("extra e-reader devices offered", ["kindle-fire", "paperwhite", "kobo-clara", "kobo-libra", "nook"].every(v =>
  indexSrc.indexOf('value="' + v + '"') !== -1));
log("device select respects print spec", exportSrc.indexOf('previewerDeviceSpec_(st.device)') !== -1 &&
  exportSrc.indexOf('frame.setAttribute("data-device", devSpec.kind === "print" ? "print" : devSpec.id)') !== -1);
log("print margins feed the preview", exportSrc.indexOf('--pv-print-pad-l') !== -1 &&
  exportSrc.indexOf('previewerParityMargins_(ps, parity)') !== -1 &&
  exportSrc.indexOf('--pv-print-pad-l", (m.left / tw * 100)') !== -1);

// --- style guards (preview = export parity for the new views) ---
log("print frame css present", stylesSrc.indexOf('.previewer-frame[data-device="print"]') !== -1 &&
  stylesSrc.indexOf('--pv-trim-ar') !== -1 &&
  stylesSrc.indexOf('var(--pv-print-pad-l') !== -1);
log("new device css present", ["kindle-fire", "paperwhite", "kobo-clara", "kobo-libra", "nook"].every(v =>
  stylesSrc.indexOf('.previewer-frame[data-device="' + v + '"]') !== -1));

// --- guides overlay ---
log("guides markup present", ["previewerGuides", "pg-trim", "pg-text", "pg-gutter", "pg-outer",
  "pg-head", "pg-folio", "pgBleedLabel"].every(id => indexSrc.indexOf(id) !== -1));
log("guides toggle bound", exportSrc.indexOf("function togglePreviewerGuides_") !== -1 &&
  bindEventsSrc.indexOf('previewer-guides') !== -1 &&
  indexSrc.indexOf('id="previewerGuidesBtn"') !== -1);
log("guides labels live from settings", exportSrc.indexOf('setTxt("pg-gutter-label", "Gutter " + inch(ps.gutter)') !== -1 &&
  exportSrc.indexOf('setTxt("pg-folio-label"') !== -1 && exportSrc.indexOf('setTxt("pg-head-label"') !== -1);
log("guides trim inset honors bleed", exportSrc.indexOf('--pv-trim-inset-t') !== -1 &&
  exportSrc.indexOf('ps.bleed ? (0.125 / th * 100) + "%" : "0px"') !== -1 &&
  exportSrc.indexOf('ps.bleed ? (0.125 / tw * 100) + "%" : "0px"') !== -1);
log("guides auto-open jumps to trim view", exportSrc.indexOf('st.device = "print:" + bookPrintSetup_().trimId') !== -1);
log("guides css present", stylesSrc.indexOf(".previewer-guides .pg-trim") !== -1 &&
  stylesSrc.indexOf(".previewer-guides .pg-gutter") !== -1 &&
  stylesSrc.indexOf(".previewer-guides .pg-head") !== -1 &&
  stylesSrc.indexOf(".previewer-guides .pg-folio") !== -1 &&
  stylesSrc.indexOf(".previewer-guides .pg-bleed-tag") !== -1);
log("guides button is-on style", stylesSrc.indexOf(".previewer-setup-btn.is-on") !== -1);

// --- fit-to-stage device sizing ---
log("devices fill the stage", stylesSrc.indexOf("width: min(calc(100% - var(--dev-bezel-h)), calc((100cqh - var(--dev-bezel-v)) * var(--dev-ratio)))") !== -1);
log("devices carry own ratio/bezel/font", ["iphone", "ipad", "kindle", "kindle-fire", "paperwhite",
  "kobo-clara", "kobo-libra", "nook", "print"].every(v => {
  const m = stylesSrc.match(new RegExp('\\[data-device="' + v.replace(/-/g, "\\-") + '"\\] \\{([\\s\\S]*?)\\n    \\}'));
  return m && m[1].includes("--dev-ratio") && m[1].includes("--dev-bezel-h") && m[1].includes("--dev-font");
}));
log("type scales with the frame (cqw)", stylesSrc.indexOf("font-size: calc(var(--dev-font, 2.8125cqw) * var(--pv-font-scale, 1))") !== -1 &&
  exportSrc.indexOf('page.style.setProperty("--pv-font-scale"') !== -1);
log("no fixed px font sizes on screens", !/previewer-screen[^}]*font-size:\s*\d+px/.test(stylesSrc));
log("overlay verticals are height-relative", stylesSrc.indexOf("var(--pv-ov-t, 6.5%)") !== -1 &&
  stylesSrc.indexOf("var(--pv-ov-b, 6.5%)") !== -1 &&
  exportSrc.indexOf('--pv-ov-t') !== -1 && exportSrc.indexOf('(ps.marginTop / th * 100)') !== -1);

// --- paper stock bulk + spine width ---
log("four paper stocks", api.BOOK_PAPER_STOCKS.length === 4);
log("stock ids unique", new Set(api.BOOK_PAPER_STOCKS.map(p => p.id)).size === 4);
log("KDP bulk constants (inches/page)", (function () {
  const byId = {};
  api.BOOK_PAPER_STOCKS.forEach(p => byId[p.id] = p.ppi);
  return byId.white === 0.002252 && byId.cream === 0.0025 &&
    byId["premium-color"] === 0.002347 && byId["standard-color"] === 0.002252;
})());
log("stock lookup + white fallback", api.bookPaperStock_("cream").ppi === 0.0025 &&
  api.bookPaperStock_("nope").id === "white");
log("spine = pages x bulk", (function () {
  const w = setup({}, 300), c = setup({ printPaper: "cream" }, 300);
  return Math.abs(w.spineW - 300 * 0.002252) < 0.001 && Math.abs(c.spineW - 0.75) < 0.0005;
})());
log("paper + pages exposed in setup", setup({ printPaper: "cream" }, 100).paper === "cream" &&
  setup({ printPaper: "cream" }, 100).pages === 100 &&
  setup({ printPaper: "cream" }, 100).paperShort === "cream");
log("bulk-aware auto gutter", (function () {
  // cream 300 pp is a thicker book than white 300 pp -> deeper gutter bucket
  return setup({ printPaper: "cream" }, 300).gutter === 0.625 &&
    setup({ printPaper: "white" }, 300).gutter === 0.5;
})());
log("bulk gutter override wins", setup({ printPaper: "cream", printGutter: "0.5" }, 300).gutter === 0.5);
log("gutter table helper", api.bookGutterForPages_(100) === 0.375 &&
  api.bookGutterForPages_(800) === 0.875 &&
  api.bookGutterForPages_(300, api.bookPaperStock_("cream")) === 0.625);
log("page estimate feeds auto gutter", exportSrc.indexOf("function bookPageCountEstimate_") !== -1 &&
  exportSrc.indexOf("? bookPageCountEstimate_()") !== -1);

// --- verso/recto mirroring ---
log("parity: odd folios are rectos", api.previewerParity_(0) === "recto" && api.previewerParity_(2) === "recto");
log("parity: even folios are versos", api.previewerParity_(1) === "verso" && api.previewerParity_(3) === "verso");
log("recto margins: gutter left", (function () {
  const m = api.previewerParityMargins_({ gutter: 0.75, marginOuter: 0.5 }, "recto");
  return m.left === 0.75 && m.right === 0.5;
})());
log("verso margins: gutter right", (function () {
  const m = api.previewerParityMargins_({ gutter: 0.75, marginOuter: 0.5 }, "verso");
  return m.left === 0.5 && m.right === 0.75;
})());
log("parity applied at landings", exportSrc.indexOf("function applyPreviewerParity_") !== -1 &&
  exportSrc.indexOf("applyPreviewerParity_(idx)") !== -1 &&
  exportSrc.indexOf("applyPreviewerParity_();") !== -1);
log("bleed follows the outer edge", exportSrc.indexOf('--pv-trim-inset-l') !== -1 &&
  exportSrc.indexOf('parity === "verso" ? inset : "0px"') !== -1 &&
  stylesSrc.indexOf("left: var(--pv-trim-inset-l, 0)") !== -1);
log("verso guides swap sides", stylesSrc.indexOf(".previewer-guides.pv-verso .pg-gutter") !== -1 &&
  stylesSrc.indexOf(".previewer-guides.pv-verso .pg-outer") !== -1 &&
  exportSrc.indexOf('guidesEl.classList.toggle("pv-verso"') !== -1);

// --- two-page spread ---
log("spread base: folio 1 opens alone", api.previewerSpreadBase_(0) === 0);
log("spread base: verso+recto couples", api.previewerSpreadBase_(1) === 1 &&
  api.previewerSpreadBase_(2) === 1 && api.previewerSpreadBase_(3) === 3 &&
  api.previewerSpreadBase_(4) === 3);
log("spread base: clamped + floored", api.previewerSpreadBase_(-5) === 0 && api.previewerSpreadBase_(2.7) === 1);
log("spread button + windows present", ["previewerSpreadBtn", "previewerScreenA", "previewerScreenB",
  "previewerPageB"].every(id => indexSrc.indexOf('id="' + id + '"') !== -1) &&
  exportSrc.indexOf("function togglePreviewerSpread_") !== -1 &&
  bindEventsSrc.indexOf("previewer-spread") !== -1);
log("spread steps facing pairs", exportSrc.indexOf("previewerSpreadBase_(base)") !== -1 &&
  exportSrc.indexOf("syncPreviewerSpreadB_") !== -1 &&
  exportSrc.indexOf("if (st.spread)") !== -1);
log("spread label shows both folios", exportSrc.indexOf('"Pages " + (base + 1)') !== -1 &&
  exportSrc.indexOf('\\u2013" + (base + 2)') !== -1);
log("spread mirrors window B margins", exportSrc.indexOf('applyTo(frame, "verso")') !== -1 &&
  exportSrc.indexOf('applyTo(screenB, "recto")') !== -1);
log("spread blank facing page at opening", exportSrc.indexOf('"pv-blank", previewerSpreadBase_(idx) === 0') !== -1 &&
  stylesSrc.indexOf(".previewer-screen.pv-blank") !== -1);
log("spread css + wide modal", stylesSrc.indexOf(".previewer-frame.is-spread") !== -1 &&
  stylesSrc.indexOf("var(--pv-spread-ar") !== -1 &&
  stylesSrc.indexOf(".previewer-modal-card.is-spread") !== -1 &&
  exportSrc.indexOf("--pv-spread-ar") !== -1);
log("spread modal beats the 1180px cap", (function () {
  // .modal.previewer-modal .previewer-modal-card caps at 1180px - the spread
  // rule must match that specificity AND raise max-width, or the modal never
  // widens and the facing pages just shrink.
  const m = stylesSrc.match(/\.modal\.previewer-modal \.previewer-modal-card\.is-spread \{([^}]*)\}/);
  return !!m && m[1].includes("max-width: min(96vw, 1760px)") && m[1].includes("width: min(96vw, 1760px)");
})());
log("spread fills both windows", exportSrc.indexOf("function previewerPageEls_") !== -1 &&
  exportSrc.indexOf('removeAttribute("id")') !== -1 &&
  exportSrc.indexOf("syncPreviewerSpreadB_(true)") !== -1);
log("spread is print-only (jumps to trim)", exportSrc.indexOf('st.device = "print:" + bookPrintSetup_().trimId') !== -1 &&
  exportSrc.indexOf("spreadOn") !== -1);

// --- paper stock + print hint UI ---
log("paper stock field wired", exportSrc.indexOf('s.printPaper = get("bookSetupPrintPaper")') !== -1 &&
  exportSrc.indexOf('if (!s.printPaper) s.printPaper = "white";') !== -1 &&
  exportSrc.indexOf('setSelectValue_("bookSetupPrintPaper"') !== -1);
log("print hint live", indexSrc.indexOf('id="bookSetupPrintHint"') !== -1 &&
  exportSrc.indexOf("function updateBookSetupPrintHint_") !== -1 &&
  bindEventsSrc.indexOf("updateBookSetupPrintHint_") !== -1);
log("hint shows pages + spine + gutter", exportSrc.indexOf('stock.short') !== -1 &&
  exportSrc.indexOf('"auto gutter "') !== -1 &&
  exportSrc.indexOf("bookGutterForPages_(pages, stock)") !== -1);

// --- print furniture: running heads + folios ---
log("head: author verso / title recto", (function () {
  const ps = { runningHeads: "author-title" };
  return api.bookHeadText_(ps, "verso", "T", "A") === "A" && api.bookHeadText_(ps, "recto", "T", "A") === "T";
})());
log("head: title verso / author recto swap", (function () {
  const ps = { runningHeads: "title-author" };
  return api.bookHeadText_(ps, "verso", "T", "A") === "T" && api.bookHeadText_(ps, "recto", "T", "A") === "A";
})());
log("head: none gives empty", api.bookHeadText_({ runningHeads: "none" }, "recto", "T", "A") === "");
log("furniture markup present", ["previewer-furniture", "pf-head", "pf-folio"].every(c =>
  indexSrc.indexOf('class="' + c + '"') !== -1));
log("furniture renderer wired", exportSrc.indexOf("function renderPreviewerFurniture_") !== -1 &&
  exportSrc.indexOf("renderPreviewerFurniture_();") !== -1 &&
  exportSrc.indexOf('f.querySelector(".pf-head")') !== -1 &&
  exportSrc.indexOf('f.querySelector(".pf-folio")') !== -1);
log("folios count like the page label", exportSrc.indexOf('folio.textContent = (isFront || ps.folioPos === "none") ? "" : String(idx + 1)') !== -1);
log("heads suppressed on chapter openers", exportSrc.indexOf("var isChStart = starts.indexOf(idx) !== -1;") !== -1 &&
  exportSrc.indexOf('(isFront || isChStart) ? "" : bookHeadText_') !== -1);
log("folio outside mirrors with parity", exportSrc.indexOf('folio.classList.toggle("pf-outside", ps.folioPos === "bottom-outside")') !== -1 &&
  stylesSrc.indexOf(".previewer-furniture.pv-verso .pf-folio.pf-outside") !== -1 &&
  stylesSrc.indexOf(".previewer-furniture.pv-recto .pf-folio.pf-outside") !== -1);
log("furniture scales with page type", stylesSrc.indexOf("font-size: calc(var(--dev-font, 2.8125cqw) * var(--pv-font-scale, 1) * 0.72)") !== -1 &&
  stylesSrc.indexOf(".previewer-furniture .pf-head") !== -1 && stylesSrc.indexOf(".previewer-furniture .pf-folio") !== -1);
log("furniture fills spread window B", exportSrc.indexOf('var furn = document.querySelector("#previewerScreenA .previewer-furniture")') !== -1 &&
  exportSrc.indexOf('document.querySelector("#previewerScreenB .previewer-furniture")') !== -1);

// Regression: bookPrintTypeCss_ reads the copyright style through its
// own resolver (it once referenced an undeclared `cw` and threw at run).
{
  api.setSettings({ copyrightAlign: "left", copyrightSize: "0.75", copyrightTop: "70" });
  let css = "";
  let threw = false;
  try { css = api.bookPrintTypeCss_(); } catch (e) { threw = true; }
  log("print type css builds without external state", !threw && typeof css === "string" && css.length > 500);
  log("print copyright rules resolve the theme values",
    css.indexOf(".print-type .copyright { text-align: left; text-indent: 0; margin-top: 70%; font-size: 0.75em;") !== -1,
    css.split("\n").filter(l => l.indexOf(".print-type .copyright {") !== -1)[0]);
  api.setSettings({});
}

console.log(passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
