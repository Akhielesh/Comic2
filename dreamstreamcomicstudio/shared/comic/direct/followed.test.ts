// What a directed redraw followed (owner decision 15): yes, close or missed per checkable pick, from the page check's
// reading of the redrawn panel. Synthetic data only.

import { describe, expect, it } from 'vitest';
import type { ComicDoc, Panel } from '../doc';
import { FOLLOWED_MAX, faceOfExpression, followedItemsOf, followedLine, followedOf } from './followed';

const doc = { cast: [{ id: 'c_maya', name: 'Maya' }, { id: 'c_leo', name: 'Leo' }] } as unknown as Pick<ComicDoc, 'cast'>;
const panel = (direction?: Panel['direction']): Pick<Panel, 'direction' | 'shot'> => ({ shot: 'close_up', ...(direction ? { direction } : {}) });

describe('followedOf', () => {
  it('a shot: the same rung is yes, one rung away is close, further is missed; unread framing is never claimed', () => {
    expect(followedOf(doc, panel(), ['shot:close_up'], { shot: 'close_up', acting: [] })).toEqual([{ pick: 'shot:close_up', words: 'close-up', result: 'yes' }]);
    expect(followedOf(doc, panel(), ['shot:close_up'], { shot: 'medium', acting: [] })[0].result).toBe('close');
    expect(followedOf(doc, panel(), ['shot:close_up'], { shot: 'wide', acting: [] })[0].result).toBe('missed');
    expect(followedOf(doc, panel(), ['shot:pov'], { shot: 'close_up', acting: [] })[0].result).toBe('missed');
    expect(followedOf(doc, panel(), ['shot:close_up'], { acting: [] })).toEqual([]);
  });

  it('a face: through the expression words; the same family is close; another face is missed', () => {
    const dir = { by: 'user' as const, cast: { c_maya: { expression: 'happy, smiling' } } } as unknown as Panel['direction'];
    const read = (expression: string) => followedOf(doc, panel(dir), ['face:happy'], { acting: [{ castId: 'c_maya', expression }] });
    expect(read('grinning, cheerful')).toEqual([{ pick: 'face:happy', words: 'Maya happy', result: 'yes' }]);
    expect(read('laughing')[0].result).toBe('close');
    expect(read('furious scowl')[0].result).toBe('missed');
    // Nobody read: nothing claimed.
    expect(followedOf(doc, panel(dir), ['face:happy'], { acting: [] })).toEqual([]);
  });

  it('where someone stands: the same side, the centre against a side (close), the other side (missed)', () => {
    const dir = { by: 'user' as const, cast: { c_maya: { pos: 'left', depth: 'fg' } } } as unknown as Panel['direction'];
    const at = (side: 'left' | 'center' | 'right') => followedOf(doc, panel(dir), ['where:left-fg'], { acting: [{ castId: 'c_maya', side }] })[0];
    expect(at('left')).toEqual({ pick: 'where:left-fg', words: 'Maya on the left', result: 'yes' });
    expect(at('center').result).toBe('close');
    expect(at('right').result).toBe('missed');
  });

  it('a gaze at us reads the facing; picks the check cannot see are never listed', () => {
    const dir = { by: 'user' as const, cast: { c_leo: { gaze: 'at the reader' } } } as unknown as Panel['direction'];
    expect(followedOf(doc, panel(dir), ['gaze:us', 'angle:low', 'mood:night', 'lens:wide', 'pose:run'], { acting: [{ castId: 'c_leo', facing: 'camera' }] })).toEqual([
      { pick: 'gaze:us', words: 'Leo looking at us', result: 'yes' }
    ]);
  });

  it('faces read through their words; unknown words read as none', () => {
    expect(faceOfExpression('tearful sob')).toBe('crying');
    expect(faceOfExpression('wide-eyed shock')).toBe('surprised');
    expect(faceOfExpression('neutral')).toBeUndefined();
  });
});

describe('the Change card line', () => {
  it('in symbols and in words; stored data is kept only when well-formed', () => {
    const items = followedItemsOf({
      followed: [
        { pick: 'shot:close_up', words: 'close-up', result: 'yes' },
        { pick: 'where:left-fg', words: 'Maya on the left', result: 'yes' },
        { pick: 'face:happy', words: 'Maya happy', result: 'close' },
        { pick: 'nope', words: 'x', result: 'yes' },
        { pick: 'face:sad', words: 'Leo sad', result: 'maybe' }
      ] as never
    });
    expect(items).toHaveLength(3);
    expect(followedLine(items)).toEqual({
      text: 'close-up ✓ · Maya on the left ✓ · Maya happy ~ close',
      spoken: 'Followed: close-up, yes; Maya on the left, yes; Maya happy, close.'
    });
    expect(followedLine([])).toBeNull();
    expect(followedItemsOf(undefined)).toEqual([]);
    expect(followedItemsOf({ followed: Array.from({ length: 20 }, () => ({ pick: 'shot:wide', words: 'wide', result: 'yes' })) as never })).toHaveLength(FOLLOWED_MAX);
  });
});
