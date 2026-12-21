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

  console.log("\n== Modal host and canonical save path ==");
  log("the Writing sidebar routes entries to the modal opener",
    /codexOpenEntityModalRef_\(groupKey, codexEntityId\)/.test(bindSrc));
  log("the modal contains an accessible dialog, title and close action",
    /id="writingCodexEntityModal"/.test(indexSrc) &&
    /role="dialog" aria-modal="true" aria-labelledby="writingCodexEntityModalTitle"/.test(indexSrc) &&
    /id="writingCodexEntityModalCloseButton"/.test(indexSrc));
  log("the modal renders the existing detail editor and restores cloned Codex DOM on close",
    /page\.cloneNode\(true\)/.test(modalSrc) &&
    /showCodexEntityDetail\(entity, typeKey, \{ writingModal: true \}\)/.test(modalSrc) &&
    /replaceChild\(session\.pageOriginal, session\.pagePlaceholder\)/.test(modalSrc));
  log("the canonical detail editor still saves through saveCodexEntity",
    /wireCodexDetailSave_\(entity, entityTypeKey, pluralKey\)/.test(seriesSrc) &&
    /callAppsScriptJson\("saveCodexEntity"/.test(seriesSrc));

  console.log("\n" + passed + " passed, " + failed + " failed");
  if (failed) process.exit(1);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
