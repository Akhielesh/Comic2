# Google connectors — exact setup runbook

Covers **Gmail, Drive, Calendar, Sheets, YouTube** and **Stream Studio's "Save recordings
to Google Drive"** (one OAuth client, one consent screen) and **Google Maps** (an API key).
Follow top to bottom. Anywhere you see
`dreamstreamstudio.ai`, that's your domain; replace `<...>` placeholders with your real
values.

> **Time:** ~45–60 min for first-time setup. You can connect + test the same day using
> **Testing mode** (no Google verification needed). Public launch needs verification —
> see Part 8.

---

## Part 0 — What you're creating, and who owns it

- A **Google Cloud organization** tied to `dreamstreamstudio.ai` (not a personal Gmail).
- One **Cloud project** (`dreamstream-prod`) holding:
  - an **OAuth consent screen** (External) shown to users who connect their Google account,
  - one **OAuth client** (Web application) → gives you the **Client ID + Client Secret**,
  - the **enabled APIs** (Gmail/Drive/Calendar/Sheets/YouTube),
  - a **Maps API key** (separate auth model).

You'll end with values for these **backend** env vars:

| Env var | Value | Where it lives |
|---|---|---|
| `GOOGLE_OAUTH_CLIENT_ID` | from the OAuth client (Part 5) | D1 `backend_env` row (or Worker secret) |
| `GOOGLE_OAUTH_CLIENT_SECRET` | from the OAuth client (Part 5) — **secret** | D1 `backend_env` row (or Worker secret) |
| `GOOGLE_OAUTH_REDIRECT_URL` | `https://dreamstreamstudio.ai/api/connectors/oauth/callback` | already in `api-proxy/wrangler.jsonc` `vars` |
| `CONNECTORS_APP_RETURN_URL` | `https://dreamstreamstudio.ai/?view=chat` | already in `api-proxy/wrangler.jsonc` `vars` |
| `GOOGLE_MAPS_API_KEY` | from the Maps key (Part 7) — **secret** | D1 `backend_env` row (or Worker secret) |

> **Where the backend runs (since 2026-10-19):** the Express API is the `Backend` container
> inside the `dreamstream-api` Cloudflare Worker, served **same-origin** at
> `https://dreamstreamstudio.ai/api/*` (see `docs/infrastructure/INFRA_MAP.md`). So the OAuth
> callback is `https://dreamstreamstudio.ai/api/connectors/oauth/callback`. Railway is only a
> dormant fallback; even if you switch back (`BACKEND_TARGET=origin`) the callback host does
> **not** change — the Worker still fronts `/api/*`. **Never put a secret in
> `wrangler.jsonc` — the repo is public.**

---

## Part 1 — Create the company identity (Cloud Identity Free)

This gives you a real Google **organization** + admin console for `dreamstreamstudio.ai`
**without paying for Workspace mailboxes**.

1. Go to **https://workspace.google.com/signup/gcpidentity/welcome** (this is the
   *Cloud Identity Free* signup — not paid Workspace).
2. Enter: business name `DreamStream Studio`, employee count, country → **Next**.
3. "Does your business have a domain?" → **Yes** → enter `dreamstreamstudio.ai`.
4. Create your first admin account, e.g. username `admin` → `admin@dreamstreamstudio.ai`,
   and a strong password. **This is the company owner login — store it in your password
   manager, not on a personal device only.**
5. **Verify domain ownership:** Google gives you a **TXT record**. In **Cloudflare → DNS**
   for `dreamstreamstudio.ai`, add it:
   - Type `TXT`, Name `@`, Content = the `google-site-verification=...` string Google shows.
   - Save, then back in Google click **Verify** (can take a few minutes).
6. (Recommended) In **admin.google.com → Directory → Groups**, create a group
   `gcp-owners@dreamstreamstudio.ai` and add yourself. You'll grant Cloud IAM **Owner** to
   this group instead of a person (continuity / bus-factor).

> **Lighter alternative if you don't want Cloud Identity yet:** create a normal Google
> account whose login is `admin@dreamstreamstudio.ai` via
> **accounts.google.com → Create account → Use my current email instead** (the
> verification code arrives through your Cloudflare email routing). It's off your personal
> email and works immediately, but you don't get the org/admin console. Cloud Identity is
> the cleaner long-term answer.

### ⚠️ You will NOT see Gmail for your domain account — and that's correct

Cloud Identity Free gives you an **identity + admin console + Google Cloud org**, but **no
Gmail mailbox**. So:

- In the app launcher you'll see Drive/Calendar/Cloud etc., but **Gmail will say "Activate"
  / be missing**. That button is an **upsell to paid Google Workspace** — ignore it unless
  you actually want company inboxes (see below).
- **Do NOT change your MX records to Google.** Your domain's inbound email stays on
  **Cloudflare Email Routing** (that's what delivers `support@`, `privacy@`,
  `you@dreamstreamstudio.ai` to your real inbox). Switching MX to Google would break that.
- You do **not** need Gmail for any of this setup. The domain account is only the **owner
  login** for Google Cloud + the OAuth app. The consent-screen support email works as a
  plain identity/Group; users emailing it reach you via Cloudflare routing.

**When to upgrade to Google Workspace (~$7/user/mo):** only if you want real
send-and-receive **company mailboxes** (compose/reply as `support@dreamstreamstudio.ai`
inside Gmail) for yourself and teammates. For running the connectors, **Cloud Identity
Free is $0 and already enough** — the upgrade is purely an email/collaboration decision.

#### Setting up Workspace mailboxes for the team (when you want them)

1. **admin.google.com → Billing → Get/Upgrade subscription** → pick a plan
   (**Business Starter ≈ $7/user/mo** is plenty; Standard adds 2 TB/Meet recording). A
   ~14-day free trial is usually offered. Because you already own the domain via Cloud
   Identity, this **upgrades in place** — same org, same admin.
2. **Activate Gmail → set Google's MX records.** The wizard gives you Google MX entries.
   In **Cloudflare DNS**, **replace the Email Routing MX records with Google's MX**
   (Cloudflare stays your DNS host — only the MX records change). ⚠️ This **supersedes
   Cloudflare Email Routing**: once MX points to Google, Gmail receives all domain mail, so
   manage `support@`/`privacy@` as **Gmail mailboxes or Google Groups** instead of
   Cloudflare forwards.
3. **Directory → Users → Add new user** for each teammate → creates
   `name@dreamstreamstudio.ai` with its own mailbox (one license each = per-mailbox cost).
4. **Directory → Groups** → create `support@` and `privacy@` as Groups (or shared
   mailboxes) so they're not tied to one person.
5. **Re-check SPF / DKIM / DMARC** so **both** Gmail *and* the app's transactional sender
   (the Cloudflare email-worker) pass: SPF should `include` Google + the worker's sender,
   enable DKIM for each, and keep DMARC aligned. (Deliverability config — do this once.)

**Cost** = per mailbox (you + N teammates). **None of this affects the connector OAuth
setup** — that works identically on Cloud Identity Free or Workspace, so you can upgrade
before or after wiring the connectors.

### Professional contact addresses (for the consent screen)

Users will see a **support email** on the Google consent screen. Make it a domain address:
1. In **Cloudflare → Email → Email Routing** for `dreamstreamstudio.ai`, add routes:
   - `support@dreamstreamstudio.ai` → your real inbox
   - `privacy@dreamstreamstudio.ai` → your real inbox
2. You'll use `support@dreamstreamstudio.ai` as the consent-screen user-support email in
   Part 4. (The consent screen's *support email* dropdown only lists the admin account and
   Google Groups you belong to — so either pick `admin@…`, or make `support@` a Group you
   own in the admin console.)

---

## Part 2 — Create the Cloud project

1. Sign in to **https://console.cloud.google.com** as `admin@dreamstreamstudio.ai`.
2. Top bar → project picker → **New Project**.
   - Name: `dreamstream-prod`
   - Organization / Location: pick `dreamstreamstudio.ai` (it appears once Part 1 is done).
   - **Create**, then select the project in the top bar.
3. (Recommended) **IAM & Admin → IAM → Grant access** → add `gcp-owners@dreamstreamstudio.ai`
   as **Owner**.
4. (Recommended) Make a second project `dreamstream-dev` the same way for local testing.

---

## Part 3 — Enable the APIs

In `dreamstream-prod`, go to **APIs & Services → Library** and **Enable** each of these
(search the name, click, **Enable**):

- **Gmail API**
- **Google Drive API**  ← also needed by Stream Studio's "Save recordings to Google Drive"
- **Google Calendar API**
- **Google Sheets API**
- **YouTube Data API v3**
- **Geocoding API**  ← for Maps (Part 7)
- **Places API**     ← for Maps (Part 7)

> You do **not** need to enable a separate API for `userinfo.email`/`profile` — those are
> OpenID Connect scopes resolved at the OAuth layer.

---

## Part 4 — Configure the OAuth consent screen

Console path: **APIs & Services → OAuth consent screen** (newer consoles label this
**"Google Auth Platform"** at `console.cloud.google.com/auth`).

1. **User Type: External** → **Create**. (External is required because your end users
   connect *their own* Google accounts; "Internal" only works for your own org's staff.)
2. **App information:**
   - App name: `DreamStream Studio`
   - User support email: `support@dreamstreamstudio.ai` (or `admin@…`)
   - App logo: optional now, **required for verification** later.
3. **App domain:**
   - Application home page: `https://dreamstreamstudio.ai`
   - Privacy policy: `https://dreamstreamstudio.ai/?view=privacy`
   - Terms of service: `https://dreamstreamstudio.ai/?view=terms`
4. **Authorized domains:** add `dreamstreamstudio.ai`.
5. **Developer contact information:** `admin@dreamstreamstudio.ai`. → **Save and continue**.
6. **Scopes → Add or remove scopes** → paste these **exact** scopes (one per line), tick
   them, **Update**:
   ```
   openid
   https://www.googleapis.com/auth/userinfo.email
   https://www.googleapis.com/auth/userinfo.profile
   https://www.googleapis.com/auth/gmail.readonly
   https://www.googleapis.com/auth/drive.readonly
   https://www.googleapis.com/auth/drive.file
   https://www.googleapis.com/auth/calendar.events
   https://www.googleapis.com/auth/spreadsheets.readonly
   https://www.googleapis.com/auth/youtube.readonly
   ```
   These are exactly what the code requests (`requiredScopes` in
   `server/src/connectors/connectors/*.ts`) — keep the two in sync.
   - **Non-sensitive:** `drive.file` — Stream Studio's "Save recordings to Google Drive"
     (`google_drive_save`, Part 9). It lets the app create files and see **only the files
     it created** (the "DreamStream Recordings" folder and the recordings in it) — never the
     rest of the user's Drive. That's why saving uses it instead of `drive` /
     `drive.readonly`: no restricted-scope review, no CASA assessment.
   - **Sensitive:** Calendar (`calendar.events` — read **and** create/edit events; the
     chat's "add to calendar" always asks the user to confirm first), Sheets, YouTube.
   - **Restricted:** Gmail (`gmail.readonly`), Drive (`drive.readonly`) — these are the
     ones that require a security assessment before public launch (Part 8).
   - Writes are limited to Calendar events and files the app itself creates in Drive;
     everything else is read-only — keep it that way.
   → **Save and continue.**
7. **Test users → Add users:** add your own Google address(es) and any teammates who'll
   test. **In Testing mode, only these users can connect** (up to 100) — and you need
   **no verification**. → **Save and continue.**
8. Leave **Publishing status = Testing** for now.

---

## Part 5 — Create the OAuth client (Client ID + Secret)

Console path: **APIs & Services → Credentials → Create credentials → OAuth client ID**.

1. **Application type: Web application.**
2. Name: `dreamstream-connectors-prod`.
3. **Authorized redirect URIs → Add URI** — add the backend callback **exactly**:
   ```
   https://dreamstreamstudio.ai/api/connectors/oauth/callback
   ```
   For the dev project/client also add:
   ```
   http://localhost:7071/api/connectors/oauth/callback
   ```
4. **Authorized JavaScript origins → Add URI** — the sites users record from:
   ```
   https://dreamstreamstudio.ai
   https://stream.dreamstreamstudio.ai
   https://comic2.pages.dev
   http://localhost:7000
   ```
   (`https://stream.dreamstreamstudio.ai` is Stream Studio's own address — `shared/streamHost.ts`.
   Add it before `STREAM_HOST_ON` is flipped, or Drive uploads from there fail CORS.)
   The OAuth token exchange is server-side and doesn't need these. They're for Stream
   Studio's Drive uploads: the backend opens a Drive *resumable upload session* and the
   **browser** then `PUT`s the recording to Google directly (cross-origin). The session URL
   carries its own credential and the backend forwards the browser's `Origin` when opening
   it, which is what Google uses for the upload's CORS — the console list is
   belt-and-braces (and harmless). `localhost:7000` belongs on the **dev** client only.
   `https://comic2.pages.dev` is optional now: since 2026-10-22 that host only redirects
   to `dreamstreamstudio.ai`, so nobody records from it (leaving it listed is harmless).
5. **Create.** Copy the **Client ID** and **Client secret** immediately into your password
   manager.

> The redirect URI must match what the server sends **byte-for-byte** (scheme, host, path,
> no trailing slash). If it ever mismatches you'll get Google error `redirect_uri_mismatch`.

---

## Part 6 — Set the backend env (OAuth)

The backend runs on Cloudflare (table in Part 0). The two non-secret values are already
committed in `api-proxy/wrangler.jsonc` `vars`:

```
GOOGLE_OAUTH_REDIRECT_URL=https://dreamstreamstudio.ai/api/connectors/oauth/callback
CONNECTORS_APP_RETURN_URL=https://dreamstreamstudio.ai/?view=chat
```

Add the **secrets** as rows in the D1 database `dreamstream-backend-env`
(table `backend_env(name, value)`), or as Worker secrets on `dreamstream-api`
(`wrangler secret put …` — a Worker secret overrides the D1 row):

```
GOOGLE_OAUTH_CLIENT_ID=<the Client ID from Part 5>
GOOGLE_OAUTH_CLIENT_SECRET=<the Client secret from Part 5>
```

- `GOOGLE_OAUTH_REDIRECT_URL` **must equal** the redirect URI you registered in Part 5.
- `CONNECTORS_ENABLED` defaults to `true`; leave it unless you want to hide the feature.
- A sign-in starts only on the app's own addresses
  ([which ones](./github-setup.md#where-a-sign-in-can-start)). Production needs nothing here; a
  local page's address goes in `CORS_ORIGIN`.
- The container reads its env when it starts: let it sleep (15 min idle) or redeploy
  `dreamstream-api` so new values load.
- *(Dormant Railway fallback only:)* the same names go in Railway → service → Variables.

**Verify it's wired:** sign into the app, open the browser console on the Connectors page,
or hit `GET /api/connectors/catalog` — the Google connectors (including
`google_drive_save`) should now report `"configured": true`. In Stream Studio,
**Customize → Recording & saving → Google Drive** should offer **Connect Google Drive**
(not "Not available").

---

## Part 7 — Google Maps API key

Maps uses an API **key** (not OAuth), so it's separate.

1. **APIs & Services → Credentials → Create credentials → API key.** Copy the key.
2. Click the key → **Edit**:
   - **API restrictions → Restrict key →** select **Geocoding API** and **Places API** only.
   - **Application restrictions:** our server calls Maps server-side from the Cloudflare
     backend container (no fixed egress IP), so leave **None** *but* rely on the API
     restrictions above + a budget alert (next step).
3. **Billing + guardrails:** Maps requires a billing account. Set a **Budget alert**
   (**Billing → Budgets & alerts**) and consider a low quota cap (**APIs & Services →
   Geocoding/Places → Quotas**) so a mistake can't run up a bill.
4. Backend secret (D1 `backend_env` row or Worker secret, as in Part 6):
   ```
   GOOGLE_MAPS_API_KEY=<the restricted key>
   ```
   Users can also paste their **own** Maps key in the Connect dialog; this platform key is
   the shared fallback.

---

## Part 8 — Going public (verification) — plan ahead

While **Publishing status = Testing**, only your listed test users can connect, with **no
review**. That's fine for building + demos.

To let **anyone** connect (Publishing status = **In production**), Google requires **OAuth
verification**, and because Gmail + Drive are **restricted** scopes, that includes:

- A **verified domain** (done in Part 1), public **privacy policy** + **terms** (you have
  these), an app **logo**, and a **demo video** showing the consent + data use.
- An **annual independent CASA security assessment** for the restricted scopes (budget time
  + cost; start ~6–8 weeks before launch).

**Recommendation:** ship to your test users now; open the verification track in parallel and
keep scopes minimal to ease review. If you only need Calendar/Sheets/YouTube at first
(sensitive, not restricted), you can launch those without CASA and add Gmail/Drive once the
assessment clears. **Stream Studio's Drive saving (`drive.file`) is non-sensitive**, so it
never needs CASA — but while the app is in Testing mode only listed test users can connect
*any* Google service, this one included.

---

## Part 9 — Stream Studio: "Save recordings to Google Drive" (`drive.file`)

**What it is.** A separate connector, `google_drive_save` ("Google Drive — save
recordings"), requesting only `drive.file` + `userinfo.email/profile`. Stream Studio
(`/live`) uses it to upload finished recordings straight into a **"DreamStream
Recordings"** folder in the user's Drive. The read-only `google_drive` connector is
unchanged — connecting one never asks for the other's permission.

**How it works.** `POST /api/connectors/drive/upload-session` (signed-in users only) finds
the user's `google_drive_save` connection, refreshes its token, finds or creates the folder
(id cached in `user_connections.metadata.recordingsFolderId`), and opens a Drive
**resumable upload session** carrying the browser's `Origin`. It returns only the session
URL — never the access token. The browser `PUT`s the file to Google in 8 MiB chunks and
resumes after drops. Recording bytes never touch our backend (10 MB body limit).
`GET /api/connectors/drive/status` and `POST /api/connectors/drive/disconnect` back the UI.

**Owner checklist (Google Cloud console, project `dreamstream-prod`):**

1. **APIs & Services → Library → Google Drive API → Enable** (skip if already enabled).
2. **OAuth consent screen (Google Auth Platform) → Data access → Add or remove scopes →**
   paste `https://www.googleapis.com/auth/drive.file` → tick it → **Update → Save**.
   It lands under *non-sensitive* scopes.
3. **Credentials → your Web OAuth client → Authorized JavaScript origins:** add
   `https://dreamstreamstudio.ai` **and `https://stream.dreamstreamstudio.ai`** (Stream Studio's
   own address) (on the dev client also `http://localhost:7000`) → **Save**.
   (`https://comic2.pages.dev` is optional — that host only redirects now.) The redirect URI
   stays on the main domain: the consent popup returns there and hands a one-time answer to
   Stream Studio's window, which finishes the sign-in.
4. Same client → **Authorized redirect URIs:** confirm
   `https://dreamstreamstudio.ai/api/connectors/oauth/callback` is there, byte-for-byte.
5. **Audience → Test users:** while Publishing status = Testing, add every Google account
   that should be able to connect Drive (up to 100).
6. Nothing else: no new env vars (it reuses `GOOGLE_OAUTH_CLIENT_ID/SECRET`) and no SQL
   migration (the folder id lives in the existing `user_connections.metadata` JSON).

**Test it:** `/live` → Customize → Recording & saving → **Connect Google Drive** → Google
shows *"See, edit, create, and delete only the specific Google Drive files you use with
this app"* → Allow. Record a few seconds → **Save to Google Drive** → progress bar →
**Open in Drive**. Disconnecting there revokes the Google grant only when no other Google
service (Gmail, Calendar…) is connected for the same account, so it never breaks those.

## Troubleshooting — test email bounces with `550 NoSuchUser` / `gsmtp`

**Symptom:** sending to `you@dreamstreamstudio.ai` bounces:
`550 5.1.1 The email account that you tried to reach does not exist … gsmtp`.

**Cause:** your domain's **MX records point to Google**, but Cloud Identity Free has **no
Gmail mailbox**, so Google rejects all inbound mail. (`gsmtp` in the bounce = Google is
acting as your mail host — it shouldn't be, on the free path.)

**Fix (free path — email stays on Cloudflare):**
1. **Cloudflare → Email → Email Routing** → make sure it's **Enabled**; if prompted, click
   **Add records** (this adds Cloudflare's MX + SPF automatically).
2. **Cloudflare → DNS → Records** → **delete any Google MX** records
   (`aspmx.l.google.com`, `alt1.aspmx.l.google.com`, `alt2…`, `smtp.google.com`, etc.).
   Keep **only** the three `route1.mx.cloudflare.net` / `route2…` / `route3…` MX records.
3. **Email Routing → Destination addresses** → confirm your real inbox is listed and
   **Verified** (click the verification link Cloudflare emailed you).
4. **Email Routing → Routing rules** → add the exact address you're testing (e.g.
   `akhielesh@…`) **or** turn on **Catch-all** → forward to your inbox. An address with no
   route + no catch-all is rejected even once MX is correct.
5. Wait a few minutes for DNS to propagate, then resend the test.

(If you later choose Workspace, you do the **opposite** — point MX at Google — and Gmail
mailboxes/Groups handle the mail instead.)

## Quick checklist

- [ ] Cloud Identity on `dreamstreamstudio.ai`, domain TXT verified (Part 1)
- [ ] `support@` / `privacy@` routing in Cloudflare (Part 1)
- [ ] Project `dreamstream-prod` created, owner = `gcp-owners@` (Part 2)
- [ ] 7 APIs enabled — Drive API included (Part 3)
- [ ] Consent screen: External, scopes added **incl. `drive.file`**, **you added as a test user** (Part 4)
- [ ] OAuth Web client created; redirect URI `https://dreamstreamstudio.ai/api/connectors/oauth/callback`
      registered; JavaScript origins added (Part 5)
- [ ] OAuth client id/secret in D1 `backend_env` (or Worker secrets); catalog shows `configured: true` (Part 6)
- [ ] Maps key created, restricted, budget alert set; `GOOGLE_MAPS_API_KEY` set (Part 7)
- [ ] Verification/CASA track opened before public launch (Part 8)
- [ ] Stream Studio Drive saving: connect → save → "Open in Drive" works for a test user (Part 9)

When this is done: **app → Connectors → Connect Google → tick services → one Google consent
→ connected.**
