// How a message and an action carry the per-message hint (docs/features/simple-creation.md § The hint): dictated words
// marked as spoken (StudioComposer saidAloud / sendArgs), every action but a patch carrying the sender's screen
// (useStudio withActionHint), and a Simple start's first message marked start: simple (KID-4). A hint source that throws
// sends nothing rather than breaking the send. Typing help's count (KID-5) rides on the hint as `fixed`.
import { describe, expect, it } from 'vitest';
import { HINT_FIXED_MAX, normalizeStudioHint, type StreamRequest, type StudioHint } from '../../../shared/comic/events';
import { saidAloud, sendArgs } from '../conversation/StudioComposer';
import { hintFrom, withActionHint } from '../useStudio';

const HINT: StudioHint = { surface: 'phone', input: 'touch', viewing: 'chat' };

describe('dictated words (StudioComposer)', () => {
  it('a message sent exactly as the last take left the box came in by voice; an edit after it makes it typed', () => {
    expect(saidAloud('make it rain', 'make it rain')).toBe(true);
    expect(saidAloud('  make it rain ', 'make it rain')).toBe(true);
    expect(saidAloud('make it rain harder', 'make it rain')).toBe(false);
    expect(saidAloud('make it rain', null)).toBe(false);
    expect(saidAloud('', '')).toBe(false);
  });

  it('sendArgs marks spoken words, and keeps the legacy array form for plain typed words', () => {
    expect(sendArgs({ text: 'hi', attachments: [] }, [], false)).toEqual(['hi', []]);
    expect(sendArgs({ text: 'hi', attachments: [] }, [], false, undefined, 'voice')).toEqual(['hi', { attachments: [], input: 'voice' }]);
    expect(sendArgs({ text: 'hi', attachments: [] }, ['p'], true, undefined, 'voice')).toEqual([
      'hi',
      { attachments: [], inboxPaths: ['p'], focus: 'selection', input: 'voice' }
    ]);
  });
});

describe('actions carry the hint (useStudio withActionHint)', () => {
  const action = (type: string): StreamRequest => ({ kind: 'action', action: { type } as never });

  it('an action gets the sender’s hint', () => {
    expect(withActionHint(action('render_cover'), { hint: () => HINT })).toEqual({ ...action('render_cover'), hint: HINT });
  });

  it('a patch, a request that already has one, a message, or no source: unchanged', () => {
    const patch = action('patch');
    expect(withActionHint(patch, { hint: () => HINT })).toBe(patch);
    const own: StreamRequest = { kind: 'action', action: { type: 'render_cover' } as never, hint: { ...HINT, surface: 'desktop' } };
    expect(withActionHint(own, { hint: () => HINT })).toBe(own);
    const message: StreamRequest = { kind: 'message', text: 'hi' };
    expect(withActionHint(message, { hint: () => HINT })).toBe(message);
    const plain = action('render_cover');
    expect(withActionHint(plain, {})).toBe(plain);
  });

  it('a hint source that throws sends no hint (a hint only shapes words; the action still goes)', () => {
    const plain = action('render_cover');
    expect(
      withActionHint(plain, {
        hint: () => {
          throw new Error('layout not ready');
        }
      })
    ).toBe(plain);
  });
});

describe('a Simple start’s first message (KID-4, useStudio hintFrom)', () => {
  it('carries start: simple on the sender’s hint', () => {
    expect(hintFrom({ hint: () => HINT }, undefined, 'simple')).toEqual({ ...HINT, start: 'simple' });
    expect(hintFrom({ hint: () => HINT })).toEqual(HINT);
  });

  it('always carries one, even with no hint source or a source that throws (the plain chat hint)', () => {
    expect(hintFrom({}, undefined, 'simple')).toEqual({ surface: 'desktop', input: 'mouse', viewing: 'chat', start: 'simple' });
    expect(hintFrom({}, 'voice', 'simple')).toEqual({ surface: 'desktop', input: 'voice', viewing: 'chat', start: 'simple' });
    expect(
      hintFrom(
        {
          hint: () => {
            throw new Error('layout not ready');
          }
        },
        undefined,
        'simple'
      )
    ).toEqual({ surface: 'desktop', input: 'mouse', viewing: 'chat', start: 'simple' });
    expect(hintFrom({})).toBeUndefined();
  });
});

describe('typing help’s count (KID-5, hint.fixed)', () => {
  it('sendArgs carries how many words typing help fixed, and only a positive count', () => {
    expect(sendArgs({ text: 'hi', attachments: [] }, [], false, undefined, undefined, 3)).toEqual(['hi', { attachments: [], fixed: 3 }]);
    expect(sendArgs({ text: 'hi', attachments: [] }, [], false, undefined, undefined, 0)).toEqual(['hi', []]);
    expect(sendArgs({ text: 'hi', attachments: [] }, [], false, undefined, 'voice', 2)).toEqual(['hi', { attachments: [], input: 'voice', fixed: 2 }]);
  });

  it('rides on the sender’s hint, capped at HINT_FIXED_MAX; never makes a hint on its own', () => {
    expect(hintFrom({ hint: () => HINT }, undefined, undefined, 3)).toEqual({ ...HINT, fixed: 3 });
    expect(hintFrom({ hint: () => HINT }, undefined, undefined, 0)).toEqual(HINT);
    expect(hintFrom({ hint: () => HINT }, undefined, undefined, 9999)).toEqual({ ...HINT, fixed: HINT_FIXED_MAX });
    expect(hintFrom({ hint: () => HINT }, undefined, undefined, Number.NaN)).toEqual(HINT);
    expect(hintFrom({}, undefined, undefined, 3)).toBeUndefined();
    expect(hintFrom({}, undefined, 'simple', 2)).toEqual({ surface: 'desktop', input: 'mouse', viewing: 'chat', start: 'simple', fixed: 2 });
    // What the server keeps of it is the same count (normalizeStudioHint).
    expect(normalizeStudioHint({ ...HINT, fixed: 3 })?.fixed).toBe(3);
  });
});
