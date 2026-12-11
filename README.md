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
2. [The Message Booth](#the-message-booth)
3. [SNAPROOM Friends](#snaproom-friends)
4. [Run it locally](#run-it-locally)
5. [Tests](#tests)
6. [Deploy (Vercel only)](#deploy-vercel-only)
7. [Making someone a moderator](#making-someone-a-moderator)
8. [How privacy and sharing work](#how-privacy-and-sharing-work)
9. [Project layout](#project-layout)
10. [Known limitations](#known-limitations)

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
| The Message Booth: private 1:1 and group chats with Polaroid messages, sealed letters, time capsules, voice notes, photo replies, a memory wall, an optional daily question and photo streaks ([details below](#the-message-booth)) | `src/pages/Messages.tsx`, `src/pages/MemoryWall.tsx`, `src/components/messages/*`, `src/lib/messages.ts`, `src/lib/messaging.tsx`, migration `20261211000001_message_booth.sql` |
| SNAPROOM Friends: search by username or SNAPROOM ID, friend requests, personal invitation links with QR, profiles, favourites, blocking, privacy controls, an optional activity feed, and links into chats, shared booths and creations ([details below](#snaproom-friends)) | `src/pages/Friends.tsx`, `src/components/friends/*`, `src/lib/friends.ts`, migration `20261212000001_friends.sql` |

---

## The Message Booth

A messaging space with the look of a photo-booth scrapbook. Open it from **Messages** in the top bar (`/messages`).

**Starting a chat.** Each person picks a username in **Settings → Profile**. To start a chat you type someone's *exact* username: there is no directory to browse. By default only **friends** can start a new chat with you; **Settings → Friends & privacy** has *Who can message me* (Everyone / Friends only / Nobody) and *Who can find me in search*. Chats that already exist carry on; block someone to stop them.

| Feature | How it works |
|---|---|
| Chat (1:1 and groups) | Live text, photos and voice notes; timestamps, "Sent / Seen / Seen by N", typing indicator, online status, replies, edit (24 h), delete for everyone, search across your chats, unread badges, and sync across devices and tabs |
| Polaroid messages | Photo (camera or upload) → border, background, film, caption font, orange date stamp, typed or drawn signature, draggable stickers, optional voice note. The recipient gets the finished 1000×1220 card |
| Letters | Envelope, paper, handwriting font, ink, stickers and signature; the letter arrives sealed and opens with an envelope animation. The sender sees "opened by …" |
| Photo replies | *Reply with a photo* on any message, or the camera button: take or upload photos, pick a look, add a caption |
| Reactions | Original hearts, stars, flowers, cute characters, film and hand-drawn doodles, plus custom rubber stamps with your own text (up to 10 characters) |
| Memory wall | Each conversation's photos, Polaroids and group strips land there automatically. You can also add photos by hand, caption them, pin them and file them into shared albums. A Daily answers tab and a private My favourites tab sit alongside. Only the conversation's members can see it |
| Time capsules | Text and photos sealed until a date you pick. The *database clock* decides when they open; until then nobody but the sender can read them, not even through the API. Recipients get one notification at unlock time |
| Daily question (optional, off by default) | The same question for everyone each day. Answers show together; *Skip today* is always there |
| Photo streaks (optional, off by default, 1:1 only) | Counts the days you both shared a photo (UTC days). No reminders; it can be switched off any time |
| Groups | Name, picture, invitations (people accept before they join), invite link that admins can reset, owner/admin/member roles (admins remove members; only the owner removes admins), group photo strips that each member fills from wherever they are |
| Booth shortcut | *Booth* in the chat's **+** tray opens the photo booth. The editor then shows *Send to …*, which drops the finished strip into the chat |
| Notifications | In-app bell. Message chatter collapses into one notification per chat, and reading the chat clears it. Each kind can be switched off in **Settings**, and each chat can be muted |

**Privacy and security** (all enforced in Postgres, not only in the UI):
- Row Level Security on every table. Only active members can see anything inside a conversation, and they see messages from the moment they joined.
- Writes go through `SECURITY DEFINER` functions that take the sender from the session. A client can't choose sender ids or timestamps, or attach a file it didn't upload.
- Photos and voice notes live in the private `message-media` bucket under `<conversation>/<uploader>/<file>` (10 MB, images and audio only). The app shows them through short-lived signed URLs. Removing someone from a group cuts off their access to everyone else's media immediately.
- Realtime uses private channels authorized by the same membership rules. Events carry only ids, and clients refetch the content through RLS.
- The camera and microphone only start after you tap a button. Photo EXIF/GPS data is removed before upload.
- **Retention.** Messages stay until someone removes them:
  - *Delete for everyone* removes a message and its files.
  - *Clear history* hides everything so far for you only.
  - When the last member leaves a group, everything in it is deleted.
  - Deleting your account removes all your messages and every file you uploaded.
  - *Remove unused photos* in Settings removes uploads that were never sent.
  - Read notifications are kept for 30 days.

Nothing extra needs configuring: it runs on the same Supabase project. On Vercel the new migration is applied by the next deploy.

---

## SNAPROOM Friends

Open **Friends** in the top bar (`/friends`). The tabs are My friends, Requests (Received and Sent), Find friends, Invite, Suggestions and Activity. Everyone gets a **SNAPROOM ID** (for example `K7Q2-9XZM`), shown on the Friends page and in Settings.

| Feature | How it works |
|---|---|
| Find friends | Search by exact username or SNAPROOM ID. Names and partial usernames only find people who chose *Everyone* under *Who can find me in search*. The default is *Exact username or ID*; *Nobody* hides you completely. Results show picture, name, username, bio and mutual friends, never an email address |
| Requests | *Add friend* → *Request sent* (tap to cancel) → the other person can *Accept* or *Decline*. The server refuses duplicates, requests to yourself, requests to existing friends, requests involving a block and answers to requests that were already handled. A declined request is quiet; the sender can try again after 7 days. Limits: 30 requests an hour and 3 to the same person a day |
| Personal invitation links | `/invite/<token>`, with Copy, WhatsApp, Telegram, Email, the phone's share sheet and a printable QR card. The link shows your profile, also to people who are signed out. They sign up or log in, then choose to send a request; the link never makes a friendship by itself. Links expire (1 week to 1 year) and can be turned off. The token is stored only as a SHA-256 hash, so a link can only be copied on the device that made it |
| Profiles | `/u/<username>`: picture, name, username, bio, join date, mutual friends and the button for where you stand. The wall shows only the creations you pick (*Show on my profile* in the Gallery), plus your public community templates |
| My friends | Search, favourites (pinned to the top, private to you), online status if the friend shares it, and for each friend: *Message*, *Make a strip for…*, *Send a creation*, *Invite to a shared booth*, *Remove friend*, *Block* |
| Blocking | Ends the friendship, cancels requests and booth invitations, and locks one-to-one chats both ways. The blocked person can't find you, open your profile, send requests or message you, and isn't told. Unblock from **Settings → Friends & privacy** |
| Activity (optional, off by default) | When you switch on *Share my activity with friends*, friends see that you made a strip, published a template, added a creation to your profile or started a shared booth. They never see the photos themselves, your chats or private projects. Entries are kept for 90 days |
| Notifications | Friend requests, accepted requests, requests through your invitation link and shared booth invitations, live, in the bell. Each kind can be switched off in **Settings**. Removing a friend sends no notification |

**Privacy and security** (enforced in Postgres):
- `friendships`, `friend_invites`, `user_blocks`, `user_privacy_settings`, `friend_pins`, `friend_activity` and `room_invitations` all use Row Level Security. Every change goes through `SECURITY DEFINER` functions that check who is asking, so nobody can write a friendship, accept their own request or read someone else's links, blocks or settings.
- Profiles are no longer readable by every signed-in user. You can see a profile if it's yours, if you're connected to that person (a friendship or request, a shared chat or booth), if they publish community templates, or if their search setting allows it. A person who blocked you is hidden.
- *Show on my profile* only accepts files from your own export folder, and the storage policy re-checks that on every read.

Nothing needs configuring. On Vercel the next deploy applies the migration, and existing accounts get a SNAPROOM ID and privacy settings that match their earlier choices.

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
| `npm test` | Unit tests: every layout × photo count fits and doesn't overlap, all 15 themes generate valid designs, re-spacing/re-counting keeps photos, document sanitiser rejects foreign buckets / path traversal / oversize values, reaction ids match the database allowlist | — |
| `npm run test:integration` (add `SNAPROOM_FUNCTIONS_URL=http://localhost:3999/api` with `node scripts/serve-api.mjs` running to test the Vercel Functions instead) | 115 security tests against the real database and functions (41 for the photo booth, 42 for the Message Booth, 32 for Friends): users can't read or write each other's projects, photos or storage; share links (owner-only creation, no storage URLs exposed, forged/replayed grants rejected, revoke and expiry take effect immediately, members-only links); rooms (join, lock, reset invite, remove, delete); community (forced fields ignored, copies never modify originals, favourites/reports counters, auto-hide at 3 reports, admin removal); account deletion. Message Booth: outsiders can't read, send, react, upload, list media or join channels; sealed capsules stay sealed until the database clock reaches the unlock time; invitations, invite links, roles and removals; wall, daily question, streaks; notification collapsing, muting, preferences and the 30-day cleanup; deleting an account removes its message media. Friends: search privacy, requests (duplicates, races, self, answering twice, cancel, decline cooldown, remove), messaging permissions, invitation links (signed out, hidden accounts, revoked, expired, limits), blocking, private rows, internal helpers, frozen SNAPROOM IDs, presence settings, favourites, profile creations and their storage access, activity, booth invitations, suggestions and live updates on a second device | `supabase start` + `functions serve` |
| `npm run test:e2e` | 21 browser flows (including the guest smoke test below) in Chromium with a fake camera: staying signed in / remembered email / shared-computer mode, logging out lands on the home page, deleting an account from Settings stops its login working; guest booth (camera stays off until asked), sign-up → shoot 3 photos → save → QR link opens for a stranger → revoke cuts them off; two accounts join a shared room and see each other's photo arrive live; publish to community → another user uses a copy; password reset through the emailed link; editor export (decorations change the PNG, guest edits survive the login redirect); custom booth → My Template → duplicate → reuse in the booth. Message Booth, with two or three real accounts: live chat with unread badges, notifications, receipts, typing, replies, reactions, edit, delete, a second device and search; photo reply, Polaroid with voice, voice note, sealed letter, time capsule (sealed for the recipient, also through the API, then opened after the database clock is moved forward); groups with invitations, invite link, group strip, memory wall, daily question, roles, rename and removal (the removed person loses the chat, the wall and the media); discoverability, hidden presence, notification preferences and photo streaks; booth → editor → *Send to …*. Friends, with up to three accounts and a second device: search by username and SNAPROOM ID, send / cancel / decline / accept with live badges and notifications, duplicate requests refused, messaging friends vs strangers; invitation link opened signed out → sign up → request → accept → *already friends*, then turned off and expired; blocking from a chat and private data checks through the API; favourites, shared booth invitations, activity, profile wall, sending a creation and removing a friend | `supabase start` + `functions serve` + `npm run dev` |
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
- **Friends** are opt-in on both sides: a request, or a link that someone chooses to use, never makes a friendship by itself. Search, messaging, online status and activity each have their own setting, and all of them start private ([details](#snaproom-friends)).
- **Account deletion** removes the auth user, every row (via cascades) and every stored file the user owns.

Rate limits: database triggers cap, per user, how many projects, photos, templates, signature styles, rooms, room photos and share links can be created per hour, and community posts and reports per day; the share function adds per-IP limits and account deletion a per-user limit. Uploads are type-sniffed, size-limited (bucket limits plus client checks), re-encoded (which strips EXIF/GPS) and downscaled before upload.

---

## Project layout

```
src/
  pages/            route screens (Landing, Auth, Booth, EditorPages, Gallery, Rooms, Community, Settings, Shared, Messages, MemoryWall, Friends)
  components/       AppLayout, Camera, ShareDialog, PublishDialog, LayoutMini, ui/ (design system)
  components/editor Konva canvas, panels, history
  components/messages  conversation view, message bubbles, composers (Polaroid, letter, capsule, photo, strip), people/groups, extras
  components/friends   friend cards, the friend button, pickers for sending creations and booth invitations
  lib/              api (all data access), auth, design model + sanitiser, layouts, themes, stickers, images, fonts,
                    messages (Message Booth data access), messaging (realtime + inbox state), polaroid (card renderer), reactions,
                    friends (Friends data access)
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
- Message Booth notifications are in-app only: there are no emails and no phone push notifications.
- Voice notes are recorded in whatever format the browser supports (WebM/Opus in Chrome and Firefox, MP4/AAC in Safari). Very old browsers without `MediaRecorder` can play voice notes but not record them.
- Message search matches plain text in your chats (captions included). It doesn't search inside letters or sealed capsules.
- Photo streak days and the daily question roll over at midnight UTC.
- Removing a friend is silent by design: the other person isn't notified. Declining a request is silent too, but the request disappears from the sender's Sent list.
- *Who can message me* applies to new chats. Chats that already exist carry on; block someone to stop them.
- An invitation link can only be copied on the device that made it, because the server keeps only a hash. On another device, make a new link.
- Online status is refreshed every 45 seconds, so "Online now" can stay up for up to two minutes after someone leaves.
