"use strict";

// Writing tab UI pins. The format-bar contract: the three dropdowns stay
// on one line (the Version V commit added flex-wrap, which the ancient
// global `select { width: 100% }` turned into one dropdown per row).

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const stylesSrc = fs.readFileSync(path.join(ROOT, "Styles.html"), "utf8");
const indexSrc = fs.readFileSync(path.join(ROOT, "Index.html"), "utf8");

let passed = 0;
let failed = 0;
function log(name, ok, extra) {
  if (ok) { passed++; console.log("PASS: " + name); }
  else {
    failed++;
    console.log("FAIL: " + name);
    if (extra !== undefined) console.log("   -> " + String(extra));
  }
}

console.log("== writing tab: format bar ==");

log("format-bar dropdowns are content-width (the global 100% rule stacks them)",
  stylesSrc.indexOf(".writing-workspace-format-bar select {") !== -1 &&
  stylesSrc.indexOf("gives every dropdown its own row") !== -1 &&
  /\.writing-workspace-format-bar select \{[\s\S]{0,400}?width: auto;/.test(stylesSrc));

log("the bar keeps wrap only for narrow windows (buttons degrade gracefully)",
  /\.writing-workspace-format-bar \{[\s\S]{0,300}?flex-wrap: wrap;/.test(stylesSrc));

log("the one-line trio is in the bar markup: font, size, line height",
  indexSrc.indexOf('id="writingWorkspaceFormatBar"') !== -1 &&
  indexSrc.indexOf('id="writingWorkspaceFontFamily"') !== -1 &&
  indexSrc.indexOf('id="writingWorkspaceFontSize"') !== -1 &&
  indexSrc.indexOf('id="writingWorkspaceLineHeight"') !== -1);

const titleRowStart = indexSrc.indexOf('class="writing-workspace-title-row"');
const titleRowEnd = indexSrc.indexOf("</div>", titleRowStart);
const controlsStart = indexSrc.indexOf('class="writing-workspace-controls"');
const controlsEnd = indexSrc.indexOf("</div>", controlsStart);
log("the chapter selector is right-aligned on the project-title row, not below the title",
  titleRowStart >= 0 && titleRowEnd > titleRowStart &&
  indexSrc.indexOf('id="writingWorkspaceScopeSelect"') > titleRowStart &&
  indexSrc.indexOf('id="writingWorkspaceScopeSelect"') < titleRowEnd &&
  controlsStart > titleRowStart && controlsEnd > controlsStart &&
  !indexSrc.slice(controlsStart, controlsEnd).includes('id="writingWorkspaceScopeSelect"') &&
  /\.writing-workspace-title-row \{[\s\S]{0,250}?display: flex;/.test(stylesSrc) &&
  /\.writing-workspace-scope \{[\s\S]{0,250}?margin-left: auto;/.test(stylesSrc));

console.log("");
console.log("== writing tab: inspector panel leak on BACK ==");

const clientSrc = fs.readFileSync(path.join(ROOT, "Client.html"), "utf8");

log("switchHubTab mirrors the hub onto <body> BEFORE its early return",
  /function switchHubTab\(tabName\) \{[\s\S]{0,600}?document\.body\.dataset\.hubTab = safeTab;[\s\S]{0,120}?if \(activeHubTab === safeTab\) return;/.test(clientSrc));

log("studioFlowBack hides the Writing Inspector before going home",
  /function studioFlowBack\(\) \{\s*[\s\S]{0,240}?el\.writingInspectorPanel\.hidden = true;\s*switchHubTab\("home"\);/.test(clientSrc));

log("CSS hub guard hard-hides the studio-only panels outside the studio hubs",
  stylesSrc.indexOf('body:not([data-hub-tab="studio"]):not([data-hub-tab="publishing"]):not([data-hub-tab="marketing"]) #writingInspectorPanel') !== -1 &&
  stylesSrc.indexOf('body:not([data-hub-tab="studio"]):not([data-hub-tab="publishing"]):not([data-hub-tab="marketing"]) #planGenreGuidePanel') !== -1 &&
  stylesSrc.indexOf('body:not([data-hub-tab="studio"]):not([data-hub-tab="publishing"]):not([data-hub-tab="marketing"]) #seriesKnowledgeFormsPanel') !== -1 &&
  /#seriesKnowledgeFormsPanel \{\s*display: none !important;/.test(stylesSrc));

log("the guard never hides the project inspector (HOME shows it on purpose)",
  stylesSrc.indexOf('body:not([data-hub-tab="studio"])') !== -1 &&
  !/body:not\(\[data-hub-tab="studio"\]\)[\s\S]{0,400}?#projectInspectorPanel \{/.test(stylesSrc));

console.log("");
console.log(passed + " passed, " + failed + " failed");
if (failed) process.exit(1);
