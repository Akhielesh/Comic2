// The studio's own lines in the detailed voice: craft words (beat, layout, palette) for people who write comics, never
// studio words (sheet, render, estimate, lock). A key it leaves out reads the balanced line.

import type { LinePool } from './types.js';

export const DETAILED_LINES: LinePool = {
  heard: ['I heard: “{text}”.', 'Transcribed: “{text}”.'],
  voice_detailed: ['Okay. Fuller answers from here, craft terms included.', 'Sure. I’ll walk through the reasoning and use the craft words.', 'Detailed replies for this comic, with the why behind each choice.'],
  voice_auto: ['Okay. Automatic again, so I’ll match your register.', 'Sure. I’ll read how you write and match it.'],

  gate_budget: [
    'Drawing {what} goes past this comic’s budget. Approve to go over it, or raise the budget in Settings.',
    'That’s past the budget for {what}. Approve to go over it, or raise the budget in Settings.'
  ],
  gate_first_render: [
    'This is the first drawing: {what}. Approve to start, or adjust the plan first.',
    'First up is {what}. Approve to start, or revise anything in the plan before it runs.'
  ],
  gate_plan_review: [
    'The page plan is ready to draw: {what}. Approve it, or revise any page first.',
    'I’ll draw the plan as it stands: {what}. Approve, or edit any page’s script first.'
  ],
  gate_redraw: ['You already have a current drawing of {what}. Approve if you want a new version.', '{what}: already drawn and current. Approve for a new version.'],
  gate_no_intent: ['I can draw {what}. Approve it if you want it.', 'Want {what} drawn? Approve to start.'],

  plan_ready: ['Here is the plan: {pages}{cast}.', 'The page plan is done: {pages}{cast}.'],
  plan_next: ['Read the plan and revise any page, then draw it.', 'Adjust any beat or layout, then draw it.'],
  plan_next_price: ['Approve it to start drawing, or revise any beat, layout or line first.', 'Approve it, or tell me which page to rework.'],
  plan_next_draft: [
    'I chose the look, the cast and the page designs. Check the price to start drawing.',
    'The look, the cast and the page designs are a first pass. Check the price to start drawing.'
  ],

  phase_style: ['Shall we settle the look next?', 'The look next?'],
  phase_plan: ['Shall I break the story into pages next?', 'The page plan next?'],
  phase_draw: ['Shall I draw the pages next?', 'Ready to draw the pages?'],
  phase_done: ['Read it through, or tell me what to revise.', 'It reads end to end now. Tell me what to revise.'],
  library_unavailable: [
    'That isn’t available yet. The cast and the look stay with this comic, and I can reuse them on any page.',
    'Not available yet. Everything stays in this comic, so I can reuse the cast and the look on any page.'
  ],
  book_set: ['It’s set up as {book} for its reader. You can change the length for free.', 'The format is now {book}. Changing the length is free.'],
  book_clamped: ['{asked} pages is a lot for one book, so I kept it to {pages}.', 'I stopped at {pages}, since {asked} pages is a lot for one book.']
};
