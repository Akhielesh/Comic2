// The strip with the Pages tab's tools in its row (a desktop, board beside the chat): one next step, said once. A plan of
// work, a question or the Director planning leads to where it is answered, and no draw button stands over it.
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import type { ComicDoc, WorkPlan } from '../../../shared/comic/doc';
import { ACCENT_FILL } from '../../chat/studioDesign';
import { PagesTab } from '../board/PagesTab';
import { SAMPLE_NOW, makeSampleDoc, makeStudio } from '../board/__fixtures__/sampleDoc';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { StageStrip } from './StageStrip';

vi.mock('../../usage/useUsageAllowance', () => ({ useUsageAllowance: () => null }));

const onGo = vi.fn();
const Screen: React.FC<{ doc: ComicDoc }> = ({ doc }) => {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const studio = makeStudio(doc, { caps: { ...DEFAULT_CAPS, byok: true } });
  return (
    <FormFactorProvider value={formFactorFor({ w: 1440, h: 900 })}>
      <StageStrip doc={doc} onGo={onGo} toolsRef={setHost} />
      <PagesTab studio={studio} doc={doc} toolsHost={host} />
    </FormFactorProvider>
  );
};
const show = (change: (d: ComicDoc) => void = () => undefined) =>
  render(<Screen doc={makeSampleDoc((d) => { d.planStatus = 'approved'; change(d); })} />);

const strip = () => screen.getByRole('navigation', { name: 'Comic stages' });
const next = () => strip().querySelector<HTMLElement>('[data-stage-next]')!;
/** The strip hides its own next step while the draw button in the row is that step. */
const saysNext = () => !next().className.includes('group-has-[[data-draws-next]]/strip:hidden');
const draw = () => strip().querySelector<HTMLElement>('[data-draws-next]');
const isPrimary = (el: Element) => el.className.split(/\s+/).includes(ACCENT_FILL);

const plan = (status: WorkPlan['status'], kind: 'pages' | 'sheets' = 'pages'): WorkPlan => ({
  id: 'wp_1',
  kind: 'run',
  status,
  createdAt: SAMPLE_NOW,
  steps: [{ id: 's1', kind, label: 'Draw 3 pages', count: 3, usd: 0.2, status: 'todo' }]
});

beforeEach(() => {
  onGo.mockReset();
  vi.spyOn(Date, 'now').mockReturnValue(SAMPLE_NOW);
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the strip with the Pages tools in its row', () => {
  const elsewhere: [string, string, (d: ComicDoc) => void, string][] = [
    ['a plan of work waits for its OK', 'review_work_plan', (d) => void (d.workPlan = plan('proposed')), 'approval'],
    ['a plan of work with no pages in it waits', 'review_work_plan', (d) => void (d.workPlan = plan('proposed', 'sheets')), 'approval'],
    ['a plan of work is paused', 'resume_work_plan', (d) => void (d.workPlan = plan('paused')), 'approval'],
    ['the Director is planning', 'follow_planning', (d) => void (d.directorDraft = { status: 'planning' } as never), 'draft']
  ];
  it.each(elsewhere)('%s: the row leads there and offers nothing to draw or approve', (_name, key, change, place) => {
    show((d) => {
      d.planStatus = 'draft';
      change(d);
    });
    expect(next()).toHaveAttribute('data-stage-next', key);
    expect(saysNext()).toBe(true);
    expect(draw()).toBeNull();
    expect(within(strip()).queryByRole('button', { name: /Approve/ })).toBeNull();
    expect(strip().textContent).not.toMatch(/\$/);
    fireEvent.click(next());
    expect(onGo).toHaveBeenCalledWith(place);
  });

  it('a running plan of work draws the pages itself: the row says it is drawing, with no draw button and no next step', () => {
    show((d) => void (d.workPlan = plan('running')));
    expect(strip().querySelector('[data-stage-status]')).toHaveTextContent(/^Drawing · 2 of 6 pages drawn · 1 changed$/);
    expect(strip().querySelector('[data-stage-next]')).toBeNull();
    expect(draw()).toBeNull();
  });

  it('with nothing in the way the draw button is the next step, said once', () => {
    // Nothing drawing and nothing failed: two pages have a picture, the rest are planned.
    show((d) => {
      for (const p of d.pages) if (p.render.status !== 'ready') p.render = { status: 'none', history: [] };
    });
    expect(next()).toHaveAttribute('data-stage-next', 'draw_rest');
    expect(isPrimary(draw()!)).toBe(true);
    expect(saysNext()).toBe(false);
  });

  it('beside a question the way to it stays, and the draw button steps back', () => {
    show((d) => {
      d.conversation = [
        ...d.conversation,
        { id: 'm_q', role: 'assistant', text: '', at: SAMPLE_NOW, cards: [{ type: 'options', id: 'q_1', prompt: 'How does it end?', multi: false, choices: [{ id: 'a', label: 'Happy' }, { id: 'b', label: 'Open' }] }] } as never
      ];
    });
    expect(next()).toHaveAttribute('data-stage-next', 'answer_director');
    expect(saysNext()).toBe(true);
    expect(isPrimary(draw()!)).toBe(false);
  });
});
