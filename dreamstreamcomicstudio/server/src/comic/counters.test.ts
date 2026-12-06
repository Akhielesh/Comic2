// Simple creation's counters (docs/features/simple-creation.md § KID-5 counters): enums and counts only. Every payload
// is read key by key, and a story, a name or a price put in anywhere never reaches a log line. Synthetic data only.
import { afterEach, describe, expect, it, vi } from 'vitest';

const logged = vi.hoisted(() => ({ lines: [] as Array<[string, Record<string, unknown>]> }));
vi.mock('../lib/logger.js', () => ({
  logger: {
    info: (event: string, payload: Record<string, unknown>) => logged.lines.push([event, payload]),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn()
  }
}));

import type { ComicDoc, Msg } from '../../../shared/comic/doc.js';
import type { DocOp } from '../../../shared/comic/ops.js';
import {
  COUNTER_MAX,
  bookChangeAbout,
  counterCount,
  isFirstStartApprove,
  logPickedChange,
  logSimpleStart,
  pickedAboutOf,
  pickedWhileBookOffered,
  questionCardsIn,
  simpleStartCounters
} from './counters.js';

afterEach(() => {
  logged.lines.length = 0;
});

const SECRET = 'Pip the dragon lives at 12 Elm Road, age 7, $4.20';

const options = (id: string, extra: Record<string, unknown> = {}) => ({ type: 'options', id, question: SECRET, choices: [{ id: 'a', label: SECRET }], ...extra });
const assistant = (id: string, cards: unknown[]): Msg => ({ id, role: 'assistant', text: SECRET, at: 1, cards } as unknown as Msg);
/** Ops as a client would send them (synthetic). */
const ops = (...o: unknown[]): DocOp[] => o as DocOp[];
const convo = (...m: Msg[]): Pick<ComicDoc, 'conversation'> => ({ conversation: m });
const user = (id: string): Msg => ({ id, role: 'user', text: SECRET, at: 1 } as Msg);

/** Every value in every logged payload is an enum word or a whole number (no text, no names, no money). */
const onlyEnumsAndCounts = () => {
  for (const [, payload] of logged.lines) {
    for (const v of Object.values(payload)) expect(typeof v === 'number' ? Number.isInteger(v) : /^[a-z]+$/.test(String(v))).toBe(true);
  }
  expect(JSON.stringify(logged.lines)).not.toMatch(/Pip|Elm|dragon|\$|4\.20|age/);
};

describe('the first Approve: questions and taps', () => {
  it('counts the question cards the Director posted, not a Picked card and not the person’s words', () => {
    const conversation = [
      user('u1'),
      assistant('a1', [options('q1'), { type: 'notice', id: 'n1', tone: 'info', text: SECRET }]),
      user('u2'),
      assistant('a2', [options('q2', { answered: ['a'] }), options('p1', { blocking: false, picked: 'a', about: 'style' })]),
      assistant('a3', [])
    ];
    expect(questionCardsIn(conversation)).toBe(2);
    expect(questionCardsIn([])).toBe(0);
    expect(questionCardsIn(undefined)).toBe(0);
  });

  it('is the first only with nothing drawn and no plan that ran before', () => {
    expect(isFirstStartApprove(convo(assistant('a1', [{ type: 'work_plan', id: 'w0', planId: 'p0', kind: 'book', steps: [], closed: 'replaced' }])), 0)).toBe(true);
    expect(isFirstStartApprove(convo(), 1)).toBe(false);
    expect(isFirstStartApprove(convo(assistant('a1', [{ type: 'work_plan', id: 'w0', planId: 'p0', kind: 'book', steps: [], closed: 'done' }])), 0)).toBe(false);
    expect(isFirstStartApprove(convo(assistant('a1', [{ type: 'work_plan', id: 'w0', planId: 'p0', kind: 'book', steps: [], closed: 'ended' }])), 0)).toBe(false);
  });

  it('logs {voice, n} twice, with taps only when the client sent a whole count', () => {
    logSimpleStart('young', 0, 2);
    expect(logged.lines).toEqual([
      ['comic_simple_questions', { voice: 'young', n: 0 }],
      ['comic_simple_taps', { voice: 'young', n: 2 }]
    ]);
    logged.lines.length = 0;
    logSimpleStart('simple', 3, undefined);
    expect(logged.lines).toEqual([['comic_simple_questions', { voice: 'simple', n: 3 }]]);
    onlyEnumsAndCounts();
  });

  it('clamps every count to 0..99 and reads an unknown voice as balanced', () => {
    expect(simpleStartCounters('a grown-up named Sam', 500, 1e9)).toEqual([
      ['comic_simple_questions', { voice: 'balanced', n: COUNTER_MAX }],
      ['comic_simple_taps', { voice: 'balanced', n: COUNTER_MAX }]
    ]);
    expect(simpleStartCounters('detailed', 1, -1)).toEqual([['comic_simple_questions', { voice: 'detailed', n: 1 }]]);
    expect(simpleStartCounters('detailed', 1, SECRET)).toEqual([['comic_simple_questions', { voice: 'detailed', n: 1 }]]);
    expect(counterCount(2.7)).toBe(2);
    expect(counterCount(Number.NaN)).toBeNull();
    expect(counterCount('3')).toBeNull();
  });
});

describe('comic_picked_change {about}', () => {
  it('a Picked card’s own word becomes an enum; anything else is other', () => {
    expect(pickedAboutOf('Style')).toBe('style');
    expect(pickedAboutOf('pages')).toBe('pages');
    expect(pickedAboutOf('drawing')).toBe('drawing');
    expect(pickedAboutOf('comic')).toBe('other');
    expect(pickedAboutOf(SECRET)).toBe('other');
    expect(pickedAboutOf(undefined)).toBe('other');
  });

  it('a Book card change is read from its ops’ kinds alone: look, pages, friends, other', () => {
    expect(bookChangeAbout(ops({ op: 'style', patch: { name: SECRET } }, { op: 'format', patch: { colorMode: 'bw' } }))).toBe('look');
    expect(bookChangeAbout(ops({ op: 'format', patch: { pageCount: 4 } }))).toBe('pages');
    expect(bookChangeAbout(ops({ op: 'character', id: 'c1', patch: { name: SECRET } }))).toBe('friends');
    expect(bookChangeAbout(ops({ op: 'character_remove', id: 'c1' }))).toBe('friends');
    expect(bookChangeAbout(ops({ op: 'brief', patch: { title: SECRET } }))).toBe('other');
    expect(bookChangeAbout(undefined)).toBe('other');
  });

  it('only a save marked as a pick counts, and only while a Book card is offered: typing, drags and Undo never', () => {
    const book = { kind: 'book', status: 'proposed' } as const;
    const pick = { type: 'patch', ops: ops({ op: 'format', patch: { pageCount: 4 } }), pick: true } as const;
    const typing = { type: 'patch', ops: ops({ op: 'brief', patch: { title: 'Dra' } }) } as const;
    expect(pickedWhileBookOffered(pick, book)).toBe(true);
    expect(pickedWhileBookOffered(typing, book)).toBe(false);
    expect(pickedWhileBookOffered(pick, { kind: 'book', status: 'approved' } as never)).toBe(false);
    expect(pickedWhileBookOffered(pick, { kind: 'plan', status: 'proposed' } as never)).toBe(false);
    expect(pickedWhileBookOffered(pick, undefined)).toBe(false);
    expect(pickedWhileBookOffered({ type: 'render_cover' }, book)).toBe(false);
  });

  it('logs only the enum', () => {
    logPickedChange(pickedAboutOf('layout'));
    logPickedChange(bookChangeAbout(ops({ op: 'character', id: 'c9', patch: { name: SECRET } })));
    expect(logged.lines).toEqual([
      ['comic_picked_change', { about: 'layout' }],
      ['comic_picked_change', { about: 'friends' }]
    ]);
    onlyEnumsAndCounts();
  });
});
