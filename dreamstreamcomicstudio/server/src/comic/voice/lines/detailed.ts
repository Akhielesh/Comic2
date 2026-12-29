// The studio's own lines in the detailed voice: craft words for people who write comics. A key it leaves out reads the
// balanced line.

import type { LinePool } from './types.js';

export const DETAILED_LINES: LinePool = {
  heard: ['I heard: “{text}”.', 'Transcribed: “{text}”.'],
  voice_detailed: ['Okay — fuller answers from here, craft terms included.', 'Sure — I’ll walk through the reasoning and use the craft words.', 'Got it: detailed replies for this comic, with the why behind each choice.'],
  voice_auto: ['Okay — automatic again; I’ll match your register.', 'Sure — I’ll read how you write and match it.'],

  gate_budget: [
    'This exceeds the comic’s budget: {price} for {what}. Approve to go over, or raise the cap in Settings.',
    'Budget check: {what} runs {price}, past the cap. Approve to go over it, or raise the budget.'
  ],
  gate_first_render: [
    'Before the first render, here is exactly what I’ll draw: {what}{on}, {price}. Approve to start, or adjust the plan first.',
    'First render: {what}{on}, {price}. Approve to start, or revise anything in the plan before it runs.'
  ],
  gate_plan_review: [
    'The page plan is ready to render: {what}{on}, {price}. Approve to draw it, or revise any page first.',
    'Rendering the plan as it stands: {what}{on}, {price}. Approve, or edit any page’s script first.'
  ],
  gate_redraw: [
    'That’s already rendered and current — a new take of {what} costs {price}. Approve to redraw.',
    'Already rendered and up to date. Another take of {what} runs {price}; Approve to redraw.'
  ],
  gate_no_intent: ['I can render {what} for {price}{on} — tap Approve if you want it.', 'Rendering {what} would run {price}{on}. Tap Approve to commit.'],
  gate_stale: [
    'The price moved since that button was shown: {what} is now {price} (was {was}). Approve to go ahead.',
    'Re-quoted: {what} is now {price}, up from {was} when the button showed. Approve to go ahead.'
  ],
  gate_ready: ['Ready when you are: {price} for {what}{on}.', 'Queued for your Approve: {what}{on}, {price}.'],

  plan_ready: ["Here's the plan: {pages}{cast}.", 'Page plan done: {pages}{cast}.'],
  plan_next: ['Read the breakdown here — revise any page, then render.', 'The breakdown is here; adjust any beat or layout, then render.'],
  plan_next_price: [
    'Rendering it is {price}: {what}. Approve it, or revise any beat, layout or line first.',
    'To render it as planned: {what}, {price}. Approve, or tell me which page to rework.'
  ],
  plan_next_draft: [
    'I’ve set the style, cast and page layouts. Review the render estimate to start the illustrations.',
    'Style, cast and layouts are locked in as a first pass. Review the render estimate to start the art.'
  ],
  style_locked: ['Locked “{name}”. Every sheet and page now follows that style spec.', '“{name}” is locked — model sheets and pages all follow its spec now.'],
  style_set: ['Style set to “{name}”.', 'Applied the “{name}” preset as this comic’s style.'],
  estimate_ready: ['The render estimate is ready. Approve it when you want to start drawing.', 'Your render estimate is below — approve it to start the art.'],

  drawing_now: ['Rendering {what} now ({price}) — it lands on the board as each finishes.', 'Started rendering {what} ({price}); the board fills in as each finishes.'],
  phase_style: ['Next: lock a style?', 'A style pass next?'],
  phase_plan: ['Next: break the story into pages?', 'Shall I do the page breakdown next?'],
  phase_draw: ['Next: render the pages?', 'Ready to render the pages?'],
  phase_done: ['Read it through, or tell me what to revise.', 'It reads end to end now — tell me what to revise.'],
  library_unavailable: [
    'That isn’t available yet. The cast and the style stay with this comic, and I can reuse them on any page.',
    'Not available yet — everything stays in this comic, so I can reuse the cast and the style on any page.'
  ],
  book_set: ['Set up as {book} for its reader — pick another length in How long, free.', 'The format is now {book}; another length in How long costs nothing.'],
  book_clamped: ['{asked} pages is a lot for one book, so I capped it at {pages}.', 'Capped at {pages}: {asked} pages is a lot for one book.'],
};
