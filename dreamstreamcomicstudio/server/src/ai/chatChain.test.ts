// @vitest-environment node
// The chain's own rules: one model at a time, in order, and when it must not go on.
import { describe, expect, it, vi } from 'vitest';
import { chainSteps, firstTokenDeadlineMs, runModelChain, type ChainStep } from './chatChain.js';
import { TurnStoppedError } from './abort.js';
import { vendorHttpError } from './providers/errors.js';

const steps: ChainStep[] = ['a', 'b', 'c', 'd'].map((model) => ({ provider: 'openrouter', model }));
const down = () => vendorHttpError('X', '/p', 503, '', 'overloaded');
const ok = (model: string) => ({ text: 'ok', model, usage: {} });

describe('runModelChain', () => {
  it('never has two attempts running, and stops at maxAttempts', async () => {
    let running = 0;
    let most = 0;
    const call = vi.fn(async () => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 5));
      running -= 1;
      throw down();
    });
    await expect(runModelChain(steps, { maxAttempts: 3 }, call)).rejects.toThrow(/503/);
    expect(call).toHaveBeenCalledTimes(3);
    expect(most).toBe(1);
  });

  it('only a step with a model behind it gets the first-token deadline', async () => {
    const seen: (number | undefined)[] = [];
    await runModelChain(steps.slice(0, 2), { maxAttempts: 3, firstTokenMs: 8_000 }, async (step, opts) => {
      seen.push(opts.firstTokenMs);
      if (step.model === 'a') throw down();
      return ok(step.model);
    });
    expect(seen).toEqual([8_000, undefined]);
  });

  it('a stop ends it: no switch, no attempt recorded', async () => {
    const onAttempt = vi.fn();
    const call = vi.fn(async () => {
      throw new TurnStoppedError({ cutInFlight: true });
    });
    await expect(runModelChain(steps, { maxAttempts: 3 }, call, { onAttempt })).rejects.toBeInstanceOf(TurnStoppedError);
    expect(call).toHaveBeenCalledTimes(1);
    expect(onAttempt).not.toHaveBeenCalled();
  });

  it('a stop while the next model is being priced asks nobody', async () => {
    const stop = new AbortController();
    const call = vi.fn(async () => {
      throw down();
    });
    const canSpend = async () => {
      stop.abort();
      return true;
    };
    await expect(runModelChain(steps, { maxAttempts: 3 }, call, { canSpend }, stop.signal)).rejects.toBeInstanceOf(TurnStoppedError);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('a service that is down hands over: the rest of its models are not asked', async () => {
    const call = vi.fn(async () => {
      throw down();
    });
    const handOver = vi.fn(async () => true);
    await expect(runModelChain(steps, { maxAttempts: 3 }, call, { handOver })).rejects.toThrow(/503/);
    expect(call).toHaveBeenCalledTimes(1);
    expect(handOver).toHaveBeenCalledWith(expect.anything(), 'MODEL_OVERLOADED');
  });

  it('says who did not answer and why before the next model starts', async () => {
    const order: string[] = [];
    const out = await runModelChain(
      steps,
      { maxAttempts: 2 },
      async (step) => {
        order.push(`ask ${step.model}`);
        if (step.model === 'a') throw down();
        return ok(step.model);
      },
      { onStatus: (e) => order.push(`${e.phase} ${e.from} to ${e.model}: ${e.reason}`) }
    );
    expect(order).toEqual(['ask a', 'switching a to b: MODEL_OVERLOADED', 'ask b']);
    expect(out.index).toBe(1);
  });
});

describe('a model the vendor passed over inside one request', () => {
  const list: ChainStep[] = [{ provider: 'openrouter', model: 'a', models: ['a', 'b', 'c'] }, { provider: 'openrouter', model: 'b' }];
  const answeredBy = async (model: string, from = list) => {
    const passed: string[] = [];
    const attempts: string[] = [];
    await runModelChain(from, { maxAttempts: 2 }, async () => ok(model), {
      onAttempt: (a) => attempts.push(`${a.model} ${a.ok}`),
      onPassedOver: (m) => passed.push(m)
    });
    return { passed, attempts };
  };

  it('is told apart from the one that answered, and is not an attempt', async () => {
    expect(await answeredBy('b')).toEqual({ passed: ['a'], attempts: ['b true'] });
    expect(await answeredBy('c')).toEqual({ passed: ['a', 'b'], attempts: ['c true'] });
  });

  it('a dated name, a router’s own pick and a request without a list say nothing', async () => {
    expect((await answeredBy('a-2026-05-01')).passed).toEqual([]);
    expect((await answeredBy('vendor/picked')).passed).toEqual([]);
    expect((await answeredBy('b', [{ provider: 'openrouter', model: 'a' }])).passed).toEqual([]);
  });
});

describe('chainSteps', () => {
  it('the planned model with its routing list, then each other id once', () => {
    expect(chainSteps({ provider: 'openrouter', model: 'a', models: ['a', 'b', 'c'], fallbackModel: 'c' })).toEqual([
      { provider: 'openrouter', model: 'a', models: ['a', 'b', 'c'] },
      { provider: 'openrouter', model: 'b' },
      { provider: 'openrouter', model: 'c' }
    ]);
  });
  it('a direct provider has only the chosen model', () => {
    expect(chainSteps({ provider: 'anthropic', model: 'claude-x', fallbackModel: 'c' })).toHaveLength(1);
  });
});

describe('firstTokenDeadlineMs', () => {
  const base = { model: 'acme/strong', userText: 'Go through both proposals in detail and write up the risks of each', reasoning: false, autoRouted: true, webSearch: false };
  it('is short for quick questions, longer for strong, pinned and reasoning models', () => {
    expect(firstTokenDeadlineMs({ ...base, userText: 'hi' })).toBe(8_000);
    expect(firstTokenDeadlineMs(base)).toBe(15_000);
    expect(firstTokenDeadlineMs({ ...base, autoRouted: false })).toBe(20_000);
    expect(firstTokenDeadlineMs({ ...base, reasoning: true })).toBe(45_000);
    expect(firstTokenDeadlineMs({ ...base, model: 'deepseek/deepseek-r1' })).toBe(45_000);
  });
});
