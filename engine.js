// ============================================================
// RECOMMENDATION ENGINE — deterministic, inspectable.
// No ML, no black box: safety gate → season filter → condition
// match → rank. Every weight is a named constant below.
// ============================================================

// Hand-tuned base quality per spot+species: how good this water is
// when everything aligns (A = trophy/standout, B = solid, C = fallback).
const QUALITY = {
  "needles":          { kingfish: "A", snapper: "A" },
  "miners":           { kingfish: "A", snapper: "B" },
  "katherine":        { snapper: "B", trevally: "B" },
  "manofwar":         { kingfish: "B", snapper: "B" },
  "kaikoura-west":    { snapper: "B", kingfish: "C" },
  "broken":           { snapper: "B", kingfish: "B", trevally: "B" },
  "west-50":          { snapper: "A" },
  "whanga-entrance":  { snapper: "B" },
  "okupu":            { snapper: "C" },
  "tryphena-heads":   { snapper: "B", kingfish: "C" },
  "cape-barrier":     { kingfish: "A", snapper: "B", hapuku: "B" },
  "colville-edge":    { kingfish: "A", snapper: "B" },
  "medlands-gutters": { snapper: "B" },
  "awana-reefs":      { snapper: "A", kingfish: "B" },
  "rakitu":           { kingfish: "A", snapper: "B" },
  "whangapoua":       { snapper: "B" },
  "east-drop":        { hapuku: "A", gamefish: "A" },
  "cradock":          { snapper: "B" },
};
const GRADE_SCORE = { A: 30, B: 18, C: 8 };

const W = {                 // scoring weights (points)
  tideMatch: 22,            // preferred tide phase overlaps the window
  tideMoving: 10,           // water is at least moving
  dawnDusk: 16,             // window overlaps first/last light for dawn/dusk biters
  lightWind: 8,             // under ~12kn at the spot
  offshoreWind: 6,          // wind blowing off the land at the spot
  calmSea: 6,               // effective wave well under the spot's limit
  seasonCore: 6,            // mid-season for the species
  comfortMargin: -14,       // near the safety limit → penalty
};

const COMFORT = {
  sheltered: { wave: 0.8, wind: 15 },
  typical:   { wave: 1.5, wind: 20 },
  hardened:  { wave: 2.2, wind: 27 },
};
const ROUTE_ALLOWANCE = { low: 1.6, med: 1.25, high: 1.0 };

const SECTORS = ["N","NE","E","SE","S","SW","W","NW"];
function dirToSector(deg) { return SECTORS[Math.round(((deg % 360) + 360) % 360 / 45) % 8]; }

// --- Can you actually get the boat in (and back out) from here today? ---
// Checked across 6am–3pm so the retrieve is considered, not just the launch.
function launchViable(id, hoursBySide) {
  const L = LAUNCHES[id];
  if (!L) return { ok: false, why: "unknown launch" };
  if (L.kind === "all-weather") return { ok: true };
  const side = L.kind === "beach-east" ? "east" : "west";
  const hs = (hoursBySide[side] || []).filter(h => { const x = h.t.getHours(); return x >= 6 && x <= 15; });
  if (!hs.length) return { ok: true };
  const maxSwell = Math.max(...hs.map(h => h.swellH));
  if (L.kind === "beach-east") {
    if (maxSwell > 1.0) return { ok: false, why: `Medlands surf launch is out (east swell up to ${maxSwell.toFixed(1)}m)` };
    const onshore = hs.some(h => ["NE","E","SE"].includes(dirToSector(h.windDir)) && h.windKn > 14);
    if (onshore) return { ok: false, why: "Medlands is out (fresh onshore wind on the beach)" };
  }
  if (L.kind === "west") {
    const onshore = hs.some(h => ["S","SW","W"].includes(dirToSector(h.windDir)) && h.windKn > 22);
    if (onshore) return { ok: false, why: "Blind Bay launch will be ugly in this south-westerly — Fitzroy is the safe ramp" };
  }
  return { ok: true };
}

// --- Sun times (NOAA approximation, good to a couple of minutes) ---
function sunTimes(date, lat, lon) {
  const rad = Math.PI / 180;
  const dayMs = 86400000;
  const J1970 = 2440588, J2000 = 2451545;
  const toJulian = (d) => d.valueOf() / dayMs - 0.5 + J1970;
  const fromJulian = (j) => new Date((j + 0.5 - J1970) * dayMs);
  const n = Math.round(toJulian(date) - J2000 - 0.0009 - lon / 360 * -1);
  const solarNoonJ = J2000 + 0.0009 + -lon / 360 + n + 0.0053 * Math.sin(rad * (357.5291 + 0.98560028 * (J2000 + n - 2451545)));
  const M = rad * (357.5291 + 0.98560028 * (solarNoonJ - J2000));
  const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + rad * 102.9372 + Math.PI;
  const dec = Math.asin(Math.sin(L) * Math.sin(rad * 23.4397));
  const noon = solarNoonJ + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
  const h0 = rad * -0.83;
  const cosH = (Math.sin(h0) - Math.sin(rad * lat) * Math.sin(dec)) / (Math.cos(rad * lat) * Math.cos(dec));
  if (cosH < -1 || cosH > 1) return null;
  const Hh = Math.acos(cosH) / (2 * Math.PI);
  return { sunrise: fromJulian(noon - Hh), sunset: fromJulian(noon + Hh) };
}

// --- Tide analysis from an hourly sea-level series ---
function tideExtremes(times, levels) {
  const ex = [];
  for (let i = 1; i < levels.length - 1; i++) {
    if (levels[i] >= levels[i-1] && levels[i] > levels[i+1]) ex.push({ t: times[i], type: "high", level: levels[i] });
    if (levels[i] <= levels[i-1] && levels[i] < levels[i+1]) ex.push({ t: times[i], type: "low",  level: levels[i] });
  }
  return ex;
}
function tideStateAt(extremes, t) {
  let prev = null, next = null;
  for (const e of extremes) { if (e.t <= t) prev = e; else { next = e; break; } }
  if (!prev || !next) return null;
  const frac = (t - prev.t) / (next.t - prev.t);
  const rising = prev.type === "low";
  const hoursSince = (t - prev.t) / 3600000;
  const rate = Math.sin(Math.PI * Math.min(Math.max(frac, 0), 1)); // 0 at slack, 1 mid-tide
  return { rising, hoursSinceLow: rising ? hoursSince : null, hoursSinceHigh: rising ? null : hoursSince, rate, prev, next };
}

// --- Effective sea state at a spot for one forecast hour ---
function effectiveSea(spot, hour) {
  const swellDirSector = dirToSector(hour.swellDir);
  const windSector = dirToSector(hour.windDir);
  const sh = spot.exposure.shelter;
  const swellBlocked = spot.exposure.shelteredFrom.includes(swellDirSector);
  const swellEff = hour.swellH * (swellBlocked ? (1 - sh) : 1);
  const windBlocked = spot.exposure.shelteredFrom.includes(windSector);
  const fetchFactor = Math.min(1, (spot.exposure.fetchKm || 20) / 40);
  let chop = Math.max(0, (hour.windKn - 6) * 0.05) * fetchFactor;
  if (windBlocked) chop *= (1 - sh);
  const wave = Math.sqrt(swellEff * swellEff + chop * chop);
  return { wave, swellEff, chop, windKn: hour.windKn, windSector, swellDirSector };
}

// --- Score one spot for one species on one day ---
// hours: array of {t: Date, windKn, windDir, swellH, swellDir, swellPeriod}
function scoreSpot(spot, speciesKey, hours, extremes, sun, comfort, launches, dayOffset) {
  const sp = spot.species[speciesKey];
  if (!sp) return null;
  const month = hours[Math.floor(hours.length / 2)].t.getMonth() + 1;
  if (Array.isArray(sp.months) && !sp.months.includes(month)) return null;

  const grade = (QUALITY[spot.id] || {})[speciesKey] || "C";
  // closest viable launch for this spot
  let route = null, launch = null;
  for (const Lid of launches) {
    const r = spot.routes[Lid];
    if (!r) continue;
    if (!route || r.min < route.min) { route = r; launch = Lid; }
  }
  if (!route) return null;
  const limitWave = Math.min(spot.maxWave, comfort.wave * ROUTE_ALLOWANCE[route.exp] / 1.6 * 1.6); // spot limit and comfort
  const comfortWave = comfort.wave * (ROUTE_ALLOWANCE[route.exp] / 1.6);
  const hardWave = Math.min(spot.maxWave, comfortWave * 1.6);
  const hardWind = Math.min(spot.maxWindKn, comfort.wind * 1.15);

  // score each daylight-ish hour
  const scored = [];
  for (const h of hours) {
    const hh = h.t.getHours();
    if (hh < 5 || hh > 20) continue;
    const sea = effectiveSea(spot, h);
    const tide = tideStateAt(extremes, h.t.valueOf());
    if (!tide) continue;

    // hard gate per hour
    const safe = sea.wave <= hardWave && h.windKn <= hardWind;

    let s = 0;
    // tide preference
    if (sp.tide === "any") s += W.tideMoving * 0.6;
    else if (sp.tide === "moving") s += tide.rate * (W.tideMatch * 0.8);
    else if (sp.tide === "incoming" && tide.rising) {
      s += W.tideMoving * tide.rate;
      if (sp.tideHours) {
        const [a, b] = sp.tideHours;
        if (tide.hoursSinceLow >= a && tide.hoursSinceLow <= b) s += W.tideMatch;
      } else s += W.tideMatch * 0.7;
    }
    else if (sp.tide === "outgoing" && !tide.rising) {
      s += W.tideMoving * tide.rate;
      if (sp.tideHours) {
        const [a, b] = sp.tideHours;
        if (tide.hoursSinceHigh >= a && tide.hoursSinceHigh <= b) s += W.tideMatch;
      } else s += W.tideMatch * 0.7;
    }
    // light windows — never recommend fishing in the dark:
    // allow from an hour before sunrise to an hour after sunset, no further
    if (sun) {
      const sr = sun.sunrise.getTime(), ss = sun.sunset.getTime(), t = h.t.getTime();
      if (t < sr - 1.25 * 3600000 || t > ss + 1.25 * 3600000) continue;
      const nearDawn = Math.abs(t - sr) < 2.2 * 3600000;
      const nearDusk = Math.abs(t - ss) < 2.2 * 3600000;
      if (sp.window === "dawn" && nearDawn) s += W.dawnDusk;
      if (sp.window === "dusk" && nearDusk) s += W.dawnDusk;
      if (sp.window === "dawnDusk" && (nearDawn || nearDusk)) s += W.dawnDusk;
      if (sp.window === "day" && t > sr && t < ss) s += W.dawnDusk * 0.4;
    }
    // sea quality
    if (h.windKn < 12) s += W.lightWind;
    if (spot.exposure.shelteredFrom.includes(sea.windSector)) s += W.offshoreWind;
    if (sea.wave < hardWave * 0.6) s += W.calmSea;
    if (sea.wave > hardWave * 0.85) s += W.comfortMargin * 0.6;
    scored.push({ h, s, sea, tide, safe });
  }
  if (!scored.length) return null;

  // best contiguous ~3h window of safe hours
  let best = null;
  for (let i = 0; i < scored.length; i++) {
    for (let len = 2; len <= 4; len++) {
      const slice = scored.slice(i, i + len);
      if (slice.length < 2) continue;
      if (!slice.every(x => x.safe)) continue;
      const avg = slice.reduce((a, x) => a + x.s, 0) / slice.length;
      if (!best || avg > best.avg) best = { avg, slice };
    }
  }
  if (!best) return { blocked: true, spot, speciesKey };

  const total = best.avg + GRADE_SCORE[grade] - route.min * 0.12 - dayOffset * 2;
  const wStart = best.slice[0].h.t, wEnd = new Date(best.slice[best.slice.length - 1].h.t.getTime() + 3600000);
  const midSea = best.slice[Math.floor(best.slice.length / 2)].sea;
  const midTide = best.slice[Math.floor(best.slice.length / 2)].tide;

  // confidence: margin to limits + forecast lead
  const seaMargin = 1 - midSea.wave / Math.max(hardWave, 0.1);
  let conf = "Worth a shot";
  if (seaMargin > 0.45 && dayOffset === 0 && best.avg > 30) conf = "Solid pick";
  if (seaMargin < 0.2 || best.avg < 18) conf = "Marginal";
  if (dayOffset > 0 && conf === "Solid pick") conf = "Solid, weather permitting";

  return { spot, speciesKey, total, window: [wStart, wEnd], sea: midSea, tide: midTide,
           route, launch, grade, conf, avg: best.avg, blocked: false };
}

// --- Why-today text: composed from the factors that actually fired ---
function whyText(r) {
  const sp = r.spot.species[r.speciesKey];
  const parts = [];
  if (sp.note) parts.push(sp.note);
  const t = r.tide;
  if (t) {
    if (sp.tide === "incoming" && t.rising) parts.push(`The tide floods through this window${sp.tideHours ? ` (${Math.round(t.hoursSinceLow)}h after low at its best)` : ""}.`);
    else if (sp.tide === "outgoing" && !t.rising) parts.push(`The ebb runs through this window, which is when this spot works.`);
    else if (sp.tide === "moving") parts.push(`Mid-tide flow peaks inside this window — moving water is what matters here.`);
  }
  const sea = r.sea;
  const seaWord = (w) => w < 0.3 ? "near-flat water" : `~${w.toFixed(1)}m`;
  if (r.spot.exposure.shelteredFrom.includes(sea.windSector)) {
    parts.push(`The ${sea.windSector} wind puts this water in the lee (${seaWord(sea.wave)} expected at the spot).`);
  } else if (sea.wave < 1.0) {
    parts.push(`Sea state should be comfortable (${seaWord(sea.wave)}).`);
  } else {
    parts.push(`Expect ~${sea.wave.toFixed(1)}m at the spot — within limits, but keep an eye on it.`);
  }
  return parts.slice(0, 3).join(" ");
}

// --- Day headline from what survived the gate ---
function headline(results, allBlocked, dayLabel, speciesLabel) {
  if (!results.length) {
    if (allBlocked > 0) return `Rough ${dayLabel} — no honest options. Sit it out.`;
    return speciesLabel ? `${speciesLabel} are quiet this time of year — try Anything` : `Out of season for that target — try Anything`;
  }
  if (results[0].conf === "Marginal") return `Marginal ${dayLabel} — one honest option, or sit it out`;
  const sides = new Set(results.slice(0, 6).map(r => r.spot.side));
  if (sides.size >= 3) return `Glamour ${dayLabel} — most of the island is an option`;
  if (sides.has("east") && !sides.has("west")) return `Rare one — fish the east side ${dayLabel}`;
  if (sides.has("west") || sides.has("north")) {
    if (results[0].conf === "Marginal") return `Marginal ${dayLabel} — sheltered water only`;
    return `Fish the ${[...sides][0] === "north" ? "north-west" : "west"} side ${dayLabel}`;
  }
  if (sides.has("south")) return `The southern end is the call ${dayLabel}`;
  return `Options are limited ${dayLabel} — pick carefully`;
}

// --- Top-level: rank for a day + species selection ---
function recommend(spots, hoursBySide, extremes, sun, opts) {
  const comfort = COMFORT[opts.comfort] || COMFORT.typical;
  const wanted = opts.species === "anything"
    ? ["snapper", "kingfish", "hapuku", "trevally", "gamefish"]
    : [opts.species];
  // which of the user's launches can actually be used today?
  const launchNotes = [];
  const viableLaunches = [];
  for (const Lid of (opts.launches || ["fitzroy"])) {
    const v = launchViable(Lid, hoursBySide);
    if (v.ok) viableLaunches.push(Lid); else launchNotes.push(v.why);
  }
  const results = [], blocked = [];
  for (const spot of spots) {
    const hours = hoursBySide[spot.point] || hoursBySide.west;
    let bestForSpot = null;
    for (const sk of wanted) {
      const r = scoreSpot(spot, sk, hours, extremes, sun, comfort, viableLaunches, opts.dayOffset);
      if (!r) continue;
      if (r.blocked) { blocked.push(r); continue; }
      if (!bestForSpot || r.total > bestForSpot.total) bestForSpot = r;
    }
    if (bestForSpot) results.push(bestForSpot);
  }
  // when the two forecast models disagree, no pick gets to claim "solid"
  if (opts.modelSplit) {
    for (const r of results) if (r.conf.startsWith("Solid")) r.conf = "Worth a shot — models disagree";
  }
  results.sort((a, b) => b.total - a.total);
  // geographic spread: don't return three picks from the same corner
  const picks = [];
  for (const r of results) {
    if (picks.length >= 3) break;
    if (picks.length && picks.filter(p => p.spot.side === r.spot.side).length >= 2) continue;
    picks.push(r);
  }
  for (const r of results) { if (picks.length >= 3) break; if (!picks.includes(r)) picks.push(r); }
  const spLabel = opts.species !== "anything" ? (SPECIES_META[opts.species] || {}).label : null;
  return { picks, all: results, blockedCount: blocked.length,
           launchNotes, viableLaunches,
           headline: viableLaunches.length === 0
             ? `No safe way to launch ${opts.dayOffset === 0 ? "today" : "tomorrow"} from your ramps`
             : headline(results, blocked.length, opts.dayOffset === 0 ? "today" : "tomorrow", spLabel) };
}
