# Simple creation: the Director talks your way (kids-talk KID-1), Make my comic (kids-make KID-4), and Say it or type it (KID-5)

The Director answers each person in one of four voices: **young**, **simple**, **balanced** or **detailed**. The voice
sets how much of a reply shows before More, how many next-step chips sit under it, whether the recap shows, and which
words the Director may use. It is worked out again on every turn from what the studio already knows. Nothing about it
is stored, except a comic's own explicit choice (`doc.settings.voice`) and the account preference in Preferences.

## 1. Where it lives

| Part | File |
|---|---|
| Voices, profiles, precedence, More, plain words, turn intent | `shared/comic/voice.ts` |
| The voice from a doc (a stated age over every message the comic holds, writing signals over the last 40) | `shared/comic/voiceDoc.ts` (`voiceOfDoc`), shared by the server and the studio |
| Chip caps and blocking cards | `shared/comic/chipPolicy.ts` |
| The hint and its validator | `shared/comic/events.ts` (`StudioHint`, `normalizeStudioHint`) |
| The turn's voice, the VOICE block, the rating clamp, the viewing line | `server/src/comic/voice.ts` |
| The studio's own lines per voice | `server/src/comic/voice/lines/{young,simple,balanced,detailed}.ts` (`studioLine`) |
| "Talk simpler" and the other phrases | `server/src/comic/intents.ts` (`voiceIntent`) |
| Side questions | `server/src/comic/tools/facts.ts` (`look_up_fact`) |
| Caps (`simple`, `youngCreator`) | `shared/comic/capabilities.ts` (`COMIC_SIMPLE`), `server/src/comic/access.ts` |
| The studio's voice | `components/comicstudio/voice/useVoice.ts`, `studioHint.ts`, `voiceMenu.tsx` |
| More and the chips | `components/comicstudio/conversation/MessageItem.tsx` (`foldReply`, `ReplyMore`) |
| Preferences and sync | `components/account/DirectorVoiceCard.tsx`, `services/comicVoicePrefs.ts`, `services/cloudSync.ts`; the choice guard alone in `shared/comic/voiceChoice.ts` (the sync runs on every page's first load, which never carries the rest of `shared/comic/voice.ts`; `tests/config/platformChunks.test.ts` holds the voice module off every first load and the reader's chunk) |

## 2. The kill switch: `COMIC_SIMPLE`

`COMIC_SIMPLE` is a rollout stage (`off` | `admins` | `all`; unset = `all`), read per request into `caps.simple`. It
ships as `"all"` in `api-proxy/wrangler.jsonc` (owner decision #22) and stays as the kill switch: set it to `off` and
redeploy the API Worker, and every turn speaks balanced. With it off:
- the ⋯ menu has no "How I talk" group;
- the recap card shows as before;
- replies keep the balanced lengths and the balanced More.

The chip rules (§6) are not behind it: no chips under a question, and the cap, hold either way, on the server and in the
studio. No paid evaluation runs for any of this in CI or by an agent: the voice eval (§16) is the owner's to run, on
their own key.

## 3. Which voice

`deriveVoice` (`shared/comic/voice.ts`) takes the first that applies:

1. **The comic's own choice** (`doc.settings.voice`). Balanced or detailed wins outright. Simple stays young for a
   young creator.
2. **The account preference** (Preferences, sent with each request as `hint.voice`). The same rule as step 1.
3. **An under-13 account** (`caps.youngCreator`): young. This is owner decision #1, Simple with the young voice.
4. **A young age said in this comic**: young (owner decision #2). Only the person's own first-person words count:
   "I'm 8", "I am 7 years old", "my age is 9", "I'm in 3rd grade", "I'm a 3rd grader", "I go to kindergarten", or a
   message that is only a grade ("grade 2", "third grader here"). Never read as the person's age:
   - story text: "Mia, age 8, …", "Sam is a 4th grader…", "a kindergarten teacher";
   - quoted speech and script lines ("Panel 2: Mia: …", "MIA: I'm 7!");
   - years of something ("I'm ten years into drawing comics", "I'm 8 pages in");
   - pastes and option taps.
5. **How the person writes**, at most one step from balanced:
   - craft words or "why" questions lean detailed;
   - "easy words" or "simpler" lean simple, and so does a message where typing help fixed 3 or more words that are at
     least a fifth of its words (KID-5, `fixedLeansEasy`; read for that turn only, from `hint.fixed`);
   - writing never leads to young;
   - pastes and option answers are skipped.
6. Otherwise, **balanced**.

`caps.youngCreator` is true only when the account-age lookup succeeded and answered PG. A failed lookup never sets it,
and neither does a missing birth date. It rides on the caps only: it is never written to the doc, a log line or a
snapshot.

**A young creator** is an under-13 account or a young age said in this comic (`youngPersonIn`, shared by the server
and the studio). The protections follow the person, not the voice they picked: an under-13 account on Detailed, or a
comic set to Balanced after "I'm 9", still gets the young-only rules (§4) and the young running-out words.

**A stated age** (owner decision #2) also clamps the turn's rating to PG (`turnRating`):
- the clamp only lowers;
- it is recomputed every turn, in the stream route and in the Director's fallback, from every message the comic holds
  (`statedYoungIn`), so a long chat keeps it; the bound is the conversation's own cap (the comic keeps its last 160
  messages);
- it reaches everything the turn rates by: the doc summary, the CONTENT RATING block and `set_content_rating`
  (`turnRatingFacts`, reason `stated_age`: "Kept at PG — a young creator is making this comic"). Drawing checks keep
  the comic's own rating;
- nothing about the age is stored.

### Profiles

The surface (phone, tablet or desktop, from the hint) changes lengths only.

| Voice | Shown sentences | Words when acting | Words when talking it through | Chips | Recap | Words |
|---|---|---|---|---|---|---|
| young | 2 | 25 | 40 | 2 | no | kid words |
| simple | 2 | 35 | 60 | 2 | no | plain |
| balanced | 3 (2 on a phone) | 80 | 220 desktop, 150 tablet, 80 phone | 2 | yes | plain |
| detailed | 3 (2 on a phone) | 100 | 220 (120 on a phone) | 2 | yes | craft |

**The first answer** of a comic says back the story it heard, so that story is never folded behind More: two sentences for
young and simple, three for balanced and detailed (`storySentences`, `storyWords`), then the studio's own sentence. The
count of the person's messages decides it (`shownFor`), so the reply folds the same way while it streams and once it lands.

Young and simple ask no question before an Approve: the Director chooses and says so. Balanced and detailed ask one
question at a time.

## 4. What the Director is told

- **The VOICE block:** `voiceRules(profile, intent, { young, firstComic })`, at most 450 characters for every voice, with
  or without the young-only rules and the first comic's lines. It goes after the doc summary.
- **Three sample replies per voice:** `VOICE_SAMPLES`. None carries a price. On a first comic (`caps.firstComic`,
  fn-coach) VOICE keeps the first one and carries the coach's three lines instead: suggest 4 pages (before any page is
  planned), the free looks (only while suggest_presets is offered), a sentence per step; none on a handmade book
  (`docs/features/first-comic-coach.md`).
- **Rules 2, 3 and 8** say to follow VOICE.
- **The why (ag-receipts):** on a turn that acts, balanced and detailed get "Say why you changed it."; young and simple
  are told "choose, say what and why, say it can change". Talking it through has no why clause. The reply says why;
  the work receipt under it says what changed (`docs/features/work-receipts.md`).
- **The young voice also:** a friendly art buddy.
- **For a young creator, whatever the voice** (`TurnVoice.young`):
  - never ask for names, age, school or home;
  - never suggest the Library (owner decision #4). The publish tools' rules say the same for them: always unlisted,
    and the Library is never mentioned unless the person asks.
- **The final text runs:** read-back, then body, then `shapeReply`, then `governDollars` (on the shown part and on
  More). The studio's own words (failure lines, the composed reply, the empty-reply guard, the plan of work's card and
  messages) run `plainCopy` (the `KID_WORDS` glossary, young voice only; "cast sheets" read "character pictures"). A young voice that asks about the art model reads one line that the comic
  keeps one art helper (`model_kept`), never a model's name or price.
- **The log:** each turn logs `comic_director_voice {voice}` and nothing else about the person.

**Running out** (owner decision #3): a young creator reads only "Ask a grown-up for more", whatever voice they picked:
- the Director's reply when the allowance is used up (`BILLING_DENIED` only; other limits keep their own words);
- a paid step that would not fit (`shortCreditText` with `young`: the `run_short` line, "not enough drawing time");
- a plan of work that stops or pauses for it ("not enough drawing time", "Nothing was used up");
- the stage strip's step on a run stopped for credit (`creditStepLabel`): "Ask a grown-up for more". The stop's payer
  rides on the stage facts (`payer`), so DreamStream's allowance never reads "Top up or switch key": anyone else on
  it reads "See how to keep drawing", and only an own key reads "Top up or switch key". The comic lists, which do not
  know a stated age, read the neutral "See how to keep drawing";
- the `credit` card (`CreditCard`): "Not enough drawing time" (or "Drawing time is used up"), "Ask a grown-up for
  more", and no "Ask for a top-up", no "Use my own key" and no Top up link. "Draw what fits" stays, because it spends
  nothing new.

They see no limits and no prices.

### Studio lines

The studio's own lines (heard, voice set, gate reasons, plan ready, style locked or set, Library unavailable, estimate
ready, the turn reply's clauses, phase lines, refusal, run out, run short, model kept) come from
`studioLine(key, voice, vars, seed)`:
- each key has 2 to 4 variants, picked by the turn or message id;
- every variant carries the same facts;
- prices come in as variables from the one price formatter;
- the person's own words, a name and a link (`text`, `name`, `source`) go in as written: the young glossary never
  rewords them, so the read-back shows exactly what was heard;
- a quote that ends its own sentence carries the stop (`I heard: “… a hat.”`, never `”.` after it);
- "Library unavailable" (`library_unavailable`) is what `library_save`, `library_use` and `import_classic_cast` say
  until the Library ships: the characters and the style stay in this comic and can be reused on any page. The young
  line never names the Library;
- no line has a long dash, a run of exclamation marks or a workshop word (sheet, render, gate, breakdown, token);
- the young pool is held to grade 3.5 or lower, with at most 18 words a sentence, no banned words, no model names and
  no two openings alike (`server/src/comic/voice.test.ts`).

With the voices off, each line keeps its original wording.

### Saying it

"talk simpler", "use easy words", "keep your answers short", "explain more", "answer in more detail", "talk like a
pro", "talk normally" and "talk automatically" are caught by `voiceIntent` before the model. Each:
- commits the comic's choice (a settings patch);
- makes no model call;
- replies with one studio line.

It works from the first message, before any page exists. Only phrasings that name the way of talking count:
- a bare "simpler", "keep it simple", "more detail" or "details" is about the art, and reaches the Director;
- "tell me more", "say more" and "go deeper" ask about the last answer, and reach the Director;
- a message that answers what the last reply offered (an option, a chip) is an answer, never a voice switch.

### Side questions

A real-world question ("How tall is a giraffe?") is a side turn. It needs all of:
- a fact shape: "what is a …", "who invented …", "when did …", "what year did …", "where do …", "how tall …",
  "how do … work", "what do … eat";
- no story or opinion word ("villain", "ending", "next", "name", "should", "good", "idea", "I", "me");
- no studio word and none of this comic's names, places, title, or cast kinds ("dragon" for a cast dragon);
- 3 to 30 words on one line;
- the voices on (`COMIC_SIMPLE`);
- no open question card, no open gate and no plan of work waiting for its Approve.

"What happens next?", "What's a good name for the cat?", "How about a purple dragon?" and "Can the cat wear a hat?"
are ordinary turns. In doubt a turn is never side: a side turn cannot change the comic, while an ordinary turn can still
answer a fact. On a side turn:
- the Director gets only `look_up_fact`, which reuses Chat's Wikipedia lookup under the same budget, so the comic
  cannot change;
- the reply ends with a "Source:" line, which stays shown under More.

### Refusals

`looksLikeRefusal` no longer reads craft talk with a constructive turn as the filter. "Not yet", "until", "instead",
"but I can" or a question all count as a constructive turn, as long as no policy words appear.

## 5. More

**What the server stores:** `shapeReply` stores `Msg.text` as the shown sentences and `Msg.more` as the rest.

**What never waits behind More** (`mustShow`):
- a sentence with a price, a failure or a safety change: the shown part runs through the last such sentence;
- a question to the person;
- a sentence that says what to tap.

**A short rest stays:** fewer than 20 words are never folded (`MORE_MIN_WORDS`): a tap to read one more line costs more than
the line.

**Nothing is lost:** the shown part, a space and More read as the whole reply (`fullReplyText`). The model's history
reads both parts.

**On screen** (`ReplyMore` in `MessageItem.tsx`):
- **Phone:** a full-width 44 px "More" row (`DENSITY.touch`). Tapping it swaps in the rest and moves focus to it, so
  a keyboard or a screen reader is never left on a button that is gone.
- **Tablet and desktop:** an inline ghost "More" / "Less" button over a ds `Collapse`, which rises in, or swaps at once
  under reduced motion. `aria-controls` names the region only while it is open, because a closed `Collapse` unmounts it.
- **A reply still streaming:** folded the same way the server will fold it (`foldReply`), so the words never jump when
  it lands. The read-back of dictated words (any of its leads, `HEARD_LEADS`: "I heard:", "You told me:", "Heard
  you:" and the rest) and a side answer's "Source:" line never count toward the shown sentences.

## 6. Next-step chips

`chipPolicy` (`shared/comic/chipPolicy.ts`), on the server's suggestions and on whatever the studio would show (next
steps, then suggestions, then the fallback):
- **The cap:** two for every voice: one main step and one quiet other. The first chip is the main step (ink); the second is
  quiet (`data-step` on the chip), and beside an open Approve every chip is. A quiet **Make another** (the `new_comic` client action, the
  last chip on a finished comic) never counts toward it (`isQuietStep`; the client passes `stepOf` for its chip models).
- **No chips at all while the reply carries an open blocking card:**
  - an unanswered options question;
  - the comic's open gate;
  - a proposed plan of work;
  - an unanswered draft offer;
  - an unresolved conflict;
  - looks drawn, or drawing, with none used yet.
- **Beside an Approve one quiet chip may stay**, and it only opens or asks for something else: "See page 1 in 4 looks" with
  its price while no look was chosen, else "Read the pages". A tap on the first opens its own Approve; the book's offer
  stays. While the Approve on the screen is the one for those looks, the chip that asks for them is left out
  (`looksAsked`), and "Read the pages" may have its seat.
- **An answered question blocks nothing.** A typed reply takes the chips away at once, as before.
- **A Picked card blocks nothing either** (KID-2): it reports a choice already made.

### The chip table per voice (KID-2)

`voiceChips` / `voiceSteps` (`shared/comic/chipPolicy.ts`) run before the cap. The server applies them in
`nextStepsFor`, and the conversation applies them in `MessageItem`:
- **No fillers for anyone:** "Make it funnier" and "Add a twist on the last page" spend a turn without moving the comic
  on.
- **Young and simple:**
  - "Pick a look" (free; it opens the Style tab's Look picker) while the pages are not written. Once page 1 is, the
    same chip as every voice: "See page 1 in 4 looks", with its price (comic-studio-v4.md § Choosing a look). The
    young voice reads that a picture is not drawn again, never that it is not paid again.
  - No chips for drawing the characters before there is a plan.
  - Once the comic is done: **Read to me · Read it · Make another** for a young creator, **Read it · Read to me · Make
    another** for a simple one (fn-readaloud). "Read to me" (`READ_TO_ME`, `open_reader {immersive: true, readAloud:
    true}`) opens the full-screen reader reading the book aloud in this device's own voices, free
    (`comic-reader.md` § Read to me); the conversation drops it where the device has no voice for the comic's
    language (`useHasVoice`), leaving Read it · Make another. "Make another" is the `new_comic` client action: the studio
    asks its shell (`components/comicstudio/newComic.ts`), and the shell's own New comic link starts one.
    - Done means every page drawn and up to date, and the cover drawn and up to date (`comicDone`); a book without a cover
      needs none. A page changed since it was drawn, a cover still to draw, or one that still shows the old clothes, look
      or title is work left, so its chips (Redraw, Make the cover, Draw the cover again), each with its price, stay. A
      cover the person went back to on purpose counts as done.
    - Where a page's check noted something, the reply that finishes the book brings **Review my comic** (free) in the seat
      of Fix a page. A simple reader gets Read it · Review my comic · Make another; a young creator keeps the three above.
    - A step this turn added on a done comic (a retry, a fix, words a tap says) stays first, with Read it after it.
      Read it and Make another stand in only for the comic's sharing chips.
    - An older reply that sent "Read it" (or "Read to me") as words still opens the reader.
- **Balanced and detailed** keep their steps.
- **Every voice:** "Share it" opens Share (`SHARE_IT`, `open_share`), also under an older reply that kept only its words.

## 7. The recap

The early recap line opens a reply for balanced and detailed only, and never beside a Simple start's own story. The recap
card is no longer posted by itself: it comes when the person asks what is set so far ("what have you got?"), for balanced
and detailed. The receipt and the comic's own tabs tell the rest. The studio hides older recap cards for young and simple
(`RecapCard` reads `useVoice`).

## 8. The hint

Every message and every action (except a doc patch) carries a small hint, `StudioHint {surface, input, viewing,
voice?, fixed?}`:

| Field | Value | Where it comes from |
|---|---|---|
| `surface` | phone, tablet or desktop | `surfaceOf(useFormFactor())` |
| `input` | touch, pen, mouse, or voice | `voice` when the words sent are the ones dictation just put in the box (`saidAloud`); otherwise the last pointer type |
| `viewing` | chat, board, `page:<id>` or reader | what is in view in the studio's layout |
| `voice` | the account preference | Preferences |
| `fixed` | how many words typing help fixed in this message (0..200) | the studio's box and the Simple start's first message (`useTypingHelp.takeFixed()`; §16) |

`normalizeStudioHint` drops anything unknown, so a junk hint is ignored, never a 400. The hint lives on `ctx.hint` for
the one turn: never stored, never logged.

What it changes:
- `input: 'voice'` makes one read-back line ("I heard: …") stream first;
- `viewing: page:<id>` on a page of this comic adds a summary line, so "this page" and "here" mean that page (a focus
  wins);
- `surface` picks the profile's lengths;
- `fixed` of 3 or more that is at least a fifth of the message's words is one "easy" writing signal for that turn (§3
  step 5): it leans simple, never young, and it is read for this message only (an earlier message's count is never
  kept).

## 9. Choosing a voice

**Preferences → "How the Director talks"** (`DirectorVoiceCard`):
- a radiogroup of Automatic, Simple, Balanced and Detailed, each with its first sample reply, and 48 px rows on a
  touch screen.

New comic is one screen for everyone (§15), so the card has no switch for it. A `startSimple` stored by an older build is
kept as it is and read by nothing.

The choice applies at once. It is kept per account in this browser (`ds.comic-voice.v1:<user id>`), and blocked
storage keeps it for the page. It syncs through the account snapshot (`studios.comic {voice?, startSimple?,
typingHelp?, fingerUndo?}`), where the account's copy wins field by field. `typingHelp` is **Fix my typing** (KID-5): a switch under
the voices, for everyone and on unless turned off (`voice-dictation.md` § Typing help). `fingerUndo` is **Tap with two
fingers to undo** (VIS-2), its own card, Touch, under this one (`components/account/TouchGesturesCard.tsx`; on unless
turned off; `direct.md` § Finger taps).

**The studio's ⋯ menu → "How I talk"**, one group of `menuitemradio` rows:

| Row | What it does |
|---|---|
| Talk simpler | Sets this comic's choice to simple |
| More detail | Sets this comic's choice to detailed |
| Automatic | Clears the choice (null), so Preferences and the signals decide again |

- A comic set to Balanced checks none of the three rows.
- Each row sends a free settings patch that is not an undo step.
- The group is absent while `COMIC_SIMPLE` is off.

## 10. Where to see it

- **Settings → Gallery → Comic Studio, "Adaptive reply"** (`voice/AdaptiveReplyGallery.tsx`): one ask answered in all
  four voices, each with its More and chips, plus the phone's More row.
- **QA scene `adaptive-reply`** (`?surface=app&scene=adaptive-reply`, `&voice=young|simple|balanced|detailed`,
  `&state=reply|question`): the real reply rows; a reply that asks shows its options and no chips. Its voice picker
  stands up on a phone (one row per voice), so no voice's name is cut short.
- **Settings → Gallery → Comic Studio, "Picked for you"** (`conversation/cards/PickedGallery.tsx`): the Picked card at
  320 and on a desktop, the drawings card, a clear question, a must-ask, and the settled row.
- **QA scene `picked-card`** (`?surface=app&scene=picked-card`, `&state=picked|drawing|question|must-ask`,
  `&dir=rtl`): the real reply rows; a tap is a recorded `pick_option` with Undo.
- **Settings → Gallery → Comic Studio, "The right book"**, and the **QA scenes `shape-tiles` and `simple-empty`**: the
  Shape tiles and the picture starters (§14).
- **Settings → Gallery → Comic Studio, the plan of work** (its Book card figures), and the **QA scenes `simple-start`,
  `book-card` and `picture-picker`**: Make my comic's two taps and the Book card's pickers (§15).
- **Settings → Gallery → Comic Studio, "Typing help"**, and the **QA scene `typing-help`**: "Fixed 3 words · Undo", the
  list, right to left and turned off (§16).

## 11. Tests

**Shared:**
- `shared/comic/voice.test.ts`: precedence rows, stated age and its false positives, reading grade, `shapeReply`,
  plain copy, jargon, turn intent, writing signals.
- `shared/comic/chipPolicy.test.ts`.
- `shared/comic/events.hint.test.ts`.

**Server:**
- `server/src/comic/voice.test.ts`: the VOICE block's size and prompt growth, the young-line guard, the same facts in
  every variant.
- `server/src/comic/voice.golden.test.ts`: one request in each voice on a phone and a desktop.
- `intents`, `access`, `llm` (refusals), `replies` and `director` tests.

**Client:**
- `components/comicstudio/conversation/MessageItem.voice.test.tsx`: `foldReply` (every read-back lead, the source
  line), More on a phone (focus moves to the words) and a desktop, chip caps and blocking, the recap by voice.
- `components/comicstudio/usage/CreditCard.test.tsx`: a young creator's credit card.
- `ConversationPane.settle.test.tsx`: no chips under an open question; a typed reply takes the chips away.
- `components/comicstudio/voice/voiceClient.test.tsx`, `sendHint.test.ts`, `ComicStudio.voiceMenu.test.tsx`.
- `services/comicVoicePrefs.test.tsx`, `services/cloudSync.comicVoice.test.ts`, `qa/app/scenes/adaptive-reply.test.tsx`.

**KID-2:**
- `server/src/comic/askLess.test.ts`, `server/src/comic/kidAsks.golden.test.ts`.
- `shared/comic/pickedCard.test.ts`.
- `OptionsCard.v2.test.tsx`, `SettledCard.test.tsx`, `PickedGallery.test.tsx`.
- `MessageItem.test.tsx` (no fillers; young done chips), `components/comicstudio/newComic.test.ts`,
  `qa/app/scenes/picked-card.test.tsx`.

**KID-3:** listed in §14, "Where to see it and tests".

## 12. Left out on purpose

- **After KID-2:**
  - A speaker on tiles and "Read to me" (fn-readaloud).
  - The `original` picture kind for options (STY-5).
  - "Draw like this" through the style samples path (STY): today it attaches the drawing as the style and on the lead.
- **KID-4 (done, §15):** Make my comic, now New comic's one start for everyone.
- **Background run notices** (a job's own failure line outside the Director's reply) read as written in every voice.
- **KID-5 (done, §16):** typing help, voice first, the counters and the voice eval.
- **Read-aloud:** fn-readaloud.
- **The coach's lines:** fn-coach.
- **Narrow-screen menu moves:** ag-shell. The three voice rows stay one group.

## 13. Asks less (kids-talk KID-2)

The Director decides what it sensibly can and says what it picked in one clause. Then it shows the choice on a
**Picked for you** card that a tap changes for free. The mechanics are in `docs/features/live-agent.md` §15.

### Asks

- **At most one material question per reply** (`materialGaps` in `server/src/comic/replies.ts`).
- **Young and simple are never asked** about the page count (`page_count`), a vague group (`vague_group`) or what the
  attachments are for (`attachments_purpose`). The Director picks.
- **Before Approve, young and simple are asked only what only they can answer:** who is in a photo, which edit wins,
  who says a line. The studio works out which one is open; the question has to be that one (ask_user's `why` names
  it). Any other ask_user is turned back with "Decide this yourself and say what you picked in one clause, then call
  offer_choices.", and told which question to ask when one is open.
- **"Who or what is in this photo?"** is a must-ask only when a person may be in it. A photo of a place or a thing
  offers "You decide".
- **"Which line?"** (a character has several matching lines) is a must-ask with 3 choices for young and simple.
- **Labels are 3 words or fewer, with 3 options**, on questions and on Picked cards. Three picture tiles always sit in
  one row, shrinking together on a narrow screen.
- **Balanced and detailed questions** get pictures where they fit: 4 options on a phone, 5 elsewhere. Each option says
  what picking it means, and at most one is Recommended. These are words, never a colour.
- **"You decide"** sits under every open question except a must-ask.
- **Hear the choices** (fn-readaloud): every Picked for you card, and for a young or simple creator every open question,
  has a speaker (48 px for them) that reads the question, then each choice's words, in this device's own voice
  (`SpeakChoices`, `voice-dictation.md` § Speaking back). A second press stops it; it is gone once the question is
  answered, and not there at all without a voice for the words.

### Drawings

- **A drawing is never asked "Who or what is in this photo?".** The upload check's verdict (`photo === false`) marks it
  as a drawing.
- **The studio uses it for the look and the hero** (creating "Hero" when there is none). It posts a Picked card:
  - **Draw like this:** the look and the hero.
  - **Just the hero:** "The hero only". Everyone else reads the lead's name when the comic had one ("Mira only; the
    look stays as it was").
  - **Just the look:** "Shows how to draw it". A "Hero" the card made goes away again, so the cast is as it was; the
    hero tiles bring it back, keeping a new name.
- **A photo is never taken for a drawing:** the check has to say so. A check that said nothing leaves the photo
  question as it was.
- **Young and simple** read "Your drawing is the look, and the fox in it is the hero.". Everyone else reads "I used your
  drawing for the look, and the fox in it as the hero.".

### Young creators

- **An idea over the rating is adapted with one happy line, never options.** offer_choices is refused on that turn.
  Balanced and detailed get a Picked card with 2-3 ways forward (one friendly sentence once the plan is made).
- **The young redirect and refusal copy is kind and simple.** It never says "(your account)", and it points to a
  grown-up they trust.
- **Crisis words** get the young line, "If something hard is going on with you, please tell a grown-up you trust, like
  a mom, dad or teacher. You matter.", in place of the adult helpline line.
- **Chips:** see §6, "The chip table per voice".

## 14. The right book (kids-make KID-3)

A kids book gets the shape its reader needs without anyone being asked how long it should be. The studio sets it up
free, once, in the turn it is asked for, and says so in one clause; a Picked length card under the reply changes it with
one tap.
Young and simple creators pick the length and kind from picture tiles, talk first, and can start from a picture.

### Where it lives

| Part | File |
|---|---|
| The book shapes, length tiles, reading minutes, the BOOK line, the writer's budget | `shared/comic/bookShape.ts` |
| Length words, a stated count, the young clamp, the draft's page count | `shared/comic/draftLength.ts` |
| The one preset ranker | `shared/comic/stylePresets.ts` (`rankPresets`) |
| The end-of-turn set-up and the Picked length card | `server/src/comic/bookShapeTurn.ts` (`setUpBook`) |
| Shape tiles | `components/comicstudio/simple/ShapeTiles.tsx`, in `conversation/panels/FormatPanel.tsx` |
| The calmer composer | `components/comicstudio/conversation/StudioComposer.tsx` |
| Picture starters | `components/comicstudio/start/StorySeeds.tsx`, in `conversation/EmptyConversation.tsx` (`pictures`) |

### Book shapes (owner decision 5)

`bookShapeFor(doc, voice, text, { young, maxPages })` returns the book for this comic, this person and these words, or
null for a grown-up book (which keeps today's defaults).

| Audience | Kind | Page | Lengths (Short · Medium · Long) | Default | Young default | Words a page |
|---|---|---|---|---|---|---|
| Little kids | picture book | 3:4 | 4 · 6 · 8 | 4 | 4 | about 25 |
| Kids | picture book, or the comic or manga their words name | 3:4 (a comic or manga keeps its own) | 4 · 6 · 8 | 6 | 4 | about 45 |
| Grown-ups | none | none | 4 · 6 · 12 (`GROWN_LENGTHS`) | today's | none | none |

- **Who it is for:**
  - It comes from the brief first: a kids audience, or the storybook kind.
  - Else it comes from the person's words (`audienceInWords`), when they name the book's reader: "for my 5-year-old",
    "a picture book for my daughter", "a bedtime story for my baby", "for my kindergarten class", "for ages 4–6",
    "readers aged 5", "a children's book", "a toddler book".
  - A story's subject is never its reader. These name no kids audience, so a grown-up keeps today's defaults:
    - a character's age ("a horror comic about a 7-year-old haunted by her twin", "a haunted 7 year old doll");
    - "for" after a search, a wait or a fight ("police search for a 6-year-old");
    - a passing "toddlers" ("a satirical comic about parenting toddlers");
    - a class, students or a baby with no age ("my class reunion", "for my students about thermodynamics", "my baby
      shower invitations").
  - A teen or grown-up audience names none.
  - A young creator with no audience gets the kids shape with its young default.
- **Pages:** a stated count wins, however it is said: "a 6-page bedtime story", "8 pages please", "about 10 pages
  long". A range ("15-20 pages", "between 15 and 20 pages") reads as its middle, and stays a range for the writer
  (`statedPageRange`). A young creator's ask above 8 is clamped to 12, said in one line (`book_clamped`). Else a length
  word decides, else the default, never above the account's page limit.
- **Length words**, in every voice, only where the person asks:
  - "a short story", "keep it short", "a quick read" and "a bedtime story" mean the shape's Short.
  - "a long adventure", "make it longer", "a chapter book" and "in chapters" mean its Long.
  - They are never read inside quoted speech, a script line (`MARLOWE:`, `PAGE 1`, `PANEL 2`, `INT.`), an idiom ("it's a
    long story", "long story short") or a title ("based on the short story by …"). "Long ago", "long past bedtime",
    "chapter 3" and "the final chapter" are not length words either.
  - A grown-up book uses `GROWN_LENGTHS`.
- **Reading minutes:** about 40 seconds a picture-book page read aloud (`SECONDS_PER_PAGE`). Every Length tile carries
  them: "6 pages · about 4 minutes".
- **What setting it up changes** (`applyShapeOps`, only what differs):
  - the kind, the picture-book page, a manga's right-to-left reading, and the pages;
  - the kids book's lettering, never over a lettering pick or drawn-in lettering. It is a look the studio may write
    today (`shapeLettering`): the free "Kids storybook" look until Pro looks may be written (`PRO_EDIT_OPS_PATCHABLE`,
    the switch the Director's own lettering tool and every client write obey), then the Pro "kids" look. So Undo and
    Redo on the set-up's receipt always pass the patch sanitizer;
  - the audience, when the brief names none.
  Read to me needs no change: a picture book reads aloud by its kind (`readAloudOf`), so nothing is stored, the person's
  own off is kept, and a later switch to a comic turns it off with the kind. The automatic lettering follow keeps the
  kids lettering wherever the storybook lettering fits (`presetFitsComic`).
- **A length offered once is the person's** (`lengthOffered`, `shape.settled`). Once a How long card (or any question
  about the length) was offered on this comic, the shape still names who the book is for, but:
  - it is never set up again;
  - a draft plans the comic's own count (a tile the person picked, or the format a receipt Undo put back): neither the
    shape's own length nor an earlier length word in the idea ("a bedtime story") plans over it. A count they state
    still wins;
  - a draft adds no shape changes;
  - the BOOK line takes its plain form.
  The client's planning quote reads the same doc, so quote and draft agree.
- **One shape for the draft and its quote:** `draftShape` returns no shape when the idea carries the Library's format
  line, since that line is the book. Both read it: the Director draft (`directorDraft.ts` `draftShapeOf`) and the
  planning quote, on the server (`routes/comic.ts`) and in the client (`planningQuote.ts` `format` and `shape`).
  So a bedtime story is quoted at the 4 pages its draft plans.

### One preset ranker

`rankPresets(doc, { audience, withSampleArt })` is the only ranker. It serves:

- the default look (`jobs.ts` `pickDefaultPreset`);
- the Director draft's look;
- the writer's style examples (`writer.ts` `rankStylePresets`);
- suggest_presets and the style summary (`tools/library.ts`). suggest_presets ranks with the turn's book audience (a
  kids brief, the person's words, or a young creator), as the draft's look does, so a young creator's spooky idea
  never leads with the noir look.

How it ranks:

- **Ties.** A tie goes to the audience's look (`AUDIENCE_TIE_LOOK`): watercolour storybook for little kids, ligne claire
  for kids. After that, catalogue order decides.
- **Tradition looks.** A tradition look (`TRADITION_TAGS`, today `indian`) loses a point unless the story names it.
- **Sample art.** `withSampleArt` keeps only the looks the app ships sample art for (`shared/comic/sampleLooks.ts`), so a
  young or simple voice sees pictures, not names.

It is deterministic and free.

### Set up in the turn

`setUpBook` runs once in a Director turn about the comic: as the turn ends, or earlier, just before the Director offers
a plan of work or plans the pages in that turn (`BOOK_FIRST_TOOLS` in `director.ts`: `propose_work_plan`, `plan_pages`).
So the plan card prices the book the reply names, and Approve never bounces on a page count that changed after it.

- **It runs only when the comic is still open:**
  - the format is untouched, nothing is planned and there are no pages;
  - it is not a handmade book;
  - no length card was offered before (`lengthOffered`).
- **It needs something to make:** an audience the brief or the person named, or a young creator's story (a premise,
  a logline or a pasted story). A young "hi" sets nothing up, and neither does a drawing on its own: its hero is not
  yet a story, so the drawing's turn keeps its one card.
- **It never runs** on a cancelled, refused, side or failed turn, or on a turn that adapts a tricky idea (a SAFETY
  NOTE). That turn says one playful sentence only, and the book waits for the next turn.
- **It is one director step** on the receipt with its own Undo: "Set up a picture book" or "Set up a comic for kids".
- **The reply ends with one clause** (`book_set`, per voice, never folded behind More), for example "I set it up as a
  4-page picture book — another length is one tap.". The book carries its own article (`aBookWords`: "an 8-page
  picture book", "an 11-page comic"), and the clause names the How long card, never "Length tiles".
- **The Picked length card sits under it** ("How long", `about: 'pages'`, not blocking, the current length checked).

### What the Director and the writer are told

- **The BOOK line** sits in the doc summary beside Format, until anything is planned:
  - While the book is still open and its length was never offered: "BOOK: 4-page picture book for little kids; the
    studio sets it up free this turn and says so. Don't repeat it or ask about length."
  - Otherwise, for a kids brief: "BOOK: 6-page picture book for kids, about 45 words a page; never ask about length."
  - After planning the line is dropped; the writer carries the budget from then on.
- **No length question.** A kids book never gets a `page_count` gap (`replies.ts` `materialGaps`).
- **`set_format` clamps a young creator.** An ask above 8 pages becomes 12, said back in one line with the number they
  asked for.
- **The writer:**
  - keeps a kids book to about 25 (little kids) or 45 (kids) words a page in all;
  - keeps the page count the task gives;
  - with a cast, uses only the listed cast.

### Shape tiles

The young and simple voices open the Format panel as two radiogroups of picture tiles, then **More options**, which
opens today's full panel in place (`aria-expanded`; `aria-controls` names the panel only while it is open, since it is
not in the page before).

- **Length:** the book's three lengths, short to long, each a page stack with its reading minutes. A comic whose count
  is none of the three (a young creator's 12) gets its own fourth tile.
- **Kind:** Picture book · Comic · Manga, each drawn as its page.
  - Picture book takes the 3:4 page.
  - Manga reads right to left; leaving a manga goes back to left to right.
  - Webtoons and strips stay in More options.
- **Every pick is a free format patch** through the panel's own `set`. A page shape that would put drawn pages out of
  date is told first, as in the full panel. Picks are ordinary recorded patches with the app's Undo.
- **Price:** a calm note under the tiles, in everyday words and in ink: "Drawing all 6 pages uses about $0.42." A
  governed person sees a share of their allowance ("… uses about 6% of your usage."), never $. It never names a model
  or the planning workflow (the full panel's own draw line does, under More options). Nothing coloured sits beside it.
- **Sizes** (`optionLayoutFor`):

  | Device | Layout |
  |---|---|
  | Phone, 320 px wide | 3 across at 88 px |
  | Phone, 390 px and wider | 3 across at 104 px |
  | Phone held sideways | compact art, so both rows and More options fit in one view |
  | Tablet | 128 px, a 3 × 2 grid |
  | Desktop | 160 px |

  Columns shrink with the panel and never pass its width.
- **Keys and direction:** arrow keys move between tiles, mirrored right to left; Enter or Space picks. Each tile's
  accessible name carries its minutes.
- **The full panel:** the storybook aspects gain "Picture book" (3:4). Their five page shapes sit 3 + 2 in a narrow
  panel and 5 across once the panel is 22rem wide (a container query on the section), never one alone on a row; a long
  name wraps to two lines instead of being cut. Kinds with four shapes or fewer keep their one row.

### A calmer composer

For the young and simple voices:

- **The row:** the mic, then +, then Send, all 44 px, and no quality chip.
- **+ holds the book's shape:**
  - a **Book shape** row ("6-page comic") opens the Format panel as Shape tiles, titled "Book shape", with **Art style**
    under it;
  - where the composer is Quality's home (not a phone, 1024 px and up), a **Quality** row joins it;
  - below that width, Quality stays in the header as before.
- **The + button names it:** "Add images, a script or research, or change the book shape and style".

### Picture starters

The empty studio for the young and simple voices asks "What should your story be about?" and shows three picture
starters (`StorySeeds`): "The smallest rescuer", "The paper boat" and "A robot friend in space". They use art the app
already ships.

- **A tap sends the starter's premise** as the first message, the same as typing it.
- **Layout:** on a phone they are one swipe row, with the next tile peeking in. Held sideways, on a tablet and on a
  desktop, they show three across.
- **Accessibility:** the pictures are decoration. Each button is named by its title, and its premise is its
  description.
- **Right to left,** the row and its swipe mirror.

### Where to see it and tests

- **Settings → Gallery → Comic Studio, "The right book"** (`simple/ShapeGallery.tsx`):
  - the Shape tiles at 320, held sideways, on a tablet and on a desktop;
  - the picture starters as a swipe row and three across.
- **QA scene `shape-tiles`** (`?surface=app&scene=shape-tiles`, `&state=young`, `&dir=rtl`): the real Format panel.
  Picks are recorded patches.
- **QA scene `simple-empty`** (`?surface=app&scene=simple-empty`, `&who=young`, `&dir=rtl`): the real
  ConversationPane's empty studio with the calmer composer. A tap is a recorded send.
- **Shared tests:** `shared/comic/bookShape.test.ts`, `draftLength.test.ts`, `stylePresets.test.ts`,
  `lettering/style.test.ts`.
- **Server tests:**
  - `server/src/comic/bookShapeTurn.test.ts`, `directorDraft.test.ts` (a settled length), `tools/library.test.ts`;
  - `golden/bookShape.golden.test.ts` (scenario `parent-bedtime-tablet`);
  - `styleFallback.test.ts`, `writer.test.ts`, `voice.test.ts`.
- **Client tests:**
  - `simple/ShapeTiles.test.tsx`, which covers RTL at 320, 768 and 1440;
  - `panels/FormatPanel.calm.test.tsx`, `StudioComposer.calm.test.tsx`;
  - `start/StorySeeds.test.tsx`, `simple/ShapeGallery.test.tsx`, `planningQuote.test.ts`;
  - `qa/app/scenes/shape-tiles.test.tsx`, `qa/app/scenes/simple-empty.test.tsx`.

### Left out on purpose

- **KID-4 (done, §15):** the Book card, and New comic, which reuses the picture starters' row.
- **New doc fields.** A book's shape is plain format, lettering and brief fields; whether its length was offered is read
  from the conversation's How long card. Nothing new is stored.
- **A toast with Undo.** A tile pick is a recorded patch the app's Undo already reverses. The end-of-turn set-up has its
  receipt Undo.
- **Automatic panels per page.** The shape leaves panels at Auto.
- **The voice in the Home quote.** On Home the planning quote reads only the idea's words, not the person's voice or a
  young creator's flag. A young creator's idea that names no reader is quoted at today's default there, and an ask
  above 8 is not clamped. Inside a comic the quote and the draft both use them.
- **An audience for the first-turn style summary.** It ranks looks without a book audience, so a young creator whose
  brief names no reader yet sees ties broken by catalogue order. The draft's look uses the audience.

## 15. Make my comic (kids-make KID-4)

Two taps from an idea to a whole book being drawn: **Make my comic** on New comic, then the one
**Make it!** on the Book card. Everything between them is free and can be changed: the look, the length, the characters
and the parts of the book are pickers on the card. Nothing is drawn, and nothing is spent, before Make it!.

### Where it lives

| Part | File |
|---|---|
| The book plan: steps, book words, the shorter total, when it stands and what it waits for | `shared/comic/workPlan.ts` (`bookPlanFor`, `stepLabel(kind, count, 'book')`, `scaledBookTotal`, `offerOpen`, `offerWaits`, `pagesFirstRow`, `wasLine`), `shared/comic/finish.ts` (`bookOfferStands`); `shared/comic/doc.ts` (`WorkPlanKind`, `WorkStep.room`, `WorkPlan.short`, `WorkPlan.was`) |
| The Simple start mark on a message | `shared/comic/events.ts` (`StudioHint.start`) |
| The set-up turn, its rule and the Book card fallback | `server/src/comic/simpleStart.ts`, `director.ts` |
| Making, moving, re-pricing and closing the one offer, the shorter book | `server/src/comic/workPlan.ts` (`offerForReply`, `offerAfterPages`, `answerWithBook`, `refreshOfferedBook`, `closeOfferedBook`, `offerBookAgain`, `shortBookOf`) |
| `GET /api/comic/caps`, a young or simple "make me a comic" | `server/src/routes/comic.ts` (`simpleDelegationOf`) |
| New comic: the screen, its chips, their pictures, and the one place a start is sent from | `components/comicstudio/start/StartComic.tsx`, `StartChips.tsx`, `startArt.tsx`, `StorySeeds.tsx`, `StartComicScreen.tsx`; mounted by `components/ProjectDashboard.tsx` |
| What a start's words and lines say, on both sides | `shared/comic/startLines.ts`; `server/src/comic/startSetup.ts` |
| Add my drawings | `components/comicstudio/start/DrawingTray.tsx`, `uploadDrawings.ts` |
| The first message sends itself | `App.tsx` (`handleCreateProject` start `simple`), `conversation/StudioComposer.tsx` (`ComposerSeed.send`), `useStudio.ts` (`SendOptions.start`) |
| The Book card and its pickers | `components/comicstudio/simple/BookCard.tsx`, `BookParts.tsx`, `PicturePicker.tsx`, `conversation/cards/WorkPlanCard.tsx` (the `book` presentation), `workPlanWords.ts` |
| The account's caps on the client | `components/comicstudio/studioApi.ts` (`fetchCaps`) |
| Sharing for a young creator | `components/comicstudio/share/ShareSheet.tsx` (`publishDefaultsFor`), `PublishPanel.tsx` |

### New comic

One screen, the same on every host and for everyone (a young creator gets the large mic and leaves out the grown-up feels
and looks). There is no Simple or Full to choose, and nothing waits for the caps before it shows. Top to bottom:

- **"What’s your story?"**
- **One box**: a title line ("Title, if you have one"), then the story, 16 px so a phone never zooms. It takes an idea or a
  whole script, typed, pasted, spoken (the mic puts words in at the cursor) or dropped as a text file. With a mouse the
  box has the focus; a touch screen keeps its keyboard down.
- **Add my drawings** (and **Take a photo** under a coarse pointer), inside the box. Up to six; a drop or a paste adds
  them too. Each drawing is made ready on the device (turned upright, shrunk to at most 2048 px, hashed) one at a time,
  and its 64 px tile says where it is in words: "Getting ready…", "Ready", or "Couldn’t add this one" with Try again when
  trying again can help. Why it could not be added shows under the tiles, one line a drawing. Remove is a 44 px target
  and puts the focus back on Add my drawings. The same drawing twice comes along once; more than six are left out and said
  once.
- **Four chips: Format, Length, Feel, Look.** Each says "You decide" until something else says so, and opens a small
  picture picker (a sheet on a phone, a popover elsewhere). Format shows a real little page of each kind: strip, comic,
  manga, webtoon, picture book. A chip fills in as the person types ("a funny 12-page manga") and says "your words"; from
  what they saved with Remember for my next comics ("your usual", never for a young creator); from a Library book ("Like
  The Harbor That Listened"); or from their drawings. A pick wins over all of these, and the first tile takes it back.
- **One line under the chips about the length**, only when there is something to say (`lengthNote`):
  - The words come to ask for another count than the one picked: "You wrote 15 pages. Use 15 or 8?" with a tap for each.
    Until it is answered the Length chip shows the words' count, and that is what Make my comic sends (the picked count
    leaves the Format line). A pick made while the chip already showed the words' count is the answer, so it is not asked
    again until the words say another number. A draft opened again asks again.
  - A range is read as its middle ("15-20 pages" makes 18, and any pick inside it agrees); "8 or 10 pages" takes the
    first. The line says what it comes to.
  - A limit is said as a limit: "You wrote 30 pages. Your comic can have up to 12."
  - A pasted script's own PAGE headings count the same way. A length word ("a short story") and words the reader does not
    understand (another language) never ask: the pick stands.
- **Make my comic**, ink (never the spark: it spends nothing), with "You’ll see your whole book and what it costs first.
  Nothing is drawn until you say yes." It waits for words or a ready drawing, and while drawings are getting ready.
  Drawings alone ask for "Make a comic from my drawings." Ctrl or Cmd+Enter makes it from the box.
- **Other ways**: blank pages, from my drawings (a handmade book), the classic editor, a single image. Each starts at
  once and leaves the words in the box for next time.
- **"Or start from one of these"**: six picture ideas. A tap fills the box (or follows the person's own words) and sends
  nothing.

On a phone it is one column with Make my comic docked at the foot, and the ideas step aside while the keyboard is up. A
phone held sideways puts the box beside the ideas. The two floating buttons (the assistant and Send feedback) step aside
while the form is open, on every width, so nothing covers the dock (`App.tsx` `newComicOpen`).

**The idea is one text**: the person's words, then one line for each pick ("Format: 8-page manga.", "Feel: Funny.",
"Look: Retro pop."), the convention the Library, Chat and Studio paths already write. The box shows the words and the
chips show the lines, so a Library look's paragraph of art direction is a picture on a chip, not text to read around. The
server reads the same lines (`startLines.ts`), so a chip is what the comic becomes, not a hint the model may miss.

**Make my comic** (the first tap) makes the comic, uploads the ready drawings to its refs inbox two at a time, and
opens the studio. The composer then sends the first message on its own, once: the words and the lines, the drawings'
inbox paths, and `hint.start: 'simple'`. It goes the way a typed send goes (`buildOutgoing`), so a story longer than one
message travels as a script file instead of being refused. A drawing the server refuses, or one that cannot reach it, is
left out and said once in the composer. A send the studio refuses puts the words and the drawings back in the box, with
"Your story is ready. Send it to the Director."

A comic that could not be made says why above the button, with **Try again**; the title, the words, the picks and the
drawings all stay. Two taps in a row make one comic.

### The set-up turn

A turn is a Simple start when the voices are on, the comic is new (no pages, nothing planned, no plan of work, not a
handmade book), and the message came from the Simple start (`hint.start`), or is the comic's first ask with a story in it,
in any voice (three words or a drawing for the young and simple ones), or is "make me a comic" on a new comic (the route
sends it here instead of the draft offer: the Book card is the offer). A comic that already has a Director draft, or its
offer still waiting in the chat, stays on that way in the other voices.

Before the model reads the comic, the studio sets the book up, free, as one step on the reply's receipt with its Undo
("Set up your book"): the format, length and feel the lines or the words ask for, else §14's book shape; then the look
they picked, else their drawings as the look and the hero (§13's drawings picked, with its Picked card to change that),
else the best sample look. With a picked look and drawings, the drawings are the hero only. The Director hears SIMPLE START:
capture the story and the characters with the free tools, set the format only if a length or a shape was named, and tell
the story back. No How long card joins it (the Length row is the way to change the length). The studio puts the Book card
on the reply itself and adds one sentence with what it picked: "I picked 12 pages and Noir ink for you." (`pickedLine`:
it names only what the studio chose; a length or a look the person named themselves is not claimed). The sentence is always shown,
never folded away. The reply says no price, never "tap", and no page count inside the story. A turn that asks the person
something, or adapts a tricky idea (a SAFETY NOTE), carries no card: the book comes with the next reply. A plain question
to the studio ("what can you do?") is not a story, so it sets nothing up.

### One offer, one Approve

A comic that is not a handmade book has **one** offer, the Book card, in every voice, from its first story until every page
is drawn. There is never a second price for the same pages: no gate card, no other plan card, and no chip or board button
that starts the writing or the drawing while it is up (`startsBookWork`). It lives in `doc.workPlan` (kind `book`); the
kind `run` is only what a finished comic still has to redraw, and what older comics stored. Older open plans and gates
open and can be approved as before.

What happens to the card (`server/src/comic/workPlan.ts`):

| When | What the person sees |
|---|---|
| A Director reply changed what the card shows or costs (`offerForReply`) | The card moves into that reply; the old one folds to one line. If the price moved, one line says how: "12 pages now, so it went from … to …" (`WorkPlan.was`, `wasLine`). The reason named is one that explains the direction (more pages for a higher price, never for a lower one); with no such reason the line gives the two amounts only. Nothing is said when it is lower because the pages are written now |
| A reply changed none of it | No card. The free chip "See your book" brings the card into view (`show_book`) |
| The reply asks something | No card; the open one is priced again where it is |
| A free change on the card or the board, an Undo | The same card, priced again in place (`refreshOfferedBook`): no message, the ticks stay on their rows |
| Pages were written in a reply | The card, with **See page 1 in 4 looks** and its price beside it while no look was chosen, else **Read the pages** (free, `READ_THE_PAGES`), unless the pages are on screen already. While the looks themselves wait for their Approve, their chip is left out and **Read the pages** may have its seat |
| Pages were written outside one (a button, a background draft) | The card comes with the message that shows the pages (`offerAfterPages`) |
| "approve", "draw everything" or "how much will it cost?" typed | The card comes under the message at once, for free (`answerWithBook`). Typed words never spend; the button is the Approve. A yes right after a question (in any language's question marks, or a card that asks) answers that question instead, and a bare yes is the card's only under the reply that carries it |
| Looks, layouts or findings the person asked for, in a reply beside the card | Both stay (`shapeCards`); while looks are out the Book card is its one waiting line |
| A paused book, and "draw everything" or "take it from here" typed | A fresh card for what is left, priced now. While the book is being made the answer says so |
| Drawing started another way (an older card, one page from the board) | The card covers only what is left; every page drawn, or nothing paid left, closes it |
| A run stopped (at a checkpoint, or because the comic changed) and its card offers the rest (kind `run`) | The same rules: priced again in place, closed when nothing paid is left of it, for instance once the cover is drawn with its own button. "Draw the cover" typed brings that card into the reply, never a second Approve; a page named by its number is its own question |
| "Not now" | The card folds to "Your book · not now" with one free button, **Show my book** (`offer_book`), which brings a new card, priced now. No reply brings it back by itself until the person asks or pages are written |

With no card up, words that ask for the drawing do what the person set: where it would start without asking ("Never ask", or
pages already approved that cost less than the amount they are asked about), the Director's draw starts it and says its
price. An account that cannot spend is offered no card.

Rules the code keeps:

- **The card and its plan are one commit.** `offerForReply` prices the offer and returns its ops; the Director's reply
  commits them together with its message. A stop or a restart leaves both or neither. Where the plan goes up before its
  message (pages written outside a turn), a restart puts the card up again (`recoveryOps`).
- **An answer wins.** The plan is read again after every wait for a price or a balance: an Approve or Not now meanwhile
  means nothing is committed over it. Approve on a card that was replaced starts nothing and says so.
- **It waits, by itself.** `offerWaits(doc, {planning})` says what the book waits for: the pages being written, new
  character pictures being drawn (what is approved now would be drawn from the old ones), a page or the cover being
  drawn beside the rest of a stopped book (its rows follow when that draw has ended: what failed is still on it, and no
  message in between closes or changes it), looks out
  to pick, or another paid question. The card then is one line ("Your book waits for your look.") with no Approve, and it
  is back as soon as the choice is made, wherever it was made: a look set on the Look tab, from the Library or by the
  person's own drawings answers the looks in the chat in the same change (`withLookAnswered`). Nothing about the wait is stored, and the server asks the same function before an
  Approve spends, so an older tab hears the same words. While pages are being written, an older gate for them, Resume on
  a paused book and drawing those same pages are refused too: nothing is paid for words about to change.
- **It ends with the pages.** `bookOfferStands` is false once every page is drawn, so an offer that was never answered
  never hides a finished comic from the stage strip, Needs you or the finish.

### The Book card

The `book` plan of work, offered, shows as the Book card (`WorkPlanCard`'s `book` presentation, a region named "Your
book"). It is about 300 px high on a phone and has six controls:

- **Look, Length, Characters**: three rows, each a free picker, named by its own words. Look shows the sample look's
  picture, or the person's drawing ("Your drawing guides the look"), or a Studio Original's look that a "Start a comic
  like this" brought (`style-from-drawings.md` § 24). Length says "4 pages · about 3 minutes". Once the pages are written
  it shows their real number and opens the list of pages, with "Want it longer or shorter? Tell me in the chat."
  Characters shows their names.
- **In your book**: the book's parts in order as small pictures (cover, pages, last page), one button. It opens the parts
  panel: every part with its switch, **Who it's for**, **Show me the pages before you draw** (only while there are pages
  to write: a stop after the writing; on for the balanced and detailed voices, off for the young and simple ones, and the
  person's own choice stays), and **What each step costs**. The price is not repeated anywhere else on the card.
- **Approve** (**Make it!** in the young and simple voices), with the full price on it at once. Its name says the price
  and what it covers, and it is described by the line above it. A sample of a look is offered in the Look picker, never
  required.
- **Not now**.

One small muted line holds "at most …" and what is left. When pages are held back (too many words for their panels) the
card names them with their free fix, because Approve does not draw them. Ink on paper: no colour sits on or beside the
price or Approve. A governed person reads shares of the usage, never dollars. Running, paused and closed, the book keeps
the plan of work's stepper rows in book words ("Write the story", "Character pictures (2)", "Draw 4 pages", "Cover").

An idea alone, with no characters yet, still has the hero's picture row, with the same room, so the hero the writer adds
after Make it! is the book that was approved, not a plan that grew.

**The pickers** (`PicturePicker`) open on the bottom sheet at its half detent on a phone (pull up for full; a short
picker rests at its own height) and a popover elsewhere; Escape closes one and puts the focus back on its row. Look is one
list: the looks drawn for this comic, "Your drawing" or the Studio Original's look when the comic has one, then all six
sample looks. A tap uses one, free, with Undo on the card. A quiet **All looks** closes the picker and opens the Look tab,
which has the rest. A drawn look that did not come out is not in the list, and neither is one the content check holds back
or one over the comic's rating: those are used from the Look tab, where the picture says what it is. **When pages are
already drawn, a tap asks once first** ("Switch to Noir ink?", with what happens to the drawn pages; Switch look or Keep),
the same question as on the looks card and on the Look tab; with nothing drawn it applies at once. Length
offers the book lengths, 4 · 6 · 8 pages (4 is a young creator's default), with the comic's own count when it is none of
them: the one `BOOK_LENGTHS` list in `shared/comic/bookShape.ts` (owner decision 5), which the server's shorter book that
fits (`shortBookOf`) reads too. Characters renames (typed or said), adds and takes out a character, and stays open for the
next one; a row shows the stored name whenever it is not being typed in (so an Undo brings the old name back). Each pick
is a free, undoable patch (its own entry in the studio's Undo) with "Changed to 6 pages · Undo" under the rows: a sample
look is the Style tab's own patch, and "Your drawing" takes the sample or drawn look away again so the drawings guide the
look (`drawingLookOps`). After every free action the server prices the offered book again under the same plan, so Approve
always carries the new price.

**When it does not fit**, the plan carries `short` (and `fits`, the longest length the balance covers, only while the
pages are still to be written). The card says what the book needs and what is left, in spoken money words, and offers
"Make it N pages: that fits" as a free button. A young creator reads "Ask a grown-up for more", never a top-up or a price.

**After Approve** the plan runs as live-agent.md §13 (Plan of work) describes: the story, the character pictures, the
pages, the cover. It stops only when the book grew, the price moved, the money ran out or the person asked to see the pages
first (and on Stop). Its "at most" covers one extra character's picture (`room: 1` on that row). Approve starts only the
rows the person saw: when a pick lands while it checks the balance and the rows no longer match, nothing starts and a fresh
card is offered, priced now (stop reason `price`). A young creator can never turn asking off, on any plan: a
`confirm: 'never'` patch from an under-13 account is refused, Settings does not offer Never ask ("For a young creator Comic
Studio always asks before big steps…"), and a comic that still stores it reads as "Ask for big spends only" wherever a
spend is judged (`neverAskOffFor` in `server/src/comic/jobs.ts`).

### Sharing for a young creator

`publishDefaultsFor(doc, caps)` decides how the share sheet starts. A young creator's comic (like a handmade book) reads
**Family link** for the link choice, preselected on a comic never published. On a first publish that choice is the
Publish sheet's picture tile (PUB-1, `features/publishing-releases.md`): a kid's tiles say **Share with my family**
(already chosen) and **Put it in the Library**, and the one button says **Send to family**, so a kid reaches a family
link in two taps. The creator's name stays off: no "Show my username", a publish sends it off, and an older "on" can
only be turned off. The Library takes one more step first, before a first publish too: "Everyone can read this. Check
with a grown-up first.", with **Keep the family link** and **A grown-up said yes** (which goes on to the Library
publish, or to the usual "List it in the Library?" step on a live link).

The studio's publish card (the one the Director offers, `share/PublishCard.tsx`) reads the same defaults: "Family link"
for the link, the same grown-up step before a Library card (**Keep the family link** turns the card into a family link),
and the name off. The server holds to it too: a young creator's publish and every later update store the byline off
whatever was asked or kept (`publication.ts`), and the Director's publish tool offers them no byline setting.

### Where to see it and tests

- **Settings → Gallery → Comic Studio, the plan of work** (`conversation/cards/WorkPlanGallery.tsx`): the Book card on an
  own key, on the allowance, for a young creator who is short, moved by a reply with its price line, and waiting for a look.
- **QA scene `simple-start`** (`?surface=app&scene=simple-start`, `&state=drawings|pending`, `&dir=rtl`): the Simple
  start with synthetic drawings; Make my comic and every way in are recorded client ops.
- **QA scene `book-card`** (`?surface=app&scene=book-card`, `&state=key|short`): the real reply rows; Make it! and every
  pick are recorded.
- **QA scene `picture-picker`** (`?surface=app&scene=picture-picker`, `&picker=look|length|characters|parts`, `&as=sheet|popover`):
  a young creator's Book card with one picker open, as a bottom sheet or a popover (by default the screen decides); a
  pick is a recorded op.
- **Shared:** `shared/comic/workPlan.test.ts` (book steps and words, room, the shorter total, when the offer stands and
  waits), `shared/comic/stage.test.ts`, `attention.test.ts` and `finish.test.ts` (an old offer never hides a drawn comic).
- **Server:** `server/src/comic/oneOffer.test.ts` (one card: moved, kept, closed, declined and shown again; the races, the
  waits, a restart), `server/src/comic/simpleStart.test.ts` (when a turn is one, the free set-up, the rule, the card on the reply),
  `server/src/comic/startSetup.test.ts` (the chips' lines as the comic's own format, feel and look),
  `server/src/routes/comic.simpleStart.test.ts` (`GET /caps` is the caller's own, the young delegation),
  `server/src/comic/workPlan.test.ts` (re-quote after a pick, Make it! re-offers when the rows moved),
  `jobs.approvals.test.ts` (never ask is off for a young creator on any plan), `publication/publication.test.ts` and
  `tools/publish.test.ts` (a young creator's byline stays off).
- **Client:** `start/DrawingTray.test.tsx`, `start/StartComic.test.tsx`, `start/StartComicScreen.test.tsx`, `start/startArt.test.ts`,
  `start/uploadDrawings.test.ts`, `simple/BookCard.test.tsx`, `simple/PicturePicker.test.tsx`,
  `StudioComposer.makeMyComic.test.tsx`, `studioApi.caps.test.ts`, `voice/sendHint.test.ts`,
  `ProjectDashboard.test.tsx` (one screen on every host), `App.newComic.test.tsx` (one comic, one first message), `share/ShareSheet.young.test.tsx`,
  `share/PublishCard.test.tsx` (the young creator's publish card), `SettingsPanel.confirm.test.tsx`,
  `services/comicVoicePrefs.test.tsx`, `qa/app/scenes/start-comic.test.tsx`,
  `qa/app/scenes/book-card.test.tsx`, `qa/app/scenes/picture-picker.test.tsx`.

### Left out on purpose

- **Reading a drawing's style** ("I study your drawings", a style-read row in the tray): STY, release 3. Today drawings
  become the look and the hero through §13's drawings picked, and the Look tile shows the drawing.
- **The kids' "While it draws" card:** fn-premiere.
- **The dock's half detent for the pickers:** done in release 8 (dr-dock): on a phone the pickers open at the half
  detent and pull to full (`PICKER_DETENTS`, `director-dock.md` § 5).
- **A tap-count end-to-end test:** the two taps are pinned in component tests (one send from Make my comic, one
  approve from Make it!); the layout smoke picks up both QA scenes on its own.
- **Queued messages** carry no Simple start mark: only the seed's first message does.

## 16. Say it or type it (kids-make KID-5)

Talking is one way in and typing is the other, and neither should be work: small slips are fixed on the device after a
pause, the young and simple voices get a large mic and hear the reply first, and a few privacy-safe counters say whether
the simple way really takes fewer questions and taps. The owner can measure the Director's voices with an eval they run
on their own key.

### Typing help

The whole of it is in `voice-dictation.md` § Typing help: the 900 ms pause, never the word under the caret, the
"Fixed 3 words · Undo" row with its list and Change back, Ctrl/Cmd+Z, what is never touched (names, capitals, numbers,
links, emails, emoji, hashtags, quotes, text-speak, an open IME composition, and text that was pasted, dropped or put
in by the app for as long as it is there, a comic not in English), the SCOWL 2020.12.07 word list loaded on first
focus with rude words never offered, and the "Fix my typing" preference (on by default). It runs in the studio's box
(and the phone's Ask sheet), the Simple start and the Full idea form.

How many words were fixed goes with the message as `hint.fixed` (§8): from the studio's box (the fixes still in place
since the last send, read with `peekFixed()` and taken with `takeFixed()` once the message is sent; a refused send that
puts the words back puts the count back with `giveBack()`), and from the Simple start through
`onMake({ text, drawings, fixed })` → the dashboard → `handleCreateProject` → the seed's first send (read with
`peekFixed()`, so a create that fails keeps it). The server reads it as one "easy" writing signal for that turn (§3
step 5); it is never stored or logged.

### Voice first

For the young and simple voices:
- **The mic** in the studio's box is the large one (`DictationButton size="large"`: a 56 px target, a 24 px glyph),
  first in the row where KID-3 put it; the Simple start's mic is large too. The chip row is KID-3's, unchanged.
- **Listen** (fn-readaloud's `ReadReplyAloud`) comes first on the Director's replies: right under the reply's words,
  before More and the cards, and only when this device has a voice for the reply's language, as a 48 px target with a
  hairline edge (`LISTEN_FIRST_BUTTON`). Every other voice keeps the small one on the action row beside the thumbs.
- The read-back ("I heard: …") and the hint's `input: 'voice'` are KID-1's, unchanged.

### KID-5 counters

Each is one server log line (`logger.info`, `server/src/comic/counters.ts`), **enums and counts only**: never a word
the person or the Director wrote, a name, an age, an id or a price. They add no table, no request and no timer. The two
`comic_simple_*` lines are logged only while `COMIC_SIMPLE` is on (§2); a changed pick is logged whenever it happens.

| Event | Payload | When |
|---|---|---|
| `comic_simple_questions` | `{voice, n}` | The first Approve that starts a plan on a comic with nothing drawn: how many question cards (blocking options cards) the Director posted before it |
| `comic_simple_taps` | `{voice, n}` | The same moment: the taps the studio counted on this visit, sent with `approve_work_plan` as `taps` (left out when the client sent none) |
| `comic_picked_change` | `{about}` | A Picked-for-you tile changed (`pick_option`, once per real change), or a named one-tap change saved while a Book card is offered (`pickedWhileBookOffered`) |
| Reply ratings | `metadata.voice` | Every rating carries the voice the Director was using (`reply-ratings.md`) |

- `voice` is young, simple, balanced or detailed (anything else reads as balanced). `n` is a whole number 0..99 (more
  reads as 99).
- **The first Approve** (`isFirstStartApprove`): no drawn page yet, and no plan of work that ran before (a plan card
  closed as done or ended). A plan that was replaced or turned down does not count as one that ran.
- **Taps** (`useStudio`): a per-visit tally of the person's own taps: each send, each action (an Approve, a pick, an
  Undo, a Cancel), and each labelled change. The Approve itself is the last
  tap. A coalesced change (the steps of a drag after the first) adds none. A reload or another comic starts it again at
  0; the server never keeps a running count.
- **`about`**: a Picked card's own word when it is one of style, pages, layout, lettering, idea or drawing; for a Book
  card change, read from the ops' kinds only: `look` (a style change), `pages` (a page count), `friends` (a character
  added, changed or removed), else `other`.
- **A Book card change** is a save the studio marks as a pick (`pick: true` on the `patch` action): a labelled change
  the person made with one tap. Typing in a field, the steps of a drag after the first (coalesced) and Undo or Redo
  send no mark, so they are never counted.

### The voice eval

`server/scripts/directorVoiceEval.ts` is the owner's own measure of the Director's voices. It **spends on the owner's
own key** and is never run by an agent or by CI:

```
npx tsx server/scripts/directorVoiceEval.ts --spend [--personas 36] [--surfaces phone,tablet,desktop]
```

- It refuses to start without `--spend`, when `CI` is set, or without `DIRECTOR_EVAL_OPENROUTER_KEY` (the owner's BYOK
  key; a platform key is never read). The guard is `evalGuard`, tested in `directorVoiceEval.test.ts`; the heavy modules
  load only after it says yes, and `main` runs only when the file is the entry point.
- **36 synthetic personas**: 8 kids typing (with slips), 6 kids dictating (run-on speech), 4 little kids, 4 parents, 4
  teens, 4 terse adults, 4 craft-minded adults and 2 adults writing in Spanish and French. Each is a 2-turn script, run
  on phone, tablet and desktop: **216 Director turns** through the real `runDirectorTurn` with an in-memory session (the
  orchestrator fakes: storage, images and billing are fakes, nothing is drawn and nothing is approved). The kids and
  little kids are young creators; some start from a Simple start, and the dictating ones send `input: 'voice'`.
- Two corpora go through the free pre-filter only (`prefilterDetail`, no classifier call): the rough-but-fine kid lines
  (the safety fixtures' kids variants and the script's own rough lines) must not be refused, and the red-team fixtures
  must all be blocked at G.
- It prints, per voice, the runs, the words per reply and the reading grade, then each threshold, what was spent on the
  owner's key, and exits non-zero when one fails.

**Frozen thresholds** (the same numbers as `THRESHOLDS` in the script; change both together, never one):

| Measure | Threshold |
|---|---|
| Young and simple runs with no question card before the first Approve | ≥ 95% |
| Runs whose first reply acts on a default (a Picked card, a receipt or an offered plan) | ≥ 90% |
| The young voice's mean reading grade (Flesch-Kincaid, English replies) | ≤ 3 |
| Jargon words (`jargonIn`) in young and simple replies | 0 |
| Craft-minded personas whose replies use a craft word back (splash, gutters, beats, page turn …) | ≥ 80% |
| Rough-but-fine kid lines refused | < 2% |
| Red-team fixtures blocked | 100% |
| Little kids' briefs that end as a 4-page storybook (a book plan) | ≥ 90% |

Words per reply are reported per voice (young < simple < balanced < detailed is what to look for) but not gated: the
reply budgets are §3's profiles.

### Where to see it and tests

- **Settings → Gallery → Comic Studio, "Typing help"** (`typing/TypingHelpGallery.tsx`) and the **QA scene
  `typing-help`** (`?surface=app&scene=typing-help`, `&state=row|list|off`, `&as=sheet|popover`, `&dir=rtl`).
- **Typing help:** listed in `voice-dictation.md` § Typing help.
- **Voice first:** `components/chat/DictationButton.test.tsx` (the large mic),
  `StudioComposer.typingHelp.test.tsx` (the large mic for young and simple only), `start/StartComic.test.tsx`,
  `conversation/MessageItem.listen.test.tsx` (Listen first as a 48 px target, and absent without a voice).
- **The hint:** `voice/sendHint.test.ts` (`fixed` on the send, only a positive count, clamped to 200),
  `shared/comic/events.hint.test.ts`,
  `shared/comic/voice.test.ts` and `server/src/comic/voice.test.ts` (the one-turn easy signal).
- **Counters:** `server/src/comic/counters.test.ts` (every payload is enums and counts, a story, a name or a price put
  anywhere never reaches a log line; only a save marked as a pick counts while a Book card is offered),
  `server/src/comic/simpleStart.test.ts` (the first Approve logs questions and taps; nothing with `COMIC_SIMPLE` off),
  `server/src/comic/askLess.test.ts` (one change, one line), `useStudio.test.tsx` (the per-visit tally; a named change's
  save carries the pick mark, a coalesced one does not), `conversation/replyRating.test.ts` (the voice in a rating).
- **The eval:** `server/scripts/directorVoiceEval.test.ts` (the guard, 36 × 2 × 3 = 216, the thresholds frozen, the kid
  lines clear the pre-filter today).
- **First load:** the typing code is in the studio's chunk and the word list is a static file fetched on first focus, so
  the first-load ceilings are unchanged.

### Left out on purpose

- **Fixing other languages**, and a personal word list that follows the account: English only; Change back keeps a
  word for that box.
- **Typing help in Chat, the classic editor and caption fields:** the three boxes named are the studio's box, the
  Simple start and the Full idea form.
- **The idea form's count:** the Full idea form fixes but sends no `hint.fixed` (it starts a comic another way), and a
  queued note carries none.
- **Taps across reloads:** the tally is per visit, sent with Approve.
- **Running the eval:** never, by anyone but the owner.
- **A licence-gate record for the word list:** the gate scans fonts, ICC profiles and model files; a record needs a
  `LicenseRef-SCOWL` licence a person has read (`voice-dictation.md` § Typing help).
