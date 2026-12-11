// PUB-5 "Out on Friday", the owner's side: the When step (only once scheduling is on; a kid gets day chips only), the
// Schedule button and the request it sends, the live link's Release row (Release now, Change, Cancel), the status line,
// and the Library's Coming soon shelf. Synthetic comics and fixed clocks only; nothing here calls /api on a timer.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PublicationOwnerView } from '../../../shared/comic/publication';
import { makeSampleDoc } from '../conversation/testing/fixtures';
import { PublishPanel } from './PublishPanel';
import { ReleaseRow } from './ReleaseRow';
import { WhenPicker } from './WhenPicker';
import { statusLine } from './shareModel';
import { ComingSoonShelf, comingSoonCardOf, type ComingSoonCard } from '../library/ComingSoonShelf';

afterEach(cleanup);

const NOW = Date.UTC(2026, 11, 11, 10, 0); // a Friday morning in London
const LONDON = 'Europe/London';

const readyView = (over: Partial<PublicationOwnerView> = {}): PublicationOwnerView =>
  ({
    status: 'unpublished',
    visibility: 'private',
    languages: ['en'],
    allowDownload: true,
    allowEmbed: true,
    showCreator: false,
    behind: false,
    readiness: {
      ok: true,
      drawnPages: 3,
      plannedPages: 3,
      missing: [],
      stalePages: [],
      safety: { status: 'cleared', blockedPages: [], reasons: [] },
      languages: [{ lang: 'en', publishable: true, blocking: [] }]
    },
    ...over
  }) as unknown as PublicationOwnerView;

describe('the When step', () => {
  it('is not there while scheduling is off, and the publish sends no time', () => {
    const onPublish = vi.fn();
    render(<PublishPanel doc={makeSampleDoc()} view={readyView()} visibility="unlisted" onPublish={onPublish} />);
    expect(screen.queryByText('When')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(onPublish.mock.calls[0][0]).not.toHaveProperty('releaseAt');
  });

  it('a day chip turns Publish into "Schedule · …" and the request carries the time and the zone', () => {
    const onPublish = vi.fn();
    render(<PublishPanel doc={makeSampleDoc()} view={readyView()} visibility="unlisted" onPublish={onPublish} when={{ now: NOW, tz: LONDON }} />);
    const toggle = screen.getByRole('button', { name: /When/ });
    if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle);
    expect(screen.getByRole('radio', { name: 'Release now' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Your time · Europe/London')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /^Sunday 13 December at 9:00 am/ }));
    const button = screen.getByRole('button', { name: 'Schedule · Sun 13 Dec, 9:00 am' });
    fireEvent.click(button);
    expect(onPublish.mock.calls[0][0]).toMatchObject({ visibility: 'unlisted', releaseAt: Date.UTC(2026, 11, 13, 9, 0), releaseTz: LONDON });
  });

  it('a kid gets Now and the days: no Tonight, no times, no pickers', () => {
    render(<WhenPicker value={null} onChange={() => undefined} now={NOW} tz={LONDON} kids />);
    const radios = screen.getAllByRole('radio').map((r) => r.textContent);
    expect(radios[0]).toBe('Now');
    expect(radios.join(' ')).not.toMatch(/Tonight|am|pm/);
    expect(screen.queryByRole('button', { name: /Pick a day and time/ })).toBeNull();
  });

  it('the pickers take a day and time in the person’s zone, and say why one is refused', () => {
    const onChange = vi.fn();
    render(<WhenPicker value={null} onChange={onChange} now={NOW} tz="America/New_York" />);
    fireEvent.click(screen.getByRole('button', { name: /Pick a day and time/ }));
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '2026-12-18' } });
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '18:00' } });
    expect(onChange).toHaveBeenLastCalledWith(Date.UTC(2026, 11, 18, 23, 0));
    onChange.mockClear();
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '2027-06-01' } });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Pick a time within the next 60 days.');
  });
});

describe('a scheduled link in the Share sheet', () => {
  const at = Date.UTC(2026, 11, 11, 17, 0);
  it('says when, releases now, moves the time, and cancels through the sheet’s own confirm', () => {
    const onReleaseNow = vi.fn();
    const onChange = vi.fn();
    const onCancel = vi.fn();
    render(<ReleaseRow view={{ releaseAt: at, released: false }} tz={LONDON} now={NOW} onReleaseNow={onReleaseNow} onChange={onChange} onCancel={onCancel} />);
    expect(screen.getByText('Scheduled · Fri 5:00 pm')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Release now' }));
    expect(onReleaseNow).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    // Moving a release has no Now chip (Release now is its own button).
    expect(screen.queryByRole('radio', { name: 'Release now' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /^Tomorrow|^Saturday 12 December/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Move it' }));
    expect(onChange).toHaveBeenCalledWith(Date.UTC(2026, 11, 12, 9, 0));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('is gone once the comic is out, and the status line says Scheduled until then', () => {
    const { container } = render(<ReleaseRow view={{ releaseAt: at, released: true }} tz={LONDON} now={at + 1} onReleaseNow={() => undefined} onChange={() => undefined} onCancel={() => undefined} />);
    expect(container.innerHTML).toBe('');
    const view = { slug: 'AbCdEfGhIjKlMnOpQ', status: 'live', visibility: 'unlisted', releaseAt: at } as unknown as PublicationOwnerView;
    expect(statusLine(view, null, NOW, LONDON).label).toBe('Scheduled · Fri 5:00 pm · Link only');
    expect(statusLine(view, null, at + 1, LONDON).label).toBe('Published · Link only');
  });
});

describe('the Library’s Coming soon shelf', () => {
  const card = (n: number, rating: ComingSoonCard['rating'], releaseAt = Date.UTC(2026, 11, 18, 18)): ComingSoonCard => ({ id: `p${n}`, slug: `Soon${String(n).padStart(13, '0')}`, name: `Soon ${n}`, releaseAt, rating });

  it('reads rows defensively (the time arrives as text from PostgREST)', () => {
    expect(comingSoonCardOf({ id: 'a', shareSlug: 'AbCdEfGhIjKlMnOpQ', name: 'A', releaseAt: '1797616800000', content_rating: 'PG' })).toMatchObject({ releaseAt: 1797616800000, rating: 'PG' });
    expect(comingSoonCardOf({ id: 'a', shareSlug: 'bad', releaseAt: 1797616800000 })).toBeNull();
    expect(comingSoonCardOf({ id: 'a', shareSlug: 'AbCdEfGhIjKlMnOpQ', releaseAt: 'soon' })).toBeNull();
  });

  it('loads once, says when each comes out, keeps a kids Library to G and PG, and renders nothing when empty', async () => {
    const load = vi.fn(async () => [card(1, 'PG'), card(2, 'PG-13')]);
    const { rerender } = render(<ComingSoonShelf load={load} />);
    expect(await screen.findByRole('heading', { name: 'Coming soon' })).toBeInTheDocument();
    expect(screen.getAllByText(/^Out Fri 18 Dec$/)).toHaveLength(2);
    rerender(<ComingSoonShelf load={load} kidsOnly />);
    await waitFor(() => expect(screen.queryByText('Soon 2')).toBeNull());
    expect(screen.getByText('Soon 1')).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
    cleanup();
    const empty = render(<ComingSoonShelf load={async () => []} />);
    await act(async () => undefined);
    expect(empty.container.innerHTML).toBe('');
  });
});
