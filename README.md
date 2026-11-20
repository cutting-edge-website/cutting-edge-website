# Cutting Edge Landscaping & Design website

- **Live site:** built by Netlify from this repo (`node build.mjs` → `dist/`).
- **Admin:** `/admin/` (sign in with charlie@cuttingedgecle.com). Leads, announcements, blog, photos, towns, SEO.
- **Database:** Supabase project `cutting-edge-website`. One-time setup script: `supabase/setup.sql`.

## How content flows
Admin edits are saved in Supabase. Saving triggers a Netlify rebuild (build hook, set in Admin > Settings) and the changes are live in about a minute. Announcements show instantly.

## Files
- `build.mjs` – builds every page (no dependencies)
- `src/` – page parts, styles, `site.js` (visitor script), `config.mjs` (site address + Supabase keys), `redirects.txt` (old Wix addresses), `admin/`
- `data/site.json` – service text, the service explorer, and the starting list of towns (used if Supabase can't be reached)
- `assets/` – photos and videos
