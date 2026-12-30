// Report this picture in the Studio: the item in the page and cover menus (the Pages tab's cards and the book strip) and
// what it sends. Nothing is drawn, spent or changed by it.
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { PagesTab } from '../board/PagesTab';
import { SAMPLE_NOW, asset, makeSampleDoc, makeStudio } from '../board/__fixtures__/sampleDoc';
import * as studioApi from '../studioApi';
import { BookTimeline, DOCK_OPEN_KEY } from '../timeline/BookTimeline';
import { ReportPicture } from './ReportPicture';
import { SafetyCasesSection, type ComicCase } from './SafetyCasesSection';

vi.mock('../studioApi', async (original) => ({ ...(await original<typeof import('../studioApi')>()), reportPicture: vi.fn(async () => undefined) }));
// The quick check is on for this build: a creator's own report must not ask for it.
vi.mock('../../../services/clientConfig', async (original) => ({ ...(await original<typeof import('../../../services/clientConfig')>()), turnstileEnabled: () => true }));

const sent = vi.mocked(studioApi.reportPicture);
const ITEM = 'Report this picture';

beforeEach(() => {
  sent.mockReset().mockResolvedValue(undefined);
  window.localStorage.setItem(DOCK_OPEN_KEY, '1');
});

/** Page 1 and the cover are drawn, page 2 is not. */
const doc = (change?: (d: ComicDoc) => void) =>
  makeSampleDoc((d) => {
    d.cover.render = { ...d.cover.render, status: 'ready', asset: asset('u/proj/cover/c1.png', { w: 1000, h: 1500 }) };
    change?.(d);
  });

const cardMenu = (name: string, inCard: HTMLElement) => {
  fireEvent.click(within(inCard).getByRole('button', { name: `${name} actions` }));
  return screen.getByRole('menu', { name: `${name} actions` });
};
const page = (n: number) => screen.getByRole('article', { name: `Page ${n}` });

const sendReport = async (reason: string) => {
  const form = await screen.findByRole('dialog', { name: ITEM });
  fireEvent.click(within(form).getByLabelText(reason));
  fireEvent.click(within(form).getByRole('button', { name: 'Send report' }));
  await within(form).findByText("Thanks — we'll take a look.");
  return form;
};

describe('the Pages tab', () => {
  it('reports a drawn page from its menu, and the comic is left as it is', async () => {
    const studio = makeStudio(doc());
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(within(cardMenu('Page 1', page(1))).getByRole('menuitem', { name: ITEM }));
    const form = await sendReport('Graphic violence or gore');
    expect(sent.mock.calls).toEqual([[studio.doc!.id, { target: { kind: 'page', id: 'pg_1' }, reason: 'violent' }]]);
    expect(studio.act).not.toHaveBeenCalled();
    expect(studio.patch).not.toHaveBeenCalled();
    fireEvent.click(within(form).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: ITEM })).toBeNull());
  });

  it('reports the cover from its menu', async () => {
    const studio = makeStudio(doc());
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    fireEvent.click(within(cardMenu('Cover', screen.getByTestId('cover-card'))).getByRole('menuitem', { name: ITEM }));
    await sendReport('Something else');
    expect(sent.mock.calls).toEqual([[studio.doc!.id, { target: { kind: 'cover' }, reason: 'other' }]]);
  });

  it.each([
    ['a page that is not drawn', 2, () => undefined],
    ['a picture the person added themselves', 1, (d: ComicDoc) => void (d.pages[0].render.asset!.source = 'upload')],
    ['their own photo, straightened for the book', 1, (d: ComicDoc) => void Object.assign(d.pages[0].render.asset!, { path: 'u/owner/p/proj/ref/flat-1.webp', source: 'derived' })],
    ['a withheld picture, which has its own Check again', 1, (d: ComicDoc) => void (d.pages[0].render.asset!.safety = { assessed: 'X', by: 'qc', at: SAMPLE_NOW })]
  ] as const)('does not offer it for %s', (_what, n, change) => {
    const studio = makeStudio(doc(change));
    render(<PagesTab studio={studio} doc={studio.doc!} />);
    const menu = cardMenu(`Page ${n}`, page(n));
    expect(within(menu).getByRole('menuitem', { name: /Duplicate/ })).toBeInTheDocument();
    expect(within(menu).queryByRole('menuitem', { name: ITEM })).toBeNull();
  });
});

describe('the book strip', () => {
  it.each([
    ['Page 1', { kind: 'page', id: 'pg_1' }],
    ['Cover', { kind: 'cover' }]
  ] as const)('reports %s from its menu', async (name, target) => {
    const studio = makeStudio(doc());
    render(<BookTimeline studio={studio} />);
    fireEvent.contextMenu(screen.getAllByRole('option').find((o) => new RegExp(`${name}\\b`).test(o.getAttribute('title') ?? ''))!);
    fireEvent.click(within(screen.getByRole('menu', { name: `${name} actions` })).getByRole('menuitem', { name: ITEM }));
    await sendReport('Self-harm');
    expect(sent.mock.calls).toEqual([[studio.doc!.id, { target, reason: 'self_harm' }]]);
    expect(studio.act).not.toHaveBeenCalled();
  });
});

describe('the form', () => {
  const open = () => render(<ReportPicture projectId="proj-1" target={{ kind: 'cover' }} onClose={vi.fn()} />);

  it('needs a reason, sends a note, asks for no quick check and says the comic stays as it is', async () => {
    open();
    const send = screen.getByRole('button', { name: 'Send report' });
    expect(send).toBeDisabled();
    expect(screen.queryByLabelText(/About page/)).toBeNull();
    fireEvent.click(screen.getByLabelText('Hate or harassment'));
    fireEvent.change(screen.getByLabelText(/Anything else/), { target: { value: ' the sign in the back ' } });
    expect(send).toBeEnabled(); // no quick check to wait for
    fireEvent.click(send);
    expect(await screen.findByText('Your comic stays as it is, and you can keep working on it.')).toBeInTheDocument();
    expect(screen.queryByText(/The creator isn't told/)).toBeNull();
    expect(sent.mock.calls).toEqual([['proj-1', { target: { kind: 'cover' }, reason: 'hateful', note: 'the sign in the back' }]]);
  });

  it('a report that did not go through is never thanked for', async () => {
    sent.mockRejectedValueOnce(new studioApi.StudioApiError('rate_limit', 'x', { status: 429 })).mockRejectedValueOnce(new Error('offline'));
    open();
    fireEvent.click(screen.getByLabelText('Something else'));
    fireEvent.click(screen.getByRole('button', { name: 'Send report' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent("You've sent a few reports already"));
    fireEvent.click(screen.getByRole('button', { name: 'Send report' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent("Couldn't send the report"));
    expect(screen.queryByText("Thanks — we'll take a look.")).toBeNull();
  });
});

describe('the moderators’ list', () => {
  it('tells a creator’s own report from a reader’s', async () => {
    const own: ComicCase = { id: 'c1', kind: 'report', status: 'open', projectId: 'p1', reason: 'violent', reporter: 'owner', target: { kind: 'page', page: 3, label: 'Page', hasAsset: true }, createdAt: SAMPLE_NOW };
    render(<SafetyCasesSection load={async () => [own, { ...own, id: 'c2', reporter: 'user' }]} />);
    const [first, second] = await screen.findAllByRole('listitem');
    expect(within(first).getByText('Creator report')).toBeInTheDocument();
    expect(first).toHaveTextContent('Page 3');
    expect(first).toHaveTextContent('From: the creator');
    expect(within(second).getByText('Reader report')).toBeInTheDocument();
  });
});
