// ============================================================
// FORECAST LAYER — Open-Meteo (free, no key) with an honest
// fallback: if live data can't be fetched, the app runs on a
// clearly-labelled sample day and says so.
// ============================================================

const POINT_ORDER = ["west", "east", "north", "south"];

function apiUrls() {
  const lats = POINT_ORDER.map(k => SAMPLE_POINTS[k].lat).join(",");
  const lons = POINT_ORDER.map(k => SAMPLE_POINTS[k].lon).join(",");
  const tz = "Pacific%2FAuckland";
  return {
    marine: `https://marine-api.open-meteo.com/v1/marine?latitude=${lats}&longitude=${lons}` +
      `&hourly=wave_height,wave_direction,swell_wave_height,swell_wave_direction,swell_wave_period,sea_level_height_msl` +
      `&timezone=${tz}&forecast_days=3`,
    wind: `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}` +
      `&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=kn&timezone=${tz}&forecast_days=3`,
  };
}

function parseHourly(marine, wind) {
  // both are arrays (multi-location) or single objects
  const mArr = Array.isArray(marine) ? marine : [marine];
  const wArr = Array.isArray(wind) ? wind : [wind];
  const bySide = {};
  POINT_ORDER.forEach((side, i) => {
    const m = mArr[i]?.hourly, w = wArr[i]?.hourly;
    if (!m || !w) return;
    const hours = m.time.map((t, j) => ({
      t: new Date(t),
      swellH: m.swell_wave_height?.[j] ?? m.wave_height?.[j] ?? 0,
      swellDir: m.swell_wave_direction?.[j] ?? m.wave_direction?.[j] ?? 0,
      swellPeriod: m.swell_wave_period?.[j] ?? 8,
      waveH: m.wave_height?.[j] ?? 0,
      windKn: w.wind_speed_10m?.[j] ?? 0,
      windDir: w.wind_direction_10m?.[j] ?? 0,
      gustKn: w.wind_gusts_10m?.[j] ?? 0,
      seaLevel: m.sea_level_height_msl?.[j] ?? null,
    }));
    bySide[side] = hours;
  });
  return bySide;
}

async function fetchLive() {
  const { marine, wind } = apiUrls();
  const [mRes, wRes] = await Promise.all([
    fetch(marine, { signal: AbortSignal.timeout(12000) }),
    fetch(wind, { signal: AbortSignal.timeout(12000) }),
  ]);
  if (!mRes.ok || !wRes.ok) throw new Error("forecast fetch failed");
  const bySide = parseHourly(await mRes.json(), await wRes.json());
  if (!bySide.west || !bySide.west.some(h => h.seaLevel !== null)) throw new Error("no sea level data");
  return { bySide, mode: "live", fetched: new Date() };
}

// --- Sample day: deterministic, plausible late-winter pattern ---
// Clearly labelled in the UI. Exists so the app demonstrates its
// reasoning end-to-end even with no network (or inside a preview).
function demoData() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
  const mk = (side) => {
    const hours = [];
    for (let i = 0; i < 72; i++) {
      const t = new Date(start.getTime() + i * 3600000);
      const day = i / 24;
      // SW breeze 10-18kn easing on day 2; easterly swell 2m decaying
      const windKn = side === "east" ? 10 + 4 * Math.sin(i / 5) :
        14 + 4 * Math.sin(i / 6) - day * 2.5;
      const windDir = 215 + 15 * Math.sin(i / 9);
      const eSwell = Math.max(0.4, 2.1 - day * 0.5 + 0.2 * Math.sin(i / 7));
      const wChop = Math.max(0.3, 0.8 + 0.2 * Math.sin(i / 5) - day * 0.15);
      const swellH = side === "east" ? eSwell : side === "north" ? eSwell * 0.55 : side === "south" ? eSwell * 0.5 + 0.2 : wChop;
      const swellDir = side === "west" ? 225 : 80;
      // semidiurnal tide, ~12.42h, anchored so low tide sits mid-morning today
      const phase = ((t.getTime() / 3600000) % 12.42) / 12.42 * 2 * Math.PI;
      const seaLevel = 1.4 * Math.sin(phase - 2.1);
      hours.push({ t, swellH: +swellH.toFixed(2), swellDir, swellPeriod: side === "east" ? 11 : 6,
        waveH: +(swellH + 0.2).toFixed(2), windKn: +Math.max(4, windKn).toFixed(1),
        windDir, gustKn: +Math.max(6, windKn * 1.3).toFixed(1), seaLevel: +seaLevel.toFixed(2) });
    }
    return hours;
  };
  const bySide = {}; POINT_ORDER.forEach(s => bySide[s] = mk(s));
  return { bySide, mode: "sample", fetched: new Date() };
}

const FC_CACHE_KEY = "aotea-forecast-v1";
function cacheGet() {
  try {
    const raw = localStorage.getItem(FC_CACHE_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (Date.now() - obj.at > 6 * 3600000) return null; // stale after 6h
    const bySide = {};
    for (const k of Object.keys(obj.bySide)) bySide[k] = obj.bySide[k].map(h => ({ ...h, t: new Date(h.t) }));
    return { bySide, mode: "cached", fetched: new Date(obj.at) };
  } catch { return null; }
}
function cachePut(data) {
  try { localStorage.setItem(FC_CACHE_KEY, JSON.stringify({ at: Date.now(), bySide: data.bySide })); } catch {}
}

async function getForecast() {
  try {
    const live = await fetchLive();
    cachePut(live);
    return live;
  } catch (e) {
    const cached = cacheGet();
    if (cached) return cached;
    return demoData();
  }
}

// Slice a full multi-day series to one civil day (local time)
function dayHours(hours, dayOffset) {
  const now = new Date();
  const d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, 0, 0, 0);
  const d1 = new Date(d0.getTime() + 24 * 3600000);
  return hours.filter(h => h.t >= d0 && h.t < d1);
}
