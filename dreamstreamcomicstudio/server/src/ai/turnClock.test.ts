// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createTurnClock, turnClockLimits } from './turnClock.js';

const at = (limits = { softMs: 150_000, hardMs: 240_000 }) => {
  let now = 1_000;
  return { clock: createTurnClock(limits, () => now), pass: (ms: number) => (now += ms) };
};

describe('createTurnClock', () => {
  it('rounds start until the soft limit', () => {
    const { clock, pass } = at();
    expect(clock.roundFits(0)).toBe(true);
    pass(120_000);
    expect(clock.roundFits(8)).toBe(true);
    expect(clock.nearlyUp()).toBe(true);
    pass(30_000);
    expect(clock.roundFits(9)).toBe(false);
  });
  it('and not when a round as slow as the others would not leave time to write', () => {
    const { clock, pass } = at();
    pass(120_000);
    expect(clock.roundFits(1)).toBe(false);
  });
  it('an agent run does not use up the turn', () => {
    const { clock, pass } = at();
    pass(400_000);
    clock.skip(395_000);
    expect(clock.elapsed()).toBe(5_000);
    expect(clock.roundFits(1)).toBe(true);
  });
  it('a lookup gets what is left, never less than a few seconds; one without a limit keeps none', () => {
    const { clock, pass } = at();
    expect(clock.toolMs(12_000)).toBe(12_000);
    pass(205_000);
    expect(clock.toolMs(90_000)).toBe(10_000);
    pass(60_000);
    expect(clock.toolMs(90_000)).toBe(5_000);
    expect(clock.toolMs(undefined)).toBeUndefined();
    expect(clock.closingMs()).toBe(25_000);
  });
});

it('limits come from the environment, and the hard one always leaves room to write', () => {
  expect(turnClockLimits({})).toEqual({ softMs: 150_000, hardMs: 240_000 });
  expect(turnClockLimits({ CHAT_TURN_SOFT_MS: '300000', CHAT_TURN_HARD_MS: '10' })).toEqual({ softMs: 300_000, hardMs: 325_000 });
  expect(turnClockLimits({ CHAT_TURN_SOFT_MS: 'soon' })).toEqual({ softMs: 150_000, hardMs: 240_000 });
});
