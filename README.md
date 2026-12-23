# Trip Maps

One static Leaflet app for every trip, with a toggle between destinations and the same
shell as the Netherlands study-trip app (without sharing its data or project).

- **China** — Guangzhou 2 (Guangdong base, day trips to Foshan, Shenzhen, Zhaoqing, Hong Kong)
- **Japan** — Hokuriku 2, November 2027 (Osaka → Gero Onsen → Takayama → Matsumoto → Tokyo)
- **Europe** — Italy & France, 24 nights, train only (Milan → Bologna → Genoa → Nice → Avignon →
  Lyon → Paris), 13 day trips, food-led, no driving

Each journey is generated from its own Notion database and lives as one data
block in `src/index.html`.

## Structure

- `src/index.html` — the whole app: styles, data registries, renderer
- `src/img/` — Japan's photos and the UEB-SITE EN/VI logos (committed). China's
  and Europe's photos are hotlinked from Wikimedia Commons (`wf()` in the data
  block), so they are not in the repo.
- `scripts/check.mjs` — validates every journey's data and the UI string table
- `scripts/smoke.mjs` — headless-browser checks for rendering, panels, language,
  budget, popups and the journey toggle
- `docs/superpowers/` — design and implementation plans

## Interface

The shell follows the Netherlands trip's current layout:

- **Top bar:** brand pill (`Trip Maps` + current trip and dates), destination
  tabs (**China / Japan / Europe**), panel tabs (**Itinerary / Budget / About**),
  dark on-ground budget pill, **EN / VI** toggle and the UEB-SITE logo (English
  and Vietnamese lockups).
- **Itinerary panel:** one base card per overnight stop, followed by green
  day-trip cards grouped under their base; every card can jump to the map.
  Popup buttons jump back to the matching itinerary card.
- **Budget panel:** on-ground total, separate accommodation and transport
  estimates, expandable base/day-trip categories, a by-stop table and notes.
- **About panel:** six-photo trip carousel, quick facts, map key, route
  timeline, good-to-know notes and exchange rates.
- **Map:** full-screen CARTO Voyager only (the old floating layer switcher is
  gone). Base stops are large orange-ring markers; day trips are smaller dark
  markers with dashed routes. Click a marker or line for a 420px photo card;
  hover a line for the transport, time and cost tooltip. On phones the legend
  collapses behind a **Legend** button, the top bar uses three compact rows and
  the panel becomes a bottom sheet.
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
- `FAMILIES` holds the one palette shared by all trips (high-speed, express,
  regional, urban, bus/road); `MODES` maps each transport name to a family, so
  a colour means the same thing everywhere and the legend lists families.
  Main legs are solid; day trips keep their transport colour and are dashed.

## Adding a destination

1. Add one entry to `JOURNEYS` in `src/index.html` with:
   `title, titleVi, sub, subVi, label, labelVi, notionUrl, currency{code,symbol,locale}, map{center,zoom,fitInclude}, defaultBase, baseLayers[], staySelector, stops[], trips[], rail{}, fallbacks{}` (and `periods{}`/`periodsVi{}` when `staySelector` is `"stops"`).
   Every stop and day trip needs `actVi`, `tnVi` when it has `tn`, and `cVi`
   for Chinese city names. Transport `t` must exist in `MODES`. Keep
   `baseLayers` to `["voyager"]` and `defaultBase` to `"voyager"`.
2. Run `node scripts/check.mjs` and `node scripts/smoke.mjs`.
3. Commit and push — the destination tabs build themselves from the registry keys.

## Check and test

```bash
node scripts/check.mjs   # data validation, no dependencies
node scripts/smoke.mjs   # headless Edge + CDP, needs internet for Leaflet CDN
```

`smoke.mjs` looks for Microsoft Edge; override with
`TRIPMAPS_EDGE=/path/to/browser`.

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
- Rail polylines are approximate station chains, not survey-grade shapes.
- Route geometry for road legs is upgraded from the public OSRM demo server
  after the first draw; failures fall back to a straight line.
