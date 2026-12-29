// The panel picked in the page editor is one panel, not a place on the page: every tool that reads it (Where, the marked
// area, the Layout tools, the outline) follows it when panels move, and lets go of it when it is gone.
import React, { useState } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import type { ComicDoc } from '../../../shared/comic/doc';
import { applyOps, type DocOp } from '../../../shared/comic/ops';
import { planPlaced, type PlacedEdit } from '../../../shared/comic/structure/edit';
import { structureOptionsFor } from '../conversation/cards/structure/edits';
import type { EditorArea } from './EditorAreas';
import { PageEditor } from './PageEditor';
import { SAMPLE_NOW, makeSampleDoc, makeStudio } from './__fixtures__/sampleDoc';

vi.mock('../../usage/useUsageAllowance', () => ({ useUsageAllowance: () => null }));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-picked' } }) }));

const caps = { ...DEFAULT_CAPS, composedPages: true };
let doc: ComicDoc;
/** Somebody else's edit (the Director, another tab) landing in the comic. */
let elsewhere: (edit: PlacedEdit) => void;
const spend = vi.fn(async () => ({ ok: true, gated: false }));

const open = (start: ComicDoc, pageId: string, area: EditorArea) => {
  const Host: React.FC = () => {
    const [now, setNow] = useState(start);
    doc = now;
    const patch = async (ops: DocOp[]) => setNow((d) => applyOps(d, ops));
    elsewhere = (edit) => {
      const plan = planPlaced(now, [edit], structureOptionsFor(now, caps));
      if (plan.ok === false) throw new Error(plan.reason);
      act(() => setNow((d) => applyOps(d, plan.ops)));
    };
    return <PageEditor studio={makeStudio(now, { focusedPageId: pageId, caps, patch: patch as never, act: spend as never })} doc={now} pageId={pageId} initialArea={area} />;
  };
  render(<Host />);
};
const ids = (pageId: string) => doc.pages.find((p) => p.id === pageId)!.panels.map((p) => p.id);
const where = () => screen.getByLabelText('Panel to change') as HTMLSelectElement;
const type = (words: string) => fireEvent.change(screen.getByLabelText('What should change?'), { target: { value: words } });

// The editor opens its Layout panel on demand: fetched first, so a busy machine is not a failure.
beforeAll(async () => {
  await import('../layout/LayoutPanel');
}, 60_000);
beforeEach(() => {
  spend.mockClear();
  vi.spyOn(Date, 'now').mockReturnValue(SAMPLE_NOW);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the panel picked in the page editor', () => {
  it('Later twice moves the same panel two places on a page not drawn yet', async () => {
    open(
      makeSampleDoc((d) => {
        const page = d.pages.find((p) => p.id === 'pg_2')!;
        page.panels = [1, 2, 3, 4].map((n) => ({ ...page.panels[0], id: `P${n}`, n, lines: [] }));
      }),
      'pg_2',
      'layout'
    );
    fireEvent.click((await screen.findAllByRole('radio', { name: 'Panel 1' }))[0]);
    const later = () => fireEvent.click(within(screen.getAllByRole('group', { name: 'Place' })[0]).getByRole('button', { name: 'Later' }));
    later();
    later();
    expect(ids('pg_2')).toEqual(['P2', 'P3', 'P1', 'P4']);
    expect(screen.getAllByRole('radio', { name: 'Panel 3' })[0]).toBeChecked();
  });

  it('an edit typed for a panel goes to that panel after the Director moves it', () => {
    open(makeSampleDoc(), 'pg_1', 'pictures');
    const [first] = ids('pg_1');
    fireEvent.change(where(), { target: { value: '1' } });
    expect(where()).toHaveValue('1');
    elsewhere({ do: 'move_panel', pageId: 'pg_1', panelId: first, toPageId: 'pg_1', to: 2 });
    expect(ids('pg_1')[1]).toBe(first);
    expect(where()).toHaveValue('2');
  });

  it('when that panel is gone nothing is picked, and words typed for it say they now change the whole page', () => {
    open(makeSampleDoc(), 'pg_1', 'pictures');
    const [first, second] = ids('pg_1');
    fireEvent.change(where(), { target: { value: '1' } });
    type('Give Arjun his beard');
    elsewhere({ do: 'remove_panel', pageId: 'pg_1', panelId: first, lines: 'move' });
    expect(ids('pg_1')).toContain(second);
    expect(ids('pg_1')).not.toContain(first);
    expect(where()).toHaveValue('');
    expect(screen.getByText('The panel you picked is no longer on this page. Your edit is now for the whole page.')).toBeInTheDocument();
    expect(screen.getByLabelText('What should change?')).toHaveValue('Give Arjun his beard');
    expect(spend).not.toHaveBeenCalled();
  });
});
