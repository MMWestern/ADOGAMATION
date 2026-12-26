"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const indexSrc = fs.readFileSync(path.join(ROOT, "Index.html"), "utf8");
const stylesSrc = fs.readFileSync(path.join(ROOT, "Styles.html"), "utf8");
const bindEventsSrc = fs.readFileSync(path.join(ROOT, "scripts", "bind-events.html"), "utf8");
const clientSrc = fs.readFileSync(path.join(ROOT, "Client.html"), "utf8");
const buildSrc = fs.readFileSync(path.join(ROOT, "build.js"), "utf8");
const dashboardManifest = JSON.parse(fs.readFileSync(path.join(ROOT, "dashboard-manifest.json"), "utf8"));

let passed = 0;
let failed = 0;
function log(name, ok) {
  if (ok) { passed++; console.log("PASS: " + name); }
  else { failed++; console.log("FAIL: " + name); }
}

console.log("== iPad / compact app layout ==");

const compactStyles = stylesSrc.slice(stylesSrc.lastIndexOf("/* Compact tablet/narrow-screen shell"));
const touchModalStyles = stylesSrc.slice(stylesSrc.lastIndexOf("@media (hover: none) and (pointer: coarse)"));
const detailsMarkup = indexSrc.indexOf('id="detailsErrorLogPanel"');
const backdropMarkup = indexSrc.indexOf('id="tabletPanelBackdrop"');
const modalMarkup = indexSrc.indexOf('id="snippetModal"');

log("the app shell offers accessible sidebar/details drawer toggles",
  /id="tabletSidebarToggle"[^>]*aria-controls="sidebarPanel"[^>]*aria-expanded="false"/.test(indexSrc) &&
  /id="tabletDetailsToggle"[^>]*aria-controls="detailsPanel"[^>]*aria-expanded="false"/.test(indexSrc) &&
  detailsMarkup >= 0 && backdropMarkup > detailsMarkup && modalMarkup > backdropMarkup);

log("the app suppresses touch double-tap zoom without disabling user scaling",
  /html,\s*body\s*\{[^}]*touch-action:\s*manipulation;/.test(stylesSrc) &&
  !/name="viewport"[^>]*user-scalable\s*=\s*no/i.test(indexSrc));

log("tablet widths keep one full-height workspace instead of stacking the shell columns",
  /@media \(max-width: 1440px\)/.test(compactStyles) &&
  /\.app\s*\{[^}]*display:\s*flex;[^}]*height:\s*100dvh;/.test(compactStyles) &&
  /\.layout\s*\{[^}]*display:\s*block;[^}]*min-width:\s*0;[^}]*height:\s*auto;/.test(compactStyles) &&
  /\.layout\s*>\s*main\.panel\s*\{[^}]*min-width:\s*0;[^}]*min-height:\s*0;/.test(compactStyles));

log("sidebars open as overlay drawers while the remaining workspace stays visible",
  /#sidebarPanel\s*\{[^}]*display:\s*none;/.test(compactStyles) &&
  /body\.tablet-sidebar-open #sidebarPanel\s*\{[^}]*display:\s*flex;[^}]*animation:\s*tablet-drawer-enter-left/.test(compactStyles) &&
  /body\.tablet-details-open #detailsPanel:not\(\[hidden\]\)\s*\{[^}]*display:\s*flex;[^}]*animation:\s*tablet-drawer-enter-right/.test(compactStyles) &&
  /\.tablet-panel-toggle\[hidden\]\s*\{\s*display:\s*none !important;\s*\}/.test(compactStyles) &&
  /#tabletPanelBackdrop\s*\{[^}]*z-index:\s*10;/.test(compactStyles));

log("drawer controls close by tapping outside or pressing Escape, and track panel availability",
  /function toggleTabletPanelDrawer_\(panel\)/.test(bindEventsSrc) &&
  /tablet-panel-backdrop[\s\S]*?closeTabletPanelDrawers_/.test(bindEventsSrc) &&
  /tablet-panel-escape[\s\S]*?event\.key === "Escape"/.test(bindEventsSrc) &&
  /el\.tabletDetailsToggle\.hidden = !detailsAvailable/.test(bindEventsSrc) &&
  /syncTabletPanelDrawerControls_\(\)/.test(clientSrc));

log("selecting a series automatically opens the wider, animated Details drawer on tablets",
  /function homeSelectSeries\(seriesId\)\s*\{[\s\S]*?homeShowInspector\("series"\);[\s\S]*?openTabletPanelDrawer_\("details"\)/.test(clientSrc) &&
  /#detailsPanel\s*\{\s*width:\s*min\(440px, calc\(100vw - 32px\)\);\s*\}/.test(compactStyles) &&
  /body\.tablet-details-open #detailsPanel:not\(\[hidden\]\)\s*\{[^}]*animation:\s*tablet-drawer-enter-right/.test(compactStyles));

log("Chat, SCE, Writing, and Codex pin the sidebar left and shift the workspace into the second column",
  /function tabletSidebarPresetApplies_\(\)[\s\S]*?\["chat", "sce", "workspace", "codex"\]/.test(bindEventsSrc) &&
  /function applyTabletSidebarPresetForCurrentView_\(\)[\s\S]*?tablet-sidebar-pinned/.test(bindEventsSrc) &&
  /@media \(min-width: 720px\) and \(max-width: 1440px\)[\s\S]*?body\.tablet-sidebar-pinned #appLayout\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*clamp\(240px, 32vw, 340px\) minmax\(0, 1fr\) !important;/.test(compactStyles) &&
  /body\.tablet-sidebar-pinned #appLayout > main\.panel\s*\{[^}]*grid-column:\s*2;/.test(compactStyles) &&
  /function switchMainTab\(tabName\)[\s\S]*?applyTabletSidebarPresetForCurrentView_\(\)/.test(clientSrc));

log("a pinned sidebar does not dim the main workspace; Details still uses the backdrop",
  /tabletPanelBackdrop\.hidden = !\(detailsOpen \|\| \(sidebarOpen && !sidebarPinned\)\)/.test(bindEventsSrc));

log("Chat, SCE, Writing, and Codex inner panels fill the remaining tablet workspace width",
  /body\.tablet-sidebar-pinned #mainTabContentChat \.chat-container\s*\{[^}]*width:\s*100%;[^}]*max-width:\s*none;/.test(compactStyles) &&
  /body\.tablet-sidebar-pinned #mainTabContentChat \.chat-messages-inner,[\s\S]*?body\.tablet-sidebar-pinned #mainTabContentChat \.chat-panel\s*\{\s*max-width:\s*none;/.test(compactStyles) &&
  /body\.tablet-sidebar-pinned #mainTabContentSce #sceRoot\s*\{[^}]*width:\s*100%;[^}]*min-width:\s*0;/.test(compactStyles) &&
  /body\.tablet-sidebar-pinned #mainTabContentWorkspace \.writing-workspace-editor\s*\{[^}]*width:\s*100%;[^}]*max-width:\s*none;/.test(compactStyles) &&
  /body\.tablet-sidebar-pinned #mainTabContentCodex \.codex-dashboard,[\s\S]*?\.codex-feature-page-content\s*\{[^}]*width:\s*100%;[^}]*max-width:\s*none;/.test(compactStyles) &&
  /if \(tabletSidebarPresetApplies_\(\)\) \{\s*document\.body\.classList\.remove\("tablet-details-open"\);/.test(bindEventsSrc));

log("the main dashboard can be added to the iPad Home Screen and launched standalone",
  /name="apple-mobile-web-app-capable" content="yes"/.test(indexSrc) &&
  /name="apple-mobile-web-app-title" content="Adogamation"/.test(indexSrc) &&
  /name="apple-mobile-web-app-status-bar-style" content="black-translucent"/.test(indexSrc) &&
  /name="viewport" content="width=device-width, initial-scale=1\.0, viewport-fit=cover"/.test(indexSrc) &&
  /rel="manifest" href="\/dashboard-manifest\.json"/.test(indexSrc) &&
  /rel="apple-touch-icon" href="\/icons\/icon-192\.png"/.test(indexSrc) &&
  dashboardManifest.start_url === "/" && dashboardManifest.display === "standalone" &&
  dashboardManifest.icons.some(function (icon) { return icon.src === "/icons/icon-192.png"; }) &&
  /"\.json"/.test(buildSrc) && /"\.png"/.test(buildSrc));

log("Chat and Snippet keep their docked size while Safari tracks the visual viewport",
  /function isIOSWritingQuickModalSafari_\(\)/.test(clientSrc) &&
  /function positionWritingQuickModalForSafari_\([\s\S]*?window\.visualViewport/.test(clientSrc) &&
  /function positionSnippetModal\(anchorList\)\s*\{[^}]*positionWritingQuickModalForSafari_/.test(clientSrc) &&
  /function positionWritingChatModal_\(anchorList\)\s*\{[^}]*positionWritingQuickModalForSafari_/.test(clientSrc) &&
  /visualViewport\.addEventListener\("resize"/.test(clientSrc) &&
  /\.snippet-modal\.is-open,[\s\S]*?\.chat-modal\.is-open\s*\{[^}]*z-index:\s*1100;[^}]*pointer-events:\s*auto;/.test(touchModalStyles) &&
  !/width:\s*auto !important|height:\s*auto !important|display:\s*flex !important/.test(touchModalStyles));

console.log("");
console.log(passed + " passed, " + failed + " failed");
if (failed) process.exit(1);
