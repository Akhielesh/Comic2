// One saved trip, five places that name its total: the page, the tall tile, the plain tile, the headline and the costs
// that go into the person's own trip. They must say the same two numbers, before and after something is picked.
import React from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { blankData } from '../../../../shared/board/data/shapes';
import { savedView, takeResearch, togglePick, tripFacts, tripLine } from '../../../../shared/board/data/tripBoard';
import { picksToTrip } from '../../../../shared/board/data/tripPicks';
import type { TripBoardSaved } from '../../../../shared/board/data/types';
import { sampleTripBoard } from '../../../../shared/trip/sample';
import type { TripBoardData } from '../../../../shared/trip/types';
import type { TripBoardState } from '../../../../services/board/tripBoard';
import { NO_EDITS, type TripEdits } from '../../trip/contract';
import { TripBoardView } from '../../trip/TripBoardView';
import { TripGlance } from './TripGlance';

const saved = (b: TripBoardData, start: string, nights: number, picks: string[]): TripBoardSaved => ({
  ...picks.reduce((d, key) => togglePick(d, b, key).data, takeResearch(blankData('tripboard'), b)), choices: [{ id: 'when', start, nights }]
});
const digits = (text: string): string[] => [...text.matchAll(/\$([\d,]+)/g)].map((m) => m[1]);

const totals = (b: TripBoardData, start: string, nights: number, picks: string[]) => {
  const d = saved(b, start, nights, picks);
  const when = { start, nights };
  const edits: TripEdits = { ...NO_EDITS, picked: savedView(d, b).marks.picked };
  const page = render(<TripBoardView board={b} when={when} onWhen={vi.fn()} edits={edits} mode="page" />);
  const onPage = digits(page.container.querySelector('[data-budget-total] > :last-child')!.textContent!);
  page.unmount();
  const trip = { status: 'ready', board: b, when, dates: 'you', setWhen: vi.fn(), edits, lost: { picks: [], notes: [] }, locked: false, unsaved: false } as unknown as React.ComponentProps<typeof TripGlance>['trip'] & TripBoardState;
  const tile = render(<TripGlance trip={trip} saved={d} onOpen={vi.fn()} />);
  const inTile = digits([...tile.container.querySelectorAll('dt')].find((x) => /So far|In all/.test(x.textContent!))!.nextElementSibling!.textContent!);
  tile.unmount();
  const fact = digits(tripFacts(d, b, '2027-01-01').find((f) => /So far|In all/.test(f.label))!.value);
  const line = digits(tripLine(d, b, '2027-01-01').headline);
  const costs = picksToTrip(d, b, blankData('trip')).data.planned!;
  const sum = (['low', 'high'] as const).map((k) => costs.reduce((n, c) => n + c[k], 0));
  return { onPage, inTile, fact, line, sum };
};

describe('the total of a saved trip', () => {
  it.each([
    ['nothing picked', '2027-06-28', 6, []],
    ['a flight, a train and a room', '2027-06-28', 6, ['fly-stop', 'train', 'stay-1']],
    ['the same picks on longer dates in another month', '2027-05-10', 11, ['fly-stop', 'train', 'stay-1']],
    ['the dearest way and a ticket', '2027-06-20', 4, ['fly-direct', 'bus', 'sight-1']]
  ] as [string, string, number, string[]][])('is the same in all five places with %s', (_what, start, nights, picks) => {
    const { onPage, inTile, fact, line, sum } = totals(sampleTripBoard(), start, nights, picks);
    expect(onPage).toHaveLength(2);
    expect({ inTile, fact, line }).toEqual({ inTile: onPage, fact: onPage, line: onPage });
    // The costs are written down line by line, each rounded by itself.
    onPage.forEach((n, i) => expect(Math.abs(Number(n.replace(',', '')) - sum[i])).toBeLessThanOrEqual(2));
  });
});
