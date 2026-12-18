// dr-chatlink: the Director hears the person's saved comic defaults once per turn (CREATOR PREFERENCES), never on a
// young creator's turn, and a failing read never fails the turn.
import { describe, expect, it, vi } from 'vitest';
import { runDirectorTurn } from './director.js';
import { newSession, plannedDoc, scriptedLlm, testContext } from './orchestrator.fakes.js';
import type { StudioCaps } from '../../../shared/comic/capabilities.js';

const BLOCK = 'CREATOR PREFERENCES (synthetic):\n- Comic look: Ink wash';

const systemOf = (llm: ReturnType<typeof scriptedLlm>): string => String(llm.calls[0].messages[0].content);

describe('CREATOR PREFERENCES in the Director’s turn', () => {
  it('is read once and placed in the system prompt', async () => {
    const llm = scriptedLlm({ director: [{ text: 'Sure.' }] });
    const ctx = testContext(newSession(plannedDoc()), { llm });
    const creatorPrefs = vi.fn(async () => BLOCK);
    ctx.creatorPrefs = creatorPrefs;
    await runDirectorTurn(ctx, { text: 'next', attachments: [] });
    expect(creatorPrefs).toHaveBeenCalledTimes(1);
    expect(systemOf(llm)).toContain(BLOCK);
  });

  it('is never read for a young creator', async () => {
    const llm = scriptedLlm({ director: [{ text: 'Sure.' }] });
    const ctx = testContext(newSession(plannedDoc()), { llm });
    ctx.caps = { ...(ctx.caps ?? {}), youngCreator: true } as StudioCaps;
    const creatorPrefs = vi.fn(async () => BLOCK);
    ctx.creatorPrefs = creatorPrefs;
    await runDirectorTurn(ctx, { text: 'next', attachments: [] });
    expect(creatorPrefs).not.toHaveBeenCalled();
    expect(systemOf(llm)).not.toContain('CREATOR PREFERENCES');
  });

  it('a failing read leaves the turn as it was', async () => {
    const llm = scriptedLlm({ director: [{ text: 'Sure.' }] });
    const ctx = testContext(newSession(plannedDoc()), { llm });
    ctx.creatorPrefs = async () => { throw new Error('down'); };
    await runDirectorTurn(ctx, { text: 'next', attachments: [] });
    expect(systemOf(llm)).not.toContain('CREATOR PREFERENCES');
  });
});
