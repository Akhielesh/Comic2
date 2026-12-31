// @vitest-environment jsdom
// A chat that holds content from connected accounts, and an answer that could not be had without sending that content
// somewhere it may not go. The card says nothing was sent and why, and offers only steps that can work, however the
// failure arrived. Real server errors, real card.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { FailureNotice } from './TurnNotice';
import { ChatFailureError, classifyChatFailure, legacyFailureOf, type ChatTurnFailure } from '../../services/chatErrors';
import { connectedDataNoticeOf } from './connectorPrivacy';
import { connectedDataCapacityError, dataPolicyUnavailableError } from '../../server/src/ai/privacy/openrouterPolicy.js';
import { makeProviderError, safeClientMessage, vendorHttpError, type TaggedError } from '../../server/src/ai/providers/errors.js';
import { createTurnReport } from '../../server/src/ai/chatTurnReport.js';

afterEach(cleanup);

const spent = (byok = false) => connectedDataCapacityError(makeProviderError(403, 'OpenRouter chat failed: 403 Key limit exceeded (total limit)', { byok }));
const noCredit = (byok = false) => connectedDataCapacityError(makeProviderError(402, 'OpenRouter chat failed: 402 This request requires more credits', { byok }));
const noService = () => dataPolicyUnavailableError(new Error('No endpoints found matching your data policy'));

/** The failure as the page gets it from each kind of answer: with its cause, as words alone, or as plain JSON. */
const arrivals: [string, (err: TaggedError, turn?: { pinned?: boolean; connected?: boolean }) => Error][] = [
  ['a chat reply', (err, turn) => {
    const report = createTurnReport(() => undefined, () => 'Model B');
    return new ChatFailureError(report.failure(err, { model: 'vendor/b', provider: 'openrouter', byok: false, pinned: true, connected: false, ...turn }));
  }],
  ['a swarm or a recipe', (err) => new Error(safeClientMessage(err))],
  ['a reply without a stream', (err) => Object.assign(new Error(err.publicMessage), { status: err.status, code: err.publicCode })]
];

const show = (failure: ChatTurnFailure, props: Partial<React.ComponentProps<typeof FailureNotice>> = {}) => {
  render(<FailureNotice failure={failure} canUseAuto onRetry={() => undefined} onAction={() => undefined} {...props} />);
  return { text: screen.getByRole('status').textContent ?? '', steps: screen.getAllByRole('button').map((b) => b.textContent) };
};
const card = (err: Error, props?: Partial<React.ComponentProps<typeof FailureNotice>>) => {
  expect(connectedDataNoticeOf(err)).toBeNull(); // the other card, for a free model that was refused
  return show(classifyChatFailure(err, { online: true, modelName: 'Model B' }), props);
};

describe.each(arrivals)('%s in a chat with connected content', (_from, arrive) => {
  it.each([['at its limit', spent], ['out of credit', noCredit]])('the shared service is %s: another model there cannot help, waiting or an own key can', (_why, error) => {
    const { text, steps } = card(arrive(error()));
    expect(text).toMatch(/nothing was sent/);
    expect(text).toMatch(/connected accounts/);
    expect(text).not.toMatch(/use another model|pick a free model|use a free model/i);
    expect(steps).toEqual(['Retry', 'Open API settings']);
  });

  it('no service for the model keeps the content private: another model may, or this one later', () => {
    const { text, steps } = card(arrive(noService()));
    expect(text).toMatch(/^Model B cannot take this message/);
    expect(text).toMatch(/connected accounts.*nothing was sent/);
    expect(steps).toEqual(['Choose a model', 'Retry with Auto', 'Retry']);
  });

  it.each([['over its limit', spent], ['out of credit', noCredit]])('the person’s own key is %s: it is their key, not the shared service', (_why, error) => {
    const { text, steps } = card(arrive(error(true)));
    expect(text).toMatch(/Your key/);
    expect(text).toMatch(/nothing was sent/);
    expect(text).not.toMatch(/shared AI service|add your own/i);
    expect(steps).toEqual(['Open API settings', 'Retry']); // Auto would use the same key
  });
});

it('says the same on Auto, and for a provider the person’s chat reaches directly', () => {
  const direct = vendorHttpError('Gemini', '/chat', 402, 'Payment Required', '{}', { byok: false });
  for (const err of [arrivals[0][1](spent(), { pinned: false }), arrivals[0][1](direct, { connected: true })]) {
    const { text, steps } = card(err);
    expect(text).toMatch(/nothing was sent.*connected accounts/);
    expect(steps).toEqual(['Retry', 'Open API settings']);
    cleanup();
  }
});

it('says that nothing more was sent once a step of the answer had reached a model', () => {
  const after = (attempt: { ok: boolean; code?: 'MODEL_TIMEOUT' | 'RATE_LIMITED' }) => {
    const report = createTurnReport(() => undefined, () => 'Model B');
    report.attempt({ model: 'vendor/a', provider: 'openrouter', ms: 900, ...attempt });
    report.attempt({ model: 'vendor/b', provider: 'openrouter', ms: 10, ok: false, code: 'PLATFORM_CAPPED' });
    const failed = report.failure(spent(), { model: 'vendor/b', provider: 'openrouter', byok: false, pinned: true, connected: true });
    const { text, steps } = card(new ChatFailureError(failed));
    cleanup();
    expect(steps).toEqual(['Retry', 'Open API settings']);
    return text;
  };
  for (const text of [after({ ok: true }), after({ ok: false, code: 'MODEL_TIMEOUT' })]) {
    expect(text).toMatch(/^The answer could not be finished.*so nothing more was sent.*connected accounts/);
    expect(text).not.toMatch(/not sent to a model|nothing was sent/);
  }
  // Turned away before a model read it: still nothing.
  expect(after({ ok: false, code: 'RATE_LIMITED' })).toMatch(/^This message was not sent to a model.*nothing was sent/);
});

it('still says why when an earlier answer is above the card', () => {
  const { text } = card(arrivals[0][1](noService()), { kept: true });
  expect(text).toMatch(/nothing was sent/);
  expect(text).toMatch(/Your earlier answer is still here/);
});

it('reads a reply saved by an earlier version the same way', () => {
  const saved = "**Couldn't complete that.** The shared AI service is at capacity right now. This chat includes content from your connected accounts, which is never sent to free models, so it can't switch to one. Try again shortly, or add your own API key in Settings.";
  const { text, steps } = show(legacyFailureOf(saved));
  expect(text).toMatch(/connected accounts/);
  expect(steps).toEqual(['Retry', 'Open API settings']);
});

it('a chat without connected content keeps the short card and may use another model', () => {
  const plain = makeProviderError(403, 'OpenRouter chat failed: 403 Key limit exceeded (total limit)');
  const { text, steps } = card(arrivals[0][1](plain));
  expect(text).toMatch(/use another model/);
  expect(text).not.toMatch(/connected|sent/);
  // Auto may still find a free model, or another service: the likeliest way to an answer now.
  expect(steps).toEqual(['Retry with Auto', 'Choose a model', 'Retry']);
});
