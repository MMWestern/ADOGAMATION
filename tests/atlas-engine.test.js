"use strict";

// Atlas engine: the thin Leaflet surface - and the LIVE INTERACTION
// contract. Stock Leaflet 1.9.4 silently drops zoom input that arrives
// while a zoom animation is running ("the map doesn't update until the
// zoom ends") and the painted SVG was not compositor-promoted ("frozen
// until I release the mouse"). The engine shim retargets the running
// zoom transition instead of dropping requests, and promotes the
// transformed layers. Both contracts are pinned here.

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const engineSrc = fs.readFileSync(path.join(ROOT, "scripts", "atlas-engine.html"), "utf8").replace(/\r\n/g, "\n");

let passed = 0;
let failed = 0;

function log(name, ok, detail) {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "PASS" : "FAIL") + ": " + name + (detail && !ok ? " -- " + detail : ""));
}

// ---- evaluate the engine against a minimal L/document stub ----
// (only function BODIES may touch L/document, like the other suites)

function makeEnv() {
  const state = {
    timers: new Map(),
    cleared: [],
    classes: [],
    styles: [],
    events: [],
    moves: [],
    nextTimerId: 1
  };

  function fakeSetTimeout(fn, ms) {
    const id = state.nextTimerId++;
    state.timers.set(id, { fn: fn, ms: ms });
    return id;
  }
  function fakeClearTimeout(id) {
    state.cleared.push(id);
    state.timers.delete(id);
  }

  const documentStub = {
    head: {
      appendChild: function (el) { state.styles.push(el); }
    },
    createElement: function () {
      return { id: "", textContent: "" };
    },
    getElementById: function (id) {
      return state.styles.find(function (el) { return el.id === id; }) || null;
    }
  };

  const L = {
    Map: function () {},
    DomUtil: {
      addClass: function (el, name) {
        state.classes.push(["add", name]);
        el._classes[name] = true;
      },
      removeClass: function (el, name) {
        state.classes.push(["remove", name]);
        delete el._classes[name];
      }
    }
  };

  // Stock Leaflet methods the shim wraps: record calls, stand in for
  // the real behaviour.
  L.Map.prototype = {
    _zoom: 0,
    _animatingZoom: false,
    fire: function (type) { state.events.push(type); },
    _move: function (center, zoom) {
      this._zoom = zoom;
      state.moves.push(zoom);
    },
    _onZoomTransitionEnd: function () { state.events.push("transitionend"); },
    _tryAnimatedZoom: function () { return "stock-try"; },
    _resetView: function () { return "stock-reset"; }
  };

  const load = new Function(
    "L", "document", "setTimeout", "clearTimeout",
    engineSrc + "\nreturn { atlasEnableLiveInteraction_: atlasEnableLiveInteraction_ };"
  );
  const api = load(L, documentStub, fakeSetTimeout, fakeClearTimeout);

  function makeMap() {
    const map = Object.create(L.Map.prototype);
    map._mapPane = { style: {}, _classes: {} };
    return map;
  }

  return { state: state, L: L, api: api, makeMap: makeMap };
}

// 1. THE bug: a zoom request during a running animation must RETARGET
//    it - stock 1.9.4 returns "handled" and drops the request.
{
  const env = makeEnv();
  const map = env.makeMap();
  env.api.atlasEnableLiveInteraction_(map);
  map._animatingZoom = true;
  map._animateToZoom = 0;

  const handled = map._tryAnimatedZoom({ lat: 1 }, 2, {});
  log("zoom input arriving during an animation retargets it (stock 1.9.4 drops it)",
    handled === true && map._animateToZoom === 2 &&
    map._animatingZoom === true && env.state.moves[env.state.moves.length - 1] === 2,
    "handled=" + handled + " target=" + map._animateToZoom);
  log("a retarget keeps the running transition (does not restart the class/timer dance)",
    !env.state.classes.some(function (c) { return c[0] === "add"; }));
}

// 2. Truly instant requests still hard-stop and fall through to the
//    instant view path.
{
  const env = makeEnv();
  const map = env.makeMap();
  env.api.atlasEnableLiveInteraction_(map);
  map._animatingZoom = true;
  map._mapPane._classes["leaflet-zoom-anim"] = true;

  const handled = map._tryAnimatedZoom({ lat: 1 }, 2, { animate: false });
  log("an animate:false request during an animation hard-stops it and goes instant",
    handled === false && map._animatingZoom === false &&
    !map._mapPane._classes["leaflet-zoom-anim"]);
}

// 3. The transition-end timer must RESTART on every retarget, or the
//    first timer commits early and snaps the view mid-flight.
{
  const env = makeEnv();
  const map = env.makeMap();
  env.api.atlasEnableLiveInteraction_(map);

  map._animateZoom({ lat: 1 }, 1, true);
  const firstId = Array.from(env.state.timers.keys())[0];
  map._animateZoom({ lat: 1 }, 2, false);
  const secondId = Array.from(env.state.timers.keys())[0];
  map._animateZoom({ lat: 1 }, 3, false);
  log("the transition-end timer restarts on every retarget (no early-commit snap)",
    firstId !== secondId && env.state.timers.size === 1 &&
    env.state.cleared.indexOf(firstId) !== -1 &&
    env.state.cleared.indexOf(secondId) !== -1,
    "cleared=" + JSON.stringify(env.state.cleared) + " live=" + env.state.timers.size);
  log("every retarget re-aims the animate-to target the commit will land on",
    map._animateToZoom === 3 && map._zoom === 3 && env.state.moves.length === 3);
}

// 4. Instant view changes (reset / fitBounds during an animation) must
//    end the animation first, or its stale timer commits the OLD
//    target over the new view.
{
  const env = makeEnv();
  const map = env.makeMap();
  env.api.atlasEnableLiveInteraction_(map);
  map._animatingZoom = true;
  map._mapPane._classes["leaflet-zoom-anim"] = true;

  const result = map._resetView({ lat: 1 }, 5, false);
  log("an instant view change ends a running zoom animation first (no stale commit)",
    result === "stock-reset" && map._animatingZoom === false &&
    !map._mapPane._classes["leaflet-zoom-anim"] && env.state.timers.size === 0);
}

// 5. With no animation running, the stock Leaflet path is untouched.
{
  const env = makeEnv();
  const map = env.makeMap();
  env.api.atlasEnableLiveInteraction_(map);

  const handled = map._tryAnimatedZoom({ lat: 1 }, 2, {});
  log("with no animation running the request falls through to stock Leaflet",
    handled === "stock-try");
}

// 6. Compositor promotion: pan/zoom are pure transforms of the map pane
//    and the SVG renderer root - promote both so interaction paints
//    every frame instead of re-rasterizing the painted map.
log("transformed map layers are compositor-promoted (paint every frame while interacting)",
  /will-change: transform/.test(engineSrc) &&
  /\.leaflet-map-pane, \.leaflet-zoom-animated \{ will-change: transform; \}/.test(engineSrc) &&
  /map\._mapPane\.style\.willChange = "transform"/.test(engineSrc));

{
  const env = makeEnv();
  const first = env.makeMap();
  const second = env.makeMap();
  env.api.atlasEnableLiveInteraction_(first);
  env.api.atlasEnableLiveInteraction_(second);
  log("the promotion CSS is injected once and the pane is promoted per map",
    env.state.styles.length === 1 &&
    first._mapPane.style.willChange === "transform" &&
    second._mapPane.style.willChange === "transform");
}

// 7. The patches are pinned to the vendored Leaflet version - they
//    wrap private internals and must be re-verified on upgrade.
log("the live-interaction shim wraps the vendored Leaflet 1.9.4 internals explicitly",
  fs.existsSync(path.join(ROOT, "vendor", "leaflet-1.9.4", "leaflet.js")) &&
  /1\.9\.4/.test(engineSrc) &&
  /stockTryAnimatedZoom = proto\._tryAnimatedZoom/.test(engineSrc) &&
  /stockResetView = proto\._resetView/.test(engineSrc));

// 8. Every map the engine creates gets the shim (no map left frozen).
log("atlasCreateMap installs live interaction on every map it creates",
  /function atlasCreateMap[\s\S]*?atlasEnableLiveInteraction_\(map\);[\s\S]*?return map;/.test(engineSrc));

console.log("");
console.log(passed + " passed, " + failed + " failed");
if (failed) process.exit(1);
