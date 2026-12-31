// The studio's own lines in the balanced voice (plain grown-up sentences). A comic with the voices switched off
// (COMIC_SIMPLE off) always reads variant 0. Every variant states the same facts. Short words, no long dashes, no studio
// terms (sheet, render, estimate, lock). A line that comes with an Approve card never says the price: the card and its
// button do (gate_stale and gate_added are the exceptions, they are about the price). voice.test.ts holds these rules.

import type { LinePool } from './types.js';

export const BALANCED_LINES: LinePool = {
  heard: ['I heard: “{text}”.', 'Heard you: “{text}”.', 'You said: “{text}”.'],
  voice_simple: ['Okay. Shorter replies in plainer words from here.', 'Sure. I’ll keep my replies short and simple in this comic.', 'Simple words and short replies from now on.'],
  voice_detailed: ['Okay. I’ll explain more and use the craft words from here.', 'Sure. Fuller answers with the details from now on.', 'More detail in my replies for this comic, starting now.'],
  voice_balanced: ['Okay. Back to my usual way of talking.', 'Sure. Normal replies from here.', 'Plain, everyday replies again.'],
  voice_auto: ['Okay. I’ll match how you write again.', 'Sure. I’ll choose how to talk from how you write.', 'Automatic again, so I follow your lead.'],

  gate_budget: [
    'Drawing {what} goes over your budget. Approve to go over it, or raise the budget.',
    'That’s past your budget for {what}. Approve to go over it, or raise the budget first.'
  ],
  gate_first_render: [
    'This is the first drawing: {what}. Approve to start, or change anything first.',
    'Here is what I’ll draw first: {what}. Approve when it looks right, or change anything before that.'
  ],
  gate_plan_review: [
    'The plan is ready to draw: {what}. Approve it, or change a page first.',
    'This is what I’ll draw: {what}. Approve to start, or change a page first.'
  ],
  gate_plan_review_handmade: [
    'Still to draw: {what}. The pages drawn so far stay as they are. Approve to draw the rest.',
    'Left to draw: {what}. Drawn pages stay as they are. Approve to draw the rest.'
  ],
  gate_redraw: ['You already have a drawing of {what}. Approve if you want a new one.', '{what}: already drawn. Approve to draw a new version.'],
  gate_no_intent: ['I can draw {what}. Approve it if you want it.', 'Want {what} drawn? Approve to start.'],
  gate_stale: ['Drawing {what} now costs {price}, not {was}. Approve to go ahead.', 'The price changed: {what} is {price} now, not {was}. Approve to go ahead.'],
  gate_added: [
    'Drawing {what} costs {price}. That includes {added}, which the button left out.',
    'The price for {what} is {price}. It includes {added}, which the button left out.'
  ],
  gate_ready: ['Ready to draw {what}. Approve to start.', 'All set to draw {what}. Approve when you’re ready.'],

  plan_ready: ['Here is the plan: {pages}{cast}.', 'The plan is ready: {pages}{cast}.', 'Planned: {pages}{cast}.'],
  plan_next: ['Read it and change anything you like. Then I’ll draw it.', 'Look it over and change what you like, then draw it.'],
  plan_next_price: ['Approve it to start drawing, or tell me what to change.', 'Approve it when it looks right, or tell me what to change.'],
  plan_next_draft: [
    'I chose the look, the people and the page designs. Check the price to start drawing.',
    'The look, the people and the page designs are chosen. Check the price to start drawing.'
  ],
  plan_next_step: ['I am drawing the next part now.', 'The next part is being drawn now.'],
  style_locked: ['The look is now “{name}”.', 'Your comic’s look is “{name}” now.'],
  style_set: ['The look is now “{name}”.', 'Your comic’s look is “{name}” now.'],
  estimate_ready: ['The price is ready. Approve it to start.', 'The price is below. Approve it to start.'],

  recap: ['Here is what I understood: {recap}.', 'This is what I have so far: {recap}.'],
  style_is: ['The look is {name}.', 'Its look is {name}.'],
  cast_is: ['In the story: {list}.', 'The people in it: {list}.'],
  plan_is: ['The plan is {pages}{first}.', 'Your plan is {pages}{first}.'],
  companions: ['I picked those companions. You can change them any time.', 'Those companions are my pick. Swap them any time.'],
  drawing_now: ['Drawing {what} now for {price}. You can keep talking.', 'I’ve started drawing {what} for {price}. You can keep talking.'],
  approve_price: ['I can draw {what}. Approve it when you’re ready.', 'Ready to draw {what}. Approve it to start.'],
  many_changes: ['I made {count} changes. They are listed below.', 'That’s {count} changes, all listed below.'],
  couldnt_err: ['I couldn’t do that: {err}', 'That didn’t work: {err}'],
  couldnt: ['I couldn’t do that one. Could you say it another way?', 'That one didn’t work. Could you put it another way?'],

  phase_story: ['Tell me about your story. Who is in it, and what happens?', 'What’s your story? Tell me who’s in it and what happens.', 'Who is in your story, and what happens?'],
  phase_style: ['Shall we pick a look next?', 'Pick a look next?'],
  phase_plan: ['Shall I plan the pages next?', 'Plan the pages next?'],
  phase_draw: ['Shall I draw the pages next?', 'Ready to draw the pages?'],
  phase_cover: ['Shall we make the cover next?', 'The cover next?'],
  phase_done: ['Read it, or tell me what to change.', 'It’s ready to read, or tell me what to change.'],
  refusal: [
    'The AI’s filter stopped that one. I can try a gentler version that keeps the idea.',
    'That hit the AI’s filter. I can try a toned-down take on the same idea.'
  ],
  run_out: ['You’ve used up what’s available for now.', 'There’s nothing left to spend for now.'],
  source: ['Source: {source}'],
  library_unavailable: [
    'That isn’t ready yet. Your characters and look stay in this comic, and I can use them on any page.',
    'Not ready yet. Everything you made stays in this comic, and I can bring your characters back on any page.'
  ],
  // KID-3: the book the studio set up for a kids audience (one clause; the Picked length card sits under it).
  book_set: ['I set it up as {book}. You can change the length.', 'It’s {book} for now. You can change the length any time.'],
  book_clamped: ['{asked} pages is a lot for one book, so I made it {pages}.', 'I kept it to {pages}, since {asked} pages is a lot for one book.']
};
