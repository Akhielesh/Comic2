import { describe, expect, it } from 'vitest';
import { offerIn, readFollowUp } from './followUp.js';

const chat = (...turns: string[]) => turns.map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content }));

describe('offerIn', () => {
  it('takes only the offer an answer ends on', () => {
    expect(offerIn('Paris is mild in May. Rain is common. Want me to put it on a chart?')).toBe('Want me to put it on a chart?');
    expect(offerIn('The total is 42. I can make a PDF of this.')).toBe('I can make a PDF of this.');
    expect(offerIn('Here is the list. Enjoy the trip.')).toBe('');
    expect(offerIn('Done. Is there anything else you need?')).toBe('');
  });
});

describe('readFollowUp', () => {
  it('reads "yes, do it" as the offer it accepts and the question behind it', () => {
    const f = readFollowUp(chat('How has NVDA done this year?', 'It is up. Want me to draw a chart of it?', 'yes do it'));
    expect(f.follows).toBe(true);
    expect(f.routing).toContain('How has NVDA done this year?');
    expect(f.routing).toContain('draw a chart');
    // The offer is for choosing tools; what was asked is the person's own words.
    expect(f.asked).not.toContain('draw a chart');
  });

  it.each(['Yes', 'yes please', 'ok', 'Sure!', 'sounds good', 'yep, thanks', 'yes, for Friday', 'sure, but in blue'])('"%s" accepts an offer', (reply) => {
    expect(readFollowUp(chat('Plan my Friday', 'It looks clear. Shall I add a run at 7?', reply)).follows).toBe(true);
  });

  it.each(['do it', 'go ahead', 'try again', 'ok go for it', 'please do that', 'the second one', 'continue'])('"%s" points at the message before, offer or not', (reply) => {
    const f = readFollowUp(chat('Weather in Oslo', 'The service did not answer.', reply));
    expect(f).toMatchObject({ follows: true });
    expect(f.routing).toContain('Weather in Oslo');
  });

  it('a short answer keeps the question it belongs to, back to the first real one', () => {
    const f = readFollowUp(chat('Plan a trip to Lisbon', 'How many days do you have?', '4 days', 'What is your budget?', 'about 900'));
    expect(f.asked).toBe('about 900\n4 days\nPlan a trip to Lisbon');
  });

  it.each(['thanks', 'thank you', 'nice', 'lol', 'no thanks', 'not now', 'never mind'])('"%s" is not a follow-up', (reply) => {
    expect(readFollowUp(chat('Weather in Oslo', 'Rain. Want me to check tomorrow?', reply))).toMatchObject({ follows: false, routing: reply });
  });

  it('a new question stands on its own', () => {
    for (const next of ["what's the weather in Paris?", 'Write a poem', 'show me trains', 'I need a recipe for soup']) {
      expect(readFollowUp(chat('How has NVDA done?', 'It is up. Want me to chart it?', next)), next).toMatchObject({ follows: false, asked: next });
    }
  });

  it('"ok" after an answer that offered nothing is small talk', () => {
    expect(readFollowUp(chat('Define ephemeral', 'It means short-lived.', 'ok')).follows).toBe(false);
  });

  it('reads message parts and copes with a first message', () => {
    expect(readFollowUp([{ role: 'user', content: [{ type: 'text', text: 'hello' }] }])).toEqual({ routing: 'hello', asked: 'hello', follows: false });
    expect(readFollowUp([])).toEqual({ routing: '', asked: '', follows: false });
  });
});
