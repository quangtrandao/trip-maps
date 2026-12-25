// Smoke tests for src/index.html, driven by headless Edge over the DevTools
// protocol. No npm dependencies: run `node scripts/smoke.mjs`.
//
// Requires Microsoft Edge (Chromium) and network access for the Leaflet CDN.
// Override the browser with TRIPMAPS_EDGE=/path/to/chrome-or-edge.
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, extname, join } from "node:path";
import { spawn } from "node:child_process";

const ROOT = resolve(import.meta.dirname, "..");
const SRC = resolve(ROOT, "src");
const EDGE_CANDIDATES = [
  process.env.TRIPMAPS_EDGE,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
].filter(Boolean);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
};

export const results = [];
export const assert = (cond, label) => {
  results.push({ ok: !!cond, label });
  console.log(`${cond ? "PASS" : "FAIL"} ${label}`);
  if (!cond) process.exitCode = 1;
};

function browserPath() {
  const found = EDGE_CANDIDATES.find((p) => existsSync(p));
  if (!found) throw new Error("No Edge/Chromium found. Set TRIPMAPS_EDGE.");
  return found;
}

async function startServer() {
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const rel = decodeURIComponent(url.pathname) === "/" ? "index.html" : decodeURIComponent(url.pathname).slice(1);
    const file = resolve(SRC, rel);
    if (!file.startsWith(SRC) || !existsSync(file)) {
      res.writeHead(404).end("not found");
      return;
    }
    const body = readFileSync(file);
    res.writeHead(200, { "content-type": TYPES[extname(file).toLowerCase()] || "application/octet-stream", "cache-control": "no-store" });
    res.end(body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { server, port: server.address().port };
}

async function withBrowser(fn) {
  const { server, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  const profile = mkdtempSync(join(tmpdir(), "tripmaps-edge-"));
  const debugPort = 9300 + Math.floor(Math.random() * 400);
  const child = spawn(browserPath(), [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    "--window-size=1280,900",
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`,
    "about:blank",
  ], { stdio: "ignore" });

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let ws;
  for (let i = 0; i < 80 && !ws; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
      const target = list.find((t) => t.type === "page");
      if (target) {
        ws = new WebSocket(target.webSocketDebuggerUrl);
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
      }
    } catch { /* browser not up yet */ }
    if (!ws) await sleep(250);
  }
  if (!ws) {
    child.kill();
    server.close();
    throw new Error("headless browser did not expose a DevTools target");
  }

  let seq = 0;
  const pending = new Map();
  const exceptions = [];
  const initScripts = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    } else if (msg.method === "Runtime.exceptionThrown") {
      const d = msg.params?.exceptionDetails;
      exceptions.push(d?.exception?.description || d?.text || "exception");
    }
  };
  const send = (method, params = {}) =>
    new Promise((res) => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params })); });

  await send("Page.enable");
  await send("Runtime.enable");

  const api = {
    base,
    exceptions,
    async navigate(path) {
      exceptions.length = 0;
      await send("Page.navigate", { url: `${base}${path}` });
      await this.waitFor("document.readyState === 'complete'", 15000);
    },
    async evalJs(expression) {
      const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (r.result?.exceptionDetails) throw new Error(`eval failed: ${expression}`);
      return r.result?.result?.value;
    },
    async click(selector) {
      return this.evalJs(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`);
    },
    async hover(selector) {
      return this.evalJs(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.dispatchEvent(new MouseEvent('mouseover', {bubbles:true})); return true; })()`);
    },
    async waitFor(expression, timeoutMs = 5000) {
      const started = Date.now();
      while (Date.now() - started < timeoutMs) {
        try {
          if (await this.evalJs(expression)) return true;
        } catch { /* page mid-navigation */ }
        await sleep(100);
      }
      return false;
    },
    async addInitScript(source) {
      const r = await send("Page.addScriptToEvaluateOnNewDocument", { source });
      initScripts.push(r.result.identifier);
    },
    async clearInitScripts() {
      while (initScripts.length) {
        const id = initScripts.pop();
        await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: id });
      }
    },
    async blockUrls(patterns) {
      await send("Network.enable");
      await send("Network.setBlockedURLs", { urls: patterns });
    },
    async unblockUrls() {
      await send("Network.setBlockedURLs", { urls: [] });
    },
    sleep,
  };

  try {
    await fn(api);
  } finally {
    try { ws.close(); } catch { /* already closed */ }
    child.kill();
    server.close();
  }
}

const count = (b, sel) => b.evalJs(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
const click = (b, sel, idx = 0) => b.evalJs(`(() => { const el = document.querySelectorAll(${JSON.stringify(sel)})[${idx}]; if (!el) return false; el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window })); return true; })()`);
const openMarker = async (b, idx = 0) => {
  await click(b, ".leaflet-marker-icon", idx);
  await b.waitFor("!!document.querySelector('.leaflet-popup .pop')", 4000);
};
const viText = (s) => s;

async function testMount(b) {
  await b.navigate("/?trip=china");
  assert(await b.waitFor("document.title === 'Guangzhou 2'", 8000), "china: title is Guangzhou 2");
  assert((await b.evalJs("document.getElementById('title').textContent")) === "Trip Maps", "header: app name is Trip Maps");
  assert((await b.evalJs("document.getElementById('sub').textContent")) === "Guangzhou 2 · 6 nights · 8–14 Apr 2027", "china: brand subline names the trip and travel window");
  assert((await b.evalJs("[...document.querySelectorAll('#journeys button')].map(x => x.textContent).join('|')")) === "China|Japan|Europe", "destinations: China, Japan, Europe tabs");
  assert((await b.evalJs("[...document.querySelectorAll('#panel-switch button')].map(x => x.textContent).join('|')")) === "Itinerary|Budget|About", "panels: Itinerary, Budget, About buttons");
  assert(await b.evalJs("document.getElementById('site-logo') === null && document.querySelectorAll('.logo-pill, .logo-pill img').length === 0"), "header: no institutional logo");
  assert((await b.evalJs("document.getElementById('total-pill').textContent")).includes("Total trip"), "header: budget pill is labelled with the all-in trip total");
  assert((await b.evalJs("document.getElementById('total-pill').textContent")).includes("Standard"), "china: budget pill names the active tier");
  assert((await b.evalJs("document.getElementById('total-pill').textContent")).includes("$3,316") && (await b.evalJs("document.getElementById('total-pill').textContent")).includes("Family of 3"), "china: budget pill shows the standard family total incl. airfare");
  assert(await b.evalJs("document.querySelectorAll('.vi').length === 0"), "language: English mode shows one language");
  assert((await count(b, ".leaflet-marker-icon .stop")) === 5, "china: 5 markers");
  assert((await count(b, ".leaflet-control-layers")) === 0, "map: floating layer switcher removed");
  const chinaLegend = await b.evalJs("document.querySelector('.legend')?.textContent || ''");
  assert((await count(b, ".legend .sw:not(.dashed)")) === 1, "china: legend has one solid base row");
  assert((await count(b, ".legend .leg-row")) === 4, "china: legend lists mandatory base, mandatory trip, optional and visa rows");
  assert(chinaLegend.includes("Mandatory base") && chinaLegend.includes("Optional day trip") && chinaLegend.includes("Optional + visa · Hong Kong"), "china: legend names status instead of transport type");
  assert(!chinaLegend.includes("High-speed rail") && !chinaLegend.includes("Metro") && !chinaLegend.includes("Cross-border"), "china: transport types are removed from the legend");
  assert((await count(b, ".leaflet-marker-icon .stop.base.mandatory")) === 1 && (await count(b, ".leaflet-marker-icon .stop.trip.mandatory")) === 1, "china: Guangzhou and Shenzhen are mandatory markers");
  assert((await count(b, ".leaflet-marker-icon .stop.trip.optional")) === 2 && (await count(b, ".leaflet-marker-icon .stop.trip.visa")) === 1, "china: two optional markers and one visa-required Hong Kong marker");

  await b.navigate("/?trip=japan");
  assert(await b.waitFor("document.title === 'Hokuriku 2'", 8000), "japan: title is Hokuriku 2");
  assert((await b.evalJs("document.getElementById('sub').textContent")) === "Hokuriku 2 · November 2027", "japan: brand subline shows dates");
  assert((await count(b, ".leaflet-marker-icon .stop")) === 9, "japan: 9 markers");
  assert((await count(b, ".legend .sw:not(.dashed)")) === 3, "japan: legend lists 3 transport families");

  await openMarker(b, 0);
  const popupReady = await b.waitFor(
    "[...document.querySelectorAll('.leaflet-popup img')].length > 0 && [...document.querySelectorAll('.leaflet-popup img')].every(i => i.complete && i.naturalWidth > 0)",
    12000,
  );
  assert(popupReady, "japan: Osaka popup photos decode");
  const popupText = await b.evalJs("document.querySelector('.leaflet-popup')?.textContent || ''");
  assert(popupText.includes("Candeo Hotel") && popupText.includes("Stay"), "japan: popup shows the hotel and stay section");
  assert(popupText.includes("See itinerary →") && popupText.includes("Budgeted (estimate)"), "japan: rich popup has itinerary button and budget badge");
  assert((await count(b, ".leaflet-popup .nv")) === 2, "popup: carousel has previous and next arrows");
  assert((await b.evalJs("document.querySelector('.leaflet-popup .ct')?.textContent")) === "1/5", "popup: carousel starts at photo 1 of 5");
  await click(b, ".leaflet-popup .nx");
  assert(await b.waitFor("document.querySelector('.leaflet-popup .ct')?.textContent === '2/5'", 4000), "popup: carousel next arrow advances the counter");
  assert((await b.evalJs("document.body.classList.contains('popup-open')")) === true, "popup: body tracks the open popup");
  assert(b.exceptions.length === 0, `no page exceptions on either journey (${b.exceptions.join(" | ")})`);

  await b.addInitScript("Storage.prototype.getItem = function(){ throw new Error('storage blocked') }; Storage.prototype.setItem = function(){ throw new Error('storage blocked') };");
  await b.navigate("/?trip=japan");
  assert(await b.waitFor("document.title === 'Hokuriku 2'", 8000), "blocked storage: japan still renders");
  assert((await count(b, ".leaflet-marker-icon .stop")) === 9, "blocked storage: all japan markers render");
  await b.clearInitScripts();
}

async function testLegs(b) {
  await b.navigate("/?trip=china");
  await b.sleep(1500);
  const chinaPaths = await count(b, "path.leaflet-interactive");
  assert(chinaPaths === 4, `china: 4 day-trip paths (got ${chinaPaths})`);
  const chinaStrokes = await b.evalJs("[...new Set([...document.querySelectorAll('path.leaflet-interactive')].map(p => p.getAttribute('stroke')))]");
  const chinaColours = ["#e8590c", "#2f9e44", "#c2255c"];
  assert(chinaStrokes.every((c) => chinaColours.includes(c)), `china: every path uses a status colour (${chinaStrokes.join(",")})`);
  assert(chinaStrokes.includes("#e8590c") && chinaStrokes.includes("#2f9e44") && chinaStrokes.includes("#c2255c"), "china: mandatory, optional and visa routes have distinct colours");

  await b.navigate("/?trip=japan");
  await b.sleep(1500);
  const japanPaths = await count(b, "path.leaflet-interactive");
  assert(japanPaths === 8, `japan: 4 main legs + 4 day trips (got ${japanPaths})`);
  const dashed = await b.evalJs("[...document.querySelectorAll('path.leaflet-interactive')].filter(p => p.getAttribute('stroke-dasharray')).length");
  assert(dashed === 4, `japan: 4 dashed day-trip paths (got ${dashed})`);
  const japanStrokes = await b.evalJs("[...new Set([...document.querySelectorAll('path.leaflet-interactive')].map(p => p.getAttribute('stroke')))]");
  const japanColours = ["#d6336c", "#7048e8", "#1c7ed6", "#2f9e44", "#e8590c"];
  assert(japanStrokes.every((c) => japanColours.includes(c)), `japan: every path uses a journey colour (${japanStrokes.join(",")})`);

  await b.evalJs("document.querySelector('path.leaflet-interactive').dispatchEvent(new MouseEvent('mouseover',{bubbles:true}))");
  const tipReady = await b.waitFor("!!document.querySelector('.leaflet-tooltip.leg')", 5000);
  assert(tipReady, "leg tooltip opens on hover");
  const tipText = await b.evalJs("document.querySelector('.leaflet-tooltip.leg').textContent");
  assert(tipText.includes("Click for details and pictures"), "leg tooltip invites the popup");
  const tipPic = await b.evalJs("document.querySelector('.leaflet-tooltip.leg img.tt')?.getAttribute('src') || ''");
  assert(tipPic.endsWith("img/gero-onsen-1.jpg"), `leg tooltip shows the destination photo (got ${tipPic})`);

  await click(b, "path.leaflet-interactive", 0);
  assert(await b.waitFor("!!document.querySelector('.leaflet-popup .pop[data-kind=\"leg\"]')", 5000), "clicking a leg opens its rich card");
  const legPopup = await b.evalJs("document.querySelector('.leaflet-popup .pop[data-kind=\"leg\"]')?.textContent || ''");
  assert(legPopup.includes("Osaka → Gero Onsen") && legPopup.includes("Google Maps"), "leg card shows the route and Google Maps link");
  assert(b.exceptions.length === 0, `no page exceptions while drawing legs (${b.exceptions.join(" | ")})`);
}

async function testPanels(b) {
  await b.navigate("/?trip=japan");
  await b.sleep(1200);
  await click(b, "#view-itin");
  assert(await b.waitFor("document.getElementById('panel').classList.contains('open')", 4000), "itinerary: panel opens");
  assert((await b.evalJs("document.getElementById('panel-title').textContent")) === "Itinerary", "itinerary: panel title");
  assert((await b.evalJs("document.getElementById('panel-kicker').textContent")) === "Hokuriku 2 · 12 nights", "itinerary: kicker names trip and nights");
  assert((await count(b, "#panel-body .day-card")) === 9, "itinerary: one card per base and day trip");
  assert((await count(b, "#panel-body .day-card.base")) === 5, "itinerary: 5 base cards");
  assert((await count(b, "#panel-body .day-card.trip")) === 4, "itinerary: 4 green day-trip cards");
  const itinText = await b.evalJs("document.getElementById('panel-body').textContent");
  assert(itinText.includes("Kyoto") && itinText.includes("Candeo Hotel"), "itinerary: cards carry activities and hotels");
  assert((await b.evalJs("document.getElementById('view-itin').getAttribute('aria-pressed')")) === "true", "itinerary: active button pressed");

  await click(b, "#panel-body .day-card.base .day-btn", 0);
  assert(await b.waitFor("!document.getElementById('panel').classList.contains('open')", 4000), "itinerary: Show on map closes the panel");
  assert(await b.waitFor("!!document.querySelector('.leaflet-popup .pop[data-key=\"Osaka\"]')", 5000), "itinerary: Show on map opens the Osaka popup");
  assert((await b.evalJs("document.querySelector('.leaflet-popup').textContent")).includes("Candeo Hotel"), "itinerary: focused popup is Osaka");

  await click(b, ".leaflet-popup .see-day");
  assert(await b.waitFor("document.getElementById('panel').classList.contains('open')", 4000), "popup: See itinerary reopens the itinerary panel");
  assert(await b.waitFor("!!document.querySelector('.day-card[data-stop=\"Osaka\"]')", 3000), "popup: itinerary panel has the Osaka card");
  assert((await b.evalJs("document.querySelector('.day-card[data-stop=\"Osaka\"]').classList.contains('flash')")) === true, "popup: Osaka card flashes after the jump");

  await click(b, "#view-budget");
  assert(await b.waitFor("document.getElementById('panel-title').textContent === 'Budget'", 4000), "budget: panel opens from the view switch");
  assert((await b.evalJs("document.querySelector('.budget-total')?.textContent")) === "$2,634", "budget: Japan on-ground total in USD");
  assert((await b.evalJs("document.getElementById('panel-kicker').textContent")) === "per person · USD", "budget: kicker names currency");
  assert((await count(b, ".budget-mini .mini-card")) === 2, "budget: accommodation and transport mini cards");
  assert((await count(b, ".budget-day-table tbody tr")) === 9, "budget: by-stop table has one row per place");
  const miniText = await b.evalJs("document.querySelector('.budget-mini').textContent");
  assert(miniText.includes("$1,305") && miniText.includes("$198"), "budget: stay and transport estimates are separate");
  assert((await b.evalJs("document.querySelector('.budget-hero').textContent")).includes("listed separately"), "budget: hero explains what is excluded");

  await click(b, "#view-about");
  assert(await b.waitFor("document.getElementById('panel-title').textContent === 'About this trip'", 4000), "about: panel opens from the view switch");
  assert((await count(b, ".about-fact")) === 4, "about: four facts");
  assert((await count(b, ".about-car .trk img")) === 6, "about: hero carousel has six photos");
  assert(await b.waitFor("[...document.querySelectorAll('.about-car .trk img')].every(i => i.complete && i.naturalWidth > 0)", 12000), "about: carousel photos decode");
  assert((await count(b, ".timeline li")) === 5, "about: route timeline lists every base");
  assert((await b.evalJs("document.getElementById('panel-body').textContent")).includes("How to read the map"), "about: explains the map");
  await click(b, ".about-car .nx");
  assert(await b.waitFor("document.querySelector('.about-car .ct')?.textContent === '2/6'", 4000), "about: carousel next arrow advances");
  await click(b, "#panel-close");
  assert(await b.waitFor("!document.getElementById('panel').classList.contains('open')", 4000), "panel: close button closes it");
  assert((await b.evalJs("document.getElementById('view-about').getAttribute('aria-pressed')")) === "false", "panel: pressed state clears on close");
  assert(b.exceptions.length === 0, `no page exceptions in panel checks (${b.exceptions.join(" | ")})`);
}

async function testToggle(b) {
  await b.navigate("/?trip=japan");
  await b.sleep(1000);
  assert((await count(b, "#journeys button")) === 3, "toggle: one button per journey");
  assert(await click(b, "#journeys button[data-journey='china']", 0), "toggle: china button exists");
  assert(await b.waitFor("document.title === 'Guangzhou 2'", 8000), "toggle: clicking china switches the map");
  assert((await b.evalJs("location.search")) === "?trip=china", "toggle: url mirrors the journey");
  assert((await count(b, ".leaflet-marker-icon .stop")) === 5, "toggle: china markers after switch");
  assert((await b.evalJs("document.getElementById('total-pill').textContent")).includes("$3,316"), "toggle: budget pill follows the journey");

  for (const id of ["japan", "china", "japan"]) {
    await b.evalJs(`document.querySelector("#journeys button[data-journey='${id}']").click()`);
    await b.sleep(400);
  }
  assert((await count(b, ".leaflet-marker-icon .stop")) === 9, "toggle: japan markers after repeated switching");
  assert((await count(b, ".legend")) === 1, "toggle: one legend");
  assert((await b.evalJs("localStorage.getItem('tripmap_journey')")) === "japan", "toggle: last choice stored");

  await b.navigate("/?trip=china");
  assert(await b.waitFor("document.title === 'Guangzhou 2'", 8000), "url wins over stored journey");

  await b.navigate("/");
  await b.evalJs("localStorage.clear()");
  await b.navigate("/?trip=nope");
  assert(await b.waitFor("document.title === 'Hokuriku 2'", 8000), "unknown trip falls back to japan");
  assert((await b.evalJs("location.search")) === "?trip=japan", "unknown trip is replaced in the url");

  await b.navigate("/?trip=china");
  await b.navigate("/");
  assert(await b.waitFor("document.title === 'Guangzhou 2'", 8000), "no query string uses the stored journey");

  await b.addInitScript("const f = window.fetch; window.fetch = (...a) => new Promise(r => setTimeout(() => r(f(...a)), 3000));");
  await b.navigate("/?trip=japan");
  await b.sleep(500);
  await b.evalJs("document.querySelector(\"#journeys button[data-journey='china']\").click()");
  await b.sleep(4000);
  const pathsAfter = await count(b, "path.leaflet-interactive");
  const strokesAfter = await b.evalJs("[...new Set([...document.querySelectorAll('path.leaflet-interactive')].map(p => p.getAttribute('stroke')))]");
  assert(pathsAfter === 4 && strokesAfter.every((c) => ["#e8590c", "#2f9e44", "#c2255c"].includes(c)), `switch during slow route lookups keeps china's lines (paths ${pathsAfter}, colours ${strokesAfter.join(",")})`);
  await b.clearInitScripts();

  await b.navigate("/?trip=italy");
  await b.sleep(1200);
  await click(b, "#view-budget");
  assert(await b.waitFor("document.querySelector('.budget-total')?.textContent === '$4,928'", 4000), "toggle: Italy budget opens");
  await click(b, "#journeys button[data-journey='china']");
  assert(await b.waitFor("document.title === 'Guangzhou 2'", 8000), "toggle with panel open: switches journey");
  assert((await b.evalJs("document.getElementById('panel').classList.contains('open')")) === true, "toggle with panel open: keeps panel open");
  assert(await b.waitFor("document.querySelector('.budget-total')?.textContent === '$3,316'", 4000), "toggle with panel open: refreshes budget for China");
  assert((await b.evalJs("document.querySelector('.day-card, .budget-day-table tbody')?.textContent || ''")).length > 0, "toggle with panel open: content is re-rendered");
  assert(b.exceptions.length === 0, `no page exceptions while toggling (${b.exceptions.join(" | ")})`);
}

async function testChina(b) {
  const resetChina = () => b.evalJs(`(() => {
    for (const k of ['tripmap_tier:china','tripmap_optional:china:budget','tripmap_optional:china:standard','tripmap_optional:china:premium']) localStorage.removeItem(k);
  })()`);
  const optState = async () => JSON.parse(await b.evalJs("JSON.stringify(Object.fromEntries([...document.querySelectorAll('input[data-opt]')].map(i => [i.dataset.opt, i.checked])))"));

  await b.navigate("/?trip=china");
  await resetChina();
  await b.navigate("/?trip=china");
  assert(await b.waitFor("document.title === 'Guangzhou 2'", 8000), "china deep dive: mounted");

  // Guangzhou popup: 10 photos, hotel, food with average budgets and photos, activities.
  await openMarker(b, 0);
  const gzPop = await b.evalJs("document.querySelector('.leaflet-popup .pop')?.textContent || ''");
  const gzPhotos = await count(b, ".leaflet-popup .trk img");
  assert(gzPhotos === 10, `china: Guangzhou has 10 photos in the pool (got ${gzPhotos})`);
  assert((await b.evalJs("document.querySelector('.leaflet-popup .ct')?.textContent")) === "1/10", "china: Guangzhou carousel starts at 1/10");
  assert(await b.waitFor("[...document.querySelectorAll('.leaflet-popup .trk img')].every(i => i.complete && i.naturalWidth > 0)", 12000), "china: all 10 Guangzhou photos decode");
  assert(gzPop.includes("Mandatory") && gzPop.includes("Atour Hotel"), "china: Guangzhou popup marks it mandatory and names Atour");
  assert(gzPop.includes("Executive") && gzPop.includes("avg $18 / person"), "china: Guangzhou popup shows the tier room and Dao Tao Ju average budget");
  assert((await count(b, ".leaflet-popup .food-item")) === 3, "china: Guangzhou lists 3 delicacy and restaurant suggestions");
  assert((await count(b, ".leaflet-popup .food-item img")) === 3, "china: every Guangzhou delicacy has a picture");
  assert(gzPop.includes("Dao Tao Ju") && gzPop.includes("Yin Ji Chang Fen") && gzPop.includes("Bing Sheng"), "china: Guangzhou names all three restaurants");
  assert((await count(b, ".leaflet-popup .act-item")) === 9, "china: Guangzhou lists activity options");
  assert(gzPop.includes("Mall") && gzPop.includes("Technology") && gzPop.includes("Excursion"), "china: activities cover mall, technology and excursion categories");
  await click(b, ".leaflet-popup .nx");
  assert(await b.waitFor("document.querySelector('.leaflet-popup .ct')?.textContent === '2/10'", 4000), "china: Guangzhou carousel advances to 2/10");
  await click(b, ".leaflet-popup-close-button");
  assert(await b.waitFor("!document.querySelector('.leaflet-popup')", 4000), "china: Guangzhou popup closes");

  // Hong Kong: optional, visa note, rose marker, no transport type.
  await click(b, '.leaflet-marker-icon[title="Hong Kong"]');
  assert(await b.waitFor("!!document.querySelector('.leaflet-popup .pop[data-key=\"Hong Kong\"]')", 5000), "china: Hong Kong popup opens");
  const hkPop = await b.evalJs("document.querySelector('.leaflet-popup .pop')?.textContent || ''");
  assert(hkPop.includes("Optional · visa required"), "china: Hong Kong popup is marked optional with visa required");
  assert(hkPop.includes("HK$330") && hkPop.includes("about 4 weeks"), "china: Hong Kong popup explains the visa fee and lead time");
  assert(hkPop.includes("$189") && hkPop.includes("HK$330 visa"), "china: Hong Kong stop budget includes the visa fee at the standard tier");
  assert((await count(b, ".leaflet-popup .pop-sec.visa-note")) === 1, "china: Hong Kong has a dedicated visa note");
  assert((await count(b, ".leaflet-popup .food-item")) === 5 && (await count(b, ".leaflet-popup .act-item")) === 9, "china: Hong Kong lists 5 restaurants and 9 activities");
  assert(hkPop.includes("Australian Dairy Company") && hkPop.includes("Lan Fong Yuen") && hkPop.includes("Kam's Roast Goose"), "china: Hong Kong names its restaurant suggestions");
  assert(hkPop.includes("Hong Kong Disneyland") && hkPop.includes("Ocean Park") && hkPop.includes("HK$"), "china: Hong Kong activities show family options and prices");
  assert(!/High-speed|Cross-border HSR|Type/i.test(hkPop), "china: Hong Kong popup omits transport type");
  await click(b, ".leaflet-popup-close-button");
  assert(await b.waitFor("!document.querySelector('.leaflet-popup')", 4000), "china: Hong Kong popup closes");

  // Leg tooltip and card no longer show a transport type.
  await b.evalJs("document.querySelector('path.leaflet-interactive').dispatchEvent(new MouseEvent('mouseover',{bubbles:true}))");
  assert(await b.waitFor("!!document.querySelector('.leaflet-tooltip.leg')", 4000), "china: leg tooltip opens");
  const legTip = await b.evalJs("document.querySelector('.leaflet-tooltip.leg')?.textContent || ''");
  assert(legTip.includes("Guangzhou → Foshan & Shunde") && legTip.includes("each way"), "china: leg tooltip shows route, time and cost");
  assert(!legTip.includes("Metro") && !legTip.includes("High-speed"), "china: leg tooltip omits transport type");
  await click(b, "path.leaflet-interactive", 0);
  assert(await b.waitFor("!!document.querySelector('.leaflet-popup .pop[data-kind=\"leg\"]')", 4000), "china: leg popup opens");
  const legPop = await b.evalJs("document.querySelector('.leaflet-popup .pop[data-kind=\"leg\"]')?.textContent || ''");
  assert(legPop.includes("Guangzhou → Foshan & Shunde") && legPop.includes("each way") && legPop.includes("return (estimate)"), "china: leg popup shows route, time and cost");
  assert(!legPop.includes("Type") && !legPop.includes("Metro"), "china: leg popup has no transport type row");
  await click(b, ".leaflet-popup-close-button");
  assert(await b.waitFor("!document.querySelector('.leaflet-popup')", 4000), "china: leg popup closes");

  // Itinerary: mandatory first, optional group, food/activities on every card.
  await click(b, "#view-itin");
  assert(await b.waitFor("document.getElementById('panel-title').textContent === 'Itinerary'", 4000), "china: itinerary panel opens");
  assert((await count(b, "#panel-body .day-card")) === 5, "china: itinerary has 5 cards");
  assert((await count(b, "#panel-body .day-card.base.mandatory")) === 1 && (await count(b, "#panel-body .day-card.trip.mandatory")) === 1, "china: itinerary marks Guangzhou and Shenzhen as mandatory");
  assert((await count(b, "#panel-body .day-card.trip.optional")) === 2 && (await count(b, "#panel-body .day-card.trip.visa")) === 1, "china: itinerary marks three optional trips and Hong Kong as visa");
  const itin = await b.evalJs("document.getElementById('panel-body').textContent");
  assert(itin.includes("Optional day trips") && itin.includes("Standard") && itin.includes("Atour Hotel"), "china: itinerary explains optional trips, tier and Atour stay");
  assert(itin.includes("Dao Tao Ju") && itin.includes("Huaqiangbei electronics market") && itin.includes("Baker & Spice"), "china: itinerary cards carry food and activity suggestions");
  assert((await count(b, '#panel-body .day-card[data-stop="Hong Kong"] .food-item')) === 5 && (await count(b, '#panel-body .day-card[data-stop="Hong Kong"] .act-item')) === 9, "china: Hong Kong itinerary card carries its restaurants and activities");
  assert((await b.evalJs("document.querySelector('#panel-body .day-card[data-stop=\"Hong Kong\"]')?.textContent || ''")).includes("Optional day trip · visa required"), "china: Hong Kong itinerary card says optional and visa required");
  assert((await b.evalJs("document.querySelector('#panel-body .day-card[data-stop=\"Shenzhen\"] .day-num')?.textContent || ''")).includes("Mandatory day trip"), "china: Shenzhen itinerary card says mandatory day trip");
  await click(b, "#panel-close");

  // Budget tiers and optional toggles.
  await click(b, "#view-budget");
  assert(await b.waitFor("document.getElementById('panel-title').textContent === 'Budget'", 4000), "china: budget panel opens");
  assert((await count(b, ".tier-btn")) === 3, "china budget: three tier buttons");
  assert((await b.evalJs("document.querySelector('.tier-btn[data-tier=\"standard\"]').getAttribute('aria-pressed')")) === "true", "china budget: standard tier is selected by default");
  assert(await b.waitFor("document.querySelector('.budget-total')?.textContent === '$3,316'", 4000), "china budget: standard family total is $3,316");
  assert((await b.evalJs("document.getElementById('panel-kicker').textContent")) === "Standard tier · 2 adults + 1 infant · USD", "china budget: kicker names the tier and party");
  const contextStd = await b.evalJs("document.querySelector('.trip-context').textContent");
  assert(contextStd.includes("2 adults + 1 infant (1 year)") && contextStd.includes("Hanoi (HAN) ↔ Guangzhou (CAN)") && contextStd.includes("8–14 Apr 2027"), "china budget: context shows party, route and travel window");
  const heroStd = await b.evalJs("document.querySelector('.budget-hero').textContent");
  assert(heroStd.includes("Total trip · Standard · 2 adults + 1 infant") && heroStd.includes("$3,316") && heroStd.includes("Hanoi ↔ Guangzhou airfare"), "china budget: hero explains the all-in family estimate incl. airfare");
  const miniStd = await b.evalJs("document.querySelector('.budget-mini').textContent");
  assert((await count(b, ".budget-mini .mini-card")) === 6 && miniStd.includes("$755") && miniStd.includes("$458") && miniStd.includes("$1,917") && miniStd.includes("$82") && miniStd.includes("$104") && miniStd.includes("$0"), "china budget: standard breakdown shows airfare, Atour, on-ground, infant extras, travel and visa");
  const airRowStd = await b.evalJs("document.querySelector('.budget-day-table tr.air-row')?.textContent || ''");
  assert(airRowStd.includes("Airfare · Hanoi (HAN) ↔ Guangzhou (CAN)") && airRowStd.includes("8–14 Apr 2027") && airRowStd.includes("2 adults + lap infant") && airRowStd.includes("Economy flexible") && airRowStd.includes("$755"), "china budget: table itemises the Hanoi–Guangzhou airfare for 2 adults + lap infant");
  assert((await b.evalJs("document.querySelector('.tier-brief').textContent")).includes("Executive king or twin room"), "china budget: tier brief names the Atour room");
  let st = await optState();
  assert(st["Foshan & Shunde"] === true && st["Zhaoqing"] === true && st["Hong Kong"] === false, "china budget: standard suggests Shunde and Zhaoqing, leaves Hong Kong off");
  const optStd = await b.evalJs("document.querySelector('.opt-list').textContent");
  assert(optStd.includes("$139") && optStd.includes("$173") && optStd.includes("$622"), "china budget: optional prices are all-in add-ons for the family");
  assert(optStd.includes("$622") && optStd.includes("HK$330 each"), "china budget: Hong Kong add-on includes on-ground, return travel and 3 visas");
  assert((await count(b, ".budget-day-table tbody tr.excluded")) === 1, "china budget: Hong Kong is excluded from the standard plan");
  const exRow = await b.evalJs("document.querySelector('.budget-day-table tbody tr.excluded')?.textContent || ''");
  assert(exRow.includes("Not included") && exRow.includes("$622") && exRow.includes("return travel + visas for 3"), "china budget: excluded row is labelled with its all-in family add-on cost");
  const notesStd = await b.evalJs("document.querySelector('.budget-notes').textContent");
  assert(notesStd.includes("Hung Kings") && notesStd.includes("Canton Fair Phase 1") && notesStd.includes("16–18 Apr") && notesStd.includes("14 Apr") && notesStd.includes("6–12 May 2027"), "china budget: notes explain the Hung Kings / Canton Fair clash and the alternative window");
  assert(notesStd.includes("under 6 rides free") && notesStd.includes("CN¥80/day × 7 days"), "china budget: notes explain infant rail and supply assumptions");

  // Budget tier.
  await click(b, ".tier-btn[data-tier='budget']");
  assert(await b.waitFor("document.querySelector('.budget-total')?.textContent === '$2,106'", 4000), "china budget: budget family total is $2,106");
  assert(await b.waitFor("document.getElementById('total-pill').textContent.includes('$2,106')", 3000), "china budget: header pill follows the budget tier");
  assert((await b.evalJs("document.getElementById('panel-kicker').textContent")) === "Budget tier · 2 adults + 1 infant · USD", "china budget: kicker follows the budget tier");
  const miniBudget = await b.evalJs("document.querySelector('.budget-mini').textContent");
  assert(miniBudget.includes("$632") && miniBudget.includes("$370") && miniBudget.includes("$1,004") && miniBudget.includes("$51") && miniBudget.includes("$49") && miniBudget.includes("$0"), "china budget: budget breakdown shows economy-saver airfare and reduced family costs");
  st = await optState();
  assert(st["Foshan & Shunde"] === true && st["Zhaoqing"] === false && st["Hong Kong"] === false, "china budget: budget tier suggests only Shunde and skips Hong Kong");
  const optBudget = await b.evalJs("document.querySelector('.opt-list').textContent");
  assert(optBudget.includes("$81") && optBudget.includes("$106") && optBudget.includes("$429"), "china budget: budget-tier optional prices match the family add-on totals");
  assert((await b.evalJs("document.querySelector('.budget-hero').textContent")).includes("Total trip · Budget") && (await b.evalJs("document.querySelector('.budget-hero').textContent")).includes("the tier hotel"), "china budget: budget hero keeps the all-in tier-hotel wording");
  assert((await count(b, ".budget-day-table tbody tr.excluded")) === 2, "china budget: two optional trips are excluded at budget tier");
  await click(b, 'input[data-opt="Zhaoqing"]');
  assert(await b.waitFor("document.querySelector('.budget-total')?.textContent === '$2,211'", 4000), "china budget: adding Zhaoqing at budget tier recalculates to $2,211");
  assert(await b.waitFor("document.getElementById('total-pill').textContent.includes('$2,211')", 3000), "china budget: header pill recalculates when an optional trip is added");
  assert((await optState())["Zhaoqing"] === true, "china budget: Zhaoqing checkbox stays checked after re-render");
  await click(b, 'input[data-opt="Zhaoqing"]');
  assert(await b.waitFor("document.querySelector('.budget-total')?.textContent === '$2,106'", 4000), "china budget: removing Zhaoqing returns to $2,106");

  // Standard + Hong Kong add-on.
  await click(b, ".tier-btn[data-tier='standard']");
  assert(await b.waitFor("document.querySelector('.budget-total')?.textContent === '$3,316'", 4000), "china budget: switching back to standard gives $3,316");
  await click(b, 'input[data-opt="Hong Kong"]');
  assert(await b.waitFor("document.querySelector('.budget-total')?.textContent === '$3,938'", 4000), "china budget: adding Hong Kong at standard tier recalculates to $3,938");
  assert(await b.waitFor("document.getElementById('total-pill').textContent.includes('$3,938')", 3000), "china budget: header pill includes the Hong Kong add-on");
  assert((await count(b, ".budget-day-table tbody tr.excluded")) === 0, "china budget: Hong Kong row joins the plan when added");
  assert((await optState())["Hong Kong"] === true, "china budget: Hong Kong checkbox stays checked");

  // Premium tier: Four Seasons + restaurant top-up.
  await click(b, ".tier-btn[data-tier='premium']");
  assert(await b.waitFor("document.querySelector('.budget-total')?.textContent === '$10,038'", 4000), "china budget: premium family total is $10,038");
  assert((await b.evalJs("document.getElementById('panel-kicker').textContent")) === "Premium tier · 2 adults + 1 infant · USD", "china budget: kicker follows the premium tier");
  st = await optState();
  assert(st["Foshan & Shunde"] === true && st["Zhaoqing"] === true && st["Hong Kong"] === true, "china budget: premium recommends all three optional trips");
  const briefPrem = await b.evalJs("document.querySelector('.tier-brief').textContent");
  assert(briefPrem.includes("Four Seasons Hotel Guangzhou") && briefPrem.includes("Pearl River-View Room") && briefPrem.includes("CN¥500"), "china budget: premium brief names Four Seasons, the river-view room and the restaurant top-up");
  const miniPrem = await b.evalJs("document.querySelector('.budget-mini').textContent");
  assert((await count(b, ".budget-mini .mini-card")) === 7 && (await count(b, ".budget-mini .mini-card.visa")) === 1 && miniPrem.includes("Four Seasons · 1 room") && miniPrem.includes("$2,818") && miniPrem.includes("$1,572") && miniPrem.includes("$3,781") && miniPrem.includes("Restaurant top-up (2 adults, 7 days)") && miniPrem.includes("$1,027") && miniPrem.includes("$123") && miniPrem.includes("$590") && miniPrem.includes("$127"), "china budget: premium breakdown shows Four Seasons, restaurant top-up, business airfare, on-ground, infant extras, travel and 3 visas");
  const rowBasePrem = await b.evalJs("document.querySelector('.budget-day-table tbody tr')?.textContent || ''");
  assert(rowBasePrem.includes("Four Seasons Hotel Guangzhou") && rowBasePrem.includes("premium restaurant top-up") && rowBasePrem.includes("$6,493"), "china budget: base row uses Four Seasons and includes the restaurant top-up");
  const notesPrem = await b.evalJs("document.querySelector('.budget-notes').textContent");
  assert(notesPrem.includes("Four Seasons Hotel Guangzhou") && notesPrem.includes("CN¥500 per adult per day") && notesPrem.includes("CN¥7,000 for 2 adults over 7 days") && notesPrem.includes("Atour on Budget/Standard"), "china budget: premium notes explain Four Seasons and the CN¥7,000 restaurant top-up");
  assert((await b.evalJs("document.querySelector('.budget-day-table tfoot').textContent")).includes("$10,038"), "china budget: table total matches the premium total");
  assert((await b.evalJs("document.getElementById('total-pill').textContent")).includes("$10,038"), "china budget: header pill follows the premium tier");

  // Itinerary and About follow the premium hotel.
  await click(b, "#panel-close");
  await click(b, "#view-itin");
  assert(await b.waitFor("document.getElementById('panel-title').textContent === 'Itinerary'", 4000), "china itinerary: reopens after changing tier");
  assert((await count(b, '#panel-body .day-card[data-stop="Guangzhou"] .food-item.fit')) === 2 && (await count(b, '#panel-body .day-card[data-stop="Guangzhou"] .act-item.fit')) === 7, "china itinerary: Guangzhou suggestions follow the premium tier");
  const gzCardPrem = await b.evalJs("document.querySelector('#panel-body .day-card[data-stop=\"Guangzhou\"]')?.textContent || ''");
  assert(gzCardPrem.includes("For Premium") && gzCardPrem.includes("$1,262") && gzCardPrem.includes("Four Seasons Hotel Guangzhou") && gzCardPrem.includes("Pearl River-View Room") && gzCardPrem.includes("$2,818"), "china itinerary: premium shows Four Seasons, river-view room, room cost and per-adult on-ground cost");
  await click(b, "#panel-close");
  await click(b, "#view-about");
  await b.sleep(400);
  const aboutPrem = await b.evalJs("document.getElementById('panel-body').textContent");
  assert(aboutPrem.includes("Four Seasons Hotel Guangzhou is the Premium base") && aboutPrem.includes("CN¥500 per adult per day") && (await b.evalJs("document.querySelector('.timeline li')?.textContent || ''")).includes("Four Seasons Hotel Guangzhou"), "china about: premium shows the Four Seasons note and timeline hotel");
  await click(b, "#panel-close");
  await click(b, "#view-budget");
  assert(await b.waitFor("document.querySelector('.budget-total')?.textContent === '$10,038'", 4000), "china budget: premium stays selected after visiting the itinerary and about");

  // Back to standard without Hong Kong, then VI.
  await click(b, ".tier-btn[data-tier='standard']");
  assert(await b.waitFor("document.querySelector('.budget-total')?.textContent === '$3,938'", 4000), "china budget: standard tier remembers the Hong Kong add-on");
  await click(b, 'input[data-opt="Hong Kong"]');
  assert(await b.waitFor("document.querySelector('.budget-total')?.textContent === '$3,316'", 4000), "china budget: removing Hong Kong returns to $3,316");
  await click(b, "#lang-vi");
  assert(await b.waitFor("document.documentElement.lang === 'vi' && document.querySelector('.budget-total')?.textContent === '87.208.980 ₫'", 5000), "china budget: Vietnamese shows the standard family total in VND");
  assert((await b.evalJs("document.getElementById('panel-kicker').textContent")) === "Gói Tiêu chuẩn · 2 người lớn + 1 bé · VND", "china budget: Vietnamese kicker names the tier and party");
  assert((await b.evalJs("document.getElementById('total-pill').textContent")).includes("87.208.980 ₫"), "china budget: Vietnamese header pill shows VND");
  const viBody = await b.evalJs("document.getElementById('panel-body').textContent");
  assert(viBody.includes("Chuyến đi trong ngày tùy chọn") && viBody.includes("Vé máy bay") && viBody.includes("Hà Nội (HAN) ↔ Quảng Châu (CAN)") && viBody.includes("Giỗ Tổ Hùng Vương"), "china budget: Vietnamese translates optional block, airfare row and fair-avoidance note");
  st = await optState();
  assert(st["Foshan & Shunde"] === true && st["Zhaoqing"] === true && st["Hong Kong"] === false, "china budget: optional choices survive the language switch");
  await click(b, "#lang-en");
  assert(await b.waitFor("document.documentElement.lang === 'en' && document.querySelector('.budget-total')?.textContent === '$3,316'", 5000), "china budget: switching back to English restores the USD total");
  await click(b, "#panel-close");

  // About: appeal, high-speed rail, 10-photo carousel.
  await click(b, "#view-about");
  assert(await b.waitFor("document.getElementById('panel-title').textContent === 'About this trip'", 4000), "china about: panel opens");
  assert((await count(b, ".about-car .trk img")) === 10, "china about: gallery uses 10 photos");
  assert(await b.waitFor("[...document.querySelectorAll('.about-car .trk img')].every(i => i.complete && i.naturalWidth > 0)", 12000), "china about: all 10 gallery photos decode");
  assert((await b.evalJs("document.querySelector('.about-car .ct')?.textContent")) === "1/10", "china about: gallery starts at 1/10");
  await click(b, ".about-car .nx");
  assert(await b.waitFor("document.querySelector('.about-car .ct')?.textContent === '2/10'", 4000), "china about: gallery advances to 2/10");
  const about = await b.evalJs("document.getElementById('panel-body').textContent");
  assert(about.includes("What makes it appealing to visit") && about.includes("UNESCO City of Gastronomy") && about.includes("harbour skyline"), "china about: explains what makes each place appealing");
  assert((await count(b, ".appeal-list li")) === 5, "china about: appeal list covers all five places");
  assert((await count(b, ".about-fact")) === 4 && about.includes("Guangzhou · Shenzhen") && about.includes("Foshan & Shunde · Zhaoqing · Hong Kong"), "china about: facts split mandatory and optional places");
  assert(about.includes("China · 2 adults + 1 infant") && about.includes("6 nights · 8–14 Apr 2027") && about.includes("Canton Fair Phase 1") && about.includes("16–18 Apr"), "china about: facts and notes explain the family party, dates and Canton Fair clash");
  assert(about.includes("50,000+ km") && about.includes("350 km/h") && about.includes("~35 min") && about.includes("~48 min"), "china about: high-speed rail stats cover network, speed and two day-trip routes");
  assert(about.includes("12306") && about.includes("60–90 minutes") && about.includes("second class"), "china about: explains booking, border timing and classes");
  assert((await count(b, ".rail-card .rail-stat")) === 4, "china about: four rail stat cards");
  assert((await count(b, ".timeline li")) === 5, "china about: route timeline lists all five places");
  assert(about.includes("HK$330") && about.includes("visa"), "china about: notes the Hong Kong visa fee");
  await b.evalJs("document.querySelector('.about-card.rail-card').scrollIntoView()");
  await click(b, "#panel-close");
  assert(b.exceptions.length === 0, `no page exceptions in China deep dive (${b.exceptions.join(" | ")})`);
}

async function testItaly(b) {
  await b.navigate("/?trip=italy");
  assert(await b.waitFor("document.title === 'Italy & France'", 8000), "italy: title is Italy & France");
  assert((await b.evalJs("document.getElementById('sub').textContent")) === "Italy & France · 24 nights · all by train", "italy: brand subline");
  assert((await b.evalJs("document.getElementById('title').textContent")) === "Trip Maps", "italy: brand title stays Trip Maps");
  assert((await count(b, ".leaflet-marker-icon .stop")) === 20, "italy: 20 markers (7 stops + 13 day trips)");
  assert((await count(b, ".legend .sw:not(.dashed)")) === 5, "italy: legend lists 5 families");
  assert((await b.evalJs("document.getElementById('total-pill').textContent")).includes("$4,928"), "italy: budget pill shows USD total");
  await b.sleep(1500);
  assert((await count(b, "path.leaflet-interactive")) === 19, "italy: 19 rail legs");
  const markerLabels = await b.evalJs("[...document.querySelectorAll('.leaflet-tooltip')].map(t => t.textContent).join('|')");
  assert(markerLabels.includes("Aix-en-Provence"), "italy: aix-en-provence is a day trip");
  assert(!markerLabels.includes("Monaco"), "italy: monaco is gone");
  const noDriving = await b.evalJs("!performance.getEntriesByType('resource').some(e => e.name.includes('router.project-osrm.org'))");
  assert(noDriving, "italy: no driving-route lookups");
  assert(b.exceptions.length === 0, `italy: no page exceptions (${b.exceptions.join(" | ")})`);
}

async function testColours(b) {
  const familyColours = ["#d6336c", "#7048e8", "#1c7ed6", "#0c8599", "#2f9e44"];
  const statusColours = ["#e8590c", "#2f9e44", "#c2255c"];
  const strokes = async () =>
    b.evalJs("[...new Set([...document.querySelectorAll('path.leaflet-interactive')].map(p => p.getAttribute('stroke')))]");

  await b.navigate("/?trip=china");
  await b.sleep(1800);
  const china = await strokes();
  assert(china.every((c) => statusColours.includes(c)), `china: strokes come from the status palette (${china.join(",")})`);
  assert(!china.includes("#d6336c"), "china: high-speed red is gone because transport type is no longer an indicator");
  assert(china.includes("#c2255c"), "china: Hong Kong uses its own visa-required colour");

  await b.navigate("/?trip=italy");
  await b.sleep(1800);
  const italy = await strokes();
  assert(italy.every((c) => familyColours.includes(c)), `italy: strokes come from the shared palette (${italy.join(",")})`);
  assert(italy.length <= 5, `italy: five families at most (${italy.length})`);
  await b.navigate("/?trip=japan");
  await b.sleep(1200);
  const japan = await strokes();
  assert(japan.every((c) => familyColours.includes(c)), `japan: strokes still use the transport palette (${japan.join(",")})`);
}

async function testBilingual(b) {
  await b.navigate("/?trip=italy");
  await b.sleep(1500);
  assert((await b.evalJs("document.documentElement.lang")) === "en", "bilingual: English is the default");
  assert((await count(b, ".vi")) === 0, "bilingual: English mode does not stack Vietnamese lines");

  await click(b, "#lang-vi");
  assert(await b.waitFor("document.documentElement.lang === 'vi'", 3000), "bilingual: VI switches the page language");
  assert((await b.evalJs("document.title")) === "Ý & Pháp", "bilingual: document title is Vietnamese");
  assert((await b.evalJs("document.getElementById('sub').textContent")).includes("24 đêm"), "bilingual: brand subline is Vietnamese");
  assert(await b.evalJs("document.getElementById('site-logo') === null && document.querySelectorAll('.logo-pill').length === 0"), "bilingual: no logo appears in Vietnamese either");
  assert((await b.evalJs("document.getElementById('view-itin').textContent")) === "Lịch trình", "bilingual: panel buttons translate");
  assert((await b.evalJs("document.getElementById('total-pill').textContent")).includes("129.614.000 ₫"), "bilingual: currency follows language (VND)");
  const legendText = await b.evalJs("document.querySelector('.legend')?.textContent || ''");
  assert(legendText.includes("Tàu cao tốc"), "bilingual: legend is Vietnamese");
  assert(legendText.includes("23/11/2026") && legendText.includes("₫"), "bilingual: legend shows the rate date in VND");

  await click(b, "#view-budget");
  assert(await b.waitFor("document.querySelector('.budget-total')?.textContent === '129.614.000 ₫'", 4000), "bilingual: budget hero is VND");
  assert((await b.evalJs("document.getElementById('panel-kicker').textContent")) === "mỗi người · VND", "bilingual: budget kicker is VND");
  await click(b, "#panel-close");

  await b.evalJs("document.querySelectorAll('.leaflet-marker-icon')[6].click()");
  assert(await b.waitFor("document.querySelector('.leaflet-popup .pop h3')?.textContent.startsWith('Paris')", 5000), "bilingual: Paris popup opens");
  const paris = await b.evalJs("document.querySelector('.leaflet-popup')?.textContent || ''");
  assert(paris.includes("Ở với gia đình"), "bilingual: Paris free stay is a Vietnamese sentence");
  assert(!paris.includes("€0") && !paris.includes("₫0"), "bilingual: no zero accommodation figure");
  assert(paris.includes("20.942.000 ₫"), "bilingual: popup budget is in VND");

  await click(b, "#lang-en");
  assert(await b.waitFor("document.documentElement.lang === 'en'", 3000), "bilingual: EN switches back");
  assert(await b.waitFor("document.querySelector('.leaflet-popup')?.textContent.includes('Staying with family')", 4000), "bilingual: open popup translates back to English");
  const parisEn = await b.evalJs("document.querySelector('.leaflet-popup')?.textContent || ''");
  assert(parisEn.includes("$796"), `bilingual: Paris on-ground budget in USD (${parisEn.slice(0, 160)})`);

  await b.evalJs("document.querySelectorAll('.leaflet-marker-icon')[0].click()");
  assert(await b.waitFor("document.querySelector('.leaflet-popup .pop h3')?.textContent.startsWith('Milan')", 5000), "bilingual: Milan popup opens");
  let milan = await b.evalJs("document.querySelector('.leaflet-popup')?.textContent || ''");
  assert(milan.includes("Hotel in Porta Venezia") && milan.includes("$753"), "bilingual: English popup shows English hotel and USD");
  assert(!milan.includes("₫") && !milan.includes("≈"), "bilingual: English popup shows one currency, not a VND equivalent");

  await click(b, "#lang-vi");
  assert(await b.waitFor("document.querySelector('.leaflet-popup')?.textContent.includes('Khách sạn ở Porta Venezia')", 4000), "bilingual: open popup re-renders in Vietnamese");
  milan = await b.evalJs("document.querySelector('.leaflet-popup')?.textContent || ''");
  assert(milan.includes("19.810.000 ₫"), "bilingual: Milan on-ground budget in VND");
  assert(b.exceptions.length === 0, `no exceptions in bilingual checks (${b.exceptions.join(" | ")})`);
}

async function testRegressions(b) {
  // Boot exactly once: with storage blocked so no cache can hide a second
  // mount, no route URL may be requested twice.
  await b.addInitScript(`
    Storage.prototype.getItem = function(){ throw new Error('blocked') };
    Storage.prototype.setItem = function(){ throw new Error('blocked') };
    window.__osrmCalls = 0; window.__osrmUrls = new Set();
    const f = window.fetch;
    window.fetch = (...a) => {
      const u = String(a[0]);
      if (u.includes('router.project-osrm.org')) { window.__osrmCalls++; window.__osrmUrls.add(u); }
      return f(...a);
    };`);
  await b.navigate("/?trip=japan");
  await b.sleep(2500);
  const osrm = JSON.parse(await b.evalJs("JSON.stringify({calls: window.__osrmCalls, unique: window.__osrmUrls.size})"));
  assert(osrm.calls === osrm.unique, `boot mounts once: no route requested twice (${osrm.calls} calls, ${osrm.unique} urls)`);
  await b.clearInitScripts();

  // No floating layer control; the clean CARTO Voyager layer is the only base.
  await b.navigate("/?trip=china");
  await b.sleep(1000);
  assert((await count(b, ".leaflet-control-layers")) === 0, "map: no layer control in the redesigned shell");
  assert((await count(b, ".leaflet-tile-pane .leaflet-layer")) === 1, "map: one base tile layer");

  // Unreachable photos degrade to the existing empty state.
  await b.blockUrls(["*img/china/*"]);
  await b.navigate("/?trip=china");
  await b.sleep(1200);
  await openMarker(b, 0);
  const degraded = await b.waitFor("!!document.querySelector('.leaflet-popup .none')", 8000);
  assert(degraded, "china: blocked photos fall back to 'No picture yet'");
  const degradedText = await b.evalJs("document.querySelector('.leaflet-popup .none')?.textContent || ''");
  assert(degradedText.includes("No picture yet"), "china: fallback text is the localised empty state");
  const brokenImgs = await count(b, ".leaflet-popup .trk img");
  assert(brokenImgs === 0, `china: failed images are removed from the carousel (${brokenImgs} left)`);
  await b.evalJs("document.querySelector('path.leaflet-interactive')?.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}))");
  await b.sleep(600);
  const tipImgs = await count(b, ".leaflet-tooltip.leg img");
  assert(tipImgs === 0, `leg tooltip drops a failed photo (${tipImgs} left)`);
  await b.unblockUrls();

  // A drawn fallback must still be upgraded by a real road lookup.
  await b.navigate("/");
  await b.evalJs("localStorage.clear()");
  await b.navigate("/?trip=japan");
  await b.sleep(3000);
  const asked = await b.evalJs("performance.getEntriesByType('resource').some(e => e.name.includes('137.97,36.24'))");
  assert(asked, "japan: Takayama>Matsumoto asks OSRM even though a fallback is drawn");

  // When Leaflet cannot load, the panels still work over a photo fallback.
  await b.blockUrls(["*leaflet.min.js*", "*leaflet.min.css*"]);
  await b.navigate("/?trip=china");
  assert(await b.waitFor("document.getElementById('map').classList.contains('map-fallback')", 8000), "fallback: map shows a fallback card when Leaflet is blocked");
  assert((await b.evalJs("document.getElementById('map').textContent")).includes("The map couldn't load."), "fallback: explains the map failure");
  await click(b, "#view-itin");
  assert(await b.waitFor("document.getElementById('panel').classList.contains('open')", 4000), "fallback: itinerary still opens");
  assert((await count(b, ".day-card")) === 5, "fallback: itinerary renders all five China cards");
  await b.unblockUrls();
  assert(b.exceptions.length === 0, `no exceptions in the regression pass (${b.exceptions.join(" | ")})`);
}

async function main() {
  await withBrowser(async (b) => {
    await testMount(b);
    await testLegs(b);
    await testPanels(b);
    await testToggle(b);
    await testChina(b);
    await testItaly(b);
    await testColours(b);
    await testBilingual(b);
    await testRegressions(b);
  });
  const passed = results.filter((r) => r.ok).length;
  console.log(`\nsmoke: ${passed}/${results.length} checks passed`);
  if (!results.length) console.log("smoke: no checks yet");
}

main().catch((e) => {
  console.error(`smoke: harness error: ${e.message}`);
  process.exit(1);
});
