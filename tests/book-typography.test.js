"use strict";

// Book typography + theme tests: fonts registry integrity, paragraph-gap
// parity across exports, chapter title styling and theme preset sanity.

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const exportSrc = fs.readFileSync(path.join(ROOT, "scripts", "export.html"), "utf8");
const stylesSrc = fs.readFileSync(path.join(ROOT, "Styles.html"), "utf8");
const indexSrc = fs.readFileSync(path.join(ROOT, "Index.html"), "utf8");
const utilsSrc = fs.readFileSync(path.join(ROOT, "scripts", "utils.html"), "utf8");
const bindSrc = fs.readFileSync(path.join(ROOT, "scripts", "bind-events.html"), "utf8");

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
  extractFunction(utilsSrc, "escapeHtml"),
  extractVar(exportSrc, "BOOK_THEME_DEFAULTS"),
  extractFunction(exportSrc, "bookThemePreset_"),
  extractVar(exportSrc, "BOOK_THEME_PRESETS"),
  extractFunction(exportSrc, "bookFontStack_"),
  extractFunction(exportSrc, "bookFontFaceCss_"),
  extractFunction(exportSrc, "numClamp_"),
  extractFunction(exportSrc, "bookInitialStyle_"),
  extractFunction(exportSrc, "bookOpeningSettings_"),
  extractFunction(exportSrc, "bookCopyrightStyle_"),
  extractFunction(exportSrc, "bookDedicationHtml_"),
  extractFunction(exportSrc, "bookFurtherReadingHtml_"),
  extractFunction(exportSrc, "bookNeutralizeLocalImages_"),
  extractFunction(exportSrc, "epubStyleCss"),
].join("\n\n");

// stub used only when epubStyleCss() is called without a settings object
const harness =
  code + "\n" +
  "var __settings = JSON.parse(JSON.stringify(BOOK_THEME_DEFAULTS));\n" +
  "function getBookSettings_() { return __settings; }\n" +
  "function setSettings(s) { __settings = s; }\n" +
  "return { BOOK_FONTS, BOOK_THEME_DEFAULTS, BOOK_THEME_PRESETS, bookThemePreset_, bookFontStack_, bookFontFaceCss_, numClamp_, bookInitialStyle_, bookOpeningSettings_, bookCopyrightStyle_, bookDedicationHtml_, bookFurtherReadingHtml_, bookNeutralizeLocalImages_, epubStyleCss, setSettings };";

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

console.log("== copyright page: semantic alignment (2026-11-29) ==");
// The generic V paragraph rule (justify) must never decide front-matter
// alignment: semantic .copyright/.title-page/.imprint p rules own it.
{
  const v = cssFor({});
  log("copyright lines keep centred against generic justify", v.indexOf(".copyright p { text-align: center; hyphens: none; text-indent: 0; }") !== -1);
  log("title page lines centred too", v.indexOf(".title-page p { text-align: center; hyphens: none; text-indent: 0; }") !== -1);
  log("imprint name line centred too", v.indexOf(".imprint p { text-align: center; hyphens: none; text-indent: 0; }") !== -1);
  log("container defaults unchanged", v.indexOf(".copyright { text-align: center; text-indent: 0; margin-top: 30%; font-size: 0.85em; color: #444; }") !== -1);
}
log("alignment option reaches all front-matter rules", (function () {
  const c = cssFor({ copyrightAlign: "left" });
  return c.indexOf(".copyright { text-align: left;") !== -1 &&
    c.indexOf(".copyright p { text-align: left;") !== -1 &&
    c.indexOf(".imprint p { text-align: left;") !== -1;
})());
log("size and position options parameterised", (function () {
  const c = cssFor({ copyrightSize: "1", copyrightTop: "50" });
  return c.indexOf(".copyright { text-align: center; text-indent: 0; margin-top: 50%; font-size: 1em;") !== -1;
})());
log("bogus copyright options fall back safely", (function () {
  const o = api.bookCopyrightStyle_({ copyrightAlign: "middle", copyrightSize: "huge", copyrightTop: "-5" });
  return o.align === "center" && o.sizeEm === 0.85 && o.topPct === 30;
})());
log("lower block positions accepted", (function () {
  const o = api.bookCopyrightStyle_({ copyrightTop: "85" });
  return o.topPct === 85 && api.bookCopyrightStyle_({ copyrightTop: "70" }).topPct === 70;
})());
log("resolver defaults match the original look", (function () {
  const o = api.bookCopyrightStyle_({});
  return o.align === "center" && o.sizeEm === 0.85 && o.topPct === 30;
})());
log("previewer copyright follows theme vars", stylesSrc.indexOf(".previewer-page .copyright { text-align: var(--pv-copyright-align, center);") !== -1 &&
  stylesSrc.indexOf("margin-top: var(--pv-copyright-top, 30%); font-size: var(--pv-copyright-size, 0.85em);") !== -1 &&
  stylesSrc.indexOf(".previewer-page .imprint p { text-indent: 0; text-align: var(--pv-copyright-align, center); hyphens: none; }") !== -1);
log("previewer feeds copyright vars", ["--pv-copyright-align", "--pv-copyright-top", "--pv-copyright-size"].every(v => exportSrc.indexOf('"' + v + '"') !== -1));
log("print surface shares the resolver", exportSrc.indexOf('".print-type .copyright p { text-indent: 0; text-align: " + cw.align + "; hyphens: none; }"') !== -1 &&
  exportSrc.indexOf('".print-type .imprint p { text-indent: 0; text-align: " + cw.align + "; hyphens: none; }"') !== -1);
log("copyright controls present", ["bookSetupCopyrightAlign", "bookSetupCopyrightSize", "bookSetupCopyrightTop"].every(id => indexSrc.indexOf('id="' + id + '"') !== -1));
log("copyright fields round-trip the panel", exportSrc.indexOf('s.copyrightAlign = get("bookSetupCopyrightAlign")') !== -1 &&
  exportSrc.indexOf('setSelectValue_("bookSetupCopyrightAlign"') !== -1);
log("copyright presentation travels with themes", exportSrc.indexOf('"copyrightAlign", "copyrightSize", "copyrightTop"]') !== -1 &&
  exportSrc.indexOf("copyrightAlign: s.copyrightAlign, copyrightSize: s.copyrightSize, copyrightTop: s.copyrightTop") !== -1);

console.log("== dedication + further reading (Lacuna models) ==");
// Builders: Lacuna dedication.txt (plain centred text) and also-by.txt
// (intro naming the book + titles list + find-more line). Both pages are
// created by their tick box; blank content = no page either way.
{
  api.setSettings({ dedicationOn: true, dedicationText: "For all my llamas\nAnd the keepers" });
  const d = api.bookDedicationHtml_();
  log("dedication renders one paragraph per line", d.indexOf("<div class='dedication' id='pvw-front-dedication'>") !== -1 &&
    d.indexOf("<p>For all my llamas</p>") !== -1 && d.indexOf("<p>And the keepers</p>") !== -1);
  log("dedication text is escaped", api.bookDedicationHtml_ && (api.setSettings({ dedicationOn: true, dedicationText: "<b>x</b>" }), api.bookDedicationHtml_().indexOf("<p>&lt;b&gt;x&lt;/b&gt;</p>") !== -1));
  api.setSettings({ dedicationOn: true, dedicationText: "  \n \n" });
  log("blank dedication emits no page", api.bookDedicationHtml_() === "");
  api.setSettings({});
  log("missing dedication emits no page", api.bookDedicationHtml_() === "");
  api.setSettings({ dedicationText: "For all my llamas" });
  log("dedication tick box creates the page", api.bookDedicationHtml_() === "");
}
{
  const s = { furtherReadingOn: true, furtherReadingList: "Book One\nBook Two", furtherReadingLink: "example.com" };
  const f = api.bookFurtherReadingHtml_("My Novel", s);
  log("intro defaults to the Lacuna also-by line", f.indexOf("<p class='fr-intro'>If you enjoyed My Novel, you might also like:</p>") !== -1);
  log("titles list renders as bullets", f.indexOf("<ul><li>Book One</li><li>Book Two</li></ul>") !== -1);
  log("find-more line links out", f.indexOf("Find more at <a href='https://example.com'>example.com</a>.") !== -1);
  log("custom heading + {{BOOK_TITLE}} substitution", api.bookFurtherReadingHtml_("My Novel", {
    furtherReadingOn: true, furtherReadingHeading: "More from {{BOOK_TITLE}}", furtherReadingIntro: "Try these:", furtherReadingList: "X"
  }).indexOf("<h1>More from My Novel</h1>") !== -1);
  log("custom intro replaces the default", api.bookFurtherReadingHtml_("T", { furtherReadingOn: true, furtherReadingIntro: "See also:", furtherReadingList: "X" })
    .indexOf("<p class='fr-intro'>See also:</p>") !== -1);
  log("https links pass through untouched", api.bookFurtherReadingHtml_("T", { furtherReadingOn: true, furtherReadingList: "X", furtherReadingLink: "https://books.example.com" })
    .indexOf("href='https://books.example.com'") !== -1);
  log("link-only page still builds", api.bookFurtherReadingHtml_("T", { furtherReadingOn: true, furtherReadingLink: "example.com" }).indexOf("fr-link") !== -1);
  log("empty further reading emits no page", api.bookFurtherReadingHtml_("T", { furtherReadingOn: true }) === "" &&
    api.bookFurtherReadingHtml_("T", { furtherReadingOn: true, furtherReadingList: "  \n " }) === "");
  log("further reading text is escaped", api.bookFurtherReadingHtml_("T", { furtherReadingOn: true, furtherReadingList: "<img src=x>" })
    .indexOf("<li>&lt;img src=x&gt;</li>") !== -1);
  log("further reading tick box creates the page", api.bookFurtherReadingHtml_("T", { furtherReadingList: "X" }) === "" &&
    api.bookFurtherReadingHtml_("T", { furtherReadingList: "X", furtherReadingOn: false }) === "");
}
log("dedication sits after copyright in the spine", (function () {
  const c = exportSrc.indexOf('id: "copyright", href: "copyright.xhtml"');
  const d = exportSrc.indexOf('id: "dedication", href: "dedication.xhtml"');
  return c !== -1 && d > c;
})());
log("further reading is the last back matter", exportSrc.indexOf('id: "further", href: "further-reading.xhtml", type: "backmatter"') !== -1 &&
  exportSrc.indexOf("nav.push({ href: \"further-reading.xhtml\", label:") !== -1);
log("dedication and further reading wired into content html", exportSrc.indexOf("var dedicationHtml = bookDedicationHtml_();") !== -1 &&
  exportSrc.indexOf("var furtherHtml = bookFurtherReadingHtml_(title);") !== -1 &&
  exportSrc.indexOf("if (dedicationHtml) book += \"<li class='pv-toc-front'><a href='#pvw-front-dedication'>Dedication</a></li>\";") !== -1);
log("ncx labels the dedication", exportSrc.indexOf('it.id === "dedication" ? "Dedication" : null') !== -1);
log("semantic CSS owns the new pages (V \u00a74.3)", exportSrc.indexOf('".dedication p { text-align: center; hyphens: none; text-indent: 0; margin: 0 0 0.8em; }') !== -1 &&
  exportSrc.indexOf('".further-reading .fr-intro { font-style: italic; margin: 0 0 1em; }') !== -1);
log("dedication/further CSS on all three surfaces", stylesSrc.indexOf(".previewer-page .dedication p {") !== -1 &&
  stylesSrc.indexOf(".previewer-page .further-reading .fr-intro {") !== -1 &&
  exportSrc.indexOf('".print-type .dedication p {') !== -1 &&
  exportSrc.indexOf('".print-type .further-reading .fr-intro {') !== -1);
log("previewer pages new front/back matter", stylesSrc.indexOf(".previewer-page .dedication,") !== -1 &&
  stylesSrc.indexOf(".previewer-page .further-reading,") !== -1);
log("back matter controls present", ["bookSetupDedicationOn", "bookSetupDedicationFields", "bookSetupDedication", "bookSetupFurtherOn", "bookSetupFurtherFields", "bookSetupFurtherHeading", "bookSetupFurtherIntro", "bookSetupFurtherList", "bookSetupFurtherLink"].every(id => indexSrc.indexOf('id="' + id + '"') !== -1));
log("back matter fields round-trip the panel", exportSrc.indexOf('s.dedicationText = get("bookSetupDedication")') !== -1 &&
  exportSrc.indexOf('set("bookSetupDedication", s.dedicationText || "")') !== -1 &&
  exportSrc.indexOf('s.furtherReadingList = get("bookSetupFurtherList")') !== -1);
log("page tick boxes round-trip the panel", exportSrc.indexOf("s.dedicationOn = dedOn ? !!dedOn.checked : false") !== -1 &&
  exportSrc.indexOf("s.furtherReadingOn = frOn ? !!frOn.checked : false") !== -1 &&
  exportSrc.indexOf("if (dedOn) dedOn.checked = !!s.dedicationOn") !== -1 &&
  exportSrc.indexOf("if (frOn) frOn.checked = !!s.furtherReadingOn") !== -1);
log("tick boxes gate field visibility", exportSrc.indexOf("function updateBookSetupBackMatterVis_()") !== -1 &&
  exportSrc.indexOf('show("bookSetupDedicationFields", on("bookSetupDedicationOn"))') !== -1 &&
  exportSrc.indexOf('show("bookSetupFurtherFields", on("bookSetupFurtherOn"))') !== -1 &&
  exportSrc.indexOf("set(\"bookSetupFurtherLink\", s.furtherReadingLink || \"\");\n      updateBookSetupBackMatterVis_();") !== -1);
log("text fields commit on focus change (typing perf)", bindSrc.indexOf("function bookSetupTextTarget_(t)") !== -1 &&
  bindSrc.indexOf("if (bookSetupTextTarget_(e.target))") !== -1 &&
  bindSrc.indexOf("(t.tagName === \"INPUT\" && !bookSetupTextTarget_(t))") !== -1);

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

console.log("== local images in preview/print (Word-paste defect class) ==");
{
  const n = api.bookNeutralizeLocalImages_;
  const dirty = "<p>Before</p><img src='file:///C:/Users/marty/AppData/Local/Temp/msohtmlclip1/01/clip_image002.jpg' alt='clip' />" +
    "<img src=\"C:\\\\docs\\\\x.png\" /><img src='\\\\\\\\server\\\\share\\\\y.png' />" +
    "<img src='https://cdn.example.com/cover.jpg' /><img src='data:image/png;base64,AA' />";
  const clean = n(dirty);
  log("local file: images become visible placeholders",
    clean.indexOf("class='img-local-missing'") !== -1 && clean.indexOf("src='file:") === -1 &&
    clean.indexOf("[image missing]") !== -1);
  log("drive-letter and UNC images are caught too",
    (clean.match(/img-local-missing/g) || []).length === 3, clean);
  log("remote and data images are untouched",
    clean.indexOf("src='https://cdn.example.com/cover.jpg'") !== -1 &&
    clean.indexOf("src='data:image/png;base64,AA'") !== -1);
  log("placeholder title carries the escaped original path",
    n("<img src='file:///c/x&amp;y.jpg' />").indexOf("title='file:///c/x&amp;amp;y.jpg'") !== -1 ||
    n("<img src=\"file:///c/x.jpg\" />").indexOf("title='file:///c/x.jpg'") !== -1);
  log("non-image markup passes through", n("<p>hi</p><hr/>") === "<p>hi</p><hr/>");
}
log("preview + print neutralise at the shared book assembly",
  exportSrc.indexOf("return (typeof bookNeutralizeLocalImages_ === \"function\") ? bookNeutralizeLocalImages_(book) : book;") !== -1);
log("standalone html export neutralises too",
  exportSrc.indexOf("html = (typeof bookNeutralizeLocalImages_ === \"function\") ? bookNeutralizeLocalImages_(html) : html;") !== -1);
log("epub gate still sees the originals (warn + strip choice intact)",
  exportSrc.indexOf("epubLocalImageRefs_(it.body)") !== -1 &&
  exportSrc.indexOf("function epubStripLocalImages_") !== -1);

console.log("== previewer responsiveness ==");

log("slide reflow loop is throttled (no per-frame full reflow)",
  exportSrc.indexOf("if (page && now - lastRun >= 90) {") !== -1 &&
  exportSrc.indexOf("if (now - start < 450) previewerLayoutRaf_ = requestAnimationFrame(step);") !== -1);
log("hidden spread window no longer renders the whole book",
  exportSrc.indexOf("if (p !== page && !spreadOn) return;") !== -1);
log("fast layout mode wraps every re-flow and settles exactly",
  exportSrc.indexOf("function previewerFastLayout_(on)") !== -1 &&
  exportSrc.indexOf("previewerFastLayout_(true);") !== -1 &&
  exportSrc.indexOf("previewerFastLayout_(false);") !== -1 &&
  stylesSrc.indexOf(".previewer-page.pv-fast-layout .previewer-chapter { content-visibility: auto;") !== -1);
log("print hint avoids geometry reads on the open path",
  exportSrc.indexOf("function updateBookSetupPrintHint_(quick)") !== -1 &&
  exportSrc.indexOf("updateBookSetupPrintHint_(true);") !== -1 &&
  exportSrc.indexOf("var pages = bookPageCountEstimate_(!!quick);") !== -1);
log("repeated identical hint/label writes cannot invalidate layout",
  exportSrc.indexOf("if (el.textContent !== text) el.textContent = text;") !== -1 &&
  exportSrc.indexOf("if (label.textContent !== text) label.textContent = text;") !== -1);
log("re-renders settle through the same fast-layout machinery",
  exportSrc.indexOf("previewerRescheduleLayout_(keepPos || null);") !== -1);
log("exact-layout settle runs at idle and defers while you interact",
  exportSrc.indexOf("function previewerCancelSettle_()") !== -1 &&
  exportSrc.indexOf("requestIdleCallback(settle, { timeout: 1500 })") !== -1 &&
  exportSrc.indexOf("previewerCancelSettle_();") !== -1);

console.log("\n" + passed + " passed, " + failed + " failed");
if (failed > 0) process.exit(1);
