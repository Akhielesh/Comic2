// What a message says about pages, people and the story a comic already has (planAsk.ts). Invented messages only.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, type Card, type Msg } from './doc';
import { asksForPages, asksToTakeOut, onlyAsks, planButtonPassed, writeAgainOf, writeAgainWaits } from './planAsk';

describe('onlyAsks: a question about the story is answered, never saved over it', () => {
  it.each([
    'What is the story?',
    'what the story?',
    'Who is Tam?',
    'And what happens at the end?',
    'tell me more',
    'Tell me more about the lighthouse.',
    'Can you explain the ending?',
    'could you please describe Tam',
    'Nice! How does it end?',
    'why is the lamp blue',
    'Is Tam a boy or a girl?',
    'who should the villain be?',
    '¿De qué trata la historia?',
    'कहानी क्या है?',
    '話はどうなるの？',
    'I want to know the story',
    "I'd like to hear how it ends",
    "what's it about",
    'whats it about',
    'how does it end',
    'when is the storm',
    'do we have a villain'
  ])('%s', (text) => expect(onlyAsks(text)).toBe(true));

  it.each([
    'Make Tam older',
    'can you make the ending sad?',
    'Can it be set on the moon?',
    'What if Tam could fly?',
    'How about a storm at the end?',
    "Why don't you call her Wren?",
    "Let's move it to a mountain, what do you think?",
    'Tam lives in a lighthouse now. What do you think?',
    'I want a sadder ending, is that ok?',
    'the hero is a girl called Wren',
    'What is the story? And rename Tam to Wren.',
    // A name that starts like a question word is a name.
    'Isla is a brave girl who lives in Goa',
    'Dora has red hair',
    'Dogs chase the robot',
    'Howard is the villain',
    'However they lose the map',
    "Who-Man's cape is green",
    'Double it',
    // It opens like a question and tells something.
    'When the bell rings, Tam runs',
    'Do not make it scary',
    'Have Tam find the map',
    'Where the river ends there is a cave',
    'I want to see more robots',
    'yes',
    ''
  ])('%s is not only a question', (text) => expect(onlyAsks(text)).toBe(false));
});

describe('asksForPages: a request for looks alone is not one for the pages', () => {
  it.each(['Write a new plan', 'make it 8 pages', 'a shorter one, in 4 styles', 'rewrite the script', 'more pages please', 're-plan it'])('%s', (t) => expect(asksForPages(t)).toBe(true));
  it.each(['show me 4 looks', 'draw page 1 in four styles', 'I want it in ink', 'different art styles please'])('%s', (t) => expect(asksForPages(t)).toBe(false));
});

describe('asksToTakeOut: at once only on clear words about that person or place', () => {
  it.each([
    ['remove Bo the Baker', 'Bo'],
    ['Take the giant out', 'Giant'],
    ['tell it without the old mill', 'Old Mill'],
    ['get rid of him', 'Bo'],
    ["we don't need Bo any more", 'Bo'],
    ['Wren instead of Tam', 'Tam'],
    ['delete both of them', 'Bo'],
    ['take it out please', 'Old Mill'],
    ['lose the ducklings', 'Duckling'],
    ["cut Bo's part, keep Tam", 'Bo'],
    ['remove Bo and Tam', 'Tam']
  ])('%s', (text, name) => expect(asksToTakeOut(text, name)).toBe(true));
  it.each([
    ['yes', 'Bo'],
    ['make it scarier', 'Bo'],
    ["don't remove Bo", 'Bo'],
    ['remove the hat from page 2', 'Bo'],
    ['Bo is too tall', 'Bo'],
    // Shorter is not fewer people, and "Bo" is not in "book".
    ['cut it to 8 pages', 'Bo'],
    ['remove the book title from the cover', 'Bo'],
    ['remove her hat', 'Mia'],
    ['make it shorter without losing Bo', 'Bo'],
    ['keep Bo, but remove Tam', 'Bo'],
    ['Bo को हटा दो', 'Bo']
  ])('%s: a button asks instead', (text, name) => expect(asksToTakeOut(text, name)).toBe(false));
});

describe('the question about writing the pages again', () => {
  const card: Card = { type: 'notice', id: 'n1', tone: 'info', text: 'This replaces your 12 pages.', fixes: [{ label: 'Write the pages again as 8 pages', free: false, action: { type: 'plan_pages', pageCount: 8, replaces: true, quotedUsd: 0.2 } }] };
  const said = (role: Msg['role'], at: number, cards?: Card[]): Msg => ({ id: `m${at}`, role, text: 'x', at, ...(cards ? { cards } : {}) });
  const doc = (conversation: Msg[], keptAt?: number) => ({ ...createEmptyDoc('p', { now: 1 } as never), conversation, ...(keptAt ? { keptPlan: { id: 'k', at: keptAt, pageCount: 12, castAdded: [], pages: [] } } : {}) });

  it('is found by its button, on no other card', () => {
    expect(writeAgainOf(card)).toMatchObject({ pageCount: 8, quotedUsd: 0.2 });
    expect(writeAgainOf({ type: 'notice', id: 'n2', tone: 'info', text: 'x' })).toBeNull();
    expect(writeAgainOf({ ...card, fixes: [{ label: 'Plan', free: false, action: { type: 'plan_pages' } }] })).toBeNull();
  });

  it('waits until the person says something or a plan lands', () => {
    expect(writeAgainWaits(doc([said('user', 10), said('assistant', 20, [card])]))).toBe(true);
    expect(writeAgainWaits(doc([said('assistant', 20, [card]), said('user', 30)]))).toBe(false);
    expect(writeAgainWaits(doc([said('assistant', 20, [card])], 25))).toBe(false);
    expect(writeAgainWaits(doc([said('user', 10)]))).toBe(false);
  });
});

describe('a button about a plan the comic does not have any more', () => {
  const kept = { keptPlan: { id: 'kp_2', at: 9, pageCount: 12, castAdded: [], pages: [] } };
  it('Bring back works for the plan that is kept now, and Write again for the pages it was made for', () => {
    expect(planButtonPassed(kept, { type: 'restore_plan', id: 'kp_2' })).toBe(false);
    expect(planButtonPassed(kept, { type: 'restore_plan', id: 'kp_1' })).toBe(true);
    expect(planButtonPassed({}, { type: 'restore_plan', id: 'kp_1' })).toBe(true);
    expect(planButtonPassed(kept, { type: 'plan_pages', replaces: true, quotedUsd: 1, of: 'kp_2' })).toBe(false);
    expect(planButtonPassed(kept, { type: 'plan_pages', replaces: true, quotedUsd: 1, of: '' })).toBe(true);
    expect(planButtonPassed({}, { type: 'plan_pages', replaces: true, quotedUsd: 1, of: '' })).toBe(false);
    // Doors that name no plan, and every other action, are the server's to judge.
    expect(planButtonPassed(kept, { type: 'plan_pages', replaces: true, quotedUsd: 1 })).toBe(false);
    expect(planButtonPassed(kept, { type: 'plan_pages' })).toBe(false);
    expect(planButtonPassed(kept, undefined)).toBe(false);
  });
});
