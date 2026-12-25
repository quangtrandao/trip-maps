# China journey: status, tiers, food and activities — design

Date: 2026-12-24
Status: implemented in the China journey of `src/index.html`

## Intent

Make the China trip useful for planning rather than only browsing: show what is
essential and what is optional, make Hong Kong's visa and cost visible, give
every place enough pictures to judge it, show what to eat and what to do, and
let one budget model answer "what does this trip cost at my level?".

Japan and Europe are out of scope and keep their existing transport palette,
budget wording and six-photo About carousel.

## What changed

1. **Mandatory / optional / visa status**
   - Guangzhou (base) and Shenzhen are `status: "mandatory"`; Foshan & Shunde,
     Zhaoqing and Hong Kong are `status: "optional"`.
   - China sets `hideMode: true` and `statusColors` (orange `#e8590c`,
     green `#2f9e44`, rose `#c2255c`). Map markers, dashed lines, legend,
     popup badges and itinerary cards use these colours instead of transport
     families. Transport type is no longer displayed on China lines, legs or
     cards.
   - Hong Kong adds `visa: true`, `visaFee: { amount: 330, cur: "HKD" }` and a
     bilingual visa note. Its fee is added only when Hong Kong is in the plan.

2. **10-photo pool per place**
   - 50 place photos (10 × Guangzhou, Shenzhen, Foshan & Shunde, Zhaoqing, Hong
     Kong) are committed under `src/img/china/places/`; 20 dish photos are under
     `src/img/china/food/`. All were downloaded from Wikimedia Commons and are
     credited with author and licence in `src/img/CREDITS-wikimedia.txt`.
   - The About carousel uses two photos from each place (10 total) on China.

3. **Atour base**
   - Base hotel: Atour Hotel Guangzhou Zhujiang New Town Wuyangcun. It was chosen
     for a first-timer because Wuyangcun metro is about 90 m away, Zhujiang New
     Town is one stop on Line 5, Canton Tower is one more stop after changing to
     Line 3, old-town sights are a short ride, and the hotel accepts foreign
     passports. Published rate band ¥420–650/night maps to the three tier rates.

4. **Delicacies, restaurant budgets and activity options**
   - Every place has `food[]`: dish, restaurant, average spend per person with
     currency, tier fit, photo and a short note (e.g. Dao Tao Ju dim sum in
     Guangzhou; Fan Lou, Baheli hotpot, Shajing oysters, Heytea milk tea and
     Baker & Spice bakery in Shenzhen; Minxin double-skin milk in Shunde;
     Guozheng zongzi and Beijiang river fish in Zhaoqing; cha chaan teng milk
     tea, egg tarts, wonton noodles and roast goose in Hong Kong).
   - Every place has `activities[]` across categories: sightseeing, culture,
     mall, technology, excursion, nature, family, nightlife and food crawl.
     Items are priced per person in CNY or HKD and tagged with tier fit.
   - Popups and itinerary cards show cost and key facts first, then the food
     and activity lists. Items matching the active tier are highlighted.

5. **Three budget tiers**
   - `tiers`: Budget, Standard, Premium with descriptions, Atour room, on-ground
     cost per place, and one-way day-trip travel cost per tier.
   - Trip total is all-in per person: on-ground + Atour (6 nights) + return
     day-trip travel + visa fees. The top pill follows the active tier.
   - `tierIncludes` supplies defaults:
     - Budget → Foshan & Shunde only (total 6,106 CNY ≈ $896 / 23,569,160 ₫)
     - Standard → Foshan & Shunde, Zhaoqing (10,004 CNY ≈ $1,468 / 38,615,440 ₫)
     - Premium → all three optional trips incl. Hong Kong (≈ $2,800 / 73,641,500 ₫)
   - Optional trips remain toggles; each tier remembers its own selection in
     `localStorage`, and adding Hong Kong to Standard shows the real +$290
     all-in change (on-ground + return travel + HK$330 visa).

6. **About**
   - Adds "What makes it appealing to visit" with a tourism-appeal paragraph for
     all five places, and "Why China's high-speed rail makes this easy" with
     network/speed/fare stats, booking/border tips and a source line.

## Data shape (China-only fields)

```js
china: {
  hideMode: true,
  statusColors: { mandatory: "#e8590c", optional: "#2f9e44", visa: "#c2255c" },
  tiers: { budget: {...}, standard: {...}, premium: {...} },
  tierOrder: ["budget", "standard", "premium"],
  defaultTier: "standard",
  tierIncludes: { budget: [...], standard: [...], premium: [...] },
  stops: [{ status, tiers: { budget: { b, ac, room, roomVi }, ... }, food: [], activities: [], appeal, appealVi, ... }],
  trips: [{ status, visa, visaFee, visaNote, visaNoteVi, tiers: { budget: { b, tc }, ... }, ... }],
  about: { appealTitle, appealTitleVi, appealLead, appealLeadVi, rail: { title, lead, stats, tips, tipsVi, source } }
}
```

`scripts/check.mjs` enforces the schema, 10-picture minimum, tier fit keys,
food/activity image and currency resolution, optional-trip references, and the
appeal/rail strings. Non-tiered journeys are unchanged.

## Sources checked (December 2026)

- Atour Wuyangcun rate band, metro proximity and passport acceptance:
  Visit Guangzhou hotel list; Trip.com room sizes.
- Hong Kong visa fee HK$330 and about four weeks' processing: Hong Kong
  Immigration Department fee tables (updated 08-04-2026).
- Rail fares/times: 12306 / Trip.com route pages (Guangzhou South → Shenzhen
  North ¥75, ~35 min; → Zhaoqing East ~¥40–65, ~40 min; → Hong Kong West
  Kowloon ¥215, ~48 min).
- High-speed network: 50,000+ km in operation at end-2025, over 70% of the world
  total; Fuxing 350 km/h (China State Railway / Xinhua).
- Restaurant and activity prices are per-person planning estimates.

## Non-goals

- Not a live booking or exchange-rate engine.
- No change to Japan/Europe colours, wording, photos or tests.
- No user accounts; tier and optional preferences stay in local storage.

## Addendum: family budget and Hanoi–Guangzhou airfare (same day)

The China budget is now the all-in total for **2 adults + 1 infant (1 year)** and
includes round-trip airfare from Hanoi (HAN) to Guangzhou (CAN), rather than a
per-person on-ground figure.

- **Travel window:** 8–14 April 2027 (6 nights, fly home 14 April). Hung Kings'
  Commemoration Day is Friday 16 April 2027, so the 16–18 April long weekend sits
  inside Canton Fair Phase 1 (15–19 April, when Atour rates surge 1.6–2.1×).
  Going the week before avoids both the holiday peak and the fair; the fallback
  window is 6–12 May 2027, after Phase 3 ends on 5 May.
- **Airfare:** 2 adult round trips + 1 lap infant at 10% of the adult fare
  (confirmed in Vietnam Airlines' Infants and Children rules; China Southern
  also uses 10% for under-2s without a seat). Tier fares per adult: Budget
  CN¥2,050 economy saver, Standard CN¥2,450 economy flexible, Premium CN¥5,100
  business saver, based on Vietnam Airlines' published Hanoi–Guangzhou round
  trips (economy ~7.9–9.5M VND, business ~20.4M VND) and typical April fares.
- **Family scaling:** on-ground costs × 2 adults; one Atour room for 6 nights;
  infant extras CN¥50/80/120 per day × 7 days; day-trip travel × 2 adults;
  Hong Kong visas × 3 travelers (adults + infant) when Hong Kong is selected.
  China Railway carries one under-6 child free without a seat.
- **Totals (USD, all-in incl. airfare):** Budget $2,106, Standard $3,316,
  Premium $6,765. Standard + Hong Kong = $3,938.
- **UI:** Budget tab now shows the party, route and dates, six mini cards
  (airfare, Atour room, on-ground for 2 adults, infant extras, day-trip travel,
  visa fees), optional add-ons priced for the family, and a by-place-and-airfare
  table whose rows sum to the total. Place popups and itinerary cards remain
  per adult and say so.
- **Sources checked (Dec 2026):** Vietnam Airlines Infants and Children; China
  Southern infant FAQ; official Canton Fair 2027 dates; Vietnam Airlines
  Hanoi–Guangzhou fares; China Railway 12306 child rule; Visit Guangzhou
  Canton Fair hotel surge guide.

## Premium recalibration: Four Seasons + restaurant top-up

Budget and Standard remain at Atour Wuyangcun. Premium now changes both hotel
and dining:

- **Hotel:** Four Seasons Hotel Guangzhou, Zhujiang New Town — 5-star hotel on
  floors 74–98 of the IFC tower, 5–8 minutes' walk to Zhujiang New Town metro
  (Lines 3/5), beside Huacheng Square and the opera house, 69th-floor indoor
  pool, kids pool, cribs on request. Room: Pearl River-View Room (61–70 m²,
  occupancy 2 adults + 1 child) at an estimated **CN¥3,200/night including
  taxes**; 6 nights = **CN¥19,200** (about $2,818). April 2027 references sit
  around $382–558/night before/around taxes; confirm the live rate and crib.
- **Restaurant top-up:** CN¥500 per adult per day × 2 adults × 7 days =
  **CN¥7,000** (about $1,027), separate from the existing CN¥8,600/adult
  on-ground premium spending. This is for Four Seasons dining, dim sum and
  signature Cantonese restaurants.
- **New Premium total:** 2 adults + 1 infant, all-in including airfare, Four
  Seasons, Hong Kong visa, business rail and restaurant top-up =
  **$10,038 / 264,002,100 ₫** (up from $6,765). Budget $2,106 and Standard
  $3,316 are unchanged.
- **UI/data:** base tier overrides (`acc`, `accVi`, `accShort`, `accShortVi`,
  `hu`) switch the hotel label, link, room cost, night count and About timeline
  by tier; `tiers.<id>.dining` drives the restaurant top-up. Premium shows
  seven mini cards (the seventh spans the row) and a base/airfare table row
  that includes the Four Seasons stay and dining top-up.
