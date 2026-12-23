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
  assert((await b.evalJs("document.getElementById('sub').textContent")) === "Guangzhou 2 · China", "china: brand subline names the trip");
  assert((await b.evalJs("[...document.querySelectorAll('#journeys button')].map(x => x.textContent).join('|')")) === "China|Japan|Europe", "destinations: China, Japan, Europe tabs");
  assert((await b.evalJs("[...document.querySelectorAll('#panel-switch button')].map(x => x.textContent).join('|')")) === "Itinerary|Budget|About", "panels: Itinerary, Budget, About buttons");
  assert((await b.evalJs("document.getElementById('site-logo').getAttribute('src')")) === "img/uebsite-logo-en.png", "header: English UEB-SITE logo");
  assert((await b.evalJs("document.getElementById('total-pill').textContent")).includes("On-ground budget"), "header: budget pill is labelled");
  assert((await b.evalJs("document.getElementById('total-pill').textContent")).includes("$2,246"), "china: budget pill shows USD total");
  assert(await b.evalJs("document.querySelectorAll('.vi').length === 0"), "language: English mode shows one language");
  assert((await count(b, ".leaflet-marker-icon .stop")) === 5, "china: 5 markers");
  assert((await count(b, ".leaflet-control-layers")) === 0, "map: floating layer switcher removed");
  assert((await count(b, ".legend .sw:not(.dashed)")) === 3, "china: legend lists 3 transport families");
  assert((await count(b, ".legend .leg-row")) === 4, "china: legend adds the day-trip row");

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
  const chinaColours = ["#d6336c", "#7048e8", "#1c7ed6", "#0c8599", "#2f9e44"];
  assert(chinaStrokes.every((c) => chinaColours.includes(c)), `china: every path uses a journey colour (${chinaStrokes.join(",")})`);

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
  assert((await b.evalJs("document.getElementById('total-pill').textContent")).includes("$2,246"), "toggle: budget pill follows the journey");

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
  const greensAfter = await b.evalJs("[...document.querySelectorAll('path.leaflet-interactive')].filter(p => p.getAttribute('stroke') === '#2f9e44').length");
  assert(pathsAfter === 4 && greensAfter === 0, `switch during slow route lookups keeps china's lines (paths ${pathsAfter}, japan-green ${greensAfter})`);
  await b.clearInitScripts();

  await b.navigate("/?trip=italy");
  await b.sleep(1200);
  await click(b, "#view-budget");
  assert(await b.waitFor("document.querySelector('.budget-total')?.textContent === '$4,928'", 4000), "toggle: Italy budget opens");
  await click(b, "#journeys button[data-journey='china']");
  assert(await b.waitFor("document.title === 'Guangzhou 2'", 8000), "toggle with panel open: switches journey");
  assert((await b.evalJs("document.getElementById('panel').classList.contains('open')")) === true, "toggle with panel open: keeps panel open");
  assert(await b.waitFor("document.querySelector('.budget-total')?.textContent === '$2,246'", 4000), "toggle with panel open: refreshes budget for China");
  assert((await b.evalJs("document.querySelector('.day-card, .budget-day-table tbody')?.textContent || ''")).length > 0, "toggle with panel open: content is re-rendered");
  assert(b.exceptions.length === 0, `no page exceptions while toggling (${b.exceptions.join(" | ")})`);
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
  const strokes = async () =>
    b.evalJs("[...new Set([...document.querySelectorAll('path.leaflet-interactive')].map(p => p.getAttribute('stroke')))]");

  await b.navigate("/?trip=china");
  await b.sleep(1800);
  const china = await strokes();
  assert(china.every((c) => familyColours.includes(c)), `china: strokes come from the shared palette (${china.join(",")})`);

  await b.navigate("/?trip=italy");
  await b.sleep(1800);
  const italy = await strokes();
  assert(italy.every((c) => familyColours.includes(c)), `italy: strokes come from the shared palette (${italy.join(",")})`);
  assert(china.includes("#d6336c") && italy.includes("#d6336c"), "high-speed is the same red in china and italy");
  assert(italy.length <= 5, `italy: five families at most (${italy.length})`);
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
  assert((await b.evalJs("document.getElementById('site-logo').getAttribute('src')")) === "img/uebsite-logo-vi.png", "bilingual: logo switches to the Vietnamese lockup");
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
  await b.blockUrls(["*Special:FilePath*"]);
  await b.navigate("/?trip=china");
  await b.sleep(1200);
  await openMarker(b, 0);
  const degraded = await b.waitFor("!!document.querySelector('.leaflet-popup .none')", 8000);
  assert(degraded, "china: blocked photos fall back to 'No picture yet'");
  const degradedText = await b.evalJs("document.querySelector('.leaflet-popup .none')?.textContent || ''");
  assert(degradedText.includes("No picture yet"), "china: fallback text is the localised empty state");
  const brokenImgs = await count(b, ".leaflet-popup img");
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
