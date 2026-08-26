// ============================================================
// UI — one screen: the map with the answer already on it.
// ============================================================

const $ = (sel) => document.querySelector(sel);

const state = {
  dayOffset: 0,
  species: "anything",
  moreOpen: false,
  forecast: null,
  result: null,
  profile: null,
  detail: null,
};

const PROFILE_KEY = "aotea-profile-v2";
let memProfile = null;
function loadProfile() {
  try { const raw = localStorage.getItem(PROFILE_KEY); if (raw) return JSON.parse(raw); } catch {}
  return memProfile;
}
function saveProfile(p) {
  memProfile = p;
  try { localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); } catch {}
}

// ---------- verdicts: the 30-second feedback loop ----------
// Not catch analytics. One tap after a trip: was the pick right?
// Wrong verdicts clustering on a spot mean its encoding is wrong.
const VERDICT_KEY = "aotea-verdicts-v1";
let memVerdicts = [];
function loadVerdicts() {
  try { const raw = localStorage.getItem(VERDICT_KEY); if (raw) return JSON.parse(raw); } catch {}
  return memVerdicts;
}
function saveVerdicts(v) {
  memVerdicts = v;
  try { localStorage.setItem(VERDICT_KEY, JSON.stringify(v)); } catch {}
}
function verdictDateKey() {
  const d = new Date(); d.setDate(d.getDate() + state.dayOffset);
  return d.toISOString().slice(0, 10);
}
function addVerdict(r, verdict, note) {
  const v = loadVerdicts().filter(x => !(x.date === verdictDateKey() && x.spotId === r.spot.id));
  v.push({ date: verdictDateKey(), spotId: r.spot.id, spot: r.spot.name,
           species: r.speciesKey, verdict, note: (note || "").slice(0, 300) });
  saveVerdicts(v);
}
function verdictExportText() {
  const v = loadVerdicts();
  if (!v.length) return "";
  return "Aotea trip verdicts (paste this to Claude to tune the spot library):\n" +
    v.map(x => `${x.date} · ${x.spot} · ${x.species} · ${x.verdict.toUpperCase()}${x.note ? " — " + x.note : ""}`).join("\n");
}

// ---------- compute ----------
function computeDay() {
  const fc = state.forecast;
  const hoursBySide = {};
  for (const k of Object.keys(fc.bySide)) hoursBySide[k] = dayHours(fc.bySide[k], state.dayOffset);
  // tide from the full west series (extremes need continuity across midnight)
  const west = fc.bySide.west;
  const extremes = tideExtremes(west.map(h => h.t.valueOf()), west.map(h => h.seaLevel ?? 0));
  const mid = hoursBySide.west[12] || hoursBySide.west[0];
  const sun = mid ? sunTimes(mid.t, -36.2, 175.4) : null;
  const p = state.profile;
  const modelSplit = fc.agreement && fc.agreement[state.dayOffset] === "split";
  state.result = recommend(SPOTS, hoursBySide, extremes, sun, {
    species: state.species, launches: p.launches, comfort: p.comfort, dayOffset: state.dayOffset,
    modelSplit,
  });
  state.result.modelSplit = modelSplit;
  state.hoursBySide = hoursBySide;
}

// ---------- helpers ----------
const fmtTime = (d) => d.toLocaleTimeString("en-NZ", { hour: "numeric", minute: "2-digit", hour12: true }).replace(" ", "").toLowerCase();
const fmtDay = (off) => off === 0 ? "today" : "tomorrow";

function conditionsLine() {
  const hb = state.hoursBySide;
  const at9 = (side) => (hb[side] || []).find(h => h.t.getHours() === 9) || (hb[side] || [])[0];
  const w = at9("west"), e = at9("east");
  if (!w || !e) return "";
  return `${dirToSector(w.windDir)} ${Math.round(w.windKn)}kn · west side ~${w.swellH.toFixed(1)}m · east swell ${e.swellH.toFixed(1)}m`;
}

function modeBadge() {
  const m = state.forecast.mode;
  if (m === "live") return `<span class="badge live">live · ${fmtTime(state.forecast.fetched)}</span>`;
  if (m === "cached") return `<span class="badge cached">offline · cached ${fmtTime(state.forecast.fetched)}</span>`;
  return `<span class="badge sample">sample day — live forecast unavailable here</span>`;
}

// ---------- map ----------
function renderMap() {
  const picks = state.result.picks;
  const pickIds = picks.map(p => p.spot.id);
  const viableIds = state.result.all.map(r => r.spot.id);
  let grid = "";
  for (let lon = 175.0; lon <= 175.7; lon += 0.1) {
    const [x1, y1] = project(MAP_BOUNDS.latN, lon), [x2, y2] = project(MAP_BOUNDS.latS, lon);
    grid += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="graticule"/>`;
  }
  for (let lat = -36.4; lat <= -35.9; lat += 0.1) {
    const [x1, y1] = project(lat, MAP_BOUNDS.lonW), [x2, y2] = project(lat, MAP_BOUNDS.lonE);
    grid += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="graticule"/>`;
  }
  let land = `<path d="${smoothPath(COAST_MAIN)}" class="land main"/>`;
  for (const isl of COAST_ISLANDS) land += `<path d="${smoothPath(isl.ring)}" class="land"/>`;

  let zones = "";
  for (const z of PROTECTED_ZONES) {
    const [x, y] = project(z.lat, z.lon);
    const r = z.rKm * 1000 / 111320 / ((MAP_BOUNDS.latN - MAP_BOUNDS.latS)) * MAP_H;
    zones += `<circle cx="${x}" cy="${y}" r="${r.toFixed(0)}" class="zone ${z.kind}"/>` +
      `<text x="${x}" y="${y + r + 16}" class="lbl zone-lbl" text-anchor="middle">${z.kind === "hpa" ? "no fishing" : "no bottom contact"}</text>`;
  }

  let labels = "";
  for (const L of MAP_LABELS) {
    const [x, y] = project(L.lat, L.lon);
    labels += `<text x="${x}" y="${y}" class="lbl ${L.cls}" text-anchor="${L.anchor}">${L.text}</text>`;
  }

  let home = "";
  const topLaunch = picks[0]?.launch;
  for (const Lid of state.profile.launches) {
    const L = LAUNCHES[Lid];
    const [hx, hy] = project(L.lat, L.lon);
    const usable = state.result.viableLaunches.includes(Lid);
    home += `<g class="home ${usable ? "" : "out"} ${Lid === topLaunch ? "top" : ""}" transform="translate(${hx},${hy})">
      <circle r="7"/><path d="M -4 1 L 0 -4 L 4 1 Z M -5 3 Q 0 6 5 3"/>${usable ? "" : `<line x1="-8" y1="-8" x2="8" y2="8"/>`}</g>`;
  }

  let marks = "";
  for (const spot of SPOTS) {
    const [x, y] = project(spot.lat, spot.lon);
    const pi = pickIds.indexOf(spot.id);
    if (pi >= 0) {
      marks += `<g class="pick pick-${pi + 1}" data-spot="${spot.id}" transform="translate(${x},${y})">
        <circle class="halo" r="26"/><circle class="core" r="15"/>
        <text y="5" text-anchor="middle">${pi + 1}</text></g>`;
    } else if (viableIds.includes(spot.id)) {
      marks += `<circle cx="${x}" cy="${y}" r="5" class="dot viable" data-spot="${spot.id}"/>`;
    } else {
      marks += `<circle cx="${x}" cy="${y}" r="3.5" class="dot blocked"/>`;
    }
  }

  $("#map").innerHTML = `<svg viewBox="0 0 ${MAP_W} ${Math.round(MAP_H)}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Chart of Great Barrier Island with recommended fishing areas">
    <defs>
      <pattern id="hatch" width="8" height="8" patternTransform="rotate(45)" patternUnits="userSpaceOnUse">
        <line x1="0" y1="0" x2="0" y2="8" class="hatchline"/>
      </pattern>
    </defs>
    <rect x="0" y="0" width="${MAP_W}" height="${Math.round(MAP_H)}" class="water"/>
    ${grid}${zones}${land}${labels}${home}${marks}
  </svg>`;

  document.querySelectorAll("[data-spot]").forEach(el => {
    el.addEventListener("click", () => openDetail(el.getAttribute("data-spot")));
  });
}

// ---------- cards ----------
function renderSheet() {
  const { picks, headline, launchNotes } = state.result;
  $("#headline").textContent = headline;
  let notes = (launchNotes || []).map(n => `<span class="launchnote">${n}</span>`).join("");
  if (state.result.modelSplit) notes += `<span class="launchnote">Forecast models disagree for ${fmtDay(state.dayOffset)} — treat the windows loosely and re-check this evening</span>`;
  $("#conditions").innerHTML = `${conditionsLine()} ${modeBadge()}${notes}`;
  if (!picks.length) {
    let msg;
    if (!state.result.viableLaunches.length) {
      msg = `None of your selected launches is usable ${fmtDay(state.dayOffset)} — ${(launchNotes || []).join("; ").toLowerCase()}. If the boat can get to Port Fitzroy, add it in settings — otherwise this is a day ashore.`;
    } else if (state.result.blockedCount > 0) {
      msg = `You can launch, but no fishing area passes the safety gate ${fmtDay(state.dayOffset)} within your comfort settings. The forecast, not the app, is the problem — check tomorrow or enjoy a day ashore.`;
    } else {
      msg = `Nothing worth targeting for that species right now — it's a seasonal thing, not a weather thing. Anything or Snapper will give you today's honest best.`;
    }
    $("#sheet").innerHTML = `<div class="card empty"><p>${msg}</p></div>`;
    return;
  }
  const top = picks[0];
  const runners = picks.slice(1).map((r, i) =>
    `<button class="runner" data-open="${r.spot.id}"><b>${i + 2}</b> ${SPECIES_META[r.speciesKey].label} — ${r.spot.name}</button>`).join("");
  $("#sheet").innerHTML = `
    <div class="card top" data-open="${top.spot.id}">
      <div class="go">Go here ${fmtDay(state.dayOffset)}</div>
      <h2>${top.spot.name}</h2>
      <div class="row"><span class="k">Target</span><span>${SPECIES_META[top.speciesKey].label}</span></div>
      <div class="row"><span class="k">Window</span><span>${fmtTime(top.window[0])} – ${fmtTime(top.window[1])}</span></div>
      <div class="row"><span class="k">Launch</span><span>${LAUNCHES[top.launch].name} · ~${top.route.min} min run</span></div>
      <div class="conf ${top.conf.startsWith("Solid") ? "good" : top.conf === "Marginal" ? "warn" : ""}">${top.conf}</div>
      <div class="tapmore">Tap for the full plan →</div>
    </div>
    <div class="runners">${runners}</div>`;
  document.querySelectorAll("[data-open]").forEach(el =>
    el.addEventListener("click", () => openDetail(el.getAttribute("data-open"))));
}

function openDetail(spotId) {
  const r = state.result.picks.find(p => p.spot.id === spotId) ||
            state.result.all.find(p => p.spot.id === spotId);
  if (!r) return;
  const sp = r.spot.species[r.speciesKey];
  const spaNote = r.spot.spa ? `<div class="spa">Seafloor Protection Area: drift with lures/lines — no anchoring on reef, no bottom-contact gear.</div>` : "";
  $("#detail").innerHTML = `
    <div class="detail-inner">
      <button id="closeDetail" aria-label="Close">×</button>
      <div class="go">${fmtDay(state.dayOffset).toUpperCase()}</div>
      <h2>${r.spot.name}</h2>
      <p class="structure">${r.spot.structure}</p>
      <dl>
        <dt>Target</dt><dd>${SPECIES_META[r.speciesKey].label}</dd>
        <dt>Best window</dt><dd>${fmtTime(r.window[0])} – ${fmtTime(r.window[1])}</dd>
        <dt>In the water</dt><dd>${sp.depthNote || r.spot.depth}</dd>
        <dt>Method</dt><dd>${(sp.methods || []).join(" · ")}</dd>
        <dt>Launch</dt><dd>${LAUNCHES[r.launch].name} · ~${r.route.min} min run</dd>
        <dt>On the water</dt><dd>${r.sea.wave < 0.3 ? "near-flat water" : `expect ~${r.sea.wave.toFixed(1)}m`} and ${Math.round(r.sea.windKn)}kn ${r.sea.windSector} in the window</dd>
      </dl>
      <div class="why"><b>Why ${fmtDay(state.dayOffset)}:</b> ${whyText(r)}</div>
      ${spaNote}
      <div class="conf ${r.conf.startsWith("Solid") ? "good" : r.conf === "Marginal" ? "warn" : ""}">${r.conf}</div>
      <p class="fine">${r.spot.exposure.note}</p>
      <div class="verdict" id="verdictBox">
        <div class="vhead">Fished it? Thirty seconds makes the app smarter</div>
        <div class="vbtns">
          <button data-v="right">Pick was right</button>
          <button data-v="wrong">Pick was wrong</button>
        </div>
        <input id="vnote" maxlength="300" placeholder="because… (optional, e.g. 'bite came on the ebb, not the flood')">
      </div>
    </div>`;
  $("#detail").classList.add("open");
  $("#closeDetail").addEventListener("click", () => $("#detail").classList.remove("open"));
  const existing = loadVerdicts().find(x => x.date === verdictDateKey() && x.spotId === r.spot.id);
  if (existing) {
    $("#verdictBox").innerHTML = `<div class="vhead">Logged: ${existing.verdict === "right" ? "pick was right" : "pick was wrong"}${existing.note ? " — " + existing.note : ""}</div>`;
  } else {
    document.querySelectorAll("#verdictBox [data-v]").forEach(btn => btn.addEventListener("click", () => {
      addVerdict(r, btn.getAttribute("data-v"), $("#vnote").value);
      $("#verdictBox").innerHTML = `<div class="vhead">Saved. Wrong verdicts that pile up on a spot get its rules fixed.</div>`;
    }));
  }
}

// ---------- chips ----------
function renderChips() {
  const days = [["Today", 0], ["Tomorrow", 1]].map(([l, v]) =>
    `<button class="chip ${state.dayOffset === v ? "on" : ""}" data-day="${v}">${l}</button>`).join("");
  const base = [["anything", "Anything"], ["snapper", "Snapper"], ["kingfish", "Kingfish"]];
  const more = [["hapuku", "Hāpuku"], ["trevally", "Trevally"], ["gamefish", "Gamefish"]];
  const showMore = state.moreOpen || more.some(([k]) => k === state.species);
  const speciesChips = [...base, ...(showMore ? more : [])].map(([k, l]) =>
    `<button class="chip ${state.species === k ? "on" : ""}" data-sp="${k}">${l}</button>`).join("") +
    (showMore ? "" : `<button class="chip ghost" id="moreChip">More…</button>`);
  $("#chips").innerHTML = `<div class="chiprow">${days}</div><div class="chiprow">${speciesChips}</div>`;
  document.querySelectorAll("[data-day]").forEach(el => el.addEventListener("click", () => {
    state.dayOffset = +el.getAttribute("data-day"); refresh();
  }));
  document.querySelectorAll("[data-sp]").forEach(el => el.addEventListener("click", () => {
    state.species = el.getAttribute("data-sp"); refresh();
  }));
  const mc = $("#moreChip");
  if (mc) mc.addEventListener("click", () => { state.moreOpen = true; renderChips(); });
}

// ---------- setup ----------
function renderSetup(firstRun) {
  const p = state.profile || { launches: ["medlands", "blindbay", "fitzroy"], comfort: "typical" };
  const opt = (name, val, label, desc) => `
    <label class="opt ${p[name] === val ? "on" : ""}">
      <input type="radio" name="${name}" value="${val}" ${p[name] === val ? "checked" : ""}>
      <b>${label}</b><span>${desc}</span></label>`;
  const lopt = (val, label, desc) => `
    <label class="opt ${p.launches.includes(val) ? "on" : ""}">
      <input type="checkbox" name="launches" value="${val}" ${p.launches.includes(val) ? "checked" : ""}>
      <b>${label}</b><span>${desc}</span></label>`;
  $("#setup").innerHTML = `
    <div class="setup-inner">
      <h2>${firstRun ? "Sixty seconds, once." : "Settings"}</h2>
      <h3>Which launches are options? <small>(the app picks the right one each day)</small></h3>
      <div class="opts">
        ${lopt("medlands", "Medlands Beach", "east coast surf launch — only offered when the east lies down")}
        ${lopt("blindbay", "Blind Bay (Okupu)", "west side — fine in easterlies, sloppy in a fresh SW")}
        ${lopt("fitzroy", "Port Fitzroy", "all-weather sheltered harbour")}
      </div>
      <h3>Weather comfort?</h3>
      <div class="opts">
        ${opt("comfort", "sheltered", "Sheltered water", "calm days & lee shores")}
        ${opt("comfort", "typical", "Typical day out", "up to ~1.5m & 20kn")}
        ${opt("comfort", "hardened", "Hardened", "the 605 can take more than most crews want to")}
      </div>
      <button id="saveSetup" class="primary">${firstRun ? "Show me where to fish" : "Save"}</button>
      ${!firstRun && loadVerdicts().length ? `
      <h3>Trip verdicts (${loadVerdicts().length})</h3>
      <div class="vlist">${loadVerdicts().slice(-12).reverse().map(x =>
        `<div class="vitem"><b class="${x.verdict}">${x.verdict === "right" ? "✓" : "✗"}</b> ${x.date} · ${x.spot} · ${x.species}${x.note ? `<span>${x.note}</span>` : ""}</div>`).join("")}
      </div>
      <button id="copyVerdicts" class="chip">Copy verdicts to share with Claude</button>` : ""}
      <p class="fine">Range isn't asked — the whole island is within an Extreme 605's legs. Advice, not gospel: this app reasons from forecasts and local knowledge, and it is not a navigation or safety tool. The skipper's judgement always wins.</p>
    </div>`;
  $("#setup").classList.add("open");
  document.querySelectorAll(".opt input").forEach(inp => inp.addEventListener("change", () => {
    if (inp.type === "radio") {
      document.querySelectorAll(`.opt input[name="${inp.name}"]`).forEach(i => i.closest(".opt").classList.toggle("on", i.checked));
    } else {
      inp.closest(".opt").classList.toggle("on", inp.checked);
    }
  }));
  const cv = $("#copyVerdicts");
  if (cv) cv.addEventListener("click", async () => {
    const txt = verdictExportText();
    try { await navigator.clipboard.writeText(txt); cv.textContent = "Copied — paste it to Claude"; }
    catch { window.prompt("Copy this:", txt); }
  });
  $("#saveSetup").addEventListener("click", () => {
    const val = (n) => document.querySelector(`input[name="${n}"]:checked`)?.value;
    let launches = [...document.querySelectorAll('input[name="launches"]:checked')].map(i => i.value);
    if (!launches.length) launches = ["fitzroy"];
    state.profile = { launches, comfort: val("comfort") || "typical" };
    saveProfile(state.profile);
    $("#setup").classList.remove("open");
    refresh();
  });
}

// ---------- boot ----------
function refresh() {
  computeDay();
  renderChips();
  renderMap();
  renderSheet();
}

async function boot() {
  $("#gear").addEventListener("click", () => renderSetup(false));
  state.profile = loadProfile();
  state.forecast = await getForecast();
  if (!state.profile) {
    // sensible default so the map renders behind the setup sheet
    state.profile = { launches: ["medlands", "blindbay", "fitzroy"], comfort: "typical" };
    computeDay(); renderChips(); renderMap();
    renderSetup(true);
  } else {
    refresh();
  }
}
document.addEventListener("DOMContentLoaded", boot);
