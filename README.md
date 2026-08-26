# Aotea — Where should I fish?

A single-purpose PWA for Great Barrier Island: open it, get told where to fish today, close it.

## Run it

`dist/index.html` is the whole app — one self-contained file. Open it in any browser, or host it anywhere static (GitHub Pages, Netlify, Cloudflare Pages — drag the `dist/` folder in). Served over HTTPS it installs to a phone home screen and works offline with the morning's cached forecast (`manifest.webmanifest` + `sw.js` handle that).

Live wind, swell and tide-curve data comes client-side from Open-Meteo (free, no key). If the fetch fails — offline, or in a sandboxed preview — the app falls back to a clearly-labelled sample day so the reasoning still demonstrates.

## How it decides

No AI at runtime, no black box. `src/data.js` is a curated library of ~18 real fishing areas, each encoded with structure, depth, species-by-season rules, preferred tide phase and why, exposure by wind/swell direction, and run time from each harbour. `src/engine.js` scores that library against the day: hard safety gate first (effective sea state at the spot *and* on the route, against your comfort profile), then season, then tide-window × daylight matching. Every weight is a named constant at the top of the file. The "why today" text is composed from the factors that actually fired.

**The spot library is the product.** Edit `data.js` ruthlessly — correct depths, tides, exposure calls from real experience; every fix makes the recommendations smarter. Rebuild with `python3 build.py`.

## Confidence is earned, not asserted

The app queries two independent global models (ECMWF and GFS via Open-Meteo) and compares their wind picture for each day. When they agree, "Solid pick" means something; when they diverge, every pick is capped at "Worth a shot — models disagree" and a note says to re-check in the evening. Best-effort: if the extra calls fail, the app just says less, never more.

## The verdict loop

After a trip, open the spot you fished and tap "Pick was right" or "Pick was wrong" (plus an optional one-line why). Verdicts live on the device, show in Settings, and "Copy verdicts" exports them as text to paste into a Claude session — wrong verdicts clustering on a spot mean its rules in `data.js` are wrong, and that's how they get fixed. This is deliberately not catch logging; it's quality control on the library.

## Honesty notes (what's approximate)

- Tide curve is Open-Meteo's modelled sea level, not a LINZ gauge — timing good to ~minutes, fine for bite windows, not for navigation.
- No live current data exists for these waters — current logic is qualitative, encoded per spot.
- The map coastline is stylised (anchored to real coordinates). Swap `COAST_MAIN` in `src/map.js` for LINZ coastline GeoJSON when wanted — nothing else changes.
- Protected-zone boundaries (Little Barrier & Mokohīnau HPAs, Cradock SPA) are indicative circles — replace with DOC's published GPX before relying on them near a boundary.
- Not a navigation or safety tool. The skipper's judgement always wins.

## Next (in order of value)

1. A curation session: walk the spot library and correct it from real experience (feed in exported verdicts).
2. Real protection boundaries: download DOC's three GPX files (doc.govt.nz → Hauraki Gulf marine protection maps) and hand them to Claude to replace the indicative circles.
3. Bathymetry-derived candidate spots (NIWA Hauraki Gulf 20m grid → slope/rugosity analysis) to find unnamed structure — hand Claude the grid download and it becomes new spot entries.
4. Real LINZ coastline geometry for the map.
5. Only then: full catch logging.
