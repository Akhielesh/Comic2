import { describe, expect, it } from 'vitest';
import { TRIP_TOOLKIT, tripGuidanceBlock } from './trip/tripGuidance.js';

const tools = ['plan_trip', ...TRIP_TOOLKIT];

describe('trip guidance', () => {
  const block = tripGuidanceBlock({ tools });

  it('plan_trip does the research, once, and the model writes no itinerary of its own', () => {
    expect(block).toContain('TRIP PLANNING');
    expect(block).toContain('call plan_trip once');
    expect(block).toContain('Never compose an itinerary yourself');
    expect(block).toContain('never write a fare, a timetable, an opening hour or a hotel price from memory');
  });

  it('asks at most 3 questions in one card, only when it changes the plan, then stops', () => {
    expect(block).toContain('at most 3 questions in one card');
    expect(block).toContain('they have not said to just plan it');
    expect(block).toContain('Do not call plan_trip in the same turn');
    expect(block).toContain('Never ask for a diet, a home city or a currency you already know');
    expect(tripGuidanceBlock({ tools: ['plan_trip'] })).not.toContain('ask_user');
  });

  it('no pile of widgets: the board has the map, the weather, the budget and the days', () => {
    expect(block).toContain('do not also call show_map, get_weather, render_packing_list, render_trip_budget or pin_live_board');
  });

  it('says which narrow question goes where', () => {
    expect(block).toContain('"flights Hyderabad to Tokyo in March") is still plan_trip');
    expect(block).toContain('"vegan food near Shibuya") is find_places');
  });

  it('after the board: a few sentences, the links, what is missing, one next step', () => {
    expect(block).toMatch(/2 to 4 sentences: why this plan suits them, the one or two links they need first, what could not be found, and one useful next step/);
    expect(block).toContain('stays missing');
  });

  it('speaks of the current trip only when there is one', () => {
    expect(block).not.toContain('CURRENT TRIP');
    const changed = tripGuidanceBlock({ tools, current: true });
    expect(changed).toContain('CURRENT TRIP');
    expect(changed).toContain('call plan_trip with only what changed');
  });

  it('with no planner on the table it promises nothing it cannot look up', () => {
    const none = tripGuidanceBlock({ tools: [] });
    expect(none).toContain('You cannot check fares');
    expect(none).not.toContain('plan_trip');
  });

  it('when it only may be a trip: one short paragraph, and the full rules once there is a trip on the board', () => {
    const maybe = tripGuidanceBlock({ tools: ['plan_trip'], maybe: true });
    expect(maybe).toContain('IF THAT IS WHAT THEY WANT');
    expect(maybe.length).toBeLessThan(700);
    expect(tripGuidanceBlock({ tools: [], maybe: true })).toBe('');
    expect(tripGuidanceBlock({ tools, maybe: true, current: true })).toContain('CURRENT TRIP');
  });

  it('rides on every call of the turn, so it stays short', () => {
    expect(tripGuidanceBlock({ tools, current: true }).length).toBeLessThan(4_000);
  });
});
