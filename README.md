# SNAPROOM

A digital photo booth in the browser. Shoot 1–12 photos with your camera (or upload them), drop them into one of 15 themes or a booth you designed yourself, decorate everything, then download, print, or share it with a QR code. Shared booths let friends in different cities add photos to the same room in real time.

React 19 · TypeScript · Vite · Tailwind CSS 4 · Framer Motion · Konva (canvas) · Supabase (Auth, Postgres + RLS, Storage, Realtime, Edge Functions).

## Quick start (one command)

1. Install **Node.js 20+** (https://nodejs.org) and **Docker Desktop** (https://www.docker.com/products/docker-desktop), and open Docker Desktop.
2. Download the code:

```bash
git clone https://github.com/kelsier2008/Snapshot.git
```

3. Go into the folder and run the start script — it installs everything, starts the database, writes the settings files and launches the app:

| Your computer | Command |
|---|---|
| macOS / Linux | `cd Snapshot && ./start-local.sh` |
| Windows (PowerShell) | `cd Snapshot; powershell -ExecutionPolicy Bypass -File .\start-local.ps1` |

4. Open **http://localhost:5173**. Emails (password reset) appear at http://127.0.0.1:54324. Press `Ctrl+C` to stop; `npx supabase stop` shuts the database down.

The first run takes 5–15 minutes (Docker downloads the database images); later runs take about a minute.

---

## Contents

1. [What's in the box](#whats-in-the-box)
2. [Run it locally](#run-it-locally)
3. [Tests](#tests)
4. [Deploy (Vercel only)](#deploy-vercel-only)
5. [Making someone a moderator](#making-someone-a-moderator)
6. [How privacy and sharing work](#how-privacy-and-sharing-work)
7. [Project layout](#project-layout)
8. [Known limitations](#known-limitations)

---

## What's in the box

| Area | Where |
|---|---|
| Email/password auth, password reset, profile, avatar, change email/password, delete account | `src/pages/Auth.tsx`, `src/pages/Settings.tsx`, `supabase/functions/delete-account` |
| Photo booth: 1–12 photos, layouts generated from the count, 0/3/5/10 s countdown, flash, front/back camera, retake/replace/upload | `src/pages/Booth.tsx`, `src/components/Camera.tsx`, `src/lib/layouts.ts` |
| 15 themes (pure data) | `src/lib/themes.ts` |
| Editor: move/resize/rotate, crop + zoom inside frames, 9 filters, brightness/contrast/saturation, text + 10 fonts, signatures with saved styles, ~50 original stickers in 11 categories, doodles, frames, backgrounds and patterns, spacing, undo/redo | `src/components/editor/*`, `src/lib/stickers.ts` |
| Create-your-own booth (blank canvas, freeform frames, save/duplicate/rename/delete as "My Templates") | `src/pages/EditorPages.tsx` |
| Shared booths: invite link + QR, live photo feed, presence, owner controls (lock, reset link, members uploads, remove member, delete) | `src/pages/Rooms.tsx`, migrations `…0001`, `…0003` |
| QR sharing with expiry, revocation, public / members-only, download permission | `src/components/ShareDialog.tsx`, `src/pages/Shared.tsx`, `supabase/functions/share` |
| Community templates: trending/featured/new/popular, categories, search, favourite, report, "use" = private copy, moderation queue | `src/pages/Community.tsx` |
| Gallery: creations, photos, templates, favourites, share links | `src/pages/Gallery.tsx` |
| Export: high-res PNG, JPEG, 4×6 in print sheet — rendered from the same canvas you edit | `src/components/editor/Editor.tsx` |

---

## Run it locally

Requirements: Node 20+, Docker (for the local Supabase stack).

```bash
npm install
```

```bash
npx supabase start
```

This starts Postgres, Auth, Storage, Realtime and a local mail catcher (Mailpit at http://127.0.0.1:54324 — password-reset emails land there). It applies every migration in `supabase/migrations`.

Edge functions are served separately:

```bash
echo "SNAPROOM_FUNCTIONS_URL=http://127.0.0.1:54321/functions/v1" > supabase/functions/.env
```

```bash
npx supabase functions serve
```

Create `.env.local` from the example and fill in the two values printed by `npx supabase status` (`API_URL` and `ANON_KEY`):

```bash
cp .env.example .env.local
```

Then:

```bash
npm run dev
```

Open http://localhost:5173. The camera needs a secure context: `localhost` counts; a LAN IP over plain `http` does not.

---

## Tests

| Command | What it covers | Needs |
|---|---|---|
| `npm run typecheck` | Strict TypeScript across the app | — |
| `npm test` | Unit tests: every layout × photo count fits and doesn't overlap, all 15 themes generate valid designs, re-spacing/re-counting keeps photos, document sanitiser rejects foreign buckets / path traversal / oversize values | — |
| `npm run test:integration` (add `SNAPROOM_FUNCTIONS_URL=http://localhost:3999/api` with `node scripts/serve-api.mjs` running to test the Vercel Functions instead) | 41 security tests against the real database and functions: users can't read or write each other's projects, photos or storage; share links (owner-only creation, no storage URLs exposed, forged/replayed grants rejected, revoke and expiry take effect immediately, members-only links); rooms (join, lock, reset invite, remove, delete); community (forced fields ignored, copies never modify originals, favourites/reports counters, auto-hide at 3 reports, admin removal); account deletion | `supabase start` + `functions serve` |
| `npm run test:e2e` | 10 browser flows (including the guest smoke test below) in Chromium with a fake camera: staying signed in / remembered email / shared-computer mode; guest booth (camera stays off until asked), sign-up → shoot 3 photos → save → QR link opens for a stranger → revoke cuts them off; two accounts join a shared room and see each other's photo arrive live; publish to community → another user uses a copy; password reset through the emailed link; editor export (decorations change the PNG, guest edits survive the login redirect); custom booth → My Template → duplicate → reuse in the booth | `supabase start` + `functions serve` + `npm run dev` |
| `E2E_BASE_URL=https://your-app.vercel.app npx playwright test e2e/live-smoke.spec.ts --trace off` | Smoke test for a deployed site, as a guest (creates no account, stores nothing): landing, community feed from Supabase, share-link lookup through `/api/share`, shoot → decorate → download a strip | a deployed site |

If Playwright's own browser isn't installed, point it at any Chromium: `PW_CHROMIUM_PATH=/path/to/chrome npm run test:e2e`.

---

## Deploy (Vercel only)

Everything deploys from Vercel. The database, logins, storage and realtime come from a Supabase project that Vercel creates and connects for you; the two server functions (QR share links, account deletion) run as Vercel Functions in `api/`.

1. **Import the repo:** https://vercel.com/new → pick this GitHub repository. Framework, build command and output come from `vercel.json`.
2. **Add the database:** in the Vercel project → **Storage** → **Create / Connect** → **Supabase**. Keep *Production* and *Preview*, leave the *Supabase Preview Branch* boxes unticked, leave **Connection Name empty** (anything typed there is prefixed to every variable name), then **Connect**.
3. **Deploy** (or **Redeploy** if a deploy already ran before step 2). Every build runs `scripts/migrate.mjs`, which creates any missing tables, security rules, storage buckets and realtime settings over the integration's database connection, then builds the site. Already-applied migrations are skipped.
4. **Point logins at your site:** open the Supabase project (Vercel → Storage → your database → *Open in Supabase*):
   - **Authentication → URL Configuration:** *Site URL* = your Vercel address (e.g. `https://snapshot-xyz.vercel.app`); add `https://snapshot-xyz.vercel.app/**` under *Redirect URLs*. Password-reset links use this.
   - **Authentication → Sign In / Providers → Email:** turn **Confirm email** off if you want friends to sign up instantly. Supabase's built-in email sender only allows a few emails per hour; for real email confirmation set up your own SMTP under **Authentication → Emails → SMTP**.

Variables the app reads (all set by the integration; no manual setup needed):

| Variable | Used by |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (or `…_PUBLISHABLE_KEY`) | the website (public values) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | `api/` functions (server only, never sent to browsers) |
| `POSTGRES_URL_NON_POOLING` / `POSTGRES_URL` | `scripts/migrate.mjs` during the build |
| `ALLOWED_ORIGINS` (optional) | CORS allow-list for `api/`; same-origin calls don't need it |

Without the integration you can set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` yourself (Supabase → Project Settings → API), plus `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `POSTGRES_URL`. Never expose the service role key in a `VITE_` or `NEXT_PUBLIC_` variable.

**Hosting the functions on Supabase instead** (any host other than Vercel): `npx supabase link --project-ref <ref>`, `npx supabase db push --remote`, `npx supabase functions deploy share --no-verify-jwt --use-api` and the same for `delete-account`, `npx supabase secrets set SNAPROOM_FUNCTIONS_URL=https://<ref>.supabase.co/functions/v1`. The site then uses `<SUPABASE_URL>/functions/v1` automatically.

---

## Making someone a moderator

There is deliberately no UI to grant moderator rights. In the Supabase SQL editor:

```sql
update public.profiles set is_admin = true
where id = (select id from auth.users where email = 'moderator@example.com');
```

Moderators get a shield icon in the header (→ `/admin`): open reports, dismiss (re-publishes an auto-hidden template) or remove, and can feature templates from a template's page. A trigger stops anyone from granting this flag through the API.

---

## How privacy and sharing work

- **Everything starts private.** Projects, photos, templates, rooms and share links are protected by Row Level Security on every table; storage buckets for photos, room photos and exports are private and scoped per user folder.
- **Camera consent.** The camera only starts when you press *Turn on camera*, stops when you leave the page or hide the tab, and captured photos stay in the browser tab's memory until you press *Save*.
- **QR / share links** are random 32-character tokens. Viewers never receive a storage URL: images are streamed by the `share` function, which re-checks the link (revoked? expired? downloads allowed? members only?) on every image request, using short-lived signed grants. Turning a link off takes effect immediately, even for pages already open.
- **Shared rooms** are visible only to members; the realtime channel is private and authorized by the same membership rules. Joining works from any network — it only needs the invite link.
- **Community templates** are published copies with all photos removed. Using one creates your own private copy; the original can only be changed by its creator.
- **Staying signed in.** *Keep me signed in on this computer* (ticked by default) keeps the session in `localStorage` and remembers the email address — never the password — so returning users only type their password. Unticked, the session lives in `sessionStorage` (gone when the tab closes) and no email is remembered. *Not you?* on the log-in page forgets the email. Code: `src/lib/remember.ts`.
- **Account deletion** removes the auth user, every row (via cascades) and every stored file the user owns.

Rate limits: database triggers cap, per user, how many projects, photos, templates, signature styles, rooms, room photos and share links can be created per hour, and community posts and reports per day; the share function adds per-IP limits and account deletion a per-user limit. Uploads are type-sniffed, size-limited (bucket limits plus client checks), re-encoded (which strips EXIF/GPS) and downscaled before upload.

---

## Project layout

```
src/
  pages/            route screens (Landing, Auth, Booth, EditorPages, Gallery, Rooms, Community, Settings, Shared)
  components/       AppLayout, Camera, ShareDialog, PublishDialog, LayoutMini, ui/ (design system)
  components/editor Konva canvas, panels, history
  lib/              api (all data access), auth, design model + sanitiser, layouts, themes, stickers, images, fonts
supabase/
  migrations/       schema + RLS, storage, realtime authorization
  functions/        share (QR viewer + image proxy), delete-account — logic in _shared/handlers.js
api/                the same two functions as Vercel Functions
scripts/            start-local, migrate (runs on Vercel builds), serve-api (local stand-in for Vercel)
tests/integration/  security suite (vitest, real stack)
e2e/                Playwright browser flows
```

---

## Known limitations

- Photos from a shared room that you used in your own creation stop loading if you later leave or are removed from that room (they stay the room's photos, by design).
- Realtime *delete* notifications aren't filtered by RLS (a Supabase limitation): a room member could observe the IDs (UUIDs only, no content) of deleted rows in rooms they belong to.
- Unsaved camera shots live only in the current tab; closing the tab before saving discards them (deliberate — nothing is uploaded without consent).
- The e2e suite runs in Chromium only.
