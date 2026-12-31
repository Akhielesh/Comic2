// The studio's own lines in the simple voice: plain grown-up words, short. A key it leaves out reads the balanced line.

import type { LinePool } from './types.js';

export const SIMPLE_LINES: LinePool = {
  heard: ['I heard: “{text}”.', 'You said: “{text}”.'],
  voice_simple: ['Okay. Short and simple from here.', 'Sure. Plain words, short replies.'],
  voice_auto: ['Okay. I’ll follow how you write again.', 'Sure. Back to automatic.'],

  gate_budget: ['Drawing {what} goes over your budget. Approve anyway, or raise the budget.', 'That’s over your budget for {what}. Approve anyway, or raise the budget.'],
  gate_first_render: ['First drawing: {what}. Approve to start, or change something first.', 'I’ll draw {what} first. Approve, or change something.'],
  gate_plan_review: ['Ready to draw {what}. Approve, or change a page first.', 'I’ll draw {what}. Approve, or change a page first.'],
  gate_plan_review_handmade: ['Still to draw: {what}. Drawn pages stay as they are. Approve to draw the rest.', 'Left to draw: {what}. Your drawn pages stay. Approve to draw the rest.'],
  gate_redraw: ['You already have a drawing of {what}. Approve to get a new one.', '{what}: already drawn. Approve to draw it again.'],
  gate_no_intent: ['I can draw {what}. Tap Approve if you want it.', 'Want {what} drawn? Tap Approve to start.'],
  gate_stale: ['Drawing {what} now costs {price}, not {was}. Approve to go ahead.', 'New price: {what} is {price} now, not {was}. Approve to go ahead.'],
  gate_added: ['Drawing {what} costs {price}. That includes {added}, which the button left out.', 'It costs {price} for {what}. That includes {added}, which the button left out.'],
  gate_ready: ['Ready to draw {what}. Tap Approve to start.', 'All set to draw {what}. Approve when you are ready.'],

  plan_ready: ['The plan: {pages}{cast}.', 'Planned: {pages}{cast}.'],
  plan_next: ['Read it, change anything, then draw.', 'Look it over, then draw the pages.'],
  plan_next_price: ['Approve it to start, or tell me what to change.', 'Approve it, or change something first.'],
  plan_next_draft: ['I chose the look, the people and the pages. Check the price to start.', 'The look, the people and the pages are picked. Check the price to start.'],
  plan_next_step: ['I am drawing the next part now.', 'The next part is on its way.'],
  style_locked: ['The look is now “{name}”.', 'Your look is “{name}” now.'],
  style_set: ['The look is now “{name}”.', 'Your look is “{name}” now.'],
  estimate_ready: ['The price is ready. Approve it to start.', 'The price is below. Approve it to start.'],

  drawing_now: ['Drawing {what} now for {price}. You can keep talking.', 'I started drawing {what} for {price}. You can keep talking.'],
  approve_price: ['I can draw {what}. Tap Approve when ready.', 'Ready to draw {what}. Tap Approve to start.'],
  couldnt: ['That didn’t work. Could you say it another way?', 'I couldn’t do that. Try other words?'],

  phase_story: ['What’s your story? Who is in it?', 'Tell me your story. Who is in it, and what happens?'],
  phase_style: ['Pick a look next?', 'Shall we pick a look?'],
  phase_plan: ['Plan the pages next?', 'Shall I plan the pages?'],
  phase_draw: ['Draw the pages next?', 'Ready to draw?'],
  phase_cover: ['The cover next?', 'Want a cover?'],
  phase_done: ['Read it, or tell me what to change.', 'It’s ready to read. Or tell me what to change.'],
  refusal: ['The AI’s filter stopped that one. I can try a gentler version of the idea.', 'That hit the AI’s filter. Want a toned-down version?'],
  library_unavailable: ['That isn’t ready yet. Your characters stay in this comic, and I can use them again.', 'Not ready yet. I can reuse your characters on any page.'],
  book_set: ['It’s {book}. You can change the length.', 'I made it {book}. You can change the length.'],
  book_clamped: ['{asked} pages is a lot, so I made it {pages}.', 'I kept it to {pages}. {asked} is a lot for one book.']
};
