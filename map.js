// ============================================================
// MAP GEOMETRY — stylised chart of Aotea / Great Barrier Island
// Coastline is a hand-encoded, deliberately stylised outline
// anchored to real coordinates (it is presentation, not survey
// data — swap COAST_* for LINZ coastline GeoJSON later without
// touching anything else). Projection: local equirectangular.
// ============================================================

const MAP_BOUNDS = { latN: -35.82, latS: -36.47, lonW: 174.98, lonE: 175.72 };

function project(lat, lon) {
  const kx = Math.cos((-36.2 * Math.PI) / 180);
  const W = 1000;
  const spanLon = (MAP_BOUNDS.lonE - MAP_BOUNDS.lonW) * kx;
  const spanLat = MAP_BOUNDS.latN - MAP_BOUNDS.latS;
  const H = W * (spanLat / spanLon);
  const x = ((lon - MAP_BOUNDS.lonW) * kx / spanLon) * W;
  const y = ((MAP_BOUNDS.latN - lat) / spanLat) * H;
  return [x, y];
}
const MAP_W = 1000;
const MAP_H = (() => {
  const kx = Math.cos((-36.2 * Math.PI) / 180);
  return 1000 * ((MAP_BOUNDS.latN - MAP_BOUNDS.latS) / ((MAP_BOUNDS.lonE - MAP_BOUNDS.lonW) * kx));
})();

// Main island, clockwise from the northern tip. [lat, lon]
const COAST_MAIN = [
  [-36.048, 175.396], // northern tip below the Needles
  [-36.058, 175.372],
  [-36.068, 175.355],
  [-36.075, 175.345], // Miners Head
  [-36.088, 175.338],
  [-36.100, 175.332],
  [-36.113, 175.328], // toward Katherine Bay north head
  [-36.126, 175.336],
  [-36.135, 175.352], // Katherine Bay indent
  [-36.146, 175.345],
  [-36.155, 175.334], // Motairehe side
  [-36.163, 175.337],
  [-36.170, 175.352], // Port Fitzroy inner (stylised single inlet)
  [-36.180, 175.362],
  [-36.188, 175.352],
  [-36.192, 175.340], // Fitzroy southern heads
  [-36.203, 175.348],
  [-36.213, 175.360],
  [-36.226, 175.378],
  [-36.234, 175.396], // Whangaparapara north head
  [-36.240, 175.418], // harbour indent
  [-36.247, 175.428],
  [-36.250, 175.412], // south head
  [-36.260, 175.425],
  [-36.272, 175.438], // Blind Bay / Okupu
  [-36.282, 175.446],
  [-36.294, 175.452],
  [-36.303, 175.462], // Tryphena north head
  [-36.310, 175.482], // harbour indent
  [-36.318, 175.494],
  [-36.323, 175.478], // toward SW point
  [-36.334, 175.482],
  [-36.344, 175.496],
  [-36.350, 175.510], // Cape Barrier
  [-36.340, 175.526], // Rosalie Bay side
  [-36.326, 175.535],
  [-36.310, 175.540],
  [-36.295, 175.535],
  [-36.283, 175.528], // Medlands
  [-36.268, 175.522],
  [-36.255, 175.518],
  [-36.243, 175.512], // Kaitoke / Palmers
  [-36.228, 175.512],
  [-36.212, 175.520],
  [-36.196, 175.528], // Awana
  [-36.180, 175.532],
  [-36.164, 175.528], // Haratonga
  [-36.150, 175.518],
  [-36.140, 175.505],
  [-36.132, 175.490], // Whangapoua south end
  [-36.124, 175.470], // Whangapoua Bay curve
  [-36.114, 175.452],
  [-36.100, 175.440], // Okiwi / NE shoulder
  [-36.088, 175.432],
  [-36.075, 175.425],
  [-36.062, 175.415],
  [-36.052, 175.406],
];

// Satellite islands (stylised blobs). [ [lat,lon], ... ] rings
const COAST_ISLANDS = [
  { id: "kaikoura", name: "Kaikōura Is", ring: [
    [-36.166, 175.318],[-36.172, 175.308],[-36.181, 175.310],[-36.186, 175.322],[-36.181, 175.332],[-36.172, 175.330],
  ]},
  { id: "rakitu", name: "Rakitu", ring: [
    [-36.098, 175.494],[-36.102, 175.486],[-36.110, 175.488],[-36.114, 175.498],[-36.109, 175.508],[-36.101, 175.506],
  ]},
  { id: "broken1", name: "", ring: [
    [-36.205, 175.322],[-36.210, 175.316],[-36.216, 175.320],[-36.213, 175.330],[-36.207, 175.330],
  ]},
  { id: "broken2", name: "", ring: [
    [-36.219, 175.334],[-36.224, 175.330],[-36.228, 175.336],[-36.223, 175.342],
  ]},
  { id: "needles-i", name: "Aiguilles", ring: [
    [-36.034, 175.398],[-36.038, 175.393],[-36.043, 175.397],[-36.039, 175.403],
  ]},
  { id: "lbi", name: "Te Hauturu-o-Toi", ring: [
    [-36.180, 175.080],[-36.188, 175.062],[-36.202, 175.055],[-36.216, 175.062],[-36.222, 175.080],[-36.216, 175.098],[-36.202, 175.106],[-36.188, 175.098],
  ]},
  { id: "moko", name: "Mokohīnau Is", ring: [
    [-35.900, 175.110],[-35.904, 175.104],[-35.910, 175.108],[-35.907, 175.116],
  ]},
  { id: "channel-i", name: "Channel Is", ring: [
    [-36.418, 175.332],[-36.422, 175.327],[-36.427, 175.331],[-36.423, 175.337],
  ]},
];

const MAP_LABELS = [
  { text: "Port Fitzroy", lat: -36.170, lon: 175.372, anchor: "start", cls: "settlement" },
  { text: "Whangaparapara", lat: -36.246, lon: 175.437, anchor: "start", cls: "settlement" },
  { text: "Tryphena", lat: -36.313, lon: 175.500, anchor: "start", cls: "settlement" },
  { text: "Claris", lat: -36.246, lon: 175.480, anchor: "middle", cls: "settlement-minor" },
  { text: "Cradock Channel", lat: -36.245, lon: 175.185, anchor: "middle", cls: "water" },
  { text: "Colville Channel", lat: -36.435, lon: 175.430, anchor: "middle", cls: "water" },
  { text: "AOTEA", lat: -36.185, lon: 175.452, anchor: "middle", cls: "island" },
  { text: "GREAT BARRIER ISLAND", lat: -36.208, lon: 175.452, anchor: "middle", cls: "island-sub" },
];

// Catmull-Rom → cubic bezier smoothing for organic coastline
function smoothPath(points, closed = true) {
  const pts = points.map(([lat, lon]) => project(lat, lon));
  if (pts.length < 3) return "";
  const p = (i) => pts[(i + pts.length) % pts.length];
  let d = `M ${p(0)[0].toFixed(1)} ${p(0)[1].toFixed(1)} `;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const p0 = p(i - 1), p1 = p(i), p2 = p(i + 1), p3 = p(i + 2);
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C ${c1[0].toFixed(1)} ${c1[1].toFixed(1)}, ${c2[0].toFixed(1)} ${c2[1].toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)} `;
  }
  if (closed) d += "Z";
  return d;
}
