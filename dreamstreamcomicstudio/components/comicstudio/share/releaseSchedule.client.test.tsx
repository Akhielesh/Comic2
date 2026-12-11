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
import { PublishedMoment } from '../publish/PublishedMoment';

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

  it('from 768 px a small month preview marks the chosen day and the series’ usual day (decorative: the chips say it all)', () => {
    const sunday = Date.UTC(2026, 11, 13, 9, 0);
    render(<WhenPicker value={sunday} onChange={() => undefined} now={NOW} tz={LONDON} rhythm={{ every: 'week', weekday: 5, hour: 17, tz: LONDON }} />);
    const preview = document.querySelector('[data-month-preview]')!;
    expect(preview).toHaveAttribute('aria-hidden', 'true');
    expect(preview.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(preview.className).toMatch(/(^|\s)md:block(\s|$)/);
    expect(preview.className).toMatch(/(^|\s)compact-h:hidden(\s|$)/);
    expect(preview).toHaveTextContent('December 2026');
    expect(preview.querySelector('[data-chosen]')).toHaveTextContent('13');
    // Friday the 11th is today, before 5 pm: the usual day is today's 5 pm slot.
    expect(preview.querySelector('[data-day="11"]')!.className).toMatch(/decoration-dotted/);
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

describe('the published moment after a scheduled publish', () => {
  const live = (over: Partial<PublicationOwnerView>): PublicationOwnerView =>
    readyView({ status: 'live', visibility: 'public', slug: 'AbCdEfGhIjKlMnOpQ', url: 'https://comics.dreamstreamstudio.ai/c/AbCdEfGhIjKlMnOpQ', ...over });

  it('says when it comes out and that the link shows Coming soon until then, never that it is in the Library', () => {
    const at = Date.now() + 7 * 86_400_000;
    const { unmount } = render(<PublishedMoment view={live({ releaseAt: at, released: false })} title="Moon Pirates" onDone={() => undefined} />);
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(/^Scheduled · \w{3} \d{1,2} \w{3}, \d{1,2}:\d{2} (am|pm)/);
    expect(screen.getByText(/Until then the link shows a Coming soon page.*joins the Library when it comes out\. Share it now\./)).toBeInTheDocument();
    expect(screen.queryByText('It’s in the Library')).toBeNull();
    expect(screen.queryByText(/Anyone you send the link to can read it/)).toBeNull();
    unmount();
    // Out already (or never scheduled): the usual moment.
    render(<PublishedMoment view={live({ releaseAt: Date.now() - 1000, released: true })} title="Moon Pirates" onDone={() => undefined} />);
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('It’s in the Library');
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

describe('a series’ rhythm (Release one a week)', () => {
  it('schedules the drawn issues one per Friday 5 pm, one publish at a time, and says how each went', async () => {
    const { SeriesRhythm } = await import('../sets/SeriesRhythm');
    const order: string[] = [];
    const publish = vi.fn(async (id: string, _request: { releaseAt?: number | null }) => {
      order.push(id);
      if (id === 'b') throw new Error('Page 2 didn’t pass the check.');
      return null;
    });
    const onDone = vi.fn();
    render(
      <SeriesRhythm
        rhythm={{ every: 'week', weekday: 5, hour: 17, tz: LONDON }}
        showUpcoming
        ready={[
          { projectId: 'a', n: 2, name: 'Two' },
          { projectId: 'b', n: 3, name: 'Three' },
          { projectId: 'c', n: 4, name: 'Four' }
        ]}
        visibility="unlisted"
        tz={LONDON}
        now={NOW}
        onRhythm={() => undefined}
        onShowUpcoming={() => undefined}
        publish={publish}
        onDone={onDone}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Release one a week' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(order).toEqual(['a', 'b', 'c']);
    expect(publish.mock.calls.map((c) => c[1].releaseAt)).toEqual([Date.UTC(2026, 11, 11, 17), Date.UTC(2026, 11, 18, 17), Date.UTC(2026, 11, 25, 17)]);
    expect(publish.mock.calls[0][1]).toMatchObject({ visibility: 'unlisted', releaseTz: LONDON });
    expect(screen.getByText(/Issue 2 · Scheduled · Fri 5:00 pm/)).toBeInTheDocument();
    expect(screen.getByText(/Issue 3 · Page 2 didn’t pass the check\./)).toBeInTheDocument();
    expect(screen.getByText(/Issue 4 · Scheduled · Fri 25 Dec, 5:00 pm/)).toBeInTheDocument();
  });

  it('a handmade issue is never published from here (the batch flag lets the server refuse it); the next issue takes its slot', async () => {
    const { SeriesRhythm, HANDMADE_WORDS } = await import('../sets/SeriesRhythm');
    const publish = vi.fn(async (id: string, _request: { releaseAt?: number | null; fromCollection?: true }) => {
      if (id === 'hm') throw Object.assign(new Error('A handmade book is published from its own Share sheet.'), { code: 'HANDMADE', status: 409 });
      return null;
    });
    const onDone = vi.fn();
    render(
      <SeriesRhythm
        rhythm={{ every: 'week', weekday: 5, hour: 17, tz: LONDON }}
        showUpcoming
        ready={[
          { projectId: 'hm', n: 2, name: 'Our book' },
          { projectId: 'c', n: 3, name: 'Three' }
        ]}
        visibility="public"
        tz={LONDON}
        now={NOW}
        onRhythm={() => undefined}
        onShowUpcoming={() => undefined}
        publish={publish}
        onDone={onDone}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Release one a week' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(publish.mock.calls.every((c) => c[1].fromCollection === true)).toBe(true);
    expect(publish.mock.calls.map((c) => [c[0], c[1].releaseAt])).toEqual([
      ['hm', Date.UTC(2026, 11, 11, 17)],
      ['c', Date.UTC(2026, 11, 11, 17)]
    ]);
    expect(screen.getByText(`Issue 2 · ${HANDMADE_WORDS}`)).toBeInTheDocument();
    expect(screen.getByText(/Issue 3 · Scheduled · Fri 5:00 pm/)).toBeInTheDocument();
  });

  it('turning the rhythm off and hiding issues still to come go through the callbacks', async () => {
    const { SeriesRhythm } = await import('../sets/SeriesRhythm');
    const onRhythm = vi.fn();
    const onShowUpcoming = vi.fn();
    render(<SeriesRhythm rhythm={{ every: 'week', weekday: 5, hour: 17 }} showUpcoming ready={[]} visibility="public" tz={LONDON} now={NOW} onRhythm={onRhythm} onShowUpcoming={onShowUpcoming} publish={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('How often'), { target: { value: '' } });
    expect(onRhythm).toHaveBeenCalledWith(null);
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '0' } });
    expect(onRhythm).toHaveBeenLastCalledWith({ every: 'week', weekday: 0, hour: 17, tz: LONDON });
    fireEvent.click(screen.getByRole('checkbox', { name: /Show issues still to come/ }));
    expect(onShowUpcoming).toHaveBeenCalledWith(false);
    expect(screen.queryByRole('button', { name: /Release one/ })).toBeNull();
  });
});

describe('the When chips are a radio group', () => {
  it('one tab stop; the arrows move the choice along the chips', () => {
    const onChange = vi.fn();
    const { rerender } = render(<WhenPicker value={null} onChange={onChange} now={NOW} tz={LONDON} />);
    const radios = screen.getAllByRole('radio');
    expect(radios.filter((r) => r.tabIndex === 0)).toHaveLength(1);
    fireEvent.keyDown(radios[0], { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith(Date.UTC(2026, 11, 11, 19));
    rerender(<WhenPicker value={Date.UTC(2026, 11, 11, 19)} onChange={onChange} now={NOW} tz={LONDON} />);
    fireEvent.keyDown(screen.getByRole('radio', { name: /Tonight/ }), { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});
