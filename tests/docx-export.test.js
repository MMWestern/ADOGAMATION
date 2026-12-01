"use strict";

// DOCX export tests (Office Open XML — the Atticus path): escaping,
// editor-HTML -> Word blocks, openings, the book's front/back matter
// mapping, and the actual OOXML package bytes.

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const exportSrc = fs.readFileSync(path.join(ROOT, "scripts", "export.html"), "utf8");
const indexSrc = fs.readFileSync(path.join(ROOT, "Index.html"), "utf8");

function extractFunction(src, name) {
  let startIdx = src.indexOf("function " + name + "(");
  if (startIdx === -1) throw new Error("function not found: " + name);
  if (startIdx >= 6 && src.slice(startIdx - 6, startIdx) === "async ") startIdx -= 6;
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

let passed = 0;
let failed = 0;
function log(name, ok, extra) {
  if (ok) { passed++; console.log("PASS: " + name); }
  else {
    failed++;
    console.log("FAIL: " + name);
    if (extra !== undefined) console.log("   -> " + (typeof extra === "string" ? extra : JSON.stringify(extra)));
  }
}

// Store-only zip: walk the local file headers in order
function zipEntries(buf) {
  const entries = [];
  let off = 0;
  while (off + 30 <= buf.length && buf.readUInt32LE(off) === 0x04034b50) {
    const compSize = buf.readUInt32LE(off + 18);
    const nameLen = buf.readUInt16LE(off + 26);
    const extraLen = buf.readUInt16LE(off + 28);
    const name = buf.toString("utf8", off + 30, off + 30 + nameLen);
    const dataStart = off + 30 + nameLen + extraLen;
    entries.push({ name: name, data: buf.toString("utf8", dataStart, dataStart + compSize) });
    off = dataStart + compSize;
  }
  return entries;
}

// --- harness: the real builders + light stubs -----------------------

const crcStart = exportSrc.indexOf("var EPUB_CRC_TABLE = (function () {");
const crcEnd = crcStart === -1 ? -1 : exportSrc.indexOf("})();", crcStart) + "})();".length;
if (crcStart === -1) throw new Error("EPUB_CRC_TABLE not found");
const crcTableCode = exportSrc.slice(crcStart, crcEnd);

const mimeMatch = exportSrc.match(/var DOCX_MIME = "[^"]+";/);
if (!mimeMatch) throw new Error("DOCX_MIME not found");

const code = [
  crcTableCode,
  mimeMatch[0],
  extractFunction(exportSrc, "epubCrc32"),
  extractFunction(exportSrc, "epubBuildZip"),
  extractFunction(exportSrc, "bookInitialStyle_"),
  extractFunction(exportSrc, "docxXmlEscape_"),
  extractFunction(exportSrc, "docxDecodeEntities_"),
  extractFunction(exportSrc, "docxBlocksFromHtml_"),
  extractFunction(exportSrc, "docxRunXml_"),
  extractFunction(exportSrc, "docxParaXml_"),
  extractFunction(exportSrc, "docxStylesXml_"),
  extractFunction(exportSrc, "docxOpeningParas_"),
  extractFunction(exportSrc, "docxBookBlocks_"),
  extractFunction(exportSrc, "docxDocumentXml_"),
  extractFunction(exportSrc, "docxBuildFiles_"),
  extractFunction(exportSrc, "generateExportDOCX"),
].join("\n");

const harness =
  "var __settings = {};\n" +
  "function getBookSettings_() { return __settings; }\n" +
  "function setSettings(s) { __settings = s; }\n" +
  "var BOOK_FONTS = { georgia: { label: 'Georgia' }, garamond: { label: 'Garamond' } };\n" +
  "function getSelectedProject() { return { title: 'My Book', pen_name: 'A. Author' }; }\n" +
  "function bookRightsLines_() { return ['All rights reserved.']; }\n" +
  "function bookCopyrightSeriesLine_(series, num) { return series ? (series + ' #' + num) : ''; }\n" +
  code + "\n" +
  "return { docxXmlEscape_, docxDecodeEntities_, docxBlocksFromHtml_, docxRunXml_, docxParaXml_, " +
  "docxStylesXml_, docxOpeningParas_, docxBookBlocks_, docxDocumentXml_, docxBuildFiles_, " +
  "bookInitialStyle_, epubBuildZip, generateExportDOCX, setSettings };";

const api = new Function(harness)();

async function run() {
  console.log("== docx: escaping + entities ==");
  log("xml escaping covers the specials and strips control chars",
    api.docxXmlEscape_("< & > \" '") === "&lt; &amp; &gt; &quot; &#39;" &&
    api.docxXmlEscape_("a\u0000b\u0007c") === "abc");
  log("html entities decode: named, decimal and hex",
    api.docxDecodeEntities_("Fish &amp; chips &#8212; &#x201C;quoted&#x201D; &copy;") ===
    "Fish & chips \u2014 \u201cquoted\u201d \u00a9");
  log("unknown entities pass through untouched",
    api.docxDecodeEntities_("&frobnicate;") === "&frobnicate;");
  log("runs escape for OOXML after decoding",
    api.docxRunXml_({ t: "a<b & c", b: true }).indexOf("<w:b/>") !== -1 &&
    api.docxRunXml_({ t: "a<b & c", b: true }).indexOf("a&lt;b &amp; c") !== -1);

  console.log("== docx: editor html -> word blocks ==");
  const b1 = api.docxBlocksFromHtml_("<p>Hello <em>world</em> &amp; more</p><p>Second</p>");
  log("paragraphs split and emphasis becomes runs",
    b1.length === 2 && b1[0].type === "p" && b1[0].runs.length === 3 &&
    b1[0].runs[1].i === true && b1[0].runs[1].t === "world" &&
    b1[0].runs[2].t === " & more" && b1[1].runs[0].t === "Second",
    JSON.stringify(b1));
  const b2 = api.docxBlocksFromHtml_("<p>before</p><p>* * *</p><hr><p>after</p>");
  log("asterisk lines and <hr> become scene breaks",
    b2.length === 4 && b2[0].type === "p" && b2[1].type === "scenebreak" &&
    b2[2].type === "scenebreak" && b2[3].type === "p");
  const b3 = api.docxBlocksFromHtml_("<blockquote><p><strong>quoted</strong></p></blockquote><p>plain</p>");
  log("blockquotes become quote blocks keeping emphasis",
    b3.length === 2 && b3[0].type === "quote" && b3[0].runs[0].b === true &&
    b3[0].runs[0].t === "quoted" && b3[1].type === "p");
  const b4 = api.docxBlocksFromHtml_("<p>line one<br>line two</p>");
  log("line breaks survive as break runs",
    b4[0].runs.length === 3 && b4[0].runs[1].br === true);
  const b5 = api.docxBlocksFromHtml_("<p><br></p><p>text</p>");
  log("empty <p><br></p> paragraphs survive as blank lines (no crash)",
    b5.length === 2 && b5[0].runs[0].br === true && b5[1].runs[0].t === "text");
  const b6 = api.docxBlocksFromHtml_("<p><br>text</p>");
  log("a leading break before text is safe",
    b6.length === 1 && b6[0].runs[0].br === true && b6[0].runs[1].t === "text");
  const b7 = api.docxBlocksFromHtml_("<p>a</p>\n  <p>b</p>");
  log("whitespace between blocks creates no junk paragraphs",
    b7.length === 2 && b7[0].runs[0].t === "a" && b7[1].runs[0].t === "b");

  console.log("== docx: openings ==");
  const o1 = api.docxOpeningParas_([{ t: "Once", b: false }], { initialStyle: "drop", dropCapSize: "3.1" });
  log("drop cap splits the letter into a framePr paragraph",
    o1.length === 2 && o1[0].dropCap === 3 && o1[0].runs[0].t === "O" &&
    o1[1].runs[0].t === "nce", JSON.stringify(o1));
  const o2 = api.docxOpeningParas_([{ t: "Once" }], { initialStyle: "raised", raisedSize: "2.5" });
  log("raised caps scale the first letter run",
    o2.length === 1 && o2[0].runs[0].t === "O" && o2[0].runs[0].sz === 60 &&
    o2[0].runs[1].t === "nce");
  const o3 = api.docxOpeningParas_([{ t: "Once" }], { initialStyle: "none" });
  log("initialStyle none leaves the paragraph alone",
    o3.length === 1 && o3[0].runs[0].t === "Once");
  log("legacy dropCaps flag still resolves to drop",
    api.bookInitialStyle_({ dropCaps: true }) === "drop");

  console.log("== docx: book structure ==");
  const front = {
    title: "My Book",
    author: "A. Author",
    copyright: { title: "My Book", series: "", lines: ["Copyright \u00a9 2026 by A. Author"] },
    dedication: ["For Mum"],
    further: { heading: "Also By", intro: "Try these:", list: ["Book Two"], link: "example.com" }
  };
  const data = {
    manuscript: {
      summary: "",
      chapters: [
        { title: "One", html: "<blockquote>Quip</blockquote><p>First para.</p><p>* * *</p><p>Last.</p>" },
        { title: "Two", html: "<p>Second chapter.</p>" }
      ],
      notes: { "Two": "check this" },
      fixes: {}
    }
  };
  const paras = api.docxBookBlocks_(data, front, { initialStyle: "none", sceneBreak: "* * *" });
  const styles = paras.map(function (p) { return p.style; });
  log("front matter order: title, copyright, dedication",
    styles[0] === "BookTitle" && styles[1] === "MetaLine" &&
    styles[2] === "Normal" && paras[2].pageBreakBefore === true &&
    styles[3] === "Normal" && styles[4] === "Dedication" &&
    paras[4].pageBreakBefore === true, styles.slice(0, 6).join(","));
  log("chapter titles are Heading1 and stick to their text",
    styles[5] === "Heading1" && paras[5].keepNext === true && paras[5].runs[0].t === "One");
  log("a quote directly under the chapter title is the epigraph",
    styles[6] === "Epigraph" && paras[6].runs[0].t === "Quip");
  log("scene breaks carry the book's ornament text",
    paras[7].style === "Normal" && paras[8].style === "SceneBreak" &&
    paras[8].runs[0].t === "* * *");
  log("chapter notes render as quote paragraphs",
    paras.some(function (p) {
      return p.style === "Quote" && p.runs[0] && p.runs[0].t === "Notes: " && p.runs[0].b === true;
    }));
  log("further reading is a back-matter unit with intro, list and link",
    paras[paras.length - 4].style === "Heading1" &&
    paras[paras.length - 4].pageBreakBefore === true &&
    paras[paras.length - 3].runs[0].i === true &&
    paras[paras.length - 2].style === "ListLine" &&
    paras[paras.length - 2].runs[0].t === "\u2022 Book Two" &&
    paras[paras.length - 1].runs[0].t === "Find more at example.com.");
  const blankParas = api.docxBookBlocks_(
    { manuscript: { chapters: [{ title: "X", html: "<p>a</p><p>* * *</p><p>b</p>" }], notes: {}, fixes: {} } },
    { title: "T" }, { initialStyle: "none", sceneBreakStyle: "blank" });
  const blankBreak = blankParas.filter(function (p) { return p.style === "SceneBreak"; })[0];
  log("blank scene style keeps the break empty", blankBreak && blankBreak.runs.length === 0);

  console.log("== docx: styles + document ==");
  const stylesXml = api.docxStylesXml_("Garamond", "Garamond", {
    indent: true, justify: true, lineHeight: "1.4", paraGap: "0.25",
    chapterTitleAlign: "center", chapterTitleSize: "1.6", chapterTitleWeight: "700"
  });
  log("styles.xml defines the book styles and body font",
    stylesXml.indexOf("w:ascii=\"Garamond\"") !== -1 &&
    ["Normal", "Heading1", "Heading2", "Heading3", "SceneBreak", "Epigraph", "Quote", "BookTitle", "Dedication", "ListLine"]
      .every(function (id) { return stylesXml.indexOf("w:styleId=\"" + id + "\"") !== -1; }));
  log("styles.xml carries the book's rhythm (line height, gap, indent, justify)",
    stylesXml.indexOf("w:line=\"336\"") !== -1 && stylesXml.indexOf("w:after=\"60\"") !== -1 &&
    stylesXml.indexOf("<w:ind w:firstLine=\"720\"/>") !== -1 &&
    stylesXml.indexOf("<w:jc w:val=\"both\"/>") !== -1);
  const paraXml = api.docxParaXml_({ style: "Heading1", runs: [{ t: "One" }] });
  log("paragraphs carry their style and preserved spaces",
    paraXml.indexOf("<w:pStyle w:val=\"Heading1\"/>") !== -1 &&
    paraXml.indexOf("<w:t xml:space=\"preserve\">One</w:t>") !== -1);
  const docXml = api.docxDocumentXml_(paras, {
    printTrim: "6x9", printMarginOuter: "0.75", printMarginTop: "0.5", printGutter: "0.25"
  });
  log("document.xml carries the book's trim and margins",
    docXml.indexOf("<w:pgSz w:w=\"8640\" w:h=\"12960\"/>") !== -1 &&
    docXml.indexOf("w:top=\"720\"") !== -1 &&
    docXml.indexOf("w:left=\"1440\"") !== -1 &&
    docXml.indexOf("<w:sectPr>") !== -1);
  log("document.xml closes its envelope",
    docXml.indexOf("<?xml version=\"1.0\"") === 0 &&
    docXml.indexOf("<w:document xmlns:w=") !== -1 &&
    docXml.indexOf("</w:body></w:document>") !== -1);

  console.log("== docx: the package ==");
  api.setSettings({
    initialStyle: "none", bodyFont: "georgia", headingFont: "garamond",
    copyrightTitle: "My Book", copyrightYear: "2026", copyrightAuthor: "A. Author",
    dedicationOn: true, dedicationText: "For Mum",
    furtherReadingOn: true, furtherReadingHeading: "Also By", furtherReadingIntro: "Try these:",
    furtherReadingList: "Book Two", furtherReadingLink: "example.com"
  });
  const blob = await api.generateExportDOCX(data, "My Book");
  const buf = Buffer.from(await blob.arrayBuffer());
  const entries = zipEntries(buf);
  const names = entries.map(function (e) { return e.name; }).join(",");
  log("zip package has content types, rels, styles and document",
    names === "[Content_Types].xml,_rels/.rels,word/document.xml,word/styles.xml,word/_rels/document.xml.rels",
    names);
  const docEntry = entries.filter(function (e) { return e.name === "word/document.xml"; })[0];
  const typesEntry = entries.filter(function (e) { return e.name === "[Content_Types].xml"; })[0];
  log("content types declare the document and styles parts",
    typesEntry.data.indexOf("wordprocessingml.document.main+xml") !== -1 &&
    typesEntry.data.indexOf("wordprocessingml.styles+xml") !== -1);
  log("document.xml renders the full book from settings",
    docEntry.data.indexOf(">My Book<") !== -1 &&
    docEntry.data.indexOf(">For Mum<") !== -1 &&
    docEntry.data.indexOf(">One<") !== -1 &&
    docEntry.data.indexOf(">Also By<") !== -1);
  log("exported blob carries the OOXML mime",
    String(blob.type) === "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  const stylesEntry = entries.filter(function (e) { return e.name === "word/styles.xml"; })[0];
  log("exported styles use the book's heading font", stylesEntry.data.indexOf("w:ascii=\"Garamond\"") !== -1);

  console.log("== docx: wiring ==");
  log("export modal offers DOCX (Atticus) as the default format",
    indexSrc.indexOf("value=\"docx\" checked") !== -1 &&
    indexSrc.indexOf("DOCX (Atticus)") !== -1);
  log("runExport dispatches docx with the OOXML mime",
    exportSrc.indexOf("else if (format === \"docx\")") !== -1 &&
    exportSrc.indexOf("downloadExport(blob, safeName + \"-export-\" + dateStr + \".docx\", DOCX_MIME)") !== -1);
  log("docx builders are pure strings (no DOM in the pipeline)",
    exportSrc.indexOf("function docxBuildFiles_(documentXml, stylesXml)") !== -1 &&
    exportSrc.indexOf("generateExportDOCX(data, projectName).then(") !== -1);

  console.log("");
  console.log(passed + " passed, " + failed + " failed");
  if (failed) process.exit(1);
}

run().catch(function (e) {
  console.error(e);
  process.exit(1);
});
