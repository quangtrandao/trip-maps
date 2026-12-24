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
