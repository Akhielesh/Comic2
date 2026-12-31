// What a page check's stored lines mean (shared/comic/reviewNotes.ts): a line that says the drawing was not read is no
// finding, and only the safety system's own notes cannot be set aside.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, type ComicDoc, type Page } from './doc';
import { panelCheckMissedLine, panelCheckPendingLine } from './panelFix';
import { checkReadNothing, isUnreadLine, savedReviewNotes, UNREAD_CHECK } from './reviewNotes';

const notesOf = (issues: string[]) => {
  const page: Page = {
    id: 'pg_1',
    n: 1,
    summary: 'A pond',
    layout: 'Row 1: two panels.',
    panels: [{ id: 'pn_1', n: 1, size: 'medium', shot: 'wide', action: 'A frog leaps', castIds: [], lines: [] }],
    render: { status: 'ready', asset: { path: 'u/p/a.webp', source: 'generated', at: 1 }, history: [], qc: { score: 0.8, issues, checkedAt: 1 } },
    balloons: []
  };
  const doc: ComicDoc = { ...createEmptyDoc('d1', 'Pond Days', 0), pages: [page] };
  return savedReviewNotes(doc, page);
};

describe('lines that say nothing was read', () => {
  it('a whole page’s, and one panel’s until its check has run', () => {
    for (const line of [`${UNREAD_CHECK} — balloons were placed from the layout; review them.`, panelCheckMissedLine(2), panelCheckPendingLine(12)]) {
      expect(isUnreadLine(line)).toBe(true);
      expect(checkReadNothing({ issues: ['Panel 1: The lamp is missing.', line] })).toBe(true);
    }
    expect(isUnreadLine('Panel 2 was redrawn with the wrong hat.')).toBe(false);
    expect(isUnreadLine(undefined)).toBe(false);
  });
});

describe('notes a person cannot set aside', () => {
  it('are the safety system’s own, never one about a thing in the picture that blocks another', () => {
    const plain = ["Panel 1: Maya's face is blocked by the balloon.", 'Panel 1: The door is blocked by a cart.'];
    expect(notesOf(plain).map((n) => [n.text, n.readOnly])).toEqual(plain.map((text) => [text, false]));
    const held = ['Panel 1: blocked by the safety filter.', 'Panel 1: Image blocked by content policy.', 'Panel 1: blocked by our provider.', 'Panel 1: blocked by moderation.'];
    expect(notesOf(held).every((n) => n.readOnly)).toBe(true);
  });
});
