"use strict";

// Book typography + theme tests: fonts registry integrity, paragraph-gap
// parity across exports, chapter title styling and theme preset sanity.

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const exportSrc = fs.readFileSync(path.join(ROOT, "scripts", "export.html"), "utf8");
const stylesSrc = fs.readFileSync(path.join(ROOT, "Styles.html"), "utf8");
const indexSrc = fs.readFileSync(path.join(ROOT, "Index.html"), "utf8");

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
  extractVar(exportSrc, "BOOK_FONTS"),
  extractVar(exportSrc, "BOOK_THEME_DEFAULTS"),
  extractFunction(exportSrc, "bookThemePreset_"),
  extractVar(exportSrc, "BOOK_THEME_PRESETS"),
  extractFunction(exportSrc, "bookFontStack_"),
  extractFunction(exportSrc, "bookFontFaceCss_"),
  extractFunction(exportSrc, "numClamp_"),
  extractFunction(exportSrc, "bookInitialStyle_"),
  extractFunction(exportSrc, "bookOpeningSettings_"),
  extractFunction(exportSrc, "epubStyleCss"),
].join("\n\n");

// stub used only when epubStyleCss() is called without a settings object
const harness =
  "function getBookSettings_() { return JSON.parse(JSON.stringify(BOOK_THEME_DEFAULTS)); }\n" +
  code + "\n" +
  "return { BOOK_FONTS, BOOK_THEME_DEFAULTS, BOOK_THEME_PRESETS, bookThemePreset_, bookFontStack_, bookFontFaceCss_, numClamp_, bookInitialStyle_, bookOpeningSettings_, epubStyleCss };";

const api = new Function(harness)();

let passed = 0;
let failed = 0;

function log(name, ok, detail) {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "PASS" : "FAIL") + ": " + name + (detail && !ok ? " -- " + detail : ""));
}

function cssFor(over) {
  return api.epubStyleCss(Object.assign({}, api.BOOK_THEME_DEFAULTS, over));
}

console.log("== epubStyleCss: paragraph gap parity ==");

log("gap 0.5em + indent", cssFor({ paraGap: "0.5", indent: true }).indexOf("p { margin-top: 0; margin-bottom: 0.5em; text-indent: 0; line-height: 1.4; }") !== -1 &&
  cssFor({ paraGap: "0.5", indent: true }).indexOf("p.subsequent { text-indent: 1.5em; }") !== -1);
log("gap 0.5em + no indent", cssFor({ paraGap: "0.5", indent: false }).indexOf("p { margin-top: 0; margin-bottom: 0.5em; text-indent: 0; line-height: 1.4; }") !== -1 &&
  cssFor({ paraGap: "0.5", indent: false }).indexOf("p.subsequent { text-indent: 0; }") !== -1);
log("gap default is zero", cssFor({}).indexOf("p { margin-top: 0; margin-bottom: 0; text-indent: 0; line-height: 1.4; }") !== -1);
log("no stray 0 0 0.4em paragraph rule", cssFor({ indent: false }).indexOf("p { margin: 0 0 0.4em") === -1);

console.log("== epubStyleCss: fonts ==");

log("body font EB Garamond", cssFor({ bodyFont: "eb-garamond" }).indexOf("body { font-family: 'EB Garamond', Georgia, serif;") !== -1);
log("unknown body font falls back to Georgia", cssFor({ bodyFont: "nope" }).indexOf("body { font-family: Georgia, 'Times New Roman', serif;") !== -1);
log("heading font Cinzel", cssFor({ headingFont: "cinzel" }).indexOf("font-family: Cinzel, Georgia, serif; }") !== -1);
log("heading font same as body", cssFor({ headingFont: "" }).indexOf("h2, h3 { text-align: left; font-weight: normal; line-height: 1.35; font-style: italic; }") !== -1);

console.log("== epubStyleCss: chapter title + paragraph style ==");

const titleCss = cssFor({ chapterTitleAlign: "left", chapterTitleSize: "1.8", chapterTitleWeight: "700", chapterTitleTracking: "2" });
log("title align left", titleCss.indexOf("h1 { text-align: left;") !== -1);
log("title weight 700", titleCss.indexOf("font-weight: 700;") !== -1);
log("title size 1.8em", titleCss.indexOf("font-size: 1.8em; margin: 2.5em 0 1.8em;") !== -1);
log("title tracking 2px", titleCss.indexOf("letter-spacing: 2px;") !== -1);
log("left-aligned text disables justify", cssFor({ justify: false }).indexOf("text-align: left; hyphens: none") !== -1);
log("drop caps off removes rule", cssFor({ dropCaps: false }).indexOf(".dcap") === -1);
// Golden fixture: the exact owner-tested universal drop-cap block (EMBER
// universal handoff 2026-11-28, §2.3; confirmed Kindle iOS / Apple Books /
// Thorium). Values and order are the tested baseline - do not tweak without
// independent reader validation (§2.4).
const goldenDropCapBlock =
  "/* Universal drop caps: reference-inspired diagnostic */\n" +
  "p.first {\n" +
  "    text-indent: 0;\n" +
  "    -webkit-line-box-contain: block inline replaced;\n" +
  "}\n" +
  "p.first span.dcap {\n" +
  "    float: left;\n" +
  "    font-family: Baskerville, serif;\n" +
  "    font-size: 370%;\n" +
  "    font-weight: normal;\n" +
  "    font-style: normal;\n" +
  "    text-decoration: none;\n" +
  "    text-transform: uppercase;\n" +
  "    line-height: 0.6 !important;\n" +
  "    margin-top: 0.07em;\n" +
  "    margin-right: 0.05em;\n" +
  "    margin-bottom: 0;\n" +
  "    margin-left: 0;\n" +
  "}\n" +
  "@media amzn-kf8 {\n" +
  "    p.first span.dcap {\n" +
  "        font-size: 180%;\n" +
  "        margin-top: -0.24em;\n" +
  "        margin-right: 0.18em;\n" +
  "    }\n" +
  "}\n" +
  "@media amzn-mobi {\n" +
  "    p.first span.dcap {\n" +
  "        float: none;\n" +
  "        font-size: 3em;\n" +
  "        font-weight: bold;\n" +
  "        line-height: inherit !important;\n" +
  "        margin: 0;\n" +
  "    }\n" +
  "}\n";
const dropCapCss = cssFor({ dropCaps: true });
log("drop caps on keeps rule", dropCapCss.indexOf(".dcap") !== -1);
log("golden universal block emitted verbatim", dropCapCss.indexOf(goldenDropCapBlock) !== -1);
log("no stale drop-cap declarations", dropCapCss.indexOf("display: flow-root") === -1 &&
  dropCapCss.indexOf("height: 0.9") === -1 && dropCapCss.indexOf("line-height: 0.86") === -1 &&
  dropCapCss.indexOf("font-size: 3.1em") === -1);
log("flow-root kept in previewer (independent surface)", stylesSrc.indexOf(".previewer-page p.first { text-indent: 0; display: flow-root; }") !== -1);
log("drop caps off keeps openers unindented (V model)", cssFor({ dropCaps: false, indent: true }).indexOf("p.first") === -1);
log("no-dropcaps opener mirrors V (unindented)", stylesSrc.indexOf(".previewer-page.pv-no-dropcaps p.first { text-indent: 0; display: block;") !== -1 &&
  stylesSrc.indexOf(".previewer-page.pv-no-dropcaps.pv-no-indent p.first { text-indent: 0; }") !== -1);
log("previewer mirrors the V paragraph model", stylesSrc.indexOf(".previewer-page p.subsequent { text-indent: 1.5em; }") !== -1 &&
  stylesSrc.indexOf(".previewer-page.pv-no-indent p.subsequent { margin: 0 0 var(--pv-para-gap, 0); text-indent: 0; }") !== -1);
log("subheads italic left (Atticus convention)", cssFor({}).indexOf("h2, h3 { text-align: left;") !== -1 && cssFor({}).indexOf("font-style: italic;") !== -1);
log("scene break styles available", cssFor({}).indexOf(".scene-break.sb-rules::before") !== -1 && cssFor({}).indexOf(".scene-break.sb-blank") !== -1);
log("scene break class selection in epubBookBody", exportSrc.indexOf('sceneStyle === "rules" ? " sb-rules"') !== -1 && exportSrc.indexOf('sceneStyle === "blank" ? " sb-blank"') !== -1);
log("epigraph detection in epubBookBody", exportSrc.indexOf('root.firstElementChild.tagName === "BLOCKQUOTE"') !== -1);
log("epigraph style present", cssFor({}).indexOf(".epigraph {") !== -1 && cssFor({}).indexOf("font-variant: small-caps") !== -1);

console.log("== font face css ==");

const faces = api.bookFontFaceCss_("fonts/", ["eb-garamond"]);
log("3 faces for EB Garamond", (faces.match(/@font-face/g) || []).length === 3);
log("regular face url", faces.indexOf("src: url(fonts/eb-garamond-400.woff2) format('woff2');") !== -1);
log("italic face", faces.indexOf("font-style: italic; font-weight: 400;") !== -1 && faces.indexOf("eb-garamond-400i.woff2") !== -1);
log("bold face", faces.indexOf("font-style: normal; font-weight: 700;") !== -1 && faces.indexOf("eb-garamond-700.woff2") !== -1);
log("empty prefix works", api.bookFontFaceCss_("", ["cinzel"]).indexOf("url(cinzel-400.woff2)") !== -1);
log("system fonts have no @font-face", api.bookFontFaceCss_("fonts/", ["georgia"]) === "");
log("stack fallback", api.bookFontStack_("nope") === api.bookFontStack_("georgia"));

console.log("== theme presets ==");

const presets = api.BOOK_THEME_PRESETS;
log("17 presets (Atticus base)", presets.length === 17, "got " + presets.length);
log("unique ids", new Set(presets.map(t => t.id)).size === presets.length);
log("all builtIn", presets.every(t => t.builtIn === true));
log("all version 1", presets.every(t => t.version === 1));
log("all fonts exist in registry", presets.every(t =>
  !!api.BOOK_FONTS[t.settings.bodyFont] && (t.settings.headingFont === "" || !!api.BOOK_FONTS[t.settings.headingFont])));
log("all settings complete", presets.every(t => {
  const s = t.settings;
  return ["bodyFont", "headingFont", "lineHeight", "paraGap", "indent", "justify", "dropCaps",
    "dropCapSize", "sceneBreak", "sceneBreakStyle", "chapterTitleAlign", "chapterTitleSize",
    "chapterTitleWeight", "chapterTitleTracking", "imprintName", "imprintLogo"].every(k => k in s);
}));
log("ornament presets use rules style", presets.filter(t => t.settings.sceneBreakStyle === "rules").length === 5);
const merged = api.bookThemePreset_("x", "X", "lora", "cinzel", { paraGap: "0.5", indent: false });
log("preset override merges", merged.settings.paraGap === "0.5" && merged.settings.indent === false && merged.settings.bodyFont === "lora");
log("preset override leaves defaults", merged.settings.dropCaps === api.BOOK_THEME_DEFAULTS.dropCaps);

console.log("== font assets on disk ==");

const fontDir = path.join(ROOT, "fonts");
const diskFiles = new Set(fs.readdirSync(fontDir).filter(f => f.endsWith(".woff2")));
const referenced = new Set();
let missing = [];
Object.keys(api.BOOK_FONTS).forEach(id => {
  const files = api.BOOK_FONTS[id].files || {};
  Object.keys(files).forEach(k => {
    referenced.add(files[k]);
    if (!diskFiles.has(files[k])) missing.push(id + ":" + files[k]);
  });
});
log("every registry file exists on disk", missing.length === 0, missing.join(", "));
const orphans = Array.from(diskFiles).filter(f => !referenced.has(f));
log("no orphan font files", orphans.length === 0, orphans.join(", "));

console.log("== previewer / export parity guards ==");

log("previewer uses para-gap var", stylesSrc.indexOf("var(--pv-para-gap, 0)") !== -1);
log("previewer uses body-font var", stylesSrc.indexOf("var(--pv-body-font, Georgia, serif)") !== -1);
log("previewer uses heading-font var", stylesSrc.indexOf("var(--pv-heading-font, inherit)") !== -1);
log("previewer uses title vars", stylesSrc.indexOf("var(--pv-title-align, center)") !== -1 && stylesSrc.indexOf("var(--pv-title-size, 1.6em)") !== -1);
log("HTML export uses the gap", exportSrc.indexOf('"p { margin: 0 0 " + gapHtml + "em; text-indent: "') !== -1);
log("EPUB embeds fonts into the zip", exportSrc.indexOf("\"OEBPS/fonts/\" + f.name") !== -1 && exportSrc.indexOf("fontManifest") !== -1);
log("theme picker markup present", ["bookThemeSelect", "bookThemeSaveAs", "bookThemeUpdate", "bookThemeDuplicate", "bookThemeDelete", "bookThemeHint"].every(id => indexSrc.indexOf('id="' + id + '"') !== -1));
log("typography controls present", ["bookSetupParaGap", "bookSetupBodyFont", "bookSetupHeadingFont", "bookSetupTitleAlign", "bookSetupTitleSize", "bookSetupTitleWeight"].every(id => indexSrc.indexOf('id="' + id + '"') !== -1));

console.log("== opening typography: resolved theme (spec §3) ==");
const osDefault = api.bookOpeningSettings_(Object.assign({}, api.BOOK_THEME_DEFAULTS));
log("untouched theme resolves to legacy drop", osDefault.legacy === true && osDefault.style === "drop");
log("resolver defaults per spec", osDefault.raisedSize === 2.5 && osDefault.quoteScale === 1.8 &&
  osDefault.leadInWords === 3 && osDefault.leadInTracking === 0.02 && osDefault.raisedWeight === "400" &&
  osDefault.quoteTreatment === "normal" && osDefault.leadInMode === "off" && osDefault.applyTo === "chapters");
log("explicit initial style opts in", api.bookOpeningSettings_(Object.assign({}, api.BOOK_THEME_DEFAULTS, { initialStyle: "raised" })).legacy === false);
log("lead-in selection opts in", api.bookOpeningSettings_(Object.assign({}, api.BOOK_THEME_DEFAULTS, { leadInMode: "first-word" })).legacy === false);
log("panel defaults keep legacy output", api.bookOpeningSettings_(Object.assign({}, api.BOOK_THEME_DEFAULTS,
  { leadInMode: "off", openingApplyTo: "both", raisedSize: "2.5", raisedQuote: "normal" })).legacy === true);
log("legacy style derives from dropCaps", api.bookInitialStyle_(Object.assign({}, api.BOOK_THEME_DEFAULTS, { dropCaps: false })) === "none" &&
  api.bookInitialStyle_(Object.assign({}, api.BOOK_THEME_DEFAULTS, { dropCaps: true })) === "drop" &&
  api.bookInitialStyle_(Object.assign({}, api.BOOK_THEME_DEFAULTS, { initialStyle: "raised" })) === "raised");
log("numClamp rejects junk and range breaks", api.numClamp_("abc", 1.25, 3.5, 2.5) === 2.5 &&
  api.numClamp_(NaN, 1, 10, 3) === 3 && api.numClamp_(Infinity, 1, 10, 3) === 3 &&
  api.numClamp_(99, 1.25, 3.5, 2.5) === 2.5 && api.numClamp_(0.5, 1, 10, 3) === 3 &&
  api.numClamp_("2.7", 1.25, 3.5, 2.5) === 2.7);
{
  const junk = api.bookOpeningSettings_(Object.assign({}, api.BOOK_THEME_DEFAULTS,
    { initialStyle: "raised", raisedSize: "big", raisedWeight: "bold", leadInWords: "many",
      leadInTracking: 100, raisedQuote: "huge", raisedFont: "custom", raisedFontId: "x; } body { color: red" }));
  log("invalid theme input falls back safely", junk.raisedSize === 2.5 && junk.raisedWeight === "400" &&
    junk.leadInWords === 3 && junk.leadInTracking === 0.02 && junk.quoteTreatment === "normal" &&
    junk.raisedFontStack === "inherit");
}
log("custom font resolves through registry", api.bookOpeningSettings_(Object.assign({}, api.BOOK_THEME_DEFAULTS,
  { initialStyle: "raised", raisedFont: "custom", raisedFontId: "marcellus" })).raisedFontStack === "Marcellus, Georgia, serif");
log("heading font resolves to heading stack", api.bookOpeningSettings_(Object.assign({}, api.BOOK_THEME_DEFAULTS,
  { initialStyle: "raised", raisedFont: "heading", headingFont: "cinzel" })).raisedFontStack.indexOf("Cinzel") !== -1);

console.log("== opening typography: css (spec §6) ==");
function ruleBody(css, sel) {
  const i = css.indexOf(sel + " {");
  if (i === -1) return "";
  const j = css.indexOf("}", i);
  return css.slice(i, j + 1);
}
const raisedCss = cssFor({ dropCaps: false, initialStyle: "raised" });
log("raised block emitted with defaults", raisedCss.indexOf("p.ember-opening-raised span.ember-raised-cap {") !== -1 &&
  raisedCss.indexOf("font-family: inherit;") !== -1 && raisedCss.indexOf("font-size: 2.5em;") !== -1 &&
  raisedCss.indexOf("font-weight: 400;") !== -1 && raisedCss.indexOf("line-height: 1;") !== -1 &&
  raisedCss.indexOf("vertical-align: baseline;") !== -1 && raisedCss.indexOf("display: inline;") !== -1 &&
  raisedCss.indexOf("float: none;") !== -1);
log("raised mode carries no drop-cap css", raisedCss.indexOf(".dcap") === -1 && raisedCss.indexOf("p.first") === -1);
log("opening paragraph unindented", raisedCss.indexOf("p.ember-opening {\n    text-indent: 0;\n}") !== -1);
log("quote rule only when enlarged", raisedCss.indexOf("ember-opening-quote") === -1 &&
  cssFor({ dropCaps: false, initialStyle: "raised", raisedQuote: "enlarged", raisedQuoteSize: "2.2" })
    .indexOf("p.ember-opening-raised span.ember-opening-quote {") !== -1 &&
  cssFor({ dropCaps: false, initialStyle: "raised", raisedQuote: "enlarged", raisedQuoteSize: "2.2" })
    .indexOf("font-size: 2.2em;") !== -1);
{
  const body = ruleBody(raisedCss, "p.ember-opening-raised span.ember-raised-cap").replace(/line-height/g, "");
  log("raised css stays conservative", body !== "" &&
    ["float: left", "height:", "flow-root", "initial-letter", "text-transform", "position:", "margin-top: -"].every(bad => body.indexOf(bad) === -1));
}
log("no first-letter or generated content in opening css", raisedCss.indexOf("::first-letter") === -1 &&
  raisedCss.indexOf("initial-letter") === -1);
log("drop mode has no raised selectors", (function () {
  const dropCss = cssFor({ initialStyle: "drop" });
  return dropCss.indexOf("ember-raised") === -1 && dropCss.indexOf("ember-opening-quote") === -1 &&
    dropCss.indexOf("p.first span.dcap {") !== -1;
})());
log("drop + lead-in keeps golden block plus small caps", (function () {
  const c = cssFor({ initialStyle: "drop", leadInMode: "first-n-words", leadInTracking: "0.06" });
  return c.indexOf("p.first span.dcap {") !== -1 && c.indexOf("span.ember-leadin-smallcaps {") !== -1 &&
    c.indexOf("letter-spacing: 0.06em;") !== -1 && c.indexOf("ember-raised-cap") === -1;
})());
log("small-caps-only mode emits small caps rule", (function () {
  const c = cssFor({ dropCaps: false, initialStyle: "none", leadInMode: "first-word" });
  return c.indexOf("span.ember-leadin-smallcaps {") !== -1 && c.indexOf(".dcap") === -1 &&
    c.indexOf("ember-raised-cap") === -1 && c.indexOf("p.ember-opening {") !== -1;
})());
log("lead-in rule omitted when off", cssFor({ dropCaps: false, initialStyle: "raised" }).indexOf("ember-leadin-smallcaps") === -1);
log("raised values follow the resolved theme", (function () {
  const c = cssFor({ dropCaps: false, initialStyle: "raised", raisedSize: "3.2", raisedWeight: "700" });
  return c.indexOf("font-size: 3.2em;") !== -1 && c.indexOf("font-weight: 700;") !== -1;
})());
log("out-of-range raised size falls back", cssFor({ dropCaps: false, initialStyle: "raised", raisedSize: "99" }).indexOf("font-size: 2.5em;") !== -1);
log("custom font stack lands in css", cssFor({ dropCaps: false, initialStyle: "raised", raisedFont: "custom", raisedFontId: "marcellus" })
  .indexOf("font-family: Marcellus, Georgia, serif;") !== -1);
log("font input cannot inject css", (function () {
  const c = cssFor({ dropCaps: false, initialStyle: "raised", raisedFont: "custom", raisedFontId: "x; } body { color: red" });
  return c.indexOf("font-family: inherit;") !== -1 && c.indexOf("color: red") === -1;
})());

console.log("== opening typography: previewer parity ==");
log("previewer mirrors raised rules", stylesSrc.indexOf(".previewer-page p.ember-opening-raised span.ember-raised-cap {") !== -1 &&
  stylesSrc.indexOf(".previewer-page span.ember-leadin-smallcaps {") !== -1 &&
  stylesSrc.indexOf(".previewer-page p.ember-opening { text-indent: 0; }") !== -1);
log("previewer feeds raised vars", ["--pv-raised-size", "--pv-raised-font", "--pv-raised-weight", "--pv-quote-size", "--pv-leadin-track"].every(v => exportSrc.indexOf('"' + v + '"') !== -1));
log("opening controls present", ["bookSetupInitialStyle", "bookSetupOpeningApplyTo", "bookSetupLeadInMode", "bookSetupLeadInWords", "bookSetupLeadInTracking", "bookSetupRaisedSize", "bookSetupRaisedFont", "bookSetupRaisedFontCustom", "bookSetupRaisedWeight", "bookSetupRaisedQuote", "bookSetupRaisedQuoteSize"].every(id => indexSrc.indexOf('id="' + id + '"') !== -1));
log("raised-only controls hide per mode", exportSrc.indexOf("function updateBookSetupOpeningVis_()") !== -1 &&
  exportSrc.indexOf('show("bookSetupRaisedRow", style === "raised")') !== -1 &&
  exportSrc.indexOf('show("bookSetupLeadInWordsField", lead === "first-n-words")') !== -1);
log("theme snapshot includes opening fields", exportSrc.indexOf('"initialStyle", "openingApplyTo", "raisedSize", "raisedFont", "raisedFontId"') !== -1 &&
  exportSrc.indexOf("initialStyle: s.initialStyle, openingApplyTo: s.openingApplyTo,") !== -1);

console.log("== version V: golden stylesheet (handover §3/§8.1) ==");
// The fixture theme (justify, auto hyphens, 1.4 line height, zero gap,
// 1.5em subsequent indent) must reproduce the exact V declarations.
{
  const v = cssFor({});
  log("V alignment rule exact", v.indexOf("p { text-align: justify; hyphens: auto; }") !== -1);
  log("V paragraph rule exact", v.indexOf("p { margin-top: 0; margin-bottom: 0; text-indent: 0; line-height: 1.4; }") !== -1);
  log("V subsequent rule exact", v.indexOf("p.subsequent { text-indent: 1.5em; }") !== -1);
  log("webkit-hyphens removed from generic p rule", v.indexOf("p { text-align: justify; hyphens: auto; -webkit-hyphens") === -1 &&
    v.indexOf("p { text-align: left; hyphens: none; -webkit-hyphens") === -1);
  log("V longhand drop-cap margins exact", v.indexOf("    margin-top: 0.07em;\n    margin-right: 0.05em;\n    margin-bottom: 0;\n    margin-left: 0;\n") !== -1 &&
    v.indexOf("margin: 0.07em 0.05em 0 0;") === -1);
  log("legacy Kindle fallback margin kept", v.indexOf("@media amzn-mobi {") !== -1 && v.indexOf("        margin: 0;\n") !== -1);
  log("both Amazon media queries kept", v.indexOf("@media amzn-kf8 {") !== -1 && v.indexOf("        margin-top: -0.24em;") !== -1);
}
log("nonzero gap maps to explicit margins", cssFor({ paraGap: "0.6" }).indexOf("p { margin-top: 0; margin-bottom: 0.6em; text-indent: 0; line-height: 1.4; }") !== -1);
log("theme line height reaches the p rule", cssFor({ lineHeight: "1.55" }).indexOf("p { margin-top: 0; margin-bottom: 0; text-indent: 0; line-height: 1.55; }") !== -1);
log("left alignment + no hyphens theme", cssFor({ justify: false }).indexOf("p { text-align: left; hyphens: none; }") !== -1);
log("no-indent theme zeroes subsequent", cssFor({ indent: false }).indexOf("p.subsequent { text-indent: 0; }") !== -1);
log("body keeps its own line height (V is additive)", cssFor({}).indexOf("body { font-family: ") !== -1 &&
  /body \{ font-family: [^}]*line-height: 1\.4;/.test(cssFor({})));

console.log("\n" + passed + " passed, " + failed + " failed");
if (failed > 0) process.exit(1);
