# 0011. Pages, games and slides are written in the answer, and tried out before they are handed over

- **Status:** Accepted
- **Date:** 2026-12-30
- **Code:** `shared/websitePage.ts`, `shared/slideDeck.ts`, `server/src/ai/studio/`, `components/chat/WebsiteCard.tsx`,
  `components/chat/SlidesCard.tsx`, `components/chat/pageTrial.ts`, `components/chat/turnNotes.ts`
- **Related:** ADR 0005 (Code Studio retired). Credits: [`CREDITS-OPEN-DESIGN.md`](../chat/CREDITS-OPEN-DESIGN.md)

## Context

People ask the chat to build things: a site for a business, a snake game, a calculator, slides. Since Code Studio was
retired there was nowhere for such a thing to go. Models tried anyway, and failed in the same few ways:

- **The page went into a tool call.** A few hundred lines of HTML inside JSON are cut or garbled, the call fails, and
  the model tries again until its steps are used up.
- **The page was cut** at the answer's length limit, and nobody finished it.
- **Nobody had run it.** The answer said it worked; the page stopped at its first line of script.
- **The turn ended without saying so.** Steps ran out in the middle and the answer announced work that never came.

Three open-source projects were looked at as MCP servers: `nexu-io/open-design`, `nexu-io/codex-slides` and
`browser-use/browser-use`. The first two run on one person's own computer and speak MCP over stdio to a program there,
so a web app with many users has nothing to connect to. What makes their output good is not the server: it is their
design rules, which can be used. Browser Use also has a hosted server, which bills the account of whoever owns the key.

## Decision

1. **The result is one fenced block of the answer.** ` ```html ` is a whole page, game or app; ` ```html-edit ` changes
   the newest one with search and replace pairs that the server applies; ` ```slides ` is a Markdown deck the app lays
   out. No tool, no JSON, no new storage: it streams, it is saved with the chat, every model can do it, and the next
   message changes what is there. A part that was asked for as if it were a page of its own stays in the page it went
   into.
2. **The rules come from the design projects**, condensed: a look with real values, rules for pages, rules for games and
   tools, rules for slides. They are sent only when something is being built. Every other chat gets a few lines saying
   where a page and slides belong, because no reading of the request is right every time and in every language.
3. **Every tool feeds the build.** A new page starts with search, reading, pictures, Python and whatever fits its
   subject; tools whose result is only a card beside the page wait. All other tools of the app, and those of the
   person's own servers, are named to the model in one line (`more_tools`, `server/src/ai/tools/moreTools.ts`) and are
   on the table from the next step when it asks. This holds for every chat, not only for builds. The rules about
   connected accounts, free models and paid helpers decide first; the list only holds what is left.
4. **Pictures go in by address.** A picture is far too long for a model to write out, so the page says
   `picture:1a2b3c4d` (a hash of the picture, `shared/pagePictures.ts`) and the app puts the picture in when it shows
   the page or saves the file. That covers what the person attached, what Python computed and what `generate_image`
   drew. On a build the AI may draw up to three pictures without being asked for each, only with the person's own image
   key.
5. **3D is built in.** A page can import `three` and a few of its add-ons (`shared/pageModules.ts`). They come from our
   own origin and go into the downloaded file; nothing is loaded from a CDN.
6. **The rules ask for more than correct.** One idea that belongs to this subject, one signature moment, and the whole
   browser to make it with. What stays fixed: it works, it can be read and used by everyone, and nothing in it is made
   up.
7. **The server finishes and checks.** A page cut at the length limit is continued, up to three parts. So is a deck, and
   so is a page that was written out again because a change did not fit; if that page still stops in the middle, the one
   there was stays and the answer says so. A page that was asked for has its scripts compiled, never run
   (`pageCheck.ts`), and one that cannot run is sent back once. An extra call starts only while the turn is within its
   spending hold, so a turn goes over by one call at most.
8. **The browser tries it out.** A new page is opened in its sandbox, its start button, keys and buttons are pressed and
   its errors caught, and then the person gets a fresh copy. The card says what was tried. When something breaks it says
   so and offers **Fix it**, which sends a message like any other: it spends, so it is never pressed for them. A page
   that sends itself to another site is brought back once and then rests until the person opens it.
9. **An answer that is not finished says so**, at its end, with Continue. What must be known before reading stands
   before the answer. What the model got past by itself, such as a lookup that failed and worked the second time, is
   only a broken bar in the line above it.
10. **Browser Use is a ready-made choice with the person's own key.** A shared browser for everyone would be paid by us
    for every run and is not switched on by this decision.

## Consequences

- The page runs in a frame of its own origin (`allow-scripts`, never `allow-same-origin`). It cannot reach the app, the
  session or the chat. Its policy lets it load Google's fonts, and pictures, sound and film from any https address, and
  nothing else: no library from a CDN, no API, no embedded site, and nothing is kept between visits, so what a tool
  found goes into the page as data.
- Three.js makes a downloaded 3D page larger by its own size.
- Asking for a tool costs a step. The list of names costs a few hundred tokens a call, about as much as three tools.
- One page, one file. A site of several pages or with a server behind it is out of reach here.
- The trial finds what breaks on opening, pressing and typing. It does not know whether a game is fun or its rules
  right, and the card claims no more than what was tried.
- A page that loops for ever is stopped by its own process in browsers that isolate sandboxed frames. Elsewhere it can
  hang the tab, as it would when the person played it.
- An app that does not know these blocks shows them as code (iOS today, `docs/ios/COORDINATION.md`).
