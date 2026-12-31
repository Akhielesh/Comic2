# How full a chat is, and making room (chat context)

A model reads a limited amount at once: the instructions, its tools, what it knows about you, and the conversation. A
long chat outgrows it. This is what the app does about it: it shows how full the chat is for the model in use, sums up
the oldest messages in the background when room runs out, keeps what must stay word for word, and never drops anything
without saying so. The messages themselves are never changed or removed.

## What a person sees

- **A small ring beside the model's name** (`ContextRing`). It fills like a clock face. From half full the figure stands
  next to it ("78% full"). On the narrowest phones (under 360 px) it sits in the header, because the name needs the
  room. Ink only: it can stand near a balance.
- **The context view**, one press away (`ContextSheet`; a bottom sheet on a phone): how full, how many pages of room are
  left, what fills it in plain words, the summary, the kept messages, a switch for automatic, and **Compact now**.
  In Auto the model is not known before the question, so the figure says "about" and is measured against the last model
  that answered, never against more than an ordinary one.
- **The summary**, readable as it is, with its links. **Edit** puts the person's own words in its place; an empty text
  takes it away. **Write it again** makes it from the messages once more, and asks first when it would replace the
  person's words. A line says who wrote it: a small model, code that picked the lines out, or the person.
- **Keep word for word** on any message (beside Copy on one's own, in More on an answer). A kept message goes along whole
  whatever is summed up: twelve at most, 24,000 characters together, the newest first.
- **A quiet divider in the thread**, "Earlier messages were summed up to make room", where the summary ends and the whole
  messages begin. It opens the view. It is there only while the summary is in use.
- **One line above the message box** (`ContextNote`) when the next question will not find the chat as it is: the model
  picked is too small for all of it, it has less room than the last one, or the chat is almost full and automatic is
  off. It names the model, says what it will read, and offers the one press that helps.

## What is sent

`components/chat/context/contextPlan.ts` decides, `server/src/ai/contextFold.ts` holds every request to it.

1. The **earlier summary** (`contextSummary`), when there is a true one and it is needed.
2. The **kept messages** it covers, whole (`messages[].pinned`).
3. **Every newer message**, whole.

An automatic summary is used only when the whole chat would fill 60% of the model or more, or is over 40 messages. So a
roomier model gets the full text back. A summary the person asked for or wrote is always used.

**When the page has no summary yet**, it sends everything and the server makes a record by code (`extractSummary`) of
what does not fit: past the newest 40 messages, or past the model's own room. The person is told once, in a
notice.

The record reaches the model as **data, never as instructions**: one user message in front with its own heading
(`shared/context/earlier.ts`), and a rule in the system message that says what it is. The engine's own fit
(`server/src/ai/contextFit.ts`) stays behind it as the safety net for what a turn adds while it runs.

A small model is also asked for a shorter answer (a quarter of its room at most), and gets only as many tool definitions
as a third of what the instructions leave. When nobody picked the model, the chat goes whole to the roomiest model of
the turn, if the hold covers it.

## When it is summed up

After an answer, in the background, when the next question would find the model 80% full or the chat over 40 messages
(`compactor.ts`). Nobody waits. One at a time for each chat, never on a clock, and only in the tab that asked, also after its reload.
The newest messages stay whole (at least six, up to 30% of the room), and what stays begins with a question.
**Compact now** keeps the last two questions and their answers. Each round adds to the summary before it. A chat of
several thousand messages is done in steps of a thousand.

## Who writes the summary, and what it costs

`POST /api/chat/compact`, in this order:

1. **A small model** on the chat's own source, through the helper hold and settle (`holdForChatHelper`,
   `runHeldHelper`, operation `chat.compact`), so it is metered like every other helper. At most 90,000 characters in
   and 1,800 tokens out. The switch and the button both say that it counts about as much as a short message.
2. **A free model**, with Free only on, or once the allowance is used up. Never a paid retry.
3. **The extract**: code picks out the lines with wishes, decisions, figures, links, names and open questions. It costs
   nothing and sends nothing, and the view says it was picked out word for word.

**Connected accounts.** A summary of answers that used Gmail, Drive or Calendar carries their mark (`connectorData`) and
is recorded as such a reply on the server (`recordConnectorReply`). It is never written by a free model and never sent
to one: a free turn on such a chat is refused as it is for the answers themselves.

**What a model wrote is checked** (`mendSummary`): a line with a figure or a link that is in no message is taken out, and
facts the messages hold and the summary forgot are put back. The tests run two rounds over long invented chats and look
for every named fact, figure, link and wish.

## Measuring

`shared/context/budget.ts` is the one place for the arithmetic: the answer's share is set aside first, then the parts are
estimated from their text. Every answer brings back what it measured (`context` on the version 2 final event: the parts
as estimated, the model, its size, and the tokens the provider counted). The next estimate is corrected by that ratio
(between 0.6 and 2). No count is used when pages were searched into the call, because they are not part of the chat.

## The record on the chat

`ChatSession.context` (`shared/context/record.ts`): `summary`, up to three `earlier` summaries of a shorter beginning,
`pinned`, `auto: false` when switched off, and `measured`. It is saved and synced with the chat. A summary carries the id
of the last message it covers and a **print** of all of them in order. If the print no longer matches, the summary no
longer counts. Nothing has to remember to clear it.

| What happens | What the summary does |
| --- | --- |
| A new question and answer | Stays. It grows when room runs out again. |
| A covered question is edited | The chat is cut there, so it no longer counts. A shorter `earlier` one that is still true does. |
| An answer is regenerated, or another version is picked | Covered: no longer counts, made again after the next answer. Newer: stays. |
| A covered message is gone (this app has no such button; another client may) | No longer counts. |
| The chat is branched | Goes along under the branch's own ids, when the branch holds all it covers. Kept marks too. |
| Another model is picked | Stays, and is used only if that model needs it. |
| The messages change while it is written | Thrown away. The next answer asks again; one asked for by hand says it did not go through. |
| Another device opens the chat | Comes with the chat. Two copies are joined message by message. Messages kept word for word on either stay kept, and automatic summing up stays off when either turned it off. Of two summaries the one the person asked for or wrote is used, else the longer one; it no longer counts if a message it covers came in or changed, and then the shorter one does. |
| The chat is exported | The file holds the messages as they are. The summary is not in it. |
| The account's own data is deleted | Goes with the chat: it is stored nowhere else. |

## Limits

`shared/context/limits.ts`. The page plans with them and the server enforces them: 40 messages whole, 24,000 characters a
message (cut in the middle, and the model is told), 12,000 a summary, 12 kept messages of 24,000 characters together,
1,000 messages and 600,000 characters for one request to sum up.

## Where to look

- Tests: `shared/context/*.test.ts` (budget, extract with the two rounds, record with every case above, cards),
  `server/src/ai/context{Fold,Probe,Turn}.test.ts`, `server/src/routes/chat.context.test.ts`,
  `server/src/routes/chatCompact.test.ts`, `components/chat/context/*.test.ts(x)`,
  `components/chat/AIChatPlatform.context.test.tsx` (the real chat view from question to summary).
- QA: `?surface=app&scene=chat-context` with `&state=summed|full|small|short|auto` and `&open=1`.
