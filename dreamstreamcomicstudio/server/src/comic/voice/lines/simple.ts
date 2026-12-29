// The studio's own lines in the simple voice: plain grown-up words, short. A key it leaves out reads the balanced line.

import type { LinePool } from './types.js';

export const SIMPLE_LINES: LinePool = {
  heard: ['I heard: “{text}”.', 'You said: “{text}”.'],
  voice_simple: ['Okay — short and simple from here.', 'Sure — plain words, short replies.'],
  voice_auto: ['Okay — I’ll follow how you write again.', 'Sure — back to automatic.'],

  gate_budget: ['That goes over your budget: {price} for {what}. Approve to go over, or raise the budget.', 'Over budget: {what} needs {price}. Approve anyway, or raise the budget.'],
  gate_first_render: ['First drawing: {what}{on}, {price}. Approve to start, or change something first.', 'Before I draw: {what}{on}, {price}. Approve, or change something first.'],
  gate_plan_review: ['Ready to draw: {what}{on}, {price}. Approve, or edit a page first.', 'I’d draw {what}{on} for {price}. Approve, or edit a page first.'],
  gate_plan_review_handmade: ['Still to draw: {what}{on}, {price}. Drawn pages stay as they are until you approve.', 'Left to draw: {what}{on}, {price}. Nothing more is drawn until you approve.'],
  gate_redraw: ['Already drawn. A new take of {what} costs {price}. Approve to redraw.', 'It’s done already; another take of {what} is {price}. Approve to redraw.'],
  gate_no_intent: ['I can draw {what} for {price}{on}. Tap Approve if you want it.', 'Drawing {what} is {price}{on}. Tap Approve to start.'],
  gate_stale: ['New price: {what} is now {price} (was {was}). Approve to go ahead.', 'The price moved: {what} is {price} now, not {was}. Approve to go ahead.'],
  gate_ready: ['Ready: {price} for {what}{on}. Approve when you are.', 'All set: {what}{on}, {price}. Tap Approve to start.'],

  plan_ready: ['The plan: {pages}{cast}.', 'Planned: {pages}{cast}.'],
  plan_next: ['Read it, change anything, then draw.', 'Look it over, then draw the pages.'],
  plan_next_price: ['Drawing it is {price}: {what}. Approve, or tell me what to change.', 'To draw it: {what}, {price}. Approve, or change something first.'],
  plan_next_draft: ['I chose the look, cast and layouts. Check the drawing estimate to start.', 'Look, cast and layouts are picked. Review the estimate to start drawing.'],
  plan_next_step: ['Read it here; the plan moves on to the next step.', 'It’s here to read. The plan carries on.'],
  style_locked: ['Locked “{name}”. Every page follows it now.', '“{name}” is locked in for every page.'],
  style_set: ['Style is now “{name}”.', 'Switched to “{name}”.'],
  estimate_ready: ['Your drawing estimate is ready. Approve it to start.', 'The estimate is below. Approve it when you’re ready.'],

  drawing_now: ['Drawing {what} now ({price}). It shows on the board when done.', 'Started {what} ({price}). Watch the board.'],
  approve_price: ['That’s {price} for {what}. Tap Approve when ready.', '{price} for {what} — tap Approve to start.'],
  couldnt: ['That didn’t work. Could you say it another way?', 'I couldn’t do that. Try other words?'],

  phase_story: ['What’s your story? Who is in it?', 'Tell me your story: who is in it, and what happens?'],
  phase_style: ['Pick a style next?', 'A style next?'],
  phase_plan: ['Plan the pages next?', 'Shall I plan the pages?'],
  phase_draw: ['Draw the pages next?', 'Ready to draw?'],
  phase_cover: ['The cover next?', 'Want a cover?'],
  phase_done: ['Read it, or tell me what to change.', 'It’s ready to read. Or tell me what to change.'],
  refusal: ['The AI’s filter stopped that one. I can try a gentler version of the idea.', 'That hit the AI’s filter. Want a toned-down version?'],
  library_unavailable: ['That isn’t ready yet. Your characters stay in this comic, and I can use them again.', 'Not ready yet. I can reuse your characters on any page.'],
  book_set: ['It’s {book}. Tap a length to change it.', 'I made it {book}. Another length is one tap.'],
  book_clamped: ['{asked} pages is a lot, so I made it {pages}.', 'I kept it to {pages}. {asked} is a lot for one book.'],
};
