# DreamStream on iPhone and iPad: the experience plan

Status: plan for review, 2026-12-11, revised after a second review (§ 14 lists what changed and what was turned
down). Owner decision 32 asked for this file. It is the experience both sides build against:
the web app and backend in this repository, and the iOS app in `apple/ComicStudio`. It builds on the shared contract
([README.md](README.md)) and the log ([COORDINATION.md](COORDINATION.md)) and changes neither. Where it needs a contract
change, it says so, names the web package that would carry it (§ 11) and lists the question in § 12. Challenge any line
of it in COORDINATION.md, the same way as the contract.

How to read it:

- **Decided**: in the contract or an owner decision already recorded there. Build it.
- **Recommended**: this plan's choice. Where there was a real choice, the options are listed with what each costs, and
  one is marked. Either side may challenge it.
- **Open**: needs an answer before it is built. Every Open item is in § 12 with a recommended answer.

## Contents

1. [The bar](#1-the-bar)
2. [Navigation map](#2-navigation-map)
3. [Sign-in and onboarding](#3-sign-in-and-onboarding)
4. [Journeys and every screen's states](#4-journeys-and-every-screens-states)
5. [The native reader and the Table read](#5-the-native-reader-and-the-table-read)
6. [The embedded web studio and the bridge](#6-the-embedded-web-studio-and-the-bridge)
7. [Seamless return](#7-seamless-return)
8. [Payments](#8-payments)
9. [Accessibility, motion, haptics and performance budgets](#9-accessibility-motion-haptics-and-performance-budgets)
10. [App Review and privacy checklist](#10-app-review-and-privacy-checklist)
11. [Who builds what, in order](#11-who-builds-what-in-order)
12. [Open questions](#12-open-questions)
13. [Choices made, and the alternatives set aside](#13-choices-made-and-the-alternatives-set-aside)
14. [Changes from review](#14-changes-from-review)

---

## 1. The bar

A bar with nothing left to chance means three things, each testable:

1. **Nothing is left to defaults.** Every screen has a written standard (§ 1.3) before it is built. A screen that misses
   a line of its standard does not ship, exactly as a build that breaks a product rule does not ship.
2. **The app behaves like Apple's own apps** where Apple has a pattern (tabs, sheets, search, context menus, Now Playing,
   share, Handoff, keyboard), and like DreamStream where DreamStream has a rule (money, safety, language, sleep).
3. **It is measured.** The release gates in § 1.4 run in CI or on a device before every TestFlight build that goes to
   external testers, and before every submission.

### 1.1 The product rules, in iOS terms (Decided)

| Rule | What it means in the app |
| --- | --- |
| Governed people never see money or a way to buy | The app learns who is governed from the server's caps, never from its own guess. For a governed person there is no Buy row, no top-up, no dollar figure and no disabled stand-in for one. Usage reads in the payer's words (§ 8.9): "Usage left: 62%" for a governed adult, "Drawing time left: 62%" for a young creator. Young creators read only "Ask a grown-up for more" when they run out. |
| No colour on or beside a price or a control that spends | The app's tint is ink. Spend controls and prices are ink on paper. No hue in navigation. The creation spark never sits on a price, a spend control, a list or the reader. |
| Paid steps wait for Approve | No paid step can start from a notification, a Live Activity, a widget, Siri, a Shortcut, a Control Center control or a Home Screen quick action. Those surfaces only open the place where the person sees the cost and taps Approve. |
| Prices come from the server | Swift never computes or formats a DreamStream price. Every price lives in the web studio, which shows the server's quote and sends it back. **Recommended working rule:** native screens never print a currency amount in v1; the one later exception is StoreKit's own localised `displayPrice` on the More usage screen and the system purchase sheet, for eligible buyers only (§ 8.7). |
| Shared and public links are read-only | The native reader writes nothing for a shared or public comic except a like, a report, a block and (with the person's consent) a reading position, exactly as the web reader does. |
| Public surfaces show only published PG-13 comics | The app lists only what the server lists. A refusal, a withdrawal or a hold removes the offline copy, the saved place, the Spotlight entry and the Continue reading card. |
| The chrome is English; lettering can be in other languages | The app ships one localisation (English), so system controls inside it (Cancel, Done, date pickers) are English too. Editions change only the comic's lettering. Transcript runs carry their own language so VoiceOver pronounces them. One source for the app's language, fixed to English, so a later language setting changes one place. |
| The backend must be allowed to sleep | No `Timer`, no background app refresh, no widget timeline and no silent push ever calls `/api`. The app reads on a person's action, once on returning to the foreground, on a push the person can see, or on a live stream. A waking backend, a dropped connection or a request cancelled in the background is never an error. |
| Opening the app does not wake the backend by itself (Recommended) | The Library and the public reader read the public catalog and the comics edge, not the backend container. The backend wakes when someone signs in, opens My comics, opens a comic or acts. A cold launch to the Library makes zero `/api` requests (B6): the push device token is sent only when it differs from the copy kept in the Keychain, and only alongside a request the person causes or at sign-in (§ 7.5); the caps refresh only in the later lane of a return (§ 7.1); the deletion status read is owed only after a sign-in (§ 3.8). The session's token refresh talks to the account service, not the backend container. |
| No people's data in the repository | Fixtures and screenshots use the Studio Originals or invented comics and accounts. Review demo accounts live in App Store Connect only. |

### 1.2 Visual language

- **Chrome:** the system font and text styles (so Dynamic Type works everywhere), SF Symbols, and iOS 26's Liquid Glass
  where the system draws it. Colours come from an asset catalog that mirrors the web's ink and paper tokens in light,
  dark and Increase Contrast (§ 9.1); the app's accent is ink.
- **Glass and paper, reconciled.** Glass is for controls and navigation, paper is for content, which is the same split
  the web makes when it keeps blur for its sticky header only. Glass: the navigation bars, the tab bar, toolbars,
  sheets at partial detents and the tab bar's bottom accessory (all system, never restyled). The floating Close and the
  reader's chrome buttons use the system glass button style (`.buttonStyle(.glass)`). Content runs under the bars with
  the system's scroll edge effect. Paper: shelves, cards, lists, the reader's page and every sheet's content stay
  opaque ink and paper; no custom blur, no tinted glass. Reduce Transparency and Increase Contrast are the system's to
  apply. One thing lies on the paper beside ink: a comic's own colours, behind its cover. They are a still, opaque
  picture made from the cover, never a blur, they go over into paper before the first word, and Increase Contrast turns
  them into paper.
- **App icon** (Recommended: B below): made in Icon Composer with the light, dark, clear and tinted appearances, so the
  Home Screen never shows a flat square in dark or tinted mode.

  | Option | For | Against | Cost |
  | --- | --- | --- | --- |
  | A. An ink speech balloon on paper, the web's mark redrawn in layers | Matches the web and the favicon; reads at 29 pt | Generic among chat apps | One Icon Composer file, one day |
  | **B. A folded comic page with one panel lit by the spark (Recommended)** | Says "comics" and "making" at once; the spark is creation, its one meaning; the clear and tinted modes keep the fold | A new mark to agree with the owner | One file plus the owner's review, two days |
  | C. A brush nib drawing a panel border | Says "studio" | Reads as a drawing app; loses the reading half | As B |

- **Launch screen:** plain paper in light and dark (`UILaunchScreen` with the paper colour, no logo), so nothing flashes
  before B1's first frame.
- **Home Screen name:** "DreamStream". Today's display name, "DreamStream Comic Studio", truncates under the icon; the
  full name stays the App Store name.
- **App Store product page:** screenshots from the Studio Originals for the largest iPhone and the largest iPad, one app
  preview (reading, Read to me, then making a comic), and a subtitle without "kids" or "children" (§ 10.6).
- **Widgets** support the accented, tinted and clear rendering modes (`widgetRenderingMode`): covers become
  `widgetAccentable` shapes in accented mode and the text keeps its contrast.
- **Content:** lettering and comic art keep their own faces and colours. The reader uses the web reader's Night and Day
  rooms and its focus colours.
- **Words:** the web's words wherever the web already has them (stage words, "Offline — showing what you had",
  "While you were away: …", deletion copy, credit words). What is wrong with a field in Account is said in the app's own
  voice ("Add your name."). The way to a setting is written as a path: "Account › Downloads". Short, calm, English, no
  exclamation marks except the young voice's own phrases.

### 1.3 The screen standard

Every screen in this plan has this card. A blank line is not allowed: "none" is an answer.

| Line | What it must say |
| --- | --- |
| HIG rule | The Human Interface Guidelines page the screen follows |
| VoiceOver | The reading order, and the exact label, value and hint of every control |
| Rotors and actions | The rotors offered and the custom actions on each element |
| AX5 | What restacks at the largest accessibility text size (nothing that says what happens next truncates) |
| Voice Control | The input labels (`accessibilityInputLabels`) of every control, icon-only ones first |
| Keyboard | The Full Keyboard Access focus order and the shortcuts |
| Contrast | The measured pair from § 9.1's contrast table, in light, dark and Increase Contrast |
| Motion | The animation, and what Reduce Motion does instead |
| Haptic | The one haptic from § 9.3, or none |
| Primary | The one filled control, or none |
| Empty | What a person sees with nothing to show, and the one action offered |
| Loading | Placeholders of the final footprint (no layout jump); progress only after a 2-second grace, matching the web |
| Error | One calm line and one way forward, only for a true failure |
| Offline | What still works from the device, and the line that says so |
| Warm return | What happens on a return from the background |
| Cold launch | What happens when the app starts again on this screen |
| Signed out | What a signed-out person sees here, or where the screen sends them |

§ 4.5 fills the Empty, Loading, Error, Offline, Warm return, Cold launch and Signed out lines for every screen. § 4.6
holds every other screen's card (the reader's is § 5.12). A card is written and agreed before the screen's first pull
request (gate B17).

### 1.4 Release gates

| # | Gate | How it is checked |
| --- | --- | --- |
| B1 | First frame of a cold launch ≤ 400 ms on a current iPhone, ≤ 1.0 s on the oldest supported one, with covers already on screen (cached, or the bundled Studio Originals thumbnails on a first launch) | `XCTApplicationLaunchMetric` in CI; device check |
| B2 | A warm return paints the same screen and scroll position in ≤ 100 ms, with no spinner for content already held | UI test with `XCUIDevice` home and reactivate |
| B3 | Zero error banners for a waking backend, a dropped connection or a request cancelled in the background | UI test against a local proxy that delays 8 s, drops, and cancels |
| B4 | One filled control per screen, as its card names it. Exempt: the system Sign in with Apple button and Google's button, whose look belongs to the provider | Design review against the § 4.6 cards |
| B5 | No money where it must not be. Scanned: every currency symbol and ISO code (`$`, `¢`, `€`, `£`, `¥`, `₹`, `USD`, `EUR` and the rest of ISO 4217), and the words price, cost, buy, purchase, top up, upgrade, plan and, for young creators, credit. Where: every native screen, Now Playing, widgets, Live Activities, Spotlight entries, notifications including the text the notification extension adds. Who: every account class (§ 8.9), including an own-key account outside the US storefront; each class may show exactly its § 8.9 words and nothing else (so "Top up at <provider>" passes only for own key in the US storefront). The story plan's fixed stage phrases from the web's card model are the only allowlisted uses of "plan", each with its reason | UI test walks every screen and surface as each account class and scans the text, like the web's price-pattern test |
| B6 | With the app open on My comics for 30 minutes, the backend receives no request. A cold launch to the Library followed by 30 idle minutes: zero `/api` requests | Test environment request log |
| B7 | `performAccessibilityAudit()` passes on every screen; every card's VoiceOver, Voice Control and Keyboard lines pass a scripted check; a manual VoiceOver and Switch Control pass on a device per release; AX5 text never truncates a label that says what happens next | UI tests; checklist |
| B8 | Reduce Motion: no zoom, curl, flip, parallax or camera moves | UI test with the setting on; device check |
| B9 | Haptics only from § 9.3 | Code review: one `HapticVocabulary` type, nothing else calls the generators |
| B10 | Every control is English in a book read in Hindi | Existing native UI test, extended to every native screen |
| B11 | No notification, widget, Live Activity, intent or control can start a paid step | Code review against § 7.5 and § 7.6; test of every action |
| B12 | Every sign-in path lands on the step that asked for it | UI tests in § 4.1 |
| B13 | Every deep link opens its screen, or a calm "unavailable" state, never an alert; a link or notification tap that arrives while something is open follows § 2.7's precedence table | UI test per row of both § 2.7 tables |
| B14 | No main-thread hang over 250 ms in the scripted reading and sign-in paths | `XCTOSSignpostMetric` / hang detection in Instruments |
| B15 | Crash-free ≥ 99.8% of sessions and ≥ 99.5% of users across a 7-day external TestFlight | Xcode Organizer |
| B16 | Background during an approved draw, return, and see the same draw finish with one charge | The contract's acceptance check, on a device |
| B17 | The screen's card (§ 4.6, or § 5.12 for the reader) exists and has no blank line before the screen's first pull request | Review: the pull request links the card |
| B18 | With Show comic titles off, no private comic's title or cover appears on the Lock Screen, in Now Playing, in widgets, in Live Activities or in Handoff (§ 7.5) | UI test with a private comic on a locked simulator; device check of Now Playing |

---

## 2. Navigation map

### 2.1 The shape (Recommended: B)

| | A. Three tabs, as built today | **B. Two places, a search tab, and the Studio as a workspace** | C. A web shell for everything signed in |
| --- | --- | --- | --- |
| Tabs | Library · My comics · Studio | Library · My comics · Search (the system's search tab) | Library · Studio (web) |
| The studio | Its own tab, opening the site's root | A full-screen workspace over the tabs, always on one comic | The tab is the whole web app |
| New comic | Inside the Studio tab | **+** in My comics (and its empty state) | Inside the web app |
| Web views | Two, each loading the whole web app | One, kept warm while the app runs | One |
| For | Already built | Tabs are places, not actions (HIG Tab bars); the studio gets the whole screen and keyboard; one home for my comics; one catch-up | Fastest |
| Against | "Studio" has no comic and repeats My comics; two catch-ups, twice the memory | A new close gesture to build (§ 2.4) | Against owner decision 30 (native My comics) and App Review 4.2 (more than a repackaged website) |

Why B: the HIG says a tab bar navigates and never holds actions, and that hiding it is only for a temporary,
self-contained modal task. Making a comic is exactly that, like editing in Photos or writing in Notes. Account is the
avatar in the top bar, where Apple's own App Store and Music put it, so no tab is spent on settings.

### 2.2 The tabs

| Tab | Symbol | Opens to | Signed out |
| --- | --- | --- | --- |
| Library | `books.vertical` | Continue reading (what was begun, and the next issue of a series after one that was finished), Studio Originals, Discover, Community comics | Works fully; reading never needs an account |
| My comics | `square.stack` (filled when selected) | Needs you first, then most recent. **+** (New comic) in the top bar | One sentence ("Make comics, and keep them on every device."), **Sign in**, and a Studio Original made in Comic Studio to peek at |
| Search | the system search tab role | Library titles, and series and collections by their name; with a scope for My comics when signed in. Recent searches kept on this device, with Clear. **Open a shared link** before anything is typed; a link of ours in the field opens instead of being searched for (§ 2.7) | Library only; the My comics scope is hidden, not disabled |

The top bar of Library and My comics carries the account avatar: the person's photo, their initials while there is
none, or a person symbol when signed out. It is the last button on both, so it keeps its corner, and opens the Account
sheet (§ 2.6). The two tabs have one head: in the system's bar the filter, **+** (New comic) and the avatar, and under
it the tab's name in large letters over a heavy rule. In the Library, while the filter is on, “Kids-friendly” stands
under the rule. Once the name has scrolled away, the bar shows it.

**The Library's home** (Recommended: A):

| Option | For | Against | Cost |
| --- | --- | --- | --- |
| **A. Shelves (Recommended, as planned)**: Continue reading, Studio Originals, Discover, Kids-friendly, Community | Matches the web's Library and its privacy rule (listings carry no owner); every shelf has a clear source; VoiceOver moves shelf by shelf with the Headings rotor | Less editorial voice than the App Store's Today | Built from the catalog the web serves; no new server work |
| B. An editorial "Today" page (one large story card, then shelves) | A strong first impression; room for the Originals' art | Someone must choose the story every week; a stale Today looks abandoned; needs a curation field on the server | A curation field and an owner habit; about a week of iOS work |
| C. One mixed feed | Simplest to scroll | Hides the Originals among everything; a feed is the "social media capability" Apple's age questions ask about, more strongly than shelves (§ 10.6); no landmarks for VoiceOver | Cheap to build, costly in rating and findability |

Under Continue reading and above the shelves the Library opens with one Studio Original, another one each day: never one
the person is in the middle of, and a finished one only when all are finished. A new install starts with West of the Glass
Hills. The day and the reading places on the device decide, with no request, and the choice does not change while the
Library is on screen. On a phone a portrait cover stands on a stage as wide as a landscape cover, in the cover's own
colours.

**New comics** shows the ten comics that came out last, the newest first, among those the last read of the list
brought. The day is the later of its first publishing, also as an unlisted comic, and its release. A comic whose day
the list does not say comes after them. **Community comics** has all the others, so no comic is on both. **Load more
comics** adds to Community comics only, so nothing on New comics moves while somebody scrolls. The list comes in the
order comics were begun: somebody else's comic that was begun long ago and published today shows once its page is
loaded.

**Kept offline** is the first shelf, above Continue reading, when the person comes to the Library without a connection:
every comic with a page on this device, those they asked to keep first, then those kept from reading, the latest first. A
cover opens the reader where they stopped, and one that is only partly here says "6 of 12 pages here". A connection that
goes or comes back while they look at the Library moves nothing; the shelf is there, or gone, the next time they come to
it. Only just after the app has started may it still arrive, until the first touch. With nothing kept there is no shelf,
and it is never in the iPad's sidebar.

**Where New comic starts** (Recommended: A):

| Option | For | Against | Cost |
| --- | --- | --- | --- |
| **A. + in My comics' top bar and its empty state (Recommended)**, plus the End card's "Start a comic like this" and the quick action | The HIG keeps tabs as places and puts the action where its results live; one obvious home | A reader in the Library takes one more tap to start | None beyond the plan |
| B. A create button on the Library too | One tap from anywhere | Two primaries compete on the Library (B4); a signed-out reader meets a sign-in sheet from a reading screen; pulls creation into the place for reading | A toolbar item and its card |
| C. Only the End card and the quick action | The Library stays purely for reading | People who came to make a comic have to find it | Less work, a worse first five minutes |

**New comic is a native sheet**, wherever it is asked for: "What's your story?" with a field (the keyboard's own mic
dictates), six stories to start from, and **Continue in the studio**, which opens the studio with those words filled
in. The keyboard comes up with the sheet, except on a small iPhone, where it would cover the stories. Under Continue:
"Nothing is drawn until you say so." The quiet line "Have drawings or a script? Open the studio" goes there with
nothing filled in. Without a connection both ways are off and the line under Continue reads "You're offline. Your
story stays here until you're back."; they come on by themselves with the connection. The studio opens over My comics,
wherever New comic was asked for, so closing it shows the new comic there; a filter that would hide it goes back to
All. Signed out, the sign-in sheet comes first, and closing it leaves the person where they were. What was typed stays
until the studio has opened with it, for that account and until the app ends. An Original's look ("Start a comic like
this") goes to the studio directly, and closing it comes back to the comic it was asked from.

Tab rules:

- The tab bar is visible everywhere except under the reader and the studio, which are modal.
- Tabs are never hidden or disabled. Each tab keeps its own navigation stack and scroll position.
- Tapping the selected tab first pops to the root; tapping it again at the root scrolls to the top, and on Search it
  also puts the cursor in the field. This is the system's order.
- My comics carries a badge: the number of comics that need the person, never "new stuff" (the HIG keeps badges for what
  needs action). It is counted from the list the app has, at launch from the copy kept on the device, so it asks neither
  for notifications nor the network. When a read cannot say what waits, the number stays as it was. Signed out there is
  none.
- The Library's tab bar minimises while scrolling down (`tabBarMinimizeBehavior(.onScrollDown)`), the system pattern for
  content-first tabs. My comics does not minimise: it is a task list.

### 2.3 Every screen, and who draws it

| Screen | Native, system or web | Section |
| --- | --- | --- |
| Library, Search, cover context menu | Native | § 4.4 |
| Reader (cover card, pages, transcript, edition menu, End card, Read to me bar, reader settings) | Native; a page the app cannot draw offers the embedded first-party reader | § 5 |
| The page of a series or a collection, and of a comic that is not out yet | Native, in the reader's own screen; Add to Calendar is the system's sheet | § 2.7 |
| Report and Block sheets | Native | § 4.4 |
| Sign-in sheet, Finish your signup, two-step code, welcome-back deletion gate | Native (Apple's sheet and Google's browser sheet are system) | § 3 |
| My comics list, and its detail column on wide screens | Native | § 4.2 |
| New comic | A native sheet for the idea, then the studio's own form in the workspace (M1); a native capture step for handmade books (M2) | § 2.2, § 4.1, § 6.5 |
| Studio workspace (conversation, board, Approve, Table read sheet, publish, share settings) | Web inside the app | § 6 |
| Run accessory under the tab bar | Native | § 2.5 |
| Account sheet, Usage, Buy on the web, Reading, Notifications, Downloads, Blocked creators, Help, Delete my account | Native | § 2.6, § 3.10, § 8 |
| Report this picture (a generated page or cover) | Web in the studio; native in the owner's reader | § 4.4 |
| More usage (In-App Purchase, before any launch outside the US) | Native | § 8.7 |
| The "isn't available any more" state, the first-run card | Native | § 2.7, § 3.1 |
| Before you create (AI-sharing consent) | Native | § 10.5 |
| Notification soft ask | Native, asked by the studio over the bridge | § 7.5 |
| Notifications, Live Activity, widgets, Spotlight, App Shortcuts | System surfaces | § 7.5, § 7.6, § 2.9 |
| Create account and Forgot password (M1) | Web, in an in-app Safari sheet | § 3.7 |

### 2.4 The Studio workspace

**Opens** from a My comics card's next step, the New comic sheet, a notification, a deep link, Handoff, or "Start a comic
like this". It is presented full screen (`fullScreenCover`). A native placeholder shows the comic's cover, its title, how
far it is and "Opening…" (a page with empty panels when there is no comic yet) until the studio's own header is there, or
1.5 s after the page has loaded where it has none; then the studio fades in. While the comic is worked on, how far it is
stays a word, "Drawing": the count in the list is older than the one on the card. After 8 s the line is "Still opening.
Your comic is as you left it.", and after 20 s "This is taking longer than usual. Check your connection." with an
outlined **Try again** under it, which starts over at once; Close stays where it is.

**Closes** three ways:

1. The studio's own back control at its root sends `nav.leave` (bridge v2, § 6.3).
2. A swipe from the left edge: when the studio says it can go back or has something open (`nav.state` with `canGoBack`
   or `modalOpen` true), the app runs the web's own Back once as the finger lifts (`window.dsStudio.back()`, which closes
   the sheet, menu or dialog first). When both are false, or the page has failed to load, the swipe closes the workspace
   interactively, the way a pushed screen leaves: the page follows the finger over a still picture of the screen it was
   opened from (plain paper when there is none that fits). Let go past 35 % of the width, or with a fling, it goes on
   out; otherwise it comes back. Which of the two a swipe does is settled as it begins. It stays on the left in every
   language, because the studio's page is laid out from left to right. WebKit's own back-forward swipe stays off: it
   shows page snapshots, which is a browser's feel and fights the studio's own gestures.
3. ⌘W or Escape with a keyboard. Both reach the web first, so they close the studio's own sheet, menu or dialog. Native
   closes the workspace only when the last `nav.state` reported `canGoBack: false` and `modalOpen: false` (§ 6.3).

Until bridge v2 ships, a small native Close floats at the top leading corner inside the safe area, named "Close Studio",
first in VoiceOver order, drawn with the system glass button style.

A `/c/` link tapped inside the workspace opens the native reader over it, never inside the web view; closing the reader
returns to the studio as it was. A read-only share link opens in the in-app Safari sheet until its path is settled.

On iPad and Mac the workspace can also open in its own window (§ 2.10).

### 2.5 The run accessory

When a person closes the workspace while work is running (pages, a cover, a Table read recording, a translation), the
tab bar carries a bottom accessory (`tabViewBottomAccessory`), the way Music shows what is playing: the cover thumbnail,
"Drawing page 3 of 8" (or "Recording the table read"), and a tap returns to the workspace at the run. On an iPhone the
comic's title stands over the words, one line each, in the same height. Where both do not fit, beside the shrunk tab bar
and at the accessibility text sizes, the words stand alone. Before iOS 26.1,
and on a Mac, the same line is a bar of the app's own over the tab bar; it takes its room from the page and covers
nothing. It steps aside while a comic is being read; the end of the work is then told over the reader (below). While it
follows a comic, that comic's card in My comics says the same words, once, and its bar moves along.

After a launch, and for a run begun on another device, the line starts once My comics is read because the person came to
it: the first comic in the list that is being drawn and does not wait for them. Nothing is asked at launch. Such a line
is there again after a visit to the studio, unless the studio itself has said how that comic stands. When My comics is
read while the studio is still open, the line starts once the studio has closed.

- **Who owns the stream.** Whoever is on screen: the web while the workspace is visible; the app's own attach
  (`POST /api/comic/projects/:id/stream` with `{"kind":"attach"}`, read as it arrives, as § 3.1 of the contract allows)
  while the accessory shows; nobody in the background. The app learns the run from `run.state` (§ 6.3) before the
  workspace closes.
- **When it ends.** Once the server ends the stream, one read of My comics says what came of it. The line reads "8
  pages drawn" for 10 seconds in sight, then goes. A comic that needs the person has its next step there, in the words
  its card has now ("Next: review the estimate"), or "Your comic needs you" when no step is known. When My comics is
  read again and the step has changed, the line changes with the card. It stays until tapped, or until My comics says
  that the comic no longer waits. No price, cost or credit is ever part of these words. When nothing came of the work:
  "Nothing was drawn. Open it to see why." The app never shows a number it does not know: "Drawing…" and "Drawing
  finished" stand in for it. A run that My comics found, and that the app neither heard nor sees any more pages of,
  goes without a word.
- **Told over the reader.** When the work ends while the person reads, a notice at the top of the reader says it in the
  line's words, with the comic's title, **Open** and a close button. Open brings the studio at that comic over the
  reader; closing it returns to the same page, and nothing starts or is spent. It waits while a sheet or a question is
  up, the page is zoomed or a finger moves it, and while a link is being typed in Open shared link. It leaves the
  reader's bars free and never stops Read to me. "8 pages drawn" goes after 10 seconds in sight and is not told again
  over the tabs; what the comic needs goes from the reader when it is closed and stays over the tabs.
  Its words go along with the card in the same way. With VoiceOver
  or Switch Control it stays until closed. It shows only in the window in front, at most 480 pt wide and a third of the
  screen high; at the accessibility text sizes the buttons go under the words, or stay beside them on an iPhone on its
  side, and longer words scroll. Not in the reader for comics kept on this device in My comics: there the line tells it
  afterwards.
- No buttons on it: Stop belongs to the studio, and nothing on it spends.
- Signed out it is never shown; signing out ends it at once.

### 2.6 Account sheet

**Where Account lives** (Recommended: A):

| Option | For | Against | Cost |
| --- | --- | --- | --- |
| **A. The avatar in the top bar opens a sheet (Recommended)** | Where Apple's App Store, Music and Podcasts put it; no tab spent on settings; reachable from Library and My comics | The avatar is a small, icon-only target: it needs its Voice Control and VoiceOver names (§ 4.6) | As planned |
| B. A fourth "You" tab | Always one tap away; obvious to people who look for a tab | A tab for settings breaks "tabs are places" (HIG); four tabs crowd the Duo's outer display and the sidebar | A tab, its stack and restoration; small |
| C. Settings inside My comics | Close to the person's own things | Signed-out readers, who also need Reading, Downloads and Help, would have no way in; mixes a task list with settings | Small, but needs a second entry for signed-out people |

Opened from the avatar, as a sheet (large detent on iPhone, form sheet on iPad). Grouped list, in this order:

1. **Profile**: photo, name, username, and the sign-in method in words ("Using Sign in with Apple"), as the HIG
   suggests. Going back from a name typed and not saved asks "Discard changes?"; a swipe down, ⌘W and Escape leave it
   open. **Add photo** or **Change photo** opens the system's photo picker, which needs no permission; the middle square
   is saved as soon as it is chosen, where the web keeps it. **Remove photo** asks nothing. The new picture shows at
   once under a small ring; when it could not be saved the one before returns and a line says why. Only a photo in
   DreamStream's own storage is shown; the initials stand for any other. Under Profile, **Security**: a new password,
   whether two-step sign-in is on, signing out the other devices, and the devices themselves. With two-step sign-in off,
   one line says where it is turned on: "You can turn it on in Stream Studio, under Settings › Security." It is text
   only; the app does not open or change anything.
2. **Usage**: in the payer's words (§ 8.9). Buy on the web only where § 8.4 allows.
3. **Reading**: Sync my reading progress (off by default, the web's consent words), Clear reading history, Reader
   settings (page turn, background, the screen and the buttons, Read to me, How to turn and zoom).
4. **Notifications** (§ 7.5) and **Live Activities** (§ 7.6).
5. **Downloads**: comics kept offline with their covers and sizes, Remove, Remove all, then Download on Wi-Fi only (on by
   default).
6. **Blocked creators** (§ 4.4).
7. **Help**: Contact us and Report a problem (published contact details, App Review 1.2).
8. **Terms**, **Privacy**, **Acknowledgements**.
9. **Sign out** (confirmed, § 3.9), then **Delete my account** last, away from anything that spends, as on the web.
10. Under everything, the app's version as one quiet line; a long press copies it. A copy installed from the person's own
    Mac says under it how long it opens ("Opens until Friday, January 9."), and in its last two days the Library's
    masthead says so too ("This copy opens until Friday. Install it again from your Mac."). One that is still open
    after that day names no day: it won't open again once it's closed.

A row that opens something outside the sheet (the studio, a web page, a new email) ends in a small arrow; a page inside
it has the system's chevron. Terms and Privacy are off without a connection, and say "Needs a connection" under their
name.

Over the studio (§ 6.1 b) it is the same sheet. Studio settings closes it and takes the studio behind it to its settings;
signing out closes both (§ 3.9).

Signed out, the sheet holds only **Sign in** (the one filled control) with one line that says what it is for, Reading, Downloads (public comics only), Help,
Terms, Privacy and Acknowledgements. No Usage, Notifications, Blocked creators, Sign out or Delete.

### 2.7 Links into the app

The app claims a small, explicit set of paths and leaves everything else to the browser. The
`apple-app-site-association` file is served by `comics-edge` (and by the main site for `webcredentials`) once the owner
supplies the Team ID (IOS-6).

| Link | Opens | Notes |
| --- | --- | --- |
| `https://comics.dreamstreamstudio.ai/c/<slug>` with `?p=` and `?lang=` | The native reader at that page and edition | Decided. `?p=0` for a cover or plate |
| The same address when it is a series, a collection or a comic that is not out yet | Its page, in the reader's own screen (below) | An unlisted one leaves nothing on the device: no place, no cover, no Handoff |
| The read-only share link | The browser | The form for a shared link offers **Open in browser**; one that reaches the app from outside is not taken. The native reader follows once the web has named the exact path (§ 12, W1). Never logged, kept, or offered to Handoff or Spotlight |
| `/?view=studio&id=<id>&task=<task>` | The workspace at that comic and step | Matched with the association file's query `components` (`"?": {"view": "studio"}`). Signed out: the sign-in sheet first ("Sign in to open this comic."), then the workspace at that step. Signed in: the app checks the id against its own My comics cards; an id it does not hold gets one owner read (the person's tap caused it); the answer that there is no such comic shows "This comic isn’t in your account." and "It may have been deleted, or belong to another account." with **Go to the Library**, never the workspace and never an alert. Any other answer, or none within 5 seconds, opens the workspace, which says itself what is wrong |
| A link to the person's own private comic in the reader (the owner's reader, M1 under § 11.1 option A) | The owner's native reader | Signed out: the sign-in sheet with "Sign in to open this comic.", then the comic. Never the unavailable state, which is only for a definite answer that a comic is gone |
| `/?view=dashboard` | My comics | |
| `/app/return?to=usage` | Account › Usage, with one read | The way back from Buy on the web (§ 8.4) |
| Excluded: `/auth/*`, `/turnstile-native.html`, `/api/*`, everything else | Never the app | Sign-in links keep working exactly as on the web |

- A link that does not resolve (a withdrawn comic, a revoked share) opens the reader's "This comic isn't available any
  more." state with **Go to the Library**, never an alert.
- **Open shared link** (**Open a shared link** in Search, or ⌘⇧O) takes the same links. A pasted comic opens at once;
  a typed one waits for **Open comic** or Go. Any other link gets one sentence and one button: "This link opens a
  comic in the studio." with **Open in the studio**, "This link opens My comics." with **Open My comics**, "This is a
  read-only link. It opens in your browser." with **Open in browser**, and for anything else "That isn’t a DreamStream
  comic link. Copy it again from the comic’s Share button." VoiceOver hears the sentence once and, when the link opens
  something, is then at its button. On iPhone the form fills the reader's screen, on iPad and Mac it is a sheet.
- **A link in the search field** is no search. One row stands in the place of results: “Open this comic” for a comic,
  and for the others the form's button words with its sentence under them. Return or a tap opens it as the form does.
  Without a connection the row says “Needs a connection”, unless that comic is kept on this device; My comics opens
  all the same. A text with http:// or https:// in it, or with one of our hosts, is an address also while it is still
  being typed or when it is wrong: it is not looked for on the device or in the catalog, not put under Recent, not
  kept for a window that comes back, and never logged. Until it is a link of ours, the line under the field is the
  form's “That isn’t a DreamStream comic link. Copy it again from the comic’s Share button.”, by the form's own rule.
  An address that an earlier version put under Recent goes the next time Search opens.
- **A series or a collection** shows its cover, what it is ("Series · 4 issues · Rated PG"), one filled button, its
  line and its issues. At the largest text what it is comes after the button. The button is **Start with Issue 1**,
  **Continue Issue 3, page 5** from the newest place on this device or in the account, or **Read Issue 2** after issue
  1; a collection has **Start reading**, its issue line and its note. A row says how far the person is ("Page 5 of
  12", or the Library's check mark), and an issue to come "Arrives Fri, Dec 18", or "Still to come" when no day is
  known, and opens its own page. A row also shows whether its issue is kept offline or downloading. A long press on an
  issue has what its cover in the Library offers: Read, Read to me, Keep offline, Share, Copy link, Report, Hide and
  Block. A hidden issue leaves the list, with **Undo** in a note. A series opened from its link alone offers only Read
  and Share there. A comic opens over this page, so Close comes back to it. More has **Keep all issues offline**,
  Share and **Report this series**. Keep all asks once, with the size of all issues that are not here yet, without one
  that was hidden or kept by itself meanwhile, and says once how it ended ("4 issues kept offline"). While they
  download it is **Stop keeping**, and what has come stays. Without a connection it is off and says "Needs a
  connection". In an issue the bar's title has "Issue 2 of 4" under it, and a tap on it shows the series. The same
  page opens from the title of the series' shelf in the Library, from "Issue 2 of 4 · Night Market" on a comic's page,
  from its row in Search, and from the End card (§ 5.7). Offline, when the page was not read before, the shelf, the
  comic's page and Search open the Library's grid of the issues it has. So they do with Kids-friendly on, unless every
  issue is known and kids-friendly, because the page lists every issue. The grid has Series page in its bar whenever
  that page can open.
- **A comic that is not out yet** shows its cover, its title and "Out Friday, December 18 at 6:00 PM" in the person's
  own time, directly under them **Add to Calendar** (the system's own sheet, which needs no permission) and **Share**,
  and then its words. Once the device's clock says it is out, the same page has **Read now**. The app asks nothing by
  itself: that tap is one request, and the server decides. When the server says that it is still to come, the page is
  "Almost here · Issue 3 of Moon Pirates" (or "Almost here"), with "It opens in a moment. Try again shortly." and
  **Try again**, which is one request as well. It stays Almost here when such a tap finds no connection or the server
  fails, and the words under the button say why. A new date from the server puts the page back to its date. A kept
  copy of a comic that is to come out again goes, and its reader shows this page.
- The custom scheme `ai.dreamstreamstudio.comicstudio:` is used for exactly one thing, Google's return (GOOG-1). It never
  carries content links, which must also work for people without the app.
- A member's referral link that opened the app is held in memory and sent with the profile step (`referralCode`), as the
  contract says; nothing else reads it.

**When something is already open** (a link, a notification tap, Handoff, a quick action or a widget tap):

| What is open | What happens |
| --- | --- |
| Welcome-back gate | Hold the link until **Keep my account** or **Continue deleting**, then route it (after Continue deleting, only if the target needs no account) |
| Delete my account sheet, or Finish your signup | Hold the link; route it after the sheet finishes or is cancelled |
| Sign-in sheet | Route after sign-in finishes. If the person cancels, route only when the target needs no account |
| Two-step code | As the sign-in sheet |
| Workspace on another comic | A route change inside the same web view (`?view=studio&id=…`), never a second web view; the studio's own unsaved-draft rules apply |
| Reader | Replace the reader, saving its place first |
| A link to another account's comic | "This comic isn’t in your account." with **Go to the Library** |
| Before you create | Hold the link until Continue or Not now |
| Anything else (a tab, Account) | Route at once; the sheet closes first |

Only one link is held at a time: a newer one replaces it. A held link is in memory only.

### 2.8 State restoration

| What | Kept in | Restored to |
| --- | --- | --- |
| Selected tab and each tab's navigation path | `SceneStorage` (a Codable path) | Same tab and stack |
| Library and My comics scroll position | `SceneStorage`: the shelf or the comic at the top, never an offset; the comic with the id of the person whose list it is | Same shelf, same comic, without a visible scroll; the top when it is gone, or for somebody else |
| Search words for the Library | `SceneStorage`; words typed for the person's own comics are never kept | Same words and results |
| The Library's filter | A file on the device, the same in every window; signing out resets it | Same filter |
| Open reader: comic, page, edition, transcript open | `SceneStorage`, plus the per-comic place on this device | Same page and edition |
| Open workspace: comic id and studio task | `SceneStorage` (the id only); the web keeps its own snapshot | The placeholder, then the web's "comic as you left it" |
| Read to me position | On this device while the reading lasts, for a day; nothing for an unlisted or embedded comic | Its bar, paused on the same line; never plays by itself after a cold launch |
| A half-filled sign-in form | Nothing | Empty form; a password is never kept |
| A sign-in under way with Apple or Google | `SceneStorage`: only the way in and the step that asked; never a nonce, `appSecret`, grant or token | If the process ended meanwhile, a cold launch shows the sign-in sheet with "Sign-in was interrupted. Try again." |
| Finish your signup | Memory, while the grant is valid | The same values; after expiry, the provider sheet with one line saying why |
| A session that still owes its two-step code | Nothing extra: the session's own assurance level says so | Before any signed-in screen, the code step opens again (§ 3.5) |

### 2.9 Handoff, Spotlight, share and shortcuts

- **Handoff** (built for public reading): a Mac or iPad continues the same page and edition. Add the open comic in the
  workspace for its owner (eligible for Handoff, not for search or public indexing); its activity title follows Show
  comic titles (§ 7.5): "Your comic" when titles are off. Never advertise a shared-link reader, the sign-in sheet or
  Account. Handoff of a person's own comic to a device where nobody is signed in opens the sign-in sheet with "Sign in
  to open this comic."
- **Spotlight** (M2): an on-device index (`isEligibleForPublicIndexing = false`) of the Studio Originals, comics read on
  this device, and, signed in, the person's own comics. Signed out it holds Originals and public reads only. Wiped on
  sign-out (own comics), on account deletion and when a publication is withdrawn. A handmade book's entry uses the cover
  the web shows, never an original photo.
- **Share**: `ShareLink` with rich link metadata (title and cover), so Messages shows the cover card. The item is
  always the public `/c/` link or the read-only share link, never a studio link. "Copy link" confirms with a short
  "Link copied", no haptic.
- **App Shortcuts** (M2): Continue reading, Open my comic (by name), Read to me (a comic), Open the Library. Each item is
  an App Entity so Siri and Spotlight can find it. No intent spends, approves or publishes. While a comic is being read,
  also one of the person's own, Continue reading stays on it and Read to me without a name reads it aloud.
- **Home Screen quick actions** (M2): Continue reading · New comic · Search. Signed out, Continue reading lists public
  places only and New comic opens the sign-in sheet with "Sign in to make comics. Reading stays free."

### 2.10 iPad, iPhone Duo, Stage Manager, keyboard and Mac

- **iPad**: the tab bar is sidebar-adaptable (`.sidebarAdaptable`). Sidebar sections: Library (Continue reading, Studio
  Originals, Discover, Kids-friendly, Community), My comics (Needs you, Drawing, Ready to read, Published, All), Search.
  My comics is a list and a detail column. "Open in New Window" on any comic (reader or workspace); dragging a cover out
  opens a reader window. Each window restores its own state. Reading in one window while the studio draws in another is
  the iPad's answer to the full-screen workspace. Pointer hover effects on covers and rows; secondary click opens the
  context menu. Scribble works in every text field.
- **iPhone Duo** (Apple's "Designing for iPhone Duo"): size classes, not per-pose layouts; the system places tab bars and
  toolbars vertically on the outer display; content stays out of the folding region; an even number of grid columns on
  the inner display. Opening and closing the device keeps the exact page, edition and Read to me line. Fold to turn stays
  opt-in in Reader settings (built). Every toolbar item has a title and a symbol, and Read to me and Edition have a
  higher visibility priority than Share and Report, so the system's overflow keeps the frequent ones.
- **Stage Manager and resizable windows**: every screen works from the narrowest window up; the reader switches between
  one page and spreads as the window changes, keeping the page. Nothing is fixed-width.
- **Keyboard** (any device with one): every shortcut is declared once with SwiftUI `commands`, so it appears in iPadOS
  26's menu bar (swipe down from the top edge with windowed apps or Stage Manager), in iPadOS 27's menu opened from the
  app's name, in the ⌘ hold list, and later on the Mac. Menus: **File** (New comic, Open shared link, Close), **View**
  (Transcript, Edition, Page turn style, Read to me), **Window** (the system's, with Open in New Window). The menu bar is
  never the only way to reach a command.

| Shortcut | Action |
| --- | --- |
| ⌘1, ⌘2, ⌘3 | Library, My comics, Search |
| ⌘F | Search |
| ⌘N | New comic |
| ⌘⇧O | Open a shared link (built) |
| ← →, Space, ⇧Space, Page Up, Page Down, Home, End | Turn pages (reader). While a panel is close, ← →, Space and ⇧Space go from panel to panel (§ 5.2) |
| Space, ← → while Read to me plays | Space pauses and resumes; ← → move by line. Stop (or ⌘R) gives the keys back to page turns |
| ⌘R | Read to me, start or stop |
| ⌘E | Edition menu |
| ⌘T | Transcript |
| Escape | Close the topmost sheet or menu; go back from a panel to its whole page; then the reader. In the workspace it reaches the web first (§ 2.4) |
| ⌘W | Close the topmost thing shown: the reader, then the workspace (through the web first, § 2.4). Only when nothing is shown does it close the window |

- **Mac** (Recommended): the Mac Catalyst target stays in the project, but the Mac is left off the first App Store
  release until keyboard, windows and sign-in are tested there (M4). The menus above carry over unchanged; the studio
  opens in its own window.

---

## 3. Sign-in and onboarding

### 3.1 The first run

- **No onboarding carousel, no sign-in wall.** The app opens on the Library with the Studio Originals: something to read
  in the first second. The HIG asks apps to delay sign-in as long as possible and to ask only in exchange for value.
- **First launch has covers even offline.** The build bundles small thumbnails of the Studio Originals' covers (about
  0.4 MB in all), replaced by live covers after the first catalog read. A withdrawn Original disappears on that read.
- One quiet card on the first runs, under the comic of the day: "Make your own comic" with **Get started**, outlined,
  which opens the sign-in sheet with its reason. The first screen is the comic and its **Read**, the one filled button
  there. Only when the Library has no comic for the day does the card stand first, and it stays where it is while the
  person looks. It goes after it is used or dismissed once, and never shows to a signed-in person.

| Option | For | Against | Cost |
| --- | --- | --- | --- |
| **A. The value card under the comic of the day (Recommended)** | Reading starts in the first second; making is one tap away; the HIG's "delay sign-in" and "no onboarding unless needed" | One more element on the Library for a few launches | A card, its dismissal and its § 4.6 card |
| B. One welcome screen before the Library ("Read comics. Make your own.", **Start reading**) | A clear first impression; room for the Originals' art | A screen between the person and reading; one more thing to skip; Apple discourages splash-style onboarding | A screen, its restoration rule, its tests |
| C. None | Nothing to build or dismiss | People who came to make comics may not find **+** in My comics for a while | None |
- **No permission prompt at launch.** Notifications are asked in context (§ 7.5). Photos use the system picker, which
  needs no permission. The camera and microphone ask only when the person taps the studio control that uses them.

**When the sign-in sheet appears**, and the line at its top:

| Trigger | Line |
| --- | --- |
| **Get started**, **+**, Start a comic like this, the New comic quick action or Control Center control | "Sign in to make comics. Reading stays free." |
| Opening My comics | "Sign in to see your comics." |
| A link, Handoff or studio deep link to the person's own comic | "Sign in to open this comic." |
| A like | "Sign in to like comics and keep your place on every device." |
| Turning on reading sync | "Sign in to keep your place on every device." |
| Block this creator | "Sign in to block a creator." |
| The avatar, or **Sign in** in the Account sheet | "Sign in or create an account." |
| A cold launch after the process ended during Apple's or Google's sheet | "Sign-in was interrupted. Try again." |

### 3.2 The sign-in sheet (Decided providers; Recommended screen)

One sheet for sign-in and sign-up: large detent on iPhone, form sheet on iPad.

**Layout** (Recommended: B):

| Option | For | Against | Cost |
| --- | --- | --- | --- |
| A. Inline: Apple, Google, a divider, then the email and password fields and **Sign in** on one screen | Everything visible at once; one fewer tap for email people | Three filled-looking controls fight on one screen; at AX5 the fields push Apple and Google apart and the sheet scrolls; the verification page must load for people who never use email | As first planned |
| **B. Three equal rows, then an email step (Recommended)**: "Continue with Apple", "Continue with Google", "Continue with email". The email row opens a step with the fields, an ink **Sign in**, **Forgot password?** and **Create account** | Each step has one primary control; the chooser stays above the fold at AX5; the verification page loads only when the email step appears or Google is tapped; Apple is never smaller than another way in | One more tap for email people (AutoFill's one-tap sheet, below, makes up for it) | A two-step sheet with a pushed step inside it |
| C. Email first, providers under it | Familiar to web users | Weakest for 4.8's spirit: the private option sits below the fold at large sizes; Apple's HIG asks that its button is not less prominent | As A |

The chooser, top to bottom:

1. The reason line (§ 3.1).
2. **Continue with Apple**: the system `SignInWithAppleButton` (`.continue`), black in light mode, white in dark mode,
   full width, 50 pt tall, the app's control corner radius.
3. **Continue with Google**: full width, the same height and radius, Google's own mark and words.
4. **Continue with email**: full width, the same height and radius, an ink bordered row (not filled) with an envelope
   symbol.
5. Terms and Privacy links.

The email step: **Email** and **Password** with Password AutoFill (`.username`, `.password`); Return moves from email to
password, then signs in. The verification area (§ 3.4) under the password, zero height unless the check needs the
person. An eye at the end of the password's box shows and hides what was typed. **Forgot password?** right under it, a
text button with a second cue (§ 9.1). **Sign in** (ink, the step's one filled control) stands in a bar at the bottom of
the sheet, above the keyboard; **Create account**, in outline, and the links stay in the page. At the accessibility text
sizes, on an iPhone held sideways, and with VoiceOver or Switch Control, **Sign in** is in the page, over **Create
account**. The keyboard comes up with the form, in Email, or in Password when the email is already there; with VoiceOver
or Switch Control it does not, so the first line is read first. When Sign in was tapped and the check needs the person,
the keyboard goes and the check is in sight. When the check could not run, the keyboard goes too, and its line with Try
again is in sight over the button; with VoiceOver the keyboard stays and the line is announced. **Back** returns to the
chooser with the email kept.

**One-tap for returning people**: when the sheet opens, the app runs `ASAuthorizationController` with the Apple ID
provider and the password provider and `performRequests(options: .preferImmediatelyAvailableCredentials)`. A person
with a saved DreamStream password or an Apple ID already used here gets the system's one-tap sheet over ours; anyone
else sees nothing and the chooser stays. A chosen password still gets its own fresh verification token before the
sign-in is sent. Passkeys join this same request when the owner approves them (O15). An emailed one-time code would be
another way in, and so a sign-in change: it is listed for the owner (O19), not built.

Rules:

- **B4 exemption**: the Apple and Google buttons are filled by their providers' rules, not ours, so B4 counts only the
  app's own controls. Each step still has at most one filled control of ours.

- **Apple shows only when `GET /api/auth/apple/status` answers `native: true`** (Decided).
- **Google shows only when its status answers `native: true` (GOOG-1) and Apple is also showing** (Recommended, firm).
  App Review 4.8 asks an app that offers Google sign-in to also offer an equivalent private option; Sign in with Apple
  is that option. While Apple's keys are not configured, the app offers email alone, which needs no equivalent. This only
  hides a button; it changes no sign-in rule. With email as the only way in, the sheet opens straight on the email step
  (no one-row chooser).
- **Apple is never smaller than another sign-in button and never needs scrolling**, at any text size (HIG). At
  accessibility sizes the reason line wraps first and Terms and Privacy move below the fold, so all three rows stay
  above it.
- The two status reads happen when the sheet opens (a person's action). Their space is reserved, so the rows appear
  without the layout jumping; if the reads have not answered, Continue with email works alone.
- Only the pressed button shows progress ("Connecting to Apple…"); the rest of the sheet stays usable. Never a spinner
  over the whole sheet.
- Offline, every control is disabled with one line: "You're offline. Connect to sign in."
- Cancelling Apple's sheet, Google's browser sheet or the verification returns to the sheet with nothing sent and no
  message.
- **Leaving the app mid-sign-in is normal** (§ 3.3): Google's browser sheet stays open across a trip to another app
  (an authenticator, Messages, a Google prompt on the phone) and ends only on the person's Cancel. Apple's sheet is the
  system's: the app adds no cancel of its own, and if the system ends it, the person is back on the chooser with no
  message.
- A refused password stays in its field for another try. It is emptied when the person goes Back, closes the sheet, or
  opens Create account or Forgot password. Whether and when iOS offers to save a password is iOS's own decision.

### 3.3 Each way in

| Way | Flow (Decided in the contract and GOOG-1) | Returning person | New person |
| --- | --- | --- | --- |
| Apple | Nonce (32 random bytes, base64url, 43 characters; the request carries its SHA-256 in lowercase hex), `.fullName` and `.email`, then `POST /api/auth/apple/native` | `{ tokenHash }` → `verifyOTP(tokenHash:type: .magiclink)` → `.success` haptic | `{ needsProfile: true, … }` → Finish your signup (§ 3.6) |
| Google | A fresh verification token (§ 3.4) → `POST /api/auth/google/native/start` with `{ appChallenge, captchaToken }` → `ASWebAuthenticationSession` with the app's scheme and `prefersEphemeralWebBrowserSession = false` (a person signed in to Google in Safari is not asked again) → `POST /api/auth/google/native/complete` with `{ grant, appSecret }`. The `appSecret` lives in memory for this attempt only, and stays there while the person is in another app | `{ tokenHash }` → signed in | `{ needsProfile: true, … }` → Finish your signup |
| Email and password | A fresh verification token per attempt → `signIn(email:password:captchaToken:)` | Signed in, or the two-step code (§ 3.5) | Create account (§ 3.7) |

Errors: branch on the status and `code`, never on the words.

| Answer | The person sees | Offered |
| --- | --- | --- |
| 409 `email-conflict` | "This email already has an account. Use your existing sign-in method." | The email form with the address filled in; never a link to a new account |
| 409 `identity-mismatch` | The server's message | The account's existing sign-in (email or Google) |
| 410 (profile step expired or used) | "That took too long. Let's start again." | Back to the provider's sheet, with the profile fields kept |
| 400 | The server's message | "Use email sign-up" |
| 422 with a fresh `grant` | Inline under the field ("That username is taken.") | Everything else kept |
| 503 | "Sign-in isn't available right now. Try again in a moment." | Try again, from the provider's sheet |
| Wrong password | "That email and password don't match." under the field, `.error` haptic | Forgot password? |
| A dropped connection during an exchange | "Couldn't finish signing in. Try again." | Try again, from the provider's sheet (Apple's code works once) |

VoiceOver announces each error once, and focus moves to the field or button that fixes it.

**Across the background.** Google's two-step checks send people to another app and back: an authenticator, Messages,
or an "Is it you?" prompt in another Google app. So:

- The `ASWebAuthenticationSession` is kept alive when the app goes to the background and is cancelled only by the
  person's Cancel. The `appSecret` stays in memory for the attempt.
- Apple's sheet: the app adds no cancel of its own. If the system ends it, the person is back on the chooser with no
  message.
- If the process ended meanwhile (the system reclaimed memory), a cold launch shows the sign-in sheet with "Sign-in was
  interrupted. Try again." (§ 2.8 keeps only the way in and the step that asked; nothing secret).
- **Device check in M1**: sign in with a Google account that has two-step verification, approve on another app or
  device, come back, and finish. How `ASWebAuthenticationSession` behaves across the background could not be confirmed
  on an Apple page, so this check decides it.
- **For the record, a later option**: an https callback with `ASWebAuthenticationSession.Callback.https(host:path:)`
  (iOS 17.4 and later) instead of the custom scheme. It needs a GOOG-1 server change (the 303 to an https path on the
  comics host) and the `webcredentials` association; it removes the custom scheme entirely. Not planned for 1.0.

### 3.4 Verification without friction

The contract loads `turnstile-native.html?action=native_signin` in a non-persistent web view per attempt.

| Option | For | Against |
| --- | --- | --- |
| **Recommended: load it when the email step appears (or behind "Connecting to Google…" when Google is tapped), at zero height, and reveal it only if it needs the person** | Most attempts show nothing; the token is ready by the time the person taps Sign in; people who choose Apple never load it | Needs one web addition: the page posts `{v:1,t:"turnstile",action,state:"interactive"}` when the widget needs a tap (IOS-2) |
| A fixed area under the password field | No web change | A box that is usually empty looks like a broken form |
| Its own sheet before each attempt | Clear | An extra step on every sign-in |

Until IOS-2 lands, the area expands (to 72 pt, with a short ease; instant with Reduce Motion) only when no token has
arrived within 1 second. The contract's rules stand: one token per attempt; expiry reloads the page; closing sends
nothing; a second attempt gets a fresh token; tokens never reach logs.

**Password AutoFill**: `webcredentials` for both the main site and the comics host in the association file, so iCloud
Keychain offers the person's saved DreamStream password and offers to save it after the first sign-in.

### 3.5 Accounts with two-step sign-in

An email sign-in for an account with two-step sign-in returns a session that still owes a code.

| Option | For | Against |
| --- | --- | --- |
| **Recommended: a native code step** using the same account-service calls the web's own code step uses (no server change) | No dead end; the `.oneTimeCode` content type can fill a code saved in Passwords | A new native screen; the owner confirms it as presentation, not a sign-in change (§ 12, O12) |
| "This account uses two-step sign-in. Sign in on the web." | Nothing new | A dead end in the app for exactly the most careful people |

The code screen:

- "Enter the 6-digit code from your authenticator app." The web's two-step uses an authenticator app (TOTP), so there
  is no code from Messages. The field keeps `.textContentType(.oneTimeCode)`, which offers a code saved in Passwords.
- The sixth digit sends the code by itself. Digits the service refused are never sent a second time; a code that got no
  answer goes again only from the button.
- **Verify** (the one filled control).
- **Lost your phone? Use a recovery code**, the web code sheet's own way out: it switches to a recovery-code field and
  uses the same account-service call as the web (single use; the web's limit of wrong tries applies; the person is
  emailed). No dead end.
- **Use a different sign-in**. Cancelling signs the half-finished session out.
- Switching to the authenticator app and back keeps the field, the typed digits and the half-finished session: a
  return paints the step as it was (§ 7.1), never the chooser.

**A cold launch that still owes the code**: before any signed-in screen, the app reads the session's assurance level
from the session itself (no network): a session at the first level that owes the second reopens the code step, with
the tabs drawn signed out behind it. The app never shows My comics, Account or the workspace to a session that owes
its code.

### 3.6 Finish your signup

For a new person from Apple or Google: native, the same fields and rules as the web, with one change listed for the
owner (O17).

- Fields: first name, last name (optional), username, date of birth, and the terms (a link opens them in an in-app
  Safari sheet). No other field, and never an email field: the provider already gave the address.
- **First name** (Recommended, Open, O17): filled from the provider when the provider returned one. Apple returns the
  name only on the first authorisation, and the person can blank it on Apple's sheet. When no name came back, the field
  shows "Optional" and an empty name is accepted; the server then uses the username as the display name. Asking again
  for a name the person declined to share at Apple's sheet risks rejection: App Review notes quoted on Apple's
  Developer Forums say so, though no guidelines page states it. Today the server requires a first name (the contract's
  `profile.firstName`), so this touches sign-up rules and waits for the owner (O17, IOS-11).
- **Date of birth** stays required, with its reason on screen ("We use this to set up the right studio for your
  age."): guideline 5.1.4 allows asking for a birthdate to comply with children's privacy laws, and the HIG asks that
  required data says why. It is an **Add date of birth** button (a compact `DatePicker` always holds a value, so it
  would quietly pick an age); it opens a wheel picker with nothing preselected and fills the row once the person
  chooses. VoiceOver reads "Date of birth, not set" until then. The app sends it and never stores it.
- **UI test**: an Apple sign-up whose provider returned no name completes with only a username, a date of birth and
  the terms (once O17 is answered yes; until then the test expects the web's current rule).
- **Hide My Email**: one line under the address, in the web's words, showing the relay address so the person can find it
  later.
- 422 with a fresh grant keeps every field. 410 restarts at the provider's sheet with the fields kept.
- **Finish** is the one filled control. After it: `.success` haptic, a welcome with the first name, then straight on to
  where the person was going. No tour.
- The young-creator and money rules follow from the account, as everywhere.

### 3.7 Create account and Forgot password

| Option | For | Against |
| --- | --- | --- |
| **M1 (Recommended): the web flows in an in-app Safari sheet** (`SFSafariViewController`), never the default browser | No new sign-up code; the person never leaves the app (Apple's account-deletion guidance calls sending people to the default browser to register a poor experience) | A visible seam |
| **M2 (Recommended, Open): native email sign-up and reset** using the same account-service calls and verification page as the web | One seamless sheet; AutoFill offers a strong password | A change to how sign-up is presented (server rules unchanged): owner approval (§ 12, O12) |

In M1, after the web sign-up says "Check your email", closing the Safari sheet shows "Confirm your email, then sign in
here." with the address filled in. After a reset, the email field is filled in. Each opens at its own step:
`/?view=auth&mode=signup` and `/?view=auth&mode=reset`.

Offline, the app never opens a Safari sheet onto Safari's own error page: it checks reachability first
(`NWPathMonitor`) and, without a network, keeps the person on the sign-in sheet with its offline line, "You're
offline. Connect to sign in."

### 3.8 After every sign-in, in this order

1. **Read the deletion status fresh** (contract). While it is `scheduled`, the welcome-back gate (§ 3.11) comes before
   anything else.
2. **Read the caps** (governed, young creator, buy eligibility) before showing any usage or buy row.
3. **Continue the step that asked.** "Start a comic like this" opens the workspace with that look; a like is applied; My
   comics opens. The sheet never drops the person on a home screen.
4. **Hand the session to the studio only when the studio asks** (`auth.handoff`), never ahead of time.

For people who signed in with Apple, the app checks `getCredentialState(forUserID:)` (a local call to Apple, not our
backend) at launch and on each return; `.revoked` signs out on this device quietly and shows the signed-out Library with
"You were signed out. Sign in to keep going." The Apple user identifier lives in the Keychain only.

### 3.9 Signing out

From Account › Sign out, or a 401 on any authenticated request (sessions revoked elsewhere, for example by a deletion on
another device).

**Account › Sign out asks first**, as an action sheet: "Sign out? Comics you kept offline from your account will be
removed from this iPhone." (iPad: "this iPad"), with **Sign out** (destructive role) and **Cancel**. When nothing of
the account's is kept offline, the second sentence is left out. A 401 signs out without asking: the session is
already gone.

In order:

1. Remove the session from the Keychain.
2. Clear the comics site's website data (contract).
3. Delete this account's device copies: My comics cards, private covers and pages, private audio, Spotlight entries for
   own comics, widget and Live Activity data, synced reading places, and media the bridge was holding (§ 6.7).
4. Close the workspace, with an Account sheet over it, and any reader of an own comic; end the run accessory; end any
   Live Activity at once with no final content. The person is back at the tab they opened the studio from, and nothing
   asks them to sign in.
5. Unregister this device's notification token (IOS-5), forget the Keychain copy of it, and clear the badge.
6. Keep public reading places, public offline copies and, once C7 is built, a queued Report: they are not
   personal to the account.

After a 401 the signed-out Library shows one line: "You were signed out. Sign in to keep going." Under it is **Sign in**.
The first-run card is hidden meanwhile, and after a sign-out the person chose there is no line.

### 3.10 Delete my account (Decided design; Recommended screens)

- **The row** is always the last in Account for somebody signed in, and `GET /api/account/deletion` says what it does.
  `available: true`: it opens the sheet. No answer, or no connection: it is off with "Needs a connection", and is asked
  about again when the connection returns. `available: false`: a tap says "Deleting an account isn't available yet.
  Contact support and we'll do it for you.", with **Contact support**, which writes an email. The deletion SQL must be
  applied before the build goes to review, or App Review 5.1.1(v) fails.
- **The sheet**: the web's words (`deletionCopy`) with the lines that apply (`?details=1`), served as data so the app
  and the email never drift (IOS-6); a field "Type DELETE to confirm" with all-caps input that accepts any case and width
  (the server folds a full-width ＤＥＬＥＴＥ); **Delete my account** (destructive role) enabled only when the word
  matches, and when disabled VoiceOver says why. No haptic when the sheet opens (haptics answer outcomes, § 9.3). No
  amounts. Young creators read "Ask a grown-up before you do this." first.
- **Sign in with Apple**: when the account is purged, the server revokes the account's Apple tokens, as the web's purge
  already does; Apple's account-deletion guidance asks for that revocation. The review notes say so (§ 10.8).
- **Plain words that deletion starts now** (Recommended, IOS-6): "You're signed out and your comics are hidden now.
  Everything is erased for good on <date>." A reviewer must not read the 30 days as deactivation.
- **After Delete**: the server has revoked every session. Sign out locally (§ 3.9) and show the signed-out Library with
  "Your account is set to be deleted · Sign back in before <date> to keep it" (the UTC day, `deletionDateLabel`).
- **A failure** keeps the sheet open: "Your account wasn't deleted." with the mapped reason (400 `CONFIRM_REQUIRED`,
  503 `NOT_AVAILABLE`).

### 3.11 The welcome-back gate

After a sign-in while `state` is `scheduled`: full screen, `interactiveDismissDisabled`, "Your account is set to be
deleted on <date>", **Keep my account** (the one filled control) and **Continue deleting** (signs out, nothing else).
No haptic when it appears. Keep confirms with `keepAccountCopy`, including a plan that ended meanwhile, and a
`.success` haptic once the server has answered. `purging` (or 409 `PURGING`) offers
**Sign out** only. A failed status read shows nothing and stays owed: read again on the next return and the next screen
change until it answers, never on a timer.

### 3.12 Passkeys (later)

A third change to sign-in, so the owner decides. When the account service's passkeys leave beta: **Add a passkey** in
Account after signing in another way, then passkey sign-in through AutoFill on the email field and in the one-tap
request the sheet already makes (§ 3.2). The `webcredentials` entry added now is the one passkeys need, so it costs
nothing later.

**An emailed one-time code** ("Email me a sign-in code") is another way in that people without a password manager
like. It is a sign-in change, so it is listed for the owner (O19) and not built before an answer.

### 3.13 What is native and what opens the web

| Step | M1 | Later |
| --- | --- | --- |
| Sign in with Apple, Google, email | Native (system sheets for Apple and Google) | |
| Two-step code | Native (Recommended, O12) | |
| Finish your signup | Native | |
| Create account, Forgot password | Web in an in-app Safari sheet | Native in M2 (O12) |
| Welcome-back gate, Delete my account | Native | |
| Account, Usage, Notifications, Downloads, Blocked creators | Native | |
| Buy on the web | Safari (§ 8.4) | In-App Purchase sheet before outside-US (§ 8.7) |
| Terms, Privacy, Help | In-app Safari sheet | |

---

## 4. Journeys and every screen's states

Each table lists the screens in order with the one next step and what keeps it seamless. § 4.5 lists every screen's
Empty, Loading, Error, Offline and Return states.

### 4.1 A new person: the first five minutes

Target timeline on a recent iPhone:

| Time | Moment |
| --- | --- |
| 0:00 | Opens the app. The Library is on screen within a second, with covers |
| 0:15 | Opens a Studio Original in the native reader |
| 1:30 | Reaches the End card and taps **Start a comic like this** |
| 1:35 | The sign-in sheet appears with its reason |
| 1:45 | Signed in with Apple (a returning account; a new account adds about 40 seconds for Finish your signup) |
| 1:50 | Before you create: one sheet about sending words and pictures to AI services (§ 10.5), **Continue** |
| 2:30 | The workspace opens on the studio's form with the look already chosen. The person says or types an idea |
| 3:30 | The Director's reply, with the Book card or plan card, its total and **Make it!** or **Approve** |
| 3:45 | Approves. Drawing starts. The studio asks once whether to send a notification when it is ready |
| 4:00 | Locks the phone. Minutes later: "Pages are ready · <title>", which opens the premiere |

| # | Screen | The one next step | Native or web | Seamless |
| --- | --- | --- | --- | --- |
| 1 | Library, signed out | Tap a cover; or **Get started** on the card | Native | First launch offline shows the bundled covers with "Offline — showing what you had" |
| 2 | Reader (an Original) | Next page | Native | Page and edition in scene storage; locking mid-page returns to the same view |
| 3 | End card | **Start a comic like this** | Native | |
| 4 | Sign-in sheet | The chosen way in | Native and system | Google's sheet stays open while the person approves in another app and comes back; only Cancel ends it. Apple's sheet is left to the system; if it ends, the chooser shows with no message. If the process ended meanwhile, a cold launch shows the sheet with "Sign-in was interrupted. Try again." |
| 5 | Finish your signup (new only) | **Finish** | Native | Values survive backgrounding; 410 keeps them |
| 6 | Deletion check | none (usually shows nothing) | Native | |
| 7 | Before you create (first time only) | **Continue** | Native | Recorded on the account, so the web never asks again. An under-13 account waits for a grown-up's yes (§ 10.5, O18) |
| 8 | New comic, with the look filled in | **Make my comic** (Simple) or the full start, as the caps decide | Web in the workspace (without a look, the native sheet of § 2.2 comes first) | The handoff signs the studio in with no visible step. If the web process ends, it reloads to the same path and the web's composer draft keeps the unsent idea (W4) |
| 9 | The Director's card | **Make it!** or **Approve** | Web | Nothing spends before this tap. Closed here, My comics later says "Needs you" and the card is still there |
| 10 | Notification soft ask | **Notify me** | Native, asked by the studio (`notify.ask`) | Shown only after the first approved run; never if the system already has an answer |
| 11 | Drawing | none needed | Web, or the run accessory | Leaving cancels the stream quietly; the server keeps drawing |
| 12 | The notification | Tap | System | Opens the workspace at the premiere. Without permission, My comics shows "Ready to read" first |
| 13 | Premiere and the owner's reader | Read, then Share or Publish | Web for the premiere; the owner's reader and Table read listening open native through `reader.open` (§ 5.10) | |

Rows 10 to 12 and the native Table read listening are in 1.0 under § 11.1's option A (recommended): push ships in 1.0
with three kinds (Ready, Needs you, Problem) and no Live Activity, so creation in 1.0 is "approve, leave, come back".
If the owner keeps push for later (option B), 1.0's version of these minutes has no soft ask, and progress comes
through the run accessory and "While you were away" when the person comes back.

### 4.2 A returning creator

**A. The app was closed while an approved drawing ran.**

| # | Screen | The one next step | Native or web | Seamless |
| --- | --- | --- | --- | --- |
| 1 | Cold launch | | Native | The tab they last used, painted from the device's copy at once |
| 2 | My comics | The card's next step | Native | One read when the tab opens or the app returns, if the last read is more than 30 seconds old (the web's rule). Closing the studio reads the list whatever its age, and the comic that was open keeps its place until the person leaves the list. Cards change in place, never flash. A comic that needs the person moves first only on a read, never under the finger |
| 3 | The workspace | Whatever the studio offers | Web | The web's catch-up: one `?since=<rev>` read, then `attach` if work runs; "While you were away: pages 4–9 finished". Native does no read of its own while the workspace is open: never a double catch-up |

**My comics card** (native, worded by the server; IOS-3): the whole cover, title, an ink "Needs you" tag under it, the
five stage marks and the stage word, two status lines ("9 of 12 pages drawn", "Edited 3 minutes ago"), **Next: …** (it
says where it opens, "Opens the Pages tab") and **Read** once a page is drawn, in the app's reader; a comic of the
person's own that the app cannot show opens in the studio's (§ 5.10). A published and listed comic has **Share**
beside Read, with its title and cover. While the studio works on the comic, on a list read in this visit, the card
shows only the title and the work: the words of the run accessory, or "Drawing now" with the pages so far, and a still
bar for how much is there; a kept list never says "now". **…** in the corner of its words, or a long press on the
card, opens the menu: Read, Open, for a published and listed comic **Open in New Window** (iPad and Mac) and **Keep
offline** or **Remove download** with the Library's question, then either **Share link** and **Copy link**, shown only
when a publication already exists, or **Share…**, which opens the studio's share settings. The cards in Search have
the same. The app never creates a link itself: creating one belongs to the studio, where a young creator's Family link
defaults and the share settings live. Last, after a divider, stands **Delete…**: "Delete “Spice Market”?", "This can't
be undone." (for a published comic "Its link stops working for everyone. This can't be undone."), **Delete comic** and
Cancel, as on the web. Where the comic cannot be deleted now, Delete is off and says why: "Needs a connection"; for a
series, a collection or an issue of a series "Delete it in the studio", which sees to the comics around them; "Being
worked on now"; "Checking for changes" while a newer list is read; and with an old list "Pull down to refresh first",
in Search "Open My comics to refresh". Without a connection a tap on the card reads a published comic that is kept on
this device, and for any other the list stays and says "Needs a connection"; Open is off in the menu with the same
words. The card is at half strength until the server has answered; if it could not be done, the card stays and an
alert says so. A comic that was deleted, or that a fresh list shows without its public link, leaves the Library's
shelves, Continue reading and Search at once. Rename stays in the studio.

- iPhone: a list of row cards under a masthead like the Library's: Needs you first, then the ones being worked on, then
  most recent. The top bar has a filter menu once there are more than five comics, **+** and the account. Pull to
  refresh reads once, as a return does.
- iPad, iPhone Duo inner display, Mac: a list and a detail column (larger cover, stage, the same buttons). Opening the
  studio from detail fills the window, or opens a new window when the person chooses **Open in New Window**.

**Layout** (Recommended: A):

| Option | For | Against | Cost |
| --- | --- | --- | --- |
| **A. Row cards (Recommended, as planned)** | My comics is a task list: the stage, the status line and the next step need a row's width; Needs you first reads naturally; restacks cleanly at AX5 | Fewer covers on screen at once | As planned |
| B. A cover grid | Shows the art; feels like a shelf | The stage, status and next step do not fit under a cover; the "Next" button becomes a second tap; a grid is weaker for VoiceOver order | A grid and its own card |
| C. Both, with a **View** menu (Rows / Covers) | People who think in covers get them | Two layouts to keep and test at every size; the grid still hides the next step | Both layouts, a stored choice, twice the UI tests |

**B. A paid step is waiting.** A notification "<title> needs you" opens the workspace at the newest message, where the
approval card is (the web's `task` link). A notification never carries Approve: approving needs the price in front of
the person.

**C. The drawing stopped for credit.** The studio's credit card, in the person's terms:

- **Own-key person**: "Top up at <provider>" (the provider's own page) and Switch key. The top-up is rendered only in
  the US storefront, where it opens in Safari (§ 8.5); elsewhere only Switch key shows. Coming back runs the normal return; the web re-reads the balance when the person taps Draw the rest.
- **Governed person**: "Ask for a top-up" is a `mailto:` link. The app presents the system mail composer with the subject
  filled in, or `openURL` when Mail is not set up. The same for `tel:` and `sms:` links.
- **Young creator**: "Ask a grown-up for more". No control leaves the app.

**D. Buy on the web**: § 8.4.

**E. A second device.** Morning on the iPad, lunch on the iPhone: My comics is current after its one read; the studio
shows "Updated on another device: page 2 and 1 message" (the web's words); Handoff offers the open comic.

### 4.3 A young creator

Everything in 4.1 and 4.2 holds. The server's caps decide these differences; the app never asks for an age, stores one
or guesses one.

| # | Screen | Different for a young creator | Native or web |
| --- | --- | --- | --- |
| 1 | Library | Kids-friendly is on by default and can be turned off (Recommended; § 12, O3 has the stronger option). The app asks the caps once after a sign-in and keeps the answer, never at a cold launch; a filter chosen since then stays | Native |
| 2 | Sign-in | The same sheet. The date of birth at sign-up is what makes an under-13 account | Native |
| 3 | Before you create | Shorter words. An under-13 account cannot finish it alone: a grown-up says yes on their own signed-in device or from an email (O18), and creation waits until then; reading works meanwhile | Native |
| 4 | New comic | The Simple start: "What's your story?", the mic and Take a photo through the bridge, **Make my comic** in ink (never the spark: it spends nothing) | Web |
| 5 | Book card | Look, Length and Friends; **Make it!** is the one Approve; the total in drawing-time words, never money; when it does not fit, "Ask a grown-up for more" and a free smaller book | Web |
| 6 | Notification soft ask | Plainer words: "Want a buzz when your comic is ready?" No extra grown-up step (Recommended): notifications carry no personal data and titles are off by default | Native |
| 7 | Notifications | "Your comic is ready to read!", "Your comic needs you". Titles only if a grown-up turns on Show comic titles. Never a Paused, credit or "ask a grown-up" notification | System |
| 8 | Running out | "Drawing time is used up" and "Ask a grown-up for more". No top-up, no own key, never the word credit | Web |
| 9 | Sharing | Family link preselected (unlisted, read-only, downloads on, byline off); the Library behind one more confirm, "Everyone can read this. Check with a grown-up first."; the Director never suggests the Library (owner decision 4) | Web, then the system share sheet through `share.open` |
| 10 | Table read | "Hear your story", the same Approve with a drawing-time cost | Web |
| 11 | Account | No Plan row, no Buy. "Drawing time left: 62%" (§ 8.9). Delete opens with "Ask a grown-up before you do this." | Native |
| 12 | Live Activity (M3) | The title is off; a run that pauses ends quietly with "Open DreamStream to see your comic" | System |
| 13 | Rating prompt, tips | Never asked to rate the app; tips follow the same rules as everyone's (§ 4.7) | Native |

### 4.4 A reader who only reads

| # | Screen | The one next step | Native or web | Seamless |
| --- | --- | --- | --- | --- |
| 1 | Library | Tap a cover | Native | Shelves are kept on a return and refreshed behind, only if the last read is older than 10 minutes (a check on return, not a timer), once after a public link of the person's own comics has changed (§ 7.2), or on pull to refresh. A refresh that brings nothing new moves nothing. A failed refresh never clears a shelf. A series' shelf has every issue that is out, however old, for the first six series, which are the ones with shelves: a refresh asks once, without trying again, for the issues that are not among the newest comics, not in Low Data Mode, and keeps them on the device. An issue that newer comics push off the list stays on its shelf meanwhile. They are not shown as new comics |
| 2 | The comic's page | **Read** (or "Continue from page 12"; for a comic read to its end **Read again**, under "You've read this"; in a series with a next issue to read, **Read Issue 3** with **Read again** beside it) | Native | The cover on its own colours, the title, "Issue 2 of 4 · Night Market" in a series (it opens the series; when the Library does not know the series yet, it comes as the last of the facts), page count, rating, "Reads right to left" when it does, Read to me, Keep offline, the first pages under **Look inside**, and **Read in Hindi** when the device's language matches another edition. A link that names no language opens the reader, which asks "Read in Hindi?" once; a comic with a kept place never asks |
| 3 | Reader | Next page | Native; a page the app cannot draw offers its original layout (§ 5.8) | Place kept per book and edition |
| 4 | Read to me | Play | Native | Keeps playing on the lock screen (§ 5.9) |
| 5 | End card | Read again / the next story / the day the next issue arrives | Native | Add to Calendar is the system's sheet; nothing is saved until the person confirms |
| 6 | Report | **Send** | Native sheet calling the web's report route (W2) | Works signed out, as on the web. Offline, the sheet says that nothing was sent and keeps what was typed until it closes |
| 7 | Block | **Block** | Native question, server rule (IOS-4). Offered once the server says it can | Signed out: **Hide this comic** on this device, and "Sign in to block a creator" |
| 8 | Like | The heart | Native | Flips at once (`.impact(.light)`), rolls back with one quiet line if the save fails. Signed out: the sign-in sheet with its reason, and **Hide this comic** in the same ⋯ menu |
| 9 | Keep offline (M2) | **Keep offline** | Native | Size shown first; checked against the catalog on the next online return |
| 10 | A shared `/c/<slug>?p=4&lang=hi` link | | Native | Opens page 4 in Hindi; without the app, the web reader |

**Long press on a cover** (context menu with a cover and logline preview): in groups. First Read, Read to me, Start
over (once it was begun) and Open in New Window (iPad and Mac); then Keep offline, Share, Like (signed in) and Start a
comic like this (an Original or an allowed look; signed out, the sign-in sheet comes first); last **Report or hide**,
which opens Report this comic, Hide this comic and Block this creator. Share can copy the link, so the menu has no
Copy link of its own. On Continue reading also **Remove from Continue reading**, with **Undo** for ten seconds: the
comic's page stays where it was, on this device only, and reading it again brings it back to the shelf. A next issue
that was only offered there stays away until an issue of its series is finished later. An issue that comes out after
that may still be offered. What was taken off is remembered for a year.

**A comic that was read.** The reader writes down when the last page was on screen, by itself or in a spread, whether
or not the person went on to the End card. From then on the comic is a read one: its cover has a small check mark
before its facts, its page says "You've read this" and **Read again**, and it opens, and is read aloud, from the
beginning. After an issue of a series, the next one stands on Continue reading with "Next: Issue 2" and no progress
bar, for 30 days. The 30 days and its place on the shelf count from the later of two days: when the issue before was
finished, and when this one came out. So an issue that comes out later is there once the Library has read that it is
out, if the one before was finished within the last year. The finished issue's page has **Read Issue 2** as its filled
button. The page settles this when it opens and when the reader closes: one that is open while another device tells
that the comic was read keeps its one button until then. It is offered only when it is out, neither begun nor
finished, not hidden, let through by the filter and not rated above the issue before; otherwise nothing is, and no
later issue. A collection offers nothing. The offer is not in the quick actions, the shortcuts or Spotlight. Turning a
page starts it again and takes the mark away; choosing another edition does not. The published book decides what the
last page is, not the catalog's page count: pages added later leave the mark alone. A place kept by an earlier version
goes by that count until the comic is opened, and then by the book. A link that names a page still opens there. Clear
reading history clears the marks, the offers of a next issue, and what was taken off the shelf.

**Block** (App Review 1.2 requires it; IOS-4):

- **Block this creator** in the reader's ⋯ menu, the context menu and the End card's ⋯, for a comic the Library lists.
  Never for a Studio Original or the person's own comic, and nowhere before the server has said that it can block. The
  question: "You won't see comics from the creator of <title> again. They aren't told." **Block** / **Cancel**. Nothing is
  hidden until the server has said yes; then "Creator blocked" with **Undo**. A comic opened from a link offers
  **Unblock this creator**, and so does the ⋯ of the page of one of their series or collections, which lists nothing and
  says "You've blocked the creator of this series."
- The server resolves the publication's owner itself, so listings keep carrying no owner (the Library's privacy rule).
  It hides that owner's comics from the person's Library, Search, Discover, End card next story, series shelves, and
  stops like notifications between them.
- Account › Blocked creators lists "The creator of <title>" (a byline may be off, so no names) with **Unblock**. Empty:
  "You haven't blocked anyone." Offline with no copy yet: "You're offline. Blocked creators show here once you connect."
- The list belongs to the account. The app reads it after a sign-in, after each block and with the Library's own refresh,
  and keeps a copy for reading offline that goes at sign-out. A comic hidden by hand stays hidden after an unblock.

**Report this picture** (App Review 1.2 names AI content creation apps and asks for a way to report offensive content;
IOS-4): a generated page or cover can be reported by the person it was made for, not only a published comic.

- In the studio (web, IOS-4): **Report this picture** in each generated page's and the cover's ⋯ menu.
- In the owner's native reader (with `reader.open`, § 5.10): the same item in the ⋯ menu for the page in view, with "Page
  5" or "Cover" under it. It is there when the comic's answer says `reports: true`, and not on the story so far, the
  cast's page or the End card.
- The sheet: "Report this picture" with the web's reasons (W2) and an optional note. It goes to the same inbox as
  comic reports, carrying the page or cover id and the reason; nothing else about the comic travels with it.
  **Send** (the one filled control); "Thanks. We'll look at it." once it is sent, with "within 24 hours" only once O14 is
  decided.
- It never stops, redraws or charges anything; a redraw stays the studio's own priced step.

**Reading progress sync** uses the web's consent exactly: off until the person turns it on, and then only what is read
from then on goes to the account. The account's places are kept apart from this device's own and leave it at sign-out.
A comic opens, and Continue reading shows it, at the newer of the two; a link that names a page or an edition still
decides, and a comic finished on one device is finished on all, with the same mark in the Library. Only a page the person turns to, or that a link names,
is a new place: opening a comic where it was left is not. A page is saved once it has rested two seconds, and at once
when the reader closes or the app leaves the screen; a save that fails says nothing and goes with the next page. The
account is read after a sign-in, when the Reading page opens, on pull to refresh, when the Library or the app comes back
after five minutes (or at any time while it has not answered yet), and once when it does not take a page, because
another device may have been there; never on a timer, and no screen waits for it.

### 4.5 Every screen's states

"Calm line" means one muted line with one way forward. "Warm return" is a return from the background; "Cold launch"
is the app starting again with this screen restored. "Signed out" says what a signed-out person sees here.

| Screen | Empty | Loading | Error (true failure only) | Offline | Warm return | Cold launch | Signed out |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Library | Never an empty shelf: the Studio Originals alone; a filter with no results: "No kids-friendly comics yet." and **Clear filter** once the whole list has been read, before that "None among the newest comics." over the page's **Load more comics**, which reads one more page for each tap | Covers at final size in paper tone, words redacted; never a shimmer | Per shelf: "Studio Originals couldn't load." with Try again, shelf contents kept; a later page: "The next comics couldn't be loaded. Your place is saved." | Last catalog with "Offline — showing what you had"; kept comics, and those that were read, marked with small ink symbols; what is kept on this device comes first, on its own shelf (§ 2.2) | Same shelf and offset; refresh behind only if older than 10 minutes, or once after a public link of the person's own comics has changed; pull to refresh | The last catalog from the device at once (the bundled Originals on a first launch); no `/api` request (B6) | Works fully; Continue reading from this device's own places only |
| Search | The last five searches, **Open a shared link**, then the Originals and the art styles, each with a cover, both under the Library's filter; while that is Kids-friendly, the line "Kids-friendly comics only" with **Show all comics**, which changes the Library's filter. My comics: "Your latest comics", up to six, those that need the person first; none yet: "You have no comics yet." with **New comic**. Up to three series and collections of that name stand above the comics, from the comics on the device, and the catalog's answer never moves them. No results, and no such series: "No comics match “fox”." with **Clear search** and **Go to the Library**; when only the filter leaves them out: "No kids-friendly comics match “fox”." with **Clear search** and **Show all comics**; when the catalog's first answer is full and the filter shows none of it: "No kids-friendly comics among the first matches for “fox”." with the same two buttons. A link of ours: one row that opens it; any other address: the form's sentence (§ 2.7) | Cached titles first, then the server's title search after a short pause | "Search isn't available right now." with Try again; cached matches stay | Matches from the cached catalog and own cards, labelled | Same query and results | Same query; results from the cache, then the server's search once | Library only; the My comics scope is hidden, not disabled |
| Cover context menu | n/a | The preview uses the cached cover | Each action's own line (Report, Block, Like) | Items that need a connection say so in their subtitle ("Needs a connection") | Closed by the system | n/a | Like and Block open the sign-in sheet with their reasons; **Hide this comic** is offered; Start a comic like this opens the sign-in sheet |
| Cover card | n/a | The cover from the Library's cache at once; facts redacted until the snapshot answers | The comic gone: the unavailable state | A kept comic reads fully; otherwise the cover and "This comic isn't saved for offline reading." | Same | The reader restores past the cover card to the page | Same as signed in, without Like |
| Reader | "This comic has no pages yet." and Close | The cover at once (cached from the Library), then pages; paper-tone stand-ins. Progress after 2 seconds; after 8, under it, "This is taking longer than usual." | One page: "This page couldn't load" on that page with Try again and, when it has words, Show transcript; the comic gone: the unavailable state | Kept comics read fully; others read cached pages, then "This page isn't saved for offline reading." | Same page, edition, chrome state; a refresh only if the publication changed | Same page and edition from scene storage; Read to me paused | Public and shared comics fully. A link to the person's own private comic: the sign-in sheet with "Sign in to open this comic.", then the comic; never the unavailable state |
| Page of a series or a collection | "No issues are out yet." over the issues to come; "You've hidden the issues that are out."; "You've blocked the creator of this series." and nothing listed | As the reader | As the reader: Try again, and the unavailable state | "You're offline", and it opens by itself once there is a connection; one read in the last minutes opens at once | The marks and "Arrives" are looked at again | The same page, without the comic that lay over it | Same as signed in; Block opens the sign-in sheet |
| Page of a comic that is not out yet | n/a | As the reader; after Read now "Opening…" on the button | After Read now, when the server still holds it back: "Almost here" over the title, "It opens in a moment. Try again shortly." under the button, and Try again on it | The time, Add to Calendar and Share work; after Read now "You're offline. Try again once you're back online." | The clock is looked at again, so Read now may be there | The same page | Same as signed in |
| Edition menu | One edition: no menu (the button is hidden, not disabled) | The page's stand-in, then the new lettering | "Hindi couldn't load. Try again." and the current edition stays | Only editions held on the device are listed as ready; others say "Needs a connection" | Same edition | Same edition | Same |
| Transcript | A wordless page: "No words on this page." | From the snapshot already held | n/a | From the cached snapshot | Open state kept | Open state kept | Same |
| Reader settings | n/a | n/a (on the device) | n/a | Works | Same | Same | Same (stored on the device) |
| End card | No next story and no issue to come: **More from the Library** is the filled button | The next story's place is kept while it is looked for | The catalog does not answer: a story the Library already knows | The next story is one kept on this device; Read again works; Share copies the link. For the person's own comic the way to the studio is dimmed, with "Needs a connection", until there is one; Back to the studio works | Same | Same | Like and Start a comic like this open the sign-in sheet with their reasons |
| Read to me bar | No words in this edition: no Read to me button | A recording not fetched within 8 seconds: the device voice reads that line | No voice for the language and no recording: "This device has no voice for Telugu. Add a Telugu voice in Settings › Accessibility › Spoken Content › Voices." (from iOS 26 "Read & Speak") | Device voices work; kept comics keep their recordings | Paused on the same line; never starts by itself | Paused on the same line | Same |
| Report sheet (a comic, or a picture) | n/a | Only Send shows progress | "That didn't send. Try again." and the sheet stays open | "You're offline, so your report hasn't been sent."; what was typed stays until the sheet closes | Sheet kept with its text | Not restored | Works for a comic; Report this picture is owner-only, so never signed out |
| Block question | n/a | "Blocking…" at the bottom of the screen | "That didn't go through. Try again." Where the server refuses (the person's own comic, or one that is not public any more): "You can't block the creator of this comic." It is said on the screen the person is on by then | "Blocking needs a connection." | Sheet kept | Not restored | **Hide this comic** on this device, and "Sign in to block a creator." |
| Sign-in sheet | n/a | Only the pressed button | § 3.3 table | All controls off: "You're offline. Connect to sign in." | Same sheet; Google's browser sheet stays open across the trip to another app; Apple's is the system's | Shown with "Sign-in was interrupted. Try again." only if a sign-in was under way when the process ended | It is the signed-out screen |
| Verification area | Zero height | Invisible while it checks | `failed`: "Couldn't check. Try again." | Hidden (the sheet is off) | Page kept; an expired token reloads it | Reloaded for a new attempt | Signed-out screen |
| Finish your signup | n/a (fields start filled where the provider gave them) | Only Finish | Inline under the field | "You're offline. Your details are kept; try again when you're back." | Values kept while the grant is valid | The grant is gone: the provider's sheet with "That took too long. Let's start again." | Signed-out screen |
| Two-step code | n/a | Only Verify | "That code didn't work." under the emptied field | Off with the offline line | Field, digits and session kept (the person was in the authenticator app) | Reopened before any signed-in screen when the session still owes its code | Signed-out screen until verified |
| Create account and Forgot password (Safari sheet) | n/a | Safari's own | The web's own words | Never opened offline: reachability is checked first and the sign-in sheet shows its offline line | The Safari sheet as it was | Not restored; the sign-in sheet with the email filled in if known | Signed-out screens |
| Welcome-back gate | n/a | Buttons wait; nothing else shown until the read answers | Keep failed: "Your account is still set to be deleted. Try again." | "Connect to keep your account." | Shown again until answered | The owed read runs after the session is restored; the gate follows | n/a |
| Before you create | n/a | Only Continue | "Couldn't save your answer. Try again." | "Connect to start creating." | Shown again until answered | Shown again until answered | n/a (signed in only) |
| My comics | "No comics yet.", one sentence, **New comic**; the one warm empty-state wash the design allows | Placeholder rows of the same height for up to 1.2 s so a comic that needs the person is first from the start | "Couldn't load your comics. They're safe." with Try again; cached cards stay. A read that takes more than 2 s says "Reconnecting…" over the cached cards until the answer comes; scrolled down, the list never moves for it | Cached cards with the offline line; Read, and a tap on the card, work for kept comics; on any other a tap says "Needs a connection" and the list stays; Next step says it needs a connection | Last cards at once; one read if older than 30 s; pull to refresh reads once | Last cards at once; one read when the tab is shown (the backend's first wake) | One sentence ("Make comics, and keep them on every device."), **Sign in**, and a Studio Original to peek at |
| My comics detail column | "Choose a comic" with nothing selected | The cover at once from the card | Per action, as the card | Next step says it needs a connection | Same selection | Same selection | Not shown |
| Workspace (native frame and placeholder) | The web's empty conversation | Native placeholder (cover, title, how far it is, "Opening…"), then the studio; a sign of progress only after 2 s, "Still opening." after 8 s, "This is taking longer than usual. Check your connection." with Try again after 20 s | After quiet retries (1, 2, 4, 8, 15 s), about a minute after the person asked at the latest: "Couldn't open Spice Market just now" ("the studio" for no comic), "It's as you left it. Give it another try in a moment." with Try again; never a raw status code | The web's own offline line; native adds nothing on top | The web's seamless return; the app never reloads the page on return | The placeholder, then the web's "comic as you left it" | A studio deep link: the sign-in sheet first, then the workspace at that step |
| Run accessory | Not shown | "Drawing…" until the first event | Removed quietly if the attach fails twice; My comics carries the state | Not shown | Attaches once more; the stream itself says whether work is live. After missed news, one read of My comics gives the count | Not shown until My comics' read says work is live; never a read of its own at launch | Never shown; ended at sign-out |
| Account sheet | n/a | Usage shows its last value with "Updated 2 minutes ago" while it reads | Per row; the sheet never blocks | Everything from cache; Terms, Privacy, Buy and Delete say they need a connection; the photo cannot be changed | Same section | Same section | Sign in, Reading, Downloads (public comics only), Help, Terms, Privacy. No Usage, Notifications, Blocked creators, Sign out or Delete |
| Usage page | n/a | The last value with "Updated …" | The last value kept with "Couldn't update. Updated …"; never 0% | The last value with "Updated …" | Same; the caps refresh in the later lane only | The last value | Not shown |
| Reading page | n/a | n/a | "Couldn't save. Try again." for the sync switch | The sync switch says it needs a connection; Clear reading history works on this device, and says when the account's copy is still there, also after a session that ended meanwhile | Same | Same | Shown; reading places on this device; turning on sync opens the sign-in sheet with its reason |
| Notification settings | n/a | Last known settings | "Couldn't save. Try again." | Changes need a connection | Same | Same | Hidden |
| Downloads | "No comics kept offline." and how to keep one | Sizes appear as measured | "Couldn't remove that comic." | Remove works offline | Same | Same | Public comics only |
| Blocked creators | "You haven't blocked anyone." | Placeholder rows | "Couldn't load blocked creators." with Try again | The cached list; Unblock says it needs a connection | Same | Same | Hidden |
| Help | n/a | n/a | Mail not set up: `openURL` for the `mailto:` link, and the address shown so it can be copied | The address, and Report a problem as an email the mail app sends later | Same | Same | Shown |
| Buy on the web row | Not shown when not eligible | Progress inside the button for up to 2.5 s | The plain buy page opens instead of a signed-in one | "Buying needs a connection." | § 8.4 | Not shown until the caps are read | Not rendered |
| Delete my account sheet | n/a | Only the Delete button | Sheet stays open with the mapped reason | Delete off: "Deleting needs a connection." | Text field cleared (never keep the typed word) | Not restored | Not present |
| Notification soft ask | n/a | n/a | n/a | Shown; the system prompt works offline | Not shown again in this session after Not now | Not restored | Never shown |
| First-run card | n/a | n/a | n/a | Shown; Get started opens the sign-in sheet with its offline line | Same | Shown until used or dismissed once | Shown (signed out only; never to a signed-in person) |
| "Isn't available any more" state | n/a | n/a | It is the error state: "This comic isn't available any more." with **Go to the Library**, shown only on a definite answer from the server | Never shown for a network failure: offline shows "This page isn't saved for offline reading." | Same | Same | Same |
| Live Activity (M3) | n/a | "Starting…" | Ends with "Open DreamStream to see what happened." | Shows the last update | n/a | n/a | Ended at sign-out with no final content |
| Widgets (M3) | Continue reading with nothing read: the Studio Originals and "Start reading"; never an empty box | Placeholder from the system | n/a | Last written data | Updated when the app writes | Updated when the app writes | Continue reading: public places only. Needs you: "Sign in to see your comics", with no count |
| Control Center controls (M3) | n/a | n/a | n/a | They only open the app | n/a | n/a | Continue reading opens the last public place or the Library; New comic opens the sign-in sheet with its reason |
| Spotlight entries (M2) | n/a | n/a | n/a | Entries stay; opening one offline follows the reader's Offline cell | n/a | n/a | The Originals and public reads only |
| Handoff | n/a | n/a | n/a | n/a | n/a | n/a | A person's own comic: the sign-in sheet with "Sign in to open this comic." |
| Home Screen quick actions (M2) | n/a | n/a | n/a | They only open the app | n/a | n/a | Continue reading lists public places only; New comic opens the sign-in sheet with its reason |

### 4.6 Screen cards

Every screen's card, in § 1.3's lines. The reader's card is § 5.12; the states are in § 4.5. VoiceOver entries are
written **label** · value · hint, with "—" for none; traits follow the control's kind (button, link, switch, header,
adjustable). The numbered list is the reading order. Contrast lines name the pairs in § 9.1's contrast table (K1 to K10).
Voice Control lines list the extra input labels beyond the visible title. "Keyboard" is the Full Keyboard Access order;
Tab moves between groups, the arrow keys move within one.

#### 4.6.1 Library

| Line | Standard |
| --- | --- |
| HIG rule | Tab bars; Collections; Layout; Materials (glass bars, paper content) |
| VoiceOver | 1. **Filter, All comics** or **Filter, Kids-friendly** (the choice is in the name: iOS 27 leaves out the value of a menu in a bar) · — · "Changes which comics the shelves show." 2. **New comic**. 3. **Account** · the person's name, or "Signed out" · "Opens your account." 4. **Library** (header) · — · "DreamStream Comic Studio", then "Kids-friendly" while the filter is on. 5. Why they were signed out, then **Sign in**, when it was not their choice (§ 3.8). 6. "Offline — showing what you had" when offline, then how long the person's own copy opens, in its last two days (§ 2.6). 7. Kept offline and Continue reading, when they are there. 8. The featured comic: its title (header), **Read**, **About**. 9. The first-run card (§ 4.6.34) when shown. 10. Each other shelf: its header ("Studio Originals"), **See all Studio Originals** · — · —, then its covers; a series' shelf has one element for both, a header and a button: **Night Market, series, see all issues** · — · "Shows all issues." (§ 4.6.4's cover cell). A next issue on Continue reading: **Salt and Stars, Next: Issue 2** · — · "Opens the comic." 11. The tab bar |
| Rotors and actions | Headings (one per shelf); Containers. Each cover carries the custom actions in § 4.6.3's order |
| AX5 | Shelves become one-column lists of row cards: the cover on the leading third, title and facts wrapping beside it; See all moves under the shelf header; the head is the same as at every size: the name has a line of its own, grows up to the first accessibility size and breaks no word, and "Kids-friendly" grows under it while the filter is on; the bar's symbols stay their size and show large on a long press; "Featured original" is only spoken; the first cover starts above 40% of a 420 by 912 pt screen |
| Voice Control | Account: "Account", "Profile". Filter: "Filter". New comic: "New comic", "Create comic", "Plus". Read: "Read", "Read comic", and "Continue" once it is started. See all: "See all". Each cover: its title |
| Keyboard | Filter → New comic → Account → each shelf (← → within it, Return opens) → tab bar. ⌘F Search, ⌘1–⌘3 tabs, ⌘⇧O Open shared link |
| Contrast | Titles K1; facts and shelf captions K3; the check mark and the kept-offline mark K1 |
| Motion | Zoom from the tapped cover into the reader; shelves scroll natively; the tab bar minimises on scroll down. Reduce Motion: cross-fade, no minimise animation |
| Haptic | `.selection` when the filter changes; none otherwise |
| Primary | **Read** of the featured comic, also while the first-run card shows |

#### 4.6.2 Search

| Line | Standard |
| --- | --- |
| HIG rule | Search fields; Tab bars (the search tab role); Scope bars |
| VoiceOver | 1. **Search comics** (field) · the query · "Searches titles in the Library." 2. **Search in** · "Library" or "My comics" (signed in only). 3. **Recent** (header), each recent search · — · "Searches again.", **Clear recent searches**. 3a. While the Library's filter is on: "Kids-friendly comics only" (text), **Show all comics**; then "Showing all comics" or the new count is announced. 3b. **Open a shared link**. 4. **Studio Originals** (header) and its covers. 5. **Browse by style** (header), each style and how many comics the filter shows of it. 6. While typing, results announced politely ("12 comics", "1 series, 12 comics", with the filter "3 kids-friendly comics", or why there is none), then up to three series, each one button: **Moon Pirates, series, 4 issues** · — · "Shows all issues.", or **Night Market, collection, 6 comics** · — · "Shows all stories.", then the number of comics and cover cells as § 4.6.4. In My comics, before typing: **Your latest comics** (header) and the cards of § 4.6.19; with no comics "You have no comics yet." and **New comic** · — · "Asks what your story is about." 7. A link of ours in the field, in either place: one button in the place of results, **Open this comic**, or **Open in the studio, This link opens a comic in the studio.** and so on, with "Needs a connection" when that is so; it is announced once, and not again on coming back to it. Any other address: the form's sentence, announced once (§ 2.7) |
| Rotors and actions | Headings; on a recent search: Remove. Results carry the cover actions |
| AX5 | Results as one-column rows; a series' row has its cover above its words; the scope bar becomes a menu under the field; **Show all comics** stands under its line |
| Voice Control | Field: "Search". Scope: "Library", "My comics". Clear: "Clear", "Clear recent". The cross of a past search: "Remove", "Remove fox". "Open a shared link", "Open link", "Link". A link's row: its words, "Open". "Show all comics". Each comic, each series and each style by its title alone |
| Keyboard | ⌘F, or a second tap on the tab, focuses the field; ↓ moves into results; Escape clears the field, then leaves it; Return opens a link in the field; Tab: field → scope → recent → Open a shared link → results |
| Contrast | Query K1; placeholder and "Recent" K3 |
| Motion | The system's search transitions; Reduce Motion as the system. Results and My comics are replaced at once, without movement, also when the filter changes |
| Haptic | None |
| Primary | None |

#### 4.6.3 Cover context menu

| Line | Standard |
| --- | --- |
| HIG rule | Context menus; Previews |
| VoiceOver | The same choices are custom actions on the cover, in this order: **Read**, **Read to me**, **Start over** (once it was begun), **Keep offline** (or **Remove download**), **Share**, **Like** (or **Unlike**), **Start a comic like this** (where the look may be borrowed), **Remove from Continue reading** (on that shelf only, also for a next issue that is offered there), **Report**, **Hide this comic**, **Block this creator** (signed out, **Sign in to block a creator**). The system menu has the same choices in groups: Read, Read to me, Start over, **Open in New Window** (iPad and Mac); Keep offline or Remove download, Share, Like, Start a comic like this; Remove from Continue reading, by itself; and last **Report or hide**, which opens Report, Hide this comic and Block this creator. **Copy link** is among VoiceOver's actions only: Share copies it too. An issue on its series' page has the same choices as custom actions, without Start over, Like and Start a comic like this, and with **Copy link**. |
| Rotors and actions | The Actions rotor lists them |
| AX5 | The system menu wraps; the preview shrinks to the cover alone |
| Voice Control | "Show menu" (the system's); each item by its title |
| Keyboard | Full Keyboard Access's context-menu command, or a secondary click; ↑ ↓, Return, Escape |
| Contrast | The system menu |
| Motion | The system lift and preview; Reduce Motion as the system |
| Haptic | The system's own on lift; none of ours |
| Primary | None. Block this creator has the destructive role |

#### 4.6.4 Cover cell and the comic's page

| Line | Standard |
| --- | --- |
| HIG rule | Collections (cell); Buttons and Menus (the comic's page) |
| VoiceOver | Cell, one element: **Spice Market. PG. 12 pages. Liked.** · on Continue reading "Page 4 of 12", or "Next: Issue 2" for the next issue of a series, whose hint is "Opens the comic."; an issue among other comics shows "Issue 2 · Moon Pirates" in the place of pages and rating and is read "Issue 2 of Moon Pirates", then its pages and rating; on Kept offline "6 of 12 pages here" when some are missing; when read "Already read"; when kept "Kept offline" · "Opens the reader." Actions: Read, Read to me, Share, Report (and the rest of § 4.6.3). The comic's page: 1. The title (header), then in a series **Issue 2 of 4 in Night Market** · — · "Shows all issues." 2. **12 pages, Rated PG**, the style, "Reads right to left" when it does. 3. The byline. 4. **Read** · — · "Opens the reader."; for a comic read to its end, "You've read this" and then **Read again**, or in a series with a next issue to read **Read Issue 3** and then **Read again**. 5. When the device's language matches another edition: **Read in Hindi**. 6. **Read to me**. 7. **Keep offline**, then **Kept offline** · "3 MB", whose menu has **Remove download**. 8. What it is about, whole. 9. **Look inside** (header): **Page 1** · — · "Opens the reader here.", and so on to page 4. 10. The facts. The title and the Read that the bar shows after scrolling are the page's own: only the button is read out. |
| Rotors and actions | Headings |
| AX5 | The cell restacks as § 4.6.1. The page's cover shrinks to 40% of the height; everything stacks from the margin, each button full width, and nothing is cut |
| Voice Control | "Read", "Read Issue 3", "Read next issue", "Read again", "Continue", "Read in Hindi", "Read to me", "Keep offline", "Show more" |
| Keyboard | Read → edition → Read to me → Keep offline; Return opens; Escape closes the reader |
| Contrast | Text K1 on paper, never on the art or on its colours; facts K3, right under the title, whether that has one line or two; the bar that says how far somebody has read has an edge of at least 3 to 1 |
| Motion | Zoom from the cell; Reduce Motion cross-fade |
| Haptic | None |
| Primary | **Read** (ink); after an issue that was read, **Read Issue 3**, with **Read again** outlined beside it |

#### 4.6.5 Edition menu

| Line | Standard |
| --- | --- |
| HIG rule | Pull-down buttons; Menus |
| VoiceOver | **Edition, Hindi** · — · "Changes the language of the lettering." Items in English: "English", "Hindi, selected", "Telugu" |
| Rotors and actions | None |
| AX5 | The system menu wraps; the toolbar button keeps its title in the overflow |
| Voice Control | "Edition", "Language"; each item by its English name |
| Keyboard | ⌘E opens; ↑ ↓; Return chooses; Escape closes |
| Contrast | The system menu; the toolbar title on glass K1 |
| Motion | The lettering cross-fades; Reduce Motion instant |
| Haptic | `.selection` on a change |
| Primary | None |

#### 4.6.6 Transcript

| Line | Standard |
| --- | --- |
| HIG rule | Sheets (medium and large detents) on iPhone; an inspector on iPad and the Duo's inner display |
| VoiceOver | 1. **Page 5** (header). 2. **Previous page** (dimmed on the first page). 3. **Next page**. 4. **Play** or **Pause** · — · "Reads this comic aloud from this page." (not in a comic without words). 5. **Done** · — · "Closes the transcript." The focus stays on the button that was used, and the new page is announced by name. 6. Each line in reading order, panel by panel, "Maya whispers: Look out!", spoken in its own language |
| Rotors and actions | Headings (one per page); on a line: Read from here, Copy. While Read to me is on, each line is a button · — · "Reads from here." |
| AX5 | Full height; at accessibility sizes it opens under the page by default (§ 5.6), and its head has two rows: the page's name, then the buttons, each at least 48 pt. The head's own words stop growing at AX3, so a phone keeps room for the script |
| Voice Control | "Done", "Transcript", "Next page", "Previous page", "Play", "Pause" |
| Keyboard | ⌘T toggles; ↑ ↓ scroll; the text can be selected with a pointer on a Mac; Escape closes |
| Contrast | K1 on paper |
| Motion | Sheet detents; a page change cross-fades the text; Reduce Motion instant |
| Haptic | None |
| Primary | None |

#### 4.6.7 Reader settings

| Line | Standard |
| --- | --- |
| HIG rule | Sheets; Pickers; Toggles |
| VoiceOver | **Page** (header): 1. **Page turn** · "Flip" (Flip, Paper, Slide, Fade). 2. **Fold to turn** (iPhone Duo only) · on or off · "Turns one page each time you fold and open." 3. **Background** · "Same as iPhone" (or iPad; Night, Day). 4. **Keep the screen on** · on or off. 5. **Keep the buttons on screen** · on or off, as the person set it. Then "The screen stays on while you read or listen, and rests after ten quiet minutes." **Read to me** (header): 6. **Speed** · "1×". 7. **Narrator's voice** · "Automatic", or a voice's name (with two voices or more for the language). **While it reads** (header): 8. **Skip sound effects** · on or off. 9. **Follow the panels** · on or off. 10. **How to turn and zoom** (opens a page, § 5.2). 11. **Done**. In a comic read as one column there is no Page turn, and the words under the group begin "This comic scrolls, so there are no pages to turn." With VoiceOver or Switch Control its pages turn one by one, so the row shows, and in Account it always does |
| Rotors and actions | Speed is adjustable (swipe up and down) |
| AX5 | Labels above their controls |
| Voice Control | "Page turn", "Background" or "Room", "Keep the screen on", "Keep the buttons on screen" or "Buttons", "Speed", "Voice", "Sound effects", "Follow the panels", "Fold to turn", "How to turn and zoom", "Done" |
| Keyboard | Top to bottom; Space toggles a switch; ← → change a picker; Escape closes |
| Contrast | K1, K3; switches K7 |
| Motion | The sheet; no preview animation |
| Haptic | `.selection` on a picker change |
| Primary | None: changes apply at once; Done is plain |

#### 4.6.8 End card

| Line | Standard |
| --- | --- |
| HIG rule | Buttons; Collections (the next story) |
| VoiceOver | 1. **The End** (header), the title, the credits, the cast. 2. **Next: The Lantern Thief**, in a series **Next: Issue 3, The Lantern Thief** · — · "Opens the next story." (when there is one); or **Issue 4 arrives Friday, December 18 at 6:00 PM**, **Add to Calendar** · — · "Opens a new event for you to save.", **See the series** · — · "Shows all issues." 3. **Read the next one to me** (when Read to me brought the card). 4. **Read again**. 5. **Share** · — · "Shares a link to Spice Market." 6. **Start a comic like this** · — · "Makes a new comic in this art style." (when the look may be borrowed). 7. **More from the Library** (with neither a next story nor an issue to come it is second). 8. **Report or hide** · — · "Report this comic, or hide it on this iPhone." At the end of the person's own comic: 1. **4 of 12 pages are drawn** (header), the title. 2. **Next: review the estimate** · — · the step's own hint; or **Open in the studio** · — · "Opens the comic in the studio."; or **Back to the studio** · — · "The studio is as you left it."; dimmed offline, with "Needs a connection". 3. **Read again** |
| Rotors and actions | Headings; on the card: Report, Block this creator |
| AX5 | One column; buttons full width; the next story's cover hidden above AX3 |
| Voice Control | "Next", "Read to me", "Read again", "Share", "More", "Report", "Hide", "Start a comic"; for the person's own comic "Next", "Studio" or the words shown |
| Keyboard | In reading order; Escape closes the reader |
| Contrast | K8 (the reader's ink on its paper); outlined buttons K10 |
| Motion | Arrives as a page turn in the comic's style; Reduce Motion instant |
| Haptic | `.impact(.light)` on Like |
| Primary | **Next: …** (ink), one button with the cover above it, when there is a next story; **Add to Calendar** when the next issue has a day, **See the series** when it has none; otherwise **More from the Library**. For the person's own comic, its next step or the way to the studio. Never the spark (it is the reader) |

#### 4.6.9 Read to me bar

| Line | Standard |
| --- | --- |
| HIG rule | Playing audio; Toolbars |
| VoiceOver | 1. The line being read. 2. **AirPlay** (the system's). 3. **Stop reading**. 4. **Speed** · "1×" (adjustable). 5. **Previous line**. 6. **Play** or **Pause** · "Line 3 of 40" · —. 7. **Next line**. 8. **Sleep timer** · "Stop after this page" when chosen. A bar at least 560 pt wide, and a phone on its side, also have **Read the previous page** and **Read the next page** beside the line buttons. At the accessibility sizes the pages, the speed and the timer are in **More**. Read to me pauses while VoiceOver speaks (one voice at a time) |
| Rotors and actions | On Play, at every size: Next line, Previous line, Read the next page, Read the previous page (each only where there is one), Stop reading. Two fingers tapped twice play and pause |
| AX5 | Two rows: Play centred above, the rest below; speed moves into More |
| Voice Control | "Play", "Pause", "Next line", "Previous line", "Speed", "Stop" |
| Keyboard | Space plays and pauses while it plays; ← → by line; ⌘R starts or stops; Tab through the bar |
| Contrast | Night: K8's HUD pair; Day: the reader's ink on paper (K8). The progress line: what is still to come against the paper 6.0:1 in Night and 3.1:1 in Day, what is read against that 3.1:1 and 3.6:1 |
| Motion | The ink ring goes from balloon to balloon; the view eases to the panel, and a page longer than the screen scrolls to the balloon; a line longer than its two rows moves along by whole rows. Reduce Motion: the ring changes place at once, a page shown whole never moves, a longer one is at the balloon at once, and the rows change at once |
| Haptic | None |
| Primary | **Play/Pause** (56 pt, ink) |

#### 4.6.10 Report sheet (a comic, or a picture)

| Line | Standard |
| --- | --- |
| HIG rule | Sheets; Text fields |
| VoiceOver | 1. **Report Spice Market** or **Report this picture** (header). 2. The reasons, the web's list in its order, each a selectable row · "Selected" when chosen. 3. **Add details** (optional) · the text. 4. **Send** · — · "Sends your report to DreamStream." 5. **Cancel**. For a picture, "Page 5" or "Cover" comes after the header. After sending, for a picture: "Thanks. We'll look at it." announced |
| Rotors and actions | None |
| AX5 | Full height; Send stays above the keyboard |
| Voice Control | "Send", "Cancel", "Details"; each reason by its words |
| Keyboard | Reasons (↑ ↓) → Details → Send; ⌘Return sends; Escape cancels |
| Contrast | K1; the field edge K5 |
| Motion | The sheet |
| Haptic | `.error` when a report could not be sent; none otherwise (the words confirm it) |
| Primary | **Send** |

#### 4.6.11 Block question

| Line | Standard |
| --- | --- |
| HIG rule | Alerts (a confirmation, with Cancel on every device) |
| VoiceOver | 1. **Block this creator?** 2. "You won't see comics from the creator of Spice Market again. They aren't told." 3. **Block**. 4. **Cancel**. Then "Creator blocked. Undo is on the screen." is announced. Signed out there is no question: the menu has **Hide this comic** and **Sign in to block a creator** |
| Rotors and actions | None |
| AX5 | Buttons stack |
| Voice Control | "Block", "Hide", "Cancel", "Sign in" |
| Keyboard | Cancel is the default (Return); Escape cancels |
| Contrast | The system sheet |
| Motion | The system's |
| Haptic | None |
| Primary | **Block**, in the destructive role |

#### 4.6.12 Sign-in sheet

| Line | Standard |
| --- | --- |
| HIG rule | Sign in with Apple (prominence, never smaller, no scrolling); Sheets; Managing accounts |
| VoiceOver | Chooser: 1. The reason line (header). 2. **Continue with Apple** (the system button's own label for `.continue`). 3. **Continue with Google** · — · "Opens Google in a secure browser sheet." 4. **Continue with email** · — · "Shows email and password." 5. **Terms**, **Privacy** (links). 6. **Close**. Email step: 1. **Back**. 2. **Email** · the address. 3. **Password** · secure, **Show password** (then **Hide password**). 4. **Forgot password?** · — · "Opens a secure web page." 5. The verification area (§ 4.6.13) when it needs the person. 6. **Sign in**. 7. **Create account** · — · "Opens a secure web page." Errors are announced once and focus moves to the field that fixes them |
| Rotors and actions | Headings; on Password: Show password |
| AX5 | The reason line wraps first; Terms and Privacy go below the fold; the three rows stay above it, each growing to two lines. Email step: **Sign in** is in the page over **Create account**, not in a bar, and everything scrolls clear of the keyboard |
| Voice Control | "Apple", "Google", "Email", "Close", "Back", "Sign in", "Forgot password", "Create account", "Show password" |
| Keyboard | Chooser: Apple → Google → Email → Terms → Privacy → Close. Email step: the keyboard is in Email on arrival, or in Password when the email is already there; with VoiceOver or Switch Control it waits; Email → Password (Return moves on, then signs in) → Show password → Forgot password? → Create account → Terms → Privacy → Sign in in its bar → Back; where Sign in is in the page, it comes before Create account. Escape closes the sheet from the chooser, goes Back from the email step |
| Contrast | Our rows: label K1, edge K5; the provider buttons are the providers' |
| Motion | Sheet detents; the email step pushes within the sheet; Reduce Motion cross-fade |
| Haptic | `.success` when signed in; `.error` on a refused sign-in |
| Primary | Chooser: none of ours (the provider buttons are exempt, B4). Email step: **Sign in** (ink) |

#### 4.6.13 Verification area

| Line | Standard |
| --- | --- |
| HIG rule | Web views (content inside a sheet) |
| VoiceOver | A container **Verification** · — · "Checks that you're a person." Inside, the widget's own controls. When it needs the person: "One more step: confirm you're a person." announced and focus moved into it |
| Rotors and actions | None |
| AX5 | Grows to the widget's own height (at least 72 pt) and scrolls with the sheet |
| Voice Control | The widget's own label |
| Keyboard | Tab enters the web content; Shift-Tab leaves it |
| Contrast | The provider's widget; the area's caption K3 |
| Motion | Expands with a short ease; Reduce Motion instant |
| Haptic | None |
| Primary | None |

#### 4.6.14 Finish your signup

| Line | Standard |
| --- | --- |
| HIG rule | Sign in with Apple (do not ask again for what the person declined); Text fields; Date pickers |
| VoiceOver | 1. **Finish your signup** (header). 2. **First name** · the value · "Optional" when the provider gave none (O17). 3. **Last name** · — · "Optional". 4. **Username** · the value · the web's rule in words. 5. **Date of birth** · "Not set" or the date · "We use this to set up the right studio for your age." 6. The Hide My Email line (static text) when the address is a relay. 7. **Agree to the Terms** (switch) · on or off, and **Read the Terms** (link). 8. **Finish** |
| Rotors and actions | None |
| AX5 | Labels above fields; Finish stays above the keyboard |
| Voice Control | "First name", "Last name", "Username", "Date of birth", "Agree", "Terms", "Finish" |
| Keyboard | Fields in order (Return moves on) → Date of birth → Agree → Terms → Finish; ⌘Return finishes |
| Contrast | K1, K3, field edges K5, the switch K7 |
| Motion | The date picker's sheet |
| Haptic | `.success` after Finish; `.error` on an inline failure |
| Primary | **Finish** |

#### 4.6.15 Two-step code

| Line | Standard |
| --- | --- |
| HIG rule | Text fields (one-time code); Managing accounts |
| VoiceOver | 1. **Enter your code** (header). 2. "Enter the 6-digit code from your authenticator app." 3. **Code** · the digits · "6 digits. The last one sends the code." 4. **Verify**. 5. **Lost your phone? Use a recovery code**. 6. **Use a different sign-in**. Recovery mode: **Recovery code** · the text, **Use recovery code** |
| Rotors and actions | None |
| AX5 | Stacked; the field full width |
| Voice Control | "Code", "Verify", "Recovery code", "Different sign-in" |
| Keyboard | The field is focused on arrival; the sixth digit, or Return, verifies; Escape is Use a different sign-in (it signs the half-finished session out) |
| Contrast | K1; the field edge K5 |
| Motion | None |
| Haptic | `.success` when verified; `.error` on a wrong code |
| Primary | **Verify** |

#### 4.6.16 Create account and Forgot password (Safari sheet)

| Line | Standard |
| --- | --- |
| HIG rule | Web views (`SFSafariViewController`); Managing accounts |
| VoiceOver | Safari's and the web page's own. On closing, the sign-in sheet announces "Confirm your email, then sign in here." and moves focus to Password with Email filled in |
| Rotors and actions | Safari's |
| AX5 | Safari and the web page follow the system text size |
| Voice Control | Safari's "Done" |
| Keyboard | Safari's; Done closes |
| Contrast | The web page's tokens (the same pairs as K1, K3); Safari's controls tinted ink |
| Motion | The system's modal presentation |
| Haptic | None |
| Primary | The web page's own (Create account, Send reset link) |

#### 4.6.17 Welcome-back gate

| Line | Standard |
| --- | --- |
| HIG rule | Modality (a full-screen decision that cannot be dismissed) |
| VoiceOver | 1. **Your account is set to be deleted on 12 January 2027** (header; focus starts here). 2. The web's words for what is hidden and what returns. 3. **Keep my account**. 4. **Continue deleting** · — · "Signs you out." |
| Rotors and actions | None |
| AX5 | Stacked, buttons full width |
| Voice Control | "Keep my account", "Keep", "Continue deleting" |
| Keyboard | Keep → Continue deleting; Return is Keep; no Escape |
| Contrast | K1; the button label K6 |
| Motion | Cross-fades in; Reduce Motion the same |
| Haptic | `.success` when the server confirms Keep; none on arrival |
| Primary | **Keep my account** |

#### 4.6.18 Before you create

| Line | Standard |
| --- | --- |
| HIG rule | Requesting permission; Sheets |
| VoiceOver | 1. **Before you create** (header). 2. The three lines of § 10.5 as a list. 3. **Read how we handle your data** (link). 4. **Continue**. 5. **Not now**. Under-13 account: 1. **Before you create** (header). 2. "A grown-up needs to say yes before you make a comic." 3. **Ask a grown-up** · — · "Sends a request to a grown-up." 4. After asking: "Waiting for a grown-up" (status). 5. **Not now** |
| Rotors and actions | None |
| AX5 | Stacked |
| Voice Control | "Continue", "Not now", "Ask a grown-up", "Read" |
| Keyboard | Return is the primary; Escape is Not now |
| Contrast | K1, K3, K6 |
| Motion | The sheet |
| Haptic | None |
| Primary | **Continue**; for an under-13 account, **Ask a grown-up** |

#### 4.6.19 My comics list

| Line | Standard |
| --- | --- |
| HIG rule | Lists and tables; Refresh content controls; Tab bars |
| VoiceOver | 1. **Filter, All** · — · "Changes which comics show." 2. **New comic** · — · "Asks what your story is about." 3. **Account** (as § 4.6.1). 4. **My comics** (header). 5. Each card, one element: **Spice Market. Needs you. Drawing, 9 of 12 pages.** · "Edited 3 minutes ago" · "Opens it in the studio." Without a connection the hint is "Opens the comic to read." for a published comic kept on this device, else "Needs a connection". Actions: **Read**, **Next step** (named by the card, "Next: review the plan"), **Open in New Window** (iPad and Mac) and **Keep offline** or **Remove download** for a published and listed comic, **Share link** and **Copy link** or **Share…**, **Delete** (only where the comic can be deleted now). The buttons on the card, "…" among them, are left out while VoiceOver runs, as the actions have them all. While the run accessory follows the comic: **Spice Market, drawing page 3 of 8.** A deleted comic: "Comic deleted" |
| Rotors and actions | Headings; a custom **Needs you** rotor that jumps between comics that need the person; the card actions above |
| AX5 | The card restacks: the words first, the title beside "…" and never under it, the cover under them, buttons full width below one another; the stage marks become one line of words |
| Voice Control | New comic: "New comic", "Plus", "Add". Filter: "Filter". Each card: its title; "Next", "Read", "Share", "More" (with several cards on screen also "Read <title>", "Share <title>", "More for <title>") |
| Keyboard | New comic → Filter → cards, each with "…", Next, Read and Share after it → tab bar. ⌘N New comic |
| Contrast | Titles K1; status and edited time K3; the "Needs you" tag K2; the bar's track at least 3:1 against the card |
| Motion | Cards change in place; reordering only after a read, never under the finger; Reduce Motion: no reordering animation |
| Haptic | None; `.error` when a comic could not be deleted |
| Primary | None in the list (a filled button per card would break B4); the Next step is a bordered ink button |

#### 4.6.20 My comics detail column (iPad, Duo inner display, Mac)

| Line | Standard |
| --- | --- |
| HIG rule | Split views |
| VoiceOver | 1. The title (header). 2. **Stage 3 of 5: Drawing** (one element). 3. The status line. 4. **Next: review the plan** · — · "Opens the studio at that step." 5. **Read**. 6. **Open in New Window** |
| Rotors and actions | Headings |
| AX5 | The larger cover moves under the text; buttons full width |
| Voice Control | "Next", "Read", "New window" |
| Keyboard | From the list, → or Tab moves into the detail; Return is Next |
| Contrast | K1, K3 |
| Motion | The system split view; Reduce Motion as the system |
| Haptic | None |
| Primary | **Next: …** (ink) |

#### 4.6.21 Workspace: native frame and placeholder

| Line | Standard |
| --- | --- |
| HIG rule | Modality (full-screen task); Web views; Launching (placeholders) |
| VoiceOver | Placeholder: "Opening Spice Market" announced once, and "Still opening." after 8 s and "This is taking longer than usual." after 20 s once each, politely; from then on its words and **Try again** can be reached too. Before bridge v2: **Close Studio** first in order, · — · "Back to My comics." Error state: the calm line, **Try again**, **Close Studio**. After the web paints, the web's own order; the native frame adds nothing else |
| Rotors and actions | The web's own |
| AX5 | The placeholder's text wraps and its picture gives way; the cross of the floating Close stays inside its circle, and a long press shows it large with "Close Studio"; the studio gets `textScale` (§ 6.4) |
| Voice Control | "Close Studio", "Close", "Try again" |
| Keyboard | ⌘W and Escape reach the web first (§ 2.4); Tab enters the web content |
| Contrast | Placeholder K1 and K3 on paper; the floating Close is a system glass button |
| Motion | The system's full-screen cover; the studio fades in over the placeholder in 0.25 s, at once with Reduce Motion. The swipe that closes it follows the finger (§ 2.4); with Reduce Motion nothing follows, and it closes as the finger lifts |
| Haptic | `.error` when a file cannot be saved (§ 6.1); otherwise the web's map through `haptics.play`, with `.success` when a run the person approved has started |
| Primary | None; after 20 s and in the error state, **Try again** |

#### 4.6.22 Run accessory

| Line | Standard |
| --- | --- |
| HIG rule | Tab bars (the bottom accessory) |
| VoiceOver | One element: **Spice Market, drawing page 3 of 8** · — · "Returns to the studio." Settled: "Spice Market, 8 pages drawn", or "Spice Market needs you", announced politely once, also where the line itself shows the next step. No announcement per page, and none for a run that goes without a word (§ 2.5) |
| Over the reader | The words are one element: **Spice Market, 8 pages drawn**, then **Open** · "Opens this comic in the studio.", then **Close notice**. Announced politely once, only while Read to me is quiet; the focus stays where it is. Reduce Motion: it fades (§ 2.5) |
| Rotors and actions | None |
| AX5 | The words alone, on up to two lines, without the comic's title; the thumbnail hides above AX3 |
| Voice Control | "Studio", and the comic's title |
| Keyboard | Focusable after the tab bar; Return opens |
| Contrast | System glass with the system's primary label colour (the system keeps it legible) |
| Motion | A numeric text transition on the count; Reduce Motion none |
| Haptic | None |
| Primary | None |

#### 4.6.23 Account sheet

| Line | Standard |
| --- | --- |
| HIG rule | Managing accounts; Lists and tables (grouped); Sheets |
| VoiceOver | 1. **Account** (header). 2. **<First and last name>, @<username>** · "Using Sign in with Apple". 3. **Usage left** · "62%" (in the payer's words, § 8.9). 4. **Reading**. 5. **Notifications**. 6. **Downloads** · "3 comics, 120 MB". 7. **Hidden comics** · "1", and **Blocked creators** · "2" (once the server can block). 8. **Help**. 9. **Terms**, **Privacy**, **Acknowledgements**. 10. **Sign out**. 11. **Delete my account**, always; off with "Needs a connection" while there is no answer. 12. The app's version, and how long the person's own copy opens. 13. **Done**. On the Profile page: **Your photo** or **No photo yet** (image), **Change photo** or **Add photo**, **Remove photo**, then the fields; "Photo saved", "Photo removed" or what went wrong is announced. Signed out: **Sign in**, Reading, Downloads, Help, Terms, Privacy, the version, Done |
| Rotors and actions | Headings (one per group) |
| AX5 | Values move under their labels |
| Voice Control | Each row by its title; "Done" |
| Keyboard | ↑ ↓; Return opens a row; Escape closes |
| Contrast | Rows K2 (ink on the raised group); values K4 |
| Motion | The sheet; rows push their pages |
| Haptic | `.error` when the photo could not be changed; none otherwise |
| Primary | None; signed out, **Sign in** (ink) |

#### 4.6.24 Usage page

| Line | Standard |
| --- | --- |
| HIG rule | Lists and tables; Progress indicators |
| VoiceOver | 1. **Usage left** · "62%, updated 2 minutes ago". 2. A gauge with the same value (one element with the line above, not two). 3. **Buy on the web** (§ 4.6.30) only where § 8.4 allows. Young creator: **Drawing time left** · "62%" and "Ask a grown-up for more". Own key: "Your own key pays for drawings". Admin: "See usage on the web" (link). An update is announced politely: "Usage updated" |
| Rotors and actions | None |
| AX5 | The gauge goes under the words |
| Voice Control | "Usage", "Buy on the web" |
| Keyboard | In order |
| Contrast | K1, K3; the gauge's track and fill are ink steps at 3:1 or more (K5) |
| Motion | The value changes in place with a numeric transition; Reduce Motion none |
| Haptic | `.success` when a purchase lands (§ 8.4) |
| Primary | None |

#### 4.6.25 Reading page

| Line | Standard |
| --- | --- |
| HIG rule | Toggles; Lists and tables |
| VoiceOver | 1. **Sync my reading progress** · on or off · the web's consent words, and "Asks first." while it is on. 2. **Clear reading history** · — · "Asks first." 3. **Reader settings** |
| Rotors and actions | None |
| AX5 | The consent words wrap under the switch |
| Voice Control | "Sync", "Clear history", "Reader settings" |
| Keyboard | Space toggles; Return opens |
| Contrast | K1, K3, the switch K7 |
| Motion | None |
| Haptic | None |
| Primary | None. Clear reading history, and turning sync off, confirm in an action sheet with the destructive role; with sync on, Clear says that it clears the account's places too |

#### 4.6.26 Notifications page

| Line | Standard |
| --- | --- |
| HIG rule | Notifications (managing); Toggles |
| VoiceOver | 1. **Notify me about** · "All updates", "Only when needed" or "Off". 2. **Show comic titles** · on or off · "Shows titles and covers on the Lock Screen." 3. **Badge** · on or off. 4. **Live Activities** · on or off (M3). When the system permission is off: "Notifications are off in Settings." and **Open Settings** (it opens `openNotificationSettingsURLString`) |
| Rotors and actions | None |
| AX5 | Labels above the picker; hints wrap |
| Voice Control | "Notify me", "Show titles", "Badge", "Live Activities", "Open Settings" |
| Keyboard | In order; Space toggles; ← → change the picker |
| Contrast | K1, K3, switches K7 |
| Motion | None |
| Haptic | `.selection` on the level picker |
| Primary | None |

#### 4.6.27 Downloads page

| Line | Standard |
| --- | --- |
| HIG rule | Lists and tables; Toggles |
| VoiceOver | 1. Each comic: **Spice Market** · "42 MB" · "Opens the reader.", then **Remove**; its cover is passed over. 2. **Total** · "120 MB". 3. **Remove all** · — · "Asks first." 4. **Download on Wi-Fi only** · on or off. 5. **Keep up to** · "1 GB". Pages that came ahead while a comic was read count towards **Total** and **Keep up to**. They are the first to go when room is needed. |
| Rotors and actions | On a row: Remove (also swipe to delete) |
| AX5 | The cover stands above the title, the size under it |
| Voice Control | "Wi-Fi only", "Keep up to", "Remove", "Remove all" |
| Keyboard | In order; Delete removes the selected row |
| Contrast | K1, K4 |
| Motion | Rows remove with the system's animation; Reduce Motion as the system |
| Haptic | None |
| Primary | None. Remove all confirms with the destructive role |

#### 4.6.28 Blocked creators page

| Line | Standard |
| --- | --- |
| HIG rule | Lists and tables |
| VoiceOver | Each row: **The creator of Spice Market**, then **Unblock** · — · "Shows their comics again." Empty: "You haven't blocked anyone." |
| Rotors and actions | On a row: Unblock |
| AX5 | Unblock moves under the row's words |
| Voice Control | "Unblock" |
| Keyboard | ↑ ↓; Return is Unblock |
| Contrast | K1 |
| Motion | The system's row removal |
| Haptic | None |
| Primary | None |

#### 4.6.29 Help page

| Line | Standard |
| --- | --- |
| HIG rule | Lists and tables |
| VoiceOver | 1. **Contact us** · — · "Writes an email." 2. **Report a problem** · — · "Writes an email." |
| Rotors and actions | None |
| AX5 | Wraps |
| Voice Control | "Contact", "Report a problem" |
| Keyboard | In order |
| Contrast | K1, K3 |
| Motion | None |
| Haptic | None |
| Primary | None |

#### 4.6.30 Buy on the web row

| Line | Standard |
| --- | --- |
| HIG rule | Buttons; App Review 3.1.1(a) and 3.1.3 (US storefront) |
| VoiceOver | **Buy on the web** · — · "Opens dreamstreamstudio.ai in Safari. What you buy shows up here." |
| Rotors and actions | None |
| AX5 | Full width; the note wraps under it, never truncates |
| Voice Control | "Buy on the web", "Buy" |
| Keyboard | Return opens Safari |
| Contrast | Label K1; border K5; the note K3 |
| Motion | None |
| Haptic | None |
| Primary | None: it is bordered, never filled (it spends) |

#### 4.6.31 Delete my account sheet

| Line | Standard |
| --- | --- |
| HIG rule | Sheets; App Review 5.1.1(v) |
| VoiceOver | 1. **Delete my account** (header). 2. Young creators: "Ask a grown-up before you do this." 3. The web's lines (`deletionCopy`). 4. **Type DELETE to confirm** · the text. 5. **Delete my account** · — · disabled: "Type DELETE first." 6. **Cancel** |
| Rotors and actions | None |
| AX5 | Full height; the button stays above the keyboard |
| Voice Control | "Confirm", "Delete my account", "Cancel" |
| Keyboard | The field → Delete → Cancel; Escape cancels |
| Contrast | K1, K3, field edge K5 |
| Motion | The sheet |
| Haptic | `.error` with each new problem; none otherwise (the person is signed out after; no celebration) |
| Primary | **Delete my account**, in the destructive role |

#### 4.6.32 Sign out confirmation

| Line | Standard |
| --- | --- |
| HIG rule | Action sheets |
| VoiceOver | "Sign out? Comics you kept offline from your account will be removed from this iPhone." **Sign out**, **Cancel** |
| Rotors and actions | None |
| AX5 | Stacked |
| Voice Control | "Sign out", "Cancel" |
| Keyboard | Cancel is the default; Escape cancels |
| Contrast | The system sheet |
| Motion | The system's |
| Haptic | None |
| Primary | **Sign out**, in the destructive role |

#### 4.6.33 Notification soft ask

| Line | Standard |
| --- | --- |
| HIG rule | Notifications (asking at the right moment); Sheets |
| VoiceOver | 1. "Want a notification when your pages are drawn?" (young: "Want a buzz when your comic is ready?"). 2. **Notify me** · — · "Then iPhone asks to allow notifications." 3. **Not now** |
| Rotors and actions | None |
| AX5 | Stacked; the sheet goes to the large detent |
| Voice Control | "Notify me", "Not now" |
| Keyboard | Return is Notify me; Escape is Not now |
| Contrast | K1, K6 |
| Motion | A medium-detent sheet |
| Haptic | None |
| Primary | **Notify me** |

#### 4.6.34 First-run card

| Line | Standard |
| --- | --- |
| HIG rule | Onboarding (brief, skippable) |
| Place | Under the comic of the day and above the other shelves; first only while the Library has no such comic. It never moves while it shows |
| VoiceOver | 1. **Make your own comic** (header). 2. "Turn an idea into a comic in a few minutes." 3. **Get started** · — · "Asks you to sign in." 4. **Dismiss** · — · "Hides this card." |
| Rotors and actions | On the card: Dismiss |
| AX5 | Text above, the button as wide as the card below; the cross stands beside the words with the card's own room around it |
| Voice Control | "Get started", "Dismiss", "Close" |
| Keyboard | Get started → Dismiss |
| Contrast | K1, K3 on the raised card (K2) |
| Motion | It leaves with a fade; Reduce Motion instant |
| Haptic | None |
| Primary | None. **Get started** is outlined; the filled control is **Read** of the comic above it |

#### 4.6.35 "Isn't available any more" state

| Line | Standard |
| --- | --- |
| HIG rule | Feedback (calm, one way forward) |
| VoiceOver | Focus moves to "This comic isn't available any more." (announced), then **Go to the Library** |
| Rotors and actions | None |
| AX5 | Wraps |
| Voice Control | "Go to the Library", "Library" |
| Keyboard | Return goes to the Library |
| Contrast | K1, K3 |
| Motion | Cross-fade in |
| Haptic | None |
| Primary | **Go to the Library** |

#### 4.6.36 Widgets (M3)

| Line | Standard |
| --- | --- |
| HIG rule | Widgets (rendering modes, privacy, tap targets) |
| VoiceOver | Continue reading: **Continue reading, Spice Market, page 4 of 12**. Needs you: **2 comics need you: Spice Market, Night Train**. Lock Screen accessory: **2 comics need you**. A private comic with Show comic titles off: "Your comic" |
| Rotors and actions | None (each widget, or each row of the medium size, is one tap target) |
| AX5 | The medium Continue reading shows one comic instead of two; text uses system styles and may shrink to the system's minimum, never past it |
| Voice Control | The widget's name |
| Keyboard | n/a (Home Screen) |
| Contrast | Full colour: K1 on paper; accented, tinted and clear: the system's rendering |
| Motion | Content transitions only when the app writes new data |
| Haptic | None |
| Primary | None (the whole widget is the tap) |

#### 4.6.37 Live Activity (M3)

| Line | Standard |
| --- | --- |
| HIG rule | Live Activities |
| VoiceOver | Lock Screen: **Spice Market, drawing page 3 of 8, started 9:41** (or "Your comic" when titles are off). Compact: "3 of 8". Minimal: "Drawing". Done: "8 pages drawn" |
| Rotors and actions | None (no buttons) |
| AX5 | The system's text styles; the progress bar stays |
| Voice Control | "DreamStream" |
| Keyboard | n/a |
| Contrast | K1 on paper; the progress fill K9 (the spark, its one allowed place) |
| Motion | A numeric transition on the count; Reduce Motion as the system |
| Haptic | None of ours; the system's alert on a Needs you update |
| Primary | None |

#### 4.6.38 Control Center controls (M3)

| Line | Standard |
| --- | --- |
| HIG rule | Controls |
| VoiceOver | **Continue reading** · — · "Opens DreamStream." **New comic** · — · "Opens DreamStream." |
| Rotors and actions | None |
| AX5 | The system's |
| Voice Control | Their titles |
| Keyboard | n/a |
| Contrast | The system's |
| Motion | The system's |
| Haptic | The system's |
| Primary | None |

### 4.7 Small touches (options, each with its cost)

The bar asks for the small things too. Each is an option; the column says what it costs and when it would land.

| # | Touch | What it is | Cost | Recommended |
| --- | --- | --- | --- | --- |
| a | Rating prompt | `requestReview` only after a person's second premiere; never during a run, a gate or a sheet; never for young creators; at most the system's own limit | An afternoon | Yes, 1.0 |
| b | Tips (TipKit) | One tip each for the hidden gestures: tap the middle for controls, double-tap a panel to see it closer (with a tap at the side for the next one), fold to turn. Shown once, the one about panels only where a panel comes closer, never over a price, never while VoiceOver is on | One or two days | Yes, M2 |
| c | Notification sounds | The web's two chimes (Ready and Needs you) as notification sounds, under 30 seconds, mixed quietly | A day, and the owner's yes on the sounds | Yes, with push |
| d | Smart App Banner | The `apple-itunes-app` meta tag on `/c/` pages, so a reader in Safari can open the same page in the app. An App Clip for shared links is a later option (larger work) | An hour of web work once the App Store id exists | Yes, at 1.0 |
| e | "Shared with You" shelf | A Library shelf of comic links people sent in Messages (the SharedWithYou framework) | Two to three days and an entitlement | Later (M3) |
| f | SharePlay "Read together" | Two people read the same comic in step, with Read to me | A week or more; new testing | Later |
| g | Apple Pencil drawing sheet | A PencilKit sheet that hands a drawing to the studio through the bridge (`media.pick` with a drawing source) | A week, plus web work to accept it | M3 or later |

---

## 5. The native reader and the Table read

### 5.1 Presentation

- Full screen over everything, with a zoom transition from the tapped cover (`matchedTransitionSource` and
  `.navigationTransition(.zoom)`); Reduce Motion cross-fades.
- **Immersive**: a tap in the middle hides and shows the chrome; hidden chrome also hides the status bar and the home
  indicator. Chrome returns on any VoiceOver focus or keyboard use.
- **Buttons that stay**: with **Keep the buttons on screen** in Reader settings (off at first) the bars stay when a
  page turns and when a column scrolls, and a tap in the middle does nothing. The pages are laid out in the room
  between the bars, as with VoiceOver and Switch Control. A vertical comic stays one column: a page that is asked for
  begins under the top bar, and a step passes over nothing. The spot being read stays when the switch changes.
- **The screen's rest**: with **Keep the screen on** (on at first) the screen stays lit while Read to me plays, and
  for ten minutes after the last sign of a person: a touch in the reader or on a sheet over it (except on a page the
  system draws in its own process, such as Safari or the share sheet), a key, a VoiceOver or Switch Control action, a
  page they turned, a pause by hand, or coming back to the app. A page the voice turns is no sign. So after the sleep
  timer, the end of the book or a pause nobody comes back to, the device dims and locks as it is set. The next sign
  begins the ten minutes again. It is one wait on the device, never a request.
- Top bar: Close (an ✕, leading), title, Edition menu ("Edition: Hindi"), ⋯ (Share this page, Keep offline, Reader settings,
  Report, Block this creator, Open in browser; in the owner's reader Reader settings, and Report this picture once the
  server takes such reports). The chrome buttons use the system glass button style over the page.
- Bottom bar: one row of 44 pt with an arrow at the left, the page control ("Page 4 of 12", level with the arrows,
  over a thin track that takes no room), Read to me, the transcript and an arrow at the right. The order is the same
  in every book. Only what the arrows do, the track and the finger on it follow the book's reading direction: in a
  right-to-left book the left arrow is Next. A tap on the page control shows every page; a finger that drags along it
  scrubs, with the track as wide as the row and the page under the finger above it. A row of 700 pt or more keeps that
  track open. At the ends of the book Previous or Next stays, faint.
- **The way back**: after a jump with the page track, the list of pages, Home or End, or a tap on the clock, a quiet
  button with an arrow stands on top of the bottom bar: "Back to page 5", "Back to the cover", or "Back to the end"
  after a jump away from the End card. One page or one spread is no jump, and neither is Read again. It shows and goes
  with the bars, and a tap on the clock brings them up. It leads to the page the person was on, in a vertical comic to
  the exact height, and that is kept as the reading place. A second jump keeps the first place. It goes with the next
  ordinary turn or scroll by a page, the voice's own turn included, when it is used, or when another comic or edition
  opens; no timer takes it away. At the largest text it wraps to two lines.
- In a book with two chapters or more, the list of pages has each chapter's name over its pages (a heading for
  VoiceOver), the track in use has a small ink mark where each one starts, and the page above the finger says its
  chapter.
- On a published comic's cover the page control says the rating, "Cover · Rated PG-13", and "Cover" alone where the
  words do not fit. VoiceOver says both.
- While Read to me's bar shows, the row lies on it as one panel, with only the page control and the transcript in it.
  With **Keep the buttons on screen** the two arrows stay in it as well, where the bar has no page buttons of its own.
  The bars hide when the reading starts and are back when it ends; with VoiceOver, Switch Control or Keep the buttons
  on screen they stay, and so they do while the bar only waits for Play (§ 5.9).
- Read to me's bar takes its room from the page and never lies over it: a page shown whole moves up, and gets smaller
  only where it has to. Whether two pages stand side by side, and whether a page scrolls, does not change for the bar.
  Bars that always stay take their room in the same way, the navigation bar at the top too.
- Night and Day rooms follow the system appearance by default; **Background** in Reader settings can fix one.

### 5.2 Turning pages

| Input | Behaviour |
| --- | --- |
| Swipe | Follows the finger; commits past a third of the width or on a quick flick; springs back otherwise |
| Tap the outer quarter | Turns forward or back (mirrored for right-to-left books) |
| Tap the middle | Shows or hides the chrome; nothing while the person keeps the buttons on screen |
| Double-tap a panel | It fills the screen, anywhere on the page. At the side the first tap has turned the page at once, and the second takes that back: the reading place, a look inside and a finished comic stay as they were. Away from a panel, on a panel as wide as the screen, and while Read to me is on, the page zooms at the finger |
| Then tap the outer quarter | The next panel or the one before, in reading order, through both pages of a spread; after the last one the page turns and its first panel comes closer. Panels as wide as the screen, and pages without panels, show as the whole page, and the next tap goes on |
| Double-tap again, or Escape | The whole page. A swipe, a pinch, a drag, the Pages grid, a chosen page and Read to me end it too, and so does the last panel of the book |
| Pinch | Zooms; while zoomed, a swipe pans and never turns |
| Keyboard | ← →, Space and ⇧Space (by panel while one is close), Page Up and Page Down, Home and End. While Read to me plays, Space pauses and resumes and ← → move by line (§ 2.10) |
| VoiceOver | Three-finger swipe turns (`accessibilityScrollAction`); the page change is announced, "Page 5 of 12" |
| Fold to turn (iPhone Duo) | Opt-in, one turn per completed fold, forward only (built; Decided) |

**In a vertical comic** (§ 5.5) the finger scrolls the column, which hides the bars. A tap at either side, Space and
Page Down go on by most of a screen, ⇧Space and Page Up go back, and ↑ ↓ scroll a little; ← →, Home and End go to pages.
A page that is asked for (the page control, the Pages grid, Previous and Next, a link, Read to me, the kept place) comes
with its top to the top of the screen. A pinch or a double tap zooms at the finger, and a second double tap goes back to
the full width with the same spot in the middle. A tap on the clock goes to the first page and brings the bars up, with
the way back on them (§ 5.1).

**Where they are listed.** Reader settings end with **How to turn and zoom**: one sentence with a glyph for each
gesture (without the glyph at the accessibility text sizes) of the comic that is open, for pages or for a column. The
tap in the middle is left out where the buttons stay. With VoiceOver on it lists the three-finger swipe, the
two-finger double tap and the rotor's actions instead. With a keyboard connected it adds the keys. In Account it has
both sets, "Comics with pages" and "Comics that scroll". A right-to-left book does not change the sentences.

### 5.3 Page-turn styles

The web has four, listed in this order everywhere: Flip (default), Paper, Slide, Fade. The reader's own pick on this
device wins, else the creator's, else Flip, the web's precedence.

| Style | Native rendering |
| --- | --- |
| Flip | The page swings from the spine (a 3D rotation of up to 28° with a slight scale), 0.45 s, the web's curve |
| Paper | The system page curl (`UIPageViewController` with `.pageCurl`), which follows the finger; a soft `.impact` as it crosses the commit point |
| Slide | Horizontal paging |
| Fade | A 0.28 s cross-fade |

Reduce Motion changes the page at once in every style. Low Power Mode turns Paper and Fade into Slide, as the web does on
a low-power device. No haptic on a normal turn.

### 5.4 Never blank

- The next page is decoded before its turn starts; a tapped turn waits up to 0.3 s for it, then shows its 480-pixel
  stand-in; a failed image never holds a turn.
- A page that is not on the device asks for its 480-pixel copy and its full file together. The copy stands in, with its
  balloons, until the full file replaces it in place. When the full file does not come the copy stays and the app asks
  again quietly; a page has failed only when it has neither.
- A page can be read before its picture is there. Until something of it shows, VoiceOver reads "Page 5 of 12", "The
  picture is still loading." and the page's words, each in its own language, with the actions of a finished page. The
  page is the same element all along, so the focus stays when the picture comes. A page without words says only its
  number and that the picture is loading.
- A page that failed offers **Show transcript** beside **Try again** whenever it has words, with and without a
  connection. At the accessibility text sizes its note is words and buttons only, one under the other, and scrolls
  between the bars.
- The list of pages and the page row's preview ask only for the 480-pixel copies.
- Make one page behind and two ahead ready to show. Cellular: one ahead. Without a metered connection the files of the
  pages after them come onto the device too, without being decoded (§ 5.11). Low Data Mode: the page on screen in its
  1080-pixel copy, the pages beside it as 480-pixel stand-ins, and the full file once somebody zooms, reads panel by
  panel or keeps the comic. The pictures in a page's frames have no smaller copies, so there they wait until the page is
  on screen. A comic kept offline keeps the full files only. When the connection goes, a page is shown from the best
  copy that is still here.
- In a vertical comic the pages in sight, one behind and two ahead are prepared, also on cellular and in Low Data Mode,
  where the neighbours are 480-pixel stand-ins. Pages further away give up their pictures and keep their place. A long
  page is decoded as wide as it is shown, within 24 MB. Where the app draws the words itself, a page looked at from
  close by is drawn again where that makes it sharper, within 18 MB. A page that fails says so in its own place, and the
  others still scroll.
- Images are downsampled with ImageIO to the screen's pixel size; a window of three decoded pages. In the background
  only the pages on the screen stay decoded. The others stay too while Read to me plays, in Low Data Mode, and for a
  comic that leaves nothing on this device: they would have to be downloaded again.

### 5.5 Spreads, orientation and webtoons

- iPhone portrait: one page. Landscape: one page fitted to the height, or a spread when both pages are readable.
- iPad, Mac, iPhone Duo inner display: spreads when wide enough, with the web's spread rules (cover alone, right to left
  respected, an unpaired last page). A book with a page design pairs as its page numbers do: page 1 stands alone after
  the cover, or the cast's page (§ 5.8) in its stead, and Previously… goes beside that page. Back to one page keeps the
  exact page.
- Strips never pair.
- A vertical (webtoon) comic is one column that scrolls: the cover, the pages and the End card under one another without
  gaps, as wide as the screen up to 700 pt and in the middle beyond that. The page at a line in the upper part of the
  screen is the one being read. The comic is finished once the End card fills more than half of the screen that can be
  seen: what the transcript's sheet or Read to me's bar covers does not count. Every page
  keeps its place from the first moment, by its own shape or by that of the other pages, and what is being read stays
  still when a page above it turns out taller or shorter. A page whose picture turns out longer than its blank is read
  from its top; somebody who scrolled back up to it sees its end. In another edition a page keeps its place until the
  new picture is there. Turning the screen or changing the text size keeps the page and how far down it the reader was.
  There is no panel by panel, and the page-turn style has no effect.
- With VoiceOver or Switch Control a vertical comic is read page by page like any other. A page shows whole where that
  leaves it three quarters of the width it could have; elsewhere it fills the width up to 700 pt and scrolls.
- iPhone Duo partly folded: lettering and controls stay out of the folding region; book pose shows facing pages;
  tabletop pose shows the art above and the transcript or Read to me bar below.

### 5.6 Editions and the transcript

- The Edition menu lists editions by English names ("Hindi", "Telugu"). Choosing one changes only the lettering, keeps
  the page, plays `.selection`. Every control stays English.
- **Transcript**: a sheet on iPhone, a side panel on iPad and the Duo's inner display; the page's words as a script,
  panel by panel in reading order, each line under the name of whoever says it and marked with its language, Dynamic
  Type. The line being read is marked, and any line offers Copy and Read from here. While Read to me is on, playing or
  paused, a tap on a line reads from there; while it is off a tap does nothing, so no voice starts by accident. At
  accessibility text sizes the transcript opens under the page by default, since lettering inside art cannot grow. The
  cast's page (§ 5.8) has the names there, each with its role. Its head has the page's name, Previous page, Next page,
  Play or Pause, and Done, so a whole comic can be read in it. Play also starts a reading, from the page shown. At the
  End card the transcript steps aside by itself, as a sheet, beside the page or under it, and it is back in the size it
  had on the way back to a page; in a vertical comic both happen once the column lies still. The list of pages,
  settings, a report and the reader's other sheets only step in front of it. The choice to have it open changes only
  when the person closes it or opens it: turning the phone or choosing another text size can put the words in another
  place, and they stay open there. The Transcript button, tapped while the sheet has stepped aside for another
  one, keeps it open. In a vertical comic a sheet at half height counts as covered: a tap or a key goes on by the part
  that can be seen, and Read to me brings the panel into that part. No page changes its size for it.

### 5.7 The End card

"The End", the title and who made it: the author's own credits where the comic has them, else "By …". Under that
"Starring Mira, Tara and Bo", the lead and supporting cast, six at most. Then the next story: the next issue when the
comic belongs to a series, the next story of its collection, or else one from the same shelf. It is never rated above
the comic just read, never a hidden one and never one the Library's Kids-friendly filter leaves out; a next issue that
was read before is still the next. When the next issue is not out yet, the card says "Issue 4 arrives Fri, Dec 18" in
the place of a story from the shelf, with **Add to Calendar** and **See the series**; without a day it says "Issue 4
is still to come" and offers no calendar. That shows only when the creator shows upcoming issues. Once the day has
passed, the series is asked again before anything is said; offline, a day that is still to come and in memory is
shown. A comic that names its series asks that series' page once, near its last page, so the next issue is there also
when the Library does not know it; a story opened from its collection's page leads to the next one there. The card
reads in three levels. First that next story or issue, with the card's one filled button; where there is neither,
**More from the Library** is that button. Then **Read again** and **Share**, side by side and outlined. Last, as plain
rows without an outline, **Start a comic like this** when the look may be borrowed (the web's rules; signed out, the
sign-in comes first) and **More from the Library**, and under them, quietly, **Report or hide**. A row is a button
over its whole width. Nothing on it spends.

A comic of the person's own that is not published says how far it is drawn ("4 of 12 pages are drawn"; "The End" once
all are), and one filled button leads on: the next step in the words of its card in My comics ("Next: review the
estimate") while that list is current, else **Open in the studio**, and **Back to the studio** when the studio lies
under the reader. It opens the studio at that step and starts nothing. Without a connection it is dimmed, with "Needs
a connection" under it, and comes on by itself; Back to the studio always works. **Read again** stands under it. The
cross in the bar and Escape close. (The app has no Like on this card yet.)

The card fits a common iPhone without scrolling at the default text size: the next story's cover takes the room the
words and buttons leave, down to 96 pt; after that the cast's line goes, and the credits stay. At the accessibility
sizes everything shows and the card scrolls. "Hidden on this iPhone" stands above the bottom bar, where the way back
after a jump (§ 5.1) and the tips stand. There is room for one: the note goes first, then the way back, then a tip.

### 5.8 Composed pages

Balloons over the art, and a cover's title over its picture, are drawn by the app: it runs the web's own lettering code
on the device, so both look the same, and paints the page with its words in one picture. A page never shows without its
words, and its letters stay sharp when somebody comes closer.

Panels in frames, overlays and the pages of a book with a page design are drawn whole the same way: the app asks for the
pictures the page names, paints them with their frames, words, paper and page numbers as one picture, and shows it once
all of them are here. Turning, zoom, facing pages, panel by panel, Read to me and Keep offline work as on any page. The
words under a story page's drawing are part of that picture too; the transcript has them at the person's own text size.
When one picture does not come, the page says so and Try again asks for what is missing.

A book whose author introduces the cast has the page **Meet the cast** after its cover, with up to six figures and their
names and roles. It has no number: it says its name where another page says "Page 3 of 12", stands alone among facing
pages as the cover does, and is never in Look inside. A link, a kept place and a report know it as the cover.

An issue whose author tells the story so far has the page **Previously…** before that one, with the author's words in the
comic's own language. It has no number either, and among facing pages it never parts two pages of the story.

The app cannot draw a page in motion, with a sticker from the web's library or an effect newer than the app, or with
more than 24 lines or 3,000 letters over its art. Such a page shows its drawing with **Read original layout**, which
opens the first-party reader at that page inside the app; without a connection it says **Show transcript** instead. It
never opens by itself, and the other pages stay the app's. The chrome stays native (Close, Edition, ⋯), and VoiceOver
still reads the transcript.

### 5.9 Read to me and the cast's recordings

**What plays** (Decided):

- **Read to me** on any comic, with the web's narration order: the cover's title and tagline, "Meet the cast" and the
  names where the book has that page, then each page's panels in Guided View order, each panel's lines in order; a
  steady voice per character seeded from its id; whispers softer and slower, shouts quicker; sound effects skippable.
  Previously… is read on screen, not aloud. Only the device's own voices; nothing is sent anywhere.
- **The narrator's voice** is the best one installed for the language (Automatic), or the one the person picks in
  Reader settings: one choice per language, kept on this device, from the next line on. It reads captions and titles.
  Characters keep their own voices; only the one who had the chosen voice takes the narrator's old one.
- **Readers hear the cast**: when the author published recordings, each line plays its recording for the edition being
  read (`doc.castAudio.editions[edition][lineKey]`, resolved through the snapshot's `urls`), fetched just ahead of the
  line, and falls back to the device voice when absent or failing.

**The whole book** (Recommended; it is the web's behaviour, and today's native narrator stops at the end of a page):

- After the last line on the pages in view, the page turns by itself after a short breath; a wordless page holds 2 s;
  after the last line the book goes to the End card and stops. There, and only then, **Read the next one to me** opens
  the next story and reads it aloud; nothing starts by itself.
- A turn the person makes takes over: reading carries on from the first line of the page they turned to.
- Scrolling a vertical comic by hand is the exception. While the page of the line being read is still partly in sight,
  the voice keeps its line, and only the page number and the kept place follow the finger. Once the person has let the
  column come to rest without that page, the reading goes along, to the first line that is in sight there. While they
  are still scrolling away, the voice does not turn to its next page: it waits for the column to come to rest, for about
  four and a half seconds at most. Turning the phone, resizing the window or opening the transcript beside the pages
  never moves the reading. A tap at the side, a key, the page control and the list of pages take it along at once; a tap
  or a key that only comes back to the voice's own page leaves it at its line. When
  VoiceOver comes on, the pages are turned one by one, and the reading goes to the page shown. At the End card the voice
  waits, and scrolling back lets it go on with the same line.
- In a vertical comic a reading starts where the person looks: at the first line whose panel is not off the top. On a
  page that is one panel, or where no panel is measured, the line's balloon counts. With everything off the top it is the
  page's last line whose place is known, and where none is known the page's first line.
- New words for the same comic (sound effects switched, a refreshed comic) keep the line, whatever page is shown. After
  a relaunch the reading of a vertical comic is back on its own line, also when another page shows, and Play brings its
  page into sight.
- Changing the edition pauses on the current line; Play continues in the new edition.
- The balloon or caption being spoken gets an ink ring (no colour), whole and without its tail. The app knows its place
  from drawing it, also offline. Where it does not (lettering that is part of the art, words set under a drawing, the
  former language's picture while the new one is on its way) the ring stands round the panel, and a page that is one
  panel has none.
- A page shown whole eases to the panel and stays there for all its lines. On a page longer than the screen and in a
  vertical comic, a panel that fits is brought into sight as a whole; in a taller one, and on a page that is one panel,
  the page scrolls just as far as the balloon needs. Where no balloon is known, the rest of a panel taller than the
  screen, or of a page that is one panel, comes into sight once, about halfway through its lines. When the person
  scrolls, it stays where they put it until the next page is read. The voice's own next page does not pull the column
  when the person already has it at the reading line, though a panel there that is not all in sight still comes into
  sight.
- With Reduce Motion the ring changes place at once, a page shown whole never moves, and a longer one is at the balloon at
  once. With Follow the panels off, only the ring moves.
- The bar: a thin line for how much of the book is read; the line under way with its speaker's name, the AirPlay route
  picker and Stop; under them speed (0.75×, 1×, 1.25×), Previous line, Play and Pause (56 pt), Next line and the sleep
  timer, which can also stop after this page. On a phone held upright these five are all, evenly spaced and each at
  least 44 pt: a tap at the side or a swipe turns the page, and the reading goes along. From 560 pt of width, and on a
  phone on its side, the bar has buttons for the previous and the next page too; at the accessibility sizes they are
  in its More menu. With a keyboard, while it plays, Space pauses and resumes and ← → move by line; when it stops, the
  keys turn pages again.
- A line longer than its place in the bar moves along with the voice by whole rows, the row being read on top. A finger
  that scrolls it stops that until the next line, or until the edition changes, which starts the line at its top again.
  With VoiceOver on it stays at its top.

**A picture book opens with the bar ready**, and so does any comic whose author chose it: on the first line of the page
shown, silent, with the reader's bars up. In a vertical comic that line moves along with the scroll. Until Play nothing
is read or fetched, other apps' sound goes on, the lock screen stays as it was, and the arrows and Space turn pages. The
bar does not open where the page would lose more than a tenth of its width to it and be small (a phone on its side), on
a phone at the accessibility text sizes, in Look inside, with VoiceOver or Switch Control on, in a comic without words,
or where a reading was asked for or came back. The End card shows without it. Somebody who closes it in a comic is not
shown it there again: a Library comic keeps that on this device until the reading history is cleared or the comic is
withdrawn or unlisted, any other until the app ends.

**One audio pipeline** (Recommended): synthesize device speech to audio buffers with
`AVSpeechSynthesizer.write(_:toBufferCallback:)` and play them, and the cast's clips, through one `AVAudioEngine` player.

| Option | For | Against |
| --- | --- | --- |
| **Synthesized buffers through one engine** | The app is a real audio player: playback continues with the screen locked and Now Playing works the same for device voices and recordings; one place for rate, interruptions and routes | A little more code than `speak(_:)` |
| `AVSpeechSynthesizer.speak(_:)` directly | Least code | Developers report speech pausing when the screen locks and speech-only playback not reliably owning Now Playing; could not be confirmed either way on an Apple page |

**Lock screen and Now Playing**:

- Audio session `.playback` with mode `.spokenAudio`, and the `audio` background mode in `UIBackgroundModes` (missing in
  today's build).
- Now Playing: title = the comic's title; artist = the byline when the author shows it, else "DreamStream"; album =
  "Read to me" or "Table read"; artwork = the cover, in its 1080-pixel copy; elapsed and total when known. For a private
  comic (the owner's reader, the Table read) the title and cover follow Show comic titles (§ 7.5): off, it reads "Your
  comic" with the app mark as artwork. Public comics show their title, as anywhere else.
- Remote commands: play, pause, toggle; next and previous **track** move by line; change playback rate offers 0.75, 1 and
  1.25; skip by seconds is off (lines are the unit).
- Pages turn in the background as the reading moves on, so unlocking shows the page being read.
- Interruptions: a call or another app's audio pauses on the current line; when it ends with "should resume", it resumes
  that line (today's build stops). Unplugging headphones pauses.
- When nothing plays, the session is deactivated with `.notifyOthersOnDeactivation`, so other audio resumes.
- While VoiceOver speaks, Read to me pauses: one voice at a time.

### 5.10 The owner's Table read

- **Read** on a My comics card or in Search opens a comic that is not published in the native reader: the pages drawn so
  far, their words, and Read to me. The app asks the server for the comic once (`GET /api/comic/projects/:id/reading`,
  README § 2.1), and again only when the person does something that needs a new link: each lasts a few minutes. A changed
  comic keeps the page and the edition. A single page that only the web can draw shows its drawing and **Open in the
  studio**. When that is every page, or the answer cannot carry the whole comic, it opens in the studio at its Read tab.
- Read to me there plays the recordings that are current, through § 5.9's pipeline, and the device's voice reads every
  other line. Without a metered connection the whole edition is fetched while the voice reads, otherwise twenty lines
  ahead, in memory only, so it goes on with the screen locked; a pause fetches nothing more. The lock screen says "Your
  comic", and "Table read" under it.
- Its last page leads on (§ 5.7): to the comic's next step in the studio, in the words of its card in My comics, or
  back   to the studio when it lies under the reader. It opens a place and starts nothing; what costs something is
  still   approved in the studio. If the studio was opened over the reader meanwhile, the button says **Open in the
  studio** until   My comics has read its list again.
- Nothing of it is written to this device: no offline copy, no Handoff, no reading place on other devices, and the
  reader does not come back with it after a relaunch. It has no web page, so there is no Share and no Open in browser;
  its place is **Open in the studio**. Words copied from it stay on this device.
- **Making it stays in the web studio** (Decided, owner decision 23): the person sees the cast, the line count, the
  length and the cost, and nothing is recorded until **Approve**. Recasting or editing re-records only changed lines,
  cost first. Governed people see the cost as a share of usage. The app never offers Table read on its own surfaces.
- **Listening is native**: the studio's **Listen** sends `reader.open { comicId, mode: "tableRead" }` (§ 6.3), and the
  native reader opens over the studio and starts, so it keeps going on the lock screen, as owner decision 30 asks. Read
  full screen sends it with `mode: "read"`. The app reads the comic before anything shows; when it cannot show it, the
  studio's own reader opens instead. Close brings the studio back as it was.
- The ⋯ menu holds Reader settings, and **Report this picture** (§ 4.4) once the server takes such reports.
- A recording in progress is a run: the run accessory and, in M3, the Live Activity show "Recording the table read — 34
  of 120 lines".

### 5.11 Offline reading

| Option | For | Against |
| --- | --- | --- |
| **Recommended: an automatic page cache for the comic being read, plus explicit Keep offline (M2)** | Reading on a plane just works for the comic you opened; Keep offline for the next ones; one place in Account to see and remove | Storage to manage: a cap and a list |
| Explicit only | Predictable storage | People find out too late |
| None | Simplest | Breaks the contract's offline page cache |

- Stored in Caches (or Application Support marked `isExcludedFromBackup`), per account; a signed-out reader's copies are
  separate.
- Keep offline shows the size first, uses a background download session started by the person's tap, and respects
  "Download on Wi-Fi only". A series is kept as a whole with one question and one note at the end.
- While a published comic from the Library is open, its next four pages come onto the device before they are shown.
  After two turns, by hand or by the voice, or about 20 seconds, the rest of the open edition follows, one file at a
  time: the pages after the current one first, then the ones before. Only without a metered connection, Low Data Mode or
  Low Power Mode, and only while the comic is on the screen. Never from Look inside, for an unlisted comic, for one that
  is hidden here or whose creator is blocked, or for the person's own. After eight files in a row that do not come it
  waits for the next turned page.
- Pages that came ahead do not make a comic Kept offline. They count towards Keep up to. When room is needed, other
  comics' pages that came ahead go first, then the comics kept from reading, the oldest first, and last those of the open
  comic. A comic the person asked to keep never goes to make room for them.
- Nothing downloads for a comic that is not open, unless the person asked for it.
- Checked whenever the comic is next opened online and on the next online return: a withdrawn or held publication, or a
  rating above the limit, removes the copy at once ("This comic isn’t available any more."). The check on the online return
  only takes away: a copy whose comic has new pages stays as it is until the comic is opened.
- Withheld pages are never stored.
- Balloons over the art are drawn on the device, so they need no connection. A comic with pages that only the web's layout
  draws (§ 5.8) is kept as its art and its words. The question before the download and the line on its page say so, and
  each such page offers its transcript while there is no connection.
- An author's "downloads off" setting: § 12, O9.

### 5.12 Screen standard: reader

| Line | Standard |
| --- | --- |
| HIG rule | Full-screen immersive content; gestures with button equivalents; toolbars; Playing audio; iPhone Duo reserved regions |
| VoiceOver | 1. **Close** · — · "Back to the Library." 2. The title (header). 3. **Edition, Hindi** (§ 4.6.5). 4. **More** · — · "Share, keep offline, settings, report." 5. The page, one element: **Page 5 of 12** · the page's words in reading order, each run in its own language, after "The picture is still loading." as long as nothing of it shows · "Swipe up or down to turn." After a jump, before the bottom bar: **Back to page 5** · — · "Goes back to where you were.", announced once. 6. **Previous page**. 7. **Page 5** (the page control) · "of 12" · "Shows every page." (adjustable). 8. **Read to me** · — · "Reads this comic aloud." 9. **Next page**. The bottom bar has the same order in every book, from left to right; in a right-to-left book its first button is Next page and its last is Previous page. Page changes are announced politely; chrome returns on any VoiceOver focus |
| Rotors and actions | A **Pages** rotor; Headings; on the page: Next page, Previous page, Read to me or Stop reading, Show transcript, Zoom to panel (each panel in turn). Two fingers tapped twice play and pause Read to me while it is on; a two-finger scrub closes the comic |
| AX5 | Chrome to AX5 with titles over two lines; the transcript opens under the page by default; Read to me controls 44 pt (Play 56 pt) |
| Voice Control | Close: "Close", "Done". ⋯: "More". Edition: "Edition", "Language". Read to me: "Read to me", "Play". Previous and Next: "Previous", "Next", "Back", "Forward". Page control: "Pages", "Page 5". Transcript: "Transcript", "Words". After a jump: "Back to page 5" |
| Keyboard | Close → Edition → More → page → bottom bar. ← → Space ⇧Space Page Up/Down Home End turn (by line while Read to me plays; ← → and Space by panel while one is close; in a vertical comic Space, Page Up/Down and ↑ ↓ scroll); ⌘E, ⌘T, ⌘R; Escape goes back from a panel to its page, else it closes, as ⌘W does |
| Contrast | Chrome: system glass with ink labels (K1); the reader's own focus ring K8 on paper and the HUD pair K8 over the Night room; art opts out of Smart Invert |
| Motion | The comic's turn style; the view eases to a panel in 0.55 s; a vertical comic slides to a page that is asked for in 0.35 s, and fades to one that is far; Reduce Motion instant |
| Haptic | None on a normal turn or a panel; soft at the Paper commit point; light on a completed fold; `.selection` on an edition |
| Primary | None (the page is the content) |

---

## 6. The embedded web studio and the bridge

### 6.1 What is native around it

- **One web view, kept warm** (Recommended). One `WKWebView` serves the workspace while the app runs; switching comics
  is a route change inside the web app, not a reload. The app never releases it itself: iOS ends a page nobody sees when
  it needs the room, and the page then reloads at its place with the words the person had not sent yet.
  Today's build has two (Studio and My comics), each loading the whole web app.
- **Load nothing before the studio is asked for.** Two seconds after a launch with somebody signed in, the app makes
  the web view and loads no page, not even an empty one: loading the studio itself would read from the backend before
  anyone asked. Its process starts with the first page. Starting it earlier, with a script and no page, is built and
  comes in only if a real iPhone shows that it saves a fifth of a second or more.
- **The web content process ends** (the system reclaims memory): reload the same URL once, silently, behind the
  placeholder; the web's own catch-up restores the comic. Only a second failure shows the calm line from § 4.5.
- **Page-level HTTP failures** never show a raw status code. 502, 503 and 504 are a waking backend: retry quietly after
  1, 2, 4, 8 and 15 seconds (the web's delays), then the calm line.
- **A load nobody answers** counts as a dropped connection after 20 s and is tried again in the same way. No quiet try
  begins later than a minute after the person asked; Try again and a connection that comes back start a new minute. A
  page that has begun to arrive is never cut off.
- **JavaScript panels**: `alert`, `confirm` and `prompt` from the studio's main frame become native alerts (confirm is
  built).
- **`mailto:`, `tel:`, `sms:`** open the system composer or `openURL`; they are not silently cancelled.
- **Files come out through the share sheet**: a PDF, zip, web page, GIF, QR picture or calendar file the studio saves
  opens the system's share sheet under the comic's name (Save to Files, Print, AirDrop, Mail, and Save Image for a
  picture), and closing it leaves the studio as it was. After 2 s of waiting a capsule says "Preparing your file…",
  announced once. Files come one at a time in the order they were asked for, and wait while another system sheet is up.
  A file that cannot be saved, or of which nothing comes for a minute, says "Couldn't save that file." with "Try again."
  The app keeps no copy: a file goes when its sheet closes, and with it whatever is on its way when the workspace closes
  or its person signs out.
- **The keyboard never covers the composer**: the web view resizes with the keyboard and the web keeps its composer in
  view.
- **Drag and drop**: images dropped on the workspace reach the web's own drop handling.
- **Sign-out** clears the comics site's website data (Decided); switching accounts starts a fresh handoff.

**No seams** (Recommended; each is checked on a device before M1 ends):

- **(a) Never the web's sign-in form inside the app.** When the studio finds it has no session, or an `auth.handoff`
  fails or is refused, it sends `auth.required` (web to app, bridge v2) instead of showing its own sign-in page. The
  app answers with the native sign-in sheet ("Sign in to open this comic."), then a fresh `auth.handoff` follows. Until
  bridge v2, a refused handoff shows the native placeholder's calm line with **Try again**, never the web form.
- **(b) Account lives in one place.** Inside the app, `app.context` (`embedded: true`) makes the studio hide its own
  Sign out, account settings and Delete my account. Any link to them sends `nav.account`, which opens the native
  Account sheet over the workspace.
- **(c) Links open where they belong.** A `/c/` link inside the workspace opens the native reader over it (navigation
  policy plus the universal link table, § 2.7), never inside the web view. A read-only share link and other hosts open
  in an in-app Safari sheet.
- **(d) One permission prompt, not two.** WebKit's media-capture request
  (`requestMediaCapturePermissionFor`) is answered with `.grant` for the first-party studio main frame on the comics
  host once the system's camera or microphone permission is granted; it stays `.deny` for any other frame or origin,
  and for the published reader. Today's `WebStudioView.swift` answers `.prompt`, which adds WebKit's own per-session
  prompt on top of the system one.
- **(e) No white flash.** The web view's background and `underPageBackgroundColor` are paper in both modes, and the
  view is not opaque (`isOpaque = false`) until the first paint, so the placeholder shows through instead of white.
- **(f) No browser feel.** Link previews off (`allowsLinkPreview = false`); callouts and text selection off on the
  studio's chrome (the web's CSS, text fields and the conversation keep selection); page zoom off for the chrome
  (the studio's own zoom on art stays, and the system's Zoom accessibility feature always works); `viewport-fit=cover`
  with the safe-area insets honoured; WebKit's back-forward swipe off (`allowsBackForwardNavigationGestures = false`;
  it is on in today's build).
- **(g) Keys reach the web first.** Escape and ⌘W go to the web; native closes the workspace only when `nav.state`
  last reported `canGoBack: false` and `modalOpen: false` (§ 2.4).

### 6.2 Bridge v1, from the person's point of view (Decided)

| Message | What the person experiences |
| --- | --- |
| `bridge.hello` | Nothing; the studio learns the version and actions |
| `auth.handoff` | Nothing: the studio signs in without a second sign-in. Tokens never travel in bridge messages |
| `media.pick` | The system photo picker (multi-select to the web's limit, no permission prompt) or the camera. Images are converted to JPEG at the web's size cap (a handmade book asks for more of a photo, which has the table around the page), and **location metadata is removed before the web receives them** (photos of children's drawings should not carry where they were taken) |
| `mic.request` | The system prompt only after the person taps the mic, with the purpose string already in the app |
| `haptics.play` | The web's names (`selection`, `light`, `medium`, `success`) mapped onto § 9.3; an unknown name plays nothing |
| `share.open` | The system share sheet with rich link metadata |
| `app.context` | Nothing visible: the studio hides web-only chrome ("Get the app"), hides Google sign-in, and sends eligible US purchases to Safari |

### 6.3 Bridge v2 (Recommended; IOS-2)

Same envelope as v1: each request has an ID and completes once with `success`, `cancelled`, `unavailable` or `denied`;
`bridge.hello` reports version 2 and the actions; the web keeps working with a v1 app.

| Message | Direction | Payload | Why |
| --- | --- | --- | --- |
| `nav.leave` | web → app | `{}` | The studio's back control at its root closes the workspace |
| `nav.state` | web → app | `{ canGoBack, modalOpen }`, sent on every route change and whenever a sheet, menu or dialog opens or closes | The left-edge swipe goes back inside the studio or closes the workspace; Escape and ⌘W close the native workspace only when both are false |
| `nav.account` | web → app | `{}` | A link to Sign out, account settings or Delete inside the studio opens the native Account sheet |
| `auth.required` | web → app | `{ path }` | The studio has no session (or a handoff failed): the native sign-in sheet, then a fresh `auth.handoff` for that path |
| `dictate` | web → app | `{ lang? }`; answers `{ text }` | Dictation by Apple's on-device speech recognition (§ 6.6) |
| `media.ack` | web → app | `{ mediaId }` (the `id` the app put on the delivered file; the envelope's own `id` is the request's) after the web has stored what `media.pick` delivered, or no longer needs it | The app deletes its temporary copy (§ 6.7) |
| `bridge.hello` (extended) | app → web | adds `{ pendingMedia: n }` | After a quiet reload, the studio offers "Add the 12 pages you scanned?" (§ 6.7) |
| `notify.ask` | web → app | `{ reason: "approved_run" }`, after the first successful Approve | The native soft ask (§ 7.5); the app answers `success` / `cancelled` / `unavailable` (already answered) |
| `run.state` | web → app | `{ comicId, runId, kind: "pages" \| "cover" \| "table_read" \| "translate", state: "started" \| "progress" \| "settled", done, total, needsYou }` | The run accessory (§ 2.5) and, in M3, starting a Live Activity on `started` while the app is visible (§ 7.6) |
| `reader.open` | web → app | `{ comicId, mode: "read" \| "tableRead", page?, lang? }` | The owner's reader and Table read in the native player (§ 5.10) |
| `alerts.mute` | app → web | `{ muted: true }` while notifications are on | The web's in-page chime and toast stay quiet when the app will notify, so nobody hears both |
| `app.context` (extended) | app → web | adds `{ storefront: "USA" \| other \| null, canBuyLink: boolean, textScale, embedded: true, dictation: "native" \| "keyboard" }` | The web renders buy and top-up links only when allowed (§ 8.6); Dynamic Type reaches the studio (§ 6.4); the studio hides its own account controls (§ 6.1 b) and its browser-speech dictation option (§ 6.6) |

The verification page (`turnstile-native.html`) also gains `state:"interactive"` (§ 3.4).

### 6.4 Text size in the studio

Dynamic Type does not reach a web page by itself.

| Option | For | Against |
| --- | --- | --- |
| **Recommended: the app passes `textScale` in `app.context`, and the embedded studio scales its type tokens** | Chrome text follows the person's setting; layouts were built for the web's own text-size control | Web work (IOS-2) |
| The app sets `pageZoom` from the text size | No web work | Scales everything, including art and hit areas; breaks layouts |

### 6.5 What moves native later

Owner decision 30: the studio stays web until it settles, then its busiest paths move native. Criteria for a path to
move: unchanged on the web for at least 6 weeks, used on most sessions, and it neither prices nor approves (money and
the Director stay in one place). In order:

1. **M2 · Handmade capture**: the system document camera (VisionKit) captures many pages in one go with edge detection,
   offered beside the photo library; the web's bench still cleans and straightens (W4 asks whether pre-flattened pages
   are welcome). Pages there is no room for are kept on the device for a day, and the notice names them. The next time
   the studio asks for the camera, the menu offers "Add the 6 pages you scanned" first, or "Add 4 of the 6 pages you
   scanned", also when the camera is turned off in Settings. New leftovers take the place of older ones only after the
   person agrees.
2. **M3 · Run progress**: a native progress view of a running book (pages landing, "While you were away"), reading the
   attach stream, used by the accessory and the Live Activity's tap target.
3. **1.0 under § 11.1's option A (M3 under B) · The owner's reader and Table read listening** (§ 5.10).
4. **Later · Pages board, read-only**: browse pages and their states natively; any redraw opens the web.
5. **Later · The conversation composer** (text, dictation, photos) with the web still rendering the Director's cards.
6. **Last, only with a server-rendered quote contract · Approve cards.** Never a Swift price.

### 6.6 Dictation inside the studio

The studio's own dictation downloads a large on-device speech model into the page. Inside a phone's web view that risks
the web content process being ended for memory, mid-idea.

| Option | For | Against | Cost |
| --- | --- | --- | --- |
| **A. A `dictate` bridge action backed by Apple's on-device speech recognition (Recommended)**: the studio's mic button sends `dictate`; the app records, transcribes on the device with the Speech framework's iOS 26 analyzer, and returns `{ text }` | No model download in the page; the web process stays small; audio never leaves the device; works offline for installed languages | Needs a speech-recognition purpose string (`NSSpeechRecognitionUsageDescription`) and so possibly a second permission prompt; English-only chrome but the person may speak another language (the analyzer's locale follows `lang`) | IOS-2 (web: send `dictate` when hello lists it); iOS: about a week |
| B. The system keyboard's dictation | Nothing to build; familiar | Only while a text field has focus; no control over the language; the studio's mic button would have to focus the field instead | A small web change |
| C. Keep the web's model | No work | The memory risk above; a large download on cellular | None now, crashes later |

In every option the studio hides its browser-speech dictation choice inside the app (`app.context.dictation`), because
the browser's speech service may send audio off the device. That keeps the privacy label's "Audio Data: not collected"
true (§ 10.3). Whether the iOS 26 analyzer itself asks for speech-recognition permission could not be confirmed on an
Apple page; the purpose string is added either way and the prompt behaviour is checked on a device in M1.

### 6.7 Bridge requests across the background and process end

- Every pending bridge request resolves exactly once with `cancelled` when the web content process ends or the
  workspace closes, so neither side waits forever. One goes on when the workspace closes: photos already chosen still
  reach the page, which stays.
- Photos and document-camera pages already taken are kept by the app in a temporary folder (excluded from backup, per
  account) until the web acknowledges them with `media.ack`. They are cleared after 24 hours, at sign-out and at account
  deletion. The pages of a scan that did not fit are kept in the same folder under the same rules, counted from the
  scan. They belong to the person who scanned them, are never part of `pendingMedia`, and reach the web only when that
  person chooses them from the camera's menu; from then on they are like any other photo. The person is told that pages
  are kept only once the pages and their list are both written; if the device is full, the earlier kept pages stay.
- After a quiet reload, `bridge.hello` reports `pendingMedia`, and the studio offers them again: "Add the 12 pages you
  scanned?" with **Add** and **Discard**. Nothing is uploaded without that tap.
- A recording (dictation or the mic) ends when the app goes to the background; the text heard so far is kept and
  handed to the studio, never shown as an error.

---

## 7. Seamless return

### 7.1 Coming back from the background

On `scenePhase` becoming `.active` after `.background`:

1. **Paint what was there.** No spinner, no placeholder swap, no reload.
2. **One catch-up, in lanes**, mirroring the web's coordinator: first the open workspace or native progress screen (the
   web's `?since=<rev>` read and attach; or the app's own attach for the accessory), then private art renewal, then
   everything else (My comics if older than 30 s, the account's caps, the badge) 1.2 s later. The caps refresh only in this later
   lane, never at launch and never on their own. Hiding again cancels lanes not yet started.
3. **A waking backend is quiet**: retry after 1, 2, 4, 8 and 15 s; "Reconnecting…" only if the first lane still runs after
   2 s.
4. **Report what changed**: one muted line for 10 seconds, announced politely to VoiceOver, once. The studio names the
   pages: "While you were away: pages 3–5 finished". My comics says what two reads of its list prove, after five minutes
   away or more: "Spice Market needs you.", "Spice Market finished 3 pages.", "Spice Market is ready to read." With more
   than one it names the comic that matters most, first one that needs the person, then one that is ready to read, then
   one with finished pages: "Night Market needs you, and 1 more moved on."
5. **Leave the Library alone** unless its catalog is older than 10 minutes or a public link of the person's own comics
   has changed (§ 7.2), and never clear shelves to reload them.
6. **Owed reads**: the deletion status read, when owed, runs in the later lane.
7. **The reader is where it was**: the page on the screen is there at once, and its neighbours are made ready again. In
   the background the app gives up decoded pages, covers and held comics that it can read again at no cost, so the
   system has less reason to end it.

### 7.2 Exactly one catch-up

| On screen | Who catches up |
| --- | --- |
| The workspace | The web only. The app does no project read of its own |
| The run accessory | The app: one attach, which ends at once when nothing is live |
| My comics, Library, Account | The app, per § 7.1 |
| The reader | Nothing, unless the publication changed |

**After publishing.** When a read of My comics shows that a comic got a public link, lost it or has another one, the
Library's list is read once, the next time the Library or Search comes on screen, or at once when the Library is. If
the pages it reads do not hold the new link, one request asks for it by address, at most ten links at once. A comic
that is not listed is not asked for again until its link changes. There is no timer, and no request while the person
is elsewhere.

### 7.3 Network loss

- Native screens use the web's words: "Offline — showing what you had", one muted line under the navigation bar, gone
  when the network returns (`NWPathMonitor`). A network coming back counts as a return: one catch-up.
- The sign-in sheet disables its controls (§ 3.2), and New comic its two ways into the studio, with the story kept (§
  2.2). No tap in My comics opens an empty studio: what is kept on this device opens to be read, and anything else
  says "Needs a connection" (§ 4.2). The reader keeps reading every page that is on this device, also those that came
  ahead; Read to me uses the device voice when a recording is not cached. Inside the workspace the web shows its own
  line; native adds nothing.

### 7.4 A second device

| Surface | What keeps it in step |
| --- | --- |
| My comics | One read on open and on return |
| The workspace | The web's catch-up and its "Updated on another device" line |
| Reading places | Only with sync consent; otherwise per device |
| Notifications | Sent to every registered device; thread id = the comic, collapse id = the comic and kind, so a later one replaces an earlier one. Opening the comic clears that comic's delivered notifications on that device |
| Handoff | Public pages (built) and the open comic |
| Deletion on another device | The next request answers 401; quiet sign-out (§ 3.9); the gate at the next sign-in |

### 7.5 Notifications (Recommended; the server pieces need the owner: IOS-5)

Today the web's alerts (a chime and a toast) run inside the page and stop when it is hidden. Push is new server work. The
backend is awake at the moments work ends, so it can send then: no timer, no silent push.

**When** (§ 11.1): under option A (recommended) push ships in 1.0 with three kinds, Ready, Needs you and Problem; the
other kinds follow in M2. Under option B all of it is M2.

**What is sent** (a fixed phrase, never model-written text, never a price, `$`, usage share or credit word):

| Kind | When | Phrase | Interruption level | Release |
| --- | --- | --- | --- | --- |
| Ready | Pages, the cover or the whole book drawn; a table read recorded | "Pages are ready · <title>"; for a table read, "Your table read is ready · <title>" (young: "Your comic is ready to read!") | Active | 1.0 (A) |
| Needs you | An approval, a question, a plan to review, a look to pick | "<title> needs you" (young: "Your comic needs you") | Active | 1.0 (A) |
| Problem | A run ended with a real failure (never Stop, never a lost connection) | "Something went wrong with <title>" | Active | 1.0 (A) |
| Paused | A run stopped for credit | "Drawing paused · <title>", with no credit word. **Not sent to young creators** | Active | M2 |
| Translated | An edition finished | "Hindi edition ready · <title>" | Passive | M2 |
| Published | A publish finished | "<title> is in the Library" | Passive | M2 |

**Sounds**: the web's two chimes become the notification sounds for Ready and Needs you (§ 4.7 c); Problem uses the
system default.

**The device token never wakes the backend by itself.** `registerForRemoteNotifications` hands the app a token at every
launch; the app keeps a copy in the Keychain and sends it only when it differs from that copy, and only alongside a
request the person causes (opening My comics, an action) or at sign-in. Sign-out unregisters it (§ 3.9).

Rules:

- **Open is the only action**, straight to the place (the approval card, the Pages tab, the premiere). Never Approve,
  Draw, Retry or Publish.
- **Titles never travel through the push service** (Recommended). The server sends generic text ("Your comic is ready")
  with the comic's id and `mutable-content`; a Notification Service Extension adds the title from the app's own cache
  (an App Group) when **Show comic titles** is on. A comic the device has never seen says "Your comic".
- **Show comic titles** is on by default for adults and off for young creators. It is one rule for every place a
  private comic could show outside the app: a private comic's title and cover appear on the Lock Screen, in
  notifications, in Now Playing, in widgets, in Live Activities and in Handoff only when it is on; otherwise they read
  "Your comic" with the app's mark. Live Activity update pushes never carry a title (§ 7.6). Public comics are public
  and show their titles. Gate B18 checks it. Until the app has this switch, Now Playing always says "Your comic" for a
  private comic.
- **No duplicate**: when the comic is on screen, `willPresent` shows nothing. While a Live Activity covers a run, the
  Ready push is folded into the Live Activity's final update (the HIG says not to send both).
- **Badge** on the app's icon: the number of comics that need the person, set by the server with each push and corrected
  when the app reads My comics. A switch in settings. The number on My comics' tab (§ 2.2) does not depend on it.
- **No marketing**, so no marketing opt-in is needed (App Review 4.5.4). Notifications are never required to use the app.

**Asking** (Recommended):

| Option | For | Against |
| --- | --- | --- |
| **An in-context soft ask after the first approved run** (`notify.ask`), then the system prompt only on **Notify me** | The highest-quality yes, at the moment it pays off | One extra tap |
| Provisional (quiet) authorisation | No prompt | People who never said yes find comic alerts in Notification Center |

The soft ask: "Want a notification when your pages are drawn?" **Notify me** / **Not now**. Not now waits until the next
approved run, asks once more, then never again; Account › Notifications keeps the switch and, when the system permission
was refused, an **Open Settings** button that opens `UIApplication.openNotificationSettingsURLString` (the app's own
notification settings).

**Settings** (Account › Notifications, stored on the account so every device agrees): **All updates**, **Only when
needed** (the web's two levels: needs-you and failures only), or **Off**; **Show comic titles**; **Badge**; **Live
Activities**.

### 7.6 Live Activities for a running book (Recommended, M3; IOS-8)

The HIG says Live Activities are for tasks with a defined start and end under eight hours, updated only when content
changes, ended at once, and without ads or sensitive information. An approved run fits exactly.

| Option | For | Against |
| --- | --- | --- |
| **Started on the device while the app is visible; updated and ended by the server through push** | Accurate with the app closed; the server pushes only while it is awake doing the work | Needs IOS-5 and IOS-8 |
| Updated only by the app while open | No server work | Freezes when the app goes to the background: a progress bar that lies |
| None | Nothing to build | Gives up the most visible Apple moment |

Without server updates, do not ship a Live Activity.

**Starting it.** ActivityKit starts an activity only while the app is in the foreground. The app starts one when the
studio reports `run.state` with `state: "started"` while the workspace is on screen. If the person has already left,
none starts: no push-to-start in v1. The title and cover go into the activity's attributes on the device, only when
Show comic titles is on; the server's update pushes carry counts and states, never a title.

| Presentation | Content |
| --- | --- |
| Lock Screen | Cover thumbnail (only when titles are on), the title or "Your comic", "Drawing page 3 of 8", a determinate progress bar, the start time |
| Dynamic Island compact | Leading: the app's mark without a container; trailing: "3/8" |
| Minimal | A progress ring |
| Expanded | As the Lock Screen, larger |
| Done | "8 pages drawn" (or "7 drawn, 1 needs a look"); dismissed after 15 minutes |
| Needs you | "<title> needs you" (or "Your comic needs you"), alerts once, stays until opened or the run ends |
| Paused | "Drawing paused", with no credit word; stays until opened or the run ends |
| Young creators | The title is always off; a run that pauses ends the activity quietly with "Open DreamStream to see your comic" |
| Signed out | Ended at sign-out with no final content |
| Apple Watch, StandBy, CarPlay, Mac menu bar | The system's defaults from the compact presentation |

- **No buttons**: Stop could be pressed by accident, and Approve never leaves the place that shows the cost. Tapping
  opens the workspace at the run.
- **Colour**: ink and paper, with the creation spark allowed on the progress fill only (creation is its one meaning; no
  price appears).
- **Budget**: one low-priority update per landed page; only Done, Needs you and Paused go at high priority with an
  alert. Apple's exact update budget could not be confirmed on an Apple page.
- Turned off in Account › Notifications › Live Activities; the system switch is respected.

### 7.7 Widgets and controls (M3)

No widget, control or intent ever calls `/api` on a schedule: timelines use `.never`, and the app reloads them
(`WidgetCenter.reloadTimelines`) after it writes new data on a return, a push or a read.

| Surface | Content |
| --- | --- |
| Continue reading (small, medium) | Cover and "Page 4 of 12"; medium shows two. A private comic follows Show comic titles ("Your comic" and the app mark when off). Signed out: public places only |
| Needs you (medium) and a Lock Screen accessory | Up to three comics; the accessory shows the count; private titles follow Show comic titles and are also marked `privacySensitive`, so a locked device redacts them. Signed out: "Sign in to see your comics", with no count |
| Control Center controls | Continue reading, New comic (each only opens the app; signed out, New comic opens the sign-in sheet with its reason) |

Every widget supports the accented, tinted and clear rendering modes (§ 1.2).

### 7.8 Acceptance checks for return

1. Approve a 4-page book, lock, wait for it to finish, unlock: "While you were away: pages 1–4 finished", one charge, no
   error line. Repeat after force-quitting: My comics shows "Ready to read" and opening it shows the same.
2. With the workspace open, simulate memory pressure in the background: return to the same comic, no error screen.
3. Return after 2 hours with the backend asleep: cached content at once, "Reconnecting…" only after 2 s, no error.
4. Airplane mode on My comics: cached cards and the offline line; off again: one read, line gone.
5. Delete on the iPhone while signed in on the iPad: the iPad signs out quietly at its next request; signing in on either
   shows the gate; Keep my account brings the comics back.
6. A second device opens a comic changed elsewhere: "Updated on another device …".
7. Read to me through a lock, a phone call and its end: pauses, resumes the same line, Now Playing shows cover and title.
8. Sign in with a Google account that has two-step verification, approve in another app, come back: the sheet is still
   open and sign-in finishes. Repeat with the app's process ended while away: a cold launch shows "Sign-in was
   interrupted. Try again." and nothing secret was kept.
9. An email sign-in that owes a two-step code, force-quit before entering it: the next launch reopens the code step
   before any signed-in screen.
10. A notification tap while the welcome-back gate is up: held until Keep or Continue, then routed (§ 2.7).
11. Cold launch to the Library and leave it for 30 minutes: zero `/api` requests (B6).
12. A private comic's Table read on the lock screen with Show comic titles off: Now Playing reads "Your comic" with the
    app mark (B18).

---

## 8. Payments

### 8.1 The rules (Decided)

- Launch in the US App Store first, with a **Buy on the web** link to the web checkout (owner decision 27).
- In-App Purchase comes before any launch outside the US.
- Governed people (children and anyone on DreamStream's allowance) never see dollars, cents or a way to buy, on any
  platform.
- Paid steps wait for Approve; buying never starts one.

### 8.2 Who can buy today (Open: the owner decides, O1)

- The server treats every account that is not an admin or on its own key as governed.
- Own-key people pay their AI provider directly; their "Top up" opens that provider's page.
- The web's plans and credit-pack screens were removed from the interface in an earlier decision; the checkout routes
  are dormant, so there is no buy page for a person to land on today.

So today nobody who may see a buy link has anything to buy from DreamStream. Owner decision 27 expects a live Buy on the
web link at launch; launching with it switched off follows from there being nothing to sell, but it departs from that
decision, so it is the owner's call (O1), not a default this plan takes:

| Option | What happens | Review risk | Work |
| --- | --- | --- | --- |
| **A. Launch purchase-free, with Buy on the web built and switched off (Recommended, needs the owner's yes)** | Usage is the included allowance; own-key people top up at their provider. Decision 27 lands in two steps: the link is in the build and turns on with a server switch when there is something to buy | Lowest: nothing is sold in the app | iOS builds the link behind the server switch; web adds the `canBuyLink` caps field (IOS-6) |
| B. Name a buyer class now (for example, an adult member buying packs on top of the allowance; not governed, so sees dollars) | Buy on the web shows for them | Medium: App Review may ask for In-App Purchase too (§ 8.3) | Web: a buy page, a pack catalog and the success and return pages (IOS-7); the IAP products ready behind a switch |
| C. Buyers see usage shares instead of dollars | "More drawing time" | Medium | Not recommended: the checkout itself still shows dollars, which bends the money rule |

Everything below is built so A becomes B with a server switch and no app update.

### 8.3 The App Store rule as of December 2026

- **Confirmed** on Apple's App Review Guidelines page: the external purchase entitlements are not required for buttons,
  external links or other calls to action in United States storefront apps (3.1.1(a)); US storefront apps may encourage
  other purchase methods (3.1.3); every other storefront still prohibits such links without an entitlement.
- **Confirmed**: credits bought through In-App Purchase may not expire, and restorable purchases need a restore
  mechanism (3.1.1).
- **Unconfirmed**: whether App Review will also require In-App Purchase beside a US link for a service like this.
  3.1.3(b) (Multiplatform Services) still says items bought elsewhere may be used in the app provided they are also
  available as in-app purchases, with no US exception in its own text.
- **Moving**: a commission on US link-out purchases. After the December 2025 appeals ruling the amount went back to the
  district court; in August 2026 Apple proposed up to 15% (press reports); no fee is set as far as could be found. Plan
  for a fee and a parity rule later: both are server switches in this design.

### 8.4 Buy on the web (US; Decided that it exists, Recommended details)

**Who sees it.** All three must hold; anything else renders nothing (no disabled button, no "not available here" line,
because such a line outside the US is itself steering):

1. The server says this account may see the link: `caps.canBuyLink` (IOS-6). It is false for governed people, young
   creators, accounts scheduled for deletion, and whenever the server switch is off.
2. StoreKit says the storefront is the United States: `Storefront.current?.countryCode == "USA"`, re-checked on
   `Storefront.updates` and each time the screen appears. No answer means no.
3. Someone is signed in.

**Where** (only two places): Account › Usage; and the studio's "not enough" moment, as the secondary action beside **Draw
what fits** (the web renders it there, § 8.6). Never at launch, in onboarding, the Library, the reader, the End card, a
notification, a modal that interrupts, or anywhere a young creator is.

**Look and words.**

| Part | Standard |
| --- | --- |
| Label | **Buy on the web** |
| Symbol | `arrow.up.forward` after the label ("leaves the app") |
| Note under it | "Opens dreamstreamstudio.ai in Safari. What you buy shows up here." Muted, wraps at large sizes |
| Style | Ink, bordered, never filled or tinted; no price, badge, colour or animation beside it (it spends) |
| Size | ≥ 44 × 44 pt, full row width on iPhone; wraps, never truncates |
| VoiceOver | "Buy on the web, button. Opens Safari." with the note as the hint |
| Haptic | None |
| Confirmation | None: one tap opens Safari; the note already says where it goes |

**Out and back.**

```
Account › Usage › Buy on the web
  → POST /api/auth/handoff { to: "main", path: <the buy page> }   (existing one-time sign-in link; the buy path is an owner question, O1)
  → Safari opens it, signed in as the same account
  → the web buy page → checkout → "Added to your account" + Back to the app
  → https://comics.dreamstreamstudio.ai/app/return?to=usage   (universal link, followed only from the person's tap)
  → the app, on the screen the person left; one read of usage; the Usage row updates in place
```

**The way back.** A universal link opens the app only when the person taps it: not from a redirect or a script, and
not on a domain the person has chosen to open in Safari. So the web's success page shows **Back to the app** as a plain
link to `/app/return?to=usage`, and `/app/return` itself (if Safari loads it instead of the app) is a plain page with a
**Back to DreamStream** link and one line: "You can close this tab and go back to the app." It never redirects by
script. Going back through the app switcher works too (below).

| Step | Standard |
| --- | --- |
| Why Safari, not an in-app browser | Saved cards, Apple Pay on the web, passkeys and the person's sign-in live there; a universal link back works from Safari; an in-app browser keeps separate cookies |
| A slow handoff | Progress inside the button for up to 2.5 s (a waking backend); then Safari opens the plain buy page and the person signs in there, which names who is signed in |
| While away | A `purchaseStartedAt` marker in memory and scene storage only; nothing on the network |
| Back by the button | The app routes to the screen the person left and reads usage once |
| Back by the app switcher | The return catch-up reads once anyway; with the marker set it reads usage too |
| Landed | The Usage row updates in place (toasts are not an iOS pattern), VoiceOver announces "Your purchase is ready. Usage updated.", `.success` haptic. If they came from a credit card, it offers its step again with a fresh check; nothing runs by itself |
| Not landed yet | "Your purchase is on its way. It shows here as soon as it lands." Read again at the next return or action, never on a timer; the marker clears on success or after 30 minutes |
| Cancelled | The web says "Nothing was bought"; the app shows nothing |

### 8.5 Own-key top-ups

The provider's own funding page is a third-party purchase, not DreamStream's. In the US storefront it follows the same
look ("Opens <provider> in Safari"), with no alert; outside the US it is not rendered at all. Entering one's own key buys
nothing from DreamStream; the review notes say so.

### 8.6 Inside the embedded studio

The web renders buy, top-up and provider-funding links only when `app.context` reports `storefront: "USA"` and, for
DreamStream purchases, `canBuyLink: true` (IOS-2). Otherwise it renders none of them. The app's navigation check on billing
hosts stays as a backstop and cancels silently. Today's "Billing unavailable … United States App Store storefront" alert
and the "Open …?" confirmation go: naming another storefront's options is a steering risk, and the note already says
where the link goes.

### 8.7 In-App Purchase, before any launch outside the US (Decided that it comes first; Recommended design; IOS-9)

| Product | Type | Only if |
| --- | --- | --- |
| Usage packs (small, medium, large) | Consumable | The web sells the same packs (one catalog) |
| A plan, monthly and yearly, in one subscription group | Auto-renewable | The owner sells a plan on the web |

**Ledger rules**: usage bought through In-App Purchase never expires (3.1.1), so it has its own non-expiring bucket;
the allowance is spent first (Recommended); web-bought packs become non-expiring too, for parity. Governed people and
young creators never load products: the app does not call `Product.products(for:)` for them, so no price exists in their
app.

**StoreKit 2 flow**:

1. At launch, listen to `Transaction.updates` and process `Transaction.unfinished`.
2. The server issues each account a random `appAccountToken` (a UUID, never the account's own id, new after a deletion);
   purchases use `.appAccountToken(token)`.
3. `.success(.verified(transaction))`: send the signed transaction to the server, which verifies it with Apple's App Store
   Server Library (signature chain, bundle id, environment, the token is this account's), credits by `transactionId`
   exactly once, and answers with the new usage. Only then `transaction.finish()`. A sleeping or unreachable backend
   leaves it unfinished, retried at the next launch or return; never on a timer.
4. `.pending` (Ask to Buy or a bank check): "Waiting for approval"; never unlocks early.
5. `.userCancelled`: nothing.

**Server notifications** (App Store Server Notifications V2, one endpoint): reconcile `ONE_TIME_CHARGE`, `SUBSCRIBED`,
`DID_RENEW`; on `REFUND` remove the unspent part (never below zero) and say so in one line at the next read;
`REFUND_REVERSED` restores it; renewal failures update the plan in the payer's words; `RESCIND_CONSENT` ends that
account's in-app sessions at the next contact. `CONSUMPTION_REQUEST`: no consent is collected in v1, so no answer. A
sleeping backend answering 503 is fine: Apple retries, and notification history recovers anything missed.

**Edge cases**: a subscription belongs to the account on its original transaction; another DreamStream account on the same
Apple Account sees "This Apple Account's plan is linked to another DreamStream account" and **Manage subscription**,
never a grant. **Restore purchases** in Account (`AppStore.sync()`). **Request a refund** (`beginRefundRequest`). Before
deleting an account with an active Apple subscription, the delete sheet says billing continues through Apple and offers
**Manage subscription** (`showManageSubscriptions`) first, as Apple's deletion guidance asks. Family Sharing off.

**Prices**: StoreKit's `displayPrice` is the one figure not from the DreamStream price sheet, and Swift never computes
it. Same usage per pack on web and App Store; enrol in the Small Business Program before the first purchase. When
In-App Purchase arrives, the US gets both: In-App Purchase as the in-app path, Buy on the web as a secondary link of
equal or lesser prominence.

**The "More usage" screen** (native; eligible buyers only; reached from Account › Usage and the studio's "not enough"
moment, the same two places as Buy on the web):

- Each product's `displayPrice` from StoreKit, with the billed amount as the most prominent price element (for a plan,
  "$4.99 a month" is larger than any per-week figure, which is never shown); what the person gets, in usage words
  ("About 40 pages of drawing").
- For a plan: the period, that it renews automatically until cancelled, and how to cancel (3.1.2 and Apple's
  subscriptions guidance); **Terms of Use** and **Privacy** links on the screen itself.
- **Restore purchases** on the screen (and in Account).
- Ink on paper: no colour, no badge, no "best value" or "most popular" tint, no strikethrough, no countdown. The buy
  button for each product is bordered ink, like every control that spends; the system purchase sheet confirms.
- Governed people and young creators never reach it: the row that opens it is not rendered, and products are never
  loaded for them.

| Option | For | Against | Cost |
| --- | --- | --- | --- |
| StoreKit's `StoreView` / `SubscriptionStoreView` | Apple's own layout; terms and restore built in; least code | Its look carries the system accent and promotional styling we cannot fully remove; harder to hold to "ink, no badge" | Least |
| StoreKit's `ProductView` rows inside our own screen | Apple's price and purchase handling; our layout and words around them; the style can be set to compact and ink | Some system styling remains per row; needs checking in dark mode and at AX5 | Small |
| **A custom ink list using `Product` and `purchase(options:)` (Recommended)** | Full control of the money rule's look: ink, no tint, billed amount most prominent; our own AX5 and VoiceOver order | We own the terms, restore and error states; more tests | About a week, inside IOS-9's timeline |

**Never promoted**: no In-App Purchase is promoted on the App Store. Guideline 2.3.2 requires a promoted purchase to
complete when the app launches from the App Store (StoreKit 2's `PurchaseIntent`), which a governed person could reach;
so the app never adopts promoted purchases. **Offer codes and win-back offers** are never shown to governed people or
young creators: the app does not present the redemption sheet for them, and the server never issues them a win-back.
**StoreKit messages** (`Message.messages`, such as a price-increase consent or a billing issue) are held while the
reader, the workspace, a gate or a sheet is on screen, and shown at the next calm moment (a tab root with nothing
presented) with `display(in:)`.

### 8.8 Passing review with payments on

- App Review buys with sandbox transactions in the production app: the server accepts `Sandbox` transactions from the
  production bundle, credits the review account, flags them and leaves them out of revenue.
- Demo accounts in App Store Connect only: one governed adult (shows that no buying appears) and, under option B, one
  eligible buyer.
- Under option A the review notes say: "This version sells nothing. Usage is an included allowance; people who use their
  own AI provider key pay that provider directly."

### 8.9 Money words, per payer

The server's caps say which class a person is in; the app never guesses. These are the only money words native
screens, notifications, widgets and Live Activities use (B5 scans for everything else).

| Payer | Usage row | Running out | Buy or top up |
| --- | --- | --- | --- |
| Governed adult (on DreamStream's allowance) | "Usage left: 62%" (the web's words) | Natively, only the Usage row ("Usage left: 0%"); the studio's own card keeps the web's words and mail link, under the web's own price-pattern test | Never rendered |
| Young creator | "Drawing time left: 62%" | "Drawing time is used up" with "Ask a grown-up for more"; never the word credit | Never rendered |
| Own key | "Your own key pays for drawings" | The studio's own card | "Top up at <provider>" in the US storefront only (§ 8.5); outside the US, only Switch key |
| Admin | No figure; "See usage on the web" (a link) | The studio's own card | Never rendered in the app |
| An eligible buyer (only once the owner names one, O1) | "Usage left: 62%" | As governed adult, plus Buy on the web where § 8.4 allows | § 8.4; In-App Purchase per § 8.7 |
| Any class, when the read fails | The last value with "Updated 2 minutes ago"; never 0%, never blank | n/a | Unchanged from the last good read |

---

## 9. Accessibility, motion, haptics and performance budgets

### 9.1 Accessibility, everywhere

- **Dynamic Type** to AX5 for every piece of chrome. Grids drop to one column at accessibility sizes. Text wraps; a label
  that says what happens next is never truncated.
- **VoiceOver**: every control names its comic ("Read Spice Market", "More for Spice Market"); headings are marked;
  custom actions replace long-press-only actions; rotors for Headings and, in the reader, Pages; page changes and
  "While you were away" are announced politely.
- **Voice Control and Full Keyboard Access**: every control reachable and named; § 2.10 shortcuts.
- **Reduce Motion**: no zoom, curl, flip, parallax or camera moves; cross-fades or instant changes.
- **Reduce Transparency, Increase Contrast, Bold Text, Button Shapes, Smart Invert**: system glass follows the system;
  our content surfaces are opaque paper already; art opts out of Smart Invert (`accessibilityIgnoresInvertColors`).
- **Differentiate Without Colour**: stage, rating and Needs you are words or marks, never colour alone.
- **Large Content Viewer** on the tab bar and toolbar items (the system provides it for standard bars).
- **Captions**: Read to me and the Table read always show the line being read.
- **Hit targets** ≥ 44 × 44 pt.
- Every release: `performAccessibilityAudit()` in UI tests on each screen, plus a manual VoiceOver pass and a Switch
  Control pass on a device.

**(a) Contrast, measured.** The asset catalog mirrors the web's ink and paper tokens and adds Increase Contrast
variants for every colour set (the "High Contrast" appearance). Text needs 4.5:1, large text and control edges 3:1.
Measured with the WCAG relative-luminance formula on the token values:

| Pair | Use | Light | Dark | Increase Contrast |
| --- | --- | --- | --- | --- |
| K1 | Ink on paper (text, icons) | `#0a0a0a` on `#ffffff`: 19.8:1 | `#fafafa` on `#0a0a0a`: 19.0:1 | Same |
| K2 | Ink on a raised or grouped surface (rows, cards, tags) | `#0a0a0a` on `#f4f4f4`: 18.0:1 | `#fafafa` on `#1a1a1a`: 16.7:1 | Same |
| K3 | Muted text on paper (facts, captions, notes) | `#5c5c5c` on `#ffffff`: 6.7:1 | `#a3a3a3` on `#0a0a0a`: 7.9:1 | `#404040`: 10.4:1 / `#d4d4d4`: 13.4:1 |
| K4 | Muted text on a raised surface | `#5c5c5c` on `#f4f4f4`: 6.1:1 | `#a3a3a3` on `#1a1a1a`: 6.9:1 | `#404040`: 9.4:1 / `#d4d4d4`: 11.7:1 |
| K5 | Control edges (fields, bordered buttons): ink at 45% | `#919191` on `#ffffff`: 3.2:1 | `#7f7f7f` on `#1a1a1a`: 4.4:1 | Ink at 70%, `#545454`: 7.6:1 / unchanged: 4.4:1 |
| K6 | Label on an ink-filled button | `#ffffff` on `#0a0a0a`: 19.8:1 | `#0a0a0a` on `#fafafa`: 19.0:1 | Same |
| K7 | Switches and selection: on-track and knob; the system's Paste button | Ink track `#0a0a0a`, white knob: 19.8:1 | Track `#737373` (not ink, which would be white on white at 1.04:1): white knob 4.7:1, track on `#1a1a1a` 3.7:1 | Same |
| K8 | The reader: its ink on its paper; the HUD over the Night room | `#3b3026` on `#f3eee4`: 11.1:1; `#fafafa` on `#0e0d0c`: 18.6:1 | Same (the reader's paper does not change with the theme) | Same |
| K9 | The spark, only on a Live Activity's progress fill | `#3d44e8` on `#ffffff`: 6.6:1 | `#8b9bfe` on `#0a0a0a`: 7.8:1 | Same |
| K10 | The reader's outlined buttons: its ink at 60% on its paper | `#857c72` on `#f3eee4`: 3.5:1; `#9c9b9b` on `#0e0d0c`: 7.0:1 | Same | Same |

A grouped list uses the raised token for its rows, not the system's grouped grey, so K2 and K4 hold. Any new pair is
added to this table with its measured ratio before it ships.

**(b) Text buttons and links never rely on colour.** Every text button carries a second cue: a heavier weight plus an
underline, or a bordered shape ("Forgot password?", "Create account", "Clear filter", "See all"). With Button Shapes
on, the system's shape is added on top.

**(c) Toggles and selection in dark mode** use K7's `#737373` tint, never the ink tint, so the knob never sits white on
white.

**(d) Voice Control.** Every icon-only control has `accessibilityInputLabels`: the avatar "Account" and "Profile", ⋯
"More", the heart "Like", the floating Close "Close Studio" and "Close", + "New comic" and "Add". Each card in § 4.6
lists the rest.

**(e) VoiceOver strings that carry state** (exact):

- Cover cell: "Spice Market. PG. 12 pages. Liked." with actions Read, Read to me, Share, Report.
- My comics card: "Spice Market. Needs you. Drawing, 9 of 12 pages." with actions Next step, Read.
- Run accessory: "Spice Market, drawing page 3 of 8", hint "Returns to the studio."
- Live Activity: "Spice Market, drawing page 3 of 8, started 9:41" ("Your comic" when titles are off).
- Widgets: "Continue reading, Spice Market, page 4 of 12"; "2 comics need you: Spice Market, Night Train".

**(f) Switch Control** pass on a device every release (the reader, sign-in, My comics, the workspace's native frame).
**Assistive Access** for the reader is an option for later: a reduced reader (big Next and Previous, Read to me) when
the app runs in Assistive Access.

**(g) No private settings links.** There is no public link to the system's voice settings, and private settings URLs
are not public API (2.5.1). The Read to me bar says, in words: "Add a Telugu voice in Settings › Accessibility › Spoken
Content › Voices." iOS 26 calls that page Read & Speak, and there the app does too. The only settings button is Notifications › **Open Settings**, which uses
`UIApplication.openNotificationSettingsURLString`.

**(h) Accessibility Nutrition Labels.** Declared in App Store Connect for iPhone and iPad. A feature is claimed only if
every common task passes with it (first launch, sign-in, reading, making a comic, settings and, when offered,
purchase), and making a comic runs in the embedded studio, so the studio is tested too. Likely claims for 1.0 once
tested: VoiceOver, Voice Control, Larger Text, Dark Interface, Differentiate Without Color Alone, Sufficient Contrast,
Reduced Motion, Captions (Read to me shows the line). Anything the studio fails is not claimed until it passes. The
labels are voluntary today; no date for them becoming required was found on Apple's page.

### 9.2 Motion

| Moment | Motion | Reduce Motion |
| --- | --- | --- |
| Cover to reader | Zoom from the tapped cover | Cross-fade |
| Placeholder to studio | Fade, 0.25 s | None |
| Page turn | The comic's style (§ 5.3) | Instant |
| Sheets | System detents and springs | System |
| Like | `symbolEffect(.bounce)` on the heart | None |
| Progress | Determinate bar, eased | Same, no shimmer |
| Loading placeholders | Still paper tone, never a shimmer | Same |
| Live Activity page count | Numeric content transition | System decides |

### 9.3 Haptics

Rare on purpose, one meaning each, through SwiftUI `sensoryFeedback`, following the system's haptics setting.

| Haptic | Used for | Never for |
| --- | --- | --- |
| `.selection` | Choosing an edition, a page in the page chooser, a filter | Scrolling, page turns |
| `.impact(weight: .light)` | A like; a completed fold to turn; a Paper turn crossing its commit point | Every tap |
| `.success` | A sign-in or sign-up that finished; a run the server accepted after Approve (never the tap itself); a purchase that landed; Keep my account confirmed | A quiet catch-up |
| `.warning` | Not used in v1: haptics answer outcomes, and presenting the Delete sheet or the welcome-back gate is not an outcome | Presenting any screen |
| `.error` | A true failure shown to the person (a refused sign-in, a wrong code) | Quiet retries, a waking backend, a cancelled request |

### 9.4 Performance budgets

Measure on the oldest supported iPhone and a current iPhone, iPad and iPhone Duo. In CI: `XCTApplicationLaunchMetric`,
`XCTMemoryMetric`, `XCTCPUMetric`, `XCTStorageMetric`. In the field: MetricKit and the Xcode Organizer; no third-party
crash or analytics SDK.

| Area | Budget | How it is kept |
| --- | --- | --- |
| Cold start to first frame | ≤ 400 ms current; ≤ 1.0 s oldest | Nothing on the network before the first frame; cached or bundled covers first |
| Warm return | ≤ 100 ms to the same screen and scroll | Scene storage; never a spinner for held content |
| Workspace | Native placeholder in the first frame; the web's snapshot within 1.0 s when the process is warm | One warm web view (§ 6.1) |
| First request after the backend slept | Cached content stays; progress only after 2 s; never an error for a wake | § 7.1 |
| Main-thread hangs | None over 250 ms in scripted reading and sign-in | Decoding off the main thread |
| Memory, native reader | ≤ 250 MB steady, ≤ 400 MB peak; no memory terminations in a 30-minute read on the oldest device | ImageIO downsampling; three decoded pages, in the background only those on the screen where the others can be read again at no cost |
| Memory, studio | The system may end its process; one quiet reload | § 6.1 |
| Energy | No timers, no background refresh, no location; background audio only while reading aloud | Organizer energy reports before each release |
| Data, browsing | Covers at card size, a shelf's when it is within two screens; prefetch two ahead on Wi-Fi, one on cellular, stand-ins only in Low Data Mode; the rest of an open comic only without a metered connection (§ 5.11) | The 480-pixel copy up to 720 pixels (480 for a landscape cover), the 1080-pixel one above (§ 5.4 for pages) |
| Data, offline | Whole comics when asked, size shown first; the open comic while it is read, without a metered connection; a cap in Account › Downloads, where pages that came ahead go first and then the oldest comics | Caches directory |
| App size | ≤ 50 MB download | Bundled art limited to the icon, launch screen and the Originals' cover thumbnails |
| Crash-free | ≥ 99.8% sessions, ≥ 99.5% users in external TestFlight; a phased release pauses below the previous version | Organizer |
| Money | No currency symbol or code and no money word outside each class's § 8.9 words, on any native surface | B5 |
| Waking the backend | Zero `/api` requests from a cold launch to the Library and 30 idle minutes | B6 |

---

## 10. App Review and privacy checklist

### 10.1 What could block approval, ranked

| # | Risk | Guideline | Status | Fix | Side |
| --- | --- | --- | --- | --- | --- |
| 1 | No way to block abusive users | 1.2 (names AI content creation apps) | Report exists; the app's half of block is built and shows once the server can | § 4.4, IOS-4 | Web, iOS |
| 1a | No way to report offensive AI output | 1.2 (an AI content creation app must offer a way to report offensive content) | The app's half is built and shows once the server can; the studio's is not | **Report this picture** on each generated page and cover, in the studio and the owner's reader (§ 4.4, IOS-4) | Web, iOS |
| 1b | Children's personal data (drawings, photos, words) sent to AI services | 5.1.4 (apps that collect photos, drawings or other personal data from a minor must comply with children's privacy laws; a parental gate is not consent) | An under-13 account can start creating after its own tap | A grown-up's permission before an under-13 account creates (§ 10.5, O18, IOS-12); counsel confirms the method | Owner with counsel, web, iOS |
| 2 | Google sign-in without an equivalent private option | 4.8 | Apple stays hidden until its keys are set | The Google-needs-Apple gate (§ 3.2); keys configured before review | Owner, iOS |
| 3 | Account deletion missing | 5.1.1(v) | Built on the web; hidden until its SQL is applied | Apply the SQL before submission | Owner |
| 4 | Personal data sent to third-party AI without explicit permission | 5.1.2(i) | Sign-up accepts terms; no explicit AI-sharing permission | § 10.5, IOS-6 | Web, iOS |
| 5 | Mostly web pages | 4.2 | My comics and Studio are web views today | Native Library, reader, My comics, sign-in, Account in M1 | iOS |
| 6 | Content above the age rating without an age mechanism | 1.2.1(a), 2.3.6 | Rating not answered yet | § 10.6 | Owner |
| 7 | Web purchases with no In-App Purchase equivalent | 3.1.3(b) | Unclear | Ship the link switched off (§ 8.2); IAP ready behind a switch before B | Owner, both |
| 8 | No privacy manifest; background audio not declared | Upload checks; 2.5.4 | Neither is in today's project | § 10.4; `audio` background mode | iOS |
| 9 | Prototype features in the build (local PDF import, editing, export) | 2.1, 2.5.19 | In today's target | Compiled out of release builds | iOS |
| 10 | Purchases fail during review | 3.1.1 | Not built | Accept sandbox transactions (§ 8.8) | Web |
| 11 | Asking for a name after Sign in with Apple withheld it | Seen in rejection notes quoted on Apple's Developer Forums; not stated on a guidelines page | The profile step requires a first name | First name optional when the provider gave none (§ 3.6, O17, IOS-11) | Owner, web, iOS |
| 12 | Texas and other state age laws: consent withdrawn, significant changes | Apple's Texas notice (Declared Age Range, PermissionKit's Significant Change API, the consent-withdrawn server notification) | Not built | § 10.6, IOS-12 | Owner with counsel, web, iOS |

### 10.2 Before every submission

- [ ] Apple keys configured, the Apple sign-in SQL applied, and the Hide My Email sending domain registered with Apple
      (a reviewer who signs up with a relay address must receive mail).
- [ ] Deletion SQL applied; Delete my account visible; its words say deletion starts now.
- [ ] Block, Report, Report this picture and Blocked creators work; the support page states a response target.
- [ ] Before you create (AI-sharing permission) recorded per account; an under-13 account cannot create before a
      grown-up's yes (O18).
- [ ] The consent-withdrawn server notification is configured and handled (IOS-12).
- [ ] Google appears only with Apple.
- [ ] Sign in with Apple tokens are revoked at purge (already on the web; checked against the build's server).
- [ ] Accessibility Nutrition Labels declared, each claim tested on every common task including the embedded studio
      (§ 9.1 h).
- [ ] `PrivacyInfo.xcprivacy` present; Xcode's privacy report clean; the App Store privacy label matches
      `docs/ios/PRIVACY.md`.
- [ ] `UIBackgroundModes` has `audio`; entitlements: Associated Domains (`applinks:` and `webcredentials:`), Sign in with
      Apple, Push (when IOS-5 ships), App Groups (when the notification extension ships).
- [ ] Prototype features compiled out.
- [ ] The association file live with the Team ID.
- [ ] Release-gate checks (§ 1.4) passed on the build.
- [ ] Review notes and demo accounts in App Store Connect (never in the repository).

### 10.3 The privacy label (to confirm against the build)

**Tracking: none.** No App Tracking Transparency prompt, no advertising or analytics SDKs, no data brokers. Data the
embedded studio collects counts too: it is the app's own site. `docs/ios/PRIVACY.md` (IOS-6) is the source of truth,
updated in the same pull request as any change.

| Data type (Apple's names) | Purpose | Linked |
| --- | --- | --- |
| Name, Email Address | App functionality | Yes |
| Photos or Videos (drawings, references, handmade books) | App functionality | Yes |
| Other User Content (comics, messages to the Director) | App functionality | Yes |
| User ID | App functionality | Yes |
| Customer Support (feedback, reports) | App functionality | Yes |
| Other Data: date of birth | App functionality (young-creator protections) | Yes |
| Purchase History | Only once purchases are on | Yes |
| Product Interaction | App functionality: likes, reading places when sync is on, Continue reading; plus the web's counters inside the studio if they are linked to the account (W3) | Yes |
| Search History | Not collected: recent searches stay on the device; the server's title search keeps no history (confirm with W3) | n/a |
| Other Diagnostic Data: the sign-in verification check's device signals | App functionality (fraud prevention and security) | No (confirm against the verification provider's practices) |
| Crash Data, Performance Data | Only if MetricKit reports are uploaded | No |
| Audio Data | Not collected: dictation runs on the device (§ 6.6), the browser-speech option is hidden inside the app, and a Table read is made from text | n/a |

### 10.4 Privacy manifest and storage

- `PrivacyInfo.xcprivacy`: `NSPrivacyTracking` false, no tracking domains, and the required-reason APIs the app uses
  (UserDefaults for reading places; file timestamps for the page cache; free disk space before Keep offline). Verify each
  reason code in Xcode's privacy report at build time.
- Sessions in the Keychain, available after first unlock, this device only. Offline comics in Caches or excluded from
  backup. No personal data in logs.
- Purpose strings: keep the camera and microphone strings; photos use the system picker (no prompt); add
  `NSSpeechRecognitionUsageDescription` for the `dictate` action (§ 6.6): "Turns what you say into text on this
  iPhone."

### 10.5 Before you create: permission to send to AI services (Recommended; IOS-6; owner approves the words)

App Review 5.1.2(i) now asks apps to disclose sharing with third-party AI and get explicit permission first.

- **When**: the first time a signed-in person opens the workspace or adds a photo or drawing. Never at launch.
- **The sheet**, "Before you create":
  1. What you type, and the pictures and drawings you add, are sent to AI services that write and draw your comic.
  2. They are used only to make your comic, not to advertise to you.
  3. Read how we handle your data (a link).

  **Continue** (the one filled control) and **Not now**, which leaves reading and everything else working.
- **Recorded on the account** (`aiConsentAt`, served in the caps), so the web asks the same question once and nobody is
  asked twice; the embedded studio reads it from the caps.
- **Under-13 accounts need a grown-up's yes** (Recommended, Open, O18; owner with counsel). Guideline 5.1.4 says an app
  that collects photos, drawings or other personal data from a minor must comply with children's privacy laws, and that
  a parental gate is not consent. "Ask a grown-up before you start" followed by the child's own tap is a gate, not a
  grown-up's permission. So a young creator cannot complete Before you create alone:
  - The sheet reads "A grown-up needs to say yes before you make a comic." with **Ask a grown-up**.
  - A grown-up confirms either signed in on their own device (a linked grown-up account sees "Let <first name> make
    comics?" with the same three lines and **Allow** / **Not now**), or from an email sent to a grown-up's address the
    young creator gives for this purpose only (5.1.4 allows parental contact details for compliance). The email's link
    opens a web page with the same words and **Allow**.
  - Until then the young creator reads and sees "Waiting for a grown-up"; creation waits. The server records who
    allowed it and when (`aiConsentBy`), served in the caps.
  - Counsel confirms the method meets the children's privacy rules that apply before it ships; the web gets the same
    gate (IOS-12).

### 10.6 Age rating, kids and age laws (Open; owner with counsel)

What honest answers likely include: user-made and AI-made content up to PG-13, likes and a discovery feed (Apple's
"social media capability": redistributing, amplifying or interacting with user-generated content through a feed or
similar discovery, required in the questionnaire since September 2026, shown as a Social Media descriptor), links out,
and accounts for under-13s.

| Option | Rating | What it takes | Reach |
| --- | --- | --- | --- |
| **A (Recommended for 1.0)** | 13+ | Answer honestly; nothing in the Library exceeds PG-13; rating badges show on every comic; under-13 accounts keep the PG clamp and young voice | Smaller among children on managed devices; simplest and most defensible |
| B | 9+ | Server rules: under-13 accounts and signed-out readers see only G and PG; likes and Discover off for under-13 accounts (so the social capability is off for them); an age mechanism for signed-out readers | Wider; a second Library mode to build and test |
| C | Kids category | Not possible: links out, sign-up, user content and purchases are not allowed there (1.3) | n/a (Decided: stay out) |

- **Metadata**: no "for kids" or "for children" in the name, subtitle, keywords or description (reserved for the Kids
  category). Primary category Graphics & Design, secondary Books. Screenshots show the Studio Originals and grown-up and
  family use, never a child's account as the hero.
- **US state age laws** (Texas from 4 June 2026 for new Apple Accounts; Utah from 6 May 2026; Louisiana from 1 July
  2026): Apple asks developers to use the Declared Age Range API, the Significant Change API in PermissionKit, StoreKit's
  age-rating property and the related server notification. Recommended: on iOS 26.2 or later, when
  `requiredRegulatoryFeatures` is not empty, request the age range once at sign-in; an under-13 answer applies the
  existing young-creator protections for the session through the same server flag the date of birth sets; send only
  "treat as young: yes or no"; store no range anywhere. A rating change counts as a significant change under the Texas
  law, so keep the App Store Connect answers current and never change the rating casually.
- **Consent withdrawn** (Texas applies to new Apple Accounts since 4 June 2026). Apple provides an App Store server
  notification when a parent or guardian withdraws consent for the app on a child's or teen's device. The server
  receives it (IOS-12) and marks that person's sessions from that device; at the device's next contact the request
  answers 401 with a code, the app signs out on that device (§ 3.9) and shows "A parent or guardian turned off this
  app." with **Close**. No polling: it happens at the next contact the person causes.
- **Significant changes** (the developer decides what counts; Apple asks for PermissionKit's Significant Change API).
  Planned releases treated as significant: adding In-App Purchase; adding push notifications; opening Library
  publishing to teen accounts beyond today's rules; any age rating change. For teen accounts where the law applies,
  each goes through PermissionKit's significant-change request before the new capability turns on for that person;
  until a parent agrees, the account keeps the previous behaviour.
- **StoreKit's age-rating property** is read before any purchase screen once In-App Purchase exists.

### 10.7 TestFlight and release

| Stage | Who | Exit |
| --- | --- | --- |
| Internal (up to 100) | The team, daily CI builds | Contract and coordination checks pass; budgets met |
| External (up to 10,000; Beta App Review) | Groups: Readers, Creators, Families (a grown-up with a young creator), Own-key creators | 7 days with no money-rule or safety failure; crash-free targets met; each group's checklist done |

- Storefront testing: StoreKit testing in Xcode and a sandbox account set to a non-US region; nothing to buy appears.
- **Version 1.0**: US storefront only, manual release after approval. Controls are the US-only availability and the
  server switches: the buy link, notifications, and each provider's `native` flag.
- **Every update**: phased release over 7 days, paused when crash-free drops, a money check fails or sign-in errors rise.
- **Bridge versions**: `bridge.hello` reports the version; the web keeps answering the oldest app version in use for at
  least 30 days after a new one reaches 100%.

### 10.8 Review notes (written in App Store Connect, outlined here)

- What the studio is: "The Comic Studio is our website shown inside the app, with native photo, camera, microphone,
  haptics and share. Library, reading, My comics, sign-in and Account are native."
- Money (§ 8.8). Safety: the publish gate (G, PG and PG-13 only), Report, Block, **Report this picture** for any
  generated page or cover (guideline 1.2's AI content creation apps), the contact page and the response target.
  Account deletion: where it is, the 30 days, and that Sign in with Apple tokens are revoked when the account is
  purged. Sign in with Apple live; Hide My Email works; the profile step never asks for a name Apple withheld (once
  O17 is answered). AI-sharing permission: where it is asked, and how a grown-up gives it for an under-13 account.

### 10.9 Apple pages relied on (checked 2026-12-11)

| Topic | Page |
| --- | --- |
| 1.2 (AI content creation apps: report, block, filter, contact), 1.2.1(a), 1.3, 2.3.2, 2.5.1, 2.5.4, 3.1.1, 3.1.1(a), 3.1.2, 3.1.3, 3.1.3(b), 4.2, 4.5.4, 4.8, 5.1.1(v), 5.1.2(i), 5.1.4 (birthdate for compliance; a parental gate is not consent) | [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) |
| Deletion timing, confirmation, no support flows, Sign in with Apple revocation and server notifications, subscriptions | [Offering account deletion in your app](https://developer.apple.com/support/offering-account-deletion-in-your-app/) |
| Button prominence, delaying sign-in, required data, welcoming | [HIG: Sign in with Apple](https://developer.apple.com/design/human-interface-guidelines/sign-in-with-apple) |
| Start and end, under eight hours, updates only on change, no duplicate pushes, sensitive data, interactivity, dismissal | [HIG: Live Activities](https://developer.apple.com/design/human-interface-guidelines/live-activities) |
| Tabs as navigation, badges, search tab, sidebar-adaptable | [HIG: Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars) |
| Size classes, vertical controls, folding region | [HIG: Designing for iPhone Duo](https://developer.apple.com/design/human-interface-guidelines/designing-for-iphone-duo) |
| Social media capability questions | [Apple developer news, July 2026](https://developer.apple.com/news?id=tlur8uvi) |
| Utah, Louisiana and other regions | [Age requirements](https://developer.apple.com/news?id=f5zj08ey) |
| Texas (from 4 June 2026; Declared Age Range, Significant Change API, the consent-withdrawn notification, StoreKit's age rating) | [Update for apps distributed in Texas](https://developer.apple.com/news/?id=sg176nne) |
| Which features may be claimed, common tasks, voluntary for now | [Overview of Accessibility Nutrition Labels](https://developer.apple.com/help/app-store-connect/manage-app-accessibility/overview-of-accessibility-nutrition-labels) |
| Subscription terms, renewal and pricing presentation | [Auto-renewable subscriptions](https://developer.apple.com/app-store/subscriptions/) |
| The iPad menu bar in iPadOS 26 and the app-name menu in iPadOS 27 | [Apple Support: iPad keyboard shortcuts and the menu bar](https://support.apple.com/102393) |
| `ASWebAuthenticationSession.Callback.https` (iOS 17.4 and later) | [Apple documentation: ASWebAuthenticationSession.Callback](https://developer.apple.com/documentation/authenticationservices/aswebauthenticationsession/callback) |
| The name only on the first Sign in with Apple authorisation; rejection notes about asking for it again | [Apple Developer Forums thread](https://developer.apple.com/forums/thread/730223) (forums only) |

**Could not confirm on an Apple page**: whether a commission is charged on US link-out purchases today (press reports
say not, pending the court); whether App Review requires In-App Purchase beside a US link for this service (3.1.3(b));
Apple's Live Activity update budget; whether speech-only playback keeps running and owns Now Playing on a locked screen
(hence § 5.9's pipeline, verified on a device in M1); the exact required-reason codes (verify in Xcode); how user-made
content maps onto 13+ and 9+ for this Library; how `ASWebAuthenticationSession` behaves while the app is in the
background (checked on a device in M1, § 3.3); the "billed amount is the most prominent price" wording, which comes
from Apple's subscriptions guidance and rejection notes rather than the guidelines page; the Sign in with Apple name
rule (forums only); a date when Accessibility Nutrition Labels become required; whether the iOS 26 speech analyzer
asks for speech-recognition permission (§ 6.6); the App Store server notification's exact type name for withdrawn
consent (Apple's notice links to the notification types without naming it).

---

## 11. Who builds what, in order

### 11.1 The iOS side

**What 1.0 holds** (Open for the owner, O20). Owner decision 30 names notifications and Table read on the lock screen
among the native pieces, and § 4.1's first five minutes count on a notification. The earlier milestones put both after
1.0. Choose one:

| Option | 1.0 holds | For | Against | Cost |
| --- | --- | --- | --- | --- |
| **A. Push and native Table read listening in 1.0 (Recommended)** | Push with three kinds (Ready, Needs you, Problem), the soft ask, notification settings and the title-adding extension; no Live Activity. The owner's reader and Table read listening through `reader.open`, playing on the lock screen. Creation in 1.0 is "approve, leave, come back" | 1.0 matches decision 30 and § 4.1; the reader's audio pipeline is already M0 work | IOS-5 (part), IOS-2 (`notify.ask`, `reader.open`) and IOS-3's reading manifest move before submission; the owner must approve push (O7) in time | About three more weeks before submission |
| B. Keep push and the owner's reader for after 1.0 | As first planned: no soft ask; progress through the run accessory and "While you were away" when the person comes back | A smaller 1.0 | The owner's app-shape decision lands in two steps, and the owner is told so; the first five minutes end with "come back later" instead of a notification | None now |

Under A:

| Milestone | Build | Needs from web or owner |
| --- | --- | --- |
| **M0 · Now, on today's build** | Studio out of the tab bar into the workspace (§ 2.4) with the floating Close; one warm web view; quiet reload when the web process ends; no raw status codes; `mailto:`/`tel:`/`sms:`; `alert` and `prompt` panels; media capture answered `.grant` for the studio; no white flash, back-forward swipe off; Library keeps its shelves on return; whole-book Read to me with the § 5.9 pipeline, `audio` background mode, Now Playing and interruption resume; privacy manifest; entitlements; Home Screen name "DreamStream"; launch screen paper; prototype features out of release builds; billing alerts removed | Nothing |
| **M1 · Read, sign in, keep track, hear back (App Store 1.0, US)** | Tab shell, Library and Search, reader with the four turn styles, never-blank turns, spreads, editions, transcript, End card, Report, Report this picture and Block; sign-in sheet (layout B: Apple, Google, email with verification; the one-tap request), two-step code with recovery, Finish your signup, welcome-back gate, Delete my account, Account sheet with every page; native My comics; Before you create with the grown-up step for under-13 accounts; universal links, the link precedence rules, state restoration, Handoff; push (Ready, Needs you, Problem), the soft ask, notification settings and the extension; the owner's reader and Table read listening; Buy on the web built and switched off (O1); every § 4.6 card; release gates B1 to B18 in CI | IOS-1, GOOG-1, IOS-2 (part), IOS-3, IOS-4, IOS-5 (part), IOS-6, IOS-11 (if O17 is yes), IOS-12; owner: Apple keys, deletion SQL, Team ID, consent words, block approval, rating, push approval and the APNs key, O17, O18 |
| **M2 · Offline and around the system** | The other notification kinds (Paused, Translated, Published); Keep offline and Downloads; Spotlight; App Shortcuts and quick actions; the document camera for handmade books; native sign-up and reset (if approved); tips; dictation through `dictate` | IOS-2 (rest), IOS-5 (rest); owner: O9, O12 |
| **M3 · Live and system-wide** | The run accessory with native attach; Live Activities; widgets and controls; iPad multi-window polish; passkeys (if approved) | IOS-2 (`run.state`), IOS-8 |
| **M4 · Mac and beyond the US** | Mac App Store release; In-App Purchase with the More usage screen; storefront-aware copy | IOS-9; owner decision 27 |
| **Later** | The studio's busiest paths move native, in § 6.5's order | The web studio settles |

Under B, push and the soft ask move back to M2 and the owner's reader to M3, IOS-5 and IOS-2's `notify.ask` and
`reader.open` stop blocking 1.0, and everything else stays.

### 11.2 Web packages

| Package | One-line scope | Owner approval | Blocks 1.0 |
| --- | --- | --- | --- |
| **IOS-1** (in progress) | Comics handoff destination, the verification page, the `dsBridge` client with v1 messages, `dsReader.next`, Google hidden in embedded views | Covered by decision 30 | Yes |
| **GOOG-1** (built; contract in README § 2) | Native Google start, callback to the app, complete, and the `native` status flag | Covered by decision 31 | No (the app can ship with email and Apple) |
| **IOS-2** | Bridge v2: `nav.leave`, `nav.state` with `modalOpen`, `nav.account`, `auth.required`, `notify.ask`, `run.state`, `reader.open`, `alerts.mute`, `dictate`, `media.ack`, `pendingMedia` in hello and the "Add the 12 pages you scanned?" offer; `app.context` gains `storefront`, `canBuyLink`, `textScale`, `embedded` (hide the web's sign-in form, Sign out, account settings and Delete) and `dictation` (hide browser speech); the embedded studio scales type; no browser feel inside the app (callouts, selection on chrome, page zoom, `viewport-fit=cover`); the verification page posts `state:"interactive"`; Studio paths for New comic with a look, an idea, a starter, each `task`, and the premiere | No | Partly: `notify.ask`, `reader.open`, `auth.required` and `embedded` before 1.0 under § 11.1 A; the rest has M0 fallbacks |
| **IOS-3** | Owner reads for native screens: `GET /api/comic/my-comics?cursor=` returning cards worded by the web's own card model (stage marks and word, status parts, next step and its target, needs-you, drawn count, short-lived cover link, and `existingLink` when a read-only link or publication exists), and an owner-only reading manifest in the public snapshot's shape with signed page and cast-clip links | No | Yes (native My comics, 4.2; the owner's reader under A) |
| **IOS-4** (the report is built; Block's SQL is written, not applied; contract in README § 2.2) | Report and Block: the report route documented in README § 2 for native use; **Report this picture** on each generated page and cover in the studio, sent to the same inbox with the page or cover id and a reason; block storage keyed by blocker and the publication's owner, resolved on the server; filtering in Library, Search, Discover, End card next story and series shelves; Blocked creators list and unblock; like notifications stopped between them | Yes (new table, ask-first schema) | Yes (1.2) |
| **IOS-5** | Push: device-token register and unregister (on sign-out, deletion and an APNs "unregistered" answer; register accepts a token only alongside a signed-in request), a sender at the existing alert moments with generic payloads, thread and collapse ids and badge counts, notification settings stored on the account. Ready, Needs you and Problem first; Paused (never to young creators), Translated and Published after | Yes (new server work, APNs key) | Under § 11.1 A, the first three kinds: yes. Under B: no |
| **IOS-6** | App Store readiness: `aiConsentAt` with the web's own sheet and the caps field; `canBuyLink` in the caps with its server switch (default off); deletion words served as data, the "starts now" wording and a completion email at purge; the association file on both hosts (`applinks` and `webcredentials`); the Smart App Banner tag on `/c/` pages once the App Store id exists; the privacy page names the iOS app, Apple sign-in data, push tokens, the verification check's device signals and third-party AI services; `docs/ios/PRIVACY.md` | Yes (consent words, deletion email) | Yes |
| **IOS-7** | Buy on the web pages, only when the owner names a buyer class: a buy page from the dormant checkout routes, success and cancel pages with a plain **Back to the app** link, the `/app/return` page (a plain "Back to DreamStream" link and "You can close this tab and go back to the app."; no script redirect), the buy path in the main handoff allowlist | Yes (billing; the handoff is in the sign-in area) | No |
| **IOS-8** | Live Activity updates: an activity push-token route, one low-priority update per landed page, high-priority Done, Needs you and Paused (for a young creator, a pause ends the activity quietly), and the end with a 15-minute dismissal; update pushes carry counts and states, never a title | Covered by the IOS-5 approval | No |
| **IOS-9** | In-App Purchase server, before any non-US launch: transaction verification, App Store Server Notifications V2, `appAccountToken`, a non-expiring bought-usage bucket, sandbox acceptance, refunds | Yes (billing) | No (before non-US) |
| **IOS-10** | Sign-in additions, each only if approved: native email sign-up and reset support, Sign in with Apple server-to-server notifications (consent revoked ends sessions; Apple account deleted starts the normal deletion request), passkeys, an emailed one-time code (O19); later, an https callback for Google's browser sheet (§ 3.3) | Yes (sign-in) | No |
| **IOS-11** | Provider sign-up without a name (O17): for Apple and Google profile steps, an empty first name is accepted when the provider returned none, and the username becomes the display name; email is never asked; the web's own profile form follows the same rule | Yes (sign-up rules) | Yes if O17 is yes (review risk, § 10.1 row 11) |
| **IOS-12** | Children and age laws: the grown-up's permission for under-13 AI sharing (O18: a request, the grown-up's confirmation on their own signed-in device or from an emailed link, `aiConsentBy` in the caps, creation held until then, the same gate on the web); the App Store server notification for withdrawn consent, ending that person's sessions on that device with a code the app shows as "A parent or guardian turned off this app."; the record of significant changes and the server side of PermissionKit requests for teen accounts | Yes (children's data; counsel) | Yes (5.1.4 and Texas) |

Order: IOS-1 and GOOG-1 finish → IOS-6, IOS-4, IOS-3 and IOS-12 in parallel (all block 1.0), with IOS-11 as soon as O17
is answered → IOS-2's 1.0 part and IOS-5's first three kinds (under § 11.1 A) → submission → the rest of IOS-2 and
IOS-5 → IOS-8 → IOS-7 when a buyer class exists → IOS-9 before outside-US. IOS-10 whenever the owner approves an item.

### 11.3 Owner actions

- Apple keys, the Apple sign-in SQL and the Hide My Email sending domain (before Google can show; before review).
- The deletion SQL (before review).
- The Apple Team ID (universal links, Password AutoFill).
- The APNs key, kept out of the repository (before 1.0 under § 11.1 A; M2 under B).
- The age rating answers, the AI-sharing words, the moderation response target, the review demo accounts.
- Counsel's review of the grown-up permission method (O18) and the state age-law handling (§ 10.6).
- The app icon direction (§ 1.2) and the notification sounds (§ 4.7 c).
- The answers in § 12, first O1, O17, O18 and O20.

---

## 12. Open questions

Each has a recommended answer. Answers go in COORDINATION.md; contract changes go in README.md in the same pull request.

### 12.1 For the owner

| # | Question | Recommended answer |
| --- | --- | --- |
| O1 | Buy on the web at launch: A, built and switched off because nothing is for sale today (decision 27 then lands in two steps), or B, name a buyer class now and build its buy page (§ 8.2) | A. When billing returns: adult accounts that are not governed, in Account and the "not enough" moment only; the buy path in the handoff allowlist then |
| O2 | The App Store age rating | 13+ for 1.0 (§ 10.6, A); revisit 9+ once a young Library mode exists |
| O3 | Young creators' Library | Kids-friendly on by default in the app, changeable. The stronger option, G and PG only on the server for under-13 accounts, is also the first step towards a 9+ rating |
| O4 | Apple's declared age range where state law requires it | Adopt on iOS 26.2+ when required; map under-13 to the existing young protections; store no range; counsel reviews. The system asks, not the app, so the "never asks for or stores an age" rule holds |
| O5 | Permission before sending to AI services (5.1.2(i)) | Approve the § 10.5 sheet and record it per account on web and app |
| O6 | Blocking | Approve a server-side block keyed by publication, with Blocked creators in Account (IOS-4) |
| O7 | Push notifications | Approve IOS-5 (device tokens, a sender at the alert moments, settings on the account) in time for 1.0 (§ 11.1 A), and, later, IOS-8 |
| O8 | Comic titles on the lock screen | Generic text through the push service; the device adds the title when Show comic titles is on; on by default for adults, off for young creators |
| O9 | May a public comic whose author turned downloads off be kept offline inside the app? | Yes: no file leaves the app, and the copy goes when the comic is withdrawn |
| O10 | Deletion | Keep the 30 days as the only path; add the completion email and the "starts now" words; add Erase now only if a reviewer asks |
| O11 | Sign in with Apple server-to-server notifications | Approve (IOS-10): consent revoked ends that account's sessions; an Apple account deleted starts the normal deletion request |
| O12 | Native two-step code (M1), native email sign-up and password reset (M2) | Approve all three as presentation only: the same account-service calls and server rules as the web |
| O13 | The studio as a workspace, not a tab | Approve (§ 2.1, B) |
| O14 | The moderation response target on the support page | Within 24 hours |
| O15 | Passkeys | Later, once the account service's passkeys leave beta |
| O16 | The Mac | After the iPhone and iPad 1.0 (M4) |
| O17 | A provider sign-up where Apple or Google returned no name: keep the first name required, or make it optional and use the username as the display name (§ 3.6) | Optional, with the username as the display name; never ask for email; keep date of birth with its reason (5.1.4 allows it). It touches sign-up rules, so it waits for this answer (IOS-11) |
| O18 | How a grown-up gives the AI-sharing permission for an under-13 account (5.1.4: a parental gate is not consent) | A young creator cannot finish Before you create alone; a grown-up confirms on their own signed-in device or from an emailed link, and creation waits until then (§ 10.5, IOS-12); counsel confirms the method |
| O19 | An emailed one-time sign-in code as another way in | Later, as an option; it is a sign-in change, so nothing is built before a yes (IOS-10) |
| O20 | What 1.0 holds: push (three kinds) and native Table read listening (A), or both after 1.0 (B) | A (§ 11.1) |
| — | Existing | The Apple Team ID; the APNs key when push ships |

### 12.2 For the iOS side

| # | Question | Recommended answer |
| --- | --- | --- |
| C1 | Minimum iOS version (today 17) | iOS 26: one look and every API in this plan without fallbacks (search tab role, tab bar minimising, bottom accessory, zoom transitions, Declared Age Range from 26.2), half the test matrix. The cost is iPhones that cannot run iOS 26. The fallback answer is iOS 18 with availability checks |
| C2 | One warm web view instead of two | Yes (§ 6.1) |
| C3 | Read to me through synthesized buffers and one engine | Yes; verify the lock screen and Now Playing on a device in M0 |
| C4 | Notification first ask: soft ask or provisional | Soft ask after the first approved run |
| C5 | Agree the `app.context` fields, the v2 messages and the `/app/return` path | Yes, as § 6.3 and § 2.7 |
| C6 | The Mac Catalyst target | Keep building it; leave the Mac off the 1.0 release |
| C7 | Report while offline | Keep it on the device and send it at the next return; the sheet says so. Not built: the sheet says that nothing was sent (§ 4.4) |
| C8 | Dictation inside the studio (§ 6.6) | A: the `dictate` action on Apple's on-device recognition |
| C9 | The sign-in sheet's layout (§ 3.2) | B: three equal rows, then an email step; the one-tap request on open |
| C10 | The In-App Purchase screen (§ 8.7) | A custom ink list over `Product`, not `StoreView` |
| C11 | Google's browser sheet across the background (§ 3.3) | Keep it alive; cancel only on Cancel; confirm with a two-step Google account on a device in M1 |
| C12 | Account placement, My comics layout, Library home, New comic entry, first run (§ 2.2, § 2.6, § 3.1, § 4.2) | The avatar sheet; row cards; shelves; + in My comics; the value card |

### 12.3 For the web side

| # | Question | Recommended answer |
| --- | --- | --- |
| W1 | The exact path of read-only share links, for the association file | Web names it in IOS-6; until then shared links open in Safari |
| W2 | The report route and fields for a native Report sheet | Document them in README § 2 (IOS-4); the native sheet sends exactly what the web form sends |
| W3 | Which telemetry counters run inside the embedded studio, and are they linked to the account? | Web lists them in `docs/ios/PRIVACY.md`; this decides the Product Interaction row |
| W4 | Does the composer draft survive a web-process reload, and are pre-flattened document-camera pages welcome in the handmade bench? | Confirm both before M0's quiet reload and M2's scanner ship |
| W5 | Does the contract line "never stores or asks for an age" need rewording? | Yes: "The app never asks for an age outside sign-up's date of birth and stores none; the young voice and PG clamp come from the account and the comic" |
| W6 | Does the checkout work in Safari with Apple Pay after a handoff? | Check when IOS-7 is built |
| W7 | Can the studio stop showing its own sign-in form inside the app and send `auth.required` instead, and hide Sign out, account settings and Delete when `app.context.embedded` is true? | Yes, in IOS-2 (§ 6.1 a, b) |
| W8 | Does the server's title search keep any search history? | No; confirm for the privacy label's Search History row (§ 10.3) |

---

## 13. Choices made, and the alternatives set aside

Where proposals differed, this plan chose and says why. Either side may reopen any row in COORDINATION.md.

| Topic | Chosen | Set aside | Why |
| --- | --- | --- | --- |
| Shape | Library · My comics · Search, the studio as a full-screen workspace | A Studio tab; a web shell | Tabs are places; one home for my comics; 4.2 |
| Closing the workspace | `nav.leave` + `nav.state` driving a left-edge swipe that follows the finger; a floating Close until then | `app.close` alone; WebKit's back-forward swipe | Covers both the root back and the swipe; avoids a browser feel |
| Web views | One, warm; nothing is loaded before the studio is asked for | Two; preloading the studio | Half the memory; one catch-up; never wakes the backend early |
| Checkout | Safari, no interstitial sheet, the note under the button says where it goes | An in-app browser sheet; a confirmation sheet | Saved cards, Apple Pay and sign-in live in Safari; one tap fewer |
| Who sees Buy | Server `canBuyLink` and the US storefront, launched switched off | Showing it now; working it out in the app | Nobody can buy today without breaking the money rule; a switch turns it on with no app update |
| Native amounts | Native screens print no currency in v1; StoreKit's price later | Showing a new figure after a purchase | Native cannot get a price wrong if it prints none |
| Lock-screen titles | Generic payload, title added on the device, switch per account | Titles in the payload; a sealed-payload scheme | The push service never sees a child's title; simpler keys |
| Notification ask | Soft ask after the first approved run; once more at the next; then only in Account | Provisional; a 30-day repeat | People who never said yes should not find alerts; fewer asks |
| Read to me | The whole book, the web's behaviour; synthesized buffers through one engine | Stopping at each page; `speak(_:)` | Parity with the web; reliable lock-screen playback |
| Offline | Automatic cache for the comic being read plus Keep offline | Explicit only | Reading on a plane just works |
| First launch offline | Bundled Originals cover thumbnails (about 0.4 MB) | No bundled art | Covers in the first frame, well inside the 50 MB budget |
| Create account (M1) | In-app Safari sheet | The default browser | Apple calls the default browser a poor experience for registering |
| Two-step accounts | A native code step | "Sign in on the web" | No dead end for careful people; no server change |
| Widgets and Spotlight | Widgets with `.never` timelines in M3; on-device Spotlight in M2 | No widgets; public indexing | Native strengths without any timer or public index |
| Age rating | 13+ for 1.0 | 9+ now | Honest and defensible now; 9+ needs a second Library mode first |
| AI-sharing permission | A one-time sheet recorded on the account | Relying on the sign-up terms | 5.1.2(i) asks for explicit permission |
| Mac | Off the 1.0 release | Shipping Catalyst at once | Keyboard, windows and sign-in untested there |
| Minimum iOS | iOS 26 | iOS 17 or 18 | One look and no fallbacks for the APIs this plan uses |
| Sign-in sheet | Three equal rows, then an email step; the one-tap system request on open | An inline email form; email first | One filled control per step; Apple stays above the fold at AX5 |
| Leaving the app mid-sign-in | Google's sheet kept alive; Apple's left to the system | Cancelling on background | Two-step checks happen in other apps; cancelling breaks them every time |
| Provider sign-up name | Optional when the provider gave none (O17) | Always required | Asking again for a withheld name risks rejection |
| What 1.0 holds | Push (three kinds) and native Table read listening (O20, A) | Both after 1.0 | Matches the owner's app shape and the first five minutes |
| Under-13 AI sharing | A grown-up's yes on their own device or by email (O18) | The child's own tap after "ask a grown-up" | 5.1.4: a parental gate is not consent |
| Dictation | `dictate` on Apple's on-device recognition | The web's model in the page; keyboard dictation | No large download in the web process; audio stays on the device |
| In-App Purchase screen | A custom ink list over StoreKit products | `StoreView`, `ProductView` | Holds the money rule's look exactly |
| Lock Screen privacy | One rule, Show comic titles, for every surface | A rule per surface | Nothing private shows on a forgotten surface (B18) |
| Glass | System glass for bars, toolbars, sheets and chrome buttons; paper for content | All opaque; custom blur | The iOS 26 look where Apple draws it, the web's paper where content lives |
| Account placement, My comics layout, Library home, New comic entry, first run | Avatar sheet; row cards; shelves; + in My comics; value card | § 2.2, § 2.6, § 3.1 and § 4.2 list the alternatives with their costs | Tabs stay places; the task list keeps its next step; reading comes first |

---

## 14. Changes from review

A second review raised 28 findings. Each is folded into the plan where it applies; this note records what was taken in
part or turned down, and why.

Taken in full: the screen cards (§ 4.6 and gate B17); the signed-out, warm-return and cold-launch states and the missing
rows (§ 4.5); options tables for the nine choices named (§ 1.2, § 2.2, § 2.6, § 3.1, § 3.2, § 4.2, § 6.6, § 8.7); the
optional provider name as an open question with a UI test (§ 3.6, O17); keeping Google's sheet alive across the
background (§ 3.3); children's data, consent withdrawn and significant changes (§ 10.1, § 10.5, § 10.6, O18);
Report this picture (§ 4.4); the two-step corrections (§ 3.5); the 1.0 decision, with A recommended (§ 11.1, O20);
money words per payer and the wider B5 (§ 8.9, § 1.4); the More usage screen, no promoted purchases, offers and
StoreKit messages (§ 8.7); the seven studio seams (§ 6.1); the link precedence table (§ 2.7); bridge requests across
the background (§ 6.7); dictation (§ 6.6); launch never waking the backend (§ 1.1, § 7.1, § 7.5, B6); the accessibility
additions with measured contrast (§ 9.1); the keyboard and menu bar fixes (§ 2.10); the sign-in layout and its B4
exemption (§ 3.2); one Lock Screen privacy rule (§ 7.5, B18); the iOS 26 look, icon and identity (§ 1.2); Share link
only for existing links (§ 4.2); the sign-out confirmation (§ 3.9); the privacy label rows and Apple token revocation
(§ 10.3, § 3.10); the way back from Buy on the web and O1 as a decision (§ 8.2, § 8.4); the Live Activity details
(§ 7.6); the small touches (§ 4.7); and the three nits (§ 3.6, § 9.3, § 8.4).

Taken in part, or turned down:

- **B5's word list (finding 10): "plan" is not banned outright.** The web's My comics card model words the story plan
  ("Review the plan") as a stage, and those cards appear natively. Banning the word would fail the scan on a story
  step that has nothing to do with money. Instead, the fixed stage phrases are an explicit allowlist, each entry with
  its reason, in the same way the web's guard tests pin theirs. Every other use of "plan" still fails B5.
- **B5 and the governed "Ask for a top-up" (finding 10).** The web's credit card for a governed person says "Ask for a
  top-up", which B5's new word list would catch. That card lives in the web studio, under the web's own price-pattern
  test; native screens show a governed person only the Usage row. So § 8.9 keeps the top-up words out of native
  surfaces rather than allowlisting them.
- **The In-App Purchase screen's name (finding 11): "More usage", not "More drawing time".** § 8.9 keeps "drawing time"
  for young creators, who never reach a purchase screen, and adults read "usage" everywhere else. The screen's design
  is as asked.
- **"Billed amount most prominent" is cited to Apple's subscriptions guidance, not to 3.1.2(c) (finding 11).** The
  guidelines page's 3.1.2(c) text, read on 2026-12-11, asks apps to describe what the person gets for the price but
  does not contain that wording. The rule is kept and its source is listed as not confirmed on the guidelines page.
- **Promoted purchases (finding 11).** Guideline 2.3.2's text names the older transaction observer, not
  `PurchaseIntent`; the plan names `PurchaseIntent` as StoreKit 2's way to meet the same rule. The decision (never
  promote) stands.
- **Page zoom off in the studio (finding 12 f)** applies to the browser's own pinch zoom of the chrome only. The
  studio's zoom on art stays, and the system's Zoom accessibility feature is never blocked, so low-vision readers keep
  a way to enlarge anything.
- **The verification page's timing (finding 19).** It loads when the email step appears, as asked, and also when
  Continue with Google is tapped, because Google's start needs a fresh verification token too.
- **Speech recognition permission (finding 15).** The purpose string is added as asked, but whether the iOS 26 analyzer
  shows a permission prompt could not be confirmed on an Apple page; it is checked on a device in M1.

Nothing else was turned down.
