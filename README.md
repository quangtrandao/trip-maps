# Trip Maps

One static Leaflet app for every trip, with a toggle between destinations and the same
shell as the Netherlands study-trip app (without sharing its data or project).

- **China** — Guangzhou 2: 6 nights at Atour Wuyangcun, with mandatory Guangzhou and Shenzhen,
  plus optional Foshan & Shunde, Zhaoqing and Hong Kong (visa required). Three budget tiers,
  10 photos per place, restaurant suggestions with average budgets and city activity options.
- **Japan** — Hokuriku 2, November 2027 (Osaka → Gero Onsen → Takayama → Matsumoto → Tokyo)
- **Europe** — Italy & France, 24 nights, train only (Milan → Bologna → Genoa → Nice → Avignon →
  Lyon → Paris), 13 day trips, food-led, no driving

Each journey is generated from its own Notion database and lives as one data
block in `src/index.html`.

## Structure

- `src/index.html` — the whole app: styles, data registries, renderer
- `src/img/` — Japan's photos, the UEB-SITE EN/VI logos and China's photos
  (committed). China has 50 place photos (`src/img/china/places/`, 10 per place)
  and 20 dish photos (`src/img/china/food/`), all downloaded from Wikimedia
  Commons and credited in `src/img/CREDITS-wikimedia.txt`. Europe's photos are
  still hotlinked from Wikimedia Commons (`wf()` in the data block).
- `scripts/check.mjs` — validates every journey's data, the tier/food/activity
  schema and the UI string table
- `scripts/smoke.mjs` — headless-browser checks for rendering, panels, language,
  budget tiers, optional toggles, 10-photo pools, popups, food/activities,
  About content and the journey toggle
- `docs/superpowers/` — design and implementation plans

## Interface

The shell follows the Netherlands trip's current layout:

- **Top bar:** brand pill (`Trip Maps` + current trip and dates), destination
  tabs (**China / Japan / Europe**), panel tabs (**Itinerary / Budget / About**),
  dark on-ground budget pill, **EN / VI** toggle and the UEB-SITE logo (English
  and Vietnamese lockups).
- **Itinerary panel:** one base card per overnight stop, followed by day-trip
  cards grouped under their base; every card can jump to the map. On China,
  Guangzhou and Shenzhen are marked **Mandatory**, Foshan & Shunde, Zhaoqing and
  Hong Kong sit under **Optional day trips** (Hong Kong is rose and flagged
  **visa required**), and every card lists the Atour room, tier cost, delicacies
  with photos/average budgets, and activity options. Popup buttons jump back to
  the matching itinerary card.
- **Budget panel:** Japan/Europe keep the original on-ground total with separate
  accommodation and transport estimates. China adds **Budget / Standard /
  Premium** tiers: a plan brief, all-in total (on-ground + Atour + transport +
  visa), four mini cards, optional-trip toggles with all-in add-on prices
  (defaults change by tier), expandable categories, a by-place table whose rows
  sum to the all-in total, and notes. Tier and optional choices persist in
  `localStorage` (`tripmap_tier:<journey>`, `tripmap_optional:<journey>:<tier>`).
- **About panel:** six-photo carousel on Japan/Europe, ten-photo carousel on
  China, quick facts, map key, route timeline, good-to-know notes and exchange
  rates. China adds **What makes it appealing to visit** (tourism appeal for all
  five places) and a **Why China's high-speed rail makes this easy** card with
  network/speed/fare stats, booking and border tips, and a source line.
- **Map:** full-screen CARTO Voyager only (the old floating layer switcher is
  gone). Japan/Europe keep the transport-family colours. China uses status
  colours instead — orange mandatory, green optional, rose optional + visa
  (Hong Kong) — and no longer displays transport type as an indicator. Click a
  marker or line for a 420px photo card; hover a line for the time and cost
  tooltip. On phones the legend collapses behind a **Legend** button, the top
  bar uses three compact rows and the panel becomes a bottom sheet.
- **Fallback:** if Leaflet cannot load, the map is replaced by a photo card and
  all three panels still work.

## Language and money

- The **EN / VI** toggle translates the entire app one language at a time:
  interface chrome comes from the `UI` table; journey content uses its `*Vi`
  fields (`titleVi`, `subVi`, `labelVi`, `actVi`, `tnVi`, `cVi`, `accVi`,
  `periodsVi`). There is no stacked bilingual text and no separate currency
  toggle.
- Currency follows the language. English shows **USD**, Vietnamese shows
  **VND**. Amounts in the data stay in each trip's local currency (`CNY`, `JPY`
  or `EUR`) and are converted through VND using the fixed `RATES` table
  (VND per unit, dated `RATES.asOf`, with `RATES.USD = 26,300`).
- `FAMILIES` holds the one transport palette for Japan and Europe (high-speed,
  express, regional, urban, bus/road); `MODES` maps each transport name to a
  family, so a colour means the same thing everywhere on those journeys and the
  legend lists families. China sets `hideMode: true` and `statusColors`, so its
  legend lists mandatory/optional/visa statuses and its popups omit transport
  type. `RATES.HKD` (3,370 ₫) is used for Hong Kong dollar prices such as the
  HK$330 visa fee and HK restaurant average budgets.

## China planning data

- **Base:** Atour Hotel Guangzhou Zhujiang New Town Wuyangcun (chosen for a
  first-timer: Wuyangcun metro about 90 m away, one stop to Zhujiang New Town,
  two stops to Canton Tower after changing to Line 3, short ride to the old
  town, foreign passports accepted). Published rate band ¥420–650/night maps
  to Budget ¥420, Standard ¥520 and Premium ¥650; six nights are included.
- **Status:** Guangzhou and Shenzhen are mandatory. Foshan & Shunde, Zhaoqing
  and Hong Kong are optional; Hong Kong carries `visa: true`, a rose marker/line
  and a separate visa note. Its HK$330 government fee (Hong Kong Immigration fee
  table, 2026) is added only when Hong Kong is selected.
- **Tiers:** Budget includes Shunde by default; Standard includes Shunde and
  Zhaoqing; Premium includes all three optional trips. Each tier changes the
  Atour room, on-ground budget, rail class and the food/activity items marked
  “For {tier}”. Users can still add or remove any optional trip.
- **Rail facts in About:** 50,000+ km of high-speed rail in operation at the end
  of 2025 (over 70% of the world total), Fuxing trains at 350 km/h, Guangzhou
  South → Shenzhen North from CN¥75 (~35 min), Guangzhou South → Hong Kong West
  Kowloon from CN¥215 (~48 min). Fares and journey times were checked in
  December 2026 against 12306 and Trip.com; they are planning estimates, not
  live quotes.
- **Dish and price notes:** dish photos are illustrative Wikimedia Commons
  images; restaurant average budgets and activity prices are per-person
  estimates. Check opening hours, prices and visa rules before booking.

## Adding a destination

1. Add one entry to `JOURNEYS` in `src/index.html` with:
   `title, titleVi, sub, subVi, label, labelVi, notionUrl, currency{code,symbol,locale}, map{center,zoom,fitInclude}, defaultBase, baseLayers[], staySelector, stops[], trips[], rail{}, fallbacks{}` (and `periods{}`/`periodsVi{}` when `staySelector` is `"stops"`).
   Every stop and day trip needs `actVi`, `tnVi` when it has `tn`, and `cVi`
   for Chinese city names. Transport `t` must exist in `MODES`. Keep
   `baseLayers` to `["voyager"]` and `defaultBase` to `"voyager"`.
   For a tiered, status-coloured journey (as China), also add `tiers{budget,
   standard, premium}` with `label/labelVi/desc/descVi`, `tierOrder`,
   `defaultTier`, `tierIncludes{budget[],standard[],premium[]}`,
   `statusColors{mandatory,optional,visa}`, optional `hideMode: true`, and
   `about{appealTitle/appealTitleVi/appealLead/appealLeadVi,rail{...}}`. Every
   stop/trip then needs `status` (bases must be mandatory), 10+ `pics`,
   `appeal`/`appealVi`, `tiers.<id>{b, ac + room/roomVi on bases | tc on trips}`,
   `food[]` (`dish, dishVi, place, placeVi, avg, cur, tiers, pic, note/noteVi`)
   and `activities[]` (`cat, name, nameVi, detail/detailVi, price, priceMax?,
   cur, tiers`). Optional trips may add `visa: true`, `visaFee{amount,cur}` and
   `visaNote`/`visaNoteVi`.
2. Run `node scripts/check.mjs` and `node scripts/smoke.mjs`.
3. Commit and push — the destination tabs build themselves from the registry keys.

## Check and test

```bash
node scripts/check.mjs   # data validation, no dependencies
node scripts/smoke.mjs   # headless Edge + CDP, needs internet for Leaflet CDN
```

`smoke.mjs` looks for Microsoft Edge; override with
`TRIPMAPS_EDGE=/path/to/browser`. The suite includes a China deep dive covering
the 10-photo pools, mandatory/optional/visa badges, restaurant and activity
lists, all three budget tiers, optional toggles, bilingual recalculation and the
About appeal/rail sections (249 checks at the time of writing).

## Preview locally

```bash
npx serve src
# or: python -m http.server 8080 --directory src
```

## Deploy

Served by Vercel from `src/` at **https://trip-maps-theta.vercel.app**
(project `trip-maps`, repo `quangtrandao/trip-maps`, production branch `main`;
pushing to `main` redeploys).

The old `china-trip-map-omega` and `japan-trip-map-olive` projects 308-redirect
here with their trip pre-selected (`?trip=china`, `?trip=japan`). The China
project is not Git-linked, so its redirect lives in a direct deployment; to
change it, edit the redirect and redeploy that project.

## Notes

- This project remains separate from `netherlands-trip`; neither imports the
  other's data or assets. Only the shared shell design and UEB-SITE logo
  lockups were mirrored.
- The CARTO key is embedded in the page. It is public and not domain-locked.
- China's 70 photos (50 place + 20 dish) are stored under `src/img/china/` and
  were downloaded from Wikimedia Commons; see `src/img/CREDITS-wikimedia.txt`
  for every file, author and licence. Dish photos are illustrative.
- Rail polylines are approximate station chains, not survey-grade shapes.
- Route geometry for road legs is upgraded from the public OSRM demo server
  after the first draw; failures fall back to a straight line.
