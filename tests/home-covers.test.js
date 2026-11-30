"use strict";

// Home card cover performance: right-sized image URLs (Drive w480,
// Supabase originals -> library thumbnails) and an eager/lazy split so
// only the LCP candidate loads at high priority.

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const clientSrc = fs.readFileSync(path.join(ROOT, "Client.html"), "utf8").replace(/\r\n/g, "\n");
const utilsSrc = fs.readFileSync(path.join(ROOT, "scripts", "utils.html"), "utf8");
const stylesSrc = fs.readFileSync(path.join(ROOT, "Styles.html"), "utf8").replace(/\r\n/g, "\n");

function extractFunction(src, name) {
  const startIdx = src.indexOf("function " + name + "(");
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
  extractFunction(utilsSrc, "escapeHtml"),
  extractFunction(clientSrc, "normalizeImageUrl"),
  extractFunction(clientSrc, "homeThumbMap_"),
  extractFunction(clientSrc, "homeCoverImageUrl"),
  extractFunction(clientSrc, "homeCoverImgHtml_"),
  extractFunction(clientSrc, "loadSeriesMetaFromCache"),
  extractFunction(clientSrc, "persistSeriesMetaToCache"),
].join("\n\n");

const harness =
  "var _homeThumbMap_ = null;\n" +
  "var __libCache = null;\n" +
  "function readImagePickerLibraryCache() { return __libCache; }\n" +
  "function getDefaultImageUrl() { return 'data:default'; }\n" +
  "var SERIES_META_CACHE_KEY = 'test-series-meta';\n" +
  "var appState = {};\n" +
  "function applySeriesMetaToProjects() { appState.metaApplied = true; }\n" +
  "var localStorage = { _m: {}, getItem(k) { return (k in this._m) ? this._m[k] : null; }, setItem(k, v) { this._m[k] = String(v); } };\n" +
  code + "\n" +
  "return { normalizeImageUrl, homeThumbMap_, homeCoverImageUrl, homeCoverImgHtml_, loadSeriesMetaFromCache, persistSeriesMetaToCache, " +
  "appState, localStorage, setCache(c) { __libCache = c; _homeThumbMap_ = null; } };";

const api = new Function(harness)();

let passed = 0;
let failed = 0;

function log(name, ok, detail) {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "PASS" : "FAIL") + ": " + name + (detail && !ok ? " -- " + detail : ""));
}

console.log("== right-sized cover urls ==");

{
  log("drive thumbs are re-served at card width",
    api.homeCoverImageUrl("https://drive.google.com/thumbnail?id=abc123&sz=w1000") ===
      "https://drive.google.com/thumbnail?id=abc123&sz=w480");
  log("any oversized drive width is capped",
    api.homeCoverImageUrl("https://drive.google.com/file/d/abc/view") ===
      "https://drive.google.com/thumbnail?id=abc&sz=w480");
  log("non-drive urls pass through untouched",
    api.homeCoverImageUrl("https://example.com/cover.png") === "https://example.com/cover.png");
  log("empty urls stay empty", api.homeCoverImageUrl("") === "" && api.homeCoverImageUrl(null) === "");
}

{
  api.setCache({
    files: [
      { url: "https://x.supabase.co/storage/v1/object/public/project-images/originals/a1-cover.png",
        thumbnailUrl: "https://x.supabase.co/storage/v1/object/public/project-images/thumbnails/a1-cover-thumb.webp" },
      { url: "https://x.supabase.co/storage/v1/object/public/project-images/originals/b2.png",
        thumbnailUrl: "https://x.supabase.co/storage/v1/object/public/project-images/originals/b2.png" }
    ],
    lastLoadedAt: 1
  });
  log("supabase originals map to their library thumbnail",
    api.homeCoverImageUrl("https://x.supabase.co/storage/v1/object/public/project-images/originals/a1-cover.png") ===
      "https://x.supabase.co/storage/v1/object/public/project-images/thumbnails/a1-cover-thumb.webp");
  log("rows without a distinct thumbnail keep the original",
    api.homeCoverImageUrl("https://x.supabase.co/storage/v1/object/public/project-images/originals/b2.png") ===
      "https://x.supabase.co/storage/v1/object/public/project-images/originals/b2.png");
  log("unknown originals fall back to themselves (never a broken image)",
    api.homeCoverImageUrl("https://x.supabase.co/storage/v1/object/public/project-images/originals/zz.png") ===
      "https://x.supabase.co/storage/v1/object/public/project-images/originals/zz.png");
  log("an empty library cache is harmless",
    (api.setCache(null), api.homeCoverImageUrl("https://example.com/c.png") === "https://example.com/c.png"));
}

console.log("== eager/lazy split (the LCP candidate first) ==");

{
  api.setCache(null);
  const first = api.homeCoverImgHtml_("home-library-card-cover", "https://example.com/c.png", 0);
  const last = api.homeCoverImgHtml_("home-library-card-cover", "https://example.com/c.png", 12);
  log("first covers load eagerly at high priority",
    first.indexOf("fetchpriority='high'") !== -1 && first.indexOf("loading='lazy'") === -1);
  log("later covers load lazily",
    last.indexOf("loading='lazy'") !== -1 && last.indexOf("fetchpriority") === -1);
  log("the split sits at eight cards",
    api.homeCoverImgHtml_("x", "https://e.com/c.png", 7).indexOf("fetchpriority='high'") !== -1 &&
    api.homeCoverImgHtml_("x", "https://e.com/c.png", 8).indexOf("loading='lazy'") !== -1);
  log("covers decode async and carry intrinsic size",
    first.indexOf("decoding='async'") !== -1 && first.indexOf("width='400' height='600'") !== -1);
  log("cover class and escaped src survive",
    first.indexOf("class='home-library-card-cover'") !== -1 &&
    first.indexOf("src='https://example.com/c.png'") !== -1);
  log("missing cover falls back to the default image",
    api.homeCoverImgHtml_("home-continue-cover", "", 0).indexOf("src='data:default'") !== -1);
}

console.log("== series meta cache-first (covers start at boot) ==");

{
  log("series meta round-trips through the cache", (function () {
    api.persistSeriesMetaToCache({ 5: { id: 5, name: "The Passive Soul", seriesImageUrl: "https://x/c.png" } });
    if (!api.loadSeriesMetaFromCache()) return false;
    return api.appState.seriesMetaById[5].name === "The Passive Soul" && api.appState.metaApplied === true;
  })());
  log("empty cache reports miss", (function () {
    api.localStorage._m["test-series-meta"] = null;
    api.appState.seriesMetaById = {};
    return api.loadSeriesMetaFromCache() === false;
  })());
  log("corrupt cache is harmless", (function () {
    api.localStorage._m["test-series-meta"] = "{oops";
    return api.loadSeriesMetaFromCache() === false;
  })());
  log("empty byId reports miss", (function () {
    api.localStorage._m["test-series-meta"] = JSON.stringify({ byId: {} });
    return api.loadSeriesMetaFromCache() === false;
  })());
}

console.log("== integration pins ==");

log("both home card grids use the cover helper",
  clientSrc.indexOf('homeCoverImgHtml_("home-library-card-cover", cover, idx)') !== -1 &&
  clientSrc.indexOf('homeCoverImgHtml_("home-continue-cover", cover, idx)') !== -1);
log("cover urls are normalised before the size mapping",
  clientSrc.indexOf("function homeCoverImageUrl(url)") !== -1 &&
  clientSrc.indexOf("const u = normalizeImageUrl(url || \"\");") !== -1);
log("thumbnail map invalidates when the library changes",
  clientSrc.indexOf("_homeThumbMap_ = null; // cover thumbnail map must see new uploads") !== -1);
log("series grid passes the card index for the priority split",
  clientSrc.indexOf("grid.innerHTML = cards.map(function (s, idx) {") !== -1);
// Regression: width/height attributes are presentational hints - without
// `height: auto` the height hint beat aspect-ratio and stretched covers
// into a 240x600 box that object-fit:cover magnified into giant crops.
log("cover css neutralises the height attribute hint", (function () {
  const i = stylesSrc.indexOf(".home-library-card-cover {");
  if (i === -1) return false;
  return stylesSrc.substring(i, i + 140).indexOf("height: auto;") !== -1;
})());
log("cover attributes keep the 2:3 intrinsic ratio",
  /width='400' height='600'/.test(clientSrc) &&
  stylesSrc.indexOf("aspect-ratio: 2 / 3;") !== -1);
log("series meta hydrates from cache before the network",
  clientSrc.indexOf("if (loadSeriesMetaFromCache() && typeof renderHomeDashboard === \"function\") {") !== -1);
log("fresh series meta is cached after every load",
  clientSrc.indexOf("persistSeriesMetaToCache(byId);") !== -1);
log("home renders as soon as series meta arrives, not after the chain",
  clientSrc.indexOf("loadSeriesMeta().then(function () {\n" +
    "              // The series grid and its cover images (LCP) start here -") !== -1 &&
  clientSrc.indexOf("if (typeof renderHomeDashboard === \"function\") renderHomeDashboard();\n              return loadDocumentTypes();") !== -1);

console.log("\n" + passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
