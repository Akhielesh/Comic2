// Work receipts under a Director reply (docs/features/work-receipts.md): the collapsed row and the rating share one row;
// Details list each change with its own Undo (and Redo), say when something changed since (and skip the press then),
// keep the turn's steps (Done / Couldn't finish), and offer "Keep the previous version" for a redraw that landed. A
// phone (320 px) opens a bottom sheet from a 44 px row; a tablet (1024 px) opens Details inline.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { normalizeDoc, type ComicDoc, type Msg } from '../../../shared/comic/doc';
import { applyOps, type DocOp } from '../../../shared/comic/ops';
import { buildReceipt, receiptUndoLabel, type Receipt } from '../../../shared/comic/receipt';
import type { StudioCaps } from '../../../shared/comic/capabilities';
import type { Voice } from '../../../shared/comic/voice';
import { DENSITY } from '../../chat/studioDesign';
import { resetSpeechForTests } from '../../../services/speech';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { AssistantMessage } from './MessageItem';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices, type FakeStudio } from './testing/fixtures';

beforeEach(() => {
  showDollarPrices();
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  resetUsageStatus();
});

const PHONE_320 = formFactorFor({ w: 320, h: 640, coarse: true });
const TABLET_1024 = formFactorFor({ w: 1024, h: 768, coarse: true });
const SIMPLE_ON = { simple: true } as Partial<StudioCaps> as StudioCaps;

const PG1 = { kind: 'page' as const, id: 'pg_1' };
const outfit = (doc: ComicDoc, value: string): DocOp => ({ op: 'character', id: 'c_maya', patch: { look: { ...doc.cast[0].look, outfit: value } } });

/** A turn over the sample comic: Maya gets a red jacket, the title changes, page 1 is redrawn and one step fails. The
 *  server writes the receipt in the turn's voice. */
const turn = (voice?: Voice) => {
  const start = normalizeDoc(makeSampleDoc());
  const castOps = [outfit(start, 'red jacket')];
  const afterCast = applyOps(start, castOps, 1);
  const briefOps: DocOp[] = [{ op: 'brief', patch: { title: 'Rooftop Run' } }];
  const afterBrief = applyOps(afterCast, briefOps, 1);
  const drawing = applyOps(afterBrief, [{ op: 'render', target: PG1, patch: { status: 'queued' } }], 1);
  const receipt = buildReceipt({
    commits: [
      { before: start, ops: castOps },
      { before: afterCast, ops: briefOps }
    ],
    draws: [{ target: PG1, prev: 'u/x/p/pg_1.webp' }],
    doc: drawing,
    steps: [
      { label: 'Updating the cast', ok: true },
      { label: 'Updating the story', ok: true },
      { label: 'Lettering page 2', ok: false }
    ],
    voice
  })!;
  const landed = applyOps(drawing, [{ op: 'render', target: PG1, patch: { status: 'ready', asset: { path: 'u/x/p/pg_1-v2.webp', source: 'generated', at: 2 } } }], 2);
  return { start, drawing, landed, receipt };
};

const reply = (receipt: Receipt): Msg => ({ id: 'a1', role: 'assistant', text: 'Maya has a red jacket now, so she stands out on the rooftops.', at: 1, receipt });

const at = (ff: ReturnType<typeof formFactorFor>, studio: FakeStudio, msg: Msg, props: Partial<React.ComponentProps<typeof AssistantMessage>> = {}) =>
  render(
    <FormFactorProvider value={ff}>
      <AssistantMessage msg={msg} studio={studio} rating="latest" {...props} />
    </FormFactorProvider>
  );

const withDoc = (doc: ComicDoc, msg: Msg): ComicDoc => ({ ...doc, conversation: [msg] });
const row = () => screen.getByRole('button', { name: /Changed 3 things/ });

describe('ReceiptRow on a tablet (1024 px)', () => {
  it('shares one row with the rating and opens Details inline: each change, its Undo, and the steps', () => {
    const { landed, receipt } = turn();
    const msg = reply(receipt);
    const studio = makeFakeStudio({ doc: withDoc(landed, msg) });
    at(TABLET_1024, studio, msg);
    const shared = document.querySelector('[data-receipt-row="a1"]') as HTMLElement;
    expect(within(shared).getByRole('group', { name: 'Rate this reply' })).toBeInTheDocument();
    expect(row()).toHaveTextContent('Changed 3 things · 1 step couldn’t finish · Details');
    expect(row()).toHaveAttribute('aria-expanded', 'false');
    // A tablet row is not the phone's 44 px row (a coarse pointer still gets the touch height).
    expect(row().className.split(' ')).not.toContain(DENSITY.touch);
    expect(row().className.split(' ')).toContain(DENSITY.coarse);

    fireEvent.click(row());
    expect(row()).toHaveAttribute('aria-expanded', 'true');
    expect(row()).toHaveTextContent('Hide');
    const list = screen.getByRole('list', { name: 'What changed' });
    const items = within(list).getAllByRole('listitem');
    expect(items.map((li) => li.querySelector('p')?.textContent)).toEqual([
      'Cast · Maya’s outfit is now “red jacket”',
      'Story · Title is now “Rooftop Run”',
      'Drawing · New version of page 1'
    ]);
    expect(within(items[0]).getByRole('button', { name: 'Undo: Cast · Maya’s outfit is now “red jacket”' })).toBeInTheDocument();
    // A drawing has no money Undo: the redraw that landed offers its previous version.
    expect(within(items[2]).queryByRole('button', { name: /^Undo/ })).toBeNull();
    expect(within(items[2]).getByRole('button', { name: /Keep the previous version/ })).toBeInTheDocument();
    const steps = screen.getByRole('list', { name: 'Steps' });
    expect(within(steps).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Updating the cast · Done',
      'Updating the story · Done',
      'Lettering page 2 · Couldn’t finish'
    ]);
    // No amounts anywhere in it.
    expect(shared.textContent).not.toMatch(/\$|¢/);
  });

  it('Undo takes back that one change (a free, undoable patch), then reads Undone with a Redo', () => {
    const { landed, receipt } = turn();
    const msg = reply(receipt);
    const studio = makeFakeStudio({ doc: withDoc(landed, msg) });
    const { rerender } = at(TABLET_1024, studio, msg);
    fireEvent.click(row());
    const cast = receipt.items[0];
    fireEvent.click(screen.getByRole('button', { name: /^Undo: Cast/ }));
    expect(studio.patch).toHaveBeenCalledTimes(1);
    expect(studio.patch).toHaveBeenCalledWith(cast.undo, expect.objectContaining({ label: receiptUndoLabel(cast) }));
    expect(receiptUndoLabel(cast)).toBe('take back the cast change');

    // The patch landed: the cast item reads Undone with a Redo; the title stays as the Director left it.
    const undone = withDoc(applyOps(landed, cast.undo!, 3), msg);
    expect(undone.cast[0].look.outfit).toBeUndefined();
    expect(undone.brief.title).toBe('Rooftop Run');
    const next = makeFakeStudio({ doc: undone });
    rerender(
      <FormFactorProvider value={TABLET_1024}>
        <AssistantMessage msg={msg} studio={next} rating="latest" />
      </FormFactorProvider>
    );
    const item = document.querySelector('[data-receipt-item="character:c_maya"]') as HTMLElement;
    expect(item).toHaveAttribute('data-state', 'undone');
    expect(within(item).getByText('Undone.')).toBeInTheDocument();
    fireEvent.click(within(item).getByRole('button', { name: /^Redo: Cast/ }));
    expect(next.patch).toHaveBeenCalledWith(cast.check, expect.objectContaining({ label: 'bring back the cast change' }));
    // The story item is still live.
    expect(document.querySelector('[data-receipt-item="brief"]')).toHaveAttribute('data-state', 'live');
  });

  it('a change made since is never partly undone: it says so, and a press on a stale row does nothing', () => {
    const { landed, receipt } = turn();
    const msg = reply(receipt);
    // The creator renamed it again after the turn.
    const renamed = withDoc(applyOps(landed, [{ op: 'brief', patch: { title: 'Night Run' } }], 3), msg);
    const studio = makeFakeStudio({ doc: renamed });
    at(TABLET_1024, studio, msg);
    fireEvent.click(row());
    const story = document.querySelector('[data-receipt-item="brief"]') as HTMLElement;
    expect(story).toHaveAttribute('data-state', 'changed');
    expect(within(story).getByText('Changed since, so it can’t be undone here.')).toBeInTheDocument();
    expect(within(story).queryByRole('button')).toBeNull();

    // The row drew the cast item live, but the outfit changed (another tab) before the press: skipped.
    const cast = document.querySelector('[data-receipt-item="character:c_maya"]') as HTMLElement;
    const button = within(cast).getByRole('button', { name: /^Undo: Cast/ });
    studio.doc = withDoc(applyOps(landed, [outfit(landed, 'blue coat')], 4), msg);
    fireEvent.click(button);
    expect(studio.patch).not.toHaveBeenCalled();
  });

  it('Keep the previous version is the free restore_render of the picture page 1 had; focus lands on the line that says so', () => {
    const { landed, receipt } = turn();
    const msg = reply(receipt);
    const studio = makeFakeStudio({ doc: withDoc(landed, msg) });
    const { rerender } = at(TABLET_1024, studio, msg);
    fireEvent.click(row());
    fireEvent.click(screen.getByRole('button', { name: /Keep the previous version/ }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'restore_render', target: PG1, path: 'u/x/p/pg_1.webp' });
    expect(studio.patch).not.toHaveBeenCalled();
    // The previous picture is back: the button goes, and focus moves to the line saying so (read out as it lands).
    const kept = withDoc(applyOps(landed, [{ op: 'render_use', target: PG1, path: 'u/x/p/pg_1.webp', at: 3 }], 3), msg);
    rerender(
      <FormFactorProvider value={TABLET_1024}>
        <AssistantMessage msg={msg} studio={makeFakeStudio({ doc: kept })} rating="latest" />
      </FormFactorProvider>
    );
    const item = document.querySelector('[data-receipt-item="draw:page:pg_1"]') as HTMLElement;
    expect(item).toHaveAttribute('data-state', 'previous');
    expect(document.activeElement).toBe(within(item).getByText('Using the previous version.'));
  });

  it('a redraw drawn again since offers no way back past the newer picture', () => {
    const { landed, receipt } = turn();
    const msg = reply(receipt);
    const again = applyOps(landed, [{ op: 'render', target: PG1, patch: { status: 'ready', asset: { path: 'u/x/p/pg_1-v3.webp', source: 'generated', at: 5 } } }], 5);
    at(TABLET_1024, makeFakeStudio({ doc: withDoc(again, msg) }), msg);
    fireEvent.click(row());
    const item = document.querySelector('[data-receipt-item="draw:page:pg_1"]') as HTMLElement;
    expect(item).toHaveAttribute('data-state', 'changed');
    expect(within(item).getByText('Changed since.')).toBeInTheDocument();
    expect(within(item).queryByRole('button')).toBeNull();
  });

  it('tells a screen reader what a press did: Undone, Brought back, or that it could not save', () => {
    const { landed, receipt } = turn();
    const msg = reply(receipt);
    let cur = makeFakeStudio({ doc: withDoc(landed, msg) });
    const { rerender } = at(TABLET_1024, cur, msg);
    const show = (doc: ComicDoc) => {
      cur = makeFakeStudio({ doc: withDoc(doc, msg) });
      rerender(
        <FormFactorProvider value={TABLET_1024}>
          <AssistantMessage msg={msg} studio={cur} rating="latest" />
        </FormFactorProvider>
      );
    };
    fireEvent.click(row());
    const status = () => document.querySelector('[data-receipt-details] [role="status"]') as HTMLElement;
    // In the page, empty, before anything is pressed (so what it says next is read out).
    expect(status()).toBeInTheDocument();
    expect(status().textContent).toBe('');
    const cast = receipt.items[0];
    fireEvent.click(screen.getByRole('button', { name: /^Undo: Cast/ }));
    const undone = applyOps(landed, cast.undo!, 3);
    show(undone);
    expect(status()).toHaveTextContent('Undone.');
    fireEvent.click(screen.getByRole('button', { name: /^Redo: Cast/ }));
    show(applyOps(undone, cast.check!, 4));
    expect(status()).toHaveTextContent('Brought back.');
    // A save that fails says so, on the item and on the status line.
    fireEvent.click(screen.getByRole('button', { name: /^Undo: Cast/ }));
    const opts = cur.patch.mock.calls[0][1] as { onFailed: () => void };
    act(() => opts.onFailed());
    expect(status()).toHaveTextContent('Couldn’t save that. Try again.');
    expect(within(document.querySelector('[data-receipt-item="character:c_maya"]') as HTMLElement).getByText('Couldn’t save that. Try again.')).toBeInTheDocument();
  });

  it('the rating shares the line, and its note takes a full line of its own when it opens', () => {
    const { landed, receipt } = turn();
    const msg = reply(receipt);
    at(TABLET_1024, makeFakeStudio({ doc: withDoc(landed, msg) }), msg);
    const line = document.querySelector('[data-receipt-line]') as HTMLElement;
    expect(line.className.split(' ')).toContain('[&>[data-reply-rating=noting]]:basis-full');
    expect(line.querySelector(':scope > [data-reply-rating="idle"]')).not.toBeNull();
    fireEvent.click(within(line).getByRole('button', { name: 'Could be better' }));
    // Still on the shared line, now in the state that takes the full width.
    expect(line.querySelector(':scope > [data-reply-rating="noting"]')).not.toBeNull();
    expect(within(line).getByRole('textbox')).toBeInTheDocument();
  });

  it('Listen (fn-readaloud) sits on the same line, beside the rating: both are the line’s own items', () => {
    vi.stubGlobal('speechSynthesis', { getVoices: () => [{ name: 'Ava', lang: 'en-US', localService: true, default: true }], speak: vi.fn(), cancel: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() });
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
    resetSpeechForTests();
    try {
      const { landed, receipt } = turn();
      const msg = reply(receipt);
      at(TABLET_1024, makeFakeStudio({ doc: withDoc(landed, msg) }), msg);
      const line = document.querySelector('[data-receipt-line]') as HTMLElement;
      const listen = within(line).getByRole('button', { name: 'Listen' });
      // Direct items of the line, so the line's rule that gives an open rating note a full line still applies.
      expect(listen.parentElement?.parentElement).toBe(line);
      expect(line.querySelector(':scope > [data-reply-rating]')).not.toBeNull();
    } finally {
      vi.unstubAllGlobals();
      resetSpeechForTests();
    }
  });

  it('while the drawing is still under way the item says Drawing… with no button', () => {
    const { drawing, receipt } = turn();
    const msg = reply(receipt);
    at(TABLET_1024, makeFakeStudio({ doc: withDoc(drawing, msg) }), msg);
    fireEvent.click(row());
    const item = document.querySelector('[data-receipt-item="draw:page:pg_1"]') as HTMLElement;
    expect(within(item).getByText('Drawing…')).toBeInTheDocument();
    expect(within(item).queryByRole('button')).toBeNull();
  });

  it('a reply still streaming shows no receipt, and a reply with none keeps its rating as before', () => {
    const { landed, receipt } = turn();
    const msg = reply(receipt);
    at(TABLET_1024, makeFakeStudio({ doc: withDoc(landed, msg) }), msg, { streaming: true, draft: 'Maya has' });
    expect(screen.queryByRole('button', { name: /Changed/ })).toBeNull();
    cleanup();
    const plain: Msg = { id: 'a2', role: 'assistant', text: 'Maya is the lead.', at: 1 };
    at(TABLET_1024, makeFakeStudio({ doc: withDoc(landed, plain) }), plain);
    expect(screen.queryByRole('button', { name: /Changed/ })).toBeNull();
    expect(screen.getByRole('group', { name: 'Rate this reply' })).toBeInTheDocument();
  });
});

describe('ReceiptRow on a phone (320 px)', () => {
  it('is a 44 px row that opens a bottom sheet with the same Details', () => {
    const { landed, receipt } = turn();
    const msg = reply(receipt);
    const studio = makeFakeStudio({ doc: withDoc(landed, msg) });
    at(PHONE_320, studio, msg);
    expect(row().className.split(' ')).toContain(DENSITY.touch);
    expect(row()).toHaveAttribute('aria-haspopup', 'dialog');
    fireEvent.click(row());
    const sheet = screen.getByRole('dialog', { name: 'What changed' });
    expect(within(sheet).getAllByRole('listitem').length).toBeGreaterThanOrEqual(3);
    fireEvent.click(within(sheet).getByRole('button', { name: /^Undo: Story/ }));
    expect(studio.patch).toHaveBeenCalledWith(receipt.items[1].undo, expect.objectContaining({ label: 'take back the story change' }));
  });

  it('a young creator reads the studio words in everyday words (the server wrote them in the turn’s voice)', () => {
    const { landed, receipt } = turn('young');
    const msg = reply(receipt);
    const doc = { ...withDoc(landed, msg), settings: { ...landed.settings, voice: 'simple' as const } };
    at(PHONE_320, makeFakeStudio({ doc, caps: { ...SIMPLE_ON, youngCreator: true } as StudioCaps }), msg);
    fireEvent.click(row());
    const sheet = screen.getByRole('dialog', { name: 'What changed' });
    // "Lettering page 2" is the studio's step name; a young creator reads "Words page 2".
    expect(within(sheet).getByText('Words page 2')).toBeInTheDocument();
  });

  it('shows the stored words as written: a reply from another voice never reads half in one voice, half in another', () => {
    const { landed, receipt } = turn();
    const msg = reply(receipt);
    const doc = { ...withDoc(landed, msg), settings: { ...landed.settings, voice: 'simple' as const } };
    at(PHONE_320, makeFakeStudio({ doc, caps: { ...SIMPLE_ON, youngCreator: true } as StudioCaps }), msg);
    fireEvent.click(row());
    const sheet = screen.getByRole('dialog', { name: 'What changed' });
    // Target, label and step are the turn's own words, exactly as the reply above them was written.
    expect(within(sheet).getByText('Lettering page 2')).toBeInTheDocument();
    expect(within(sheet).getByText('Cast')).toBeInTheDocument();
  });
});

describe('one or two changes are the line itself', () => {
  /** A turn that only changed the words of the comic: `n` changes, no drawing, every step done. */
  const small = (n: 1 | 2, over: Partial<Receipt> = {}) => {
    const start = normalizeDoc(makeSampleDoc());
    const castOps = [outfit(start, 'red jacket')];
    const afterCast = applyOps(start, castOps, 1);
    const briefOps: DocOp[] = [{ op: 'brief', patch: { title: 'Rooftop Run' } }];
    const after = n === 2 ? applyOps(afterCast, briefOps, 1) : afterCast;
    const receipt = buildReceipt({
      commits: [{ before: start, ops: castOps }, ...(n === 2 ? [{ before: afterCast, ops: briefOps }] : [])],
      draws: [],
      doc: after,
      steps: [{ label: 'Updating the cast', ok: true }]
    })!;
    return { after, receipt: { ...receipt, ...over } };
  };

  it.each([['a phone', PHONE_320], ['a tablet', TABLET_1024]] as const)('on %s: the change and its Undo, nothing to open', (_name, ff) => {
    const { after, receipt } = small(1);
    const msg = reply(receipt);
    const studio = makeFakeStudio({ doc: withDoc(after, msg) });
    at(ff, studio, msg);
    expect(screen.queryByRole('button', { name: /Changed|Details/ })).toBeNull();
    const line = document.querySelector('[data-receipt-line]') as HTMLElement;
    expect(within(line).getByRole('list', { name: 'What changed' })).toHaveTextContent('Maya’s outfit is now “red jacket”');
    // The rating shares the line, as it does beside a longer receipt.
    expect(line.querySelector(':scope > [data-reply-rating]')).not.toBeNull();
    fireEvent.click(within(line).getByRole('button', { name: 'Undo: Cast · Maya’s outfit is now “red jacket”' }));
    expect(studio.patch).toHaveBeenCalledWith(receipt.items[0].undo, expect.objectContaining({ label: 'take back the cast change' }));
  });

  it('two changes keep an Undo each, and an undone one says so with a Redo', () => {
    const { after, receipt } = small(2);
    const msg = reply(receipt);
    const { rerender } = at(TABLET_1024, makeFakeStudio({ doc: withDoc(after, msg) }), msg);
    fireEvent.click(screen.getByRole('button', { name: /^Undo: Story/ }));
    const undone = applyOps(after, receipt.items[1].undo!, 3);
    rerender(
      <FormFactorProvider value={TABLET_1024}>
        <AssistantMessage msg={msg} studio={makeFakeStudio({ doc: withDoc(undone, msg) })} rating="latest" />
      </FormFactorProvider>
    );
    const story = document.querySelector('[data-receipt-item="brief"]') as HTMLElement;
    expect(within(story).getByText('Undone.')).toBeInTheDocument();
    expect(within(story).getByRole('button', { name: /^Redo: Story/ })).toBeInTheDocument();
    expect(document.querySelector('[data-receipt-line] [role="status"]')).toHaveTextContent('Undone.');
    expect(screen.getByRole('button', { name: /^Undo: Cast/ })).toBeInTheDocument();
  });

  it('a step that couldn’t finish, or changes left out of the list, keep the row and its Details', () => {
    const failed = small(1, { steps: [{ label: 'Lettering page 2', ok: false }] });
    const a1 = reply(failed.receipt);
    at(TABLET_1024, makeFakeStudio({ doc: withDoc(failed.after, a1) }), a1);
    expect(screen.getByRole('button', { name: /Changed 1 thing\s*·\s*1 step couldn’t finish\s*·\s*Details/ })).toBeInTheDocument();
    cleanup();
    const long = small(1, { more: 3 });
    const a2 = reply(long.receipt);
    at(TABLET_1024, makeFakeStudio({ doc: withDoc(long.after, a2) }), a2);
    expect(screen.getByRole('button', { name: /Details/ })).toBeInTheDocument();
  });
});
