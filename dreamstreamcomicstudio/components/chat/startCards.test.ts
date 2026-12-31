// "For you" on the start screen: every card stands for something that was handed in, says why it is there, and the most
// pressing come first. No data, no cards.
import { describe, expect, it } from 'vitest';
import type { ChatSession, ChatTurn } from '../../services/chatStorage';
import type { CustomDashboard } from '../../services/customDashboards';
import type { Project } from '../../types';
import { buildStartCards, MAX_START_CARDS, sinceWords, type StartInputs } from './startCards';

const now = new Date(2026, 11, 28, 15, 0).getTime();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const turn = (over: Partial<ChatTurn>): ChatTurn => ({ id: `t${Math.random()}`, role: 'assistant', content: 'Hello', createdAt: now - DAY, ...over }) as ChatTurn;
const chat = (id: string, over: Partial<ChatSession> = {}): ChatSession =>
  ({ id, title: `Chat ${id}`, turns: [turn({ role: 'user', content: 'Hi' }), turn({})], createdAt: now - 2 * DAY, updatedAt: now - DAY, ...over }) as ChatSession;
const board = (id: string, over: Partial<CustomDashboard> = {}): CustomDashboard =>
  ({ id, name: `Board ${id}`, tiles: [{ id: 'x' }], createdAt: new Date(now - 9 * DAY).toISOString(), updatedAt: new Date(now - 3 * DAY).toISOString(), ...over }) as unknown as CustomDashboard;
const comic = (id: string, over: Partial<Project> = {}, state: Record<string, unknown> = {}): Project =>
  ({ id, name: `Comic ${id}`, createdAt: now - 9 * DAY, updatedAt: now - DAY, isPublic: false, state: { panels: [], ...state }, ...over }) as unknown as Project;
const iso = (days: number): string => {
  const d = new Date(now + days * DAY);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const trip = (data: Record<string, unknown>) => turn({ artifacts: [{ type: 'itinerary', data: { days: [], ...data } }] } as Partial<ChatTurn>);
const build = (over: Partial<StartInputs>) => buildStartCards({ now, sessions: [], ...over });

describe('buildStartCards', () => {
  it('has nothing to show for a new person, or for an empty chat', () => {
    expect(build({})).toEqual([]);
    expect(build({ sessions: [chat('blank', { turns: [] })], boards: [board('empty', { tiles: [] })], comics: [] })).toEqual([]);
  });

  it('only names things that were handed in, and each says why', () => {
    const cards = build({
      sessions: [chat('a'), chat('b', { updatedAt: now - 3 * DAY })],
      boards: [board('m')],
      comics: [comic('c', {}, { panels: [{ imageUrl: 'x' }, {}, {}] })]
    });
    const known = new Set(['a', 'b', 'm', 'c']);
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) {
      expect(known.has(card.open.id)).toBe(true);
      expect(card.why.length).toBeGreaterThan(0);
    }
    expect(cards.map((c) => [c.kind, c.why])).toEqual([
      ['chat', 'You left this yesterday'],
      ['board', 'Changed on Friday'],
      ['comic', '1 of 3 panels drawn']
    ]);
  });

  it('puts an answer that arrived first, and never says that chat twice', () => {
    const cards = build({ sessions: [chat('a'), chat('b', { updatedAt: now - 2 * HOUR })], unseenIds: new Set(['b']) });
    expect(cards.map((c) => [c.kind, c.open.id])).toEqual([['answer', 'b'], ['chat', 'a']]);
    expect(cards[0].why).toBe('A new answer came in 2 hours ago');
  });

  it('a chat still being answered says so, not that it has no answer', () => {
    const waiting = chat('a', { turns: [turn({ role: 'user', content: 'Hi' })] });
    expect(build({ sessions: [waiting], generatingIds: new Set(['a']) }).map((c) => c.why)).toEqual(['An answer is being written']);
    expect(build({ sessions: [waiting] }).map((c) => c.why)).toEqual(['Your last message has no answer yet']);
  });

  it('prefers a chat left in the middle over the newest one, and says what it is waiting on', () => {
    const asked = chat('asked', { updatedAt: now - 2 * DAY, turns: [turn({ artifacts: [{ type: 'clarify', data: {} }] } as Partial<ChatTurn>)] });
    expect(build({ sessions: [chat('newest'), asked] })[0]).toMatchObject({ open: { to: 'chat', id: 'asked' }, why: 'It asked you a question' });
    const answered = chat('asked', { updatedAt: now - 2 * DAY, turns: [turn({ artifacts: [{ type: 'clarify', data: {} }], artifactState: { '0:0': { status: 'sent' } } } as unknown as Partial<ChatTurn>)] });
    expect(build({ sessions: [chat('newest'), answered] })[0]).toMatchObject({ open: { to: 'chat', id: 'newest' } });
    const cut = chat('cut', { updatedAt: now - 2 * DAY, turns: [turn({ interrupted: { kind: 'no-answer' } })] });
    expect(build({ sessions: [chat('newest'), cut] })[0].why).toBe('The last answer did not finish');
    expect(build({ sessions: [chat('newest'), chat('drafted', { updatedAt: now - 2 * DAY })], draftIds: new Set(['drafted']) })[0].why).toBe('You wrote a message here and did not send it');
  });

  it('an old unfinished chat is just an old chat', () => {
    const cut = chat('cut', { updatedAt: now - 40 * DAY, turns: [turn({ interrupted: { kind: 'no-answer' } })] });
    expect(build({ sessions: [chat('newest'), cut] })[0].open.id).toBe('newest');
  });

  it('counts down to a planned trip, and drops it once it is over', () => {
    const soon = chat('t', { turns: [trip({ title: 'Lisbon in spring', destination: 'Lisbon', startDate: iso(5), endDate: iso(9) })] });
    expect(build({ sessions: [soon, chat('newest')] })[0]).toMatchObject({ kind: 'trip', title: 'Lisbon in spring', why: 'Starts in 5 days', open: { to: 'chat', id: 't' } });
    const on = chat('t', { turns: [trip({ destination: 'Lisbon', startDate: iso(-2), endDate: iso(3) })] });
    expect(build({ sessions: [on] })[0]).toMatchObject({ title: 'Trip to Lisbon', why: 'You are on this trip now' });
    const over = chat('t', { turns: [trip({ destination: 'Lisbon', startDate: iso(-9), endDate: iso(-3) })] });
    expect(build({ sessions: [over] }).some((c) => c.kind === 'trip')).toBe(false);
  });

  it('a trip with its own board opens the board, once', () => {
    const cards = build({
      sessions: [chat('t', { turns: [trip({ destination: 'Lisbon', startDate: iso(5) })] })],
      boards: [board('trip', { name: 'Lisbon', purpose: { kind: 'trip', subject: 'Lisbon', start: iso(5), end: iso(9) } } as Partial<CustomDashboard>)]
    });
    expect(cards.filter((c) => c.open.id === 'trip')).toHaveLength(1);
    expect(cards[0]).toMatchObject({ kind: 'trip', open: { to: 'board', id: 'trip' } });
  });

  it('shows the board that was open last over the one changed last', () => {
    const boards = [board('a', { updatedAt: new Date(now).toISOString() }), board('b')];
    expect(build({ boards, lastBoardId: 'b' })[0]).toMatchObject({ open: { id: 'b' }, why: 'The board you had open last' });
    expect(build({ boards, lastBoardId: 'gone' })[0]).toMatchObject({ open: { id: 'a' }, why: 'Changed just now' });
  });

  it('skips finished and published comics, and shows the cover it has', () => {
    const done = comic('done', {}, { panels: [{ imageUrl: 'x' }] });
    const live = comic('live', { isPublic: true }, { panels: [{}, {}] });
    expect(build({ comics: [done, live] })).toEqual([]);
    expect(build({ comics: [comic('c', {}, { panels: [{}, {}], coverImageUrl: 'https://x/c.png' })] })[0]).toMatchObject({ cover: 'https://x/c.png', why: '0 of 2 panels drawn' });
  });

  it('brings back a chat that made a card, whatever the card is, and only a trip has a date to come up for', () => {
    const made = (type: string) => chat(type, { title: 'A small camera drone', turns: [turn({ role: 'user', content: 'Hi' }), turn({ artifacts: [{ type, data: { title: 'Camera drone', parts: [] } }] } as Partial<ChatTurn>)] });
    for (const type of ['design_3d', 'quiz']) expect(build({ sessions: [made(type)] }), type).toEqual([expect.objectContaining({ kind: 'chat', title: 'A small camera drone', why: 'You left this yesterday' })]);
  });

  it('never shows more than four', () => {
    const cards = build({
      sessions: [chat('a'), chat('b'), chat('c'), chat('t', { turns: [trip({ destination: 'Oslo', startDate: iso(3) })] })],
      unseenIds: new Set(['a', 'b']),
      boards: [board('m')],
      comics: [comic('k', {}, { panels: [{}] })]
    });
    expect(cards).toHaveLength(MAX_START_CARDS);
    expect(new Set(cards.map((c) => c.id)).size).toBe(MAX_START_CARDS);
  });
});

describe('sinceWords', () => {
  it('speaks in days the way a person does', () => {
    expect(sinceWords(now - 20 * 60_000, now)).toBe('20 minutes ago');
    expect(sinceWords(now - HOUR, now)).toBe('1 hour ago');
    expect(sinceWords(new Date(2026, 11, 27, 23, 50).getTime(), new Date(2026, 11, 28, 0, 30).getTime())).toBe('40 minutes ago');
    expect(sinceWords(new Date(2026, 11, 27, 9).getTime(), now)).toBe('yesterday');
    expect(sinceWords(new Date(2026, 11, 25, 9).getTime(), now)).toBe('on Friday');
  });
});
