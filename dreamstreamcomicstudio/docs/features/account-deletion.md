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
  `available: true`, that is where `server/sql/account_deletion.sql` is applied; without it, and whenever the status
  can't be read, nothing is shown (no banner).
- **The sheet** (`components/account/DeleteAccount.tsx`): what happens at once (signed out everywhere, public comics and
  share links stop working), what goes (every comic, drawing, photo and upload; chats and the Director's history; share
  links and Library listings; usage history and whatever is left of the allowance or credit), lines only for this
  account (a paid plan stops renewing today; Stream Studio nurseries it owns close for everyone in them; a classic comic
  anyone with the link can read becomes private for good, even if the account is kept), the 30 days and the date it
  becomes permanent, what is kept and why in one line (receipts at the payment processor, and safety records that no
  longer name the person, and the address of somebody who unsubscribed from our emails; none of it holds comics or
  anything the person wrote), then "Type DELETE to confirm" (any case, and any width: a Japanese, Chinese or Korean keyboard in full-width mode types ＤＥＬＥＴＥ, which counts). The Delete button
  stays disabled until the word matches; the server checks it with the same function (`isDeletionConfirmed`). No amounts, no prices: governed people
  never see money, and nobody needs a number to decide this. Young creators (`caps.youngCreator`) read the same truths
  in shorter words, with "Ask a grown-up before you do this." first: it is the dialog's description, so a screen reader
  says it with the title when the sheet opens, and what happens at once follows it. Copy: `shared/accountDeletion.ts` (`deletionCopy`).
  Until the sheet knows whose words to use and what only this account loses, it says it is checking and has no Delete;
  when either can't be read it offers Try again. One of those losses (a classic comic) can't be undone, so the sheet
  never stays silent about it. An account without Comic Studio (403 or 404 on its caps) is nobody's young creator.
- **On Delete:** the request is recorded, this device signs out (`signOutAll`), a toast says "Your account is set to be
  deleted · Sign back in before <date> to keep it", what this browser holds of the account is erased
  ([below](#what-a-browser-keeps); the sheet says first that this part cannot come back), and one email arrives (below). A failure says the account wasn't
  deleted, in calm words mapped from the server's code, and the sheet stays open.
- **Signing back in during the 30 days** (`components/account/AccountDeletionGate.tsx`, lazy in `App.tsx` for a
  signed-in person): before anything else, a dialog that cannot be dismissed (Esc, the scrim and Back leave it up):
  "Your account is set to be deleted on <date>" with **Keep my account** (the comics, share links and Library listings
  come back as they were; a classic comic the request made private stays private, and the screen says so; a toast
  confirms, and says plainly when the plan's period ran out during the 30 days so the plan ended, or when its renewal
  couldn't be turned back on so it still ends, with no amounts; the app then reads its comics again) and
  **Continue deleting** (signs out again, and clears this browser of the account again, which the dialog says; nothing
  else changes). After the 30 days, once the purge has begun: "Your account
  is being deleted" with Sign out only. A failed Keep says the account is still set to be deleted and leaves the
  choice. The gate is mounted afresh at every sign-in and reads the status fresh each time (never from the page's
  cache: the account may have been deleted from another tab, the iOS app or another device meanwhile). Nothing else
  stops a scheduled account from being used, so the read is never given up: a failed one (a sleeping backend, a
  dropped connection, a refusal) shows nothing and no banner, and is tried again at the next moment the person does
  something (the tab or app shown again, the window focused, the connection back, a move to another view) until an
  answer arrives. Never on a timer, one read at a time, and once answered it listens no more.
- **In Stream Studio** (`live/views/account/DeletionNotice.tsx`), which signs in to the same accounts: a notice above
  the page with the same date and Keep my account. A notice and not a dialog, because nothing may cover a running
  stream or a nursery's camera; it is not on those screens at all.
- **The email** (`account-deletion` template, `shared/email/templates.ts`): essential, sent from the notifications role
  so replies reach a person, no receipt pixel, nothing to sell. It says what already happened, the date it becomes
  permanent (the UTC day, the same date the app shows), "Sign in to keep my account" (Comic Studio's address for people
  who signed up there, DreamStream's otherwise), and what to do if they didn't ask for this. Preview: `npx tsx
  scripts/email-preview.ts` lists it under Security notices.

All dates are the UTC day (`deletionDateLabel`), so the email, Settings, the welcome-back screen and the iOS app name
the same date wherever the person is. The purge is never due before noon UTC of that day (`purgeAfterFor` and
`account_deletion_request` have the same rule), so nobody loses the account on the evening before the date they were
told.

## Routes (the iOS app calls the same ones; docs/ios/README.md § 2)

Mounted at `/api/account/deletion` after `requireAuth` (the signed-in account only), behind the account group's limiter.
The two POSTs also sit behind their own per-account limiter (20 per 10 minutes); the status read does not, so the
welcome-back screen's read at sign-in is never refused because the account asked or kept too often.
`server/src/routes/accountDeletion.ts`.

| Route | Body | Answer |
| --- | --- | --- |
| `GET /api/account/deletion[?details=1]` | | `{ available, state: 'none' \| 'scheduled' \| 'purging', requestedAt?, purgeAfter?, keptPrivate?, details?: { paidPlan, nurseries, classicPublic } }`, `Cache-Control: no-store`. `keptPrivate` (scheduled only): classic comics the request made private, which Keep my account leaves private |
| `POST /api/account/deletion` | `{ confirm: 'DELETE' }` | the status (`scheduled`); 400 `CONFIRM_REQUIRED`; 503 `NOT_AVAILABLE` before the SQL is applied |
| `POST /api/account/deletion/cancel` | `{}` | `{ available: true, state: 'none', planEnded?, planEnding? }` (`planEnded: true` when the plan's period ran out during the 30 days, so it ended; `planEnding: true` when its renewal couldn't be turned back on); 409 `PURGING` once the purge has begun |

Requests are idempotent: a second request returns the first (no second email, nothing hidden twice; within ten minutes
it leaves the rest to the first, which is still at it); a cancel with nothing to cancel is a no-op. `?details=1` answers an error when the details can't be read, never zeros.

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
   unlisted and never rolls the cancel back, so Keep my account cannot fail on a listing. The listing says what it said
   before (`hidden.listing`): a private comic's row follows its draft, which has not passed the publish check. A comic
   that moderation took down during the 30 days (forced private, held, a published page withheld) stays down; a closed
   appeal or a refused publish keeps nothing down.
   While a request stands, three triggers refuse to make anything of the account public (`account_deletion_guard`
   on `comic_publications`, `projects` and `comic_shares`): a publish that was already under way when the person asked
   cannot go live after it, and no new share link opens (`POST /api/shares` answers 409 `ACCOUNT_CHANGING` in plain
   words). The request and the cancel hold a per-account lock. Such a write takes it shared and never waits for it: it
   already holds its own row, which the request may be about to hide, so a write in the very moment of a request or a
   cancel is refused and can be tried again, and the request itself never fails for it. They
   take publications before projects, as a reader's view does; a moderation hold and a deleted comic go the other way
   round, so when Postgres ends one of two that wait for each other, the server asks again (`server/src/lib/deadlock.ts`,
   used by the request, the cancel and both hold paths). A hold that lands during a cancel keeps its comic down. The
   triggers run after the write, so the tables' own access rules answer first and nobody else learns that an account is
   leaving. The daily sweep of suspended artwork
   leaves these comics' pictures alone (`suspendedKeys` in `comic/publication/store.ts`), so Keep my account brings
   back whole comics; when it can't tell who asked to be deleted, it sweeps nothing suspended.
2. **Running work stops** (`stopStudioWorkFor`, `server/src/comic/session.ts`): on each comic of the account, every
   controller a Stop could reach is aborted: the director turns in flight, the work earlier requests started under the
   controllers they swapped out (a plan approved before the latest message keeps its own; the Stop scope lives on the
   session for this), the current one, and a Director draft. A picture already being drawn finishes and is kept (it
   was paid once it started); steps not yet started never start, so they are never charged. Idle comics are not
   touched, and the next request after Keep my account starts under a fresh controller.
3. **The plan stops renewing** when a Stripe subscription would renew (`cancelSubscriptionAtPeriodEnd`), recorded as
   `renewal_stopped` so Keep my account can resume it (`resumeSubscriptionIfLive`; a subscription whose period ran out
   meanwhile has ended, and the answer says `planEnded`). It is recorded before Stripe is asked, so a lost answer never
   leaves a kept account with a plan that ends; when Keep my account comes while Stripe is being asked, the request
   turns the renewal back on itself. A plan the person had stopped before stays stopped. The purge ends any subscription
   still live either way.
4. **The email**, unless the account was kept in the meantime.
5. **Every session ends**: `auth.admin.signOut(<caller's token>, 'global')`. `requireAuth` verifies each request with
   the auth server, so revoked sessions stop at once on every device. The app then signs out locally too.

Steps 2 to 5 never undo step 1: a failure there is logged and the request stands. Steps 3 and 4 are owed until they are
done (`renewal_due`, `notice_due`): the hourly pass below finishes them, once each, also when the call that made the
request was cut off. It takes the ones tried longest ago first, so one that keeps failing never holds up the others. The email is tried for three days; the plan's stop until the purge ends it. An
address that must not be written to, or a server without mail, settles the email without sending it.

## The purge (no timer)

`accountPurgeOnRequest` (mounted beside `lifecycleEmailOnRequest` in `server/src/index.ts`) runs a pass on real traffic
at most once an hour, after the response is handed on (never the idle probe), plus one pass at boot. Nothing calls
`/api` on a timer; a backend nobody wakes purges when it next wakes. A pass claims at most 2 due accounts
(`account_deletion_claim`: `FOR UPDATE SKIP LOCKED`, a 15-minute lease, fewest attempts first) and works each in order.
`purge_step` records how far a pass came, for whoever looks; a later pass does **every step again**, so a follow, a
comment or a late upload that arrived between two passes never stays behind or refuses the last step:

1. **Billing** (`cancelSubscriptionsForDeletedAccount`, `services/stripe.ts`): every subscription of the account that
   could still charge (the one on its plan row, and any live one on its Stripe customer) ends at once, not at the
   period end, while the account's rows still link it to Stripe. Not best effort: a Stripe or database error fails the
   pass and the account is tried again, so nothing is ever charged after the account is gone. The Stripe customer and
   its receipts stay at Stripe. A customer Stripe doesn't know has nothing to end.
2. **Storage**, bounded per pass (1,000 objects, and 200 list calls besides one for each folder): every `pub/<asset_key>/` folder of the account's
   publications, the account's lane `u/<id>/` in both art buckets (art, previews, reference and handmade photos, Image
   Studio pictures), the classic lane `<id>/` the browser writes in the public bucket (uploads and the profile photo,
   `services/db.ts` `clientUploadPath`), and the images held for a safety review, `q/<id>/` in the private bucket. A pass
   that runs out of budget gives its lease back, doesn't count as a failed try, and the next one carries on. A `pub/` folder that belongs to a Studio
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
   images goes, a report it made about someone else's comic keeps no note, no name and no fingerprint of the reporter,
   administrative `*_by` columns on coupons and prices are cleared, and what is kept by address goes (newsletter
   sign-ups, the waitlist, invitations sent to it, mail logged without an account, coupons offered to it). The older social and coupon tables point at the account **without** `ON DELETE` in production, so one
   row left behind would refuse step 5: a new table with such a key has to be named in the function, and the check at
   the end of the SQL file lists them all. The second check there lists unique indexes over a column the cascade sets to
   null: two deleted accounts must never collide on one.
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
| Reports it made about other people's comics | | kept for those comics' review, without its note, its name or its fingerprint |
| Safety check events (`comic_safety_events`: categories, decisions, hashes, no content) | | kept, without the user or the comic |
| Creators the person blocked, and blocks of the person (`comic_creator_blocks`) | | deleted with the auth user |
| Chats and boards (synced copies), memories, settings, saved keys, MCP servers, recipes, agents, saved characters, devices, notifications, likes, follows, comments | | deleted |
| Connectors | | provider tokens revoked, rows deleted |
| Sign in with Apple (`apple_login_private`: the bound Apple account, its encrypted refresh tokens) | | authorization revoked with Apple, then deleted with the auth user |
| Wallets, ledger, cost events, usage, budgets, billing prefs, payment profile | | deleted (payment records stay with Stripe) |
| Stripe subscription | stops renewing | any subscription still live ends at once (the purge's first step); the Stripe customer and its receipts stay at Stripe, detached from the account |
| Newsletter, waitlist and interest sign-ups, and invitations sent to its address | | deleted |
| Email log rows, contact messages, feedback reports and their images | | deleted |
| Coupons offered to its address · records of coupons it used | | deleted · kept without the account or the address |
| The list of addresses nobody may write to (`email_suppressions`) | | kept, so a person who said no is never written to again |
| The admin audit log (`audit_log`) | | kept: the account's id only, which names nobody once the account is gone |
| Stream Studio (`live_*`), nurseries the person owns | | deleted; R2 event clips expire by bucket lifecycle (9 days at most) |
| Ventures | paused | deleted |
| Telemetry events | | kept without the user, the network address or the browser's name (they carry no personal text) |
| The auth user, sessions, identities | sessions revoked | deleted, last |

## What a browser keeps

The app keeps a lot in the browser itself: chats, books, board data, choices on cards, study decks, drafts. Some of it has
no other copy: medicines, spending, holdings and belongings never leave the device they were added on. One list names every
store and the rule it follows, `services/deviceData/stores.ts`. `stores.test.ts` reads the app's code for every
`localStorage`, `sessionStorage`, IndexedDB and Cache name it writes, and fails when one is not on the list.

**On signing out**, a person's things are hidden from whoever comes next, and are back when they sign in again.

- Rows of several accounts share a store, each with its owner; only the owner's are read (`services/board/owner.ts`,
  `components/chat/artifacts/ownRows.ts`, `services/chatStorage.ts`, `services/library/deviceStore.ts`).
- Older stores with one plain name and no owner (study decks, packing lists, game scores, reading places, custom tool
  servers) are put away under the account and brought back for it (`services/deviceData/personal.ts`). What was made with
  nobody signed in goes along with whoever signs in next, except over something they already have. In a browser with no
  room left, what cannot be put away is lost, the smallest first, rather than left for the next person to see.
- Gone for good at every sign-out: keys, settings and model choices (the account has them), Stream Studio's copy
  (`live/accountPurge.ts`), books the account keeps, and **the cards boards saved** (`services/board/tileWipe.ts`): a
  saved card is filed under what was asked, which can be a medicine's name. Signing out in Stream Studio (`live/sync.ts`)
  clears the cards too; the rest of this list waits for the app's own tab.

**On deleting the account**, everything of that account goes from this browser (`services/deviceData/erase.ts`), and
nothing of anybody else's.

- It runs after the sign-out, so no sync can take a missing row for something the person removed. A note is written before
  the sign-out (`ds.eraseAccount.v1`: the account's id): when the page closes too soon, the next visit finishes. If the
  person is signed in again by then, it stops.
- It happens at the request, not at the purge, because a browser cannot know when the purge happens. So what had no copy in
  the account is gone even if the person chooses Keep my account; the sheet says so. The account's own things come back
  from the account.
- **What stays:** settings of the device (theme, sound, sizes), tips already seen, random device numbers, public lists and
  downloads. `KEPT` in the list gives the reason for each.
- **What it cannot reach:** the person's other browsers and devices, where the account's rows stay hidden until that
  browser is cleared; other tabs' session storage, which goes when they close; and the web view inside the iOS app when
  the app itself deletes the account.

A new store: give its rows an owner (`ownRows`) and add its name to `stores.ts`.

## Switched on by its SQL

`server/sql/account_deletion.sql` (additive, idempotent; harness test `server/sql/tests/account_deletion.test.sql`) was
applied on 2026-12-30, at the owner's request, after a rehearsal of a whole deletion on a local copy of production's
structure. On a database without it the status route answers `available: false` (a missing table is looked for again
every 5 minutes), the Settings card never appears, the gate never shows, the request route answers 503
`NOT_AVAILABLE`, and the purge pass does nothing. Apply it again after changing it: it is idempotent, and a request that
is waiting keeps its row.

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
  `user_devices`, `character_library`, `usage_limits`), all deleted by name. The copy in the browser the account was
  deleted from goes at the request ([What a browser keeps](#what-a-browser-keeps)).

## Left out, and why

- **No per-request deletion check on other routes.** Sessions are revoked at the request, so any later call needs a
  fresh sign-in, which lands on the gate; a check on every route would be an auth-path change and a hot-path query.
- **Stream Studio doesn't make people choose.** Its notice can be left unanswered; the email and the other studios' gate
  ask again.
- **The public profile page** (its table and read policy predate their SQL files) still resolves during the grace,
  with no comics on it; it goes at the purge.

## Files

`shared/accountDeletion.ts` (grace, word, status shape, date, copy) · `server/sql/account_deletion.sql` ·
`server/src/services/accountDeletion.ts` (request, cancel, status, purge, the on-request trigger, the Supabase adapters)
· `server/src/routes/accountDeletion.ts` · `server/src/comic/session.ts` (`stopStudioWorkFor`) · `shared/email/templates.ts`
(`account-deletion`) · `services/accountDeletion.ts` · `components/account/DeleteAccount.tsx` ·
`components/account/AccountDeletionGate.tsx` · `live/views/account/DeletionNotice.tsx` ·
`services/deviceData/` (`stores.ts` the list, `personal.ts` the swap at
sign-in and sign-out, `erase.ts`, `scanStores.ts` for the test). Tests sit beside each.
