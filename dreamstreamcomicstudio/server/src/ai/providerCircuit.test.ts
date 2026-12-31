import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  markSharedKeyCapped,
  isSharedKeyCapped,
  sharedKeyCappedForMs,
  markProviderRefused,
  isProviderRefused,
  clearProviderRefused,
  __resetSharedKeyCircuit
} from './providerCircuit.js';
import { logger } from '../lib/logger.js';

describe('providerCircuit (shared platform-key breaker)', () => {
  beforeEach(() => {
    __resetSharedKeyCircuit();
  });
  afterEach(() => {
    vi.useRealTimers();
    __resetSharedKeyCircuit();
  });

  it('is closed by default', () => {
    expect(isSharedKeyCapped()).toBe(false);
    expect(sharedKeyCappedForMs()).toBe(0);
  });

  it('opens after a cap and reports remaining cooldown', () => {
    markSharedKeyCapped(10_000);
    expect(isSharedKeyCapped()).toBe(true);
    expect(sharedKeyCappedForMs()).toBeGreaterThan(0);
  });

  it('self-heals after the cooldown expires', () => {
    vi.useFakeTimers();
    markSharedKeyCapped(1000);
    expect(isSharedKeyCapped()).toBe(true);
    vi.advanceTimersByTime(1001);
    expect(isSharedKeyCapped()).toBe(false);
  });

  it('honors the SHARED_KEY_COOLDOWN_MS env override', () => {
    const prev = process.env.SHARED_KEY_COOLDOWN_MS;
    process.env.SHARED_KEY_COOLDOWN_MS = '5000';
    try {
      markSharedKeyCapped(); // no explicit ttl → uses the env override
      expect(sharedKeyCappedForMs()).toBeGreaterThan(3000);
      expect(sharedKeyCappedForMs()).toBeLessThanOrEqual(5000);
    } finally {
      if (prev === undefined) delete process.env.SHARED_KEY_COOLDOWN_MS;
      else process.env.SHARED_KEY_COOLDOWN_MS = prev;
    }
  });
});

describe('a provider that turned our own key down', () => {
  beforeEach(() => {
    __resetSharedKeyCircuit();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    __resetSharedKeyCircuit();
  });

  it('is passed over for a while, on its own, and the operator hears it once', () => {
    vi.useFakeTimers();
    const said = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    markProviderRefused('openai', 1000);
    markProviderRefused('openai', 1000);
    expect(isProviderRefused('openai')).toBe(true);
    expect(isProviderRefused('gemini')).toBe(false);
    expect(said).toHaveBeenCalledTimes(1);
    expect(said).toHaveBeenCalledWith('platform_provider_key_refused', expect.objectContaining({ provider: 'openai' }));
    vi.advanceTimersByTime(1001);
    expect(isProviderRefused('openai')).toBe(false);
  });

  it('is asked again as soon as it has answered', () => {
    vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    markProviderRefused('openai');
    clearProviderRefused('openai');
    expect(isProviderRefused('openai')).toBe(false);
  });
});
