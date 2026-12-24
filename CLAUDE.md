# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

AracFirsat2026 is a Turkish zero-kilometer (new) car price comparison website with test drive lead collection. It runs as an Express.js server with a SQLite database (better-sqlite3) and serves a vanilla HTML/CSS/JS frontend.

## Commands

- **Start server:** `npm start` (runs on port 3000, or `PORT` env)
- **Dev mode (auto-reload):** `npm run dev` (uses `node --watch`)
- **Install dependencies:** `npm install`

- **Pre-publish check:** `node kreatif/kontrol.js` (read-only: JS syntax, `public/` vs `docs/`, vehicle data, form constants, campaign pages)

There is no test framework, linter or build step. `.github/workflows/kontrol.yml` runs the check above on every PR and fails if `node kreatif/seo-uret.js` would change any file. `docs/` on `main` is the live site, so changes go in through a PR.

## Architecture

### Backend (`server.js` - single file)

All backend logic lives in one file:
- **Database:** SQLite via better-sqlite3 with WAL mode. DB file is `aracfirsat.db`. Tables: `araclar` (vehicles), `leads` (test drive requests), `fiyat_gecmisi` (price history). Schema is created on startup with ALTER TABLE migrations for new columns.
- **Seed data:** 51 cars are seeded on first run when `araclar` table is empty; 17 motorcycles are seeded when there are no `tip = 'motosiklet'` rows.
- **Vehicle type:** `araclar.tip` is `otomobil` or `motosiklet`. Car segments: sedan/suv/hatchback/crossover; motorcycle segments: scooter/naked/adventure/sport/touring/cruiser. Motorcycle `hp` is metric PS.
- **Lead scoring:** `leadPuanHesapla()` scores leads 0-100 based on luxury brand, email provided, notes length, preferred date, city size, and vehicle price.
- **Admin auth:** Simple header-based auth (`x-admin-key` header) - not session-based. The password comes from `ADMIN_SIFRE` in the environment or `.env` (see `.env.example`); unset = admin API closed. Never hardcode it: this repo is public.
- **Email:** Nodemailer integration (disabled by default via `MAIL_CONFIG.enabled`).
- **Cron:** Monthly price update reminder via node-cron (1st of each month, 09:00 Istanbul time).

### API Routes

Public:
- `GET /api/araclar` - list vehicles (filterable by tip/marka/segment/yakit, sortable)
- `GET /api/markalar` - distinct brand list (optional `?tip=`)
- `POST /api/leads` - submit test drive lead
- `POST /api/leads/hizli` - quick lead (phone only, for exit-intent)
- `GET /api/fiyat-gecmisi/:aracId` - price history for a vehicle

Admin (require `x-admin-key` header):
- CRUD for leads and vehicles under `/api/admin/`
- `GET /api/admin/istatistikler` - dashboard stats
- `PATCH /api/admin/araclar/:id/fiyat` - single price update with history
- `POST /api/admin/fiyat-guncelle/toplu` - bulk percentage-based price update
- `GET /api/admin/leads/export` - CSV export

### Frontend

- `public/index.html` - main consumer-facing page (vehicle listing, comparison, test drive form)
- `public/admin.html` - admin panel
- `public/app.js` - client-side JS with embedded vehicle data for static fallback
- `public/style.css` - all styles

### Dual Deployment

- **Dynamic:** Express server with SQLite (`server.js` + `public/`)
- **Static (GitHub Pages):** `docs/` folder mirrors `public/` with hardcoded vehicle data in `app.js` (no API calls). When updating vehicles or frontend, `docs/` must be synced manually.

### Lead Storage on the Static Site

- On GitHub Pages there is no server, so `leadIlet()` in `app.js` writes every lead to Supabase (`SUPABASE_URL` / `SUPABASE_ANON_KEY` constants; empty = skipped) and, only when an email is present, to the HubSpot form. The HubSpot form requires `email` and rejects phone-only submissions with 400.
- Table, RLS and grants: `supabase/leads.sql` (anon can only INSERT; leads are read in the Supabase dashboard).
- Lead summary email: `supabase/lead-ozet.sql` schedules `lead_ozet_gonder()` with pg_cron at 09:00 and 21:00 Istanbul; it emails the last 12 hours' lead count by source (rows whose `ad_soyad` starts with `TEST` are skipped) through the Resend API via pg_net. The Resend key and recipient live in Supabase Vault (`resend_api_key`, `lead_bildirim_alici`, optional `lead_bildirim_gonderen`), never in the repo. Add a label for each new campaign `kaynak` there.
- Kiva CRM forwarding (TOFAŞ, doc "KIVA CRM – Smatch Lead Entegrasyon 2026.1"): `supabase/kiva.sql` adds `kiva_*`, `bayi`, `izin_metni`, `ip`, `tarayici` columns, a BEFORE INSERT trigger that fills ip/tarayici from PostgREST request headers, the `kiva_token` table and an INSERT trigger on `kampanya-%` leads that calls the `kiva-gonder` Edge Function (`supabase/functions/kiva-gonder/index.ts`, deployed from the Dashboard with JWT verification off; authenticated by Vault `kiva_tetik_anahtari` = Edge secret `KIVA_TETIK_ANAHTARI`). The function posts `{records:[...]}` to `KIVA_API_URL/data/crm/lead` (lead_source 93 Smatch, brand/model per kaynak in `KAMPANYALAR`), caches the 24h token in `kiva_token`, and builds `consent_proof` from the stored checkbox texts, IP, user agent and the live privacy page. Missing Kiva secrets = dry mode (`kuru`); no dealer = `eksik`. Resend with `select public.lead_kiva_bekleyenleri_ilet(true);`. Run the SQL before publishing a form that writes new columns, or inserts fail.
- Campaign dealer list: `node kreatif/kiva-bayi-guncelle.js [marka]` writes `public|docs/kampanya/citroen-bayiler.json` from Kiva's public ESE lists; the campaign form's city select (`data-bayi-listesi`) shows only cities with dealers. Rerun monthly while a campaign runs.

### Campaign pages (`/kampanya/*.html`)

- Standalone lead pages that load `kampanya.js` instead of `app.js`. The form's `data-kaynak` must match `^kampanya-[a-z0-9-]+$` (Supabase `leads_kaynak_check`, see `supabase/kampanya-kaynak.sql`) and `data-arac` names the vehicle. `kampanya.js` duplicates the Supabase/HubSpot constants from `app.js`; change both together.
- Campaign pages are `noindex` and never go in the sitemap. Images live in `img/kampanya/`. The homepage has a `KAMPANYA ŞERİDİ` block under the hero and a "Kampanya" nav link; remove both when the campaign ends.

## Key Conventions

- All UI text, variable names, and comments are in Turkish
- Currency is Turkish Lira (TRY), formatted as `1.285.000 ₺`
- Vehicle images follow `car-{N}.jpg` (cars) and `moto-{N}.jpg` (motorcycles) in `public/img/` and `docs/img/`; every photo needs a credit in `fotograf-kaynaklari.html`
- Static motorcycle data lives in `MOTOSIKLET_VERILERI` in `app.js` (ids start at 101); `?tip=motosiklet` opens the motorcycle tab
- Database column names are in Turkish (e.g., `marka`, `fiyat`, `yakit`, `sehir`)
- Lead statuses: `yeni`, `arandi`, `randevu`, `tamamlandi`, `iptal`

## Fiyat Radarı (social media price-change images)

- `node kreatif/fiyat-radari.js kaydet [YYYY-MM-DD]` snapshots active prices from `docs/app.js` into `veri/fiyat-gecmisi.json`. Run it after every monthly price update.
- `node kreatif/fiyat-radari.js uret [--tip otomobil|motosiklet|hepsi] [--adet 5]` diffs the last two snapshots and renders feed (1080x1350) and story (1080x1920) PNGs into `kreatif/cikti/` (gitignored) via headless Chrome, using `kreatif/fiyat-radari.html`.
- `node kreatif/fiyat-guncelle.js guncellemeler.json [YYYY-MM-DD]` writes researched prices (`[{id, fiyat, yeni_model?, aktif?}]`, `fiyat: null` = skip) into `public/app.js`, copies it to `docs/app.js` and sets `FIYAT_GUNCELLEME_TARIHI`. Monthly order: research → fiyat-guncelle → seo-uret → fiyat-radari kaydet → fiyat-radari uret → commit & push → (after Pages deploys) indexnow.
- `uret` ignores changes below `--esik` percent (default 0.5) so 100 TL roundings don't appear.
- A vehicle is only compared when its marka+model string is identical in both snapshots (trim changes are skipped). `--ornek` renders with made-up prices and an "ÖRNEK" watermark — never post those.

## SEO pages (`kreatif/seo-uret.js`)

- The homepage renders vehicles with JS, which AI crawlers (GPTBot, ClaudeBot, PerplexityBot) don't run. `node kreatif/seo-uret.js` reads `docs/app.js` and writes static HTML: `docs/fiyat/<slug>.html` per active vehicle, `docs/fiyat-listesi.html`, `docs/sitemap.xml`, `docs/llms.txt`, and the `<!-- SEO:KARTLAR -->` / `<!-- SEO:ITEMLIST -->` blocks in `docs/index.html` and `public/index.html`. Never hand-edit those outputs; rerun the script after any vehicle or price change.
- `aracSlug()` in `app.js` and `slugYap()` in the script must stay identical, or card links break.
- Titles stay ≤60 characters and meta descriptions ≤160 (Bing Site Scan flags longer ones); `aracBasligi()` / `aracAciklamasi()` shorten automatically. Keep the hand-written homepage title and description within the same limits. Never list a `noindex` page in the sitemap.
- The FAQ text exists twice in `index.html` (visible `#sss` section and `FAQPage` JSON-LD); keep them in sync.

## IndexNow (`kreatif/indexnow.js`)

- Pings Bing/Yandex about changed pages. `node kreatif/indexnow.js [git-ref]` sends pages under `docs/` changed in `<git-ref>..HEAD` (default `HEAD~1`); `--hepsi` sends every sitemap URL; `--kuru` only prints the list.
- Run it only after GitHub Pages has published the push, or engines crawl the old page. It refuses to send if the key file `docs/69db4784ba09070e51ade1e87a2fb822.txt` isn't live; never delete or rename that file.
- Pages deploy from `main`. The folder sits in iCloud-synced Desktop, which creates `* 2.*` conflict copies; `.gitignore` excludes them so they never deploy.
