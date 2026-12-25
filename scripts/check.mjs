// Validates the JOURNEYS registry embedded in src/index.html.
// No dependencies: runs with plain `node scripts/check.mjs`.
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";

const root = resolve(import.meta.dirname, "..");
const srcDir = resolve(root, "src");
const htmlPath = process.argv[2] ? resolve(process.argv[2]) : resolve(srcDir, "index.html");

const problems = [];
const fail = (msg) => problems.push(msg);

let html;
try {
  html = readFileSync(htmlPath, "utf8");
} catch {
  console.error(`FAIL src/index.html not found at ${htmlPath}`);
  process.exit(1);
}

const marker = html.match(/\/\/==DATA-START==([\s\S]*?)\/\/==DATA-END==/);
if (!marker) {
  console.error("FAIL src/index.html: //==DATA-START== / //==DATA-END== markers not found");
  process.exit(1);
}

let registry;
try {
  registry = new Function(`${marker[1]}\nreturn { TILES, RATES, FAMILIES, MODES, UI, JOURNEYS };`)();
} catch (e) {
  console.error(`FAIL src/index.html: data block did not evaluate: ${e.message}`);
  process.exit(1);
}

const { TILES, RATES, FAMILIES, MODES, UI, JOURNEYS } = registry;
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isHex = (v) => /^#[0-9a-f]{6}$/i.test(String(v));
const ACT_CATS = new Set(["sightseeing", "culture", "mall", "technology", "excursion", "nature", "family", "nightlife", "food"]);

if (!isObj(TILES) || Object.keys(TILES).length === 0) fail("TILES is missing or empty");
if (!isObj(JOURNEYS) || Object.keys(JOURNEYS).length === 0) fail("JOURNEYS is missing or empty");

// Shared currency and colour registries.
if (!isObj(RATES) || typeof RATES.asOf !== "string") fail("RATES must be an object with an asOf date");
if (!isNum(RATES?.HKD) || RATES.HKD <= 0) fail("RATES.HKD: must be a positive VND rate for Hong Kong dollars");
if (!isObj(FAMILIES) || !Object.keys(FAMILIES).length) fail("FAMILIES is missing or empty");
for (const [key, f] of Object.entries(FAMILIES || {})) {
  if (!f.en || !f.vi) fail(`FAMILIES.${key}: needs en and vi labels`);
  if (!/^#[0-9a-f]{6}$/i.test(String(f.color))) fail(`FAMILIES.${key}: color must be a hex colour`);
}
if (!isObj(MODES) || !Object.keys(MODES).length) fail("MODES is missing or empty");
for (const [name, m] of Object.entries(MODES || {})) {
  if (!m.en || !m.vi) fail(`MODES["${name}"]: needs en and vi labels`);
  if (!FAMILIES?.[m.family]) fail(`MODES["${name}"]: family "${m.family}" is not in FAMILIES`);
}
if (!isObj(UI)) fail("UI string table is missing");
for (const [key, value] of Object.entries(UI || {})) {
  if (!value?.en || !value?.vi) fail(`UI.${key}: needs en and vi strings`);
}
for (const key of [
  "stay", "do", "budget", "next", "travel", "type", "time", "cost", "eachWay", "est", "costNA",
  "dayTripFrom", "nights", "noPictures", "legendHint", "rates", "freeStay", "googleMaps",
  "appTitle", "itinerary", "about", "aboutTitle", "perPerson", "totalBudget", "destinations",
  "tripViews", "displayLanguage", "openBudget", "closePanel", "tripDetails", "planLead",
  "baseStays", "dayTrips", "showMap", "budgetHeroKicker", "budgetHeroText", "whereMoney",
  "byStop", "noteBudgetScope", "noteAccommodation", "noteTransport", "routeGlance", "ratesLine",
  "mandatory", "optional", "optionalVisa", "optionalVisaTrip", "visaShort", "addOn", "visaLegend",
  "totalTrip", "totalTripEstimate", "tierSwitch", "planLabel", "tierKicker", "onGround", "visaFees",
  "rowBaseInc", "rowTripInc", "rowTripIncVisa",
  "optionalBlockTitle", "optionalBlockHint", "includedPlan", "notIncluded", "foodTitle",
  "activitiesTitle", "avgPP", "forTier", "free", "tourismAppeal", "highSpeedRail",
  "factMandatory", "factOptional", "noteTier", "noteFamily", "noteAtour", "noteFourSeasons", "noteVisa",
  "perAdult", "onGroundAdults", "stayHotelCard", "infantExtras", "travelAdults", "premiumDining", "diningRowInc", "visaFeesPeople",
  "airfare", "airfareRow", "airfareRowDetail", "byPlaceAirfare",
  "catSightseeing", "catCulture", "catMall", "catTechnology", "catExcursion", "catNature", "catFamily", "catNightlife", "catFood",
]) {
  if (!UI?.[key]?.en || !UI?.[key]?.vi) fail(`UI.${key}: needs en and vi strings`);
}
const REQUIRED = ["title", "titleVi", "sub", "subVi", "label", "labelVi", "notionUrl", "currency", "map", "defaultBase", "baseLayers", "staySelector", "stops", "trips", "rail", "fallbacks"];
const TRIP_LEG_FIELDS = ["c", "base", "r", "ll", "pics"];

const pictureOk = (p) => {
  if (typeof p !== "string" || !p) return false;
  if (/^https?:\/\//.test(p)) return true;
  return existsSync(resolve(srcDir, p));
};

const isPair = (v) => Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]);

const checkPlaceExtras = (j, s, sat, isTrip, tiered, tids) => {
  if ("status" in s && !["mandatory", "optional"].includes(s.status)) fail(`${sat}.status: must be "mandatory" or "optional"`);
  if (tiered && !["mandatory", "optional"].includes(s.status)) fail(`${sat}.status: required for a tiered journey`);
  if (tiered && !isTrip && s.status !== "mandatory") fail(`${sat}.status: a base stop must be mandatory`);
  if ("visa" in s && typeof s.visa !== "boolean") fail(`${sat}.visa: must be true or false`);
  if (s.visa) {
    if (!isObj(s.visaFee) || !isNum(s.visaFee.amount) || s.visaFee.amount <= 0) fail(`${sat}.visaFee: needs a positive amount when visa is true`);
    else if (!RATES?.[s.visaFee.cur]) fail(`${sat}.visaFee.cur: "${s.visaFee.cur}" is not in RATES`);
    if (typeof s.visaNote !== "string" || !s.visaNote) fail(`${sat}.visaNote: required when visa is true`);
    if (typeof s.visaNoteVi !== "string" || !s.visaNoteVi) fail(`${sat}.visaNoteVi: required when visa is true`);
  } else if ("visaFee" in s) {
    fail(`${sat}.visaFee: only allowed when visa is true`);
  }
  if (tiered) {
    if (!Array.isArray(s.pics) || s.pics.length < 10) fail(`${sat}.pics: needs 10 pictures for a tiered journey (got ${s.pics?.length ?? 0})`);
    if (!isObj(s.tiers)) fail(`${sat}.tiers: missing`);
    else for (const id of tids) {
      const t = s.tiers[id];
      if (!isObj(t)) { fail(`${sat}.tiers.${id}: missing`); continue; }
      if (!isNum(t.b) || t.b < 0) fail(`${sat}.tiers.${id}.b: must be a number >= 0`);
      if (isTrip) {
        if (!(t.tc === null || (isNum(t.tc) && t.tc >= 0))) fail(`${sat}.tiers.${id}.tc: must be a number >= 0 or null`);
      } else {
        if (!isNum(t.ac) || t.ac < 0) fail(`${sat}.tiers.${id}.ac: must be a number >= 0`);
        if (typeof t.room !== "string" || !t.room) fail(`${sat}.tiers.${id}.room: must be a non-empty string`);
        if (typeof t.roomVi !== "string" || !t.roomVi) fail(`${sat}.tiers.${id}.roomVi: must be a non-empty string`);
      }
    }
    if (typeof s.appeal !== "string" || !s.appeal) fail(`${sat}.appeal: must be a non-empty string`);
    if (typeof s.appealVi !== "string" || !s.appealVi) fail(`${sat}.appealVi: must be a non-empty string`);
  } else if ("tiers" in s) {
    fail(`${sat}.tiers: only allowed when the journey defines tiers`);
  }
  if (tiered && (!Array.isArray(s.food) || !s.food.length)) fail(`${sat}.food: needs at least one delicacy`);
  for (const [fi, f] of (s.food || []).entries()) {
    const fat = `${sat}.food[${fi}]`;
    if (!isObj(f)) { fail(`${fat}: not an object`); continue; }
    for (const k of ["dish", "dishVi", "place", "placeVi"]) if (typeof f[k] !== "string" || !f[k]) fail(`${fat}.${k}: must be a non-empty string`);
    if (!isNum(f.avg) || f.avg <= 0) fail(`${fat}.avg: must be a number > 0`);
    if (!RATES?.[f.cur]) fail(`${fat}.cur: "${f.cur}" is not in RATES`);
    if (!pictureOk(f.pic)) fail(`${fat}.pic: cannot resolve "${f.pic}"`);
    if (!Array.isArray(f.tiers) || !f.tiers.length) fail(`${fat}.tiers: must be a non-empty array`);
    else for (const id of f.tiers) if (!tids.includes(id)) fail(`${fat}.tiers: "${id}" is not a journey tier`);
    if ("note" in f && typeof f.note !== "string") fail(`${fat}.note: must be a string`);
    if ("noteVi" in f && typeof f.noteVi !== "string") fail(`${fat}.noteVi: must be a string`);
  }
  if (tiered && (!Array.isArray(s.activities) || !s.activities.length)) fail(`${sat}.activities: needs at least one activity`);
  for (const [ai, a] of (s.activities || []).entries()) {
    const aat = `${sat}.activities[${ai}]`;
    if (!isObj(a)) { fail(`${aat}: not an object`); continue; }
    if (!ACT_CATS.has(a.cat)) fail(`${aat}.cat: "${a.cat}" is not a known activity category`);
    for (const k of ["name", "nameVi"]) if (typeof a[k] !== "string" || !a[k]) fail(`${aat}.${k}: must be a non-empty string`);
    for (const k of ["detail", "detailVi"]) if (k in a && typeof a[k] !== "string") fail(`${aat}.${k}: must be a string`);
    if (!isNum(a.price) || a.price < 0) fail(`${aat}.price: must be a number >= 0`);
    if (!RATES?.[a.cur]) fail(`${aat}.cur: "${a.cur}" is not in RATES`);
    if ("priceMax" in a && (!isNum(a.priceMax) || a.priceMax < a.price)) fail(`${aat}.priceMax: must be a number >= price`);
    if (!Array.isArray(a.tiers) || !a.tiers.length) fail(`${aat}.tiers: must be a non-empty array`);
    else for (const id of a.tiers) if (!tids.includes(id)) fail(`${aat}.tiers: "${id}" is not a journey tier`);
  }
};

for (const [id, j] of Object.entries(JOURNEYS || {})) {
  const at = `JOURNEYS.${id}`;
  if (!isObj(j)) {
    fail(`${at}: not an object`);
    continue;
  }
  for (const key of REQUIRED) {
    if (!(key in j)) fail(`${at}.${key}: missing`);
  }
  if (typeof j.title !== "string" || !j.title) fail(`${at}.title: must be a non-empty string`);
  if (typeof j.titleVi !== "string" || !j.titleVi) fail(`${at}.titleVi: must be a non-empty string`);
  if (typeof j.label !== "string" || !j.label) fail(`${at}.label: must be a non-empty string`);
  if (typeof j.labelVi !== "string" || !j.labelVi) fail(`${at}.labelVi: must be a non-empty string`);
  if (!/^https:\/\/app\.notion\.com\//.test(String(j.notionUrl || ""))) fail(`${at}.notionUrl: must be an app.notion.com URL`);
  if (typeof j.sub !== "string") fail(`${at}.sub: must be a string (may be empty)`);
  if (typeof j.subVi !== "string") fail(`${at}.subVi: must be a string (may be empty)`);
  if (!isObj(j.currency) || typeof j.currency.symbol !== "string" || typeof j.currency.locale !== "string") {
    fail(`${at}.currency: needs string symbol and locale`);
  } else if (!RATES?.[j.currency.code]) {
    fail(`${at}.currency.code: "${j.currency.code}" is not in RATES`);
  }
  if (!isObj(j.map) || !isPair(j.map.center) || !isNum(j.map.zoom)) fail(`${at}.map: needs center [lat,lng] and numeric zoom`);
  if (!["stops", "stops+trips"].includes(j.map.fitInclude)) fail(`${at}.map.fitInclude: must be "stops" or "stops+trips"`);
  if (!Array.isArray(j.baseLayers) || !j.baseLayers.length) fail(`${at}.baseLayers: must be a non-empty array`);
  for (const name of j.baseLayers || []) {
    if (!TILES?.[name]) fail(`${at}.baseLayers: "${name}" is not in TILES`);
  }
  if (!TILES?.[j.defaultBase]) fail(`${at}.defaultBase: "${j.defaultBase}" is not in TILES`);
  else if (!(j.baseLayers || []).includes(j.defaultBase)) fail(`${at}.defaultBase: "${j.defaultBase}" is not listed in baseLayers`);
  if (!["stops", "stops+trips"].includes(j.staySelector)) fail(`${at}.staySelector: must be "stops" or "stops+trips"`);

  if (!Array.isArray(j.stops) || !j.stops.length) fail(`${at}.stops: must be a non-empty array`);
  if (!Array.isArray(j.trips)) fail(`${at}.trips: must be an array`);

  if (j.staySelector === "stops+trips" && j.periods) fail(`${at}.periods: must be absent when staySelector is "stops+trips"`);

  const tiered = !!j.tiers;
  const tids = [];
  if ("tiers" in j) {
    if (!isObj(j.tiers)) fail(`${at}.tiers: must be an object`);
    else {
      if (!Array.isArray(j.tierOrder) || !j.tierOrder.length) fail(`${at}.tierOrder: must be a non-empty array`);
      else tids.push(...j.tierOrder);
      if (!tids.length) tids.push(...Object.keys(j.tiers));
      for (const id of ["budget", "standard", "premium"]) if (!(id in j.tiers)) fail(`${at}.tiers: missing "${id}" tier`);
      if (new Set(tids).size !== tids.length || tids.length !== Object.keys(j.tiers).length) fail(`${at}.tierOrder: must list every tier exactly once`);
      for (const id of tids) {
        const t = j.tiers[id];
        if (!isObj(t)) { fail(`${at}.tiers.${id}: must be an object`); continue; }
        for (const k of ["label", "labelVi", "desc", "descVi"]) if (typeof t[k] !== "string" || !t[k]) fail(`${at}.tiers.${id}.${k}: must be a non-empty string`);
        if ("dining" in t && (!isNum(t.dining) || t.dining < 0)) fail(`${at}.tiers.${id}.dining: must be a number >= 0`);
        for (const k of ["acc", "accVi", "accShort", "accShortVi", "hu"]) if (k in t && (typeof t[k] !== "string" || !t[k])) fail(`${at}.tiers.${id}.${k}: must be a non-empty string when present`);
      }
      if (!tids.includes(j.defaultTier)) fail(`${at}.defaultTier: must be one of ${tids.join(", ")}`);
      if (!isObj(j.tierIncludes)) fail(`${at}.tierIncludes: must be an object`);
      else for (const id of tids) if (!Array.isArray(j.tierIncludes[id])) fail(`${at}.tierIncludes.${id}: must be an array`);
    }
    if ("hideMode" in j && typeof j.hideMode !== "boolean") fail(`${at}.hideMode: must be true or false`);
    if (!isObj(j.statusColors)) fail(`${at}.statusColors: required for a tiered journey`);
    else for (const k of ["mandatory", "optional", "visa"]) if (!isHex(j.statusColors[k])) fail(`${at}.statusColors.${k}: must be a hex colour`);
    if (!isObj(j.party)) fail(`${at}.party: required for a tiered journey`);
    else {
      const p = j.party;
      for (const k of ["adults", "children", "infants"]) if (!Number.isInteger(p[k]) || p[k] < 0) fail(`${at}.party.${k}: must be an integer >= 0`);
      if ((p.adults || 0) + (p.children || 0) + (p.infants || 0) < 1) fail(`${at}.party: at least one traveler is required`);
      for (const k of ["label", "labelVi", "short", "shortVi", "pill", "pillVi"]) if (typeof p[k] !== "string" || !p[k]) fail(`${at}.party.${k}: must be a non-empty string`);
      if (!isObj(p.infantDaily)) fail(`${at}.party.infantDaily: must be an object`);
      else for (const id of tids) if (!isNum(p.infantDaily[id]) || p.infantDaily[id] < 0) fail(`${at}.party.infantDaily.${id}: must be a number >= 0`);
    }
    if (!isObj(j.airfare)) fail(`${at}.airfare: required for a tiered journey`);
    else {
      const a = j.airfare;
      for (const k of ["route", "routeVi", "dates", "datesVi", "note", "noteVi"]) if (typeof a[k] !== "string" || !a[k]) fail(`${at}.airfare.${k}: must be a non-empty string`);
      if (!isNum(a.infantRate) || a.infantRate < 0 || a.infantRate > 1) fail(`${at}.airfare.infantRate: must be a number between 0 and 1`);
      if (!isObj(a.tiers)) fail(`${at}.airfare.tiers: must be an object`);
      else for (const id of tids) {
        const t = a.tiers[id];
        if (!isObj(t)) { fail(`${at}.airfare.tiers.${id}: missing`); continue; }
        if (!isNum(t.adult) || t.adult <= 0) fail(`${at}.airfare.tiers.${id}.adult: must be a number > 0`);
        for (const k of ["label", "labelVi"]) if (typeof t[k] !== "string" || !t[k]) fail(`${at}.airfare.tiers.${id}.${k}: must be a non-empty string`);
      }
    }
  }

  const cities = new Set();
  for (const [i, s] of (j.stops || []).entries()) {
    const sat = `${at}.stops[${i}] (${s?.c ?? "?"})`;
    for (const key of ["c", "r", "ll", "n", "b", "pics"]) {
      if (!(key in (s || {}))) fail(`${sat}.${key}: missing`);
    }
    if (typeof s.c !== "string" || !s.c) fail(`${sat}.c: must be a non-empty string`);
    if (typeof s.r !== "string" || !s.r) fail(`${sat}.r: must be a non-empty string`);
    if (!isPair(s.ll)) fail(`${sat}.ll: must be [lat,lng]`);
    else {
      if (s.ll[0] < -90 || s.ll[0] > 90) fail(`${sat}.ll: latitude out of range`);
      if (s.ll[1] < -180 || s.ll[1] > 180) fail(`${sat}.ll: longitude out of range`);
    }
    if (!isNum(s.n) || s.n < 0) fail(`${sat}.n: must be a number >= 0`);
    if (!isNum(s.b)) fail(`${sat}.b: must be a number`);
    if (!Array.isArray(s.pics) || !s.pics.length) fail(`${sat}.pics: must be a non-empty array`);
    if (s.t && !("tc" in (s || {}))) fail(`${sat}.tc: must be present when the stop has an onward leg`);
    if ("tc" in (s || {}) && s.tc !== null && !isNum(s.tc)) fail(`${sat}.tc: must be a number or null`);
    if ("act" in (s || {}) && typeof s.act !== "string") fail(`${sat}.act: must be a string when present`);
    if (typeof s.actVi !== "string") fail(`${sat}.actVi: must be a string (may be empty)`);
    if (s.t && !MODES?.[s.t]) fail(`${sat}.t: "${s.t}" is not in MODES`);
    if (s.tn && typeof s.tnVi !== "string") fail(`${sat}.tnVi: must be a string when tn is set`);
    if (!s.cVi && /[\u4e00-\u9fff]/.test(s.c)) fail(`${sat}.cVi: Chinese stops need a Vietnamese name`);
    for (const p of s.pics || []) if (!pictureOk(p)) fail(`${sat}.pics: cannot resolve "${p}" (not a URL, not a file under src/)`);
    checkPlaceExtras(j, s, sat, false, tiered, tids);
    if (cities.has(s.c)) fail(`${at}: duplicate city "${s.c}"`);
    cities.add(s.c);
  }

  for (const [i, t] of (j.trips || []).entries()) {
    const tat = `${at}.trips[${i}] (${t?.c ?? "?"})`;
    for (const key of TRIP_LEG_FIELDS) {
      if (!(key in (t || {}))) fail(`${tat}.${key}: missing`);
    }
    if (!isPair(t.ll)) fail(`${tat}.ll: must be [lat,lng]`);
    if (!Array.isArray(t.pics) || !t.pics.length) fail(`${tat}.pics: must be a non-empty array`);
    for (const p of t.pics || []) if (!pictureOk(p)) fail(`${tat}.pics: cannot resolve "${p}"`);
    if (cities.has(t.c)) fail(`${at}: duplicate city "${t.c}"`);
    cities.add(t.c);
    if (t.base && !(j.stops || []).some((s) => s.c === t.base)) fail(`${tat}.base: "${t.base}" is not a stop`);
    if (t.rk && !j.rail?.[t.rk]) fail(`${tat}.rk: "${t.rk}" is not a key in rail`);
    if (!MODES?.[t.t]) fail(`${tat}.t: "${t.t}" is not in MODES`);
    if (typeof t.actVi !== "string") fail(`${tat}.actVi: must be a string (may be empty)`);
    if (t.tn && typeof t.tnVi !== "string") fail(`${tat}.tnVi: must be a string when tn is set`);
    if (!t.cVi && /[\u4e00-\u9fff]/.test(t.c)) fail(`${tat}.cVi: Chinese stops need a Vietnamese name`);
    checkPlaceExtras(j, t, tat, true, tiered, tids);
  }

  if (tiered) {
    const optionalNames = new Set((j.trips || []).filter((t) => t.status === "optional").map((t) => t.c));
    if (isObj(j.tierIncludes)) {
      for (const id of tids) for (const c of j.tierIncludes[id] || []) {
        if (!optionalNames.has(c)) fail(`${at}.tierIncludes.${id}: "${c}" is not an optional day trip`);
      }
    }
    if (!isObj(j.about)) fail(`${at}.about: required for a tiered journey`);
    else {
      for (const k of ["appealTitle", "appealTitleVi", "appealLead", "appealLeadVi"]) {
        if (typeof j.about[k] !== "string" || !j.about[k]) fail(`${at}.about.${k}: must be a non-empty string`);
      }
      const r = j.about.rail;
      if (!isObj(r)) fail(`${at}.about.rail: missing`);
      else {
        for (const k of ["title", "titleVi", "lead", "leadVi", "source", "sourceVi"]) {
          if (typeof r[k] !== "string" || !r[k]) fail(`${at}.about.rail.${k}: must be a non-empty string`);
        }
        if (!Array.isArray(r.stats) || r.stats.length < 3) fail(`${at}.about.rail.stats: needs at least three stats`);
        else for (const [i, st] of r.stats.entries()) {
          for (const k of ["value", "label", "labelVi"]) if (typeof st?.[k] !== "string" || !st[k]) fail(`${at}.about.rail.stats[${i}].${k}: must be a non-empty string`);
        }
        if (!Array.isArray(r.tips) || r.tips.length < 2) fail(`${at}.about.rail.tips: needs at least two tips`);
        else if (!Array.isArray(r.tipsVi) || r.tipsVi.length !== r.tips.length) fail(`${at}.about.rail.tipsVi: must match tips length`);
        else for (const [i, tip] of r.tips.entries()) {
          if (typeof tip !== "string" || !tip) fail(`${at}.about.rail.tips[${i}]: must be a non-empty string`);
          if (typeof r.tipsVi[i] !== "string" || !r.tipsVi[i]) fail(`${at}.about.rail.tipsVi[${i}]: must be a non-empty string`);
        }
      }
    }
  }

  for (const key of Object.keys(j.rail || {})) {
    const [a, b] = key.split(">");
    if (!a || !b) fail(`${at}.rail["${key}"]: key must be "A>B"`);
    if (!cities.has(a)) fail(`${at}.rail["${key}"]: "${a}" is not a city in this journey`);
    if (!cities.has(b)) fail(`${at}.rail["${key}"]: "${b}" is not a city in this journey`);
    if (!Array.isArray(j.rail[key]) || j.rail[key].length < 2) fail(`${at}.rail["${key}"]: needs at least two points`);
    for (const p of j.rail[key] || []) if (!isPair(p)) fail(`${at}.rail["${key}"]: every point must be [lat,lng]`);
  }

  for (const key of Object.keys(j.fallbacks || {})) {
    const [a, b] = key.split(">");
    if (!a || !b) fail(`${at}.fallbacks["${key}"]: key must be "A>B"`);
    if (!cities.has(a)) fail(`${at}.fallbacks["${key}"]: "${a}" is not a city in this journey`);
    if (!cities.has(b)) fail(`${at}.fallbacks["${key}"]: "${b}" is not a city in this journey`);
  }

  if (j.periods) {
    if (!isObj(j.periods)) fail(`${at}.periods: must be an object`);
    for (const city of Object.keys(j.periods)) {
      if (!cities.has(city)) fail(`${at}.periods["${city}"]: not a city in this journey`);
    }
    if (!isObj(j.periodsVi)) fail(`${at}.periodsVi: must be an object when periods is present`);
    else for (const city of Object.keys(j.periods)) {
      if (typeof j.periodsVi[city] !== "string" || !j.periodsVi[city]) fail(`${at}.periodsVi["${city}"]: missing Vietnamese label`);
    }
  }
}

if (problems.length) {
  for (const p of problems) console.error(`FAIL ${p}`);
  console.error(`\n${problems.length} problem(s)`);
  process.exit(1);
}

// Sweep: the renderer must be journey-agnostic. Journey-specific globals from
// the two original pages may not survive outside the DATA block, and the toggle
// must be generated rather than hardcoded in the markup.
const appPart = html.replace(/\/\/==DATA-START==[\s\S]*?\/\/==DATA-END==/, "");
const LEFTOVERS = ["STOPS", "TRIPS", "COL", "RAIL", "ROAD_FALLBACK", "PIC", "PERIODS", "cny", "yen", "NOTION_URL"];
const leftovers = LEFTOVERS.filter((name) => new RegExp(`(^|[^\\w$.])${name}(?![\\w$])`).test(appPart));
if (leftovers.length) {
  for (const name of leftovers) console.error(`FAIL renderer still references journey-specific global "${name}"`);
  process.exit(1);
}
if (/data-journey=/.test(html)) {
  console.error('FAIL toggle must be generated from JOURNEYS, not hardcoded (found literal data-journey= in src/index.html)');
  process.exit(1);
}

for (const id of Object.keys(JOURNEYS)) console.log(`OK ${id}`);
