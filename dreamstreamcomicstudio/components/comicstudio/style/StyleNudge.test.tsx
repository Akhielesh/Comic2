// @vitest-environment jsdom
// The composer's "Draw my comic like these drawings? [Use my drawings]" (style-from-drawings.md), on synthetic comics:
// only for sent pictures the upload check read as drawings, only with the flag on and while they do not lead; Use moves
// them to Style and makes them lead in one free patch; Not now hides it; the handmade book's nudge goes first.
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComicDoc, RefAsset } from '../../../shared/comic/doc';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import { makeSampleDoc, makeStudio } from '../board/__fixtures__/sampleDoc';
import { StyleNudge } from './StyleNudge';

afterEach(cleanup);

const ON: StudioCaps = { ...DEFAULT_CAPS, styleSamples: true };
const pic = (path: string, photo?: boolean): RefAsset => ({ path, source: 'upload', at: 1, w: 800, h: 800, ...(photo === undefined ? {} : { photo }) });
const withInbox = (inbox: RefAsset[], edit: (d: ComicDoc) => void = () => undefined) =>
  makeSampleDoc((d) => {
    d.refInbox = inbox;
    d.style.refs = [];
    edit(d);
  });
const SENT = [{ path: 'u/inbox/a.png' }, { path: 'u/inbox/b.png' }];

describe('StyleNudge', () => {
  it('asks once drawings were sent, and Use my drawings moves them to Style and makes them lead', async () => {
    const doc = withInbox([pic('u/inbox/a.png', false), pic('u/inbox/b.png', false)]);
    const studio = makeStudio(doc, { caps: ON });
    const onTaken = vi.fn();
    render(<StyleNudge studio={studio} photos={SENT} onTaken={onTaken} />);
    expect(screen.getByText('Draw my comic like these drawings?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use my drawings' }));
    expect(studio.patch).toHaveBeenCalledWith(
      [
        { op: 'ref_transfer', from: { kind: 'inbox' }, to: { kind: 'style' }, path: 'u/inbox/a.png' },
        { op: 'ref_transfer', from: { kind: 'inbox' }, to: { kind: 'style' }, path: 'u/inbox/b.png' },
        { op: 'style_lead', lead: 'samples', strength: 'exact' }
      ],
      { label: 'Draw like your drawings' }
    );
    await waitFor(() => expect(onTaken).toHaveBeenCalledWith(['u/inbox/a.png', 'u/inbox/b.png']));
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('photos (and pictures the check said nothing about) are never offered', () => {
    const studio = makeStudio(withInbox([pic('u/inbox/a.png', true), pic('u/inbox/b.png')]), { caps: ON });
    const { container } = render(<StyleNudge studio={studio} photos={SENT} onTaken={vi.fn()} />);
    expect(container.innerHTML).toBe('');
  });

  it('flag off, or the drawings already lead: nothing', () => {
    const doc = withInbox([pic('u/inbox/a.png', false)]);
    const off = render(<StyleNudge studio={makeStudio(doc, { caps: DEFAULT_CAPS })} photos={SENT} onTaken={vi.fn()} />);
    expect(off.container.innerHTML).toBe('');
    off.unmount();
    const led = withInbox([pic('u/inbox/a.png', false)], (d) => (d.style.lead = 'samples'));
    const { container } = render(<StyleNudge studio={makeStudio(led, { caps: ON })} photos={SENT} onTaken={vi.fn()} />);
    expect(container.innerHTML).toBe('');
  });

  it('Not now hides it', () => {
    render(<StyleNudge studio={makeStudio(withInbox([pic('u/inbox/a.png', false)]), { caps: ON })} photos={SENT} onTaken={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByText('Draw my comic like these drawings?')).toBeNull();
  });

  it('a failed move says so and keeps the offer', async () => {
    const studio = makeStudio(withInbox([pic('u/inbox/a.png', false)]), { caps: ON, patch: vi.fn(async () => Promise.reject(new Error('offline'))) });
    const onTaken = vi.fn();
    render(<StyleNudge studio={studio} photos={SENT} onTaken={onTaken} />);
    fireEvent.click(screen.getByRole('button', { name: 'Use my drawings' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Your drawings couldn't be moved to Style. Try again.");
    expect(onTaken).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Use my drawings' })).toBeInTheDocument();
  });

  it('three or more pages and no pages yet: the handmade book’s nudge asks first', () => {
    const doc = withInbox([pic('u/inbox/a.png', false), pic('u/inbox/b.png', false), pic('u/inbox/c.png', false)], (d) => (d.pages = []));
    const { container } = render(<StyleNudge studio={makeStudio(doc, { caps: ON })} photos={[...SENT, { path: 'u/inbox/c.png' }]} onTaken={vi.fn()} />);
    expect(container.innerHTML).toBe('');
  });
});
