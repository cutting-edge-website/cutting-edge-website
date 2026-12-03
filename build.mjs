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
function write(rel, content) { const f = path.join(OUT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, content); }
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
const [dbTowns, dbPosts, dbPhotos, dbSeo, dbAnn] = await Promise.all([
  sb("towns", "select=*&active=eq.true&order=sort.asc,name.asc"),
  sb("posts", "select=*&published=eq.true&order=published_at.desc.nullslast,created_at.desc"),
  sb("photos", "select=*&active=eq.true&order=sort.asc,created_at.desc"),
  sb("page_seo", "select=*"),
  sb("announcements", "select=*&active=eq.true&order=created_at.desc"),
]);
const usingDb = !!dbTowns;
console.log(usingDb ? "Loaded content from Supabase" : "Supabase not reachable: building from data/site.json");
const TOWNS = (dbTowns && dbTowns.length ? dbTowns : SEED.towns).map((t) => ({ ...t, status: t.status === "growing" ? "growing" : "core" }));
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
for (const t of TOWNS) {
  if (COORDS[t.slug]) continue;
  const c = await geocode(t.name);
  if (c && c[0] > 40 && c[0] < 42.5 && c[1] > -83 && c[1] < -80) { COORDS[t.slug] = c; console.log(`Map pin found for ${t.name}`); }
  else console.warn(`! No map pin for ${t.name} (it still appears in the town list)`);
  await new Promise((r) => setTimeout(r, 1100));
}
const POSTS = dbPosts || [];
const PHOTOS = dbPhotos || [];
const SEO = Object.fromEntries((dbSeo || []).map((r) => [r.path, r]));
const ANN = (dbAnn || []).find((a) => (!a.starts_on || a.starts_on <= today) && (!a.ends_on || a.ends_on >= today)) || null;
const SERVICES = SEED.services, TABS = SEED.tabs;
const SVC = Object.fromEntries(SERVICES.map((s) => [s.slug, s]));

// ---------- shared pieces ----------
const css = read("src/styles.css") + read("src/styles-extra.css");
const cssName = `styles.${crypto.createHash("md5").update(css).digest("hex").slice(0, 8)}.css`;
const siteJs = read("src/site.js");
const jsName = `site.${crypto.createHash("md5").update(siteJs + JSON.stringify(CONFIG)).digest("hex").slice(0, 8)}.js`;
const HEADER = read("src/header.html");
const FOOTER = read("src/footer.html")
  .replace("{{FSVC}}", SERVICES.map((s) => `<li><a href="${svcPath(s.slug)}">${esc(s.name)}</a></li>`).join(""))
  .replace("{{FTOWN}}", TOWNS.map((t) => `<li><a href="${townPath(t.slug)}">${esc(t.name)}</a></li>`).join(""));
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
<link rel="icon" type="image/png" href="${LOGO}">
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
const chips = (skip) => `<ul class="chips">${TOWNS.filter((t) => t.slug !== skip).map((t) => `<li><a href="${townPath(t.slug)}">${esc(t.name)}</a></li>`).join("")}</ul>`;
const svcGrid = (skip) => `<div class="svcgrid">${SERVICES.filter((s) => s.slug !== skip).map((s) => `<a href="${svcPath(s.slug)}"><b>${esc(s.name)}</b><span>${esc(s.line)}</span></a>`).join("")}</div>`;
const postCards = (list) => `<div class="bloglist">${list.map((p) => `<a class="bcard" href="/blog/${p.slug}/">${p.cover_url ? `<img src="${esc(p.cover_url)}" alt="" loading="lazy">` : ""}<div><time datetime="${(p.published_at || p.created_at || "").slice(0, 10)}">${fmtDate(p.published_at || p.created_at)}</time><h3>${esc(p.title)}</h3>${p.excerpt ? `<p>${esc(p.excerpt)}</p>` : ""}</div></a>`).join("")}</div>`;
const svcHero = (s) => s.hero_url || (s.tab != null ? TABS[s.tab].p : null) || (HOME.match(/<img class="bg on"[^>]*src="([^"]+)"/) || [])[1];

// ---------- "Towns we serve": real map + town list ----------
function areaSection() {
  const base = TOWNS.find((t) => t.slug === "south-euclid");
  const rest = TOWNS.filter((t) => t !== base);
  const items = (base ? [{ ...base, num: "HQ", hq: true }] : []).concat(rest.map((t, i) => ({ ...t, num: String(i + 1) })));
  const pins = items.filter((t) => COORDS[t.slug]).map((t) => ({ n: t.name, u: townPath(t.slug), c: COORDS[t.slug], k: t.num, hq: !!t.hq, g: t.status === "growing" }));
  const li = items.map((t) => `<li${t.hq ? ' class="hq"' : t.status === "growing" ? ' class="grow"' : ""}><a href="${townPath(t.slug)}"><b>${t.num}</b>${esc(t.name)}${t.hq ? " (our base)" : ""}</a></li>`).join("");
  return `<section class="area" id="area"><div class="wrap">
  <h2>Serving Cleveland's east side and Northeast Ohio</h2>
  <span class="rule"></span>
  <div class="areagrid">
    <figure class="map livemap"><div id="svcmap" role="region" aria-label="Map of the towns Cutting Edge serves"></div>
      <figcaption>Tap a pin for that town's page. Map © OpenStreetMap contributors.</figcaption></figure>
    <div>
      <p>Based in South Euclid. Tap a town for local details:</p>
      <ol class="legend">${li}</ol>
      <p>Not on the list? Call 216-282-3995 and ask.</p>
    </div>
  </div>
  <script type="application/json" id="map-data">${JSON.stringify(pins).replace(/</g, "\\u003c")}</script>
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
  write("index.html", shell({ urlPath: "/", title: "Landscaping, Lawn Care & Snow Removal | Cleveland East Side | Cutting Edge",
    description: "Landscaping, lawn care, patios and commercial snow plowing for Cleveland's east side, from Cutting Edge Landscaping & Design in South Euclid, OH. Free quotes: (216) 282-3995.",
    body, image: heroImg, jsonld: `<script type="application/ld+json">${JSONLD}</script>\n<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css">`,
    extraScripts: '<script src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js"></script>' }));
  sitemap.push("/");
}

// ---------- service pages ----------
for (const s of SERVICES) {
  const tab = s.tab != null ? TABS[s.tab] : null;
  const media = tab ? `<video muted loop playsinline preload="none" poster="${esc(tab.p)}" src="${esc(tab.v)}" aria-label="${esc(tab.c)}" data-autoplay></video>`
    : `<img src="${esc(svcHero(s))}" alt="${esc(s.name)}" loading="lazy">`;
  const snowBtn = s.snow ? `<button type="button" class="btn ghost" id="snowbtn">Request a snow contract</button>` : "";
  const body = `<main>
${hero([["Home", "/"], ["Services", "/#services"], [s.name]], s.h1, s.lead, svcHero(s), snowBtn)}
<div class="wrap pg-body"><div>
<h2>${esc(s.name)} on Cleveland's east side</h2>
${s.body.map((p) => `<p>${esc(p)}</p>`).join("\n")}
<h2>What's included</h2><ul class="inc">${s.inc.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>
<h2>Common questions</h2><div class="faq">${s.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}</div>
<h2>Towns we serve</h2>${chips()}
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
for (const t of TOWNS) {
  const title = `Landscaping & Lawn Care in ${t.name}, OH`;
  const lead = t.status === "core"
    ? `Lawn care, landscape design, patios, cleanups and commercial snow plowing for homes, HOAs and businesses in ${t.name}, from our base in South Euclid.`
    : `We're growing our routes into ${t.name}. Lawn care, landscaping, patios and commercial snow plowing; send a request or call to check availability for your street.`;
  const intro = t.intro ? t.intro.split(/\n\s*\n/).map((p) => `<p class="townintro">${esc(p.trim())}</p>`).join("\n") : "";
  const related = POSTS.filter((p) => (p.towns || []).includes(t.slug)).slice(0, 3);
  const body = `<main>
${hero([["Home", "/"], ["Towns we serve", "/#area"], [t.name]], title, lead, t.hero_url)}
<div class="wrap pg-body"><div>
${intro}
<h2>Services in ${esc(t.name)}</h2>${svcGrid(null)}
<h2>Why ${esc(t.name)} property owners call us</h2><ul class="inc">${["Free on-site walkthrough and itemized quote", "The same crew on your property every visit", "Licensed and insured, BBB accredited (A+)", "4.9 stars across 31 Google reviews", "Three owners involved in the work every day"].map((x) => `<li>${x}</li>`).join("")}</ul>
${related.length ? `<h2>From our crew in ${esc(t.name)}</h2>${postCards(related)}` : ""}
<h2>Nearby towns we serve</h2>${chips(t.slug)}
</div>
<div class="pg-side">${t.side_url ? `<img src="${esc(t.side_url)}" alt="Recent Cutting Edge work near ${esc(t.name)}" loading="lazy">` : ""}<div class="sidecard"><h3>Get a quote in ${esc(t.name)}</h3><p>Four quick steps, and your town is already filled in.</p><a class="btn sm" href="#quote">Start my quote</a></div></div></div>
${revBlock("What our clients say", t.name)}
${quoteBlock(`Free quote in ${t.name}`, "Tell us what you need. We call back, usually within one business day.", { town: t.name, source: "town-" + t.slug })}
</main>`;
  write(`landscaping/${t.slug}-oh/index.html`, shell({ urlPath: townPath(t.slug), title: t.seo_title || `${title} | ${SITE}`, description: t.seo_description || `${lead} Free quotes: ${PHONE}.`, body, image: t.hero_url }));
  sitemap.push(townPath(t.slug));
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
${p.cover_url ? `<img class="cover" src="${esc(p.cover_url)}" alt="">` : ""}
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
  const rbody = `<main><div class="wrap tool"><p class="crumbs"><a href="/">Home</a> / Refer a neighbor</p><h1>Refer a neighbor</h1>
<p class="lead">Most of our new clients come from people like you. Send us a neighbor, friend or property manager and we'll take great care of them.</p>
<form class="mform" id="referForm" novalidate><h2>Who should we contact?</h2><div class="hp" aria-hidden="true"><label>Leave this empty<input id="r-hp" tabindex="-1" autocomplete="off"></label></div>
<div class="row"><div class="field"><label for="r-you">Your name</label><input id="r-you" autocomplete="name"></div><div class="field"><label for="r-yphone">Your phone</label><input id="r-yphone" type="tel" autocomplete="tel"></div></div>
<div class="row"><div class="field"><label for="r-name">Their name</label><input id="r-name"></div><div class="field"><label for="r-phone">Their phone or email</label><input id="r-phone"></div></div>
<div class="field"><label for="r-note">What do they need?</label><textarea id="r-note" placeholder="Lawn care, a patio, snow for their business..."></textarea></div>
<button class="btn" type="submit">Send referral</button><p class="note" id="r-err" role="alert" hidden></p></form>
<div class="mform result" id="referDone" hidden></div></div></main>`;
  write("refer/index.html", shell({ urlPath: "/refer/", title: `Refer a Neighbor | ${SITE}`, description: "Refer a neighbor to Cutting Edge Landscaping & Design.", body: rbody, hasQuote: false }));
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
  services: SERVICES.map((s) => ({ slug: s.slug, name: s.name, path: svcPath(s.slug), title: `${s.h1} in Cleveland, OH | ${SITE}`, description: `${s.lead} Free quotes: ${PHONE}.` })),
  pages: [{ path: "/", name: "Home page", title: "Landscaping, Lawn Care & Snow Removal | Cleveland East Side | Cutting Edge", description: "Landscaping, lawn care, patios and commercial snow plowing for Cleveland's east side, from Cutting Edge Landscaping & Design in South Euclid, OH. Free quotes: (216) 282-3995." },
    { path: "/blog/", name: "Blog", title: `Blog | ${SITE}`, description: "Landscaping tips, project spotlights and news from Cutting Edge Landscaping & Design on Cleveland's east side." }],
  builtAt: new Date().toISOString(), usingDb,
}));

// ---------- assets, sitemap, robots, redirects ----------
copyDir(path.join(ROOT, "assets"), path.join(OUT, "assets"));
write(`assets/${cssName}`, css);
write(`assets/${jsName}`, siteJs);
write("assets/config.js", `window.CE_CONFIG=${JSON.stringify({ supabaseUrl: SB_URL, supabaseKey: SB_KEY, reviewUrl: CONFIG.reviewUrl })};`);
write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemap.map((p) => `<url><loc>${CONFIG.siteUrl}${p}</loc><lastmod>${today}</lastmod></url>`).join("\n")}\n</urlset>\n`);
write("robots.txt", `User-agent: *\nAllow: /\nDisallow: /admin/\n\nSitemap: ${CONFIG.siteUrl}/sitemap.xml\n`);
write("_redirects", read("src/redirects.txt"));
write("_headers", `/assets/*\n  Cache-Control: public, max-age=604800\n/assets/config.js\n  Cache-Control: public, max-age=300\n/admin/*\n  X-Robots-Tag: noindex\n  Cache-Control: no-cache\n`);
console.log(`Built ${sitemap.length} pages, ${POSTS.length} posts, ${TOWNS.length} towns, ${PHOTOS.length} admin photos${ANN ? ", 1 announcement" : ""} -> dist/`);
