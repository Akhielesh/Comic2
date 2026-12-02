// @vitest-environment jsdom
// Project info on Atlas (DS-3): a centred modal dialog titled with DIALOG_TITLE that Escape closes (the image
// gallery on top takes Escape first), and money read the way THIS user should see it — governed users never
// see a dollar figure, in the dialog or in the project ZIP it downloads (house rule; P1-LIMITS).
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AllowanceStatus } from '../../services/usageAllowance';
import type { Project } from '../../types';
import { DIALOG_TITLE } from '../chat/studioDesign';

const allowance = vi.hoisted(() => ({ status: null as AllowanceStatus | null }));
vi.mock('../usage/useUsageAllowance', () => ({ useUsageAllowance: () => allowance.status }));

const db = vi.hoisted(() => ({ exportProject: vi.fn(), loadArtifactsForProject: vi.fn() }));
vi.mock('../../services/db', () => db);

const download = vi.hoisted(() => ({ downloadBlob: vi.fn() }));
vi.mock('../../services/download', () => download);

import { ProjectInfoModal } from './ProjectInfoModal';

const GOVERNED: AllowanceStatus = {
  enabled: true,
  governed: true,
  pctUsed: 10,
  pctLeft: 90,
  exhausted: false,
  crossed: [],
  resetsAt: null,
  friendlyUnits: { standardPages: 40, draftPages: 80, pctPerStandardPage: 2, label: 'about 40 standard comic pages left' },
  usePlatformAllowance: true,
  byokFallbackMode: 'ask',
  byokAvailable: false
};
const ADMIN: AllowanceStatus = { ...GOVERNED, governed: false };

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const project = {
  id: 'p1',
  name: 'The Lantern Keeper',
  updatedAt: 1_700_000_000_000,
  isPublic: false,
  state: {
    step: 0,
    overview: '',
    comments: [],
    styleVariants: [],
    characters: [],
    items: [],
    locations: [],
    panels: [],
    scenes: [],
    layoutType: 'grid',
    textLayout: 'caption',
    imageTags: { img1: { tag: 'P1', label: 'Panel 1', category: 'PANEL', createdAt: 1 }, img2: { tag: 'P2', label: 'Panel 2', category: 'PANEL', createdAt: 2 } },
    imageTagCounters: {}
  }
} as unknown as Project;

/** The stored project row: its state carries dollar figures (the story plan's estimate, the agent's cap, a v4 image's cost). */
const projectRow = () => ({
  id: 'p1',
  name: 'The Lantern Keeper',
  state: {
    storyPlanning: { approved: true, estimatedCostRange: { currency: '$', minUsd: 1.2, maxUsd: 3.4 } },
    agentSettings: { autoPageCount: true, budgetCapUsd: 5 },
    studioPages: [{ id: 'pg1', variants: [{ path: 'pages/pg1/a.png', costUsd: 0.04 }] }]
  }
});

/** One generation record, with the local dollar estimate every record carries (GenerationArtifact.cost). */
const ARTIFACT = {
  id: 'a1',
  projectId: 'p1',
  timestamp: 1_700_000_000_500,
  type: 'image',
  model: 'm',
  prompt: 'The keeper lights the lantern',
  stage: 'panel',
  success: true,
  cost: { currency: '$', value: 0.25, isEstimated: true }
};

const exportPayload = () => ({
  project: projectRow(),
  images: { img1: PNG, img2: PNG },
  artifacts: [{ id: 'a1', type: 'image', cost: { value: 0.25, currency: '$' } }],
  report: {
    cost_summary: {
      totalCost: 0.5,
      currency: '$',
      estimatedArtifactCount: 2,
      byType: { image: { cost: 0.4, tokens: 0 }, text: { cost: 0.1, tokens: 120 } },
      byModel: { m: { cost: 0.5, tokens: 120 } },
      byStage: { panel: { cost: 0.5, tokens: 120 } }
    },
    ai_usage: {
      totalArtifacts: 1,
      totalTokens: 120,
      byModel: { m: { cost: 0.5, tokens: 120 } },
      byStage: {},
      byType: {},
      artifacts: [{ id: 'a1', totalTokens: 120, cost: { value: 0.25, currency: '$' }, stage: 'panel', type: 'image', model: 'm' }]
    },
    storage: { imageCount: 2, imageBytes: 2048 }
  }
});

const open = async (onClose = vi.fn()) => {
  render(<ProjectInfoModal project={project} onClose={onClose} onUpdateProject={vi.fn()} onMakePrivate={vi.fn(async () => undefined)} />);
  await screen.findByText('Artifacts'); // the report has loaded
  return onClose;
};

beforeEach(() => {
  allowance.status = GOVERNED;
  db.exportProject.mockResolvedValue(exportPayload());
  db.loadArtifactsForProject.mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ProjectInfoModal — a centred Atlas dialog', () => {
  it('is a modal dialog named by its DIALOG_TITLE heading, with focus moved in', async () => {
    await open();
    const dialog = screen.getByRole('dialog', { name: 'The Lantern Keeper' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const title = within(dialog).getByRole('heading', { level: 2, name: 'The Lantern Keeper' });
    for (const cls of DIALOG_TITLE.split(' ')) expect(title.className.split(/\s+/)).toContain(cls);
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Close project info' }));
    // No comic chrome on the surface (the legacy kit), and no hard white on a fill.
    expect(dialog.innerHTML).not.toMatch(/border-black|shadow-comic|font-comic|(?<![\w-])font-display|brand-(?:yellow|blue|red)|text-white/);
  });

  it('Escape closes it; with the gallery open on top, Escape closes only the gallery', async () => {
    const onClose = await open();
    fireEvent.click(await screen.findByRole('button', { name: /P1/ }));
    const gallery = await screen.findByRole('dialog', { name: /P1 · Panel 1/ });
    expect(gallery).toHaveAttribute('aria-modal', 'true');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /P1 · Panel 1/ })).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('ProjectInfoModal — cost reads the way this user should see it', () => {
  it('a governed user sees shares of their usage and never a dollar sign', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Show Advanced' }));
    const dialog = screen.getByRole('dialog', { name: 'The Lantern Keeper' });
    const cost = within(dialog).getByTestId('project-cost');
    expect(within(cost).getByRole('heading', { name: 'Usage' })).toBeInTheDocument();
    expect(cost.textContent).toMatch(/of your usage/);
    expect(dialog.textContent).not.toMatch(/\$|¢/);
  });

  it('an admin (no limit applies) still sees the dollar report', async () => {
    allowance.status = ADMIN;
    await open();
    const cost = screen.getByTestId('project-cost');
    expect(within(cost).getByRole('heading', { name: 'Cost & Usage' })).toBeInTheDocument();
    expect(cost.textContent).toContain('$0.5000');
  });

  it('a status that has not loaded yet never shows dollars (fails closed)', async () => {
    allowance.status = null;
    await open();
    expect(screen.getByRole('dialog', { name: 'The Lantern Keeper' }).textContent).not.toMatch(/\$/);
  });

  const zipReport = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Download ZIP' }));
    await waitFor(() => expect(download.downloadBlob).toHaveBeenCalledTimes(1));
    const blob = download.downloadBlob.mock.calls[0][0] as Blob;
    const zip = await act(async () => JSZip.loadAsync(blob));
    const read = async (name: string) => JSON.parse(await zip.file(name)!.async('string'));
    return {
      summary: await read('report/cost_summary.json'),
      usage: await read('report/ai_usage.json'),
      artifacts: await read('artifacts/artifacts.json'),
      projectJson: await zip.file('project.json')!.async('string')
    };
  };

  it('the project ZIP a governed user downloads carries token counts, not dollar estimates', async () => {
    await open();
    const { summary, usage, artifacts, projectJson } = await zipReport();
    expect(JSON.stringify([summary, usage, artifacts])).not.toMatch(/"cost"|totalCost|"currency"/);
    expect(summary.byModel).toEqual({ m: { tokens: 120 } });
    expect(usage.totalTokens).toBe(120);
    expect(artifacts).toEqual([{ id: 'a1', type: 'image' }]);
    // project.json is the whole project, without the dollar figures its state carries.
    expect(projectJson).not.toMatch(/Usd|"currency"|estimatedCostRange/);
    const row = JSON.parse(projectJson);
    expect(row.state.storyPlanning).toEqual({ approved: true });
    expect(row.state.agentSettings).toEqual({ autoPageCount: true });
    expect(row.state.studioPages).toEqual([{ id: 'pg1', variants: [{ path: 'pages/pg1/a.png' }] }]);
  });

  it('project.json drops the money keys without a Usd suffix too: a legacy record’s cost, a spend entry’s usd, the spend maps', async () => {
    const row = projectRow() as ReturnType<typeof projectRow> & { state: Record<string, unknown> };
    row.state.generationArtifacts = [{ id: 'a1', cost: { currency: '$', value: 0.25, isEstimated: true } }];
    row.state.spend = { totalCost: 0.5, entries: [{ id: 'e1', label: 'Page 1', usd: 0.04, tokens: 120 }], byKind: { page: 0.04 }, byTarget: { pg1: 0.04 }, failed: { usd: 0.01, count: 1 }, budgetCents: 500 };
    db.exportProject.mockResolvedValue({ ...exportPayload(), project: row });
    await open();
    const { projectJson } = await zipReport();
    expect(projectJson).not.toMatch(/"cost"|"usd"|"currency"|"totalCost"|"byKind"|"byTarget"|Cents"/);
    const out = JSON.parse(projectJson);
    expect(out.state.generationArtifacts).toEqual([{ id: 'a1' }]);
    expect(out.state.spend).toEqual({ entries: [{ id: 'e1', label: 'Page 1', tokens: 120 }], failed: { count: 1 } });
  });

  it('an admin’s ZIP keeps the full report', async () => {
    allowance.status = ADMIN;
    await open();
    const { summary, artifacts, projectJson } = await zipReport();
    expect(summary.totalCost).toBe(0.5);
    expect(artifacts[0].cost).toEqual({ value: 0.25, currency: '$' });
    expect(JSON.parse(projectJson)).toEqual(projectRow());
  });

  const viewArtifact = async () => {
    db.loadArtifactsForProject.mockResolvedValue([{ ...ARTIFACT }]);
    await open();
    // The generation log loads a moment after the dialog opens (one 400 ms wait, never repeated).
    fireEvent.click(await screen.findByRole('button', { name: 'View' }, { timeout: 2000 }));
    return screen.getByTestId('artifact-json');
  };

  it('a governed user’s generation log “View” shows the record without its dollar estimate', async () => {
    const json = await viewArtifact();
    expect(json.textContent).toContain('"prompt": "The keeper lights the lantern"');
    expect(json.textContent).not.toMatch(/"cost"|\$/);
    expect(screen.getByRole('dialog', { name: 'The Lantern Keeper' }).textContent).not.toMatch(/\$|¢/);
  });

  it('an admin’s “View” keeps the whole record, its cost included', async () => {
    allowance.status = ADMIN;
    const json = await viewArtifact();
    expect(JSON.parse(json.textContent || '{}')).toEqual(ARTIFACT);
  });
});

describe('ProjectInfoModal — a classic comic’s visibility', () => {
  const NOTICE = 'Anyone with the link can read this. It is not checked or listed.';
  const MADE_PRIVATE = 'Private now. The link no longer opens it. Any share links you made still work until you revoke them in Share.';
  const NOT_PUBLIC_NOTE = 'Any share links you made still work until you revoke them in Share. To publish, open the story in Comic Studio from the classic editor.';
  const WARNING = "It can't be made public again.";
  const olderPublic = { ...project, isPublic: true, publishedAt: 1_690_000_000_000 } as Project;
  /** A save the test answers: resolve() or reject(). */
  const pendingSave = () => {
    let resolve: () => void = () => undefined;
    let reject: (error: Error) => void = () => undefined;
    const promise = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

  it('a classic comic that is not public has no switch and never claims a place in the Library or "Private": it says share links still work and where publishing is', async () => {
    const onUpdateProject = vi.fn();
    const onMakePrivate = vi.fn(async () => undefined);
    render(<ProjectInfoModal project={project} onClose={vi.fn()} onUpdateProject={onUpdateProject} onMakePrivate={onMakePrivate} />);
    await screen.findByText('Artifacts');
    expect(screen.queryByRole('switch')).toBeNull();
    // A share link made in Share still opens it for anyone signed in, so the chip never says Private.
    expect(screen.getByTestId('classic-visibility')).toHaveTextContent(/^Not public$/);
    expect(screen.getByTestId('classic-not-public')).toHaveTextContent(NOT_PUBLIC_NOTE);
    expect(screen.queryByText(NOTICE)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Make private' })).toBeNull();
    const dialog = screen.getByRole('dialog', { name: 'The Lantern Keeper' });
    expect(dialog.textContent).not.toMatch(/in the Library/i);
    expect(onUpdateProject).not.toHaveBeenCalled();
    expect(onMakePrivate).not.toHaveBeenCalled();
  });

  it('an older public one says what it is; Make private asks once, and says it is private only once the save is answered', async () => {
    const save = pendingSave();
    const onMakePrivate = vi.fn(() => save.promise);
    const onUpdateProject = vi.fn();
    render(<ProjectInfoModal project={olderPublic} onClose={vi.fn()} onUpdateProject={onUpdateProject} onMakePrivate={onMakePrivate} />);
    await screen.findByText('Artifacts');
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.getByTestId('classic-visibility')).toHaveTextContent('Anyone with the link');
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'The Lantern Keeper' }).textContent).not.toMatch(/in the Library/i);

    expect(screen.queryByTestId('classic-not-public')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Make private' }));
    expect(onMakePrivate).not.toHaveBeenCalled();
    const confirm = screen.getByRole('button', { name: 'Make it private' });
    // Focus lands on the warning, never on the confirm: a held or repeated Enter cannot press an irreversible step
    // unread. The confirm comes next in Tab order and carries the warning as its description.
    const warning = screen.getByText(WARNING);
    expect(warning).toHaveFocus();
    expect(confirm).not.toHaveFocus();
    expect(warning.compareDocumentPosition(confirm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(confirm).toHaveAccessibleDescription(WARNING);
    fireEvent.keyDown(warning, { key: 'Enter' });
    expect(onMakePrivate).not.toHaveBeenCalled();

    // Keep the link: nothing changes and focus returns to Make private.
    fireEvent.click(screen.getByRole('button', { name: 'Keep the link' }));
    expect(onMakePrivate).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Make private' })).toHaveFocus();

    fireEvent.click(screen.getByRole('button', { name: 'Make private' }));
    fireEvent.click(screen.getByRole('button', { name: 'Make it private' }));
    await waitFor(() => expect(onMakePrivate).toHaveBeenCalledWith('p1'));
    expect(onUpdateProject).not.toHaveBeenCalled();
    // Waiting for the save: it says so, focus is on that line, and nothing claims the comic is private yet.
    const status = screen.getByTestId('classic-made-private');
    expect(status).toHaveAttribute('role', 'status');
    expect(status).toHaveTextContent('Making it private…');
    expect(status).toHaveFocus();
    expect(screen.getByTestId('classic-visibility')).toHaveTextContent('Anyone with the link');
    expect(screen.queryByText(MADE_PRIVATE)).toBeNull();

    await act(async () => save.resolve());
    expect(screen.getByTestId('classic-made-private')).toHaveTextContent(MADE_PRIVATE);
    expect(screen.getByTestId('classic-made-private')).toHaveFocus();
    expect(screen.getByTestId('classic-visibility')).toHaveTextContent(/^Not public$/);
    // It never claims nobody else can read it: share links keep working until they are revoked.
    expect(screen.getByRole('dialog', { name: 'The Lantern Keeper' }).textContent).not.toMatch(/only you can see/i);
    // No way back: no switch, no publish control.
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: /public/i })).toBeNull();
    // Read-only: no status tone on it.
    expect(screen.getByTestId('classic-visibility').className).not.toMatch(/healthy|success|--ds-success/);
  });

  it('a save that fails keeps the link notice and offers Try again; nothing says the comic is private', async () => {
    const first = pendingSave();
    const second = pendingSave();
    const onMakePrivate = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    render(<ProjectInfoModal project={olderPublic} onClose={vi.fn()} onUpdateProject={vi.fn()} onMakePrivate={onMakePrivate} />);
    await screen.findByText('Artifacts');
    fireEvent.click(screen.getByRole('button', { name: 'Make private' }));
    fireEvent.click(screen.getByRole('button', { name: 'Make it private' }));
    await act(async () => first.reject(new Error('state load failed')));

    const retry = screen.getByRole('button', { name: 'Try again' });
    expect(retry).toHaveFocus();
    expect(retry).toHaveAccessibleDescription("Couldn't make it private. Check your connection and try again.");
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    expect(screen.getByTestId('classic-visibility')).toHaveTextContent('Anyone with the link');
    expect(screen.queryByText(MADE_PRIVATE)).toBeNull();

    fireEvent.click(retry);
    await waitFor(() => expect(onMakePrivate).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId('classic-made-private')).toHaveTextContent('Making it private…');
    await act(async () => second.resolve());
    expect(screen.getByTestId('classic-made-private')).toHaveTextContent(MADE_PRIVATE);
    expect(screen.getByTestId('classic-visibility')).toHaveTextContent(/^Not public$/);
  });

  it('a Comic Studio comic still points to the studio', async () => {
    const studio = { ...project, isPublic: true, state: { ...project.state, studioVersion: 4 } } as unknown as Project;
    render(<ProjectInfoModal project={studio} onClose={vi.fn()} onUpdateProject={vi.fn()} onMakePrivate={vi.fn(async () => undefined)} />);
    await screen.findByText('Artifacts');
    expect(screen.getByTestId('studio-publish-hint')).toHaveTextContent('Public · Publish from the studio');
    expect(screen.queryByTestId('classic-visibility')).toBeNull();
    expect(screen.queryByText(NOTICE)).toBeNull();
  });
});
