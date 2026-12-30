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
  account (a paid plan stops renewing today; Stream Studio nurseries it owns close for everyone in them; a classic comic
  anyone with the link can read becomes private for good, even if the account is kept), the 30 days and the date it
  becomes permanent, what is kept and why in one line (receipts at the payment processor, and safety records that no
  longer name the person; neither holds comics or anything the person wrote), then "Type DELETE to confirm" (any case, and any
  width: a Japanese, Chinese or Korean keyboard in full-width mode types ＤＥＬＥＴＥ, which counts). The Delete button
  stays disabled until the word matches; the server checks it with the same function (`isDeletionConfirmed`). No amounts, no prices: governed people
  never see money, and nobody needs a number to decide this. Young creators (`caps.youngCreator`) read the same truths
  in shorter words, with "Ask a grown-up before you do this." first: it is the dialog's description, so a screen reader
  says it with the title when the sheet opens, and what happens at once follows it. Copy: `shared/accountDeletion.ts` (`deletionCopy`).
- **On Delete:** the request is recorded, this device signs out (`signOutAll`), a toast says "Your account is set to be
  deleted · Sign back in before <date> to keep it", and one email arrives (below). A failure says the account wasn't
  deleted, in calm words mapped from the server's code, and the sheet stays open.
- **Signing back in during the 30 days** (`components/account/AccountDeletionGate.tsx`, lazy in `App.tsx` for a
  signed-in person): before anything else, a dialog that cannot be dismissed (Esc, the scrim and Back leave it up):
  "Your account is set to be deleted on <date>" with **Keep my account** (the comics, share links and Library listings
  come back as they were; a classic comic the request made private stays private, and the screen says so; a toast
  confirms, and says plainly when the plan's period ran out during the 30 days so the plan ended, with no amounts) and
  **Continue deleting** (signs out again, nothing changes). After the 30 days, once the purge has begun: "Your account
  is being deleted" with Sign out only. A failed Keep says the account is still set to be deleted and leaves the
  choice. The gate is mounted afresh at every sign-in and reads the status fresh each time (never from the page's
  cache: the account may have been deleted from another tab, the iOS app or another device meanwhile). Nothing else
  stops a scheduled account from being used, so the read is never given up: a failed one (a sleeping backend, a
  dropped connection, a refusal) shows nothing and no banner, and is tried again at the next moment the person does
  something (the tab or app shown again, the window focused, the connection back, a move to another view) until an
  answer arrives. Never on a timer, one read at a time, and once answered it listens no more.
- **The email** (`account-deletion` template, `shared/email/templates.ts`): essential, sent from the notifications role
  so replies reach a person, no receipt pixel, nothing to sell. It says what already happened, the date it becomes
  permanent (the UTC day, the same date the app shows), "Sign in to keep my account" (Comic Studio's address for people
  who signed up there, DreamStream's otherwise), and what to do if they didn't ask for this. Preview: `npx tsx
  scripts/email-preview.ts` lists it under Security notices.

All dates are the UTC day (`deletionDateLabel`), so the email, Settings, the welcome-back screen and the iOS app name
the same date wherever the person is.

## Routes (the iOS app calls the same ones; docs/ios/README.md § 2)

Mounted at `/api/account/deletion` after `requireAuth` (the signed-in account only), behind the account group's limiter.
The two POSTs also sit behind their own per-account limiter (20 per 10 minutes); the status read does not, so the
welcome-back screen's read at sign-in is never refused because the account asked or kept too often.
`server/src/routes/accountDeletion.ts`.

| Route | Body | Answer |
| --- | --- | --- |
| `GET /api/account/deletion[?details=1]` | | `{ available, state: 'none' \| 'scheduled' \| 'purging', requestedAt?, purgeAfter?, keptPrivate?, details?: { paidPlan, nurseries, classicPublic } }`, `Cache-Control: no-store`. `keptPrivate` (scheduled only): classic comics the request made private, which Keep my account leaves private |
| `POST /api/account/deletion` | `{ confirm: 'DELETE' }` | the status (`scheduled`); 400 `CONFIRM_REQUIRED`; 503 `NOT_AVAILABLE` before the SQL is applied |
| `POST /api/account/deletion/cancel` | `{}` | `{ available: true, state: 'none', planEnded? }` (`planEnded: true` when the plan's period ran out during the 30 days, so it ended); 409 `PURGING` once the purge has begun |

Requests are idempotent: a second request returns the first (no second email, nothing hidden twice); a cancel with
nothing to cancel is a no-op.

## What a request does, in order

1. **One SQL transaction** (`account_deletion_request`): records `{status:'scheduled', requested_at, purge_after =
   +30 days}` and hides the account's public surface: live `comic_publications` → `suspended` (the public reader, the
   share card and the Library's RPCs serve only live rows, so `/c/<slug>` answers the normal not found), listed
   `projects` → `is_public = false` (gallery and profile listings), active `comic_shares` → `revoked_at` = the request
   instant, active `ventures` → `paused` (`pause_reason = 'account_deletion'`). What it changed is kept in `hidden`, so
   a cancel restores exactly that. No read path gains a query: the hiding is in the data the reads already use.
   A listed classic comic (no `comic_docs` row) is recorded apart, in `hidden.classic`: classic comics are never made
   public again (`classic_publish_gate_2026_11.sql`, `public-library.md`), so a cancel leaves it private. The cancel
   lists each Comic Studio comic again in its own block: a database guard that refuses one (42501) leaves that comic
   unlisted and never rolls the cancel back, so Keep my account cannot fail on a listing.
2. **Running work stops** (`stopStudioWorkFor`, `server/src/comic/session.ts`): on each comic of the account, every
   controller a Stop could reach is aborted: the director turns in flight, the work earlier requests started under the
   controllers they swapped out (a plan approved before the latest message keeps its own; the Stop scope lives on the
   session for this), the current one, and a Director draft. A picture already being drawn finishes and is kept (it
   was paid once it started); steps not yet started never start, so they are never charged. Idle comics are not
   touched, and the next request after Keep my account starts under a fresh controller.
3. **The plan stops renewing** when a Stripe subscription would renew (`cancelSubscriptionAtPeriodEnd`), recorded as
   `renewal_stopped` so Keep my account can resume it (`resumeSubscriptionIfLive`; a subscription whose period ran out
   meanwhile has ended, and the answer says `planEnded`). A repeat request tries again while it isn't stopped; the
   purge ends any subscription still live either way.
4. **The email** (best effort; a dormant mailer is logged).
5. **Every session ends**: `auth.admin.signOut(<caller's token>, 'global')`. `requireAuth` verifies each request with
   the auth server, so revoked sessions stop at once on every device. The app then signs out locally too.

Steps 2 to 5 never undo step 1: a failure there is logged and the request stands.

## The purge (no timer)

`accountPurgeOnRequest` (mounted beside `lifecycleEmailOnRequest` in `server/src/index.ts`) runs a pass on real traffic
at most once an hour, after the response is handed on (never the idle probe), plus one pass at boot. Nothing calls
`/api` on a timer; a backend nobody wakes purges when it next wakes. A pass claims at most 2 due accounts
(`account_deletion_claim`: `FOR UPDATE SKIP LOCKED`, a 15-minute lease, fewest attempts first) and works each in order,
recording progress in `purge_step`:

1. **Billing** (`cancelSubscriptionsForDeletedAccount`, `services/stripe.ts`): every subscription of the account that
   could still charge (the one on its plan row, and any live one on its Stripe customer) ends at once, not at the
   period end, while the account's rows still link it to Stripe. Not best effort: a Stripe or database error fails the
   pass and the account is tried again, so nothing is ever charged after the account is gone. The Stripe customer and
   its receipts stay at Stripe.
2. **Storage**, bounded per pass (1,000 objects, 200 list calls): every `pub/<asset_key>/` folder of the account's
   publications, the account's lane `u/<id>/` in both art buckets (art, previews, reference and handmade photos, Image
   Studio pictures), the classic lane `<id>/` the browser writes in the public bucket (uploads and the profile photo,
   `services/db.ts` `clientUploadPath`), and the images held for a safety review, `q/<id>/` in the private bucket. A pass
   that runs out of budget gives its lease back and the next one carries on. A `pub/` folder that belongs to a Studio
   Original is never drained, and while the Originals can't be read every `pub/` folder waits: the pass drains the
   other folders, then fails like any failing pass below (`last_error` recorded, backed off, `account_purge_stuck` on
   the sixth failure; [public-library.md](public-library.md#studio-originals) has the guard). The R2 artwork backup deletes its copies
   by its own retention (about 30 days after the source goes; photos within about a day;
   `docs/production/comic-artwork-backups.md`).
3. **Connectors**: first the account's Sign in with Apple authorization is revoked (`revokeAppleSignIn`,
   `services/appleLoginAccounts.ts`; [sign-in-with-apple.md](sign-in-with-apple.md#revoking-when-an-account-is-deleted)),
   as Apple requires when an account is deleted, before the auth user takes its token rows with it. Only a passing
   failure (Apple, the network or the database) fails the pass and is tried again; an account that never used Apple,
   or a token that can never be revoked from here, does not hold the deletion past its 30 days. Then each connection is
   disconnected with `disconnectAccountConnector` (the provider's token revoked, stored credentials deleted). Two
   connectors on one Google grant revoke it once, with the last of them: the list it compares against shrinks as each
   goes, as the Drive route does. A connector provider that fails is logged; the rows go in the next step either way.
4. **Rows** (`account_deletion_purge_rows`, only for a purging row): tables whose key predates its SQL file or has no
   `ON DELETE CASCADE` are deleted by name (each skipped when this database lacks it), the quarantine map of its held
   images goes, a report it made about someone else's comic keeps no note, administrative `*_by` columns on coupons and
   prices are cleared, newsletter sign-ups for the account's address are deleted.
5. **The auth user** (`auth.admin.deleteUser`), last. Its cascade removes every remaining row keyed to the account,
   the deletion request included. An account the auth server no longer knows just forgets the request.

A failing pass records `last_error` and backs the account off: its lease runs 1 hour after the first failure, then 2,
4, 8 … at most a day. The claim takes accounts with fewer attempts first, so accounts whose purge keeps failing never
hold both slots while others wait; the sixth failure is logged once as an error (`account_purge_stuck`) for the owner,
and the account keeps being tried daily. Every step is idempotent: a crash halfway finishes on a later pass.

## Where the data lives, and what happens to it

| Where | At the request | At the purge |
| --- | --- | --- |
| Publications and their `pub/` copies | suspended | folders removed; rows go with the project |
| Gallery listings (`projects.is_public`) | unlisted | projects deleted |
| Share links (`comic_shares`) | revoked | deleted |
| Comics, versions, history, image records, image calls | | deleted (cascade or by name) |
| Art, previews, reference and handmade photos, Image Studio pictures (`u/<id>/` in both buckets) | | removed |
| Uploads and the profile photo the browser wrote (`<id>/`, the classic lane in the public bucket) | | removed |
| Artwork backup (R2) | | removed by its own retention, about 30 days later (photos about a day) |
| Images held for a safety review (`q/<id>/`, private bucket) and their quarantine map | | removed: they are the person's own art, and nothing could sweep them once the account's image records go. Moderation can act on them through the 30 days, while the comics are hidden |
| Safety cases about the account's comics (reports, appeals, flags) | | deleted with the comics |
| Reports it made about other people's comics | | kept for those comics' review, without its note and (once the auth user goes) without its name |
| Safety check events (`comic_safety_events`: categories, decisions, hashes, no content) | | kept, without the user or the comic |
| Creators the person blocked, and blocks of the person (`comic_creator_blocks`, once its SQL is applied) | | deleted with the auth user |
| Chats and boards (synced copies), memories, settings, saved keys, MCP servers, recipes, agents, saved characters, devices, notifications, likes, follows, comments | | deleted |
| Connectors | | provider tokens revoked, rows deleted |
| Sign in with Apple (`apple_login_private`: the bound Apple account, its encrypted refresh tokens) | | authorization revoked with Apple, then deleted with the auth user |
| Wallets, ledger, cost events, usage, budgets, billing prefs, payment profile | | deleted (payment records stay with Stripe) |
| Stripe subscription | stops renewing | any subscription still live ends at once (the purge's first step); the Stripe customer and its receipts stay at Stripe, detached from the account |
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

- **Classic comics stay private after Keep my account.** Classic comics are never made public again (the classic
  publish gate), so one the request made private stays private; the sheet says so first (`details.classicPublic`), and
  the welcome-back screen names how many (`keptPrivate`). Its share links work again like every other comic's.
- **A plan whose period ran out during the 30 days has ended.** Keep my account can't bring it back; the toast says so
  in one line, with no amounts (governed people have no plan of their own, so they never see it).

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

## Files

`shared/accountDeletion.ts` (grace, word, status shape, date, copy) · `server/sql/account_deletion.sql` ·
`server/src/services/accountDeletion.ts` (request, cancel, status, purge, the on-request trigger, the Supabase adapters)
· `server/src/routes/accountDeletion.ts` · `server/src/comic/session.ts` (`stopStudioWorkFor`) · `shared/email/templates.ts`
(`account-deletion`) · `services/accountDeletion.ts` · `components/account/DeleteAccount.tsx` ·
`components/account/AccountDeletionGate.tsx`. Tests sit beside each.
