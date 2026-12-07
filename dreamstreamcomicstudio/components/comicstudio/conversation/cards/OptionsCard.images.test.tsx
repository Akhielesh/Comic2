// @vitest-environment jsdom
// Picture options (STY-4; style-from-drawings.md § Reuse and refusals): an `image` visual is a picture the person already
// has. This comic's own comes through urlFor; another comic's is signed through that comic once (never on a timer);
// an Images one through the workspace's own read. One tap adopts it (pick_option: free, no model call) and the Undo toast
// says what was added and from where; Undo takes the copy back. A phone shows 4 at most, a desktop 6. Synthetic only.
import React, { useMemo, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { Card, ComicDoc, Msg, OptionChoice, RefAsset } from '../../../../shared/comic/doc';
import { applyOps, type DocOp, type StudioAction } from '../../../../shared/comic/ops';
import type { Project } from '../../../../types';
import { ToastHost, resetToastsForTests } from '../../../ds/Toast';
import { FormFactorProvider, formFactorFor } from '../../mobile/useFormFactor';
import { resetSourceUrls, SourceProjectsContext } from '../../style/useAdopt';
import { makeFakeStudio, makeSampleDoc } from '../testing/fixtures';
import { OptionsCard } from './OptionsCard';

const signStudioUrls = vi.hoisted(() => vi.fn(async (_id: string, paths: string[]) => Object.fromEntries(paths.map((p) => [p, `https://signed.test/${p.split('/').pop()}`]))));
vi.mock('../../studioApi', async (orig) => ({ ...(await orig<typeof import('../../studioApi')>()), signStudioUrls }));
// Like the real read: it takes the stored path and asks for its file name only.
const reopenStandalone = vi.hoisted(() => vi.fn(async (img: { imageId: string }) => ({ imageId: img.imageId, imageUrl: `https://images.test/${img.imageId.split('/').pop()}`, createdAt: '' })));
// The workspace's newest page (several Images tiles share one read of it); a file not on it is read by itself.
const loadImageHistory = vi.hoisted(() => vi.fn(async (_offset: number) => ({ images: [] as { imageId: string; imageUrl: string; createdAt: string }[], hasMore: false })));
vi.mock('../../../../services/standaloneImages', () => ({ reopenStandalone, loadImageHistory }));

type Options = Extract<Card, { type: 'options' }>;

beforeEach(() => {
  resetSourceUrls();
  signStudioUrls.mockClear();
  reopenStandalone.mockClear();
  loadImageHistory.mockClear();
});
afterEach(() => {
  cleanup();
  act(() => resetToastsForTests());
});

const PHONE = formFactorFor({ w: 320, h: 640, coarse: true });
const DESKTOP = formFactorFor({ w: 1440, h: 900 });
const SKY = 'sky';
const skyPath = (f: string) => `u/owner1/p/${SKY}/${f}`;
const IMAGE_FILE = '0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e.webp';

const choice = (id: string, label: string, visual: OptionChoice['visual'], itemId: string): OptionChoice => ({ id, label, visual, action: { type: 'library_use', itemId } });

const card = (choices: OptionChoice[]): Options => ({ type: 'options', id: 'q_pics', question: 'Which picture should lead the look?', choices });

const THREE = [
  choice('o_dragon', 'Your dragon', { kind: 'image', path: skyPath('refs/dragon.webp'), from: 'comic', projectId: SKY }, `comic:${SKY}:${skyPath('refs/dragon.webp')}`),
  choice('o_kite', 'The kite', { kind: 'image', path: `u/owner1/standalone/${IMAGE_FILE}`, from: 'image' }, `image:${IMAGE_FILE}`),
  choice('o_mine', 'My drawing', { kind: 'image', path: 'u/owner1/p/proj_1/refs/mine.webp', from: 'upload' }, 'comic:proj_1:u/owner1/p/proj_1/refs/mine.webp')
];

const PROJECTS = [{ id: SKY, name: 'Sky Lanterns', updatedAt: 1, state: { studioVersion: 4 } }] as unknown as Project[];

/** The studio's answer to pick_option, done locally: the picture's copy lands in Style with where it came from. */
const serverAct = (action: StudioAction, set: React.Dispatch<React.SetStateAction<ComicDoc>>) => {
  if (action.type !== 'pick_option') return undefined;
  if (action.optionId === 'o_refused') return { ok: false, error: "That's mostly writing.", gated: false, aborted: false, retryable: false };
  if (action.optionId === 'o_atlas') {
    const crop: RefAsset = { path: 'u/owner1/p/proj_1/ref/kit-1.webp', source: 'upload', at: 2, provenance: { kind: 'original', key: 'night-atlas', title: 'The Night Garden Atlas', item: 'original:night-atlas' } };
    set((d) => applyOps(d, [{ op: 'ref_add', owner: { kind: 'style' }, ref: crop }]));
    return { ok: true, gated: false, aborted: false, retryable: false };
  }
  const copy: RefAsset = { path: 'u/owner1/p/proj_1/refs/adopted.webp', source: 'upload', at: 2, provenance: { kind: 'comic', projectId: SKY, title: 'Sky Lanterns', item: `comic:${SKY}:${skyPath('refs/dragon.webp')}` } };
  set((d) => applyOps(d, [{ op: 'ref_add', owner: { kind: 'style' }, ref: copy }]));
  return { ok: true, gated: false, aborted: false, retryable: false };
};

const Harness: React.FC<{ card: Options; ff: ReturnType<typeof formFactorFor>; act: Mock<typeof serverAct>; patch: Mock<(ops: DocOp[], opts?: unknown) => void> }> = ({ card: c, ff, act: actSpy, patch }) => {
  const [doc, setDoc] = useState<ComicDoc>(() => {
    const d = makeSampleDoc();
    const msg: Msg = { id: 'm_find', role: 'assistant', text: 'I found these.', at: 1, cards: [c] };
    d.conversation = [...d.conversation, msg];
    return d;
  });
  const studio = useMemo(
    () =>
      makeFakeStudio({
        doc,
        act: (async (a: StudioAction) => actSpy(a, setDoc)) as never,
        patch: (async (ops: DocOp[], o?: unknown) => {
          patch(ops, o);
          setDoc((d) => applyOps(d, ops));
        }) as never
      }),
    [doc, actSpy, patch]
  );
  const message = doc.conversation.find((m) => m.id === 'm_find');
  return (
    <SourceProjectsContext.Provider value={PROJECTS}>
      <FormFactorProvider value={ff}>
        <OptionsCard card={c} studio={studio} message={message} />
      </FormFactorProvider>
    </SourceProjectsContext.Provider>
  );
};

const setup = (c: Options, ff = DESKTOP) => {
  const actSpy = vi.fn(serverAct);
  const patch = vi.fn<(ops: DocOp[], opts?: unknown) => void>();
  const utils = render(<Harness card={c} ff={ff} act={actSpy} patch={patch} />);
  return { ...utils, act: actSpy, patch };
};

describe('OptionsCard: picture options', () => {
  it("shows this comic's picture at once, signs another comic's and an Images one once each", async () => {
    const { container } = setup(card(THREE));
    const imgs = () => [...container.querySelectorAll<HTMLImageElement>('img[data-visual="image"]')].map((i) => i.getAttribute('src'));
    await waitFor(() => expect(imgs()).toHaveLength(3));
    expect(imgs()).toEqual(['https://signed.test/dragon.webp', `https://images.test/${IMAGE_FILE}`, 'https://cdn.test/u/owner1/p/proj_1/refs/mine.webp']);
    expect(signStudioUrls).toHaveBeenCalledTimes(1);
    expect(signStudioUrls).toHaveBeenCalledWith(SKY, [skyPath('refs/dragon.webp')]);
    expect(reopenStandalone).toHaveBeenCalledTimes(1);
  });

  it('one tap adopts it (pick_option), with a free Undo naming where it came from', async () => {
    const { act: actSpy, patch } = setup(card(THREE));
    fireEvent.click(screen.getByRole('button', { name: /Your dragon/ }));
    await waitFor(() => expect(actSpy).toHaveBeenCalled());
    expect(actSpy.mock.calls[0][0]).toEqual({ type: 'pick_option', msgId: 'm_find', cardId: 'q_pics', optionId: 'o_dragon' });
    expect(await screen.findByText('Added your dragon from “Sky Lanterns” · free')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(patch).toHaveBeenCalled());
    expect(patch.mock.calls[0][0]).toEqual([{ op: 'ref_remove', owner: { kind: 'style' }, path: 'u/owner1/p/proj_1/refs/adopted.webp' }]);
  });

  it('a refused pick shows no toast and leaves the question open', async () => {
    const refused = choice('o_refused', 'A page of writing', { kind: 'image', path: 'u/owner1/p/proj_1/refs/list.webp', from: 'upload' }, 'comic:proj_1:u/owner1/p/proj_1/refs/list.webp');
    const { act: actSpy } = setup(card([refused, THREE[2]]));
    fireEvent.click(screen.getByRole('button', { name: /A page of writing/ }));
    await waitFor(() => expect(actSpy).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('button', { name: /A page of writing/ })).not.toBeDisabled());
    expect(screen.queryByText(/· free$/)).toBeNull();
  });

  it("one card's tiles ask together: one signing request per comic, one Images read for several pictures", async () => {
    const file2 = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d.webp';
    const file3 = '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e.webp';
    loadImageHistory.mockResolvedValueOnce({
      images: [
        { imageId: `u/owner1/standalone/${IMAGE_FILE}`, imageUrl: `https://images.test/page/${IMAGE_FILE}`, createdAt: '' },
        { imageId: `u/owner1/standalone/${file2}`, imageUrl: `https://images.test/page/${file2}`, createdAt: '' }
      ],
      hasMore: true
    });
    const tiles = [
      THREE[0],
      choice('o_lantern', 'The lantern', { kind: 'image', path: skyPath('pages/p2.webp'), from: 'comic', projectId: SKY }, `comic:${SKY}:${skyPath('pages/p2.webp')}`),
      THREE[1],
      choice('o_boat', 'The boat', { kind: 'image', path: `u/owner1/standalone/${file2}`, from: 'image' }, `image:${file2}`),
      choice('o_old', 'An old one', { kind: 'image', path: `u/owner1/standalone/${file3}`, from: 'image' }, `image:${file3}`)
    ];
    const { container } = setup(card(tiles));
    const imgs = () => [...container.querySelectorAll<HTMLImageElement>('img[data-visual="image"]')].map((i) => i.getAttribute('src'));
    await waitFor(() => expect(imgs()).toHaveLength(5));
    expect(signStudioUrls).toHaveBeenCalledTimes(1);
    expect(signStudioUrls).toHaveBeenCalledWith(SKY, [skyPath('refs/dragon.webp'), skyPath('pages/p2.webp')]);
    expect(loadImageHistory).toHaveBeenCalledTimes(1);
    // Only the one the newest page does not hold is read by itself.
    expect(reopenStandalone).toHaveBeenCalledTimes(1);
    expect(reopenStandalone.mock.calls[0][0]).toMatchObject({ imageId: file3 });
    expect(imgs()).toEqual([
      'https://signed.test/dragon.webp',
      'https://signed.test/p2.webp',
      `https://images.test/page/${IMAGE_FILE}`,
      `https://images.test/page/${file2}`,
      `https://images.test/${file3}`
    ]);
  });

  it('a picture already there says so, with no Undo (nothing was added)', async () => {
    const item = `comic:${SKY}:${skyPath('refs/dragon.webp')}`;
    const actSpy = vi.fn(serverAct);
    const patch = vi.fn<(ops: DocOp[], opts?: unknown) => void>();
    const Already: React.FC = () => {
      const [doc, setDoc] = useState<ComicDoc>(() => {
        const d = makeSampleDoc();
        d.style = { ...d.style, refs: [...(d.style.refs ?? []), { path: 'u/owner1/p/proj_1/refs/earlier.webp', source: 'upload', at: 1, provenance: { kind: 'comic', projectId: SKY, title: 'Sky Lanterns', item } }] };
        d.conversation = [...d.conversation, { id: 'm_find', role: 'assistant', text: 'I found these.', at: 1, cards: [card(THREE)] }];
        return d;
      });
      const studio = useMemo(() => makeFakeStudio({ doc, act: (async (a: StudioAction) => actSpy(a, setDoc)) as never, patch: (async (ops: DocOp[]) => patch(ops)) as never }), [doc]);
      return (
        <SourceProjectsContext.Provider value={PROJECTS}>
          <FormFactorProvider value={DESKTOP}>
            <OptionsCard card={card(THREE)} studio={studio} message={doc.conversation.find((m) => m.id === 'm_find')} />
            <ToastHost />
          </FormFactorProvider>
        </SourceProjectsContext.Provider>
      );
    };
    render(<Already />);
    fireEvent.click(screen.getByRole('button', { name: /Your dragon/ }));
    expect(await screen.findByText('That picture is already there.')).toBeInTheDocument();
    expect(screen.queryByText(/· free$/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it("a Studio Original's look (STY-5): its kit picture, one tap adopts it, the toast names the book, Undo takes the crops back", async () => {
    const atlas = choice('o_atlas', 'The Night Garden Atlas', { kind: 'original', key: 'night-atlas' }, 'original:night-atlas');
    const unknown = choice('o_none', 'Something', { kind: 'original', key: 'tide' }, 'original:tide');
    const { container, act: actSpy, patch } = setup(card([atlas, unknown, THREE[2]]));
    expect(container.querySelector('[data-visual="original"] [data-kit-art="night-atlas"]')).not.toBeNull();
    // A held book has no kit: the tile shows no picture of it.
    expect(container.querySelectorAll('[data-visual="original"]')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /The Night Garden Atlas/ }));
    await waitFor(() => expect(actSpy).toHaveBeenCalled());
    expect(actSpy.mock.calls[0][0]).toEqual({ type: 'pick_option', msgId: 'm_find', cardId: 'q_pics', optionId: 'o_atlas' });
    expect(await screen.findByText('Added the look of The Night Garden Atlas · free')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(patch).toHaveBeenCalled());
    expect(patch.mock.calls[0][0][0]).toEqual({ op: 'ref_remove', owner: { kind: 'style' }, path: 'u/owner1/p/proj_1/ref/kit-1.webp' });
  });

  it('4 at most on a phone, 6 on a desktop', () => {
    const six = Array.from({ length: 6 }, (_, i) =>
      choice(`o_${i}`, `Picture ${i + 1}`, { kind: 'image', path: `u/owner1/p/proj_1/refs/p${i}.webp`, from: 'upload' }, `comic:proj_1:u/owner1/p/proj_1/refs/p${i}.webp`)
    );
    const phone = setup(card(six), PHONE);
    expect(within(phone.container).getAllByRole('button', { name: /^Picture \d/ })).toHaveLength(4);
    phone.unmount();
    const desk = setup(card(six), DESKTOP);
    expect(within(desk.container).getAllByRole('button', { name: /^Picture \d/ })).toHaveLength(6);
  });
});
