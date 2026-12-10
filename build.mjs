// Cutting Edge website builder. No dependencies: `node build.mjs` writes the finished site to dist/.
// Content comes from Supabase (edited in /admin). If Supabase can't be reached, it falls back to data/site.json.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { CONFIG } from "./src/config.mjs";

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const OUT = path.join(ROOT, "dist");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const SEED = JSON.parse(read("data/site.json"));
const SITE = "Cutting Edge Landscaping & Design";
const PHONE = "(216) 282-3995", TEL = "tel:+12162823995";
const SB_URL = process.env.SUPABASE_URL || CONFIG.supabaseUrl;
const SB_KEY = process.env.SUPABASE_KEY || CONFIG.supabaseKey;

// ---------- helpers ----------
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const slugify = (s) => String(s).toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const townPath = (slug) => `/landscaping/${slug}-oh/`;
const svcPath = (slug) => `/services/${slug}/`;
const fmtDate = (d) => new Date(d).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "America/New_York" });
function write(rel, content) {
  if (rel.endsWith(".html")) content = siteImages(rel, content);
  const f = path.join(OUT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, content);
}
// ---------- site images: the built-in photos on page layouts (banners, home strip, before/afters, cards) ----------
// Every page is scanned as it is written. Each image is listed for the admin ("Site images"), and edits saved there
// (media_edits rows whose id is the image path) are applied: a caption becomes the alt text and any caption under it;
// hiding removes a photo from a strip or gallery, or swaps a banner for another photo so no page loses its top image.
let IMG_EDITS = {};
const SITE_IMGS = new Map();
const SKIP_IMG = /logo|icon|favicon/;
const groupOf = (rel) => rel === "index.html" ? "Home page" : rel.startsWith("services/") ? "Service pages" : rel.startsWith("landscaping/") ? "Town pages" : "Other pages";
function noteImg(src, alt, rel, label) {
  if (!src.startsWith("/assets/img/") || SKIP_IMG.test(src)) return;
  const it = SITE_IMGS.get(src) || { id: src, kind: "img", alt: "", group: groupOf(rel), label, pages: new Set() };
  if (!it.alt && alt) it.alt = alt; it.pages.add(rel); SITE_IMGS.set(src, it);
}
const hiddenImg = (src) => IMG_EDITS[src] && IMG_EDITS[src].hidden;
function swapFor(src) {
  const pool = [...new Set(["/assets/img/towns/h0.jpg", "/assets/img/towns/h1.jpg", "/assets/img/towns/h2.jpg", "/assets/img/towns/h3.jpg", "/assets/img/towns/h4.jpg", "/assets/img/towns/h5.jpg", "/assets/img/towns/h7.jpg", "/assets/img/towns/w_autumn.jpg", "/assets/img/towns/w_boxwood.jpg", "/assets/img/towns/w_leaves.jpg", "/assets/img/b36bfa26c3.jpg"])].filter((x) => x !== src && !hiddenImg(x));
  return pool.length ? pool[[...src].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % pool.length] : src;
}
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`)); return m ? m[1] : null; };
const setAttr = (tag, name, val) => tag.match(new RegExp(`\\s${name}="[^"]*"`)) ? tag.replace(new RegExp(`(\\s${name}=")[^"]*"`), `$1${esc(val)}"`) : tag.replace(/^<img/, `<img ${name}="${esc(val)}"`);
function siteImages(rel, html) {
  // 1. figures (home photo strip, before & after pairs): a figure is one item, named by its first photo
  html = html.replace(/<figure\b[^>]*>[\s\S]*?<\/figure>/g, (fig) => {
    const first = fig.match(/<img\b[^>]*>/); if (!first) return fig;
    const src = attr(first[0], "src") || "";
    if (!src.startsWith("/assets/img/") || SKIP_IMG.test(src)) return fig;
    const pair = /class="ba"/.test(fig);
    noteImg(src, attr(first[0], "alt") || (fig.match(/<figcaption>([^<]*)/) || [])[1], rel, pair ? "Before & after pair" : "Gallery photo");
    const e = IMG_EDITS[src]; if (!e) return fig.replace(/<img\b/g, "<img data-si");
    if (e.hidden) return "";
    if (e.caption) { fig = fig.replace(first[0], setAttr(first[0], "alt", e.caption)); fig = fig.replace(/<figcaption>[^<]*/, `<figcaption>${esc(e.caption)}`); }
    return fig.replace(/<img\b/g, "<img data-si");
  });
  // 2. every other photo (banners, intro photos, cards): caption -> alt text, hidden -> another photo
  html = html.replace(/<img\b(?! data-si)[^>]*>/g, (tag) => {
    const src = attr(tag, "src") || "";
    if (!src.startsWith("/assets/img/") || SKIP_IMG.test(src)) return tag;
    noteImg(src, attr(tag, "alt"), rel, /fetchpriority|class="bg/.test(tag) ? "Banner" : "Photo");
    const e = IMG_EDITS[src]; if (!e) return tag;
    if (e.hidden) { const n = swapFor(src), ne = IMG_EDITS[n]; tag = setAttr(tag, "src", n); return ne && ne.caption ? setAttr(tag, "alt", ne.caption) : tag; }
    return e.caption && attr(tag, "alt") !== "" ? setAttr(tag, "alt", e.caption) : tag;
  });
  return html.replace(/<img data-si/g, "<img");
}
function copyDir(src, dst) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const a = path.join(src, e.name), b = path.join(dst, e.name);
    e.isDirectory() ? copyDir(a, b) : fs.copyFileSync(a, b);
  }
}

async function sb(table, query) {
  if (!SB_URL || !SB_KEY) return null;
  try {
    const r = await fetch(`${SB_URL}/rest/v1/${table}?${query}`, { headers: { apikey: SB_KEY, Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) { console.warn(`! ${table}: HTTP ${r.status} ${await r.text()}`); return null; }
    return await r.json();
  } catch (e) { console.warn(`! ${table}: ${e.message}`); return null; }
}

// tiny, safe markdown: paragraphs, ## / ### headings, - and 1. lists, **bold**, *italic*, [links](url)
function md(src) {
  const inline = (t) => esc(t)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\(((?:https?:\/\/|\/|mailto:|tel:)[^)\s]+)\)/g, (m, a, u) => `<a href="${u.replace(/"/g, "%22")}">${a}</a>`);
  const out = []; let para = [], list = null;
  const flush = () => { if (para.length) { out.push(`<p>${inline(para.join(" "))}</p>`); para = []; } if (list) { out.push(`<${list.t}>${list.items.map((i) => `<li>${inline(i)}</li>`).join("")}</${list.t}>`); list = null; } };
  for (const raw of String(src || "").replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    let m;
    if (!line) { flush(); continue; }
    if ((m = line.match(/^(#{2,3})\s+(.*)$/))) { flush(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); continue; }
    if ((m = line.match(/^[-*]\s+(.*)$/)) || (m = line.match(/^\d+[.)]\s+(.*)$/))) {
      const t = /^\d/.test(line) ? "ol" : "ul";
      if (para.length) { out.push(`<p>${inline(para.join(" "))}</p>`); para = []; }
      if (!list || list.t !== t) { if (list) flush(); list = { t, items: [] }; }
      list.items.push(m[1]); continue;
    }
    if (list) flush();
    para.push(line);
  }
  flush();
  return out.join("\n");
}

// ---------- load content ----------
const today = new Date().toISOString().slice(0, 10);
const [dbTowns, dbPosts, dbPhotos, dbSeo, dbAnn, dbMediaEdits] = await Promise.all([
  sb("towns", "select=*&order=sort.asc,name.asc"),
  sb("posts", "select=*&published=eq.true&order=published_at.desc.nullslast,created_at.desc"),
  sb("photos", "select=*&active=eq.true&order=sort.asc,created_at.desc"),
  sb("page_seo", "select=*"),
  sb("announcements", "select=*&active=eq.true&order=created_at.desc"),
  sb("media_edits", "select=*"),
]);
const usingDb = !!dbTowns;
console.log(usingDb ? "Loaded content from Supabase" : "Supabase not reachable: building from data/site.json");
// Every place marked Yes in the Service Cities sheet (data/cities.json) gets a page. A town edited in the admin
// (same slug) adds its intro, photos and SEO text; a town added only in the admin is kept too.
const CITIES = JSON.parse(read("data/cities.json")).cities;
// Built-in clips and photos (data/media.json), with any caption / town / service / hide edits made in the admin.
const MEDIA_ALL = JSON.parse(read("data/media.json"));
const MEDIA_EDITS = Object.fromEntries((dbMediaEdits || []).map((e) => [e.id, e]));
IMG_EDITS = MEDIA_EDITS;
const MEDIA = MEDIA_ALL.filter((m) => !(MEDIA_EDITS[m.id] && MEDIA_EDITS[m.id].hidden)).map((m) => {
  const e = MEDIA_EDITS[m.id]; if (!e) return m;
  return { ...m, cap: e.caption || m.cap, svc: e.service ? [e.service] : m.svc, town: e.town || null };
});
const townRows = dbTowns && dbTowns.length ? dbTowns : SEED.towns;
const rowBySlug = Object.fromEntries(townRows.map((t) => [t.slug, t]));
// A town switched off in the admin ("Show this town on the website" unchecked) is left out everywhere.
const isOn = (t) => !t || t.active !== false;
const TOWNS = CITIES.filter((c) => isOn(rowBySlug[c.slug])).map((c) => ({ ...(rowBySlug[c.slug] || {}), name: c.name, slug: c.slug, county: c.county, type: c.type, status: "core" }))
  .concat(townRows.filter((t) => !CITIES.some((c) => c.slug === t.slug) && isOn(t)).map((t) => ({ ...t, status: "core" })));
// map pins: known town centres; any new town added in the admin is looked up once by name (OpenStreetMap)
const COORDS = {
  "south-euclid": [41.5231, -81.5185], "beachwood": [41.4645, -81.5087], "cleveland-heights": [41.5200, -81.5562],
  "university-heights": [41.4973, -81.5379], "shaker-heights": [41.4739, -81.5371], "pepper-pike": [41.4784, -81.4637],
  "orange": [41.4495, -81.4818], "solon": [41.3898, -81.4412], "lyndhurst": [41.5200, -81.4887],
  "mayfield-heights": [41.5192, -81.4579], "mayfield": [41.5517, -81.4393], "highland-heights": [41.5520, -81.4785],
  "gates-mills": [41.5176, -81.4037], "mentor": [41.6662, -81.3396], "kirtland": [41.6289, -81.3615],
  "twinsburg": [41.3126, -81.4401], "macedonia": [41.3137, -81.5085], "hudson": [41.2401, -81.4407],
  "chagrin-falls": [41.4303, -81.3907], "akron": [41.0814, -81.5190], "aurora": [41.3176, -81.3454],
  "willoughby": [41.6398, -81.4065], "chardon": [41.5795, -81.2087], "stow": [41.1595, -81.4404],
  "moreland-hills": [41.4478, -81.4276], "hunting-valley": [41.4806, -81.4120], "bentleyville": [41.4128, -81.4140],
  "richmond-heights": [41.5528, -81.5101], "euclid": [41.5931, -81.5268], "willoughby-hills": [41.5984, -81.4182],
  "chesterland": [41.5223, -81.3379], "streetsboro": [41.2392, -81.3459], "cuyahoga-falls": [41.1339, -81.4846],
};
async function geocode(name) {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=us&q=${encodeURIComponent(name + ", Ohio")}`,
      { headers: { "User-Agent": "cutting-edge-website-build (office@cuttingedgecle.com)" }, signal: AbortSignal.timeout(8000) });
    const j = r.ok ? await r.json() : [];
    return j[0] ? [+(+j[0].lat).toFixed(4), +(+j[0].lon).toFixed(4)] : null;
  } catch (e) { return null; }
}
for (const c of CITIES) COORDS[c.slug] = c.c;
for (const t of TOWNS) {
  if (COORDS[t.slug]) continue;
  const c = await geocode(t.name);
  if (c && c[0] > 40 && c[0] < 42.5 && c[1] > -83 && c[1] < -80) { COORDS[t.slug] = c; console.log(`Map pin found for ${t.name}`); }
  else console.warn(`! No map pin for ${t.name} (it still appears in the town list)`);
  await new Promise((r) => setTimeout(r, 1100));
}
// Blog posts live in the admin. The copy in data/site.json is used only if the database can't be reached during a build.
const POSTS = (dbPosts || SEED.posts || []).slice().sort((a, b) => String(b.published_at || b.created_at).localeCompare(String(a.published_at || a.created_at)));
const PHOTOS = dbPhotos || [];
const SEO = Object.fromEntries((dbSeo || []).map((r) => [r.path, r]));
const ANN = (dbAnn || []).find((a) => (!a.starts_on || a.starts_on <= today) && (!a.ends_on || a.ends_on >= today)) || null;
const SERVICES = SEED.services;
// Service-tab videos: a caption edit changes the tab's tag line; hiding a video leaves its still photo in place.
const TAB_VIDEOS = SEED.tabs.map((t) => ({ id: t.v, kind: "video", poster: t.p, alt: t.c, group: "Home page service videos", label: "Service video: " + t.t, pages: 9 }));
const TABS = SEED.tabs.map((t) => { const e = MEDIA_EDITS[t.v]; if (!e) return t; return { ...t, c: e.caption || t.c, v: e.hidden ? "" : t.v }; });
const SVC = Object.fromEntries(SERVICES.map((s) => [s.slug, s]));

// ---------- geography: distance from our base, counties, shaded service area ----------
const HQ = COORDS["south-euclid"];
const toR = (x) => (x * Math.PI) / 180;
const miles = (a, b) => { const h = Math.sin(toR(b[0] - a[0]) / 2) ** 2 + Math.cos(toR(a[0])) * Math.cos(toR(b[0])) * Math.sin(toR(b[1] - a[1]) / 2) ** 2; return 2 * 3958.8 * Math.asin(Math.sqrt(h)); };
const heading = (a, b) => { const ang = (Math.atan2(b[0] - a[0], (b[1] - a[1]) * Math.cos(toR(a[0]))) * 180 / Math.PI + 360) % 360; return ["east", "northeast", "north", "northwest", "west", "southwest", "south", "southeast"][Math.round(ang / 45) % 8]; };
const COUNTY_ORDER = ["Cuyahoga", "Lake", "Geauga", "Summit", "Medina", "Portage"];
const COUNTIES = COUNTY_ORDER.map((n) => ({ name: n, slug: slugify(n) + "-county", towns: TOWNS.filter((t) => t.county === n).sort((a, b) => a.name.localeCompare(b.name)) }))
  .concat([{ name: "Other", slug: "other", towns: TOWNS.filter((t) => !COUNTY_ORDER.includes(t.county)) }]).filter((c) => c.towns.length);
const nearby = (t, n) => TOWNS.filter((o) => o.slug !== t.slug && COORDS[o.slug]).sort((a, b) => miles(COORDS[t.slug], COORDS[a.slug]) - miles(COORDS[t.slug], COORDS[b.slug])).slice(0, n);
// shaded area = convex hull of every town we serve, pushed out about 3 miles
const AREA = (() => {
  const pts = TOWNS.map((t) => COORDS[t.slug]).filter(Boolean).map(([la, lo]) => [lo, la]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return [];
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of pts.slice().reverse()) { while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
  const hull = lo.slice(0, -1).concat(hi.slice(0, -1));
  const cx = hull.reduce((s, p) => s + p[0], 0) / hull.length, cy = hull.reduce((s, p) => s + p[1], 0) / hull.length;
  return hull.map(([x, y]) => { const dx = (x - cx) * 0.77, dy = y - cy, d = Math.hypot(dx, dy) || 1; return [+(y + (dy / d) * 0.045).toFixed(4), +(x + (dx / d) * 0.045 / 0.77).toFixed(4)]; });
})();
const hashOf = (s) => [...String(s)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
// recent-work media (data/media.json). These clips carry location data that puts them near these towns:
const MEDIA_NEAR = { v01: ["orange", "pepper-pike", "moreland-hills", "woodmere"], v04: ["russell-township", "south-russell", "newbury-township"], v09: ["cleveland-heights", "university-heights", "east-cleveland"], s02: ["kirtland", "willoughby-hills", "waite-hill", "willoughby"], l22: ["mayfield-heights", "pepper-pike", "lyndhurst"] };
// Photos uploaded in the admin and tagged with a town or service show first in that page's "Recent work".
const adminMedia = PHOTOS.map((p) => ({ id: "a" + p.id, img: p.url, cap: p.caption || "Recent Cutting Edge work", svc: p.service ? [p.service] : [], town: p.town || null }));
const mediaFor = (svc) => adminMedia.filter((m) => m.svc.includes(svc)).concat(MEDIA.filter((m) => m.svc.includes(svc)));
const mediaFig = (m) => `<figure class="mfig">${m.vid ? `<video muted loop playsinline preload="none" poster="${esc(m.img)}" src="${esc(m.vid)}" aria-label="${esc(m.cap)}" data-autoplay></video>` : `<img src="${esc(m.img)}" alt="${esc(m.cap)}" loading="lazy">`}<figcaption>${esc(m.cap)}</figcaption></figure>`;
const workGrid = (list) => list.length ? `<div class="mgrid">${list.map(mediaFig).join("")}</div>` : "";
function townMedia(t) {
  const mine = adminMedia.filter((m) => m.town === t.slug).concat(MEDIA.filter((m) => m.town === t.slug));
  if (mine.length >= 3) return mine.slice(0, 6);
  const free = MEDIA.filter((m) => !mine.includes(m));
  const near = free.filter((m) => (MEDIA_NEAR[m.id] || []).includes(t.slug));
  const land = free.filter((m) => m.svc.length && !m.svc.includes("snow-removal") && !near.includes(m));
  const snow = free.filter((m) => m.svc.includes("snow-removal") && !near.includes(m));
  const h = hashOf(t.slug), out = near.slice(0, 2);
  for (let i = 0; out.length < 2 && i < land.length; i++) { const m = land[(h + i * 7) % land.length]; if (!out.includes(m)) out.push(m); }
  if (snow.length && !out.some((m) => m.svc.includes("snow-removal"))) out.push(snow[h % snow.length]);
  else if (land.length) { const m = land[(h + 3) % land.length]; if (!out.includes(m)) out.push(m); }
  return mine.concat(out).slice(0, 3);
}

// ---------- shared pieces ----------
const css = read("src/styles.css") + read("src/styles-extra.css");
const cssName = `styles.${crypto.createHash("md5").update(css).digest("hex").slice(0, 8)}.css`;
const siteJs = read("src/site.js");
const jsName = `site.${crypto.createHash("md5").update(siteJs + JSON.stringify(CONFIG)).digest("hex").slice(0, 8)}.js`;
const HEADER = read("src/header.html");
const FOOTER = read("src/footer.html")
  .replace("{{FSVC}}", `<li><a href="/residential/">Residential</a></li>` + SERVICES.map((s) => `<li><a href="${svcPath(s.slug)}">${esc(s.name)}</a></li>`).join(""))
  .replace("{{FTOWN}}", COUNTY_ORDER.map((n) => `<li><a href="/service-area/#${slugify(n)}-county">${n} County</a></li>`).join("") + `<li><a href="/service-area/">All ${TOWNS.length} communities</a></li>`);
const QUOTE = read("src/quote.html").replace('<form id="quoteForm" novalidate>',
  '<form id="quoteForm" novalidate><div class="hp" aria-hidden="true"><label>Leave this empty<input id="q-hp" tabindex="-1" autocomplete="off"></label></div>');
const HOME = read("src/home.html");
const LOGO = (HEADER.match(/<img src="([^"]+)"/) || [])[1];
const REVIEWS = HOME.match(/<figure class="rev">[\s\S]*?<\/figure>/g) || [];
const GOOGLE = (HOME.match(/<p class="more"><a class="btn dark" href="([^"]+)"/) || [])[1];
const JSONLD = read("src/jsonld.txt").replace(/"areaServed":\[[^\]]*\]/, `"areaServed":${JSON.stringify(TOWNS.map((t) => t.name))}`);
const sitemap = [];

function announceBar() {
  const a = ANN;
  return `<div class="announce" id="announce"${a ? "" : " hidden"}><div class="wrap"><span id="announce-text">${a ? esc(a.message) : ""}</span>${a && a.link_url ? `<a id="announce-link" href="${esc(a.link_url)}">${esc(a.link_text || "Learn more")}</a>` : `<a id="announce-link" hidden></a>`}</div></div>`;
}

function shell({ urlPath, title, description, body, image, hasQuote = true, extraScripts = "", jsonld = "", noindex = false }) {
  const seo = SEO[urlPath] || {};
  const t = seo.title || title, d = seo.description || description;
  const url = CONFIG.siteUrl + urlPath;
  let html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(t)}</title>
<meta name="description" content="${esc(d)}">
${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${url}">`}
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(SITE)}">
<meta property="og:title" content="${esc(t)}">
<meta property="og:description" content="${esc(d)}">
<meta property="og:url" content="${url}">
${image ? `<meta property="og:image" content="${image.startsWith("http") ? image : CONFIG.siteUrl + image}">` : ""}
<meta name="theme-color" content="#0a0a0b">
<link rel="icon" type="image/png" sizes="64x64" href="/assets/img/favicon-64.png">
<link rel="apple-touch-icon" href="/assets/img/icon-192.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800&display=swap">
<link rel="stylesheet" href="/assets/${cssName}">
${jsonld}
</head>
<body>
${announceBar()}
${HEADER}
${body}
${FOOTER}
<script src="/assets/config.js"></script>
${extraScripts}
<script src="/assets/${jsName}" defer></script>
</body>
</html>
`;
  if (!hasQuote) html = html.replace(/href="#quote"/g, 'href="/#quote"');
  return html;
}

function quoteBlock(head, txt, preset) {
  const attrs = Object.entries(preset || {}).filter(([, v]) => v).map(([k, v]) => ` data-${k}="${esc(typeof v === "string" ? v : JSON.stringify(v))}"`).join("");
  return `<section class="pg-quote" id="estimate"><div class="wrap"><div><h2>${esc(head)}</h2><span class="rule"></span><p>${esc(txt)}</p><p><a class="tel" href="${TEL}">216-282-3995</a></p></div>
${QUOTE.replace('<div class="quote" id="quote">', `<div class="quote" id="quote"${attrs}>`)}
</div></section>`;
}
function hero(crumbs, title, lead, src, extraBtn = "") {
  const c = crumbs.map(([n, h]) => (h ? `<a href="${h}">${esc(n)}</a>` : esc(n))).join(" / ");
  return `<section class="pg-hero">${src ? `<img src="${esc(src)}" alt="" fetchpriority="high">` : ""}<div class="wrap"><p class="crumbs">${c}</p><h1>${esc(title)}</h1><p class="lead">${esc(lead)}</p>
<div class="cta"><a class="btn" href="#quote">Get a free quote</a><a class="tel" href="${TEL}">216-282-3995</a>${extraBtn}</div></div></section>`;
}
function revBlock(head, filter) {
  const f = filter ? REVIEWS.filter((r) => r.includes(filter)) : [];
  const pick = f.concat(REVIEWS.filter((r) => !f.includes(r))).slice(0, 3);
  return `<section class="pg-revs"><div class="wrap"><h2>${esc(head)}</h2><div class="reviews rail">${pick.join("\n")}</div><p class="more"><a class="btn dark" href="${GOOGLE}">Read all reviews on Google</a></p></div></section>`;
}
const chips = (list) => `<ul class="chips">${list.map((t) => `<li><a href="${townPath(t.slug)}">${esc(t.name)}</a></li>`).join("")}</ul>`;
const countyChips = () => `<ul class="chips">${COUNTIES.map((c) => `<li><a href="/service-area/#${c.slug}">${esc(c.name)}${c.name === "Other" ? "" : " County"} (${c.towns.length})</a></li>`).join("")}</ul><p class="small"><a href="/service-area/">See all ${TOWNS.length} cities, villages and townships we serve</a></p>`;
const svcGrid = (skip) => `<div class="svcgrid">${SERVICES.filter((s) => s.slug !== skip).map((s) => `<a href="${svcPath(s.slug)}"><b>${esc(s.name)}</b><span>${esc(s.line)}</span></a>`).join("")}</div>`;
const postCards = (list) => `<div class="bloglist">${list.map((p) => `<a class="bcard" href="/blog/${p.slug}/">${p.cover_url ? `<img src="${esc(p.cover_url)}" alt="" loading="lazy">` : ""}<div><time datetime="${(p.published_at || p.created_at || "").slice(0, 10)}">${fmtDate(p.published_at || p.created_at)}</time><h3>${esc(p.title)}</h3>${p.excerpt ? `<p>${esc(p.excerpt)}</p>` : ""}</div></a>`).join("")}</div>`;
const svcHero = (s) => s.hero_url || (s.tab != null ? TABS[s.tab].p : null) || (HOME.match(/<img class="bg on"[^>]*src="([^"]+)"/) || [])[1];

// ---------- service area: shaded map + towns by county ----------
const LEAFLET_CSS = '<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css">';
const LEAFLET_JS = '<script src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js"></script>';
const pinOf = (t, extra = {}) => ({ n: t.name + (t.slug === "south-euclid" ? " (our base)" : ""), u: townPath(t.slug), c: COORDS[t.slug], k: t.slug === "south-euclid" ? "HQ" : "", hq: t.slug === "south-euclid", ...extra });
function mapFig(pins, label, cls = "", cap = "Shaded: where our crews work. Tap a pin for that town's page.") {
  return `<figure class="map livemap ${cls}"><div id="svcmap" role="region" aria-label="${esc(label)}"></div><figcaption>${esc(cap)} Map &copy; OpenStreetMap contributors.</figcaption></figure>
<script type="application/json" id="map-data">${JSON.stringify({ pins: pins.filter((p) => p.c), area: AREA }).replace(/</g, "\\u003c")}</script>`;
}
const allPins = () => TOWNS.map((t) => pinOf(t));
const countyList = (c, open) => `<details class="county"${open ? " open" : ""}><summary>${esc(c.name)}${c.name === "Other" ? "" : " County"} <span>${c.towns.length}</span></summary><ul class="tlist">${c.towns.map((t) => `<li><a href="${townPath(t.slug)}">${esc(t.name)}</a></li>`).join("")}</ul></details>`;
function areaSection() {
  return `<section class="area" id="area"><div class="wrap">
  <h2>Serving ${TOWNS.length} communities across Northeast Ohio</h2>
  <span class="rule"></span>
  <p>Based in South Euclid, with crews working in ${COUNTIES.filter((c) => c.name !== "Other").map((c) => c.name).join(", ").replace(/, ([^,]*)$/, " and $1")} counties.</p>
  ${mapFig(allPins(), "Map of the area Cutting Edge serves", "big")}
  <div class="counties">${COUNTIES.map((c) => countyList(c, false)).join("")}</div>
  <p class="more" style="margin-top:1.2rem"><a class="btn ghost" href="/service-area/">See the full service area</a> <span class="small">Not listed? Call 216-282-3995 and ask.</span></p>
</div></section>`;
}

// ---------- home ----------
{
  const shots = PHOTOS.filter((p) => p.kind === "work").map((p) => `<figure><img src="${esc(p.url)}" alt="${esc(p.caption || "Recent Cutting Edge work")}" loading="lazy"><figcaption>${esc(p.caption || "")}</figcaption></figure>`).join("");
  const bas = PHOTOS.filter((p) => p.kind === "before_after" && p.before_url).map((p) => `    <figure class="bafig"><div class="ba"><img src="${esc(p.url)}" alt="${esc((p.caption || "Project") + " after")}" loading="lazy"><img class="bf" src="${esc(p.before_url)}" alt="${esc((p.caption || "Project") + " before")}" loading="lazy"><input type="range" min="0" max="100" value="50" aria-label="${esc(p.caption || "Project")} before and after"><span class="hd"></span><span class="lb l">Before</span><span class="lb r">After</span></div><figcaption>${esc(p.caption || "")}</figcaption></figure>\n`).join("");
  const teaser = POSTS.length ? `<section class="blogteaser" id="blog"><div class="wrap"><h2>From our crew</h2><span class="rule"></span>${postCards(POSTS.slice(0, 3))}<p class="more" style="margin-top:1.4rem"><a class="btn ghost" href="/blog/">All posts</a></p></div></section>` : "";
  const HOME0 = HOME.replace('<video id="pvid" muted loop playsinline preload="none">', `<video id="pvid" muted loop playsinline preload="none" poster="${esc(TABS[0].p)}">`);
  const body = `<main id="top">\n${HOME0.replace("{{QUOTE}}", QUOTE).replace("{{ADMIN_SHOTS}}", shots).replace("{{ADMIN_BA}}", bas).replace("{{BLOG_TEASER}}", teaser).replace("{{AREA}}", areaSection())}</main>
<script type="application/json" id="tabs-data">${JSON.stringify({ tabs: TABS, keys: SEED.tab_keys }).replace(/</g, "\\u003c")}</script>`;
  const heroImg = (HOME.match(/<img class="bg on"[^>]*src="([^"]+)"/) || [])[1];
  write("index.html", shell({ urlPath: "/", title: "Landscaping, Lawn Care & Commercial Snow Removal | Cleveland, OH | Cutting Edge",
    description: "Landscaping, lawn care, patios and commercial snow plowing for Cleveland's east side, from Cutting Edge Landscaping & Design in South Euclid, OH. Free quotes: (216) 282-3995.",
    body, image: heroImg, jsonld: `<script type="application/ld+json">${JSONLD}</script>\n${LEAFLET_CSS}`, extraScripts: LEAFLET_JS }));
  sitemap.push("/");
}

// ---------- service pages ----------
for (const s of SERVICES) {
  const tab = s.tab != null ? TABS[s.tab] : null;
  const media = tab && !tab.v ? `<img src="${esc(tab.p)}" alt="${esc(tab.c)}" loading="lazy">` : tab ? `<video muted loop playsinline preload="none" poster="${esc(tab.p)}" src="${esc(tab.v)}" aria-label="${esc(tab.c)}" data-autoplay></video>`
    : `<img src="${esc(svcHero(s))}" alt="${esc(s.name)}" loading="lazy">`;
  const snowBtn = s.snow ? `<button type="button" class="btn ghost" id="snowbtn">Request a snow contract</button>` : "";
  const body = `<main>
${hero([["Home", "/"], ["Services", "/#services"], [s.name]], s.h1, s.lead, svcHero(s), snowBtn)}
<div class="wrap pg-body"><div>
<h2>${esc(s.name)} across Northeast Ohio</h2>
${s.body.map((p) => `<p>${esc(p)}</p>`).join("\n")}
<h2>What's included</h2><ul class="inc">${s.inc.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>
<h2>Common questions</h2><div class="faq">${s.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}</div>
${s.slug === "pressure-washing" ? `<h2>Graffiti removal, before and after</h2><figure class="bafig"><div class="ba"><img src="/assets/media/p04.jpg" alt="Brick wall after graffiti removal" loading="lazy"><img class="bf" src="/assets/media/p03.jpg" alt="Brick wall with graffiti, before" loading="lazy"><input type="range" min="0" max="100" value="50" aria-label="Graffiti removal before and after"><span class="hd"></span><span class="lb l">Before</span><span class="lb r">After</span></div><figcaption>Drag to compare.</figcaption></figure>` : ""}
${mediaFor(s.slug).length ? `<h2>Recent work</h2>${workGrid(mediaFor(s.slug).slice(0, s.snow ? 8 : 6))}` : ""}
<h2>Where we work</h2>${countyChips()}
</div>
<div class="pg-side">${media}<div class="sidecard"><h3>Free on-site walkthrough</h3><p>Tell us about the property and we'll schedule a walkthrough and send an itemized quote.</p><a class="btn sm" href="#quote">Start my quote</a></div></div></div>
${revBlock("What clients say")}
<section class="services"><div class="wrap"><h2>Other services</h2>${svcGrid(s.slug)}</div></section>
${quoteBlock(`Get a free quote for ${s.name.toLowerCase()}`, "Four quick steps. We call back, usually within one business day.", { svc: tab ? tab.s : ["Lawn maintenance"], type: s.commercial || s.snow ? "Commercial" : "", source: s.slug })}
</main>`;
  const faqLd = { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: s.faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) };
  write(`services/${s.slug}/index.html`, shell({ urlPath: svcPath(s.slug), title: `${s.h1} in Cleveland, OH | ${SITE}`, description: `${s.lead} Free quotes: ${PHONE}.`,
    body, image: svcHero(s), jsonld: `<script type="application/ld+json">${JSON.stringify(faqLd).replace(/</g, "\\u003c")}</script>` }));
  sitemap.push(svcPath(s.slug));
}

// ---------- town pages ----------
const TYPE_WORD = { City: "city", Village: "village", Township: "township" };
const HERO_ROTATE = ["/assets/img/towns/h0.jpg", "/assets/img/towns/h1.jpg", "/assets/img/towns/h2.jpg", "/assets/img/towns/h3.jpg", "/assets/img/towns/h4.jpg", "/assets/img/towns/h5.jpg", "/assets/img/towns/h7.jpg", "/assets/img/towns/w_autumn.jpg", "/assets/img/towns/w_boxwood.jpg", "/assets/img/towns/w_leaves.jpg"];
function townIntro(t, near) {
  if (t.intro) return t.intro.split(/\n\s*\n/).map((p) => p.trim());
  const c = COORDS[t.slug], mi = c && HQ ? Math.round(miles(HQ, c)) : null, dir = c && HQ ? heading(HQ, c) : "", h = hashOf(t.slug);
  const kind = TYPE_WORD[t.type] || "community", cty = t.county ? `${t.county} County` : "Northeast Ohio";
  const n = near.map((o) => o.name);
  if (t.slug === "south-euclid") return [`South Euclid is home base. Our crews, trucks and equipment start every day here, so homes, HOAs and businesses in South Euclid are always close to a Cutting Edge crew.`,
    `We handle weekly lawn care, trimming, mulch and beds, patios, cleanups and pressure washing here, plus 24/7 commercial snow and ice management for local businesses in winter.`];
  const where = mi == null ? `in ${cty}` : mi < 2 ? `in ${cty}, right next to our South Euclid base` : `in ${cty}, about ${mi} miles ${dir} of our South Euclid base`;
  const p1 = [
    `${t.name} is a ${kind} ${where}. Our crews take care of lawns, landscape beds, patios and seasonal cleanups for homeowners here, along with commercial and HOA grounds.`,
    `We serve homes, HOAs and businesses across ${t.name}, a ${kind} ${where}. That covers everything from weekly mowing and trimming to new paver patios and full landscape renovations.`,
    `${t.name} is part of our regular service area ${where}. We also work in nearby ${n.slice(0, 2).join(" and ")}, so scheduling here is straightforward.`,
  ][h % 3];
  const p2 = [
    `Lawn mowing runs April through November, with spring and fall cleanups on either side. In winter our trucks handle 24/7 commercial snow and ice management for businesses, HOAs and municipal sites.`,
    `Every job starts with a free walkthrough on your property in ${t.name}. You get an itemized quote with a price for each line, so you know exactly what you are paying for before any work begins.`,
    `For businesses, HOAs and municipal sites in ${t.name}, we offer commercial grounds maintenance from March through November and 24/7 commercial snow and ice management in winter, all from one team.`,
  ][(h >> 3) % 3];
  return [p1, p2];
}
for (const t of TOWNS) {
  const title = `Landscaping & Lawn Care in ${t.name}, OH`;
  const lead = t.status === "core"
    ? `Lawn care, landscape design, patios, cleanups and commercial snow and ice management for homes, HOAs and businesses in ${t.name}, from our base in South Euclid.`
    : `We're growing our routes into ${t.name}. Lawn care, landscaping, patios and commercial snow and ice management; send a request or call to check availability for your street.`;
  const near = nearby(t, 8);
  const intro = townIntro(t, near).map((p) => `<p class="townintro">${esc(p)}</p>`).join("\n");
  const related = POSTS.filter((p) => (p.towns || []).includes(t.slug)).slice(0, 3);
  const c = COORDS[t.slug], mi = c && HQ ? miles(HQ, c) : null;
  const facts = [t.county && ["County", `${t.county} County`], t.type && ["Type", TYPE_WORD[t.type] ? TYPE_WORD[t.type][0].toUpperCase() + TYPE_WORD[t.type].slice(1) : t.type],
    mi != null && ["From our base", t.slug === "south-euclid" ? "Home base" : `About ${Math.max(1, Math.round(mi))} miles ${heading(HQ, c)}`], ["Snow service", "Commercial properties only"]].filter(Boolean);
  const faq = [
    [`Do you serve all of ${t.name}?`, `Yes. ${t.name} is in our regular service area${t.county ? ` in ${t.county} County` : ""}. Send a quote request or call 216-282-3995 and we'll set up a free walkthrough.`],
    [`Do you plow residential driveways in ${t.name}?`, `No. Our snow and ice management is for commercial properties only: businesses, HOAs, property managers and municipal sites in ${t.name} and nearby towns.`],
    [`How soon can I get a quote in ${t.name}?`, "We call back, usually within one business day, and schedule a free on-site walkthrough. You get an itemized quote after the visit."],
  ];
  const faqLd = { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) };
  const pins = [pinOf(t, { me: true, k: "" })].concat(near.map((o) => pinOf(o)), t.slug === "south-euclid" ? [] : [pinOf(TOWNS.find((o) => o.slug === "south-euclid"))]);
  const hi = hashOf(t.slug);
  const body = `<main>
${hero([["Home", "/"], ["Service area", "/service-area/"], [t.name]], title, lead, t.hero_url || HERO_ROTATE[hi % HERO_ROTATE.length])}
<div class="wrap pg-body"><div>
${intro}
<dl class="tfacts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
<h2>Services in ${esc(t.name)}</h2>${svcGrid(null)}
<h2>Recent work from our crews</h2>${workGrid(townMedia(t))}
<h2>Why ${esc(t.name)} property owners call us</h2><ul class="inc">${["Free on-site walkthrough and itemized quote", "The same crew on your property every visit", "Licensed and insured, BBB accredited (A+)", "4.9 stars across 31 Google reviews", "Owners involved in the work every day"].map((x) => `<li>${x}</li>`).join("")}</ul>
${related.length ? `<h2>From our crew in ${esc(t.name)}</h2>${postCards(related)}` : ""}
<h2>${esc(t.name)} and nearby towns</h2>${mapFig(pins, `Map of ${t.name} and nearby towns Cutting Edge serves`, "mini", `${t.name} is the highlighted pin. Shaded: where our crews work.`)}
${chips(near)}
<h2>Common questions in ${esc(t.name)}</h2><div class="faq">${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}</div>
</div>
<div class="pg-side">${t.side_url ? `<img src="${esc(t.side_url)}" alt="Recent Cutting Edge work near ${esc(t.name)}" loading="lazy">` : ""}<div class="sidecard"><h3>Get a quote in ${esc(t.name)}</h3><p>Four quick steps, and your town is already filled in.</p><a class="btn sm" href="#quote">Start my quote</a></div></div></div>
${revBlock("What our clients say", t.name)}
${quoteBlock(`Free quote in ${t.name}`, "Tell us what you need. We call back, usually within one business day.", { town: t.name, source: "town-" + t.slug })}
</main>`;
  write(`landscaping/${t.slug}-oh/index.html`, shell({ urlPath: townPath(t.slug), title: t.seo_title || `${title} | ${SITE}`, description: t.seo_description || `${lead} Free quotes: ${PHONE}.`, body, image: t.hero_url || HERO_ROTATE[hi % HERO_ROTATE.length],
    jsonld: `<script type="application/ld+json">${JSON.stringify(faqLd).replace(/</g, "\\u003c")}</script>\n${LEAFLET_CSS}`, extraScripts: LEAFLET_JS }));
  sitemap.push(townPath(t.slug));
}

// ---------- residential page ----------
// Targets homeowner searches ("residential landscaping"); each service page keeps its own service keywords,
// and Commercial & HOA keeps the commercial ones. So this page is an overview that links out, not a copy.
const RES_SLUGS = ["lawn-care", "trimming", "mulch-beds", "landscape-design", "patios-hardscape", "pressure-washing", "cleanups"];
{
  const resSvc = RES_SLUGS.map((k) => SVC[k]).filter(Boolean);
  const resMedia = MEDIA.filter((m) => m.svc.some((x) => RES_SLUGS.includes(x)) && !m.svc.includes("snow-removal") && !m.svc.includes("commercial-hoa")).slice(0, 6);
  const faq = [
    ["Do you plow residential driveways?", "No. Our snow and ice management is for commercial properties only: businesses, HOAs, property managers and municipal sites."],
    ["How do quotes work?", "Send a request or call 216-282-3995. We set up a free walkthrough at your home and send an itemized quote, with a price for each line, before any work starts."],
    ["When does mowing season run?", "Weekly mowing runs April through November, with spring and fall cleanups on either side."],
    ["Which towns do you serve?", `${TOWNS.length} communities across ${COUNTIES.filter((c) => c.name !== "Other").map((c) => c.name).join(", ").replace(/, ([^,]*)$/, " and $1")} counties. See the service area page for the full list.`],
  ];
  const faqLd = { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) };
  const body = `<main>
${hero([["Home", "/"], ["Residential"]], "Residential Landscaping", "Lawn care, landscape beds, patios, cleanups and pressure washing for homeowners across Northeast Ohio, from one reliable crew.", "/assets/img/towns/h1.jpg")}
<div class="wrap pg-body"><div>
<p class="townintro">Your home gets the same Cutting Edge crew every visit, and a free walkthrough before any work starts. From weekly mowing to a new paver patio, you deal with one company that shows up when it says it will and keeps you posted.</p>
<h2>Services for your home</h2>
<div class="svcgrid">${resSvc.map((x) => `<a href="${svcPath(x.slug)}"><b>${esc(x.name)}</b><span>${esc(x.line)}</span></a>`).join("")}</div>
<h2>How it works</h2>
<ol class="steps3"><li><b>Tell us what you need</b><span>Send a quote request or call 216-282-3995.</span></li><li><b>Free walkthrough</b><span>We walk your property with you and send an itemized quote.</span></li><li><b>Same crew, every visit</b><span>Your crew knows your property and your preferences.</span></li></ol>
${resMedia.length ? `<h2>Recent work at homes</h2>${workGrid(resMedia)}` : ""}
<p class="small">Looking for snow removal? Our snow and ice management is for <a href="/services/snow-removal/">commercial properties</a> only.</p>
<h2>Common questions</h2><div class="faq">${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}${q.startsWith("Which towns") ? ` <a href="/service-area/">Service area</a>` : ""}</p></details>`).join("")}</div>
</div>
<div class="pg-side"><div class="sidecard"><h3>Get a quote for your home</h3><p>Four quick steps. We call back, usually within one business day.</p><a class="btn sm" href="#quote">Start my quote</a></div></div></div>
${revBlock("What homeowners say")}
${quoteBlock("Free quote for your home", "Tell us what you need. We call back, usually within one business day.", { type: "Residential", source: "residential" })}
</main>`;
  write("residential/index.html", shell({ urlPath: "/residential/", title: `Residential Landscaping Services in Cleveland, OH | ${SITE}`,
    description: `Lawn care, landscape beds, patios, cleanups and pressure washing for homeowners in ${TOWNS.length} Northeast Ohio communities. Free walkthrough and itemized quote: ${PHONE}.`,
    body, image: "/assets/img/towns/h1.jpg", jsonld: `<script type="application/ld+json">${JSON.stringify(faqLd).replace(/</g, "\\u003c")}</script>` }));
  sitemap.push("/residential/");
}

// ---------- service area page ----------
{
  const body = `<main>
${hero([["Home", "/"], ["Service area"]], "Our Service Area", `Landscaping, lawn care, patios and commercial snow and ice management in ${TOWNS.length} cities, villages and townships across ${COUNTIES.filter((c) => c.name !== "Other").length} Northeast Ohio counties.`, "/assets/img/towns/h1.jpg")}
<div class="wrap areapage">
${mapFig(allPins(), "Map of the area Cutting Edge serves", "big")}
${COUNTIES.map((c) => `<section class="cblock" id="${c.slug}"><h2>${esc(c.name)}${c.name === "Other" ? "" : " County"}</h2><p class="small">${c.towns.length} ${c.towns.length === 1 ? "community" : "communities"}</p><ul class="tlist">${c.towns.map((t) => `<li><a href="${townPath(t.slug)}">${esc(t.name)}</a></li>`).join("")}</ul></section>`).join("\n")}
<p>Don't see your town? Call <a href="${TEL}">${PHONE}</a> and ask. We may still be able to help.</p>
</div>
${quoteBlock("Get a free quote", "Four quick steps. We call back, usually within one business day.", { source: "service-area" })}
</main>`;
  write("service-area/index.html", shell({ urlPath: "/service-area/", title: `Service Area: ${TOWNS.length} Towns in Northeast Ohio | ${SITE}`,
    description: `Cutting Edge Landscaping & Design serves ${TOWNS.length} communities in ${COUNTIES.filter((c) => c.name !== "Other").map((c) => c.name).join(", ")} counties. Free quotes: ${PHONE}.`,
    body, image: "/assets/img/towns/h1.jpg", jsonld: LEAFLET_CSS, extraScripts: LEAFLET_JS }));
  sitemap.push("/service-area/");
}

// ---------- blog ----------
{
  const body = `<main><div class="wrap tool"><p class="crumbs"><a href="/">Home</a> / Blog</p><h1>From our crew</h1><p class="lead">Project spotlights, seasonal tips and news from Cutting Edge Landscaping &amp; Design.</p>
${POSTS.length ? postCards(POSTS) : `<p class="empty">New posts are on the way. In the meantime, <a href="/#results">see our recent work</a>.</p>`}</div>
${quoteBlock("Get a free quote", "Four quick steps. We call back, usually within one business day.", { source: "blog" })}</main>`;
  write("blog/index.html", shell({ urlPath: "/blog/", title: `Blog | ${SITE}`, description: "Landscaping tips, project spotlights and news from Cutting Edge Landscaping & Design on Cleveland's east side.", body }));
  sitemap.push("/blog/");
  for (const p of POSTS) {
    const tags = (p.towns || []).map((s) => TOWNS.find((t) => t.slug === s)).filter(Boolean).map((t) => `<li><a href="${townPath(t.slug)}">${esc(t.name)}</a></li>`)
      .concat((p.services || []).map((s) => SVC[s]).filter(Boolean).map((s) => `<li><a href="${svcPath(s.slug)}">${esc(s.name)}</a></li>`));
    const date = p.published_at || p.created_at;
    const body = `<main><article class="wrap post"><p class="crumbs"><a href="/">Home</a> / <a href="/blog/">Blog</a></p><h1>${esc(p.title)}</h1><p class="meta"><time datetime="${String(date).slice(0, 10)}">${fmtDate(date)}</time></p>
${p.video_url ? `<video class="cover" controls muted playsinline preload="none" poster="${esc(p.cover_url || "")}" src="${esc(p.video_url)}"></video>` : p.cover_url ? `<img class="cover" src="${esc(p.cover_url)}" alt="">` : ""}
${md(p.body)}
${tags.length ? `<ul class="tags">${tags.join("")}</ul>` : ""}
</article>
${quoteBlock("Want results like this?", "Four quick steps. We call back, usually within one business day.", { source: "blog-" + p.slug, svc: (p.services || []).map((s) => SVC[s]).filter((s) => s && s.tab != null).flatMap((s) => TABS[s.tab].s) })}</main>`;
    const ld = { "@context": "https://schema.org", "@type": "BlogPosting", headline: p.title, datePublished: date, dateModified: p.updated_at || date, image: p.cover_url || undefined, author: { "@type": "Organization", name: SITE }, publisher: { "@type": "Organization", name: SITE } };
    write(`blog/${p.slug}/index.html`, shell({ urlPath: `/blog/${p.slug}/`, title: p.seo_title || `${p.title} | ${SITE}`, description: p.seo_description || p.excerpt || p.title, body, image: p.cover_url,
      jsonld: `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>` }));
    sitemap.push(`/blog/${p.slug}/`);
  }
}

// ---------- customer pages ----------
{
  const REVIEW_URL = CONFIG.reviewUrl;
  const body = `<main><div class="wrap tool"><p class="crumbs"><a href="/">Home</a> / Leave us a review</p><h1>Leave us a review</h1>
<p class="lead">Thank you for choosing Cutting Edge. A Google review takes a minute and helps other east-side homeowners find a crew they can trust.</p>
<p><a class="btn" href="${esc(REVIEW_URL)}">Write a Google review</a></p>
<div class="tgrid"><div class="tcard"><h2>Scan to review</h2><p>Show this on your phone, or screenshot it for printed cards and invoices.</p>
<div class="qrcard"><img class="lg" src="${LOGO}" alt="Cutting Edge logo"><h3>Loved the work?</h3><p>Scan to leave us a Google review.</p><div class="qr" id="qr" data-url="${esc(REVIEW_URL)}" aria-label="QR code that opens our Google review page"></div><p><b>${PHONE}</b></p><p>${esc(SITE)}</p></div></div>
<div class="tcard"><h2>Thank you</h2><p>Every review helps a local, family-run crew. Questions about your service? Call <a href="${TEL}">${PHONE}</a> and an owner will help.</p></div></div></div></main>`;
  write("review/index.html", shell({ urlPath: "/review/", title: `Leave a Review | ${SITE}`, description: "Leave Cutting Edge Landscaping & Design a Google review.", body, hasQuote: false,
    extraScripts: '<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js"></script>' }));
  const rbody = `<main><div class="wrap tool"><p class="crumbs"><a href="/">Home</a> / Refer Us</p><h1>Refer Us</h1>
<p class="lead">Most of our new clients come from people like you. If you know a neighbor, friend, business owner or property manager who needs a reliable crew, send them our way and we'll take great care of them.</p>
<ol class="steps3"><li><b>Tell us who</b><span>Fill in the form below, or just give them our number: 216-282-3995.</span></li><li><b>We reach out</b><span>We contact them, set up a free walkthrough and send an itemized quote.</span></li><li><b>We keep you posted</b><span>We let you know when we've connected. Thank you for trusting us with the people you know.</span></li></ol>
<form class="mform" id="referForm" novalidate><h2>Who should we contact?</h2><div class="hp" aria-hidden="true"><label>Leave this empty<input id="r-hp" tabindex="-1" autocomplete="off"></label></div>
<div class="row"><div class="field"><label for="r-you">Your name</label><input id="r-you" autocomplete="name"></div><div class="field"><label for="r-yphone">Your phone</label><input id="r-yphone" type="tel" autocomplete="tel"></div></div>
<div class="row"><div class="field"><label for="r-name">Their name</label><input id="r-name"></div><div class="field"><label for="r-phone">Their phone or email</label><input id="r-phone"></div></div>
<div class="field"><label for="r-note">What do they need?</label><textarea id="r-note" placeholder="Lawn care, a patio, snow for their business..."></textarea></div>
<button class="btn" type="submit">Send referral</button><p class="note" id="r-err" role="alert" hidden></p></form>
<div class="mform result" id="referDone" hidden></div></div></main>`;
  write("refer/index.html", shell({ urlPath: "/refer/", title: `Refer Us | ${SITE}`, description: "Know someone who needs a reliable landscaping or commercial snow crew? Refer them to Cutting Edge Landscaping & Design.", body: rbody, hasQuote: false }));
  sitemap.push("/refer/", "/review/");
  write("404.html", shell({ urlPath: "/404", title: `Page not found | ${SITE}`, description: "That page isn't here.", noindex: true, hasQuote: false,
    body: `<main><div class="wrap tool"><h1>That page isn't here</h1><p class="lead">It may have moved when we rebuilt the site. Try one of these:</p><p><a class="btn" href="/">Home</a> <a class="btn ghost" href="/#services">Services</a> <a class="btn ghost" href="/#quote">Free quote</a></p></div></main>` }));
}

// ---------- Netlify form definitions (lets Netlify email you each lead) ----------
const forms = `<!doctype html><html><body>
<form name="quote" data-netlify="true" netlify-honeypot="bot-field" hidden><input name="bot-field"><input name="name"><input name="phone"><input name="email"><input name="property_type"><input name="address"><input name="town"><input name="best_time"><input name="services"><input name="weekly_plan"><textarea name="message"></textarea><input name="source"></form>
<form name="referral" data-netlify="true" netlify-honeypot="bot-field" hidden><input name="bot-field"><input name="referrer_name"><input name="referrer_phone"><input name="name"><input name="contact"><textarea name="message"></textarea></form>
</body></html>`;
write("forms.html", forms);

// ---------- admin ----------
copyDir(path.join(ROOT, "src/admin"), path.join(OUT, "admin"));
write("admin/site-data.json", JSON.stringify({
  // every place on the Service Cities sheet, with the intro the site writes when the admin has none
  siteImages: TAB_VIDEOS.concat([...SITE_IMGS.values()].map((i) => ({ ...i, pages: i.pages.size }))),
  media: MEDIA_ALL.filter((m) => m.svc.length).map((m) => ({ id: m.id, img: m.img, vid: m.vid || null, cap: m.cap, svc: m.svc })),
  cities: CITIES.map((c) => ({ slug: c.slug, name: c.name, county: c.county, type: c.type, auto: townIntro({ ...c, intro: null }, nearby({ ...c }, 8)).join("\n\n") })),
  counties: COUNTY_ORDER,
  services: SERVICES.map((s) => ({ slug: s.slug, name: s.name, path: svcPath(s.slug), title: `${s.h1} in Cleveland, OH | ${SITE}`, description: `${s.lead} Free quotes: ${PHONE}.` })),
  pages: [{ path: "/", name: "Home page", title: "Landscaping, Lawn Care & Commercial Snow Removal | Cleveland, OH | Cutting Edge", description: "Landscaping, lawn care, patios and commercial snow plowing for Cleveland's east side, from Cutting Edge Landscaping & Design in South Euclid, OH. Free quotes: (216) 282-3995." },
    { path: "/residential/", name: "Residential", title: `Residential Landscaping Services in Cleveland, OH | ${SITE}`, description: "Lawn care, landscape beds, patios, cleanups and pressure washing for homeowners across Northeast Ohio." },
    { path: "/service-area/", name: "Service area", title: `Service Area: ${TOWNS.length} Towns in Northeast Ohio | ${SITE}`, description: `Cutting Edge Landscaping & Design serves ${TOWNS.length} communities across Northeast Ohio.` },
    { path: "/blog/", name: "Blog", title: `Blog | ${SITE}`, description: "Landscaping tips, project spotlights and news from Cutting Edge Landscaping & Design on Cleveland's east side." }],
  builtAt: new Date().toISOString(), usingDb,
}));

// ---------- assets, sitemap, robots, redirects ----------
copyDir(path.join(ROOT, "assets"), path.join(OUT, "assets"));
write(`assets/${cssName}`, css);
write(`assets/${jsName}`, siteJs);
write("assets/config.js", `window.CE_CONFIG=${JSON.stringify({ supabaseUrl: SB_URL, supabaseKey: SB_KEY, reviewUrl: CONFIG.reviewUrl, towns: TOWNS.map((t) => t.name) })};`);
write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemap.map((p) => `<url><loc>${CONFIG.siteUrl}${p}</loc><lastmod>${today}</lastmod></url>`).join("\n")}\n</urlset>\n`);
write("robots.txt", `User-agent: *\nAllow: /\nDisallow: /admin/\n\nSitemap: ${CONFIG.siteUrl}/sitemap.xml\n`);
write("_redirects", read("src/redirects.txt"));
write("_headers", `/assets/*\n  Cache-Control: public, max-age=604800\n/assets/config.js\n  Cache-Control: public, max-age=300\n/admin/*\n  X-Robots-Tag: noindex\n  Cache-Control: no-cache\n`);
console.log(`Built ${sitemap.length} pages, ${POSTS.length} posts, ${TOWNS.length} towns, ${PHOTOS.length} admin photos${ANN ? ", 1 announcement" : ""} -> dist/`);
