# Delete my account (30-day grace)

Owner decision 29 (2026-12-10): people can delete their account from Settings on the web and in the iOS app. It signs
them out and hides their public comics at once; signing back in within 30 days lets them keep it; after 30 days the
account and its data are permanently deleted. They confirm by typing, and are told plainly what goes and what cannot be
brought back. This is also the App Store's account-deletion requirement.

Sign-in, session and sign-up code is not changed. Deletion only *uses* the auth admin API (a global sign-out with the
caller's own token, and deleting the user at the end).

## What the person sees

- **Settings › Profile, last card: "Delete my account".** A quiet card (ink title, muted line, an outline button with
  danger-ink words), below Invite Friends and away from anything that spends. It appears only once the server answers
  `available: true`, that is once `server/sql/account_deletion.sql` is applied; before that, and whenever the status
  can't be read, nothing is shown (no banner).
- **The sheet** (`components/account/DeleteAccount.tsx`): what happens at once (signed out everywhere, public comics and
  share links stop working), what goes (every comic, drawing, photo and upload; chats and the Director's history; share
  links and Library listings; usage history and whatever is left of the allowance or credit), lines only for this
  account (a paid plan stops renewing today; Stream Studio nurseries it owns close for everyone in them), the 30 days
  and the date it becomes permanent, what is kept and why in one line (receipts at the payment processor, records of
  safety reports; neither holds comics or anything the person wrote), then "Type DELETE to confirm" (any case). The
  Delete button stays disabled until the word matches; the server checks it too. No amounts, no prices: governed people
  never see money, and nobody needs a number to decide this. Young creators (`caps.youngCreator`) read the same truths
  in shorter words, with "Ask a grown-up before you do this." first. Copy: `shared/accountDeletion.ts` (`deletionCopy`).
- **On Delete:** the request is recorded, this device signs out (`signOutAll`), a toast says "Your account is set to be
  deleted · Sign back in before <date> to keep it", and one email arrives (below). A failure says the account wasn't
  deleted, in calm words mapped from the server's code, and the sheet stays open.
- **Signing back in during the 30 days** (`components/account/AccountDeletionGate.tsx`, lazy in `App.tsx` for a
  signed-in person): before anything else, a dialog that cannot be dismissed (Esc, the scrim and Back leave it up):
  "Your account is set to be deleted on <date>" with **Keep my account** (everything comes back as it was, public comics
  and share links included; a toast confirms) and **Continue deleting** (signs out again, nothing changes). After the
  30 days, once the purge has begun: "Your account is being deleted" with Sign out only. A failed Keep says the account
  is still set to be deleted and leaves the choice. The status is read once per account per page load; a failed read
  shows nothing.
- **The email** (`account-deletion` template, `shared/email/templates.ts`): essential, sent from the notifications role
  so replies reach a person, no receipt pixel, nothing to sell. It says what already happened, the date it becomes
  permanent (the UTC day, the same date the app shows), "Sign in to keep my account" (Comic Studio's address for people
  who signed up there, DreamStream's otherwise), and what to do if they didn't ask for this. Preview: `npx tsx
  scripts/email-preview.ts` lists it under Security notices.

All dates are the UTC day (`deletionDateLabel`), so the email, Settings, the welcome-back screen and the iOS app name
the same date wherever the person is.

## Routes (the iOS app calls the same ones; docs/ios/README.md § 2)

Mounted at `/api/account/deletion` after `requireAuth` (the signed-in account only), behind the account group's limiter
and its own per-account limiter (20 per 10 minutes). `server/src/routes/accountDeletion.ts`.

| Route | Body | Answer |
| --- | --- | --- |
| `GET /api/account/deletion[?details=1]` | | `{ available, state: 'none' \| 'scheduled' \| 'purging', requestedAt?, purgeAfter?, details?: { paidPlan, nurseries } }`, `Cache-Control: no-store` |
| `POST /api/account/deletion` | `{ confirm: 'DELETE' }` | the status (`scheduled`); 400 `CONFIRM_REQUIRED`; 503 `NOT_AVAILABLE` before the SQL is applied |
| `POST /api/account/deletion/cancel` | `{}` | `{ available: true, state: 'none' }`; 409 `PURGING` once the purge has begun |

Requests are idempotent: a second request returns the first (no second email, nothing hidden twice); a cancel with
nothing to cancel is a no-op.

## What a request does, in order

1. **One SQL transaction** (`account_deletion_request`): records `{status:'scheduled', requested_at, purge_after =
   +30 days}` and hides the account's public surface: live `comic_publications` → `suspended` (the public reader, the
   share card and the Library's RPCs serve only live rows, so `/c/<slug>` answers the normal not found), listed
   `projects` → `is_public = false` (gallery and profile listings), active `comic_shares` → `revoked_at` = the request
   instant, active `ventures` → `paused` (`pause_reason = 'account_deletion'`). What it changed is kept in `hidden`, so
   a cancel restores exactly that. No read path gains a query: the hiding is in the data the reads already use.
2. **Running work stops** (`stopStudioWorkFor`, `server/src/comic/session.ts`): each running comic of the account is
   stopped the way Stop stops it, and a Director draft it runs is stopped. A picture already being drawn finishes and
   is kept (it was paid once it started); steps not yet started never start, so they are never charged. Idle comics
   keep a clean controller.
3. **The plan stops renewing** when a Stripe subscription would renew (`cancelSubscriptionAtPeriodEnd`), recorded as
   `renewal_stopped` so Keep my account can resume it (`reactivateSubscription`).
4. **The email** (best effort; a dormant mailer is logged).
5. **Every session ends**: `auth.admin.signOut(<caller's token>, 'global')`. `requireAuth` verifies each request with
   the auth server, so revoked sessions stop at once on every device. The app then signs out locally too.

Steps 2 to 5 never undo step 1: a failure there is logged and the request stands.

## The purge (no timer)

`accountPurgeOnRequest` (mounted beside `lifecycleEmailOnRequest` in `server/src/index.ts`) runs a pass on real traffic
at most once an hour, after the response is handed on (never the idle probe), plus one pass at boot. Nothing calls
`/api` on a timer; a backend nobody wakes purges when it next wakes. A pass claims at most 2 due accounts
(`account_deletion_claim`: `FOR UPDATE SKIP LOCKED`, a 15-minute lease) and works each in order, recording progress in
`purge_step`:

1. **Storage**, bounded per pass (1,000 objects, 200 list calls): every `pub/<asset_key>/` folder of the account's
   publications and the account's lane `u/<id>/` in both art buckets (art, previews, uploads, reference and handmade
   photos, avatars, Image Studio pictures). A pass that runs out of budget gives its lease back and the next one carries
   on. The R2 artwork backup deletes its copies by its own retention (about 30 days after the source goes; photos
   within about a day; `docs/production/comic-artwork-backups.md`).
2. **Connectors**: each connection is disconnected with `disconnectAccountConnector` (the provider's token revoked,
   stored credentials deleted). A provider that fails is logged; the rows go in the next step either way.
3. **Rows** (`account_deletion_purge_rows`, only for a purging row): tables whose key predates its SQL file or has no
   `ON DELETE CASCADE` are deleted by name (each skipped when this database lacks it), administrative `*_by` columns on
   coupons and prices are cleared, newsletter sign-ups for the account's address are deleted.
4. **The auth user** (`auth.admin.deleteUser`), last. Its cascade removes every remaining row keyed to the account,
   the deletion request included. An account the auth server no longer knows just forgets the request.

A failing step records `last_error` and keeps its lease, so the account is tried again when the lease runs out, not on
every pass. Every step is idempotent: a crash halfway finishes on a later pass.

## Where the data lives, and what happens to it

| Where | At the request | At the purge |
| --- | --- | --- |
| Publications and their `pub/` copies | suspended | folders removed; rows go with the project |
| Gallery listings (`projects.is_public`) | unlisted | projects deleted |
| Share links (`comic_shares`) | revoked | deleted |
| Comics, versions, history, image records, image calls | | deleted (cascade or by name) |
| Art, previews, uploads, photos, avatars (`u/<id>/` in both buckets) | | removed |
| Artwork backup (R2) | | removed by its own retention, about 30 days later (photos about a day) |
| Quarantine (`q/`), safety cases and events | | kept: a safety hold the law can require; their user is set to null |
| Chats (synced copies), memories, settings, saved keys, MCP servers, recipes, agents, saved characters, devices, notifications, likes, follows, comments | | deleted |
| Connectors | | provider tokens revoked, rows deleted |
| Wallets, ledger, cost events, usage, budgets, billing prefs, payment profile | | deleted (payment records stay with Stripe) |
| Stripe subscription | stops renewing | the Stripe customer stays at Stripe, detached from the account |
| Newsletter and interest sign-ups (by address) | | deleted |
| Email log rows, contact messages, feedback reports and their images | | deleted |
| Stream Studio (`live_*`), nurseries the person owns | | deleted; R2 event clips expire by bucket lifecycle (9 days at most) |
| Ventures | paused | deleted |
| Telemetry events | | kept without the user (they carry no personal text) |
| The auth user, sessions, identities | sessions revoked | deleted, last |

## Hidden until its SQL is applied

`server/sql/account_deletion.sql` (additive, idempotent; harness test `server/sql/tests/account_deletion.test.sql`) is
written and tested, never applied by an agent. Until the owner applies it the status route answers `available: false`
(a missing table is looked for again every 5 minutes), the Settings card never appears, the gate never shows, the
request route answers 503 `NOT_AVAILABLE`, and the purge pass does nothing.

## Things to know

- **Other readers' saved places.** Hiding a publication removes other readers' "continue reading" places in it (the
  reader library forgets a withdrawn comic, `comic_reader_library.sql`); Keep my account brings the comic back, not
  those places.
- **The email needs the email Worker** to know the `account-deletion` template: deploy it with this release. Until it
  does, the send is logged as failed and the request still stands.
- **Synced chats** (`chat_sync`) go at the purge with the other rows the app writes itself (`artifacts`,
  `user_devices`, `character_library`, `usage_limits`), all deleted by name. A copy kept in a browser's own storage on
  some device stays there under the deleted owner (never shown to another account) until that browser's data is
  cleared.

## Left out, and why

- **No per-request deletion check on other routes.** Sessions are revoked at the request, so any later call needs a
  fresh sign-in, which lands on the gate; a check on every route would be an auth-path change and a hot-path query.
- **Stream Studio's standalone page (`live.html`) has no gate.** The email and the main app's gate are the way back.
- **The public profile page** (its table and read policy predate their SQL files) still resolves during the grace,
  with no comics on it; it goes at the purge.
- **Sign in with Apple** token revocation joins the purge's connector step as one call once SIWA-1's helper exists
  (whichever of the two lands second wires it).

## Files

`shared/accountDeletion.ts` (grace, word, status shape, date, copy) · `server/sql/account_deletion.sql` ·
`server/src/services/accountDeletion.ts` (request, cancel, status, purge, the on-request trigger, the Supabase adapters)
· `server/src/routes/accountDeletion.ts` · `server/src/comic/session.ts` (`stopStudioWorkFor`) · `shared/email/templates.ts`
(`account-deletion`) · `services/accountDeletion.ts` · `components/account/DeleteAccount.tsx` ·
`components/account/AccountDeletionGate.tsx`. Tests sit beside each.
