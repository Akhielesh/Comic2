# Email system

Branded transactional + newsletter email for DreamStream Studio, sent through **Cloudflare
Email Sending** (the send half of Cloudflare Email Service, public beta since April 2026).

- **Cost & limits** → [`cloudflare-email-cost-and-limits.md`](./cloudflare-email-cost-and-limits.md)
- **Setup / owner actions** → [`SETUP.md`](./SETUP.md)
- **Security model** → [`SECURITY.md`](./SECURITY.md)
- **Live design previews** → run `npx tsx scripts/email-preview.ts`, open [`previews/index.html`](./previews/index.html)

## What it does

| Email | Template | Kind | Trigger |
|-------|----------|------|---------|
| Newsletter confirm (double opt-in) | `newsletter-confirm` | essential | `POST /api/newsletter/subscribe` (kind=updates), **only while `INTEREST_EMAILS=on`** (off by default; see [register interest](../features/register-interest.md)) |
| Newsletter welcome | `newsletter-welcome` | marketing | clicking the confirm link, only while `INTEREST_EMAILS=on` |
| Product update / broadcast | `product-update` | marketing | `sendProductUpdate(...)` |
| Admin announcement / notice | `announcement` | essential | admin Email Console / `sendAnnouncement(...)` |
| Beta invite / referral | `beta-invite` | essential | `/api/admin/email/invite`, `/api/invites/referral/send` |
| Early-access acknowledgement | `access-requested` | essential | `POST /api/newsletter/subscribe` (kind=access), new rows only, **only while `INTEREST_EMAILS=on`** |
| Account welcome | `welcome` | essential | A newly verified account, when the database onboarding switch is enabled. A durable job sends it once per account. |
| New sign-in alert | `signin-alert` | essential | Supabase sign-in security hook → Worker `/security`. |
| Confirm signup / resend / password reset / magic link | `auth-confirm-signup`, `auth-recovery`, `auth-magic-link` | essential | `POST /api/auth/email/*` (backend `generateLink` + `/send`; see [SETUP](./SETUP.md#auth-emails-go-through-the-backend-default-since-2026-10-22)) |
| Email change / reauthentication / security notices (+ auth fallback) | `auth-*` | essential | Supabase **Send Email Hook** |

**Essential** mail (account, security, transactional) is always sent and **can never be
unsubscribed**. **Marketing** mail carries a working one-click unsubscribe and honors the
suppression list.

## Sender addresses & reply policy

Each template sends from a fitting **role mailbox** on the verified domain (set in
`shared/email/templates.ts` → `SENDER_ROLE`). With Cloudflare Email Sending you verify the
**domain** once, then any address on it is allowed — no per-address setup:

| Role | From | Used for | Reply notice |
|------|------|----------|--------------|
| `no-reply` | `no-reply@<domain>` | auth links/codes, double-opt-in confirm | "this mailbox isn't monitored — don't reply" |
| `notifications` | `notifications@<domain>` | transactional notices, updates, sign-in alerts | replies route to support |
| `hello` | `hello@<domain>` | welcome, beta invites | replies route to support |

`Reply-To` is always the support mailbox (`EMAIL_REPLY_TO`), so even if someone replies to a
no-reply message it lands somewhere a human can see.

> **Owner action for replies:** to actually *receive* mail at `support@<domain>`, add a
> Cloudflare **Email Routing** rule (`support@dreamstreamstudio.ai` → your inbox). Sending
> from these addresses needs nothing extra.

## Subjects and links

**Each template owns its subject.** It is built from the template's own params (the studio
names and inviter of an invite, the brand, …); a `/send` request has no subject field, and one
in the body is ignored. The two composed templates take theirs from params the admin Email
Console sends: `announcement` uses `subject`, else its heading; `product-update` uses
`subject`, else its title.

**Links stay on our own origins.** Every link param (`ctaUrl`, `actionUrl`, `confirmUrl`,
`secureUrl`, `inviteUrl`, `unsubscribeUrl`, `ackUrl`, `pixelUrl`: any key ending in `Url`)
must open one of:

- the product's hosts: `https://dreamstreamstudio.ai`, `https://comics.dreamstreamstudio.ai`,
  `https://stream.dreamstreamstudio.ai`;
- the Worker's `APP_URL` and receipt origin (`EMAIL_RECEIPT_ORIGIN`, else `APP_URL`), which
  match the backend's `APP_PUBLIC_URL` and `EMAIL_PUBLIC_BASE_URL`;
- the exact origins in the Worker's `EMAIL_LINK_ORIGINS` (blank by default; for a local
  backend whose `AUTH_LINK_ORIGINS` names `http://localhost:…`).

A link anywhere else (or one that isn't http(s), or carries a user name or password) is left
out, and the message renders as it does without that param: the template's own default link
(welcome, invites, sign-in alerts) or no button (an announcement, an auth link's "missing
link" line). The send still goes out; the Worker logs which params it left out and returns
them as `dropped`. Links already in their normal form go out exactly as sent. Receipt links
are held to more: their own route and the receipt origin (see
[receipts](SETUP.md#message-acknowledgements-and-image-signals)). The admin Email Console's
preview and product updates sent through Postmark apply the same rule with the backend's
origins (the product's hosts, `APP_PUBLIC_URL`, `EMAIL_PUBLIC_BASE_URL` and `AUTH_LINK_ORIGINS`;
[`server/src/services/emailLinkOrigins.ts`](../../server/src/services/emailLinkOrigins.ts)), and
the preview names any link the email goes out without. Raw HTML in the params (`bodyHtml`) is
always left out, on every path: the links inside markup can't be checked one by one, so a
product update renders its text `body` (as the Email Console composes it). The rule lives in
[`shared/email/links.ts`](../../shared/email/links.ts).

Two cases are stricter than "send without it":

- **Marketing mail** (`newsletter-welcome`) is never sent without a working unsubscribe link.
  If its `unsubscribeUrl` is missing or not on the Worker's origins, `/send` answers 422 and
  sends nothing; the backend logs the send as `failed`. The unsubscribe link is built on
  `EMAIL_PUBLIC_BASE_URL`, so when that names a host other than the Worker's `APP_URL` (the API
  on its own host), set the Worker's `EMAIL_RECEIPT_ORIGIN` to the same origin.
- **A message whose link is its purpose** (the auth templates' `actionUrl`, `newsletter-confirm`'s
  `confirmUrl`) still goes out without it, but the backend's mailer reads `dropped` and reports
  the send as not done (`error: 'link_dropped'`), so the sign-in or sign-up route says the email
  couldn't be sent instead of "check your inbox". Its `email_log` row stays `sent` (the message
  went out and counts as sent) with `link_dropped: <params>` in `error`; any other left-out link
  is recorded there the same way.

The Supabase Send Email Hook (`/auth-hook`) and sign-in alerts (`/security`) build their own
links and subjects and are unchanged by this.

## Architecture

```
 Browser (WaitlistForm, AuthPage, live app)
        │  POST /api/newsletter/{subscribe,confirm,unsubscribe}
        │  POST /api/auth/email/{signup,resend,recovery,magiclink}  (→ GoTrue admin generateLink)
        ▼
 Cloudflare Container (Express)
   server/src/routes/newsletter.ts, authEmail.ts ─┐
   server/src/services/mailer.ts    │  caps + suppression + log + unsubscribe/pixel links
        │  HMAC-signed POST /send   │
        ▼                           │
 Cloudflare email-worker  ◀─ Supabase Auth (Send Email Hook → POST /auth-hook)
   email-worker/src/index.ts
   renders shared/email/* templates
        │  env.EMAIL.send({from,to,subject,html,text})
        ▼
 Cloudflare Email Sending ──▶ recipient inbox
        ▲
        ├─ optional image → GET /api/email/o/:token.gif → email_log.opened_at
        └─ voluntary acknowledgement → confirmation page → POST → email_log.acknowledged_at
```

The backend signs transactional requests to the email Worker. When an operator enables the optional Postmark Broadcast transport, product campaigns use its designated stream after consent, suppression and stream checks.

## Where things live

| Path | Purpose |
|------|---------|
| [`shared/email/`](../../shared/email) | Pure, dependency-free template library (theme, layout helpers, templates, tests). Imported by the worker, the app, and the preview script — single source of truth for design + the essential/marketing classification. |
| [`email-worker/`](../../email-worker) | Cloudflare Worker: `/send` (HMAC), `/auth-hook` (Supabase), `/health`. |
| `server/src/services/mailer.ts` | Backend send API: dormant-until-configured, hard cost cap, suppression, logging, unsubscribe + read-receipt links, typed helpers. |
| `server/src/services/emailStore.ts` | Supabase (service-role) persistence: `email_log`, `email_suppressions`, waitlist double opt-in. |
| `server/src/routes/newsletter.ts` | Public subscribe / confirm / unsubscribe (one-click GET + RFC 8058 POST). |
| `server/src/routes/authEmail.ts` | Public auth emails (`/api/auth/email/{signup,resend,recovery,magiclink}`): GoTrue `generateLink` + our templates, Turnstile, per-recipient throttle. |
| `server/src/services/authEmailLinks.ts` | Pure link builder + the strict link-origin allowlist (`APP_PUBLIC_URL` + `AUTH_LINK_ORIGINS`). |
| `server/src/routes/email.ts` | First-party image signal plus an optional acknowledgement page and confirmation POST. |
| `server/sql/email_lifecycle.sql` | Atomic registration and account-verification triggers, retry queue, leases and optional container wake schedule. |
| `server/sql/email_lifecycle_wake.sql` | The guarded wake tick: a GET only while a job is due, held after three wakes that changed nothing (apply after `email_lifecycle.sql`). |
| `server/src/services/lifecycleEmail.ts` | The lifecycle runner: drains the queue on boot, the newsletter routes and real requests (no timer); while the mailer is dormant it claims nothing and closes only jobs past their one-day lifetime. |
| `server/sql/email_system.sql` | DB migration (log + suppression + double opt-in columns). |
| `scripts/email-preview.ts` | Renders every template to `docs/email/previews/`. |

## Storage & logging

Every send attempt writes a row to **`email_log`** (`queued → sent | failed | suppressed |
rate_limited | skipped`, with `message_id`, `error`, `opened_at` and `acknowledged_at`). This is the audit trail,
the read-receipt store, and the source of truth for the cost cap. Opt-outs live in
**`email_suppressions`**. Both tables are **service-role only** — no client can read them.

## Cost safety (hard limits)

The mailer refuses to send past `EMAIL_MAX_PER_DAY` (default 200) / `EMAIL_MAX_PER_MONTH`
(default **2,500**, below Cloudflare's free 3,000/mo). Hitting a cap logs the send as
`rate_limited` and prints a `[email][COST-CAP]` alert; crossing 80% prints a `[email][COST]`
warning. You **cannot** be billed for overage unless you deliberately raise the monthly cap
above 3,000. Details in [`cloudflare-email-cost-and-limits.md`](./cloudflare-email-cost-and-limits.md).
