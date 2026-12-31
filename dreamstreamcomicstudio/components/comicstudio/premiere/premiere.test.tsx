// The premiere (fn-premiere): "Your comic is ready" plays once per comic. The host writes book.premieredAt once (off
// the undo stack) the first time every planned page is drawn, never again (not on a re-render, a replay, or a comic
// that already premiered), and waits while an approval or the page editor is open. One ink Read it (no spark, no
// price), a quiet Not now, Escape closes; reduced motion is a still frame with no fade. The owner's next steps at
// The End: grown-ups share, publish and (while the cover is undrawn) make a cover with its price; kids read again,
// hear it read and make another, with no Library and no price. Synthetic docs only.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { emptyRender, type ComicDoc } from '../../../shared/comic/doc';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import { doneSteps } from '../../../shared/comic/chipPolicy';
import { PREMIERE_SINCE } from '../../../shared/comic/finish';
import { kidsFinishFor } from '../../../shared/comic/voiceDoc';
import { makeSampleDoc, makeStudio } from '../board/__fixtures__/sampleDoc';
import { END_CARD_RECIPES } from '../immersive/EndCard';
import { PremiereNextSteps } from '../immersive/PremiereNextSteps';
import { OwnerPremiereSteps, coverToMake } from './OwnerPremiereSteps';
import { PREMIERE_READ, PremiereHost, premieredOps } from './PremiereHost';
import { PREMIERE_HEADING, PremiereLayer, premiereStillOf } from './PremiereLayer';

const AFTER = PREMIERE_SINCE + 86_400_000;

/** Every planned page (and the cover) drawn after the premiere shipped. */
const finished = (mutate?: (d: ComicDoc) => void): ComicDoc =>
  makeSampleDoc((d) => {
    d.pages = d.pages.map((p, i) => ({ ...p, render: { status: 'ready', history: [], asset: { path: `u/proj/pages/f${i}.png`, source: 'generated', at: AFTER + i, w: 1000, h: 1500 } } }));
    d.cover = { ...d.cover, render: { status: 'ready', history: [], asset: { path: 'u/proj/cover.png', source: 'generated', at: AFTER, w: 1000, h: 1500 } } };
    mutate?.(d);
  });

const MONEY = /\$|¢|% of|usage/i;

let reduce = false;
beforeEach(() => {
  reduce = false;
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce') ? reduce : false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }));
  vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('premiereDue → the host', () => {
  it('shows "Your comic is ready" and writes premieredAt once, off the undo stack', async () => {
    const doc = finished();
    const studio = makeStudio(doc);
    const { rerender } = render(<PremiereHost studio={studio} doc={doc} />);
    expect(await screen.findByRole('dialog', { name: PREMIERE_HEADING })).toBeInTheDocument();
    expect(studio.patch).toHaveBeenCalledTimes(1);
    const [ops, opts] = (studio.patch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(ops).toEqual([{ op: 'book', patch: { premieredAt: expect.any(Number) } }]);
    expect(opts).toEqual({ undo: false });
    // A re-render with the same doc, then the doc echoing the mark back: nothing more is written, the layer stays.
    rerender(<PremiereHost studio={studio} doc={{ ...doc }} />);
    const marked = { ...doc, book: { ...doc.book!, premieredAt: AFTER } };
    rerender(<PremiereHost studio={studio} doc={marked} />);
    expect(studio.patch).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog', { name: PREMIERE_HEADING })).toBeInTheDocument();
  });

  it('never plays for a comic that premiered on any device, an unfinished one, or a handmade book', () => {
    for (const doc of [
      finished((d) => (d.book = { ...d.book!, premieredAt: AFTER })),
      makeSampleDoc(),
      finished((d) => (d.handmade = { photos: [] } as unknown as ComicDoc['handmade']))
    ]) {
      const studio = makeStudio(doc);
      render(<PremiereHost studio={studio} doc={doc} />);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(studio.patch).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it('waits while an approval or the page editor is open, then plays', async () => {
    const gated = finished((d) => (d.gate = { id: 'g1', action: { type: 'render_cover' }, title: 'Cover', summary: '', estimateUsd: 0.07, imageCount: 1, model: 'x', createdAt: 0, status: 'open', reason: 'policy' }));
    const studio = makeStudio(gated);
    const { rerender } = render(<PremiereHost studio={studio} doc={gated} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    const open = { ...gated, gate: undefined };
    rerender(<PremiereHost studio={studio} doc={open} hold />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(studio.patch).not.toHaveBeenCalled();
    rerender(<PremiereHost studio={studio} doc={open} />);
    expect(await screen.findByRole('dialog', { name: PREMIERE_HEADING })).toBeInTheDocument();
    expect(studio.patch).toHaveBeenCalledTimes(1);
  });

  it('waits for a running plan of work to draw its cover, then plays once', async () => {
    // The last page landed; the plan's cover step is next (queued), the plan still running.
    const midPlan = finished((d) => {
      d.cover = { ...d.cover, render: { status: 'queued', history: [] } };
      d.workPlan = { id: 'wp_1', kind: 'run', status: 'running', steps: [], createdAt: AFTER };
    });
    const studio = makeStudio(midPlan);
    const { rerender } = render(<PremiereHost studio={studio} doc={midPlan} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    // The cover is drawing, the plan still running: still nothing.
    const drawing = { ...midPlan, cover: { ...midPlan.cover, render: { status: 'rendering' as const, history: [] } } };
    rerender(<PremiereHost studio={studio} doc={drawing} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(studio.patch).not.toHaveBeenCalled();
    // The cover drawn and the plan done: the premiere plays, with the cover as its still, and is marked once.
    const done = finished((d) => (d.workPlan = { id: 'wp_1', kind: 'run', status: 'done', steps: [], createdAt: AFTER }));
    rerender(<PremiereHost studio={studio} doc={done} />);
    const dialog = await screen.findByRole('dialog', { name: PREMIERE_HEADING });
    expect(dialog.querySelector('[data-part="premiere-still"]')?.getAttribute('src')).toContain('cover.png');
    rerender(<PremiereHost studio={studio} doc={{ ...done }} />);
    expect(studio.patch).toHaveBeenCalledTimes(1);
  });

  it('Read it opens the owner’s reader on the premiere; Not now and Escape only close', async () => {
    const doc = finished();
    const studio = makeStudio(doc, { runClientAction: vi.fn() });
    render(<PremiereHost studio={studio} doc={doc} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Read it' }));
    expect(studio.runClientAction).toHaveBeenCalledWith(PREMIERE_READ);
    expect(PREMIERE_READ).toEqual({ type: 'open_reader', immersive: true, intro: true, premiere: true });
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();
    const again = makeStudio(doc, { runClientAction: vi.fn() });
    render(<PremiereHost studio={again} doc={doc} />);
    fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(again.runClientAction).not.toHaveBeenCalled();
    expect(again.patch).toHaveBeenCalledTimes(1);
    expect(premieredOps(5)).toEqual([{ op: 'book', patch: { premieredAt: 5 } }]);
  });
});

describe('the layer', () => {
  it('one ink Read it: no spark, no price; focus starts on it and Tab stays inside', () => {
    const doc = finished();
    render(<PremiereLayer doc={doc} urlFor={(a) => (typeof a === 'string' ? a : a?.path)} onRead={vi.fn()} onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: PREMIERE_HEADING });
    expect(dialog.textContent).not.toMatch(MONEY);
    expect(dialog.querySelector('[data-variant="create"]')).toBeNull();
    const read = within(dialog).getByRole('button', { name: 'Read it' });
    expect(read).toHaveAttribute('data-variant', 'default');
    expect(document.activeElement).toBe(read);
    const notNow = within(dialog).getByRole('button', { name: 'Not now' });
    notNow.focus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(read);
    // The cover is the still; the title under the heading.
    expect(dialog.querySelector('img[data-part="premiere-still"]')?.getAttribute('src')).toBe(doc.cover.render.asset!.path);
    expect(within(dialog).getByText(doc.cover.title || doc.brief.title)).toBeInTheDocument();
  });

  it('moves with the ds recipes; under reduced motion it is a still frame, with no fade or rise', () => {
    const doc = finished();
    render(<PremiereLayer doc={doc} urlFor={() => undefined} onRead={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole('dialog').className).toContain('ds-fade-in');
    cleanup();
    reduce = true;
    render(<PremiereLayer doc={doc} urlFor={() => undefined} onRead={vi.fn()} onClose={vi.fn()} />);
    const still = screen.getByRole('dialog');
    expect(still).toHaveAttribute('data-reduced-motion');
    expect(still.className).not.toContain('ds-fade-in');
    // Nothing moves or fades under reduced motion (the layout smoke records an opacity transition as motion too):
    // drawn at full opacity from the first frame.
    expect(still.className).not.toMatch(/transition|animate-|opacity-0/);
    expect(still.querySelector('.ds-rise-in')).toBeNull();
  });

  it('a short screen can reach all of it: safe centring (never justify-center), the still beside the words when short', () => {
    render(<PremiereLayer doc={finished()} urlFor={(a) => (typeof a === 'string' ? a : a?.path)} onRead={vi.fn()} onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    // justify-center on a scroller pushes overflowing content above its start, out of reach (a phone on its side).
    expect(dialog.className).not.toContain('justify-center');
    expect(dialog.className).toContain('overflow-y-auto');
    const content = dialog.querySelector('[data-part="premiere-content"]') as HTMLElement;
    expect(content.className).toContain('my-auto');
    expect(content.className).toContain('compact-h:flex-row');
    expect(dialog.querySelector('[data-part="premiere-still"]')?.className).toContain('compact-h:max-w-[45%]');
  });

  it('the still is the drawn cover, else the first drawn page, never a blocked image', () => {
    const doc = finished((d) => (d.cover = { ...d.cover, render: emptyRender() }));
    expect(premiereStillOf(doc)?.path).toBe('u/proj/pages/f0.png');
    const blocked = finished((d) => {
      d.cover = { ...d.cover, render: emptyRender() };
      d.pages = d.pages.map((p) => ({ ...p, render: { ...p.render, asset: { ...p.render.asset!, safety: { quarantined: true, at: 1 } } } })) as ComicDoc['pages'];
    });
    expect(premiereStillOf(blocked)).toBeNull();
  });
});

describe('the owner’s next steps at The End', () => {
  it('grown-ups: share a private link, publish to the Library, read again; a cover price only while it is undrawn', () => {
    const onShare = vi.fn();
    const onDraw = vi.fn();
    render(<PremiereNextSteps kids={false} readAgain={vi.fn()} onShare={onShare} onPublish={onShare} cover={{ price: '7¢', onDraw }} />);
    fireEvent.click(screen.getByRole('button', { name: /Share a private link/ }));
    fireEvent.click(screen.getByRole('button', { name: /Publish to the Library/ }));
    expect(onShare).toHaveBeenCalledTimes(2);
    const make = screen.getByRole('button', { name: /Make a cover · 7¢/ });
    expect(make).toHaveAttribute('data-spend');
    fireEvent.click(make);
    expect(onDraw).toHaveBeenCalled();
    expect(screen.queryByText(/issue 2/i)).toBeNull();
    cleanup();
    render(<PremiereNextSteps kids={false} readAgain={vi.fn()} onShare={onShare} onPublish={onShare} cover={null} />);
    expect(screen.queryByRole('button', { name: /Make a cover/ })).toBeNull();
  });

  it('kids: Read it again · Read to me · Make another; no Library, no price, labels four words or fewer', () => {
    const readAgain = vi.fn();
    render(<PremiereNextSteps kids readAgain={readAgain} onShare={vi.fn()} onPublish={vi.fn()} cover={{ price: '7¢', onDraw: vi.fn() }} onReadToMe={vi.fn()} onMakeAnother={vi.fn()} />);
    const steps = document.querySelector('[data-part="premiere-steps"]') as HTMLElement;
    expect(steps.textContent).not.toMatch(/Library|Publish|Share|cover|¢|\$/i);
    const labels = within(steps).getAllByRole('button').map((b) => b.textContent!.trim());
    expect(labels).toEqual(['Read it again', 'Read to me', 'Make another']);
    for (const l of labels) expect(l.split(/\s+/).length).toBeLessThanOrEqual(4);
    fireEvent.click(screen.getByRole('button', { name: 'Read it again' }));
    expect(readAgain).toHaveBeenCalled();
  });

  it('a young creator hears it first: Read to me leads, filled, in the done chips’ one order (chipPolicy doneSteps)', () => {
    const readToMe = vi.fn();
    render(<PremiereNextSteps kids voice="young" readAgain={vi.fn()} onReadToMe={readToMe} onMakeAnother={vi.fn()} />);
    const steps = document.querySelector('[data-part="premiere-steps"]') as HTMLElement;
    const buttons = within(steps).getAllByRole('button');
    const labels = buttons.map((b) => b.textContent!.trim());
    expect(labels).toEqual(['Read to me', 'Read it again', 'Make another']);
    // The same order as the young done chips, from the one definition.
    expect(labels.map((l) => (l === 'Read it again' ? 'Read it' : l))).toEqual(doneSteps('young').map((s) => s.label));
    expect(buttons[0]).toHaveAttribute('data-primary');
    expect(buttons[0].className).toBe(END_CARD_RECIPES.filled);
    expect(buttons[1].className).toBe(END_CARD_RECIPES.outlined);
    expect(buttons[2].className).toBe(END_CARD_RECIPES.ghost);
    fireEvent.click(buttons[0]);
    expect(readToMe).toHaveBeenCalled();
    cleanup();
    // No voice for the book on this device: Read it again leads, filled.
    render(<PremiereNextSteps kids voice="young" readAgain={vi.fn()} onMakeAnother={vi.fn()} />);
    const without = within(document.querySelector('[data-part="premiere-steps"]') as HTMLElement).getAllByRole('button');
    expect(without.map((b) => b.textContent!.trim())).toEqual(['Read it again', 'Make another']);
    expect(without[0]).toHaveAttribute('data-primary');
    cleanup();
    // The simple voice reads first, as its done chips do.
    render(<PremiereNextSteps kids voice="simple" readAgain={vi.fn()} onReadToMe={vi.fn()} onMakeAnother={vi.fn()} />);
    const simple = within(document.querySelector('[data-part="premiere-steps"]') as HTMLElement).getAllByRole('button');
    expect(simple.map((b) => b.textContent!.trim())).toEqual(['Read it again', 'Read to me', 'Make another']);
    expect(doneSteps('simple').map((s) => s.label)).toEqual(['Read it', 'Read to me', 'Make another']);
  });

  it('grown-ups: Publish to the Library is its own step, not a second Share a private link', () => {
    const doc = finished();
    const onShare = vi.fn();
    const onPublish = vi.fn();
    render(<OwnerPremiereSteps studio={makeStudio(doc)} doc={doc} kids={false} readAgain={vi.fn()} onShare={onShare} onPublish={onPublish} onLeave={vi.fn()} fixedPrices />);
    fireEvent.click(screen.getByRole('button', { name: /Publish to the Library/ }));
    expect(onPublish).toHaveBeenCalledTimes(1);
    expect(onShare).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Share a private link/ }));
    expect(onShare).toHaveBeenCalledTimes(1);
    expect(onPublish).toHaveBeenCalledTimes(1);
  });

  it('the studio side: the cover price in ink from the board’s quote, sent as the board’s cover draw; kids never see it', () => {
    const doc = finished((d) => (d.cover = { ...d.cover, render: emptyRender() }));
    expect(coverToMake(doc)).toBe(true);
    expect(coverToMake(finished())).toBe(false);
    expect(coverToMake(finished((d) => (d.cover = { ...d.cover, render: { status: 'rendering', history: [] } })))).toBe(false);
    // "No cover" is a choice, not something still to make.
    expect(coverToMake({ ...doc, book: { titlePage: false, endPage: false, backCover: 'none', firstPageRight: true, uniformTrim: true, cover: 'none' } })).toBe(false);
    const studio = makeStudio(doc, { runClientAction: vi.fn() });
    const onLeave = vi.fn();
    render(<OwnerPremiereSteps studio={studio} doc={doc} kids={false} readAgain={vi.fn()} onShare={vi.fn()} onPublish={vi.fn()} onLeave={onLeave} />);
    const make = screen.getByRole('button', { name: /Make a cover · / });
    fireEvent.click(make);
    expect(onLeave).toHaveBeenCalled();
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_cover', quotedUsd: expect.any(Number) });
    expect((studio.act as ReturnType<typeof vi.fn>).mock.calls[0][0].quotedUsd).toBeGreaterThan(0);
    cleanup();
    const kidStudio = makeStudio(doc, { runClientAction: vi.fn(), caps: { ...DEFAULT_CAPS, youngCreator: true } });
    render(<OwnerPremiereSteps studio={kidStudio} doc={doc} kids readAgain={vi.fn()} onShare={vi.fn()} onPublish={vi.fn()} onLeave={onLeave} onReadToMe={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /Make a cover/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Make another' }));
    expect(kidStudio.runClientAction).toHaveBeenCalledWith({ type: 'new_comic' });
  });

  it('the kids’ steps follow the person and the voice', () => {
    expect(kidsFinishFor(true, null, 'balanced')).toBe(true);
    expect(kidsFinishFor(false, null, 'simple')).toBe(true);
    expect(kidsFinishFor(false, null, 'balanced')).toBe(false);
  });
});
