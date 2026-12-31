// A screen's code that cannot load (offline, or a release that replaced its file) never takes the review card with it
// (docs/features/comic-studio-v4.md § 6.11 In the chat): "Fix panel" opens the page instead, and "See the whole review"
// says it did not go through. The card is the real one, inside the real CardRenderer; only the two screens fail to load.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { bookReview, cardLines } from '../../../../../shared/comic/bookReview';
import { pageSpecHash, type Card, type ComicDoc, type Page } from '../../../../../shared/comic/doc';
import { partsOf } from '../../../../../shared/comic/parts';
import { makeQaDoc } from '../../../testing/qaFixtures';
import { REVIEW_FAILED } from '../../../review/reviewModel';
import { makeFakeStudio } from '../../testing/fixtures';
import { CardRenderer } from '../CardRenderer';

vi.mock('../../../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-review-load' } }) }));
const tries = vi.hoisted(() => ({ panel: 0, review: 0 }));
vi.mock('../../../layout/direct/PanelSheet', () => {
  tries.panel += 1;
  throw new Error('the file could not be loaded');
});
vi.mock('../../../review/ReviewScreen', () => {
  tries.review += 1;
  throw new Error('the file could not be loaded');
});

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => undefined));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const noted = (): ComicDoc => {
  const doc = makeQaDoc('deep-40p');
  doc.pages = doc.pages.slice(0, 3).map((p) => ({ ...p, balloons: [], panels: p.panels.map((x) => ({ ...x, lines: [] })) }) as Page);
  const page = doc.pages[1];
  const count = page.panels.length;
  const measured = { boxesFrom: 'vision', panelBoxes: page.panels.map((_, i) => ({ x: 0, y: i / count, w: 1, h: 1 / count })), beats: page.panels.map((_, i) => i + 1), crosses: [], panelShapes: page.panels.map(() => 'rect') };
  const fault = { id: 'f1', panel: 2, kind: 'identity', severity: 'major', note: 'the lantern is in the wrong hand' };
  page.render = { ...page.render, status: 'ready', specHash: pageSpecHash(doc, page), parts: partsOf(doc, page), qc: { score: 0.5, issues: [], checkedAt: 1, findings: [fault], ...measured } } as Page['render'];
  return { ...doc, gate: null, workPlan: undefined } as ComicDoc;
};

const show = () => {
  const doc = noted();
  const lines = bookReview(doc).lines.filter((l) => l.act.kind === 'panel');
  expect(lines).toHaveLength(1);
  const runClientAction = vi.fn();
  render(<CardRenderer card={{ type: 'review', id: 'rv_1', lines: cardLines(lines) } as Card} studio={makeFakeStudio({ doc, runClientAction })} />);
  return { doc, runClientAction };
};
const cardStands = () => {
  expect(screen.queryByText(/This card couldn’t be shown/)).toBeNull();
  expect(screen.getByText('Panel 2: the lantern is in the wrong hand')).toBeInTheDocument();
};

describe('a screen of the review card that cannot load', () => {
  it('"Fix panel" opens the page instead, and the card stays with the focus on its button', async () => {
    const { doc, runClientAction } = show();
    const button = await screen.findByRole('button', { name: 'Fix panel 2, page 2' });
    button.focus();
    await act(async () => void fireEvent.click(button));
    await waitFor(() => expect(tries.panel).toBeGreaterThan(0));
    await waitFor(() => expect(runClientAction).toHaveBeenCalledWith({ type: 'open_page', pageId: doc.pages[1].id }));
    cardStands();
    expect(button).toHaveFocus();
  });

  it('"See the whole review" says it did not go through, and the card stays', async () => {
    const { runClientAction } = show();
    const button = await screen.findByRole('button', { name: 'See the whole review' });
    button.focus();
    await act(async () => void fireEvent.click(button));
    await waitFor(() => expect(tries.review).toBeGreaterThan(0));
    await waitFor(() => expect(screen.getByText(REVIEW_FAILED)).toBeInTheDocument());
    cardStands();
    expect(button).toHaveFocus();
    expect(runClientAction).not.toHaveBeenCalled();
  });
});
