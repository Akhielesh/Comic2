/** What a board says and offers once a researched trip is on it. */
import { describe, expect, it } from 'vitest';
import { sampleTripBoard } from '../../shared/trip/sample';
import type { TripBoardData } from '../../shared/trip/types';
import { blankData } from '../../shared/board/data/shapes';
import { summarizeDataset } from '../../shared/board/data/summarize';
import { findMarks, takeResearch, togglePick, tripFacts } from '../../shared/board/data/tripBoard';
import { TRIP_CHOICE, type Dataset, type TripBoardSaved } from '../../shared/board/data/types';
import { purposeOf } from '../../shared/board/purpose';
import { summarizeTile } from '../../shared/board/summarize';
import { sizeOf, sendsContent } from '../../shared/board/tileKinds';
import type { Board, TileSummaries } from '../../shared/board/types';
import { composeBrief } from './brief';
import { resolveTiles } from './resolveTiles';
import { retarget } from './retarget';
import { signalsFor } from './signals';
import { suggest, tripStop } from './suggest';
import { board, tile } from './testBoards';

const now = new Date('2027-01-02T12:00:00');
const saved = (start?: string, over: (b: TripBoardData) => void = () => undefined): TripBoardSaved => {
  const b = sampleTripBoard();
  over(b);
  const d = takeResearch(blankData('tripboard'), b);
  return start ? { ...d, choices: [{ id: TRIP_CHOICE, start, nights: b.brief.nights }] } : d;
};
const research = (d: TripBoardSaved) => d.research[0].payload;
const dataset = (d: TripBoardSaved): Dataset => ({ id: 'd1', kind: 'tripboard', title: 'Lisbon and Porto', data: d, rev: 1, updatedAt: '2027-01-01T00:00:00.000Z' }) as unknown as Dataset;
const page = tile('trip_board', {}, { id: 'trip', datasetId: 'd1', label: 'Lisbon and Porto' });
const own = (d: TripBoardSaved, more: Partial<Board> = {}) => {
  const c = d.choices[0];
  return board([page, ...(more.tiles ?? [])], { purpose: { kind: 'trip', subject: 'Lisbon and Porto', source: 'you', ...(c ? { start: c.start, end: '2027-04-16' } : {}) }, ...more, ...(more.tiles ? { tiles: [page, ...more.tiles] } : {}) });
};
const said = (d: TripBoardSaved, at = now): TileSummaries => ({ trip: summarizeDataset(dataset(d), undefined, at) });
const offers = (b: Board, s: TileSummaries, at = now) => suggest(b, s, signalsFor('nowhere'), at, { homeCurrency: 'USD' }).map((x) => x.title);

describe('the brief of a trip board', () => {
  it('says where, how soon, what it costs and how much is picked', () => {
    const d = togglePick(saved('2027-04-10'), research(saved()), 'stay-1').data;
    const { lead, parts } = composeBrief(own(d), said(d), signalsFor('nowhere'), now, { homeCurrency: 'USD' });
    expect(lead).toMatch(/^Lisbon and Porto in \d+ days\./);
    expect(lead).toMatch(/\$[\d,]+ to \$[\d,]+ .*1 picked\./);
    expect(parts.at(-1)?.tileId).toBe('trip');
  });
  it('says that the dates are open instead of counting down to dates nobody chose', () => {
    const d = saved();
    const { lead } = composeBrief(own(d), said(d), signalsFor('nowhere'), now, { homeCurrency: 'USD' });
    expect(lead).toMatch(/^Your trip to Lisbon and Porto\. The dates are not chosen yet/);
    expect(lead).not.toMatch(/in \d+ days/);
  });
});

describe('what a trip board is offered', () => {
  it('gets no forecast, exchange rate or indoor places while the trip is far off: the research has them', () => {
    const d = saved('2027-04-10');
    expect(offers(own(d), said(d))).toEqual([]);
  });
  it('gets the forecast of the first stop once the days are close enough to have one', () => {
    const d = saved('2027-04-10');
    const at = new Date('2027-04-06T12:00:00');
    expect(tripStop([{ tile: page, said: said(d, at).trip }], '2027-04-06')).toBe('Lisbon');
    expect(offers(own(d), said(d, at), at)).toContain('Add the weather in Lisbon');
  });
  it('is never shrunk because nobody opened it, nor moved because they did', () => {
    const d = saved('2027-04-10');
    const old = new Date(now.getTime() - 40 * 86_400_000).toISOString();
    const visits = Array.from({ length: 8 }, (_, i) => new Date(now.getTime() - (i + 1) * 86_400_000).toISOString());
    const rest = ['get_news', 'show_map', 'find_places', 'video_search'].map((tool, i) => tile(tool, { query: tool }, { id: `r${i}`, size: 'm' }));
    const b = { ...own(d), tiles: [...rest, page] };
    const tiles = Object.fromEntries(b.tiles.map((t) => [t.id, { firstSeenAt: old, opens: t.id === 'trip' ? visits.slice(0, 6) : [], failures: [], refreshes: [] }]));
    const signals = { ...signalsFor('nowhere'), visits, tiles } as unknown as ReturnType<typeof signalsFor>;
    const touched = suggest(b, said(d), signals, now, { homeCurrency: 'USD' }).flatMap((s) => s.ops).flatMap((o) => ('tileId' in o ? [o.tileId] : []));
    expect(touched).not.toContain('trip');
  });
});

describe('commands on a trip board', () => {
  it('does not turn the research into a trip somewhere else by swapping a word', () => {
    expect(retarget(own(saved('2027-04-10'), { tiles: [tile('get_weather', { location: 'Lisbon' }, { id: 'w' })] }), 'Madrid')).toBeNull();
    expect(retarget(board([tile('get_weather', { location: 'Lisbon' }, { id: 'w' })], { name: 'Trip to Lisbon' }), 'Madrid')).not.toBeNull();
  });
  it('knows it as the trip', () => {
    const found = resolveTiles('the trip', { tiles: [tile('get_news', { query: 'x' }, { id: 'n' }), { ...page, label: undefined }] });
    expect(JSON.stringify(found)).toContain('"trip"');
  });
});

describe('what a trip board is', () => {
  it('makes any board it is on a trip board, takes the whole width, and is never sent anywhere', () => {
    const d = saved('2027-04-10');
    expect(purposeOf(board([page]), said(d), now)).toMatchObject({ kind: 'trip', subject: 'Lisbon and Porto', start: '2027-04-10', end: '2027-04-16' });
    expect(sizeOf(tile('trip_board'))).toBe('xl');
    expect(sendsContent('trip_board')).toBe(false);
    expect(said(d).trip.private).toBe(true);
  });
  it('says its facts one by one, and only the ones it holds', () => {
    const d = saved('2027-04-10');
    const facts = Object.fromEntries(tripFacts(d, research(d), '2027-01-02').map((f) => [f.label, f.value]));
    expect(facts).toMatchObject({ Dates: 'Apr 10 to Apr 16', Starts: 'In 98 days', Picked: 'Nothing yet' });
    expect(Object.fromEntries(tripFacts(saved(), research(saved()), '2027-01-02').map((f) => [f.label, f.value]))).toMatchObject({ Dates: 'Not chosen yet' });
    expect(tripFacts(d, research(d), '2027-04-12')[1]).toEqual({ label: 'Today', value: 'Day 3 of 7' });
    expect(findMarks(d, research(d)).picked.size).toBe(0);
  });
  it('speaks for a card that was pinned as a picture', () => {
    const b = sampleTripBoard();
    const s = summarizeTile(tile('pinned_artifact', {}, { snapshot: { type: 'trip_board', data: b } }), { type: 'trip_board', data: b }, now);
    expect(s.headline).toMatch(/^Lisbon and Porto, 6 nights between .* dates not chosen yet/);
    // A card this version cannot read says nothing about dates or prices.
    expect(summarizeTile(tile('pinned_artifact'), { type: 'trip_board', data: { nothing: true } }, now)).not.toHaveProperty('dates');
  });
});
