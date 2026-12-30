# TestFlight and the App Store, field by field

Everything App Store Connect asks for, ready to copy. App Store Connect is Apple’s website for app makers:
<https://appstoreconnect.apple.com>. Written for somebody who has never shipped an app.

**Where things stand (checked against the code on 2026-12-29)**

| What | What it waits for |
| --- | --- |
| The app on your team’s own phones (TestFlight, internal testers) | Your membership of the Apple Developer Program, the pull request that brings the TestFlight workflow to the production branch, and the short set-up in [part 7](#7-the-checklist). Apple does not review this. |
| TestFlight for people outside the team | Apple’s Beta App Review, against the same guidelines as the App Store. Clear the list in [part 7](#what-still-blocks-approval-today) first. |
| The App Store | The same list, then Apple’s App Review. Joining the program is **not** the only wait: some of the list still has to be built. |

**How to read this file**

- Text in a grey box goes into the field as it is.
- `[SQUARE BRACKETS]` are blanks only you can fill. Type them into App Store Connect and never into this file: the
  repository is public.
- **You decide** marks an answer the code cannot give.
- Limits and Apple’s questions were read from Apple’s own help pages on 2026-12-29 ([links](#apple-pages-used)). If a
  screen in App Store Connect differs, the screen is right.
- The design behind the answers is [EXPERIENCE.md](EXPERIENCE.md), sections 8 and 10.

**Contents:** [1 The listing](#1-the-listing) · [2 TestFlight](#2-testflight) · [3 Privacy answers](#3-privacy-answers)
· [4 Age rating](#4-age-rating) · [5 Review notes](#5-review-notes) · [6 Screenshots](#6-screenshots) · [7 The
checklist](#7-the-checklist)

---

## 1. The listing

### Name (limit 30)

```text
DreamStream Comic Studio
```

**24 characters** of 30. Under the icon on the Home Screen the app says “DreamStream”.

### Subtitle (limit 30)

```text
Read comics. Make your own.
```

**27 characters** of 30.

### Promotional text (limit 170)

You can change this one at any time without a new version.

```text
Open a Studio Original and start reading, no account needed. Listen to it read aloud, or sign in and make a comic of your own, approving the plan before it is drawn.
```

**165 characters** of 170.

### Description (limit 4,000)

```text
DreamStream Comic Studio is a place to read comics and to make them.

READ
• Open the Library and start reading. You don’t need an account.
• Find DreamStream’s own Studio Originals beside comics published by the people who made them.
• Search the Library by title, creator or style.
• Turn pages in four ways, zoom into the art, and see two pages side by side when there is room.
• Comics that read right to left open that way.
• When a comic comes in more than one language, change its lettering while you read. The app itself is in English.
• Open the transcript to read a page’s words as text.

LISTEN
• Read to me reads the words aloud: with the cast’s recordings when a comic has them, and with your device’s voice when it doesn’t.
• Change the speed, set a sleep timer, and keep listening with the screen locked.

KEEP
• Your place in a comic is kept on your device. Signed in, you can choose to sync it to your other devices.
• Keep a Library comic offline and read it without a connection. Some comics still need one to show their lettering.

MAKE
• Sign in to open the Comic Studio. Describe a scene or paste a script, and work through the story with the Comic Director, an AI assistant.
• Choose the look, the cast and the pace. You approve the plan before pages are drawn.
• Fix the words, translate your comic, then share a link or publish it to the Library.
• My comics shows where each of your comics stands. When there is a next step, one press opens it in the Studio.
• Search your own comics by title. Once you have more than five, you can also show only the ones that need you.

ACCOUNT
• Change your name, your username and your password, and sign out your other devices.
• See how much of your usage allowance is left.

GOOD TO KNOW
• Making comics uses AI services. What you write and the pictures you add are sent to them so they can write and draw your comic.
• Making comics needs a DreamStream account, an internet connection and room in your usage allowance.
• Comics published to the Library are checked first and rated G, PG or PG-13. You can report a comic, or hide it on your device.
• The app shows no ads and does not track you.

Terms: https://dreamstreamstudio.ai/?view=terms
Privacy: https://dreamstreamstudio.ai/?view=privacy
```

**2,262 characters** of 4,000.

Where each part comes from, so you can check it on your own phone:

| Claim | In the app |
| --- | --- |
| Library without an account, Originals and community comics | `Library/LibraryScreen.swift`, `Kit/Library/LibraryShelves.swift` |
| Four page turns, zoom, facing pages, right to left | `Kit/Reading/PageTurnStyle.swift`, `Reader/ReaderLeafController.swift`, `Kit/Reading` |
| Languages and the transcript | `Reader/EditionMenu.swift`, `Reader/TranscriptPanel.swift` |
| Read to me, speed, sleep timer, lock screen | `Narration`, `Kit/Narration/NarrationOptions.swift` |
| Keep offline, and its limit | `Offline`, `Kit/Offline/OfflineWords.swift` |
| Your place on this device, and syncing it | `Kit/Reading/ReadingPlace.swift`, `Account/AccountReadingPage.swift` |
| Search, in the Library and among your own comics | `Shell/SearchTab.swift`, `Kit/Library/LibrarySearch.swift`, `Shell/MyComicsSearch.swift` |
| Making a comic | The web Comic Studio inside the app, `Workspace` |
| Where a comic stands, its next step, and the filter | `Account/MyComicCard.swift`, `Kit/Account/ComicNextStep.swift`, `Kit/Account/MyComicsFilter.swift` (the filter shows from the sixth comic on) |
| Name, username, password, other devices, usage left | `Account/AccountProfilePage.swift`, `Account/AccountSecurityPage.swift`, `Account/AccountUsagePage.swift` |
| Checked and rated G, PG or PG-13 | [public-library.md](../features/public-library.md), “The rule” |
| Report and hide | `Safety` |

Left out on purpose, because the build does not do it yet: notifications, Sign in with Apple, Google sign-in, links that
open the app, blocking a creator, widgets. Two-step sign-in is left out because the app shows whether it is on but cannot
turn it on or off, and Delete my account because it waits for row 5 of the [blocking
list](#what-still-blocks-approval-today). The words “for kids” and “for children” stay out too: Apple keeps them for the
Kids category (EXPERIENCE 10.6). Apple also wants no amounts of money in these fields.

### Keywords (limit 100, commas and no spaces)

```text
manga,graphic,novel,cartoon,storybook,picture,book,reader,aloud,offline,drawing,artist,script
```

**93 characters** of 100 (Apple counts bytes; 93 here). No names of other apps, companies or characters. The words of
the name and the subtitle are left out because Apple already searches them.

### What’s New

Apple does not ask for this on the first version. For the first update, write what changed. A shape to copy:

```text
• [What is new, in one plain line]
• [What works better]
• Fixes for problems you told us about. Write to support@dreamstreamstudio.ai any time.
```

### Web addresses

| Field | Copy this | What is there today |
| --- | --- | --- |
| Support URL (required) | `https://comics.dreamstreamstudio.ai/#faq` | The Comic Studio site’s questions and answers. The last answer gives the support email address, and the foot of the page has Contact and Send feedback (`components/comicshost/landing/RegisterFaq.tsx`, `components/comicshost/ComicsLanding.tsx`). |
| Marketing URL (optional) | `https://comics.dreamstreamstudio.ai/` | The Comic Studio site’s first page. |
| Privacy Policy URL (required) | `https://dreamstreamstudio.ai/?view=privacy` | The privacy policy. The app opens the same page from Account and from sign-in (`Account/SignInSheet.swift`). |

- If the Support field refuses the `#faq` part, use `https://dreamstreamstudio.ai/?home=1`. That page shows the support
  address in plain sight, but it is mostly about DreamStream’s other products.
- There is no page of its own for support, and no page says how fast a report is answered. Apple’s guideline 1.2 expects
  both an easy way to reach you and quick answers (EXPERIENCE 10.2, O14). See [part
  7](#what-still-blocks-approval-today).
- The privacy policy does not mention the app yet. See [part 3](#the-privacy-policy-itself).

### Category

Primary **Graphics & Design**, secondary **Books** (EXPERIENCE 10.6). The build already says Graphics & Design. Never
tick **Made for Kids**.

### Copyright

```text
[YEAR OF FIRST RELEASE] [FULL LEGAL NAME OF THE PERSON OR COMPANY THAT OWNS THE APP]
```

Leave out the © sign: Apple adds it.

### The other questions on these screens

| Question | Answer |
| --- | --- |
| Primary language | English (U.S.) |
| Bundle ID | `ai.dreamstreamstudio.comicstudio` |
| SKU (a private label only you see) | `dreamstream-ios` |
| Price | The tier that charges nothing. The app sells nothing (EXPERIENCE 8.2, option A). |
| Availability | United States only for version 1.0 (EXPERIENCE 10.7) |
| Release | “Manually release this version” |
| Content rights: does the app show content that belongs to others? | Yes: the Library shows comics made by its members. Apple then asks whether you have the rights. **You decide**, with whoever advises you on law. Section 4 of the [terms](https://dreamstreamstudio.ai/?view=terms) has a member’s permission to host their work and show what they publish. |
| Export compliance (encryption) | Already answered in the build (`ITSAppUsesNonExemptEncryption` is false in `ComicStudio-Info.plist`), so App Store Connect should not ask |
| Accessibility Nutrition Labels | Leave empty until somebody has tested each claim on every common task, the Studio included (EXPERIENCE 9.1) |

---

## 2. TestFlight

TestFlight is Apple’s app for trying builds before they are in the store. **Internal** testers are up to 100 people in
your App Store Connect team: no review. **External** testers are up to 10,000 people you invite: Apple reviews the first
build of each version. Every build stops working for testers 90 days after it was uploaded.

Fill these in once, under **TestFlight → Test Information**. The workflow that uploads the builds does not do it for you
(`apple/ComicStudio/scripts/testflight.py` makes the internal group and invites the account holder, nothing more).

### Beta App Description

```text
DreamStream Comic Studio lets you read comics and make your own.

Reading needs no account. Making a comic needs a DreamStream account. The Library, Search, the reader, My comics, sign-in and Account are made for iPhone and iPad. The Comic Studio, where comics are made, is our website shown inside the app.

This is a test version. Things can still change or break. Comics you make are saved to your account, not only to this app.
```

**431 characters**.

### Feedback Email

```text
support@dreamstreamstudio.ai
```

This is the address the app’s own Help page uses. Testers’ screenshots and crash notes also arrive in App Store Connect.

### Marketing URL and Privacy Policy URL

The same two as in [Web addresses](#web-addresses).

### What to Test (asked for each build)

```text
Thank you for trying DreamStream. About fifteen minutes is enough.

1. Open the Library and read a Studio Original. Turn some pages, turn the phone on its side, and zoom in.
2. Open the reader’s settings and try another page turn.
3. Start Read to me, lock the screen, and check that it keeps going.
4. Keep a comic offline, switch on Airplane Mode, and open it again.
5. Close the app in the middle of a comic, then come back. You should be on the same page.
6. Sign in with your email and open My comics. If a comic shows “Next: …”, press it. The Studio should open at that step.
7. In Search, choose My comics and look for one of yours by its title.
8. In Account, open Profile, Security and Usage. Do they show what you expect?
9. Open the ⋯ menu while you read a comic and look at Report and Hide.

Tell us: what was slow, what you could not find, and any words that made no sense.

Not in this version: notifications, Sign in with Apple, Google sign-in, and comic links that open the app.
```

**994 characters**.

### Beta App Review: contact and sign-in (external testing only)

| Field | Yours to fill |
| --- | --- |
| First name | `[FIRST NAME]` |
| Last name | `[LAST NAME]` |
| Phone number, starting with + and the country code | `[PHONE]` |
| Email | `[EMAIL]` |
| Sign-in required | Yes |
| User name | `[REVIEW ACCOUNT EMAIL]` |
| Password | `[REVIEW ACCOUNT PASSWORD]` |
| Review notes | The text in [part 5](#5-review-notes) |

---

## 3. Privacy answers

Under **App Privacy → Get Started**. These become the privacy label on the app’s page. Apple counts what the app **and**
your own website inside the app send off the device and keep. The Comic Studio is your website inside the app, and
Create account opens your website’s sign-up page, so what they collect counts too.

`PrivacyInfo.xcprivacy` is a list of the same facts inside the build. It names the same types as the table below, each
linked to the person and none used for tracking. `apple/ComicStudio/scripts/check-apple.sh release` fails a build whose
list says anything else. EXPERIENCE 10.3 names a file `PRIVACY.md` as the source of truth. That file does not exist, so
both were traced to the code itself.

### First question

> Do you or your third-party partners collect data from this app?

**Yes.**

### Which types, in Apple’s order

Tick the ones that say **Yes**. For each of them Apple then asks three things: what it is used for, whether it is linked
to the person, and whether it is used for tracking. **Tracking is No for every line.** The code has no advertising or
analytics kit and shares nothing with data brokers.

| Apple’s type | Answer | Used for | Linked | Where it comes from |
| --- | --- | --- | --- | --- |
| **Contact info** | | | | |
| Name | Yes | App functionality | Yes | Sign-up, and Account → Profile |
| Email address | Yes | App functionality. Developer’s advertising or marketing: [U1](#not-settled-by-the-code) | Yes | Sign-up and sign-in |
| Phone number | **Yes** | App functionality | Yes | An optional box on the web sign-up page that Create account opens (`components/AuthPage.tsx`). It counts even if most people leave it empty. [U1](#not-settled-by-the-code) |
| Physical address | No | | | Never asked |
| Other user contact info | No | | | Never asked |
| **Health and fitness** (both) | No | | | Never asked |
| **Financial info** (all three) | No | | | The app sells nothing and shows no payment form |
| **Location** (precise, coarse) | No | | | No location code. The app’s photo picker redraws each photo without its location (`Platform/PhotoTranscoder.swift`) |
| **Sensitive info** | No | | | Never asked. People can write anything in a comic; that is Other user content |
| **Contacts** | No | | | The address book is never opened |
| **User content** | | | | |
| Emails or text messages | No | | | Messages to the Comic Director are Other user content |
| Photos or videos | Yes | App functionality | Yes | Pictures, drawings and camera photos added to a comic, and a profile photo |
| Audio data | No, see [U2](#not-settled-by-the-code) | | | Talking instead of typing turns into words on the device by default |
| Gameplay content | No | | | Not a game |
| Customer support | Yes | App functionality | Yes | Report a comic, feedback sent from the Studio, and emails to support |
| Other user content | Yes | App functionality | Yes | Comics, scripts, messages to the Director, captions |
| **Browsing history** | No | | | Apple means web pages. Which comics a person reads is not that |
| **Search history** | No, see [U3](#not-settled-by-the-code) | | | Search words go to the catalog to find titles. The app keeps no list on any server |
| **Identifiers** | | | | |
| User ID | Yes | App functionality | Yes | The DreamStream account and the username |
| Device ID | **Yes** | App functionality | Yes | When the Studio signs in, it stores a random number for this device, its kind and when it was last used, for the list of signed-in devices (`services/deviceSessions.ts`). Not the advertising number |
| **Purchases** | No | | | Nothing is sold. Change this before anything is |
| **Usage data** | | | | |
| Product interaction | Yes | App functionality. Analytics: [U4](#not-settled-by-the-code) | Yes | In the Studio: likes, reading places when a person turns syncing on, which notices were opened. In the app itself: the page reached in up to 24 public comics, for 30 days, once the person turns on Sync my reading progress; until then, and for everything read before, reading places stay on the device |
| Advertising data | No | | | No ads |
| Other usage data | No | | | |
| **Diagnostics** | | | | |
| Crash data | **Yes** | App functionality | Yes | When the Studio’s page crashes, it sends the error and where in the code it happened (`components/common/ErrorBoundary.tsx`). The app itself uploads no crash reports, and Apple’s own do not count |
| Performance data | **Yes** | App functionality | Yes | How long a Motion comic took to make in the Studio, and whether it worked (`components/comicstudio/export/motionComic.ts`) |
| Other diagnostic data | Yes | App functionality | **Yes** | Other errors in the Studio, sent with the account when somebody is signed in (`services/telemetry.ts`), and the hidden “are you a person” check, which looks at the device. Whether the company behind that check links it to anybody is not in the repository; “linked” covers both |
| **Surroundings**, **Body** | No | | | Nothing of the kind |
| **Other data** | Yes | App functionality | Yes | Date of birth, for the young-creator protections, and a person’s own AI provider key when they save one |

### Not settled by the code

| # | What | What to do |
| --- | --- | --- |
| U1 | The web sign-up page has an optional phone number and an optional box for marketing emails. The code cannot say whether you send such emails. | Tick “Developer’s advertising or marketing” for the email address if you do. **You decide**: taking the phone box off that page would make the label shorter. |
| U2 | EXPERIENCE 10.3 says the choice “Browser dictation, online” is hidden inside the app. The code does not hide it. With it on, the browser’s speech service (on an iPhone, Apple’s) may hear the voice. DreamStream receives only the words. | “No” fits what DreamStream collects. Hide that choice inside the app, or confirm you are happy with it. |
| U3 | Whether the catalog’s provider keeps the search words in its own records. This is question W8 in EXPERIENCE 12.3, still open. | Ask whoever runs the backend. If they are kept, answer Yes to search history. |
| U4 | Whether anybody studies which notices people open to improve the product. | If yes, also tick “Analytics” for product interaction. |
| U5 | How long the AI services keep what they are sent. It is not in the repository. | Read each service’s terms. It changes your privacy policy, not these answers. |

If you tick a second use under U1 or U4, or take the phone box away, the build’s list has to change too. Ask whoever
works on the app to change `PrivacyInfo.xcprivacy` and the list in `check-apple.sh` that it is held against, and upload a
new build.

**Where this differs from the design.** EXPERIENCE 10.3 does not name the phone number or the device ID. It expects crash
and performance data only from the app itself, never from the Studio’s page. It calls the diagnostics not linked. In the
code, the web pages inside the app send all of these with the account, so the table and the build’s list follow the code.

### The privacy policy itself

Before review the [policy](https://dreamstreamstudio.ai/?view=privacy) (`components/PrivacyPolicy.tsx`) needs you, or
whoever advises you on law, to look at three things:

- It never mentions the iPhone and iPad app, the date of birth, the optional phone number, the list of signed-in devices,
  the person check, or comics kept offline by the app.
- It says the service is not intended for children under the applicable legal age. The sign-up page accepts people from
  the age of 8, and the Studio has protections for young creators. The two must agree.
- Its list of AI services is not complete. It says OpenRouter gets picture requests only, but the words of a story and
  messages to the Comic Director go through it too, and the companies it passes them to are not all named. Name every
  one: Apple’s guideline 5.1.2(i) asks you to say clearly where personal data goes, AI included.

---

## 4. Age rating

Under **App Information → Age Rating**. You answer questions and Apple works out the rating. The plan recommends **13+**
(EXPERIENCE 10.6, option A; O2), and the honest answers below lead there.

The code settles what is **allowed**: nothing above PG-13 (`shared/comic/safety.ts`,
`server/src/comic/safety/check.ts`). It cannot say how **often** something appears in comics that people have published,
so every “how often” is yours to confirm.

| Apple’s question | Answer | Why |
| --- | --- | --- |
| **In-app controls** | | |
| Parental controls | No | There is nothing for a parent to set |
| Age assurance | No. **You decide** | Sign-up asks for a date of birth, which is the person’s own word. The app does not use Apple’s Declared Age Range |
| **Capabilities** | | |
| Unrestricted web access | No | There is no address bar. A link to another site opens as one page in a Safari sheet (`Kit/Web/StudioNavigationPolicy.swift`). A “Yes” would mean 16+ |
| User-generated content | **Yes** | The Library shows comics made by members |
| Social media | **Yes**. **You decide** | People find comics by others in the Library, and can like them in the Studio. Apple counts a feed of people’s work. This alone gives 13+ |
| Social media disabled for users under 13 | No | It needs Apple’s Declared Age Range, which is not built |
| Messaging and chat | No | People cannot write to each other in the app. The Comic Director is an AI, not a person |
| Shared location | No | |
| Advertising | No | |
| **Mature themes** | | |
| Profanity or crude humor | Infrequent. **You decide** | PG-13 allows moderate language, never slurs or the strongest words |
| Horror or fear themes | Infrequent. **You decide** | PG-13 allows horror and suspense without gore |
| Alcohol, tobacco or drug use or references | Infrequent. **You decide** | PG-13 allows mentions that do not make it look good |
| Dating and relationships | No | |
| **Medical or wellness** (both) | No | |
| **Sexuality or nudity** | | |
| Mature or suggestive themes | Infrequent. **You decide** | Romance stops at a kiss at every rating, but Apple also counts crime, trauma, hard moral choices and war here, and a PG-13 story can hold them. “Frequent” would mean 16+ |
| Sexual content or nudity | None. **You decide** | Always refused. But Apple counts “mild romantic intimacy” here, and a kiss is allowed. If you think a kiss is that, answer Infrequent: still 13+ |
| Graphic sexual content and nudity | None | Always refused |
| **Violence** | | |
| Cartoon or fantasy violence | Frequent. **You decide** | Action and fantasy battles are allowed at PG and PG-13, and are common in comics. Still 13+ |
| Realistic violence | Infrequent. **You decide** | PG-13 allows intense action with hardly any blood. “Frequent” would mean 18+ |
| Prolonged graphic or sadistic realistic violence | None | Always refused |
| Guns or other weapons | Infrequent. **You decide** | Allowed in action at PG-13 |
| **Chance-based activities** (gambling, simulated gambling, contests, loot boxes) | No to all | |

**Expected result: 13+.** If App Store Connect shows something else, stop and check the answers against this table. Do
not change one just to move the number.

Only you can settle, with whoever advises you on law:

1. Sign-up accepts people from the age of 8, and the store would say 13+. Is that what you want at launch?
2. How a grown-up says yes for somebody under 13 (EXPERIENCE 10.5, O18). Nothing is built.
3. What Texas, Utah and Louisiana ask of you (EXPERIENCE 10.6). Nothing is built. In Texas a later change of the rating
   counts as a significant change, so get it right the first time.

---

## 5. Review notes

Under **App Review Information**. This is a letter to the person at Apple who tries the app.

### Contact and sign-in

| Field | Yours to fill |
| --- | --- |
| First name, last name | `[FIRST NAME]` `[LAST NAME]` |
| Phone number, starting with + and the country code | `[PHONE]` |
| Email | `[EMAIL]` |
| Sign-in required | Yes |
| User name | `[REVIEW ACCOUNT EMAIL]` |
| Password | `[REVIEW ACCOUNT PASSWORD]` |

Make the review account yourself, on the website, just for Apple:

- An adult date of birth, no two-step sign-in, and no AI provider key of its own.
- Enough usage allowance to make a short comic. Check it in Account → Usage.
- One finished comic and one half-made comic in it, so My comics is not empty.
- Sign in with it once in the TestFlight app before you send the app to review.
- Its email and password go only into App Store Connect.

### Notes (limit 4,000 bytes)

Every line is true of the app today.

```text
WHAT THE APP IS
DreamStream Comic Studio is for reading comics and making them. The Library, Search, the reader, Read to me, My comics, sign-in and Account are native. The Comic Studio, where comics are made, is our own website shown inside the app, with native photo picking, camera, microphone, haptics and share sheet.

HOW TO TRY IT
1. Library: tap a cover and read. No account is needed.
2. In the reader, start Read to me. It keeps playing with the screen locked, which is why the app declares background audio.
3. Account (the person button at the top) > Sign in, with the review account above.
4. My comics: each comic shows where it stands. Press one, or its “Next” button, to open it in the Studio. The Comic Director is an AI assistant. It shows a plan, and pages are drawn only after you approve it. A page can take a few minutes.
5. Account also holds Profile, Security (password and signed-in devices), Usage, Downloads, Hidden comics and Help.

MONEY
This version sells nothing. Usage is an included allowance. People who use their own AI provider key pay that provider directly. In the United States the Studio may show them a link to that provider’s website, which opens in Safari.

CONTENT AND SAFETY
Comics are rated G, PG or PG-13; nothing above PG-13 is allowed. Words and pictures are checked automatically, and a comic is checked again before it can be published. Any published comic can be reported from its menu, with or without an account. A person can also hide a comic on their device. Reports go to our team. Support: support@dreamstreamstudio.ai, also in Account > Help.

AI SERVICES
What a person writes and the pictures they add are sent to AI services to write and draw their comic.

PERMISSIONS
Camera, microphone and speech recognition are asked for only when a person uses them in the Studio. Dictation is recognised on the device.
```

**1,867 characters**, 1,873 bytes of 4,000.

### Add these lines only once they are true

Each one is on the [blocking list](#what-still-blocks-approval-today). Apple rejects notes that promise what is not
there.

| When this works | Add this |
| --- | --- |
| Delete my account opens its sheet in Account | `ACCOUNT DELETION: Account > Delete my account. It signs the person out and hides their public comics at once. Signing in within 30 days offers to keep the account; after that it is deleted for good.` |
| A creator can be blocked | `BLOCKING: a comic’s menu > Block this creator. Account > Blocked creators undoes it.` |
| An AI picture can be reported | `AI PICTURES: every generated page and cover has “Report this picture” in its menu.` |
| The app asks before sending to AI services | `AI PERMISSION: asked the first time a person opens the Studio, before anything is sent.` |
| The privacy policy names every AI service | `Our privacy policy names every AI service that receives them.` (at the end of AI SERVICES) |
| A grown-up can say yes for somebody under 13 | `UNDER 13: [how the grown-up gives permission, in one line].` |
| Your support page says how fast you answer | `We look at reports within [THE TIME YOUR SUPPORT PAGE PROMISES].` |
| Sign in with Apple is on | `SIGN IN WITH APPLE: offered beside the other ways in. Hide My Email works. Apple’s authorization is revoked when the account is deleted for good.` |

---

## 6. Screenshots

Apple takes 1 to 10 for each size. Six are enough. The first ones matter most, because search results show them.

| # | Screen | Caption (six words at most) | How you get it |
| --- | --- | --- | --- |
| 1 | The Library, with a Studio Original on top | Open a comic, start reading | UI test, `design-public-library.png` |
| 2 | A page of The Weaver and the Seventh Parrot in the reader | Pages that turn like paper | UI test, `design-published-reader.png` |
| 3 | The Comic Studio with a plan waiting for a yes | You approve before it’s drawn | By hand, signed in with the review account |
| 4 | My comics | Pick up where you left off | By hand, signed in with the review account. The test’s `design-my-comics-signed-in.png` shows the right screen, but its two invented comics have no covers |
| 5 | Read to me, on a Studio Original | Listen while you look | By hand. The test’s `design-read-to-me-bar.png` shows the right screen with a test comic, not an Original |
| 6 | A comic’s own page | See what a comic is about | UI test, `design-comic-page.png` |

- Show only Studio Originals and comics you own, and no real person’s name. In the review account, use a name that is
  not somebody’s.
- Never use `design-workspace`, `design-studio-bridge`, `design-local-reader` or `design-local-editor`. The first two
  show test pages, and the last two show tools the store version does not have.
- Every picture must show the app itself. Put the caption above or below the screen, never over the art.
- No amounts of money, and no child’s account as the main picture (EXPERIENCE 10.6). The pictures must suit everybody,
  also when the app is rated 13+ (guideline 2.3.8), so choose gentle pages.

### Sizes

The repository says only “the largest iPhone and the largest iPad” (EXPERIENCE 1.2) and gives no numbers. These are
Apple’s, upright, in pixels:

| For | Size | Needed? |
| --- | --- | --- |
| iPhone, largest | 1320 × 2868 (also taken: 1290 × 2796, 1260 × 2736) | What the plan asks for |
| iPhone, middle | 1206 × 2622 or 1179 × 2556 | Listed by Apple as required |
| iPad, 13-inch | 2064 × 2752 or 2048 × 2732 | Required, because the app runs on iPad |
| iPhone Duo | 1398 × 2034 closed, 2007 × 2853 open | Required from April 2027 for apps built with the iOS 27.1 kit or later. The TestFlight workflow builds with Xcode 27.2, so this will apply |

JPG or PNG, with no transparency. If App Store Connect refuses a PNG for that, open it in Preview and export it as JPEG.

### Getting the ones the tests make

The iPhone UI tests photograph the app on every change to it (`attachDesignScreenshot` in
`apple/ComicStudio/ComicStudioUITests`):

1. On GitHub open **Actions** and choose **Comic Studio Apple app** on the left. Open the newest green run that does not
   say “Scheduled”; the nightly runs do not have these pictures. If there is none, press **Run workflow**, leave the
   nightly box empty, and wait for it to turn green.
2. At the bottom, under **Artifacts**, download `ComicStudio-iPhone-Screens-1` and `ComicStudio-iPhone-Screens-2`. The
   nightly run’s `ComicStudio-Nightly-Screens` has the Library as it really is that day.
3. Check the size: in Finder, select a picture and press ⌘I. The tests use whichever iPhone the build machine has, so
   the size may not be one Apple takes.

If it is not, or for iPad and for the three by hand: on a Mac, open the project as the [app’s
README](../../../apple/ComicStudio/README.md#run-on-a-mac) says, choose the largest iPhone or the 13-inch iPad in the
simulator, open the screen, and save a screenshot (⌘S in Simulator). The tests save no iPad or iPhone Duo pictures.

---

## 7. The checklist

### What you do, in order

**To get the app onto your own phone through TestFlight**

- [ ] 1. Join the Apple Developer Program at <https://developer.apple.com/programs/enroll/>. Choose with care between
      joining as yourself and as a company: the store shows that name as the seller.
- [ ] 2. Sign in to App Store Connect and accept any agreement it shows (also under **Business**).
- [ ] 3. Under **Users and Access → Integrations**, press **Request Access** the first time, tick the box and press
      **Submit**. Only the Account Holder can do this, and Apple may take some time to approve it. Then open **Team
      Keys**, press **Generate API Key**, give it any name and the **Admin** role, and press **Generate**. Download its
      `.p8` file. Apple offers it once, so keep it somewhere safe, and never in the repository.
- [ ] 4. On GitHub, under **Settings → Secrets and variables → Actions**, press **New repository secret** three times:
      - `ASC_KEY_ID` is the key’s ID, shown beside the key.
      - `ASC_ISSUER_ID` is the Issuer ID, shown above the list of keys.
      - `ASC_KEY_P8` is the whole text of the `.p8` file. Open it in TextEdit and copy everything, the first and last
        lines too.
- [ ] 5. Check that **TestFlight** is in the list on the left under **Actions**. If it is not, the pull request with the
      iPhone app has not been merged into `Dreamstrream-v1` yet. Merge it first.
- [ ] 6. **Actions → TestFlight → Run workflow**. If the run waits for your approval, press **Review deployments** and
      approve it. It registers the app’s identifier, then stops and asks for the app’s record.
- [ ] 7. In App Store Connect, **Apps → + → New App**: iOS, the name from part 1, English (U.S.), bundle ID
      `ai.dreamstreamstudio.comicstudio`, SKU `dreamstream-ios`, Full Access.
- [ ] 8. Run the workflow again. When Apple has processed the build, the invitation arrives by email. Install
      **TestFlight** from the App Store on your iPhone and accept it.
- [ ] 9. Add your team. First, under **Users and Access → People**, press **+** and invite each person with the Developer
      or Marketing role; they must accept the email. Then open the app, **TestFlight**, the group **DreamStream team**,
      press **+** beside Testers, tick them and press **Add**. Then fill in part 2.

**To get ready for the App Store, while people test**

- [ ] 10. Fill in the listing, the privacy answers and the age rating (parts 1, 3 and 4).
- [ ] 11. Make the review account (part 5).
- [ ] 12. Make the screenshots (part 6).
- [ ] 13. Clear the blocking list below.
- [ ] 14. Pick a build of version 1.0, press **Add for Review**, then submit it.
- [ ] 15. When Apple approves it, press **Release this version**. Use phased release for later updates.

The first steps are described in more detail in the [app’s README,
TestFlight](../../../apple/ComicStudio/README.md#testflight). Until you join, and once that pull request is merged, the
app can go onto your own iPhone from a Mac, for 7 days at a time: [Put it on your
iPhone](../../../apple/ComicStudio/README.md#put-it-on-your-iphone-from-a-mac-free).

### What the build already does

- Once steps 1 to 8 are done: builds, signs, numbers and uploads itself, makes the internal group “DreamStream team” and
  invites the account holder (`.github/workflows/testflight.yml`).
- Answers the encryption question, declares background audio, and gives a reason for the camera, the microphone, saving
  to Photos and speech.
- Carries a privacy list (`PrivacyInfo.xcprivacy`) with the same types as [part 3](#3-privacy-answers), an icon at the
  store’s size and a launch screen.
- Leaves the test-only editor and PDF tools out of the store build, and checks that they are out.
- Has a native Library, search, reader, My comics, sign-in and Account, so it is not only a website (guideline 4.2).
- Lets anybody report a published comic, and hide one on their device.
- Has the app’s half of blocking a creator and of reporting a picture in one’s own comic. Neither shows until the server
  can do it (rows 1 and 2 below).
- Has the whole of Delete my account, waiting for one step on the server (row 5 below). The row is always there; until
  that step it offers an email to support.
- Hides Apple and Google sign-in, links into the app, password AutoFill and notifications, because the TestFlight build
  is not signed for them.

### What still blocks approval today

The risks of EXPERIENCE 10.1 and 10.2, checked against the code as it is, not as planned. Rows 1 to 5 go straight
against a guideline, so expect a rejection while one of them is open. App Store Connect does not let you submit without
row 6.

| # | What is missing | Apple’s guideline | Today | Who |
| --- | --- | --- | --- | --- |
| 1 | A way to **block a creator** | 1.2 | The app’s half is built and stays out of sight until the server can block. That needs a new table, your yes to it, and its SQL applied. Hide this comic hides one comic on one device, which is not the same | You, then server |
| 2 | A way to **report an AI picture** | 1.2 | The app’s half is built for the reader of one’s own comics and stays out of sight until the server takes such reports. The Studio’s is not built | Studio and server |
| 3 | **Asking first** before sending words and pictures to AI services | 5.1.2(i) | Not built. The terms at sign-up are not enough | App, Studio and server; you approve the words |
| 4 | **A grown-up’s yes** for somebody under 13 | 5.1.4 | Not built | You with legal advice, then app and server |
| 5 | **Delete my account** in the app | 5.1.1(v) | Built. It works only once `server/sql/account_deletion.sql` has been applied; until then the row says that it isn’t available yet and offers an email to support, which somebody has to read. The repository cannot say whether the SQL has been applied: sign in to the app and tap the last row of Account | You |
| 6 | The **age rating** and the **privacy answers** | 2.3.6, 5.1.1 | Ready above, not sent | You |
| 7 | **How fast you answer reports**, on a support page | 1.2 | Not published. The plan recommends within 24 hours (O14) | You, then the website |
| 8 | A **privacy policy** that covers the app | 5.1.1(i) | It does not mention the app, and its list of AI services is not complete ([part 3](#the-privacy-policy-itself)) | You, with legal advice |
| 9 | **Version 1.0** | | The project says 0.1.0. That is fine for TestFlight. The store version must match the build’s | App |
| 10 | **State age laws** | Texas and others | Not built | You with legal advice, then app and server |
| 11 | A **review account** | 2.1 | Not made | You |

### Apple and Google sign-in: a choice

TestFlight builds offer email sign-in only, and that is allowed: guideline 4.8 asks for an option like Sign in with
Apple only when an app offers a sign-in such as Google’s.

- **The short way (recommended for the first review):** launch with email only. First check one thing. Create account
  opens your website’s sign-up page, which has a Google button whenever Google is switched on for the web. If you see it
  there, a reviewer may count it, so take it off for people who come from the app, or switch Apple on as well.
- **The plan’s way** (EXPERIENCE 10.2): both. Then you also need Apple’s keys on the server,
  `server/sql/apple_login.sql`, and your sending address registered for Hide My Email
  ([steps](../features/sign-in-with-apple.md#setup-for-the-owner)); the TestFlight build needs to be signed for it; and
  a person whose name Apple held back must not be asked for one (O17; the form still requires a first name).

### Apple pages used

Read on 2026-12-29.

- [App information](https://developer.apple.com/help/app-store-connect/reference/app-information/app-information) and
  [platform version
  information](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information)
- [Screenshot
  specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications)
- [App privacy details](https://developer.apple.com/app-store/app-privacy-details/) and the [names the build’s list
  uses](https://developer.apple.com/documentation/bundleresources/app-privacy-configuration/nsprivacycollecteddatatypes/nsprivacycollecteddatatype)
- [Age rating values and
  definitions](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions/)
- [Provide test
  information](https://developer.apple.com/help/app-store-connect/test-a-beta-version/provide-test-information)
- [Get access to the App Store Connect
  API](https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-api/) and [add internal
  testers](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/)
- [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/): 1.2, 2.3, 4.8 and 5.1
