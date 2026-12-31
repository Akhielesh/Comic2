import { beforeEach, describe, expect, it } from 'vitest';
import type { ChatArtifact } from '../apiTypes';
import { sanitizeTripContext } from '../server/src/ai/trip/tripContext';
import { TRIP_CONTEXT_LIMITS } from '../shared/trip/context';
import { TRIP_CHOICE } from '../shared/board/data/types';
import { sampleTripBoard } from '../shared/trip/sample';
import type { TripBoardData } from '../shared/trip/types';
import { getDataset, writeRows } from './board/datasets';
import { resetTripBoardForTests, saveTripBoard, tripBoardFor } from './board/tripBoard';
import { newestTripBoard, savedTripChoices, tripContextOf } from './tripContext';

const card = (data: unknown): ChatArtifact => ({ type: 'trip_board', data });
const board = (over: Partial<TripBoardData> = {}): TripBoardData => ({ ...sampleTripBoard(), ...over });
const none = () => null;

beforeEach(() => {
  localStorage.clear();
  resetTripBoardForTests();
});

describe('the trip a chat is about', () => {
  it('is the newest trip board in it', () => {
    const turns = [{ artifacts: [card(board({ tripId: 'old' }))] }, {}, { artifacts: [card(board({ tripId: 'new' })), { type: 'weather', data: {} }] }, { artifacts: [] }];
    expect(newestTripBoard(turns)?.tripId).toBe('new');
    expect(tripContextOf(turns, none)).toMatchObject({ tripId: 'new', brief: { nights: 6 } });
  });

  it('is nothing in a chat without one, or with one that cannot be read', () => {
    expect(tripContextOf([], none)).toBeUndefined();
    expect(tripContextOf([{ artifacts: [{ type: 'itinerary', data: {} }, card({ v: 9 }), card(null)] }], none)).toBeUndefined();
  });

  it('carries the trip and none of the research, and the server reads it back whole', () => {
    const context = tripContextOf([{ artifacts: [card(board())] }], none)!;
    expect(Object.keys(context)).toEqual(['tripId', 'brief', 'air']);
    expect(JSON.stringify(context).length).toBeLessThan(3_000);
    expect(sanitizeTripContext(JSON.parse(JSON.stringify(context)))).toEqual(context);
  });

  it('adds the dates and names the person chose on the board', () => {
    const picked = Array.from({ length: 30 }, (_, i) => `Place ${i} ${'x'.repeat(200)}`);
    const context = tripContextOf([{ artifacts: [card(board())] }], () => ({ when: { start: '2027-05-04', nights: 7 }, picked }))!;
    expect(context.when).toEqual({ start: '2027-05-04', nights: 7 });
    expect(context.picked).toHaveLength(TRIP_CONTEXT_LIMITS.picked);
    expect(context.picked![0]).toHaveLength(TRIP_CONTEXT_LIMITS.word);
  });

  it('stays small: wishes go before the places, and a trip that still does not fit is not sent', () => {
    const long = Array.from({ length: 40 }, () => 'y'.repeat(300));
    const b = board();
    const big = { ...b, brief: { ...b.brief, title: 't'.repeat(7_000), interests: long, avoid: long, assumed: long } };
    const context = tripContextOf([{ artifacts: [card(big)] }], none)!;
    expect(JSON.stringify(context).length).toBeLessThanOrEqual(TRIP_CONTEXT_LIMITS.chars);
    expect(context.brief.stops).toHaveLength(2);
    expect(context.brief.interests).toEqual([]);
    const huge = { ...b, brief: { ...b.brief, dietNote: 'z'.repeat(20_000) } };
    expect(tripContextOf([{ artifacts: [card(huge)] }], none)).toBeUndefined();
  });
});

describe('what the person did on the saved board', () => {
  it('no saved board, nothing chosen', () => {
    expect(savedTripChoices('nobody')).toBeNull();
  });

  it('reads the dates and the picks from it, and leaves out dates nobody moved', async () => {
    const b = board();
    expect((await saveTripBoard(b)).status).toBe('saved');
    // The flight of the sample lands the next day, and the chat counts the nights from there.
    expect(savedTripChoices(b.tripId)).toEqual({ brief: b.brief, air: { lands: 1 } });

    const { datasetId } = tripBoardFor(b.tripId)!;
    const { togglePick } = await import('../shared/board/data/tripBoard');
    const stay = b.stays[0];
    writeRows<'tripboard'>(datasetId, (d) => ({ ...togglePick(d, b, stay.key).data, choices: [{ id: TRIP_CHOICE, start: '2027-05-04', nights: 6 }] }), 'test');
    const saved = getDataset(datasetId);
    expect(saved?.kind).toBe('tripboard');
    const context = tripContextOf([{ artifacts: [card(b)] }])!;
    expect(context.picked).toEqual([stay.name]);
    expect(context.when).toEqual({ start: '2027-05-04', nights: 6 });
    expect(sanitizeTripContext(context)).toEqual(context);
  });
});
