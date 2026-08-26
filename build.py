#!/usr/bin/env python3
"""Assemble the single-file PWA (dist/index.html) and an artifact-friendly
variant (dist/artifact.html, no document skeleton) from src/."""
import pathlib, re

root = pathlib.Path(__file__).parent
src = root / "src"
dist = root / "dist"
dist.mkdir(exist_ok=True)

tpl = (src / "index.template.html").read_text()
parts = {
    "__CSS__": (src / "style.css").read_text(),
    "__DATA__": (src / "data.js").read_text(),
    "__MAP__": (src / "map.js").read_text(),
    "__ENGINE__": (src / "engine.js").read_text(),
    "__FORECAST__": (src / "forecast.js").read_text(),
    "__UI__": (src / "ui.js").read_text(),
}
out = tpl
for k, v in parts.items():
    out = out.replace("/*%s*/" % k, v)
(dist / "index.html").write_text(out)

# artifact variant: strip doctype/html/head/body wrappers, drop manifest/sw
m = re.search(r"<head>(.*?)</head>\s*<body>(.*?)</body>", out, re.S)
head, body = m.group(1), m.group(2)
head = re.sub(r'<link rel="manifest"[^>]*>\n?', "", head)
head = re.sub(r'<meta name="viewport"[^>]*>\n?', "", head)
head = re.sub(r'<meta charset[^>]*>\n?', "", head)
body = re.sub(r'if \("serviceWorker".*?\}\n', "", body, flags=re.S)
(dist / "artifact.html").write_text(head + "\n" + body)

# manifest + sw for deployment
(dist / "manifest.webmanifest").write_text('''{
  "name": "Aotea — Where should I fish?",
  "short_name": "Aotea",
  "start_url": "./index.html",
  "display": "standalone",
  "background_color": "#081418",
  "theme_color": "#081418",
  "icons": [{
    "src": "icon.svg",
    "sizes": "any",
    "type": "image/svg+xml",
    "purpose": "any"
  }]
}''')
(dist / "icon.svg").write_text('''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<rect width="100" height="100" rx="22" fill="#081418"/>
<path d="M 20 62 Q 35 30 50 40 Q 68 52 80 34" stroke="#38c4ae" stroke-width="7" fill="none" stroke-linecap="round"/>
<circle cx="80" cy="34" r="6" fill="#e0b45c"/>
</svg>''')
(dist / "sw.js").write_text('''const CACHE = "aotea-v1";
const SHELL = ["./index.html", "./manifest.webmanifest", "./icon.svg"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (url.hostname.includes("open-meteo.com")) return; // app handles its own forecast caching
  e.respondWith(caches.match(e.request, {ignoreSearch: true}).then(hit => hit || fetch(e.request)));
});''')
print("built:", [p.name for p in dist.iterdir()])
