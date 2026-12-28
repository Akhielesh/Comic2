// The studio's own lines in the balanced voice (plain grown-up sentences). Variant 0 of every key is the wording the
// studio used before voices existed: a comic with the voices switched off (COMIC_SIMPLE off) reads exactly that.
// Every variant states the same facts; prices arrive as {price} already worded by costText.ts.

import type { LinePool } from './types.js';

export const BALANCED_LINES: LinePool = {
  heard: ['I heard: “{text}”.', 'Heard you: “{text}”.', 'You said: “{text}”.'],
  voice_simple: ['Okay — shorter replies in plainer words from here.', 'Sure — I’ll keep my replies short and simple in this comic.', 'Got it: simple words and short replies from now on.'],
  voice_detailed: ['Okay — I’ll explain more and use the craft words from here.', 'Sure — fuller answers with the details from now on.', 'Got it: more detail in my replies for this comic.'],
  voice_balanced: ['Okay — back to my usual way of talking.', 'Sure — normal replies from here.', 'Got it: plain, everyday replies again.'],
  voice_auto: ['Okay — I’ll match how you write again.', 'Sure — I’ll choose how to talk from how you write.', 'Got it: automatic again, so I follow your lead.'],

  gate_budget: [
    'This would go over your budget: {price} for {what}. Approve to go over, or raise the budget.',
    'That’s {price} for {what}, which goes past your budget. Approve to go over it, or raise the budget first.',
    'Over budget: {what} would be {price}. Approve to go past it, or raise the budget.'
  ],
  gate_first_render: [
    "Before the first drawing, here's exactly what I'll draw: {what}{on}, {price}. Approve to start, or change anything first.",
    'Here’s the first drawing, exactly: {what}{on}, {price}. Approve to start, or change anything before that.',
    'First drawing: {what}{on}, {price}. Approve when it looks right, or change anything first.'
  ],
  gate_plan_review: [
    "Here's the plan I'd draw: {what}{on}, {price}. Approve to draw it, or edit any page first.",
    'Ready to draw the plan: {what}{on}, {price}. Approve, or edit any page first.',
    'This is what I’d draw: {what}{on}, {price}. Approve to start, or change a page first.'
  ],
  gate_plan_review_handmade: [
    "Here's what's still to draw: {what}{on}, {price}. The pages drawn so far stay as they are; nothing more is drawn until you approve.",
    'Still to draw: {what}{on}, {price}. Drawn pages stay as they are, and nothing more is drawn until you approve.'
  ],
  gate_redraw: [
    "That's already drawn and up to date — a new take of {what} costs {price}. Approve to redraw.",
    'Already drawn and up to date. Another take of {what} costs {price} — Approve to redraw.',
    'It’s drawn and current; a fresh take of {what} is {price}. Approve to redraw.'
  ],
  gate_no_intent: [
    'I can draw {what} for {price}{on} — tap Approve if you want it.',
    'Want {what} drawn? It’s {price}{on} — tap Approve if so.',
    'Drawing {what} would be {price}{on}. Tap Approve if you want it.'
  ],
  gate_stale: [
    'The price changed since that button was shown: {what} is now {price} (was {was}). Approve to go ahead.',
    'New price: {what} is now {price} (it was {was} when the button showed). Approve to go ahead.',
    'Heads up — {what} now costs {price}, not {was}. Approve to go ahead.'
  ],
  gate_ready: ['Ready when you are: {price} for {what}{on}.', 'All set: {what}{on} for {price}. Approve when you’re ready.', 'Whenever you’re ready: {price} for {what}{on}.'],

  plan_ready: ["Here's the plan: {pages}{cast}.", 'The plan is ready: {pages}{cast}.', 'Planned: {pages}{cast}.'],
  plan_next: ['Read it here — edit anything, then draw the pages.', 'Look it over here; change anything, then draw.', 'Have a read — tweak any page, then draw it.'],
  plan_next_price: [
    'Drawing it is {price}: {what}. Approve it, or tell me what to change.',
    'To draw it: {what}, {price}. Approve when it looks right, or tell me what to change.',
    '{price} draws it: {what}. Approve, or change anything first.'
  ],
  plan_next_draft: [
    'I’ve chosen the look, cast and page layouts. Review the drawing estimate to start the illustrations.',
    'The look, cast and layouts are chosen. Check the drawing estimate to start the illustrations.',
    'I picked the look, the cast and each page’s layout. Review the drawing estimate next to start drawing.'
  ],
  plan_next_step: ['Read it here; your plan of work carries on with the next step.', 'It’s here to read, and your plan of work moves on to the next step.'],
  style_locked: ['Locked “{name}”. Every sheet and page now follows it.', '“{name}” is locked in — every sheet and page follows it now.', 'Style locked: “{name}”. Sheets and pages all follow it from here.'],
  style_set: ['Style set to “{name}”.', '“{name}” is this comic’s style now.', 'Switched the style to “{name}”.'],
  estimate_ready: [
    'Your drawing estimate is ready. Approve it when you’re ready to use your allowance.',
    'The drawing estimate is ready below — approve it when you want to start.',
    'Your estimate is waiting just below. Approve it to start drawing.'
  ],

  recap: ['Got it — {recap}.', 'So: {recap}.', 'Here’s what I have — {recap}.'],
  style_is: ['Style: {name}.', 'The style is {name}.'],
  cast_is: ['Cast: {list}.', 'In the cast: {list}.'],
  plan_is: ["Here's the plan — {pages}, {panels}{first}.", 'The plan — {pages}, {panels}{first}.'],
  companions: ['I picked those companions — change them any time.', 'Those companions are my pick — swap them any time.'],
  drawing_now: ['Drawing {what} now ({price}) — it appears on the board as it finishes.', 'Started {what} ({price}) — the board fills in as it finishes.', 'On it: drawing {what} ({price}). It shows on the board as it finishes.'],
  approve_price: ["That's {price} for {what} — tap Approve when you're ready.", 'It comes to {price} for {what} — tap Approve to start.', 'Drawing {what} is {price}; tap Approve when you’re ready.'],
  done: ['Done — {list}.', 'All set — {list}.', 'Done: {list}.'],
  couldnt_err: ["I couldn't do that: {err}", 'That didn’t work: {err}'],
  couldnt: ["I couldn't do that one — could you say it another way?", 'That one didn’t work — could you put it another way?'],

  phase_story: ['Tell me about your story — who is in it and what happens?', 'What’s your story? Tell me who’s in it and what happens.', 'Who is in your story, and what happens?'],
  phase_style: ['Next: pick a style?', 'Shall we pick a style next?', 'A style next?'],
  phase_plan: ['Next: plan the pages?', 'Plan the pages next?', 'Shall I plan the pages next?'],
  phase_draw: ['Next: draw the pages?', 'Draw the pages next?', 'Ready to draw the pages?'],
  phase_cover: ['Want the cover next?', 'The cover next?', 'Shall we do the cover next?'],
  phase_done: ['Read it, or tell me what to change.', 'Have a read, or tell me what to change.', 'It’s ready to read — or tell me what to change.'],
  refusal: [
    "That one tripped the AI's filter — I can try a toned-down version that keeps the idea.",
    'The AI’s filter stopped that one — I can try a gentler version that keeps the idea.',
    'That hit the AI’s filter. I can try a toned-down take on the same idea.'
  ],
  run_out: ['You’ve used up what’s available for now.', 'There’s nothing left to spend for now.'],
  source: ['Source: {source}'],
  library_unavailable: [
    'That isn’t ready yet. Your characters and style stay in this comic, and I can reuse them on any page.',
    'Not ready yet — everything you made stays in this comic, and I can bring your characters back on any page.'
  ],
  // KID-3: the book the studio set up for a kids audience (one clause; the Picked length card sits under it).
  book_set: ['I set it up as {book} — another length is one tap.', 'It’s {book} for now; tap another length any time.', 'I made it {book} — the length is yours to change.'],
  book_clamped: ['{asked} pages is a lot for one book, so I made it {pages}.', 'I kept it to {pages} — {asked} pages is a lot for one book.'],
};
