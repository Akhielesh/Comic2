// PUB-4: the Extras on the board. Each "Behind the pages" clip draws its own part of the notes (part 2 shows notes five
// and six, never the first four again), and an Extras clip does something when tapped or opened from its menu: it opens
// the Share sheet on the Extras row, where the Extras are changed.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { extrasDoc } from '../../../shared/comic/release/__fixtures__/extrasDoc';
import { bookClips } from './bookModel';
import { clipMenuItems } from './ClipMenu';
import { TimelineClip } from './TimelineClip';
import { OPEN_SHARE_EVENT, openShareSheet, shareSectionOf } from '../share/openShare';

afterEach(cleanup);

/** Six notes, one per page: "Behind the pages" spans two plates (four notes a plate). */
const notedDoc = () => {
  const doc = extrasDoc();
  doc.pages = doc.pages.map((p) => ({ ...p, readerNote: `Note for page ${p.n}: how it was drawn.` }));
  return doc;
};

const opts = { redrawUsd: 0.06, coverUsd: 0.08, canMoveLeft: false, canMoveRight: false, canAddPage: true, pageCount: 6 };

describe('the Extras clips on the board', () => {
  it('each "Behind the pages" clip carries its part and draws its own notes', () => {
    const doc = notedDoc();
    const notes = bookClips(doc).filter((c) => c.kind === 'extras_note');
    expect(notes.map((c) => [c.label, c.part ?? 0])).toEqual([
      ['Behind the pages (1 of 2)', 0],
      ['Behind the pages (2 of 2)', 1]
    ]);
    const draw = (i: number) =>
      render(
        <TimelineClip clip={notes[i]} doc={doc} urlFor={() => undefined} compact={false} selected={false} tabIndex={0} animate={false} onActivate={() => undefined} onMenu={() => undefined} onKeyDown={() => undefined} onFocus={() => undefined} />
      ).container.textContent ?? '';
    const second = draw(1);
    expect(second).toContain('Note for page 5');
    expect(second).toContain('Note for page 6');
    expect(second).not.toContain('Note for page 1');
    cleanup();
    const first = draw(0);
    expect(first).toContain('Note for page 1');
    expect(first).not.toContain('Note for page 5');
  });

  it('an Extras clip offers one thing, "Change the Extras", which opens the Share sheet on the Extras row', () => {
    const doc = notedDoc();
    for (const clip of bookClips(doc).filter((c) => c.kind.startsWith('extras_'))) {
      expect(clipMenuItems(clip, opts).map((i) => [i.action, i.label, i.meta])).toEqual([['extras', 'Change the Extras', 'Free']]);
    }
    const heard = vi.fn((e: Event) => shareSectionOf(e));
    window.addEventListener(OPEN_SHARE_EVENT, heard);
    openShareSheet('extras');
    openShareSheet();
    window.removeEventListener(OPEN_SHARE_EVENT, heard);
    expect(heard.mock.results.map((r) => r.value)).toEqual(['extras', undefined]);
  });
});
