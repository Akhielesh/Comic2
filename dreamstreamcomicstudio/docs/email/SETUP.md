# Email — setup & owner actions

## Auth emails go through the backend (default since 2026-10-22)

**Why.** Supabase Auth's built-in mailer (`noreply@mail.app.supabase.io`) allows about
**2 emails an hour for the whole project**. Past that, every sign-up failed with
`429: email rate limit exceeded` (`over_email_send_rate_limit`). The Send Email Hook (§5) does
not get around it: GoTrue applies `RATE_LIMIT_EMAIL_SENT` *before* it calls the hook.

**How it works now.** Sign-up confirmation, resend, password reset and magic link no longer
ask Supabase to send anything:

1. The app posts to the backend, `POST /api/auth/email/{signup,resend,recovery,magiclink}`
   ([`server/src/routes/authEmail.ts`](../../server/src/routes/authEmail.ts); client wrapper
   [`services/authEmail.ts`](../../services/authEmail.ts), used by `AuthPage`, `AuthContext`
   and `live/account.ts`).
2. The backend asks GoTrue for the link with the service role,
   `auth.admin.generateLink(...)`. That **sends no email and is not email-rate-limited**.
3. It builds a link on our own domain from `properties.hashed_token` and
   `properties.verification_type` (never the raw `email_otp`, never Supabase's `action_link`):
   - main app: `https://dreamstreamstudio.ai/auth/callback?token_hash=…&type=signup|recovery|magiclink`
     (`App.tsx` verifies it with `verifyOtp`);
   - live-app sign-up: `https://dreamstreamstudio.ai/live?after=monitor|settings|create|calls&token_hash=…&type=signup`
     (`consumeAuthReturn()` in `live/account.ts`) — with `STREAM_HOST_ON` (`shared/streamHost.ts`)
     Stream Studio's own host instead: `https://stream.dreamstreamstudio.ai/?after=…&token_hash=…&type=signup`.
     Recovery and magic links always stay on the main app, even when asked for from that host.

   A magic link requested at the standalone image workspace carries `next=/?view=images`.
   After confirmation, the browser restores that workspace even when the user opened the email
   on another device. Password recovery opens Account → Security to set a new password.

   Verifying needs the page's JavaScript (a POST), so a mail scanner that prefetches the link
   can't burn the token.
4. It mails the branded `auth-*` template through the mailer → email Worker `/send` (HMAC),
   with `brand: 'stream-studio'` for live-app links and `brand: 'comic-studio'` for the canonical
   Comic Studio callback. Both use **no read-receipt pixel**. Every send
   is an `email_log` row and counts toward `EMAIL_MAX_PER_DAY` / `EMAIL_MAX_PER_MONTH`.

| Endpoint | Body | What it does | Answers |
|---|---|---|---|
| `/signup` | `app` (`main`\|`live`), `after?`, `email`, `password` (8–72), `data`, `captchaToken?` | Validates like the clients (username `^[A-Za-z0-9_]{3,20}$`, first name, DOB `YYYY-MM-DD` not in the future and **age ≥ 8** — the DB trigger doesn't check age —, terms accepted, display name ≤ 40), keeps only whitelisted metadata keys, creates the account and mails the confirmation. An existing **unconfirmed** account just gets a fresh confirmation (its metadata and password are left alone). | `{ok:true, confirmEmail:true}` · `409 email_exists` · `422 database_error` (the profile trigger failed, e.g. username taken — the live app retries with a new one) · `502 send_failed` with `created:true` (no fallback; the UI offers "Resend") |
| `/resend` | `email`, `app?`, `after?`, `captchaToken` (unless signed in as that address) | Re-sends the confirmation, only to an existing unconfirmed account. Never creates one. | always `{ok:true}` |
| `/recovery` | `email`, `captchaToken` | Password-reset link, always to the **main** app's `/auth/callback` (the new-password screen lives there, also for `/live`). | always `{ok:true}` |
| `/magiclink` | `email`, `captchaToken` | Sign-in link for an existing account. Never creates one (GoTrue would turn a magic link for an unknown address into a sign-up). | always `{ok:true}` |

**Abuse controls.**

- **Turnstile.** A `captchaToken`, when sent, must verify (`400 captcha_failed`). Without one,
  `/signup` is allowed only for `app:'live'` with a valid welcome ticket in `data.live_ticket`
  (its sha256 is an unexpired, unredeemed row in `live_welcome_tickets`); otherwise
  `400 captcha_required` while Turnstile is configured. `/resend`, `/recovery` and `/magiclink`
  **always** need a solved challenge while Turnstile is configured (both apps show the widget
  on those screens) — otherwise anyone could spend a stranger's per-address allowance and lock
  them out of these emails for a day. The one exception: a signed-in user re-sending the
  confirmation to their own address (Settings → Security has no widget).
- **Per IP:** 10 requests per 10 minutes (`auth-email` limiter in `server/src/index.ts`).
- **Per recipient** (durable — counted in `email_log`, auth templates with status
  `queued`/`sent`, so a failed send never locks anyone out; requests for one address are
  queued one at a time in the backend so a burst can't all read "nothing sent yet"): one per 60 s
  (`429 too_soon` with `retryAfterS`, message says how many seconds), at most 5 an hour and
  10 a day (`429 too_many`).
- **No account enumeration:** `/resend`, `/recovery` and `/magiclink` answer the same for
  unknown addresses. `/signup` reveals an existing confirmed account, exactly as the UI always
  has. (As with Supabase's own endpoints, a `429` does show that something was mailed to that
  address in the last minute.)
- Logs mask addresses (`a***@example.com`) and never contain tokens or links.

**Where links may point: `AUTH_LINK_ORIGINS`.** A recovery or magic link signs in whoever opens
it. The allowlist includes `APP_PUBLIC_URL` and each exact origin in `AUTH_LINK_ORIGINS`
(comma-separated, default empty). The production apex also trusts the canonical Comic Studio
origin so the browser that requested a sign-in can complete it on that host. The request's `Origin` is used
only on an **exact** match; anything else gets `APP_PUBLIC_URL`. Never use wildcards or the CORS
helper `isAllowedOrigin()` here: `*.dreamstreamstudio.ai` includes user-controlled Studio preview
hosts, and a reset link sent there would hand the account to the host's owner. For local dev:

```bash
AUTH_LINK_ORIGINS=http://localhost:3000,http://localhost:7000
```

**No Supabase-mailer fallback (since 2026-10-22).** Every auth email the apps trigger comes
from `dreamstreamstudio.ai` or not at all. When the backend is unreachable (network error, a
20 s timeout — the container may be cold —, `404`/`405`, a non-JSON body, a gateway `5xx`, an
older backend's `401`/`403`, or `503 {code:'email_unavailable', fallback:true}` when the service
role key / mailer is missing or the `EMAIL_MAX_PER_*` cap is reached), the apps say "We couldn’t
reach our email service just now — please try again in a minute" (`EMAIL_SERVICE_DOWN` in
`services/authEmail.ts`) instead of sending Supabase's unbranded mail (from
`noreply@mail.app.supabase.io`, ~2/hour for the whole project, links built from Supabase's Site
URL). Every route answer, `429` included, is final.

**What could still go through Supabase.** Only flows the apps don't offer today: email change,
reauthentication codes, security notifications and invites sent from the Supabase dashboard.
The Send Email Hook (§5) brands those too if they're ever turned on.

**Owner checklist.** Production already has everything this needs (`SUPABASE_SERVICE_ROLE_KEY`,
`EMAIL_WORKER_URL`, `EMAIL_HMAC_SECRET`, `TURNSTILE_SECRET_KEY`, `APP_PUBLIC_URL`).

- Deploy order: email Worker (accepts `brand`) → backend container → Pages. Each step is
  backward-compatible: an older Worker ignores `brand` and sends DreamStream branding.
- Auth mail now counts toward `EMAIL_MAX_PER_DAY` (default 200) and `EMAIL_MAX_PER_MONTH`
  (2,500). When a cap is reached, auth email falls back to Supabase until the next day/month,
  so keep headroom.
- Smoke test: "Forgot password" on the site → a branded email from `no-reply@dreamstreamstudio.ai`
  arrives; `email_log` has an `auth-recovery` row with status `sent`; the backend log shows
  `[auth-email] recovery → y***@domain sent (recovery)`. Asking again within a minute answers
  "Please wait N seconds…".

---

## One-time owner setup

Everything here is a **one-time owner action** (account, DNS, secrets). Until it's done the
mailer stays dormant: the app still works, signups are still captured, no email is sent.

Checklist:

- [ ] 1. Workers Paid plan + verified sending domain (DNS)
- [ ] 2. Apply the DB migration
- [ ] 3. Deploy the email-worker + set its secrets
- [ ] 4. Point the backend at the worker
- [ ] 5. (Optional since 2026-10-22) Route Supabase's remaining auth emails through the worker (Send Email Hook) — **follow the order**
- [ ] 6. (Recommended) Cloudflare SMTP fallback for when the hook is off
- [ ] 7. Smoke-test

The deployed worker lives at **`https://dreamstream-email.akhieleshsrirangam.workers.dev`**
(Worker name `dreamstream-email` in [`email-worker/wrangler.jsonc`](../../email-worker/wrangler.jsonc);
the backend reaches it via `EMAIL_WORKER_URL` in [`api-proxy/wrangler.jsonc`](../../api-proxy/wrangler.jsonc)).

---

## 1. Cloudflare: plan, domain, DNS

1. Upgrade the Cloudflare account to the **Workers Paid** plan ($5/mo).
2. Dashboard → **Email → Sending** → **Add a domain** (e.g. `dreamstreamstudio.ai`).
3. Cloudflare generates **SPF, DKIM and DMARC** DNS records. If the domain's DNS is on
   Cloudflare they can be added automatically; otherwise copy them to your DNS host. Wait for
   **Verified**.
4. Choose a `from` address on that domain, e.g. `notifications@dreamstreamstudio.ai`.

> Good deliverability needs all three of SPF/DKIM/DMARC passing. A reasonable starter DMARC is
> `v=DMARC1; p=none; rua=mailto:dmarc@yourdomain.com` — tighten to `quarantine`/`reject` later.

## 2. Database migration

Run [`server/sql/email_system.sql`](../../server/sql/email_system.sql) against Supabase
(SQL editor or `psql`). It's idempotent and adds `email_log`, `email_suppressions`, and the
newsletter double-opt-in columns on `waitlist_signups`. (Apply after `waitlist_signups.sql`.)

## 3. Deploy the email-worker

```bash
cd email-worker
npm ci

# Non-secret config lives in wrangler.jsonc: EMAIL_FROM, EMAIL_FROM_NAME, brand vars,
# SUPABASE_VERIFY_URL (https://bdjfmxfmhqhzvgrhbbzm.supabase.co).

# Shared secret with the backend — generate once, reuse in step 4. Never commit it (public repo).
openssl rand -hex 32                       # copy the output
npx wrangler secret put EMAIL_HMAC_SECRET  # paste it

npm run typecheck
npm run deploy                             # → https://dreamstream-email.akhieleshsrirangam.workers.dev
```

## 4. Backend env

The backend runs as the `dreamstream-api` Worker's container (see
[`docs/infrastructure/`](../infrastructure/README.md)). `EMAIL_WORKER_URL`,
`EMAIL_PUBLIC_BASE_URL` and `APP_PUBLIC_URL` are already non-secret `vars` in
[`api-proxy/wrangler.jsonc`](../../api-proxy/wrangler.jsonc); only the secret needs setting
(D1 `backend_env` row or a Worker secret on `dreamstream-api` — never in `wrangler.jsonc`):

```bash
EMAIL_HMAC_SECRET=<the SAME value you put on the worker in step 3>
EMAIL_MAX_PER_DAY=200
EMAIL_MAX_PER_MONTH=2500     # keep < 3000 to stay free; raising it past 3000 risks charges
```

> `EMAIL_PUBLIC_BASE_URL` is **required for marketing mail** (it builds the working
> unsubscribe + read-receipt links). Without it, essential mail still sends; marketing mail is
> skipped with `status='skipped'`. It must also be one of the email Worker's origins: its
> `APP_URL`, or `EMAIL_RECEIPT_ORIGIN` when the API is on its own host (for example after moving
> the backend to another host). Otherwise the Worker refuses marketing mail (no unsubscribe link
> on its origins) and sends newsletter confirmations without their link
> ([Subjects and links](./README.md#subjects-and-links)).

The newsletter form then sends a double opt-in confirmation; the welcome email goes out when
the recipient clicks confirm. These caps also cover the backend's own auth emails (sign-up
confirm, resend, reset, magic link — see the top section), but **not** auth-hook mail (see 5.4).
Local dev: set `AUTH_LINK_ORIGINS=http://localhost:3000,http://localhost:7000` so auth links
land back on your dev server. The email Worker sends only links on its own origins, so a local
backend that mails through it needs the same origins in the Worker's `EMAIL_LINK_ORIGINS`
(`email-worker/wrangler.jsonc`); without them those messages go out without their link
([Subjects and links](./README.md#subjects-and-links)).

## 5. Route Supabase auth emails through the worker (Send Email Hook)

> **Optional since 2026-10-22.** Sign-up confirmation, resend, password reset and magic link
> are sent by the backend (top section) and never reach Supabase's mailer or this hook. The hook
> still covers what Supabase sends itself: email change, reauthentication, security notices and
> the client's fallback path when the backend is unreachable.

With the hook on, **every** Supabase Auth email — signup confirmation, magic link / email OTP,
password reset, invite, email change, reauthentication code and the security notifications —
is rendered with the branded `auth-*` templates in [`shared/email`](../../shared/email) and sent
from `no-reply@dreamstreamstudio.ai` (security notices from `notifications@`; replies always go
to `support@`). Flows that redirect into the live app (`redirect_to` path `/live…`, or anywhere on
`stream.dreamstreamstudio.ai`) are branded **Stream Studio**; everything else **DreamStream Studio**.

> **Why the order matters:** once the hook is enabled, Supabase sends nothing itself (SMTP is
> not used). If the worker can't verify the call — e.g. `SUPABASE_AUTH_HOOK_SECRET` isn't set,
> so `/auth-hook` answers `503 auth hook disabled` — every signup, sign-in link and password
> reset **fails** until it's fixed. So: worker first, secret second, hook last.

Supabase project **"Comic"** (`bdjfmxfmhqhzvgrhbbzm`). Dashboard pages are linked inline.

### 5.1 Deploy the worker fix

Deploy as in step 3, then check it's live and still disabled (expected at this point):

```bash
curl -s https://dreamstream-email.akhieleshsrirangam.workers.dev/health
# {"ok":true,"service":"dreamstream-email-worker"}
curl -s -X POST https://dreamstream-email.akhieleshsrirangam.workers.dev/auth-hook -H 'content-type: application/json' -d '{}'
# {"error":{"http_code":503,"message":"auth hook disabled"}}
```

### 5.2 Set `SUPABASE_AUTH_HOOK_SECRET` on the worker

1. [Authentication → Hooks](https://supabase.com/dashboard/project/bdjfmxfmhqhzvgrhbbzm/auth/hooks)
   → **Add hook → Send Email hook** → type **HTTPS**, URL
   **`https://dreamstream-email.akhieleshsrirangam.workers.dev/auth-hook`** → **Generate secret**
   and copy the `v1,whsec_…` value. **Don't enable the hook yet** (leave its *Enable* switch
   off, or keep the dialog open until 5.2.3 is done).
2. Put the same value on the worker (prompted, so it never lands in shell history or the repo):
   ```bash
   cd email-worker
   npx wrangler secret put SUPABASE_AUTH_HOOK_SECRET   # paste v1,whsec_…
   ```
   Rotating later? The worker accepts several secrets joined with `|`
   (`v1,whsec_OLD|v1,whsec_NEW`) so old and new can overlap.
3. Prove the secret matches with a **signed no-op** — an unknown action type is acknowledged
   with 200 and nothing is sent:
   ```bash
   read -rs SECRET   # paste the v1,whsec_… value (not echoed)
   KEY_HEX=$(printf '%s' "${SECRET#v1,whsec_}" | base64 -d | od -An -v -tx1 | tr -d ' \n')
   TS=$(date +%s); ID="msg_smoke_$TS"
   BODY='{"user":{"email":"you@example.com"},"email_data":{"email_action_type":"smoke_test"}}'
   SIG=$(printf '%s' "$ID.$TS.$BODY" | openssl dgst -sha256 -mac HMAC -macopt "hexkey:$KEY_HEX" -binary | base64)
   curl -s -X POST https://dreamstream-email.akhieleshsrirangam.workers.dev/auth-hook \
     -H 'content-type: application/json' -H "webhook-id: $ID" -H "webhook-timestamp: $TS" \
     -H "webhook-signature: v1,$SIG" -d "$BODY"
   # {"ok":true,"skipped":true,"reason":"unsupported email_action_type \"smoke_test\""}
   # 401 {"error":{…"invalid signature"}} ⇒ the worker secret and this value differ.
   unset SECRET KEY_HEX
   ```

### 5.3 Enable the hook in Supabase

Back in [Authentication → Hooks](https://supabase.com/dashboard/project/bdjfmxfmhqhzvgrhbbzm/auth/hooks),
enable the Send Email hook and save. Then trigger a real email (e.g. "Forgot password" on the
site) and watch it arrive; `npx wrangler tail dreamstream-email` shows one
`[auth-hook] sent recovery → y***@domain (messageId)` line per email (addresses masked, no tokens).

How each Supabase `email_action_type` is handled:

| `email_action_type` | Sent to | Template | Link / code |
|---|---|---|---|
| `signup`, `invite`, `magiclink`, `recovery` | `user.email` | `auth-confirm-signup` / `auth-invite` / `auth-magic-link` / `auth-recovery` | `{SUPABASE_VERIFY_URL}/auth/v1/verify?token=<token_hash>&type=<action>&redirect_to=<redirect_to>` + the 6-digit `token` |
| `email` (email OTP) | `user.email` | `auth-magic-link`, code-first | the 6-digit `token` big, link (`type=email`) as backup |
| `reauthentication` | `user.email` | `auth-reauthentication` | 6-digit `token` only |
| `email_change`, **Secure email change ON** | **two** emails: `user.email` *and* `user.new_email` | `auth-email-change` ("approve" / "confirm new") | current address ← `token_hash_new` + `token`; new address ← `token_hash` + `token_new` (Supabase's names are reversed for backward compatibility). Both links must be used. |
| `email_change`, Secure email change OFF | `user.new_email` only | `auth-email-change` | `token_hash` + `token` (or `token_new`) |
| `*_notification` (password / email / phone changed, identity linked / unlinked, MFA factor enrolled / unenrolled) | `user.email` (email-changed → the **old** address) | `auth-security-notice` | none |
| anything else (a type Supabase adds later) | — | — | **200, nothing sent**, logged `[auth-hook] skipped …` so the user's action never fails |

Security notifications are only sent by Supabase if enabled per type in
[Authentication → Emails](https://supabase.com/dashboard/project/bdjfmxfmhqhzvgrhbbzm/auth/templates)
(Security notifications). Secure email change is the **Secure email change** switch on the
[Email provider](https://supabase.com/dashboard/project/bdjfmxfmhqhzvgrhbbzm/auth/providers?provider=Email).

### 5.4 Raise the auth email rate limit

[Authentication → Rate Limits](https://supabase.com/dashboard/project/bdjfmxfmhqhzvgrhbbzm/auth/rate-limits)
→ **Rate limit for sending emails**. Supabase applies it *before* calling the hook, so it caps
hook-sent mail too (custom-SMTP projects start at **30/hour**). Raise it to your expected peak
(e.g. 100/hour). It is also the **only** cap on auth mail — the backend's `EMAIL_MAX_PER_*`
limits cover `/send` only — so keep `rate × hours` in mind against Cloudflare's 3,000/month
free tier ([cost doc](./cloudflare-email-cost-and-limits.md)). Supabase additionally enforces
a per-user minimum interval (~60 s) between emails.

### 5.5 URL configuration (where the links land)

[Authentication → URL Configuration](https://supabase.com/dashboard/project/bdjfmxfmhqhzvgrhbbzm/auth/url-configuration):

- **Site URL:** `https://dreamstreamstudio.ai` (never `localhost` — any disallowed
  `redirect_to` falls back to it).
- **Redirect URLs:** `https://dreamstreamstudio.ai/**`, `https://comic2.pages.dev/**`,
  `https://*.comic2.pages.dev/**`, `http://localhost:*/**`. Keep the `comic2` entries even
  though that host now 301s to the custom domain (2026-10-22): links in emails already sent
  carry it as `redirect_to`, and preview deploys still serve there.

The worker only formats `redirect_to` into the link; Supabase validates it against this list
when the link is opened.

### Turning it off

Disable the hook in Authentication → Hooks: Supabase immediately goes back to sending through
SMTP (step 6, or its rate-limited built-in sender if no SMTP is configured). Deleting the
worker secret instead makes every auth email fail (503) — don't use that as an off switch.

## 6. (Recommended) Cloudflare SMTP fallback

Supabase uses SMTP **only while the hook is off**, so this is the safety net for disabling the
hook (and it replaces the built-in sender, which only mails your team and is heavily
rate-limited). Same Cloudflare Email Sending service and limits as the worker, over SMTP:

[Authentication → SMTP Settings](https://supabase.com/dashboard/project/bdjfmxfmhqhzvgrhbbzm/auth/smtp) → enable custom SMTP:

| Field | Value |
|---|---|
| Sender email | `no-reply@dreamstreamstudio.ai` |
| Sender name | `DreamStream Studio` |
| Host | `smtp.mx.cloudflare.net` |
| Port | `465` (implicit TLS — 587/STARTTLS is not supported) |
| Username | `api_token` (the literal string) |
| Password | a Cloudflare API token with **Email Sending: Edit** (account-owned recommended) |

Create the token in the Cloudflare dashboard → API Tokens; it can send as any onboarded domain
on the account, so treat it like a password (store it only in Supabase).

In this mode Supabase renders its own templates. To keep the branding, generate
Supabase-ready versions of ours and paste them into
[Authentication → Emails](https://supabase.com/dashboard/project/bdjfmxfmhqhzvgrhbbzm/auth/templates):

```bash
npx tsx scripts/email-preview.ts --supabase   # → docs/email/previews/supabase/*.html + index.html (subjects)
```

They use Supabase's `{{ .ConfirmationURL }}`, `{{ .Token }}`, `{{ .NewEmail }}`, `{{ .OldEmail }}`,
`{{ .Provider }}`, `{{ .FactorType }}` placeholders. Limits of this mode: one brand only
(DreamStream Studio — no Stream Studio variant), and with Secure email change on Supabase sends
the same "Change email address" template to both addresses.

## 7. Smoke-test

**Health:**
```bash
curl https://dreamstream-email.akhieleshsrirangam.workers.dev/health
# {"ok":true,"service":"dreamstream-email-worker"}
```

**Signed `/send`** (mirrors what the backend does — replace the recipient; the secret is read
without echoing):
```bash
read -rs SECRET   # paste EMAIL_HMAC_SECRET
BODY='{"template":"welcome","to":"you@yourdomain.com","params":{"firstName":"Ada"}}'
SIG="sha256=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$SECRET" | sed 's/^.* //')"
curl -X POST https://dreamstream-email.akhieleshsrirangam.workers.dev/send \
  -H 'content-type: application/json' -H "x-email-signature: $SIG" -d "$BODY"
# {"ok":true,"messageId":"..."}
unset SECRET
```

**Signed `/auth-hook`:** see 5.2.3 (no email sent).

**Newsletter end-to-end:** submit the marketing form (or `POST /api/newsletter/subscribe`
with `{"email":"you@…"}`) → receive the confirm email → click confirm → receive the welcome
email → click **Unsubscribe** → confirm you land on the app with `?newsletter=unsubscribed`
and a row appears in `email_suppressions`.

Inspect delivery + reads in the `email_log` table (backend `/send` mail; auth-hook mail shows in
`wrangler tail` and the Cloudflare Email Sending dashboard logs).

## Optional product-update campaigns

Product updates are disabled by default. If your organization already has a Postmark account, configure the **API backend** with a verified sender address in `POSTMARK_BROADCAST_FROM`, a server token in `POSTMARK_BROADCAST_SERVER_TOKEN`, and an active Broadcast message stream ID in `POSTMARK_BROADCAST_STREAM`. Keep Postmark-managed unsubscribes enabled on that stream. Set `EMAIL_PUBLIC_BASE_URL` to the public HTTPS origin for the newsletter unsubscribe endpoint, and configure the existing `EMAIL_HMAC_SECRET` for signed links. The shared template can use the backend's `COMPANY_NAME`, `COMPANY_ADDRESS`, `SUPPORT_EMAIL` and `LOGO_URL`. Set `PRODUCT_UPDATE_TRANSPORT=postmark` to enable delivery. Keep the server token out of the client and Worker configuration.

In the admin Email Console, choose **product-update**. Preview renders locally. The readiness indicator checks configuration values locally. At send time, the backend checks the stream's type and subscription settings through Postmark. Postmark validates the sending signature or domain. Each recipient, including the administrator using the test button, needs a confirmed updates subscription with no unsubscribe date or marketing suppression. Existing access requests and account preferences alone do not qualify. Provider-side suppressions on that stream also apply.

The branded message includes the studio's signed unsubscribe link in HTML and plain text. Postmark adds its own unsubscribe link and RFC 8058 one-click headers. A provider unsubscribe suppresses recipients in that Postmark stream. Keep using the same stream for this audience, and reconcile its suppressions before moving to a different stream or provider. Sending an update is a manual admin action. A successful API response means Postmark accepted the message.

Provider contracts are documented in the [Email API](https://postmarkapp.com/developer/api/email-api), [Message Streams API](https://postmarkapp.com/developer/api/message-streams-api) and [List-Unsubscribe guide](https://postmarkapp.com/support/article/1299-how-to-include-a-list-unsubscribe-header).


## Lifecycle delivery

Apply `server/sql/waitlist_signups.sql`, `server/sql/email_system.sql` and `server/sql/email_lifecycle.sql` in that order before enabling the updated API. The migrations can run twice. They preserve existing waitlist and account rows and enqueue no historical mail. The API submits interest messages, while the Auth database records the first transition to a verified email. Auth confirmations, password recovery and one-time codes continue through their immediate delivery paths.

**Controls.** The API's `INTEREST_EMAILS=on` enables new access receipts, update confirmation requests and the welcome after double opt-in. Previous waitlist registrations retain their original answers and access state. A separate, service-only setting enables account onboarding for future verifications. To enable it deliberately, set `account_welcome_enabled=true` on the singleton `public.email_lifecycle_settings` row. Both switches default off and are checked again before delivery. The optional updates checkbox starts no campaign.

**Delivery.** Signup and consent transactions enqueue messages durably before replying. The API runner checks on startup, after an interest request or confirmation, and on real traffic: a request middleware (`lifecycleEmailOnRequest`) runs at most one pass a minute, after the request is handed on, so the verification landing and the next pages a new member opens drain their welcome. Nothing runs on a timer, so an idle container sends nothing and sleeps (the container's idle probe never triggers a pass). After a pass fails, request-driven passes pause for four minutes, shorter than the database wake's five-minute cadence, so each later wake GET still runs a real pass. Each pass claims up to ten jobs, one at a time. A job has a ten-minute lease. Failures back off for up to eight attempts. Jobs expire after a day. Workers recheck current opt-out, verification and token state. The send log's request ID matches the job ID. A provider acknowledgement recorded in the log survives a process crash before the queue updates. A provider acceptance followed by loss of both its response and the log can still produce a duplicate on retry.

**Dormant mailer.** While `EMAIL_WORKER_URL` or `EMAIL_HMAC_SECRET` is missing, a pass sends nothing and claims nothing. Every job inside its one-day lifetime stays queued for a configured runner: a dormant process can be a developer's server on the shared project or a deploy briefly missing a secret, and it must not take mail from the real runner. It closes only jobs `deliver()` would drop anyway (queued, or abandoned under an expired lease, and older than a day) as `skipped`, logging `[email] mailer DORMANT: closed N expired lifecycle message(s) as skipped`. With `email_lifecycle_wake.sql` applied, a fresh job a dormant API cannot send wakes the container three times and then holds; with only the unguarded wake, it keeps waking it until the job is a day old. Configure the mailer before turning either switch on.

**Sleeping containers.** For delivery during quiet periods, enable Supabase `pg_cron` and `pg_net`, apply `server/sql/email_lifecycle.sql` and then `server/sql/email_lifecycle_wake.sql`, and set `wake_url` on the settings row to the deployment's public HTTPS `/api/health` endpoint. The five-minute cron runs `public.email_lifecycle_wake_tick()`, which issues a GET only when a job is due. It sends no credentials or recipient data. The tick keeps a mark of the queue (job count plus attempts) in `public.email_lifecycle_wake`: when three wakes in a row left the mark unchanged, it holds (`held_since` is set) and sends nothing until the queue moves (a claim, a new job, a requeue), then tries three more times. So an API that cannot drain the queue no longer keeps the container awake. Re-applying `email_lifecycle.sql` keeps the guarded tick once it exists. Check that `dreamstream-email-wake` exists in `cron.job` with that command and the endpoint reaches Express. Without the wake schedule, queued work goes out on the next real request or boot.

**Operations.** Group `public.email_lifecycle_jobs` by `state, template` and inspect the oldest available time for queued jobs. Use the Email Console to trace transport results. After resolving a provider failure, an administrator can reset a specific eligible failed job's `state` to `queued`, `attempts` to zero and `available_at` to `now()` within its one-day lifetime. Check the provider and send log before requeuing any ambiguous delivery. To stop new lifecycle messages, turn off both switches. Restore the previous API only after stopping the new runner; its older routes attempt synchronous mail. Keep queue and signup rows for inspection. Clear `wake_url` to stop waking the container. A wake that gave up shows `held_since` in `public.email_lifecycle_wake`; look for a claim error in the API log or a dormant mailer (`/api/health` reports `email: 'dormant'`). It resumes by itself once the queue moves, a requeue included.


## Message acknowledgements and image signals

Apply the current `server/sql/email_system.sql` before the updated API and email Worker. Set `EMAIL_PUBLIC_BASE_URL` to the first-party HTTPS origin where the API serves `/api/email/*`. The Worker accepts receipt URLs only from its `APP_URL` origin, or its explicit `EMAIL_RECEIPT_ORIGIN` if the API is on a separate host. Keep provider-side open and link tracking disabled when privacy-preserving first-party receipts are required.

Access receipts, welcome messages, service announcements, studio and beta invitations, and double-opt-in welcome messages can include an optional acknowledgement link. `EMAIL_ACKNOWLEDGEMENTS=off` disables issuance and collection, including existing links. The landing page describes the action. Loading it or fetching it with HEAD records no acknowledgement. The form POST records only the first acknowledgement time. A link holder, including someone to whom an email was forwarded, can press the button. The event identifies the message; it does not verify the reader’s identity or prove they read its contents.

Passive image signals are off by default. Set `EMAIL_OPEN_SIGNALS=on` on the backend to include a disclosed first-party pixel on those same eligible messages and collect its first GET time. A mail proxy may fetch images automatically, and a reader can block remote images. The pixel and the acknowledgement use independent tokens. The admin console reports each separately. Auth actions, verification and recovery codes, sign-in and other security notices, and product-update broadcasts carry neither. Tracking can also be disabled for an individual send. No image signal or acknowledgement is inferred from a provider accepting a message.

Each new token uses 32 random bytes. Only its SHA-256 digest enters the service-role send log. Receipt endpoints retain a single timestamp per event, never IP address, browser identity or repeated view history. They emit no referrer, and application logs mask the links. Receipt validity is 90 days. Earlier UUID pixel links work only for legacy rows in the eligibility window when passive collection is enabled. Existing open timestamps retain their original meaning. No historical acknowledgement is inferred. Previewing or testing with user-supplied tracker URLs cannot record opens on behalf of another message.
