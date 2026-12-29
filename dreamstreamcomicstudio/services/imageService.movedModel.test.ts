// A saved image model its vendor shut down: the person is told once a visit which model draws now, and only somebody who
// is shown dollars reads the two prices.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./appSettings', () => ({ getModelForTask: () => 'gemini-2.5-flash-image', getSavedImageModel: () => 'gemini-2.5-flash-image' }));
vi.mock('./db', () => ({ createSystemNotification: vi.fn(async () => undefined) }));
vi.mock('./billing', () => ({ emitBillingSummaryRefresh: vi.fn() }));
vi.mock('./fluxService', () => ({ generateFluxImage: vi.fn() }));
vi.mock('./geminiService', () => ({ generateImage: vi.fn(async () => ({ imageId: 'img-1', imageUrl: 'https://img.test/1.webp' })) }));
const allowance = vi.hoisted(() => ({ status: null as unknown }));
vi.mock('./usageAllowance', async (original) => ({ ...(await original<typeof import('./usageAllowance')>()), getLastAllowanceStatus: () => allowance.status }));

const draw = async () => {
  vi.resetModules(); // a new visit
  const { generateImage } = await import('./imageService');
  const { createSystemNotification } = await import('./db');
  vi.mocked(createSystemNotification).mockClear();
  await generateImage('Prompt', '1:1', '1K', [], 'project-1', { stage: 'panel' });
  await generateImage('Prompt', '1:1', '1K', [], 'project-1', { stage: 'panel' });
  return vi.mocked(createSystemNotification).mock.calls.map((c) => c[0]);
};

beforeEach(() => vi.useFakeTimers({ now: Date.parse('2027-03-16T12:00:00Z'), toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

describe('a saved model that was shut down', () => {
  const NOTE = 'Gemini 2.5 Flash Image was shut down on March 15, 2027. New images use Nano Banana 3, which costs more.';

  it('dollars for somebody shown dollars, once', async () => {
    allowance.status = { governed: false };
    expect(await draw()).toEqual([`${NOTE} A 1K image is about $0.041. It was $0.039. Larger sizes cost more.`]);
  });

  it('never a dollar for anybody else, or while it is not known yet', async () => {
    for (const status of [{ governed: true }, null]) {
      allowance.status = status;
      expect(await draw()).toEqual([NOTE]);
    }
  });
});
