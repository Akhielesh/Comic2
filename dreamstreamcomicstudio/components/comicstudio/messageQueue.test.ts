// The live queue's pure helpers (agent-editor plan §3 A1, lead decision D1).

import { afterEach, describe, expect, it } from 'vitest';
import type { ComicDoc, Msg } from '../../shared/comic/doc';
import { STEER_LIMITS } from '../../shared/comic/events';
import { makeSampleDoc } from './conversation/testing/fixtures';
import {
  add,
  batchesForDrain,
  combinedText,
  drainRequest,
  edit,
  focusKey,
  holdLine,
  holdReason,
  move,
  moveTo,
  noteFocusLabel,
  openQuestion,
  QUEUE_LIMITS,
  QUEUE_NOTE_MAX_CHARS,
  QUEUE_PASTE_CHARS,
  QUEUE_PREFIX,
  QUEUE_STORAGE_PREFIX,
  readStoredQueue,
  remove,
  requeue,
  sanitizeNote,
  sendNowAction,
  sendOutcomeOf,
  writeStoredQueue,
  type QueuedNote,
  type SendNowContext
} from './messageQueue';

const note = (id: string, text: string, extra: Partial<QueuedNote> = {}): QueuedNote => ({ id, text, at: 1, ...extra });
const ids = (notes: QueuedNote[]) => notes.map((n) => n.id);
const three = [note('a', 'one'), note('b', 'two'), note('c', 'three')];

const reply = (cards: Msg['cards']): Msg => ({ id: 'm_a', role: 'assistant', text: 'Here you go', at: 2, cards });
const withConversation = (conversation: Msg[], over: Partial<ComicDoc> = {}): ComicDoc => makeSampleDoc({ conversation, ...over });

afterEach(() => window.sessionStorage.clear());

describe('add, edit, remove, move', () => {
  it('add appends a trimmed note and refuses empty, the 11th, over-long and too many photos — leaving the queue as it was', () => {
    const first = add([], note('a', '  make it rain  '));
    expect(first).toMatchObject({ added: true });
    expect(first.notes).toEqual([note('a', 'make it rain')]);

    expect(add(first.notes, note('b', '   '))).toMatchObject({ added: false, reason: 'empty', notes: first.notes });
    // Photos alone are a note.
    expect(add(first.notes, note('p', '', { inboxPaths: ['u/x/inbox/1.webp'] })).added).toBe(true);

    const full = Array.from({ length: QUEUE_LIMITS.notes }, (_, i) => note(`n${i}`, `note ${i}`));
    const refused = add(full, note('x', 'one more'));
    expect(refused).toMatchObject({ added: false, reason: 'full' });
    expect(ids(refused.notes)).toEqual(ids(full));

    expect(add([], note('l', 'x'.repeat(QUEUE_LIMITS.chars + 1)))).toMatchObject({ added: false, reason: 'too_long' });
    // A note must still fit one message once the prefix goes in front of it.
    expect(add([], note('l', 'x'.repeat(QUEUE_LIMITS.chars)))).toMatchObject({ added: false, reason: 'too_long' });
    expect(add([], note('l', 'x'.repeat(QUEUE_NOTE_MAX_CHARS + 1)))).toMatchObject({ added: false, reason: 'too_long' });
    expect(add([], note('l', 'x'.repeat(QUEUE_NOTE_MAX_CHARS)))).toMatchObject({ added: true });
    const paths = Array.from({ length: QUEUE_LIMITS.inboxPaths + 1 }, (_, i) => `u/x/inbox/${i}.webp`);
    expect(add([], note('ph', 'look', { inboxPaths: paths }))).toMatchObject({ added: false, reason: 'too_many_photos' });
  });

  it('edit replaces the text; an empty or over-long edit changes nothing', () => {
    expect(edit(three, 'b', '  two, but louder ').map((n) => n.text)).toEqual(['one', 'two, but louder', 'three']);
    expect(edit(three, 'b', '   ')).toEqual(three);
    expect(edit(three, 'b', 'y'.repeat(QUEUE_LIMITS.chars + 1))).toEqual(three);
    expect(edit(three, 'b', 'y'.repeat(QUEUE_NOTE_MAX_CHARS + 1))).toEqual(three);
    expect(edit(three, 'b', 'y'.repeat(QUEUE_NOTE_MAX_CHARS))[1].text).toHaveLength(QUEUE_NOTE_MAX_CHARS);
    expect(edit(three, 'missing', 'x')).toEqual(three);
  });

  it('remove drops one note', () => {
    expect(ids(remove(three, 'b'))).toEqual(['a', 'c']);
    expect(ids(remove(three, 'zz'))).toEqual(['a', 'b', 'c']);
  });

  it('move steps one place and stops at either end; moveTo clamps', () => {
    expect(ids(move(three, 'c', -1))).toEqual(['a', 'c', 'b']);
    expect(ids(move(three, 'a', 1))).toEqual(['b', 'a', 'c']);
    expect(ids(move(three, 'a', -1))).toEqual(['a', 'b', 'c']);
    expect(ids(move(three, 'c', 1))).toEqual(['a', 'b', 'c']);
    expect(ids(moveTo(three, 'c', 0))).toEqual(['c', 'a', 'b']);
    expect(ids(moveTo(three, 'a', 99))).toEqual(['b', 'c', 'a']);
    expect(ids(moveTo(three, 'a', -5))).toEqual(['a', 'b', 'c']);
  });

  it('requeue puts drained notes back at the head in order, a direct message at the tail, never duplicating', () => {
    const back = [note('x', 'went out'), note('y', 'also out')];
    expect(ids(requeue(three, back, 'head'))).toEqual(['x', 'y', 'a', 'b', 'c']);
    expect(ids(requeue(three, back, 'tail'))).toEqual(['a', 'b', 'c', 'x', 'y']);
    expect(ids(requeue(three, [three[1]], 'head'))).toEqual(['a', 'b', 'c']);
    // Never capped: putting back never loses a note.
    const full = Array.from({ length: QUEUE_LIMITS.notes }, (_, i) => note(`n${i}`, `${i}`));
    expect(requeue(full, back, 'head')).toHaveLength(QUEUE_LIMITS.notes + 2);
  });
});

describe('batchesForDrain and the combined message (D1)', () => {
  it('notes with the same focus drain as ONE numbered message', () => {
    const batches = batchesForDrain(three);
    expect(batches).toHaveLength(1);
    expect(combinedText(batches[0])).toBe(`${QUEUE_PREFIX}\n1. one\n2. two\n3. three`);
    expect(combinedText([note('a', 'only this')])).toBe(`${QUEUE_PREFIX} only this`);
    // A drained message that came back through "Try again" is never prefixed twice.
    expect(combinedText([note('a', `${QUEUE_PREFIX} only this`)])).toBe(`${QUEUE_PREFIX} only this`);
  });

  it('groups by focus: a different page or selection starts a new message, in order', () => {
    const p2 = { pageId: 'pg_2', surface: 'page_editor' as const };
    const sel = { pageId: 'pg_2', lineIds: ['ln_2', 'ln_1'] };
    const notes = [
      note('a', 'general'),
      note('b', 'also general'),
      note('c', 'page two', { focus: p2 }),
      note('d', 'page two again', { focus: { pageId: 'pg_2', surface: 'board' } }),
      note('e', 'those balloons', { focus: sel }),
      note('f', 'same balloons', { focus: { pageId: 'pg_2', lineIds: ['ln_1', 'ln_2'] } }),
      note('g', 'general again')
    ];
    expect(batchesForDrain(notes).map(ids)).toEqual([['a', 'b'], ['c', 'd'], ['e', 'f'], ['g']]);
    // The surface alone is not a different focus; the line order is not either.
    expect(focusKey(p2)).toBe(focusKey({ pageId: 'pg_2' }));
    expect(focusKey(sel)).toBe(focusKey({ pageId: 'pg_2', lineIds: ['ln_1', 'ln_2'] }));
    expect(focusKey(undefined)).toBe('');
  });

  it('a drained message never passes the server cap: a full note and a full message both go as typed', () => {
    const full = note('a', 'x'.repeat(QUEUE_NOTE_MAX_CHARS));
    expect(drainRequest([full]).text).toBe(full.text);
    expect(drainRequest([full]).text.length).toBeLessThanOrEqual(QUEUE_LIMITS.chars);
    // A 60,000-character message sent straight from the composer that met BUSY comes back as a note (requeue is never
    // capped): it drains without the prefix rather than past the cap the server refuses.
    const message = note('b', 'y'.repeat(QUEUE_LIMITS.chars));
    expect(drainRequest([message]).text).toBe(message.text);
    expect(batchesForDrain([full, message]).map(ids)).toEqual([['a'], ['b']]);
    // A stored note is cut to the same bound.
    expect(sanitizeNote({ id: 'n', text: 'z'.repeat(QUEUE_LIMITS.chars), at: 1 })?.text).toHaveLength(QUEUE_NOTE_MAX_CHARS);
  });

  it(`two ordinary notes never join past the pasted-script threshold (${STEER_LIMITS.noteChars} characters): two messages, each under it`, () => {
    // The server saves a message longer than STEER_LIMITS.noteChars as the comic's source script (routes/comic.ts
    // LONG_MESSAGE_CHARS): one combined message of two 3,100-character notes would replace the script.
    expect(QUEUE_PASTE_CHARS).toBe(STEER_LIMITS.noteChars);
    const a = note('a', 'a'.repeat(3100));
    const b = note('b', 'b'.repeat(3100));
    const batches = batchesForDrain([a, b]);
    expect(batches.map(ids)).toEqual([['a'], ['b']]);
    for (const batch of batches) {
      const text = drainRequest(batch).text;
      expect(text.length).toBeLessThanOrEqual(STEER_LIMITS.noteChars);
      expect(text.startsWith(QUEUE_PREFIX)).toBe(true);
    }
    // Right at the threshold they still join: the server keeps a message of exactly STEER_LIMITS.noteChars as a message.
    const room = STEER_LIMITS.noteChars - combinedText([note('x', 'x'), note('y', 'y')]).length + 2;
    const left = note('l', 'l'.repeat(Math.floor(room / 2)));
    const right = note('r', 'r'.repeat(room - Math.floor(room / 2)));
    expect(combinedText([left, right])).toHaveLength(STEER_LIMITS.noteChars);
    expect(batchesForDrain([left, right]).map(ids)).toEqual([['l', 'r']]);
    expect(batchesForDrain([left, right, note('s', 's')]).map(ids)).toEqual([['l', 'r'], ['s']]);
  });

  it('one long pasted note drains as typed, without the queue prefix, so the saved source script is the creator’s own words', () => {
    const script = `INT. STATION - NIGHT\n${'x'.repeat(7000)}`;
    const text = combinedText([note('a', script)]);
    expect(text).toBe(script);
    expect(text.startsWith(QUEUE_PREFIX)).toBe(false);
    expect(drainRequest([note('a', script)]).text).toBe(script);
    // A note that fits under the threshold with its prefix keeps it.
    const short = 'y'.repeat(STEER_LIMITS.noteChars - QUEUE_PREFIX.length - 1);
    expect(combinedText([note('b', short)])).toBe(`${QUEUE_PREFIX} ${short}`);
    expect(combinedText([note('b', `${short}y`)])).toBe(`${short}y`);
  });

  it('splits where one message would pass the text or photo cap', () => {
    const big = 'x'.repeat(3100);
    expect(batchesForDrain([note('a', big), note('b', big), note('c', 'small')]).map(ids)).toEqual([['a'], ['b', 'c']]);
    const photos = (n: number, from: number) => Array.from({ length: n }, (_, i) => `u/x/inbox/${from + i}.webp`);
    const notes = [note('a', 'these', { inboxPaths: photos(8, 0) }), note('b', 'and these', { inboxPaths: photos(8, 8) })];
    expect(batchesForDrain(notes).map(ids)).toEqual([['a'], ['b']]);
  });

  it('drainRequest carries every photo in order, the quick-assigns aligned, and the shared focus', () => {
    const focus = { pageId: 'pg_1' };
    const req = drainRequest([
      note('a', 'this is Maya', { inboxPaths: ['i/1', 'i/2'], attachmentTargets: [{ kind: 'character', id: 'c_maya' }, null], focus }),
      note('b', 'and a place', { inboxPaths: ['i/3'], focus }),
      note('c', 'no photos', { focus })
    ]);
    expect(req).toEqual({
      text: `${QUEUE_PREFIX}\n1. this is Maya\n2. and a place\n3. no photos`,
      inboxPaths: ['i/1', 'i/2', 'i/3'],
      attachmentTargets: [{ kind: 'character', id: 'c_maya' }, null, null],
      focus
    });
    expect(drainRequest([note('a', 'plain')])).toEqual({ text: `${QUEUE_PREFIX} plain` });
  });
});

describe('holdReason', () => {
  const question = reply([{ type: 'options', id: 'card_q', question: 'Which cover?', choices: [{ id: 'c1', label: 'Moody' }] }]);

  it('holds for an unanswered options card on the last reply, and lets go once it is answered', () => {
    expect(openQuestion(withConversation([question]))).toBe(true);
    expect(holdReason({ doc: withConversation([question]) })).toBe('question');
    const answered = reply([{ type: 'options', id: 'card_q', question: 'Which cover?', choices: [{ id: 'c1', label: 'Moody' }], answered: ['c1'] }]);
    expect(holdReason({ doc: withConversation([answered]) })).toBeNull();
    // Only the LAST reply counts: an older unanswered card does not hold the queue.
    expect(holdReason({ doc: withConversation([question, { id: 'u2', role: 'user', text: 'something else', at: 3 }, reply([])]) })).toBeNull();
  });

  it('holds for a conflict card with an item not yet resolved', () => {
    const item = { id: 'i1', where: { pageId: 'pg_1' }, label: 'page 1 · panel 1', mine: 'a', theirs: 'b', proposed: [] };
    const conflict = reply([{ type: 'conflict', id: 'cf', items: [item] }] as unknown as Msg['cards']);
    expect(holdReason({ doc: withConversation([conflict]) })).toBe('question');
    const resolved = reply([{ type: 'conflict', id: 'cf', items: [{ ...item, resolved: 'mine' }] }] as unknown as Msg['cards']);
    expect(holdReason({ doc: withConversation([resolved]) })).toBeNull();
  });

  it('a question put off with "Not now", passed by something they did, or answered by finished work holds nothing', () => {
    for (const how of ['not_now', 'acted'] as const) expect(holdReason({ doc: withConversation([{ ...question, closedAsks: { card_q: { how, at: 9 } } }]) })).toBeNull();
    const drawn: Msg = { ...reply([]), id: 'm_done', at: question.at + 5, runAt: question.at - 1, text: '8 pages drawn.', nextSteps: [{ label: 'Read it', client: { type: 'open_reader' }, usd: 0 }] };
    expect(holdReason({ doc: withConversation([question, drawn]) })).toBeNull();
  });

  // Settled cards (PROGRAM3 SETTLE-UI; settle.md §5.10): the rule is shared/comic/settle.ts isOpenQuestion. Before it,
  // a question the creator had moved past kept holding the queue whenever no newer reply came (a director turn that
  // ended without one, a refused turn): every note waited behind "Answer the question above first".
  it('a passed card does not hold the queue: the creator moved past it (committed, or this tab sending)', () => {
    const passed = withConversation([question, { id: 'u2', role: 'user', text: 'Make it rain instead', at: 3 }]);
    expect(openQuestion(passed)).toBe(false);
    expect(holdReason({ doc: passed })).toBeNull();
    // This tab's message on its way passes the question too — unless it is that question's own answer (then it is
    // answered, not open, either way).
    const open = withConversation([question]);
    expect(openQuestion(open, { text: 'something else', status: 'sending' })).toBe(false);
    expect(holdReason({ doc: open, pending: { text: 'something else', status: 'sending' } })).toBeNull();
    expect(holdReason({ doc: open, pending: { text: 'Moody', status: 'sending', card: { id: 'card_q', choiceIds: ['c1'] } } })).toBeNull();
    // A message that failed before the server took it passed nothing: the question still holds.
    expect(openQuestion(open, { text: 'something else', status: 'failed' })).toBe(true);
    // A conflict the creator moved past with an item unresolved: their edit stands ("Left as yours"), nothing holds.
    const item = { id: 'i1', where: { pageId: 'pg_1', label: 'page 1 · panel 1' }, mine: 'a', theirs: 'b', proposed: [] };
    const conflict = reply([{ type: 'conflict', id: 'cf', items: [item] }] as unknown as Msg['cards']);
    expect(holdReason({ doc: withConversation([conflict, { id: 'u3', role: 'user', text: 'never mind', at: 3 }]) })).toBeNull();
  });

  it('holds for an open spend gate', () => {
    const gate = { id: 'g1', action: { type: 'render_cover' }, title: 'Draw the cover', summary: '', estimateUsd: 0.07, imageCount: 1, model: 'm', createdAt: 1, status: 'open', reason: 'policy' };
    expect(holdReason({ doc: makeSampleDoc({ gate } as unknown as Partial<ComicDoc>) })).toBe('gate');
    expect(holdReason({ doc: makeSampleDoc({ gate: { ...gate, status: 'approved' } } as unknown as Partial<ComicDoc>) })).toBeNull();
  });

  it('holds after Stop and after a reload, before anything else', () => {
    expect(holdReason({ doc: withConversation([question]), held: 'stopped' })).toBe('stopped');
    expect(holdReason({ doc: withConversation([]), held: 'restored', planning: true })).toBe('restored');
    expect(holdReason({ doc: withConversation([]), held: 'stopped', failed: true })).toBe('stopped');
  });

  it('holds while the last message failed before the server took it — next after Stop and a reload', () => {
    expect(holdReason({ doc: withConversation([]), failed: true })).toBe('failed');
    expect(holdReason({ doc: withConversation([question]), failed: true, planning: true, held: 'elsewhere' })).toBe('failed');
    expect(holdReason({ doc: withConversation([]), failed: false })).toBeNull();
  });

  it('holds while plan_pages has the turn lock, and after BUSY from another tab', () => {
    expect(holdReason({ doc: withConversation([]), planning: true })).toBe('plan_pages');
    expect(holdReason({ doc: withConversation([]), held: 'elsewhere' })).toBe('elsewhere');
    expect(holdReason({ doc: withConversation([]) })).toBeNull();
    expect(holdReason({ doc: null })).toBeNull();
  });

  it('every hold has visible words, and the one tap out of it', () => {
    expect(holdLine(null, 2).text).toMatch(/finishes this step/);
    expect(holdLine('question', 2)).toEqual({ text: 'Answer the question above first, or', action: 'send_anyway' });
    // One string for an open spend gate and an unanswered question (plan §3 A1).
    expect(holdLine('gate', 1)).toEqual({ text: 'Answer the question above first, or', action: 'send_anyway' });
    expect(holdLine('failed', 2)).toEqual({ text: 'Your last message didn’t go. Try again or dismiss it first, or', action: 'send_anyway' });
    expect(holdLine('stopped', 2)).toEqual({ text: 'Stopped. 2 notes are waiting.', action: 'send', clear: true });
    expect(holdLine('restored', 1)).toMatchObject({ text: '1 note was waiting.', action: 'send', clear: true });
    expect(holdLine('elsewhere', 1).text).toMatch(/another tab/);
    expect(holdLine('elsewhere', 1, { retriesLeft: false })).toMatchObject({ text: 'Still busy in another tab or on another device.', action: 'retry' });
    expect(holdLine('plan_pages', 3).text).toMatch(/Planning the pages/);
    // Offline: the words say when they go; nothing to tap (it goes by itself once the device is back).
    expect(holdLine('offline', 2)).toEqual({ text: 'You’re offline. These go when you’re back online.' });
  });

  it('holds while the device is offline (ag-queue): after Stop and a reload, before everything else', () => {
    expect(holdReason({ doc: withConversation([]), offline: true })).toBe('offline');
    // Nothing can go offline, so it outranks a failed message, a plan, BUSY, a gate and a question.
    expect(holdReason({ doc: withConversation([question]), offline: true, failed: true, planning: true, held: 'elsewhere' })).toBe('offline');
    // Stop and a reload still need the person's tap, whatever the network says.
    expect(holdReason({ doc: withConversation([]), offline: true, held: 'stopped' })).toBe('stopped');
    expect(holdReason({ doc: withConversation([]), offline: true, held: 'restored' })).toBe('restored');
    expect(holdReason({ doc: withConversation([]), offline: false })).toBeNull();
  });
});

describe('a message typed on a free turn while offline (asTyped, ag-queue)', () => {
  it('drains by itself and exactly as typed: never under the queue prefix, never joined with notes', () => {
    const typed = note('t', 'draw the rooftop', { asTyped: true });
    expect(combinedText([typed])).toBe('draw the rooftop');
    expect(drainRequest([typed]).text).toBe('draw the rooftop');
    // Notes written after it (online they would have waited behind it) still join each other, but never it.
    const batches = batchesForDrain([typed, note('a', 'one'), note('b', 'two')]);
    expect(batches.map(ids)).toEqual([['t'], ['a', 'b']]);
    expect(combinedText(batches[1])).toBe(`${QUEUE_PREFIX}\n1. one\n2. two`);
    // Moved behind another note, it still goes by itself.
    expect(batchesForDrain([note('a', 'one'), typed, note('b', 'two')]).map(ids)).toEqual([['a'], ['t'], ['b']]);
  });

  it('survives a reload (sessionStorage) and is never invented from junk', () => {
    writeStoredQueue('proj_1', [note('t', 'draw it', { asTyped: true })]);
    expect(readStoredQueue('proj_1')).toEqual([note('t', 'draw it', { asTyped: true })]);
    expect(sanitizeNote({ id: 'x', text: 'y', asTyped: 'yes' })).toEqual({ id: 'x', text: 'y', at: 0 });
  });
});

describe('sendNowAction: the one rule for Send now’s words and what it does (ag-queue)', () => {
  const ctx = (over: Partial<SendNowContext> = {}): SendNowContext => ({ offline: false, locked: true, busy: true, steer: true, ...over });
  const text = note('n', 'make it rain');

  it('adds to the running step only for a text note short enough for a step, with steering on and the device online', () => {
    expect(sendNowAction(text, ctx())).toBe('steer');
    expect(sendNowAction(note('n', 'x'.repeat(STEER_LIMITS.noteChars)), ctx())).toBe('steer');
    // Too long for a step: it goes first, as its own message, when the step ends (the Director is never stopped).
    expect(sendNowAction(note('n', 'x'.repeat(STEER_LIMITS.noteChars + 1)), ctx())).toBe('next');
    // A steer carries text only.
    expect(sendNowAction(note('n', 'a cat', { inboxPaths: ['i/1'] }), ctx())).toBe('stop_then_send');
    expect(sendNowAction(text, ctx({ steer: false }))).toBe('stop_then_send');
  });

  it('offline it only goes first, whatever else is true; a free turn sends; a plan run waits for the plan', () => {
    expect(sendNowAction(text, ctx({ offline: true }))).toBe('wait_online');
    expect(sendNowAction(text, ctx({ offline: true, locked: false, busy: false }))).toBe('wait_online');
    expect(sendNowAction(text, ctx({ locked: false, busy: false }))).toBe('send');
    expect(sendNowAction(text, ctx({ busy: false }))).toBe('after_plan');
  });
});

describe('labels and outcomes', () => {
  it('names what a note is about like the focus chip', () => {
    const doc = makeSampleDoc();
    expect(noteFocusLabel(doc, { pageId: 'pg_2', lineIds: ['a', 'b'] })).toBe('Page 2 · 2 balloons');
    expect(noteFocusLabel(doc, { pageId: 'pg_1', panelN: 3 })).toBe('Page 1 · panel 3');
    expect(noteFocusLabel(doc, { pageId: 'pg_gone' })).toBe('A page that was removed');
    expect(noteFocusLabel(doc, undefined)).toBeNull();
  });

  it('reads a void send() as sent', () => {
    expect(sendOutcomeOf(undefined)).toBe('sent');
    expect(sendOutcomeOf('queued')).toBe('queued');
    expect(sendOutcomeOf('refused')).toBe('refused');
  });
});

describe('saved per project in sessionStorage', () => {
  it('round-trips the queue and forgets it once empty', () => {
    const notes = [note('a', 'one', { focus: { pageId: 'pg_1', lineIds: ['ln_1'] } }), note('b', 'two', { inboxPaths: ['i/1'], attachmentTargets: [{ kind: 'style' }] })];
    writeStoredQueue('proj_1', notes);
    expect(readStoredQueue('proj_1')).toEqual(notes);
    expect(readStoredQueue('proj_2')).toEqual([]);
    writeStoredQueue('proj_1', []);
    expect(window.sessionStorage.getItem(QUEUE_STORAGE_PREFIX + 'proj_1')).toBeNull();
  });

  it('drops anything malformed, keeps at most 10, and never throws on junk', () => {
    window.sessionStorage.setItem(QUEUE_STORAGE_PREFIX + 'p', 'not json');
    expect(readStoredQueue('p')).toEqual([]);
    const junk = [null, 7, { id: 'x' }, { id: '', text: 'no id' }, { id: 'ok', text: ' fine ', inboxPaths: [1, 'i/2'], focus: { pageId: 5, lineIds: ['l'] } }];
    window.sessionStorage.setItem(QUEUE_STORAGE_PREFIX + 'p', JSON.stringify({ v: 1, notes: junk }));
    expect(readStoredQueue('p')).toEqual([{ id: 'ok', text: 'fine', inboxPaths: ['i/2'], focus: { lineIds: ['l'] }, at: 0 }]);
    const many = Array.from({ length: 14 }, (_, i) => note(`n${i}`, `n${i}`));
    window.sessionStorage.setItem(QUEUE_STORAGE_PREFIX + 'p', JSON.stringify({ v: 1, notes: many }));
    expect(readStoredQueue('p')).toHaveLength(QUEUE_LIMITS.notes);
    window.sessionStorage.setItem(QUEUE_STORAGE_PREFIX + 'p', JSON.stringify({ v: 2, notes: many }));
    expect(readStoredQueue('p')).toEqual([]);
    expect(sanitizeNote({ id: 'q', text: 'x', attachmentTargets: [{ kind: 'new_character', name: 'Rex', castKind: 'dragon' }], inboxPaths: ['i/1'] })).toEqual({
      id: 'q',
      text: 'x',
      inboxPaths: ['i/1'],
      attachmentTargets: [{ kind: 'new_character', name: 'Rex' }],
      at: 0
    });
  });

  it('keeps every photo and its assignment on held notes from the old twelve-image limit', () => {
    const paths = Array.from({ length:12 }, (_,i) => 'i/' + i);
    const targets = paths.map((_,i) => ({ kind:'character', id:'c' + i }));
    const notes = Array.from({length:10}, (_,i) => ({id:'old' + i, text:'Review these', inboxPaths:paths, attachmentTargets:targets, at:0}));
    window.sessionStorage.setItem(QUEUE_STORAGE_PREFIX + 'p', JSON.stringify({ v:1, notes }));
    const restored = readStoredQueue('p');
    expect(restored).toHaveLength(20);
    expect(restored[0].inboxPaths).toEqual(paths.slice(0,10));
    expect(restored[1].inboxPaths).toEqual(paths.slice(10));
    expect(restored[1].attachmentTargets).toEqual(targets.slice(10));
    writeStoredQueue('p', restored);
    expect(readStoredQueue('p')).toEqual(restored);
  });

  it('a blocked storage never breaks the queue', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'sessionStorage');
    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError');
      }
    });
    try {
      expect(() => writeStoredQueue('p', three)).not.toThrow();
      expect(readStoredQueue('p')).toEqual([]);
    } finally {
      if (original) Object.defineProperty(window, 'sessionStorage', original);
    }
  });
});
