"use strict";

// EPUB metadata + accessibility tests: identifiers (ISBN/uuid), language,
// publisher/rights/description, series collection, a11y metadata, start-of-
// content resolution, nav landmarks and structural semantics.

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const exportSrc = fs.readFileSync(path.join(ROOT, "scripts", "export.html"), "utf8");
const utilsSrc = fs.readFileSync(path.join(ROOT, "scripts", "utils.html"), "utf8");
const indexSrc = fs.readFileSync(path.join(ROOT, "Index.html"), "utf8");
const stylesSrc = fs.readFileSync(path.join(ROOT, "Styles.html"), "utf8");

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
  extractVar(exportSrc, "BOOK_RIGHTS_ALL"),
  extractVar(exportSrc, "BOOK_RIGHTS_NO_PART"),
  extractFunction(utilsSrc, "escapeHtml"),
  extractFunction(exportSrc, "epubBookLanguage_"),
  extractFunction(exportSrc, "epubPlainText_"),
  extractFunction(exportSrc, "epubStartHref_"),
  extractFunction(exportSrc, "epubBookId"),
  extractFunction(exportSrc, "epubIsbnUrn_"),
  extractFunction(exportSrc, "epubPreflight_"),
  extractVar(exportSrc, "BOOK_OPEN_QUOTES"),
  extractFunction(exportSrc, "bookGraphemes_"),
  extractFunction(exportSrc, "bookWordRanges_"),
  extractFunction(exportSrc, "bookOpeningPlan_"),
  extractFunction(exportSrc, "bookSafeStyleSet_"),
  extractFunction(exportSrc, "epubMetadataXml_"),
  extractFunction(exportSrc, "epubXhtml"),
  extractFunction(exportSrc, "bookCopyrightSeriesLine_"),
  extractFunction(exportSrc, "bookRightsLines_"),
  extractFunction(exportSrc, "bookCopyrightHtml_"),
  extractFunction(exportSrc, "bookCleanForeignNames_"),
].join("\n\n");

const harness =
  "var __settings = {};\n" +
  "function getBookSettings_() { return __settings; }\n" +
  code + "\n" +
  "return { setSettings(s) { __settings = s; }, escapeHtml, epubBookLanguage_, epubPlainText_, epubStartHref_, epubBookId, epubIsbnUrn_, epubPreflight_, BOOK_OPEN_QUOTES, bookGraphemes_, bookWordRanges_, bookOpeningPlan_, bookSafeStyleSet_, epubMetadataXml_, epubXhtml, bookCopyrightSeriesLine_, bookRightsLines_, bookCopyrightHtml_, bookCleanForeignNames_ };";

const api = new Function(harness)();

let passed = 0;
let failed = 0;

function log(name, ok, detail) {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "ok   " : "FAIL ") + name + (ok || !detail ? "" : " :: " + detail));
}

// --- language ---
api.setSettings({});
log("default language en", api.epubBookLanguage_() === "en");
api.setSettings({ language: "en-GB" });
log("valid tag kept", api.epubBookLanguage_() === "en-GB");
api.setSettings({ language: "zh-Hans" });
log("script subtag kept", api.epubBookLanguage_() === "zh-Hans");
api.setSettings({ language: "!!bad!!" });
log("invalid tag falls back to en", api.epubBookLanguage_() === "en");
api.setSettings({ language: "   " });
log("blank language falls back to en", api.epubBookLanguage_() === "en");

// --- plain text ---
log("plain text strips tags", api.epubPlainText_("<p>Hello <em>world</em></p>") === "Hello world");
log("plain text strips entities", api.epubPlainText_("A &amp; B&nbsp;C") === "A B C");
log("plain text collapses whitespace", api.epubPlainText_("  a\n\n  b  ") === "a b");
log("plain text empty", api.epubPlainText_("") === "");

// --- start href ---
const items = [
  { id: "title", href: "title.xhtml" },
  { id: "copyright", href: "copyright.xhtml" },
  { id: "ch1", href: "chapter-001.xhtml" },
  { id: "ch2", href: "chapter-002.xhtml" },
];
log("start default is first chapter", api.epubStartHref_(items, "first-chapter") === "chapter-001.xhtml");
log("start title page", api.epubStartHref_(items, "title") === "title.xhtml");
log("start copyright page", api.epubStartHref_(items, "copyright") === "copyright.xhtml");
const noChapters = [
  { id: "title", href: "title.xhtml" },
  { id: "copyright", href: "copyright.xhtml" },
  { id: "summary", href: "summary.xhtml" },
];
log("start without chapters is first body item", api.epubStartHref_(noChapters, "first-chapter") === "summary.xhtml");
log("start fallback to first item", api.epubStartHref_([{ id: "title", href: "title.xhtml" }], "first-chapter") === "title.xhtml");

// --- copyright series line ---
log("series + number", api.bookCopyrightSeriesLine_("Gil Drayton", "2") === "Book 2 of the Gil Drayton Series");
log("series name keeps existing Series suffix", api.bookCopyrightSeriesLine_("Gil Drayton Series", "2") === "Book 2 of the Gil Drayton Series");
log("The-series joins with of", api.bookCopyrightSeriesLine_("The Drayton Files", "3") === "Book 3 of The Drayton Files Series");
log("series only", api.bookCopyrightSeriesLine_("Gil Drayton", "") === "Gil Drayton Series");
log("number only", api.bookCopyrightSeriesLine_("", "2") === "Book 2");
log("both empty gives empty", api.bookCopyrightSeriesLine_("", "") === "");
log("number can be a word", api.bookCopyrightSeriesLine_("Gil Drayton", "Two") === "Book Two of the Gil Drayton Series");

api.setSettings({ copyrightSeries: "Gil Drayton", copyrightBookNumber: "2", imprintLogo: "" });
const cp = api.bookCopyrightHtml_("Test Book", "Gil Drayton", "27 November 2026");
log("copyright page carries series line", cp.indexOf("<p class='copyright-series'>Book 2 of the Gil Drayton Series</p>") !== -1);
log("copyright title line is styled", cp.indexOf("<p class='copyright-title'>Test Book</p>") !== -1);
log("series line sits directly under the title", (function () {
  const t = cp.indexOf("copyright-title");
  const s = cp.indexOf("copyright-series");
  const c = cp.indexOf("Copyright \u00a9");
  return t !== -1 && s > t && c > s;
})());
api.setSettings({ imprintLogo: "" });
log("copyright page omits line when empty", api.bookCopyrightHtml_("T", "A", "d").indexOf("Book ") === -1);

// --- rights statement (Lacuna copyright template convention) ---
api.setSettings({ imprintLogo: "", copyrightYear: "2026", copyrightAuthor: "Ada Author" });
const cpR = api.bookCopyrightHtml_("T", "", "d");
log("copyright line uses by-convention", cpR.indexOf("<p>Copyright \u00a9 2026 by Ada Author</p>") !== -1);
log("default rights block present", cpR.indexOf("<p>All rights reserved.</p>") !== -1 &&
  cpR.indexOf("<p>No part of this publication may be reproduced") !== -1);
log("default rights has review exception", cpR.indexOf("brief quotations in a publication review") !== -1);
api.setSettings({ imprintLogo: "", copyrightYear: "2026", copyrightAuthor: "A", copyrightRights: "Custom rights only." });
const cpC = api.bookCopyrightHtml_("T", "", "d");
log("custom rights replace the default", cpC.indexOf("<p>Custom rights only.</p>") !== -1 &&
  cpC.indexOf("No part of this publication") === -1 && cpC.indexOf("All rights reserved.") === -1);
api.setSettings({ copyrightRights: "line one\nline two" });
const cpM = api.bookCopyrightHtml_("T", "A", "d");
log("custom rights keep line breaks", cpM.indexOf("<p>line one</p>") !== -1 && cpM.indexOf("<p>line two</p>") !== -1);
api.setSettings({});
log("rights helper returns the default pair", api.bookRightsLines_()[0] === "All rights reserved." &&
  api.bookRightsLines_()[1].indexOf("No part of this publication") === 0);
api.setSettings({ copyrightRights: "one\n\n\ntwo" });
log("rights helper drops blank lines", JSON.stringify(api.bookRightsLines_()) === '["one","two"]');
log("dc:rights defaults to all rights reserved", exportSrc.indexOf("rights: bsTheme.copyrightRights || BOOK_RIGHTS_ALL") !== -1);
api.setSettings({});

// --- metadata block ---
function meta(over) {
  return api.epubMetadataXml_(Object.assign({
    bookId: "urn:uuid:1234", uuidId: "urn:uuid:1234", title: "Test Book",
    author: "Gil Drayton", language: "en", modified: "2026-11-27T00:00:00Z",
  }, over || {}));
}

const uuidMeta = meta({});
log("uuid identifier when no isbn", uuidMeta.indexOf("<dc:identifier id='bookid'>urn:uuid:1234</dc:identifier>") !== -1);
log("no second identifier without isbn", uuidMeta.indexOf("uuid-id") === -1);

const isbnMeta = meta({ isbn: "978-0-306-40615-7" });
log("valid isbn becomes primary identifier", isbnMeta.indexOf("<dc:identifier id='bookid'>urn:isbn:9780306406157</dc:identifier>") !== -1);
log("uuid kept as second identifier", isbnMeta.indexOf("<dc:identifier id='uuid-id'>urn:uuid:1234</dc:identifier>") !== -1);

const badIsbnMeta = meta({ isbn: "978-1-23456-789-0" });
log("invalid isbn falls back to uuid primary", badIsbnMeta.indexOf("<dc:identifier id='bookid'>urn:uuid:1234</dc:identifier>") !== -1 &&
  badIsbnMeta.indexOf("urn:isbn:") === -1);
log("isbn-10 checksum enforced", api.epubIsbnUrn_("0-306-40615-2") === "urn:isbn:0306406152" &&
  api.epubIsbnUrn_("0-306-40615-3") === "");
log("isbn-13 checksum enforced", api.epubIsbnUrn_("978-0-306-40615-7") === "urn:isbn:9780306406157" &&
  api.epubIsbnUrn_("9780306406158") === "");
log("garbage isbn rejected", api.epubIsbnUrn_("not an isbn") === "" && api.epubIsbnUrn_("") === "");
log("primaryId override wins", meta({ primaryId: "urn:uuid:fixed", isbn: "978-0-306-40615-7" })
  .indexOf("<dc:identifier id='bookid'>urn:uuid:fixed</dc:identifier>") !== -1);
log("book id stable across exports", api.epubBookId("proj-7") === api.epubBookId("proj-7") &&
  /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(api.epubBookId("proj-7")));
log("book id differs per edition", api.epubBookId("proj-7") !== api.epubBookId("proj-8"));
log("ncx uid shares the primary identifier", exportSrc.indexOf("dtb:uid' content='\" + escapeHtml(primaryId)") !== -1 &&
  exportSrc.indexOf("primaryId = epubIsbnUrn_(bsTheme.copyrightIsbn)") !== -1);
log("invalid isbn shows user diagnostic", exportSrc.indexOf("is not a valid ISBN-10/13 (checksum failed)") !== -1);

log("creator with author role", uuidMeta.indexOf("<dc:creator id='creator'>Gil Drayton</dc:creator>") !== -1 &&
  uuidMeta.indexOf("property='role' scheme='marc:relators'>aut</meta>") !== -1);
log("language element", uuidMeta.indexOf("<dc:language>en</dc:language>") !== -1);
log("publisher element", meta({ publisher: "Adogamation Press" }).indexOf("<dc:publisher>Adogamation Press</dc:publisher>") !== -1);
log("rights element", meta({ rights: "All rights reserved." }).indexOf("<dc:rights>All rights reserved.</dc:rights>") !== -1);
log("description element", meta({ description: "A test." }).indexOf("<dc:description>A test.</dc:description>") !== -1);
log("dcterms:modified present", uuidMeta.indexOf("<meta property='dcterms:modified'>2026-11-27T00:00:00Z</meta>") !== -1);

const collMeta = meta({ collection: "Gil Drayton", collectionPosition: "1" });
log("series collection metadata", collMeta.indexOf("<meta property='belongs-to-collection' id='c01'>Gil Drayton</meta>") !== -1 &&
  collMeta.indexOf("<meta refines='#c01' property='collection-type'>series</meta>") !== -1 &&
  collMeta.indexOf("<meta refines='#c01' property='group-position'>1</meta>") !== -1);
log("no collection block when absent", uuidMeta.indexOf("belongs-to-collection") === -1);

// --- accessibility ---
log("accessMode textual always", uuidMeta.indexOf("<meta property='schema:accessMode'>textual</meta>") !== -1);
log("accessMode visual only when visual", uuidMeta.indexOf("schema:accessMode'>visual") === -1 &&
  meta({ hasVisual: true }).indexOf("<meta property='schema:accessMode'>visual</meta>") !== -1);
log("structural nav + toc + reading order", ["structuralNavigation", "tableOfContents", "readingOrder"].every(f =>
  uuidMeta.indexOf("<meta property='schema:accessibilityFeature'>" + f + "</meta>") !== -1));
log("alternativeText only with alt text", uuidMeta.indexOf("alternativeText") === -1 &&
  meta({ hasAltText: true }).indexOf("<meta property='schema:accessibilityFeature'>alternativeText</meta>") !== -1);
log("accessibilityHazard none", uuidMeta.indexOf("<meta property='schema:accessibilityHazard'>none</meta>") !== -1);
log("accessibilitySummary present", uuidMeta.indexOf("<meta property='schema:accessibilitySummary'>") !== -1);
log("summary mentions alt text when claimed", meta({ hasAltText: true }).indexOf("alternative text") !== -1);

// --- xhtml wrapper ---
api.setSettings({ language: "fr" });
const doc = api.epubXhtml("T", "<p>x</p>", { bodyType: "chapter" });
log("xhtml carries language", doc.indexOf("lang='fr'") !== -1 && doc.indexOf("xml:lang='fr'") !== -1);
log("xhtml carries body semantics", doc.indexOf("<body epub:type='chapter'>") !== -1);
log("xhtml plain body without type", api.epubXhtml("T", "<p>x</p>").indexOf("<body>") !== -1);
api.setSettings({});

// --- source guards ---
log("landmarks nav emitted", exportSrc.indexOf("<nav epub:type='landmarks' hidden='hidden'>") !== -1);
log("landmarks cover/toc/bodymatter", ["epub:type='cover'", "epub:type='toc'", "epub:type='bodymatter'"].every(t =>
  exportSrc.indexOf(t) !== -1));
log("guide start-of-content reference", exportSrc.indexOf("<guide><reference type='text' title='Start of Content'") !== -1);
log("font manifest built before opf", exportSrc.indexOf("var fontManifest") < exportSrc.indexOf("var opf =") &&
  exportSrc.indexOf("var fontManifest") !== -1);
log("font manifest not rebuilt after opf", exportSrc.split("var fontManifest").length - 1 === 1);
log("items carry structural types", ['type: "titlepage"', 'type: "copyright-page"', 'type: "chapter"',
  'type: "frontmatter"', 'type: "backmatter"'].every(t => exportSrc.indexOf(t) !== -1));
log("cover image has title alt", exportSrc.indexOf("(cover)' />") !== -1);
log("codex images have name alt", exportSrc.indexOf("alt='\" + escapeHtml(e.name || \"Codex image\") + \"'") !== -1);
log("language/start settings defaulted", exportSrc.indexOf('if (!s.language) s.language = "en";') !== -1 &&
  exportSrc.indexOf('if (!s.startAt) s.startAt = "first-chapter";') !== -1);

// --- UI guards ---
log("language select in book setup", indexSrc.indexOf('id="bookSetupLanguage"') !== -1);
log("start-at select in book setup", indexSrc.indexOf('id="bookSetupStartAt"') !== -1);
log("both selects read live", exportSrc.indexOf('s.language = get("bookSetupLanguage")') !== -1 &&
  exportSrc.indexOf('s.startAt = get("bookSetupStartAt")') !== -1);
log("both selects filled on open", exportSrc.indexOf('setSelectValue_("bookSetupLanguage"') !== -1 &&
  exportSrc.indexOf('setSelectValue_("bookSetupStartAt"') !== -1);
log("series fields in book setup", indexSrc.indexOf('id="bookSetupSeries"') !== -1 &&
  indexSrc.indexOf('id="bookSetupBookNumber"') !== -1);
log("series fields read live", exportSrc.indexOf('s.copyrightSeries = get("bookSetupSeries")') !== -1 &&
  exportSrc.indexOf('s.copyrightBookNumber = get("bookSetupBookNumber")') !== -1);
log("series prefilled from project when empty", exportSrc.indexOf('s.copyrightSeries || ((project && project.series)') !== -1);
log("metadata prefers book series fields", exportSrc.indexOf('bsTheme.copyrightSeries || (project && project.series)') !== -1 &&
  exportSrc.indexOf('collectionPosition: String(bsTheme.copyrightBookNumber') !== -1);
log("series row under title in form", (function () {
  const t = indexSrc.indexOf('id="bookSetupTitle"');
  const s = indexSrc.indexOf('id="bookSetupSeries"');
  return t !== -1 && s > t;
})());
log("copyright title size parity epub/preview", exportSrc.indexOf(".copyright .copyright-title { font-size: 1.2em") !== -1 &&
  stylesSrc.indexOf(".previewer-page .copyright .copyright-title { font-size: 1.2em") !== -1);

// --- Word/foreign namespace cleanup (strict-XML readers like Apple Books) ---
log("strips o:p tags keeping text", api.bookCleanForeignNames_("<p>Hi<o:p>&nbsp;</o:p></p>") === "<p>Hi&nbsp;</p>");
log("strips v:shapes and prefixed attributes", api.bookCleanForeignNames_('<img src="x.png" v:shapes="s001" o:spid="_x0000_s1026" />') === '<img src="x.png" />');
log("strips unquoted prefixed attributes", api.bookCleanForeignNames_("<img src=x.png v:shapes=s001>") === "<img src=x.png>");
log("word wrapper elements removed, content kept", api.bookCleanForeignNames_("<o:p><span>a</span></o:p>") === "<span>a</span>");
log("keeps epub/xml/xmlns names", (function () {
  const inHtml = "<p epub:type='footnote' xml:lang='en'>x</p>";
  return api.bookCleanForeignNames_(inHtml) === inHtml;
})());
log("normal html untouched", (function () {
  const inHtml = "<p>Hello <em>world</em> <a href='x.html'>link</a></p>";
  return api.bookCleanForeignNames_(inHtml) === inHtml;
})());
log("keeps semantic emphasis styles", api.bookCleanForeignNames_("<span style='font-style:italic'>x</span>") ===
  "<span style='font-style:italic'>x</span>");
log("drops word layout styles", api.bookCleanForeignNames_(
  "<p style='text-indent:24pt;page-break-before:always;margin-left:32pt'>x</p>") === "<p>x</p>");
log("keeps bold+underline, drops the rest", api.bookCleanForeignNames_(
  "<span style='font-weight:bold; text-decoration:underline; font-size:15.5pt'>x</span>") ===
  "<span style='font-weight:bold; text-decoration:underline'>x</span>");
log("drops word classes", api.bookCleanForeignNames_("<p class='MsoNormal Para07'>x</p>") === "<p>x</p>");
log("cleanup is idempotent", (function () {
  const once = api.bookCleanForeignNames_("<p>a<o:p> </o:p><img src='i.png' v:shapes='s'></p>");
  return api.bookCleanForeignNames_(once) === once;
})());
log("cleanup runs at the body choke point", exportSrc.indexOf("var raw = bookCleanForeignNames_(String(html || \"\"));") !== -1 &&
  exportSrc.indexOf("function bookCleanForeignNames_") !== -1);
log("cleanup runs on chapter sources", exportSrc.indexOf("var html = bookCleanForeignNames_(String(ch && ch.html || \"\"));") !== -1);

// --- markup drop cap (readers without ::first-letter) ---
log("first letter travels as a styled span", exportSrc.indexOf('cap.setAttribute("class", "dcap")') !== -1 &&
  exportSrc.indexOf("doc.createTreeWalker(firstP") !== -1);
log("opener skips word spacer lines", exportSrc.indexOf("if (!hasText(kids[i])) continue; // Word spacer line") !== -1);
log("golden drop-cap block in source", exportSrc.indexOf("p.first span.dcap {") !== -1 &&
  exportSrc.indexOf("font-size: 370%;") !== -1 &&
  exportSrc.indexOf("line-height: 0.6 !important;") !== -1 &&
  exportSrc.indexOf("font-size: 180%;") !== -1 &&
  exportSrc.indexOf("line-height: inherit !important;") !== -1);
log("cap markup unchanged (no inline styles)", exportSrc.indexOf('cap.setAttribute("class", "dcap")') !== -1 &&
  exportSrc.indexOf('cap.setAttribute("style"') === -1);
log("no stale drop-cap hacks", exportSrc.indexOf("height: 0.903em") === -1 &&
  exportSrc.indexOf("margin-top: -0.22em") === -1 &&
  exportSrc.indexOf('font-size: " + capSize') === -1);
log("single universal epub export", exportSrc.indexOf("generateExportEPUB(data, projectName);") !== -1 &&
  exportSrc.indexOf("epubStyleCss()") !== -1 &&
  exportSrc.indexOf('format === "epubkindle"') === -1);
log("nav joins the spine at front matter", exportSrc.indexOf('if (it.id === "copyright") spine += "<itemref idref=\'nav\' />";') !== -1 &&
  exportSrc.indexOf("RSC-011") !== -1);
// --- import sanitisation (handoff §4.2 / §5) ---
log("br clear converted to class", exportSrc.indexOf('root.querySelectorAll("br[clear]")') !== -1 &&
  exportSrc.indexOf('br.removeAttribute("clear")') !== -1);
log("clear classes carry the semantics", exportSrc.indexOf('".clear-both { clear: both; }\\n"') !== -1 &&
  exportSrc.indexOf('".clear-left { clear: left; }\\n"') !== -1 &&
  exportSrc.indexOf('".clear-right { clear: right; }\\n"') !== -1);
log("local-drive links unwrapped", exportSrc.indexOf('root.querySelectorAll("a[href]")') !== -1 &&
  exportSrc.indexOf("/^(?:file:|[a-z]:[\\\\/]|\\\\\\\\)/i.test(href)") !== -1);
log("local file images detected", exportSrc.indexOf("function epubLocalImageRefs_(bodyHtml)") !== -1 &&
  exportSrc.indexOf("function epubStripLocalImages_(bodyHtml)") !== -1);
log("local images require approval, no silent loss", exportSrc.indexOf("image(s) by local file path") !== -1 &&
  exportSrc.indexOf("if (!ok) return;") !== -1 &&
  exportSrc.indexOf("epubStripLocalImages_(it.body)") !== -1);
// --- packaged-EPUB preflight (handoff §9/§10.1) ---
log("preflight gates the export", exportSrc.indexOf("function epubPreflight_(files)") !== -1 &&
  exportSrc.indexOf("var preErrors = epubPreflight_(files);") !== -1 &&
  exportSrc.indexOf("Export stopped: ") !== -1);
{
  const good = [
    { name: "OEBPS/content.opf", data: "<package unique-identifier='bookid'><metadata>" +
      "<dc:identifier id='bookid'>urn:uuid:1234</dc:identifier></metadata>" +
      "<manifest><item id='nav' href='nav.xhtml' /><item id='ch1' href='chapter-001.xhtml' /></manifest>" +
      "<spine><itemref idref='ch1' /></spine></package>" },
    { name: "OEBPS/toc.ncx", data: "<ncx><head><meta name='dtb:uid' content='urn:uuid:1234' /></head></ncx>" },
    { name: "OEBPS/nav.xhtml", data: "<nav><ol><li><a href='chapter-001.xhtml'>One</a></li></ol></nav>" },
    { name: "OEBPS/chapter-001.xhtml", data: "<p>text</p>" },
  ];
  log("preflight passes a clean package", api.epubPreflight_(good).length === 0);
  const badUid = JSON.parse(JSON.stringify(good));
  badUid[1].data = "<ncx><head><meta name='dtb:uid' content='urn:uuid:OTHER' /></head></ncx>";
  log("preflight catches NCX uid mismatch", api.epubPreflight_(badUid).some(e => e.indexOf("dtb:uid") !== -1));
  const badSpine = JSON.parse(JSON.stringify(good));
  badSpine[0].data = badSpine[0].data.replace("<spine>", "<spine><itemref idref='ghost' />");
  log("preflight catches orphan spine idref", api.epubPreflight_(badSpine).some(e => e.indexOf("ghost") !== -1));
  const badUrl = JSON.parse(JSON.stringify(good));
  badUrl[3].data = "<p><img src='file:///C:/Temp/msohtmlclip1/01/clip_image006.jpg' /></p>";
  log("preflight catches local file urls", api.epubPreflight_(badUrl).some(e => e.indexOf("local file URL") !== -1));
  const badClear = JSON.parse(JSON.stringify(good));
  badClear[3].data = "<br clear='ALL'/>";
  log("preflight catches obsolete clear attrs", api.epubPreflight_(badClear).some(e => e.indexOf("br[clear]") !== -1));
  const badLink = JSON.parse(JSON.stringify(good));
  badLink[3].data = "<p><a href='missing.xhtml'>gone</a></p>";
  log("preflight catches dead internal links", api.epubPreflight_(badLink).some(e => e.indexOf("not in package") !== -1));
}
log("dcap rules mirrored in previewer", stylesSrc.indexOf(".previewer-page .dcap") !== -1 &&
  stylesSrc.indexOf(".previewer-page.pv-no-dropcaps .dcap") !== -1);
log("dcap rules mirrored in print css", exportSrc.indexOf(".print-type .dcap") !== -1 &&
  exportSrc.indexOf(".print-type.pv-no-dropcaps .dcap") !== -1);

// --- opening typography planner (EMBER raised-cap spec §7; fixtures §10) ---
// Original synthetic prose only. The planner is pure: ranges map onto the
// original string and the characters themselves never change.
function plan(text, over) {
  return api.bookOpeningPlan_(text, Object.assign(
    { style: "raised", leadInMode: "off", quoteTreatment: "normal" }, over || {}));
}
function spanText(text, range) { return range ? text.slice(range[0], range[1]) : null; }

{
  const t = "The morning began quietly.";
  const p = plan(t);
  log("raised initial wraps the first letter only", spanText(t, p.cap) === "T" && p.capClass === "ember-raised-cap" && p.quote === null);
  log("first-word lead-in takes the rest of the word", spanText(t, plan(t, { leadInMode: "first-word" }).leadIn) === "he");
  log("first-n-words lead-in spans words minus the initial", spanText(t, plan(t, { leadInMode: "first-n-words", leadInWords: 3 }).leadIn) === "he morning began");
}
{
  const t = "\u201CThis is rather odd,\u201D she said.";
  const pe = plan(t, { quoteTreatment: "enlarged", leadInMode: "first-word" });
  log("enlarged opening quote wraps only the leading mark", spanText(t, pe.quote) === "\u201C" && pe.quote[1] === 1);
  log("quote and initial are sibling ranges, not nested", pe.quote[1] === pe.cap[0] && spanText(t, pe.cap) === "T");
  log("closing quote stays ordinary", pe.quote[0] === 0 && t.indexOf("\u201D") === 20);
  log("normal quote remains in the text", plan(t).quote === null && spanText(t, plan(t).cap) === "T");
  log("lead-in starts after the decorated initial", spanText(t, pe.leadIn) === "his");
}
{
  const t = "\u2018No,\u2019 she said.";
  const p = plan(t, { quoteTreatment: "enlarged" });
  log("single quote preserved and eligible initial styled", spanText(t, p.quote) === "\u2018" && spanText(t, p.cap) === "N");
}
{
  const t = "\u00ABBonjour,\u00BB dit-elle.";
  const p = plan(t, { quoteTreatment: "enlarged" });
  log("locale-specific punctuation retained", spanText(t, p.quote) === "\u00AB" && spanText(t, p.cap) === "B");
}
{
  const t = "\u2019Twas a dark night.";
  const p = plan(t, { quoteTreatment: "enlarged", leadInMode: "first-word" });
  log("contraction apostrophe is not a quote", p.quote === null && p.cap === null && p.leadIn === null);
}
{
  const t = "A single word.";
  log("single-letter word leaves no empty small-cap span", spanText(t, plan(t, { leadInMode: "first-word" }).cap) === "A" &&
    plan(t, { leadInMode: "first-word" }).leadIn === null);
  log("small-caps-only still wraps the whole word", spanText(t, plan(t, { style: "none", leadInMode: "first-word" }).leadIn) === "A");
}
{
  const t = "E\u0301lan matters.";
  const p = plan(t, { leadInMode: "first-word" });
  log("decomposed initial grapheme stays together", spanText(t, p.cap) === "E\u0301" && p.cap[1] === 2);
  log("lead-in starts after the full grapheme", spanText(t, p.leadIn) === "lan");
  const t2 = "\u00C9lan matters.";
  log("precomposed initial works", spanText(t2, plan(t2).cap) === "\u00C9");
}
["7 days passed.", "\u2026silence.", "\uD83E\uDD82 ran away."].forEach(function (t, i) {
  const p = plan(t, { quoteTreatment: "enlarged", leadInMode: "first-n-words", leadInWords: 2 });
  log("conservative plain fallback for opener " + (i + 1), p.cap === null && p.quote === null && p.leadIn === null);
});
{
  const t = "The morning began quietly.";
  const p = plan(t, { style: "none", leadInMode: "first-n-words", leadInWords: 3 });
  log("small-caps-only includes the initial in the span", p.cap === null && spanText(t, p.leadIn) === "The morning began");
}
{
  const t = "\u201CThe morning began.\u201D";
  const p = plan(t, { style: "none", leadInMode: "first-word" });
  log("undecorated quote stays outside the small-cap span", p.quote === null && p.leadIn[0] === 1 && spanText(t, p.leadIn) === "The");
}
{
  const t = "  \u00A0The morning.";
  const p = plan(t, { leadInMode: "first-word" });
  log("leading whitespace preserved outside spans", spanText(t, p.cap) === "T" && p.cap[0] === 3 && p.leadIn[0] === 4);
}
{
  const t = "The morning began quietly.";
  const p = plan(t, { style: "drop", leadInMode: "first-word" });
  log("drop combo keeps the dcap class", p.capClass === "dcap" && spanText(t, p.cap) === "T" && spanText(t, p.leadIn) === "he");
  const q = plan("\u201CThis.", { style: "drop", quoteTreatment: "enlarged" });
  log("drop mode has no quote treatment", q.quote === null && spanText("\u201CThis.", q.cap) === "T");
}
{
  const p = plan("   ", { leadInMode: "first-word", quoteTreatment: "enlarged" });
  log("spacer paragraph gets no spans", p.cap === null && p.leadIn === null && p.quote === null);
  log("non-letter starts never jump ahead", plan("\u2014Hello there.").cap === null);
}
// --- generation pipeline pins (§5/§7.2/§7.3) ---
log("text-node splitting, not html strings", exportSrc.indexOf("function bookApplyOpeningPlan_(p, plan, doc)") !== -1 &&
  exportSrc.indexOf("node.splitText(sl.e)") !== -1 && exportSrc.indexOf("innerHTML[0]") === -1 &&
  exportSrc.indexOf("paragraph.innerHTML") === -1);
log("spans wrap fragments inside existing parents", exportSrc.indexOf("mid.parentNode.insertBefore(span, mid)") !== -1 &&
  exportSrc.indexOf("span.appendChild(mid)") !== -1);
log("decoration is never applied twice", exportSrc.indexOf("if (decorated.indexOf(el) !== -1) return;") !== -1 &&
  exportSrc.indexOf("span.ember-leadin-smallcaps, span.ember-opening-quote") !== -1);
log("legacy drop path preserved verbatim", exportSrc.indexOf("doc.createTreeWalker(firstP") !== -1 &&
  exportSrc.indexOf("Production drop-cap path (verbatim, frozen)") !== -1 &&
  exportSrc.indexOf('cap.setAttribute("class", "dcap")') !== -1);
log("chapter and scene scopes wired", exportSrc.indexOf('if (open.applyTo !== "scenes")') !== -1 &&
  exportSrc.indexOf('if (open.applyTo !== "chapters")') !== -1);
log("epigraphs and ornaments skipped", exportSrc.indexOf('a.tagName === "BLOCKQUOTE"') !== -1 &&
  exportSrc.indexOf('cls.indexOf(" img-line ")') !== -1 && exportSrc.indexOf('cls.indexOf(" scene-break ")') !== -1);
log("markup classes per spec", exportSrc.indexOf('el.setAttribute("class", (cls + " ember-opening ember-opening-raised").trim());') !== -1 &&
  exportSrc.indexOf('cls + " ember-opening" + (open.leadInMode !== "off" ? " ember-opening-smallcaps" : "")') !== -1 &&
  exportSrc.indexOf('cls: "ember-opening-quote"') !== -1 && exportSrc.indexOf('cls: "ember-leadin-smallcaps"') !== -1);
log("custom raised font ships in the manifest", exportSrc.indexOf('openSet.style === "raised" && openSet.raisedFont === "custom"') !== -1 &&
  exportSrc.indexOf("usedFontIds.push(openSet.raisedFontId)") !== -1);

// --- Version V XHTML: inline reset + subsequent classification (handover §4/§8.1) ---
function stubEl(style) {
  return {
    attrs: style !== undefined ? { style: style } : {},
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    setAttribute(k, v) { this.attrs[k] = String(v); }
  };
}
{
  const el = stubEl("");
  api.bookSafeStyleSet_(el, "text-indent", "0 !important");
  log("inline zero-indent reset set once", el.attrs.style === "text-indent: 0 !important");
  api.bookSafeStyleSet_(el, "text-indent", "0 !important");
  log("inline reset idempotent on re-export", el.attrs.style === "text-indent: 0 !important");
}
{
  const el = stubEl("color: red; text-indent: 3em; font-style: italic");
  api.bookSafeStyleSet_(el, "text-indent", "0 !important");
  log("conflicting indent replaced, other styles survive", el.attrs.style === "color: red; font-style: italic; text-indent: 0 !important");
  api.bookSafeStyleSet_(el, "text-indent", "0 !important");
  log("no duplicate declarations accumulate", (el.attrs.style.match(/text-indent/g) || []).length === 1 &&
    (el.attrs.style.match(/style=/g) || []).length === 0);
}
log("reset targets the paragraph, never the capital", exportSrc.indexOf('bookSafeStyleSet_(firstP, "text-indent", "0 !important")') !== -1 &&
  exportSrc.indexOf('bookSafeStyleSet_(el, "text-indent", "0 !important")') !== -1 &&
  exportSrc.indexOf('cap.setAttribute("style"') === -1);
log("reset only for generated drop caps", exportSrc.indexOf('if (open.style === "drop") bookSafeStyleSet_(firstP') !== -1 &&
  exportSrc.indexOf('if (open.style === "drop" && plan.cap) bookSafeStyleSet_(el') !== -1);
log("subsequent classification wired into the body", exportSrc.indexOf("function bookClassifyContinuations_(root, doc, opts)") !== -1 &&
  exportSrc.indexOf("bookClassifyContinuations_(root, doc, opts);") !== -1 &&
  exportSrc.indexOf('el.setAttribute("class", (cls + " subsequent").trim());') !== -1);
log("openings and specials never misclassify", exportSrc.indexOf("var openers = [];") !== -1 &&
  exportSrc.indexOf("if (openers.indexOf(el) !== -1) return;") !== -1 &&
  exportSrc.indexOf("isOpeningMarked(seq[i]) || eligible(seq[i])") !== -1 &&
  exportSrc.indexOf('t === "BLOCKQUOTE" || t === "TABLE" || t === "UL" || t === "OL" || t === "PRE" || t === "DL" || t === "FIGURE"') !== -1);
log("no first+subsequent conflict possible", exportSrc.indexOf("first|ember-opening|scene-break|img-line|epigraph|caption|ornament|no-indent") !== -1);
log("author no-indent intent honoured", exportSrc.indexOf('if (/text-indent/i.test(String(el.getAttribute("style") || ""))) return false;') !== -1);
log("classification is idempotent and class-preserving", exportSrc.indexOf('if (/(?:^|\\s)subsequent(?:\\s|$)/.test(cls)) return; // idempotent') !== -1 &&
  exportSrc.indexOf('(cls + " subsequent").trim()') !== -1);
log("classification works on the export tree only", exportSrc.indexOf("manuscript/editor content is never mutated") !== -1 &&
  exportSrc.indexOf("var raw = bookCleanForeignNames_(String(html || \"\"));") !== -1);

console.log(passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
