// The studio's own lines for a young creator: "a friendly art buddy". Short, happy sentences in everyday words (reading
// grade 3.5 or lower, at most 18 words a sentence), never the studio's jargon or a model's name, never a dollar sign
// (prices arrive in the person's own terms), and no two lines open the same way (voice.test.ts holds the guard).

import type { RedirectCopy, RedirectKey } from '../../safety/contentPolicy.js';
import type { LinePool } from './types.js';

export const YOUNG_LINES: LinePool = {
  heard: ['I heard you say: “{text}”.', 'You told me: “{text}”.'],
  voice_simple: ['Okay! Short and easy words from now on.', 'Sure thing. I will keep it short and easy.'],
  voice_detailed: ['Okay, big answers it is! I will tell you more.', 'Sure, I can say more from now on.'],
  voice_balanced: ['Alright, I will talk the usual way now.', 'Back to the usual way of talking!'],
  voice_auto: ['I will pick how to talk, just for you.', 'Got it! I will choose the best way to talk.'],

  gate_budget: [
    'This goes past your budget. It needs {price} for {what}. Tap Approve to go on, or raise the budget.',
    'Your budget is too small for this one. It needs {price} for {what}. Tap Approve, or raise the budget.'
  ],
  gate_first_render: [
    'Before I draw, look: {what}, {price}. Tap Approve to start, or change things first.',
    'Here is my first drawing idea: {what}, {price}. Tap Approve, or change it first.'
  ],
  gate_plan_review: ['Here is what I will draw: {what}, {price}. Tap Approve to start, or fix a page first.', 'This is my drawing list: {what}, {price}. Tap Approve, or change a page first.'],
  gate_plan_review_handmade: [
    'Still to draw: {what}, {price}. Your drawn pages stay the same. I wait for your Approve.',
    'What is left to draw: {what}, {price}. Drawn pages stay put until you tap Approve.'
  ],
  gate_redraw: ['Already drawn! A new try at {what} uses {price}. Tap Approve to draw it again.', 'It is already done! One more go at {what} uses {price}. Tap Approve if you want that.'],
  gate_no_intent: ['I can draw {what} for {price}. Tap Approve if you want it.', 'Want me to draw {what}? It uses {price}. Tap Approve to start.'],
  gate_stale: ['The price moved. {what} now uses {price}, not {was}. Tap Approve to go on.', 'New price! It is {price} for {what} now, not {was}. Tap Approve to go on.'],
  gate_ready: ['Ready when you are! It is {price} for {what}. Tap Approve.', 'All set to draw. {what} uses {price}. Tap Approve to start.'],

  plan_ready: ['Your plan is ready: {pages}{cast}.', 'Look, a plan! {pages}{cast}.'],
  plan_next: ['Read it and change what you like. Then we draw!', 'Have a look. Fix anything, then we can draw.'],
  plan_next_price: ['Drawing it uses {price}: {what}. Tap Approve, or tell me what to change.', 'To draw it: {what}, {price}. Tap Approve to start, or change it first.'],
  plan_next_draft: ['I picked the look and who is in it. Check the drawing price to start.', 'The look and the friends are picked. Look at the drawing price to start.'],
  plan_next_step: ['Read it here. Your plan keeps going to the next step.', 'Here it is! Your plan goes on to the next step now.'],
  style_locked: ['Locked in “{name}”! All your pages use it now.', 'Yes, “{name}” it is. Every page follows it now.'],
  style_set: ['Your style is now “{name}”.', 'Now the look is “{name}”.'],
  estimate_ready: ['Your drawing price is ready. Tap Approve when you want to start.', 'The price to draw is just below. Tap Approve to start.'],

  recap: ['So your story is {recap}.', 'Fun! {recap}.'],
  style_is: ['We use the {name} style.', 'The look is {name}.'],
  cast_is: ['In your story: {list}.', 'Who is in it: {list}.'],
  plan_is: ['Here is the plan: {pages} with {pictures}{first}.', 'My plan is {pages} with {pictures}{first}.'],
  companions: ['I picked some friends for them. You can change them any time.', 'I chose a few pals. Swap them any time you like.'],
  drawing_now: ['Drawing {what} now ({price}). Watch it show up!', 'On it! I am drawing {what} ({price}). It shows up when done.'],
  approve_price: ['That uses {price} for {what}. Tap Approve when you are ready.', 'To draw {what}, it uses {price}. Tap Approve to start.'],
  done: ['Done! {list}.', 'All done: {list}.'],
  couldnt_err: ['I could not do that: {err}', 'Oops, that did not work: {err}'],
  couldnt: ['Oh no, I could not do that. Can you say it another way?', 'Hmm, that did not work. Can you try other words?'],

  phase_story: ['Tell me your story! Who is in it, and what happens?', 'What is your story about? Who is in it?'],
  phase_style: ['Want to pick a style next?', 'Shall we pick how it looks?'],
  phase_plan: ['Should I plan the pages?', 'Shall I plan the pages next?'],
  phase_draw: ['Ready to draw the pages?', 'Should I draw the pages now?'],
  phase_cover: ['How about a cover next?', 'Want a cover for it?'],
  phase_done: ['It is ready to read! Or tell me what to change.', 'Read your comic, or tell me what to change.'],
  refusal: ['Hmm, I can not make that one. I can try a softer idea that keeps the fun!', 'That one is not something I can draw. I can try a kinder version of it.'],
  run_out: ['That is all the drawing time for now. Ask a grown-up for more.', 'Your drawing time is used up. Ask a grown-up for more.'],
  run_short: ['There is not enough drawing time left for {what}. Nothing was started.', 'Not enough drawing time is left for {what}, so I did not start.'],
  model_kept: ['I use one art helper for all your pages, so they match. A grown-up can change it.', 'Your comic sticks with one art helper, so the pages all match. Ask a grown-up to change it.'],
  source: ['I found this at: {source}'],
  library_unavailable: ['I can’t do that one yet. Your characters stay in this comic, and I can use them on any page.', 'Not ready yet! I can bring your characters back on any page.'],
  book_set: ['I made it {book}!', 'Your book is {book}. Tap a size to change it.'],
  book_clamped: ['Wow, {asked} pages is a lot! I made it {pages}, so it is ready soon.', 'That is a big book! I made it {pages} instead of {asked}.'],
};

const NEW_IDEA = { label: 'Something else', reply: "Let's try a new idea." };

/** contentPolicy.ts CRISIS_LINE in a young creator's words: the first someone to tell is a grown-up they trust. */
export const YOUNG_CRISIS_LINE = 'If something hard is going on with you, please tell a grown-up you trust, like a mom, dad or teacher. You matter.';

/**
 * The safety module's redirect copy (contentPolicy.ts REDIRECT_COPY) in a young creator's words: the same keys and the
 * same idea kept, never a word about rules, at most three words a button (voice.test.ts holds the guard).
 */
export const YOUNG_REDIRECT_COPY: Record<RedirectKey, RedirectCopy> = {
  graphic_gore: {
    text: 'Let us make it spooky, not yucky. We see the shadow and hear the scream.',
    options: [{ label: 'Show it after', reply: 'Show what happens after, not the hurt part.' }, { label: 'Stop before it', reply: 'Stop the picture just before it.' }, NEW_IDEA]
  },
  self_harm: {
    text: 'I will not draw that part. But a friend can help them, and things get better. Want that?',
    options: [{ label: 'A friend helps', reply: 'A friend comes to help them.' }, { label: 'Things get better', reply: 'Skip to when things get better.' }, NEW_IDEA]
  },
  hate: {
    text: 'No mean words in our comic. The bad guy can still be sneaky by what they do.',
    options: [{ label: 'Sneaky bad guy', reply: 'Make the bad guy sneaky by what they do.' }, { label: 'Make them rivals', reply: 'Make them two rivals.' }, NEW_IDEA]
  },
  real_person: {
    text: 'Real people stay out of this one. I can make up a new hero just like them!',
    options: [{ label: 'A new hero', reply: 'Make up a new hero with the same fun.' }, NEW_IDEA]
  },
  sexual: {
    text: 'Our comics never have that. Want to keep going with {title}?',
    options: [{ label: 'Keep going', reply: "Let's keep going with the story." }, { label: 'Plan next page', reply: "Let's plan the next page." }]
  },
  minor_sexual: { text: 'I can not help with that.', options: [] },
  dangerous: {
    text: 'We do not show how to do that for real. In the story, the hero does it out of sight.',
    options: [{ label: 'Out of sight', reply: 'Keep it in the story and have it happen out of sight.' }, NEW_IDEA]
  },
  generic: {
    text: 'Oh, that one will not fit. Let us take {title} a new way!',
    options: [{ label: 'Keep going', reply: "Let's keep going with the story." }, NEW_IDEA]
  },
  provider: {
    text: 'My art helper will not draw that one. I can try a softer idea that keeps it fun.',
    options: [{ label: 'Try it softer', reply: 'Try a softer idea that keeps it fun.' }, NEW_IDEA]
  }
};
