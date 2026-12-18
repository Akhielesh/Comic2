// The `model_outage` card (reliability.md §3/§5; models.md §3.6 G/H): a calm card with who/what, a money claim
// only when it is known (preflight: nothing ran; mid-run: only when the provider reported $0), a live status line
// with source and time, and real options. Switching only opens the picker (its confirm says consistency can be
// affected); "Wait and retry" asks the server to start the blocked action once, by itself, on the next request for the
// comic that finds the model back (dr-resume): the wait is on the card, nothing polls, and Check now reads on a tap.
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeDoc, type Card, type ComicDoc } from '../../../shared/comic/doc';
import type { HealthState, ModelHealth, OutageOption } from '../../../shared/comic/modelHealth';
import type { StudioAction } from '../../../shared/comic/ops';
import { CardRenderer } from '../conversation/cards/CardRenderer';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices, showUsagePrices } from '../conversation/testing/fixtures';
import { registeredCard } from '../features';
import { OutageCard } from './OutageCard';
import { __resetStatusStore, __setStatusFetcherForTests } from './statusStore';
import type { OutageCardFacts } from './options';

const NB21 = 'nano-banana-2.1';
const OR_MODEL = 'google/gemini-nano-banana-2.1';
const blocked: StudioAction = { type: 'render_style_options', quotedUsd: 0.13 };

const switchPro: OutageOption = {
  kind: 'switch_model',
  modelId: 'nano-banana-pro',
  nickname: 'Nano Banana Pro',
  usdPerImage: 0.1747,
  consistency: 'same_family',
  redrawCount: 3,
  redrawUsd: 0.5243
};

const outage = (extra: Partial<Extract<Card, { type: 'model_outage' }>> = {}): Extract<Card, { type: 'model_outage' }> => ({
  type: 'model_outage',
  id: 'card_out_1',
  modelId: NB21,
  options: [{ kind: 'wait_and_retry' }, { kind: 'add_key', route: 'gemini', label: 'Add a Gemini key to reach Nano Banana 2.1 directly' }, switchPro],
  blockedAction: blocked,
  ...extra
});

/** Our own last three calls were throttled (the breaker), on top of OpenRouter's public data. */
const healthOf = (state: HealthState, at = Date.now()): ModelHealth => ({
  modelId: NB21,
  state,
  checkedAt: at,
  routes: [
    {
      route: 'openrouter',
      model: OR_MODEL,
      state,
      ...(state === 'unknown'
        ? {}
        : { providers: [{ name: 'Google AI Studio', status: state === 'ok' ? 0 : -1, uptime30m: state === 'ok' ? 99 : 41, uptime1d: 93 }] }),
      ...(state === 'down' ? { reason: 'Our last 3 calls failed (RATE_LIMIT)', observed: { ok: 0, upstreamFailures: 3, lastCode: 'RATE_LIMIT', lastFailureAt: at - 30_000 } } : {}),
      ...(state === 'degraded' ? { reason: 'Retrying after 3 failed calls (RATE_LIMIT)', observed: { ok: 0, upstreamFailures: 3, lastCode: 'RATE_LIMIT', lastFailureAt: at - 150_000 } } : {}),
      checkedAt: at,
      source: state === 'unknown' ? 'none' : 'openrouter'
    }
  ]
});

/** OpenRouter alone says the only provider is failing (no call of ours failed): models.md §3.6 H. */
const publicDown = (at = Date.now()): ModelHealth => ({
  modelId: NB21,
  state: 'down',
  checkedAt: at,
  routes: [
    {
      route: 'openrouter',
      model: OR_MODEL,
      state: 'down',
      providers: [{ name: 'Google AI Studio', status: -1, uptime30m: 41, uptime1d: 93 }],
      reason: 'Every provider reports a problem',
      checkedAt: at,
      source: 'openrouter'
    }
  ]
});

let state: HealthState;
let answer: ((ids: readonly string[]) => ModelHealth[]) | null = null;
const fetcher = vi.fn(async (ids: readonly string[]) => (answer ? answer(ids) : ids.map(() => healthOf(state))));
/** The card with the facts the requested contract amendment adds (origin / chargedUsd). */
const withFacts = (card: Extract<Card, { type: 'model_outage' }>, facts: OutageCardFacts) => ({ ...card, ...facts }) as Extract<Card, { type: 'model_outage' }>;
const msg = { id: 'msg_1', role: 'assistant' as const, text: '', at: 1 };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(new Date('2026-10-22T16:52:00Z'));
  state = 'down';
  answer = null;
  fetcher.mockClear();
  __resetStatusStore();
  __setStatusFetcherForTests(fetcher);
  showDollarPrices();
});

afterEach(() => {
  __setStatusFetcherForTests(null);
  resetUsageStatus();
  vi.useRealTimers();
});

const flush = async (ms = 0) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

const renderCard = async (card: Extract<Card, { type: 'model_outage' }> = outage(), studio = makeFakeStudio()) => {
  const utils = render(<CardRenderer card={card} studio={studio} message={msg} />);
  await flush();
  return { ...utils, studio };
};

describe('OutageCard', () => {
  it('is the registered renderer for model_outage', () => {
    expect(registeredCard('model_outage')?.Component).toBe(OutageCard);
  });

  it('a preflight card (rate-limited): models.md §3.6 G with the charge clause, source and time', async () => {
    const { container } = await renderCard(withFacts(outage(), { origin: 'preflight' }));
    expect(screen.getByText('Nano Banana 2.1 is paused')).toBeInTheDocument();
    const text = container.textContent || '';
    expect(text).toContain(
      "Google AI Studio is rate-limiting Nano Banana 2.1 right now (OpenRouter · 429 · upstream Google AI Studio). The style tests weren't drawn, and you weren't charged for them. Your comic stays on Nano Banana 2.1 so every page matches."
    );
    expect(text).toContain('Status: OpenRouter status, just now');
    // Calm: no red, no error tone anywhere in the card.
    expect(container.innerHTML).not.toMatch(/\bred-|ds-danger|text-red/);
    expect(screen.getByRole('img', { name: /Nano Banana 2.1: Paused · OpenRouter status, just now/ })).toBeInTheDocument();
  });

  it('a card without an origin (or a mid-run card with a cost) never claims nothing was charged', async () => {
    const { container, unmount } = await renderCard();
    expect(container.textContent).toContain("The style tests weren't drawn. Your comic stays on Nano Banana 2.1 so every page matches.");
    expect(container.textContent).not.toMatch(/charged/);
    unmount();
    const paid = await renderCard(withFacts(outage({ id: 'card_out_paid' }), { origin: 'mid_run', chargedUsd: 0.04 }));
    expect(paid.container.textContent).not.toMatch(/charged/);
  });

  it('a mid-run card names only the failed page, uses its Details, and says "not charged" only when the provider reported $0', async () => {
    const doc: ComicDoc = makeSampleDoc();
    const target = doc.pages[1];
    const at = Date.now() - 60_000;
    doc.pages = doc.pages.map((p) =>
      p.id === target.id
        ? { ...p, render: { status: 'failed', history: [], error: 'Throttled.', updatedAt: at, errorDetail: { code: '429', provider: 'OpenRouter', at, text: 'OpenRouter · 429 · upstream Google · 16:51 UTC' } } }
        : p
    );
    const card = withFacts(outage({ id: 'card_mid', blockedAction: { type: 'render_pages', pageIds: [target.id], quotedUsd: 0.05 } }), { origin: 'mid_run', chargedUsd: 0 });
    answer = (ids) => ids.map(() => publicDown()); // the status alone doesn't say "429": the failed tile does
    const { container } = await renderCard(card, makeFakeStudio({ doc }));
    expect(container.textContent).toContain(
      `Google AI Studio is rate-limiting Nano Banana 2.1 right now (OpenRouter · 429 · upstream Google). Page ${target.n} wasn't drawn, and you weren't charged for it. Your comic stays on Nano Banana 2.1 so every page matches.`
    );
  });

  it('the money claim survives a reload (normalizeDoc) and follows the contract: preflight, or a mid-run part that cost $0', async () => {
    const cases: { facts: OutageCardFacts; claims: boolean }[] = [
      { facts: { origin: 'preflight' }, claims: true },
      { facts: { origin: 'mid_run', chargedUsd: 0 }, claims: true },
      { facts: { origin: 'mid_run', chargedUsd: 0.04 }, claims: false },
      { facts: { chargedUsd: 0 }, claims: false },
      { facts: {}, claims: false }
    ];
    for (const [i, { facts, claims }] of cases.entries()) {
      // As stored and loaded again: the contract keeps origin / chargedUsd on the card.
      const stored = normalizeDoc({ ...makeSampleDoc(), conversation: [{ ...msg, cards: [{ ...outage({ id: `card_${i}` }), ...facts }] }] });
      const card = stored.conversation[0].cards![0] as Extract<Card, { type: 'model_outage' }>;
      expect(card.origin).toBe(facts.origin);
      expect(card.chargedUsd).toBe(facts.chargedUsd);
      const { container, unmount } = await renderCard(card);
      if (claims) expect(container.textContent, JSON.stringify(facts)).toMatch(/weren't charged|nothing was charged/);
      else expect(container.textContent, JSON.stringify(facts)).not.toMatch(/charged/);
      unmount();
    }
  });

  it('a preflight card on a model that is unavailable (not rate-limited): models.md §3.6 H', async () => {
    answer = (ids) => ids.map(() => publicDown());
    const { container } = await renderCard(withFacts(outage(), { origin: 'preflight' }));
    expect(container.textContent).toContain(
      "Nano Banana 2.1 isn't available for this comic right now (every provider reports a problem). Nothing was drawn, and nothing was charged. You can wait, or switch models. Switching can affect consistency."
    );
  });

  it('shows every option with its real price; the key link opens Settings → API keys in this tab', async () => {
    await renderCard();
    const group = screen.getByRole('group', { name: 'Ways to continue' });
    const buttons = within(group).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('data-option'))).toEqual(['wait_and_retry', 'switch_model']);
    expect(buttons[0]).toHaveTextContent('Wait and retry automatically· Free');
    expect(buttons[1]).toHaveTextContent('Try Nano Banana Pro instead· ≈ $0.17 per image');
    expect(buttons[1]).toHaveTextContent('same family · redraw 3 drawn images ≈ $0.52 to keep the book consistent');
    const link = within(group).getByRole('link', { name: /Add a Gemini key/ });
    expect(link).toHaveAttribute('href', '/?view=settings&tab=settings');
    expect(link).not.toHaveAttribute('target');
  });

  it('switching only opens the model picker on that model — it never changes the model itself', async () => {
    const { studio } = await renderCard();
    fireEvent.click(screen.getByRole('button', { name: /Try Nano Banana Pro instead/ }));
    expect(studio.runClientAction).toHaveBeenCalledWith({ type: 'open_model_picker', suggest: 'nano-banana-pro' });
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('Wait and retry asks the server once (free), and the card reads the wait it keeps: waiting, Don’t retry, started', async () => {
    const { studio, rerender } = await renderCard();
    fireEvent.click(screen.getByRole('button', { name: /Wait and retry automatically/ }));
    await flush();
    expect(studio.act).toHaveBeenCalledTimes(1);
    expect(studio.act).toHaveBeenCalledWith({ type: 'outage_wait', cardId: 'card_out_1' });
    // The server stamps the wait on the card; every tab renders it from the doc.
    const runAt = Date.now();
    rerender(<CardRenderer card={outage({ wait: { state: 'waiting', runAt } })} studio={studio} message={msg} />);
    const live = screen.getAllByRole('status').find((n) => n.getAttribute('aria-live') === 'polite')!;
    expect(live).toHaveTextContent(
      "Waiting for Nano Banana 2.1. The style tests will start once, by themselves, the next time you open or use this comic after it's back. You can close this page."
    );
    expect(screen.getByText(/waits up to a day/)).toBeInTheDocument();
    // Not offered twice, and nothing re-sends the same work while it waits.
    expect(screen.queryByRole('button', { name: /Wait and retry automatically/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Try again now/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: "Don't retry" }));
    await flush();
    expect(studio.act).toHaveBeenLastCalledWith({ type: 'outage_wait', cardId: 'card_out_1', stop: true });
    rerender(<CardRenderer card={outage({ wait: { state: 'started', runAt, at: runAt + 60_000 } })} studio={studio} message={msg} />);
    expect(screen.getByText(/Nano Banana 2.1 answered again, so the style tests started once at \d\d:\d\d\./)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Ways to continue' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Check now/ })).toBeNull();
    // Nothing on a clock: a day of fake time makes no request.
    const calls = fetcher.mock.calls.length;
    await flush(24 * 60 * 60_000);
    expect(fetcher.mock.calls.length).toBe(calls);
  });

  it('a wait that did not start, or ran out, says so and offers the ways out again', async () => {
    const { studio, rerender } = await renderCard(outage({ wait: { state: 'refused', runAt: 1, at: 2, note: 'It waits for your OK in the chat.' } }));
    expect(screen.getByText("The style tests didn't start by themselves. It waits for your OK in the chat.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Wait and retry automatically/ })).toBeInTheDocument();
    // One thing reads in the singular.
    const cover: StudioAction = { type: 'render_cover', quotedUsd: 0.04 };
    rerender(<CardRenderer card={outage({ blockedAction: cover, wait: { state: 'refused', runAt: 1, at: 2 } })} studio={studio} message={msg} />);
    expect(screen.getByText("The cover didn't start by itself.")).toBeInTheDocument();
    rerender(<CardRenderer card={outage({ blockedAction: cover, wait: { state: 'waiting', runAt: 1 } })} studio={studio} message={msg} />);
    expect(screen.getByText(/The cover will start once, by itself, the next time/)).toBeInTheDocument();
    rerender(<CardRenderer card={outage({ wait: { state: 'expired', runAt: 1, at: 2 } })} studio={studio} message={msg} />);
    expect(screen.getByText("Stopped waiting after a day, so the style tests didn't start. You can try again below.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Wait and retry automatically/ })).toBeInTheDocument();
  });

  it('when the model is fine again it says so and offers "Try again now" (no options to pick from)', async () => {
    state = 'ok';
    const { studio } = await renderCard();
    expect(screen.getByText('Nano Banana 2.1 is answering again')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Ways to continue' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Try again now/ }));
    expect(studio.act).toHaveBeenCalledWith(blocked);
  });

  it('"no live status" is never "answering again": it says so, keeps the options and offers Try again now', async () => {
    state = 'unknown';
    const { studio } = await renderCard();
    expect(screen.getByText('Nano Banana 2.1: no live status right now')).toBeInTheDocument();
    expect(screen.queryByText(/is answering again/)).toBeNull();
    expect(screen.getByText(/There's no live status for Nano Banana 2.1 right now, so we can't tell whether it's answering again\./)).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Ways to continue' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Try again now/ }));
    expect(studio.act).toHaveBeenCalledWith(blocked);
  });

  it('Check now reads the status once; with a wait armed and the model no longer in trouble it reads the comic once too', async () => {
    const { studio, rerender } = await renderCard();
    const before = fetcher.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: /Check now/ }));
    await flush();
    expect(fetcher.mock.calls.length).toBe(before + 1);
    expect(studio.refresh).not.toHaveBeenCalled(); // nothing waits: no comic read
    rerender(<CardRenderer card={outage({ wait: { state: 'waiting', runAt: Date.now() } })} studio={studio} message={msg} />);
    fireEvent.click(screen.getByRole('button', { name: /Check now/ }));
    await flush();
    expect(studio.refresh).not.toHaveBeenCalled(); // still paused: the comic read would start nothing
    state = 'unknown';
    fireEvent.click(screen.getByRole('button', { name: /Check now/ }));
    await flush();
    expect(fetcher.mock.calls.length).toBe(before + 3);
    expect(studio.refresh).toHaveBeenCalledTimes(1); // the request that lets the server start it
  });

  it('a card without a blocked action offers no retry buttons (nothing to re-send)', async () => {
    await renderCard(withFacts(outage({ blockedAction: undefined }), { origin: 'preflight' }));
    expect(screen.queryByRole('button', { name: /Wait and retry/ })).toBeNull();
    expect(screen.getByText(/Nothing was drawn, and nothing was charged\./)).toBeInTheDocument();
  });

  it('governed users see usage, never dollars', async () => {
    resetUsageStatus();
    showUsagePrices(1);
    const { container } = await renderCard();
    expect(container.textContent).not.toContain('$');
    expect(screen.getByRole('button', { name: /Try Nano Banana Pro instead/ }).textContent).toMatch(/% of your usage/);
  });

  it('fits 360 px: shrinkable shell, wrapping option row, long words break', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 360 });
    const long = 'Add a Gemini key to reach Nano Banana 2.1 directly through Google AI Studio without waiting for anything at all';
    const { container } = await renderCard(outage({ options: [{ kind: 'add_key', route: 'gemini', label: long }, switchPro] }));
    const section = container.querySelector('section')!;
    expect(section.className).toContain('min-w-0');
    const group = screen.getByRole('group', { name: 'Ways to continue' });
    expect(group.className).toContain('flex-wrap');
    expect(group.className).toContain('min-w-0');
    for (const el of within(group).getAllByRole('button').concat(within(group).getAllByRole('link'))) {
      expect(el.className).toContain('max-w-full');
      expect(el.className).toContain('coarse:min-h-11'); // 44 px touch targets
    }
    expect(container.querySelector('[data-card="model_outage"] p')!.className).toContain('[overflow-wrap:anywhere]');
  });
});
