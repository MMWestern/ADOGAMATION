"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const viewModelsSrc = fs.readFileSync(path.join(ROOT, "scripts", "codex-view-models.html"), "utf8");
const modalSrc = fs.readFileSync(path.join(ROOT, "scripts", "writing-codex-entity-modal.html"), "utf8");
const bindSrc = fs.readFileSync(path.join(ROOT, "scripts", "bind-events.html"), "utf8");
const indexSrc = fs.readFileSync(path.join(ROOT, "Index.html"), "utf8");
const seriesSrc = fs.readFileSync(path.join(ROOT, "scripts", "series-knowledge.html"), "utf8");

function extractFunction(src, name) {
  const marker = "function " + name + "(";
  const start = src.indexOf(marker);
  if (start < 0) throw new Error("Missing function: " + name);
  const brace = src.indexOf("{", start);
  let depth = 0;
  for (let i = brace; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error("Unclosed function: " + name);
}

function extractVar(src, name) {
  const marker = "var " + name + " = ";
  const start = src.indexOf(marker);
  if (start < 0) throw new Error("Missing var: " + name);
  const end = src.indexOf(";", start);
  return src.slice(start, end + 1);
}

let passed = 0;
let failed = 0;
function log(name, ok) {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "PASS" : "FAIL") + ": " + name);
}

async function run() {
  const events = [];
  const entity = { id: 12, name: "Kael", codex_entity_types: { key: "character", name_singular: "Character" } };
  const openModalRef = new Function(
    "getSelectedProject", "getCodexEntitiesForType_", "showCodexEntityDetail",
    "openWritingCodexEntityModal_", "renderWritingCodexEntityModal_",
    "isWritingCodexEntityModalCurrent_", "loadSeriesKnowledgeForSelectedProject",
    extractVar(viewModelsSrc, "CODEX_GROUP_TO_TYPE_KEY") + "\n" +
    extractFunction(viewModelsSrc, "codexResolveEntityRef_") + "\n" +
    extractFunction(viewModelsSrc, "codexOpenEntityModalRef_") +
    "\nreturn codexOpenEntityModalRef_;"
  )(
    () => ({ project_id: 7, series_id: 3 }),
    (seriesId, type) => (seriesId === 3 && (type === "character" || type === "characters") ? [entity] : []),
    () => {},
    (resolvedEntity, typeKey) => { events.push("open:" + resolvedEntity.id + ":" + typeKey); return 41; },
    (resolvedEntity, typeKey, requestId) => events.push("render:" + resolvedEntity.id + ":" + typeKey + ":" + requestId),
    (requestId) => requestId === 41,
    () => { events.push("load"); return Promise.resolve(); }
  );

  console.log("== Writing Codex modal opener ==");
  const opened = openModalRef("characters", 12);
  await Promise.resolve();
  await Promise.resolve();
  log("a valid Writing Codex reference opens and renders the canonical entity in a modal",
    opened === true && events.indexOf("open:12:character") !== -1 && events.indexOf("render:12:character:41") !== -1);
  log("the modal opener waits for series knowledge and never switches tabs",
    events.indexOf("load") !== -1 && !events.some((event) => /^tab:|^hub:/.test(event)));
  const beforeInvalid = events.length;
  log("an unresolved entity is rejected without opening a modal",
    openModalRef("characters", 999) === false && events.length === beforeInvalid);

  console.log("\n== Compact Writing Codex modal ==");
  log("the Writing sidebar routes entries to the modal opener",
    /codexOpenEntityModalRef_\(groupKey, codexEntityId\)/.test(bindSrc));
  const modalStart = indexSrc.indexOf('id="writingCodexEntityModal"');
  const modalEnd = indexSrc.indexOf('id="writingAddChapterModal"', modalStart);
  const modalMarkup = indexSrc.slice(modalStart, modalEnd);
  log("the modal contains the compact Details, Research, Relations, Mentions and Tracking tabs",
    /id="writingCodexEntityModal"/.test(indexSrc) &&
    /role="dialog" aria-modal="true" aria-label="Edit Codex entry"/.test(modalMarkup) &&
    ["details", "research", "relations", "mentions", "tracking"].every((tab) =>
      modalMarkup.includes('data-writing-codex-modal-tab="' + tab + '"')) &&
    modalMarkup.includes('id="writingCodexEntityModalAvatarShell"') &&
    modalMarkup.includes('id="writingCodexEntityModalSaveButton"'));
  log("the compact modal keeps Relations in its own tab instead of a right-side history panel",
    modalMarkup.includes('id="writingCodexEntityModalRelationsPanel"') &&
    !modalMarkup.includes("Relationship History"));
  log("the Mentions tab no longer shows the legacy freeform Mentions & Appearances box",
    modalMarkup.includes('id="writingCodexEntityModalReferenceNames"') &&
    !modalMarkup.includes('id="writingCodexEntityModalMentions"') &&
    !modalMarkup.includes("Mentions &amp; Appearances"));
  const mentionsPanelStart = modalMarkup.indexOf('id="writingCodexEntityModalMentionsPanel"');
  const trackingPanelStart = modalMarkup.indexOf('id="writingCodexEntityModalTrackingPanel"');
  const mentionsPanel = modalMarkup.slice(mentionsPanelStart, trackingPanelStart);
  const trackingPanel = modalMarkup.slice(trackingPanelStart);
  log("Reference names are configured in Tracking while Mentions keeps the graph and scan results",
    mentionsPanelStart >= 0 && trackingPanelStart > mentionsPanelStart &&
    !mentionsPanel.includes('id="writingCodexEntityModalReferenceNames"') &&
    mentionsPanel.includes('id="writingCodexEntityModalTimelineGraph"') &&
    mentionsPanel.includes('id="writingCodexEntityModalScanReferencesButton"') &&
    mentionsPanel.includes('id="writingCodexEntityModalReferenceResults"') &&
    trackingPanel.includes('id="writingCodexEntityModalReferenceNames"') &&
    !trackingPanel.includes("Tracking Notes") &&
    !trackingPanel.includes('id="writingCodexEntityModalTracking"'));
  log("removing the Tracking Notes field leaves any saved tracking-note metadata intact",
    /var custom = Object\.assign\(\{\}, entity\.custom_data \|\| \{\}\)/.test(modalSrc) &&
    !/custom\.trackingNotes\s*=/.test(modalSrc));
  const referenceLabelStart = modalMarkup.indexOf('class="label writing-codex-reference-label"');
  const referenceLabelEnd = modalMarkup.indexOf("</label>", referenceLabelStart);
  const referenceLabel = modalMarkup.slice(referenceLabelStart, referenceLabelEnd);
  log("the shortened Reference hint sits inline beside its label",
    referenceLabel.includes("Reference") &&
    referenceLabel.includes("- Comma-separated names or phrases") &&
    !modalMarkup.includes("used to refer to this entry"));
  const stylesSrc = fs.readFileSync(path.join(ROOT, "Styles.html"), "utf8");
  log("the modal uses the main Codex base-color and shade selector; its series banner stays light green",
    /\.codex-detail-color-dropdown \{[\s\S]*?position: absolute/.test(stylesSrc) &&
    /generateColorShades\(base\)/.test(modalSrc) &&
    /className = "codex-detail-color-shade"/.test(modalSrc) &&
    /background: #dcfce7; color: #166534;/.test(stylesSrc) &&
    !/body\.dark-mode \.writing-codex-modal-series-banner/.test(stylesSrc) &&
    (modalMarkup.match(/class="codex-detail-color-option"/g) || []).length === 20);
  log("the modal docks beside the Writing Codex sidebar and follows its list and layout bounds",
    /el\.writingCodexPanel/.test(modalSrc) &&
    /\.writing-codex-group-header/.test(modalSrc) &&
    /layoutRect\.bottom/.test(modalSrc) &&
    /is-writing-docked/.test(fs.readFileSync(path.join(ROOT, "Styles.html"), "utf8")));
  const dockedStyle = {};
  const firstCodexGroup = { getBoundingClientRect: () => ({ top: 188 }) };
  const layout = { getBoundingClientRect: () => ({ bottom: 900 }) };
  const dockPosition = new Function(
    "el", "window", "document",
    extractFunction(modalSrc, "positionWritingCodexEntityModal_") + "\nreturn positionWritingCodexEntityModal_;"
  )({
    writingCodexEntityModal: { style: { setProperty: (key, value) => { dockedStyle[key] = value; } } },
    writingCodexPanel: { getBoundingClientRect: () => ({ right: 268 }) },
    writingCodexList: {
      getBoundingClientRect: () => ({ top: 200 }),
      querySelector: () => firstCodexGroup
    }
  }, { innerWidth: 1855, innerHeight: 917 }, { querySelector: () => layout });
  log("the modal matches the legacy highlighted placement relative to sidebar, first group and layout bottom",
    dockPosition() === true && dockedStyle["--writing-codex-modal-left"] === "280px" &&
    dockedStyle["--writing-codex-modal-top"] === "188px" &&
    dockedStyle["--writing-codex-modal-width"] === "500px" &&
    dockedStyle["--writing-codex-modal-height"] === "696px");
  const outsideClickGuard = new Function(
    "_writingCodexEntityModalSession_", "Date",
    extractFunction(modalSrc, "shouldIgnoreWritingCodexEntityModalOutsideClick_") +
    "\nreturn shouldIgnoreWritingCodexEntityModalOutsideClick_;"
  );
  const ignoreImmediateClick = outsideClickGuard({ openedAt: 1000 }, { now: () => 1100 })();
  const allowLaterClick = outsideClickGuard({ openedAt: 1000 }, { now: () => 1250 })();
  const outsideClickGuardBound = /shouldIgnoreWritingCodexEntityModalOutsideClick_\(\)/.test(bindSrc);
  log("the sidebar click that opens the modal is not mistaken for an outside click",
    ignoreImmediateClick === true && allowLaterClick === false && outsideClickGuardBound);
  log("the modal maps canonical Codex entity fields into the compact editor",
    /populateWritingCodexEntityModal_\(entity, typeKey\)/.test(modalSrc) &&
    /entity\.custom_data/.test(modalSrc) &&
    /writingCodexEntityModalScopeSelect/.test(modalSrc));
  log("the compact editor saves through the canonical saveCodexEntity endpoint",
    /callAppsScriptJson\("saveCodexEntity"/.test(modalSrc) &&
    /loadCodexEntities\(seriesId\)/.test(modalSrc));
  const liveColorSession = { entryKey: "characters::12" };
  const attributes = { "data-writing-codex-key": "characters::12" };
  const properties = {};
  const triggerAttributes = {};
  const triggerProperties = {};
  const modalColorTrigger = {
    style: {
      setProperty: (key, value) => { triggerProperties[key] = value; },
      removeProperty: (key) => { delete triggerProperties[key]; }
    },
    setAttribute: (key, value) => { triggerAttributes[key] = value; },
    removeAttribute: (key) => { delete triggerAttributes[key]; }
  };
  const modalName = { style: {} };
  const row = {
    style: {
      setProperty: (key, value) => { properties[key] = value; },
      removeProperty: (key) => { delete properties[key]; }
    },
    getAttribute: (key) => attributes[key] || "",
    setAttribute: (key, value) => { attributes[key] = value; },
    removeAttribute: (key) => { delete attributes[key]; }
  };
  const colorPreview = new Function(
    "_writingCodexEntityModalSession_", "el",
    extractFunction(modalSrc, "setWritingCodexEntityModalColorPreview_") +
    "\nreturn setWritingCodexEntityModalColorPreview_;"
  )(liveColorSession, {
    writingCodexEntityModalColorTrigger: modalColorTrigger,
    writingCodexEntityModalTitle: modalName,
    writingCodexList: { querySelectorAll: () => [row] }
  });
  colorPreview("#ef4444");
  log("choosing a color immediately recolors the modal name and its Writing sidebar entry",
    triggerAttributes["data-color"] === "#ef4444" && triggerProperties["--chip-color"] === "#ef4444" &&
    modalName.style.color === "#ef4444" &&
    attributes["data-color"] === "#ef4444" &&
    properties["--chip-color"] === "#ef4444");

  console.log("\n" + passed + " passed, " + failed + " failed");
  if (failed) process.exit(1);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
