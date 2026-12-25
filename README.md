# Trip Maps

One static Leaflet app for every trip, with a toggle between destinations and a
shared shell (each journey keeps its own data and assets).

- **China** — Guangzhou 2: 6 nights (8–14 Apr 2027) at Atour Wuyangcun on Budget/Standard
  or Four Seasons Hotel Guangzhou on Premium, with mandatory Guangzhou and Shenzhen, plus
  optional Foshan & Shunde, Zhaoqing and Hong Kong (visa required). Budgets are for 2 adults
  + 1 infant (1 year) and include Hanoi ↔ Guangzhou airfare, timed for the week before Hung
  Kings' Commemoration Day to avoid the Canton Fair premium. Three tiers, 10 photos per
  place, restaurant suggestions and city activities.
- **Japan** — Hokuriku 2, November 2027 (Osaka → Gero Onsen → Takayama → Matsumoto → Tokyo)
- **Europe** — Italy & France, 24 nights, train only (Milan → Bologna → Genoa → Nice → Avignon →
  Lyon → Paris), 13 day trips, food-led, no driving

Each journey is generated from its own Notion database and lives as one data
block in `src/index.html`.

## Structure

- `src/index.html` — the whole app: styles, data registries, renderer
- `src/img/` — Japan's photos and China's photos (committed). China has 50
  place photos (`src/img/china/places/`, 10 per place)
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
  dark on-ground budget pill and **EN / VI** toggle. There is no institutional
  logo or branding anywhere in the interface.
- **Itinerary panel:** one base card per overnight stop, followed by day-trip
  cards grouped under their base; every card can jump to the map. On China,
  Guangzhou and Shenzhen are marked **Mandatory**, Foshan & Shunde, Zhaoqing and
  Hong Kong sit under **Optional day trips** (Hong Kong is rose and flagged
  **visa required**), and every card lists the tier hotel and room (Atour or
  Four Seasons), tier cost, delicacies with photos/average budgets, and activity
  options. Popup buttons jump back to the matching itinerary card.
- **Budget panel:** Japan/Europe keep the original per-person on-ground total
  with separate accommodation and transport estimates. China shows a family
  total for **2 adults + 1 infant (1 year)** with **Budget / Standard / Premium**
  tiers: party/route/date context, a plan brief, all-in total (Hanoi ↔ Guangzhou
  airfare + tier hotel + 2-adult on-ground + Premium restaurant top-up + infant
  extras + 2-adult day-trip travel + visas), six mini cards (seven on Premium),
  optional-trip toggles priced as all-in family add-ons (defaults change by
  tier), and a by-place-and-airfare table whose rows sum to the total. Tier and
  optional choices persist in `localStorage` (`tripmap_tier:<journey>`,
  `tripmap_optional:<journey>:<tier>`).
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

- **Hotels:** Budget and Standard use Atour Hotel Guangzhou Zhujiang New Town
  Wuyangcun (chosen for a first-timer: Wuyangcun metro about 90 m away, one stop
  to Zhujiang New Town, two stops to Canton Tower after changing to Line 3,
  short ride to the old town, foreign passports accepted). Published rate band
  ¥420–650/night maps to Budget ¥420 and Standard ¥520. **Premium switches to
  Four Seasons Hotel Guangzhou** in Zhujiang New Town: a 5-star hotel on floors
  74–98 of the IFC tower, a 5–8 minute walk from Zhujiang New Town metro (Lines
  3/5), beside Huacheng Square and the opera house, with a 69th-floor indoor
  pool, kids pool and cribs on request. Premium uses a Pearl River-View Room
  (61–70 m², 2 adults + 1 child) at about CN¥3,200/night including taxes; six
  nights = CN¥19,200.
- **Family, dining and airfare model:** costs in the China Budget tab are for 2
  adults + 1 infant (1 year), not per person. Airfare covers two adult round
  trips plus a lap infant at 10% of the adult fare (no seat; Vietnam Airlines and
  China Southern both price under-2s at 10%). Budget = economy saver
  CN¥2,050/adult, Standard = economy flexible CN¥2,450/adult, Premium = business
  saver CN¥5,100/adult. One room at the tier hotel is counted once; on-ground
  costs and rail tickets are counted for 2 adults; infant extras use
  CN¥50/80/120 per day × 7 days; Hong Kong visas are counted for all 3 travelers
  when selected. **Premium adds a dedicated restaurant top-up of CN¥500 per
  adult per day** (CN¥7,000 for 2 adults over 7 days) on top of on-ground
  spending. Place popups and itinerary cards remain per adult and are labelled
  accordingly.
- **Travel window and Canton Fair:** Hung Kings' Commemoration Day 2027 is
  Friday 16 April (the long weekend is 16–18 April). Canton Fair Spring 2027
  runs Phase 1 15–19 April, Phase 2 23–27 April and Phase 3 1–5 May, so the
  holiday weekend sits inside Phase 1 when Guangzhou hotels surge 1.6–2.1×. The
  plan therefore travels **8–14 April 2027** (6 nights, flying home on 14 April),
  the week before and ahead of both peaks. The fallback window is 6–12 May 2027,
  after Phase 3 ends on 5 May.
- **Status:** Guangzhou and Shenzhen are mandatory. Foshan & Shunde, Zhaoqing
  and Hong Kong are optional; Hong Kong carries `visa: true`, a rose marker/line
  and a separate visa note. Its HK$330 government fee (Hong Kong Immigration fee
  table, 2026) is charged per traveler (3 visas) and added only when Hong Kong
  is selected.
- **Tier totals (2 adults + 1 infant, incl. airfare):** Budget **$2,106**
  (Foshan & Shunde, Atour entry room), Standard **$3,316** (adds Zhaoqing, Atour
  executive room), Premium **$10,038** (adds Hong Kong, business-saver flights,
  Four Seasons Pearl River-View Room and the CN¥7,000 restaurant top-up).
  Standard with Hong Kong added is **$3,938**; optional add-ons are $139
  (Shunde), $173 (Zhaoqing) and $622 (Hong Kong) at Standard. Each tier changes
  airfare, hotel/room, on-ground budget (including the Premium restaurant
  top-up), rail class and the food/activity items marked “For {tier}”. Users can
  still add or remove any optional trip.
- **Child rules and assumptions:** China Railway carries one child under 6 free
  per ticketed adult when no separate seat is taken, so rail tickets count 2
  adults only. The family shares one room (Atour or Four Seasons) and should
  request a crib when booking. Airfare and hotel prices are estimates; book
  flights 6–8 weeks ahead.
- **Rail facts in About:** 50,000+ km of high-speed rail in operation at the end
  of 2025 (over 70% of the world total), Fuxing trains at 350 km/h, Guangzhou
  South → Shenzhen North from CN¥75 (~35 min), Guangzhou South → Hong Kong West
  Kowloon from CN¥215 (~48 min). Fares and journey times were checked in
  December 2026 against 12306 and Trip.com; they are planning estimates, not
  live quotes.
- **Dish and price notes:** dish photos are illustrative Wikimedia Commons
  images; restaurant average budgets and activity prices in listings are
  per-person estimates. Mainland China entry documents (visa or visa-free
  eligibility for your passport) are not included. Check opening hours, prices,
  infant fares and visa rules before booking.

## Adding a destination

1. Add one entry to `JOURNEYS` in `src/index.html` with:
   `title, titleVi, sub, subVi, label, labelVi, notionUrl, currency{code,symbol,locale}, map{center,zoom,fitInclude}, defaultBase, baseLayers[], staySelector, stops[], trips[], rail{}, fallbacks{}` (and `periods{}`/`periodsVi{}` when `staySelector` is `"stops"`).
   Every stop and day trip needs `actVi`, `tnVi` when it has `tn`, and `cVi`
   for Chinese city names. Transport `t` must exist in `MODES`. Keep
   `baseLayers` to `["voyager"]` and `defaultBase` to `"voyager"`.
   For a tiered, status-coloured journey (as China), also add `tiers{budget,
   standard, premium}` with `label/labelVi/desc/descVi`, `tierOrder`,
   `defaultTier`, `tierIncludes{budget[],standard[],premium[]}`,
   `statusColors{mandatory,optional,visa}`, `party{adults,children,infants,
   label/labelVi,short/shortVi,pill/pillVi,infantDaily{...}}`,
   `airfare{route/routeVi,dates/datesVi,infantRate,note/noteVi,tiers{...}}`,
   optional `hideMode: true`, and
   `about{appealTitle/appealTitleVi/appealLead/appealLeadVi,rail{...}}`. Every
   stop/trip then needs `status` (bases must be mandatory), 10+ `pics`,
   `appeal`/`appealVi`, `tiers.<id>{b, ac + room/roomVi on bases | tc on trips}`,
   `food[]` (`dish, dishVi, place, placeVi, avg, cur, tiers, pic, note/noteVi`)
   and `activities[]` (`cat, name, nameVi, detail/detailVi, price, priceMax?,
   cur, tiers`). Optional trips may add `visa: true`, `visaFee{amount,cur}` and
   `visaNote`/`visaNoteVi`. Tier objects may add `dining` (CN¥ per adult per
   day), and a base tier can override the hotel with
   `acc/accVi/accShort/accShortVi/hu`.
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
About appeal/rail sections (260 checks at the time of writing).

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
  other's data or assets. Only the shared shell design was mirrored; the trip
  planner carries no institutional branding.
- The CARTO key is embedded in the page. It is public and not domain-locked.
- China's 70 photos (50 place + 20 dish) are stored under `src/img/china/` and
  were downloaded from Wikimedia Commons; see `src/img/CREDITS-wikimedia.txt`
  for every file, author and licence. Dish photos are illustrative.
- Rail polylines are approximate station chains, not survey-grade shapes.
- Route geometry for road legs is upgraded from the public OSRM demo server
  after the first draw; failures fall back to a straight line.
