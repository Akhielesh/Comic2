// dr-chatlink: the Director hears the person's saved comic defaults once per turn (CREATOR PREFERENCES), never on a
// young creator's turn, only while they can still apply (no look yet, or no page planned yet), and a failing read never
// fails the turn.
import { describe, expect, it, vi } from 'vitest';
import { runDirectorTurn } from './director.js';
import { newSession, plannedDoc, scriptedLlm, testContext } from './orchestrator.fakes.js';
import { createEmptyDoc, type ComicDoc } from '../../../shared/comic/doc.js';
import { creatorPrefsCanApply } from '../../../shared/comic/creatorPrefs.js';
import type { StudioCaps } from '../../../shared/comic/capabilities.js';

const BLOCK = 'CREATOR PREFERENCES (synthetic):\n- Comic look: Ink wash';

const systemOf = (llm: ReturnType<typeof scriptedLlm>): string => String(llm.calls[0].messages[0].content);
/** A new comic: no look and no page planned yet. */
const freshDoc = (): ComicDoc => createEmptyDoc('proj-1', 'New comic', 1_700_000_000_000);

const turnOn = async (doc: ComicDoc, caps?: Partial<StudioCaps>) => {
  const llm = scriptedLlm({ director: [{ text: 'Sure.' }] });
  const ctx = testContext(newSession(doc), { llm });
  if (caps) ctx.caps = { ...(ctx.caps ?? {}), ...caps } as StudioCaps;
  const creatorPrefs = vi.fn(async () => BLOCK);
  ctx.creatorPrefs = creatorPrefs;
  await runDirectorTurn(ctx, { text: 'next', attachments: [] });
  return { creatorPrefs, system: systemOf(llm) };
};

describe('CREATOR PREFERENCES in the Director’s turn', () => {
  it('is read once and placed in the system prompt on a new comic', async () => {
    const { creatorPrefs, system } = await turnOn(freshDoc());
    expect(creatorPrefs).toHaveBeenCalledTimes(1);
    expect(system).toContain(BLOCK);
  });

  it('is still read while either the look or the plan is open', async () => {
    // Pages planned, no look yet: the saved look can still apply.
    const noLook = plannedDoc();
    noLook.style = { status: 'empty', refs: [], options: [] };
    expect((await turnOn(noLook)).system).toContain(BLOCK);
    // A look chosen, no page planned yet: the saved format can still apply.
    const noPlan = freshDoc();
    noPlan.style = { ...noPlan.style, status: 'drafted', name: 'Ligne claire' };
    expect((await turnOn(noPlan)).system).toContain(BLOCK);
  });

  it('is neither read nor sent once the comic has its look and a planned book', async () => {
    const { creatorPrefs, system } = await turnOn(plannedDoc());
    expect(creatorPrefs).not.toHaveBeenCalled();
    expect(system).not.toContain('CREATOR PREFERENCES');
  });

  it('is never read for a young creator', async () => {
    const { creatorPrefs, system } = await turnOn(freshDoc(), { youngCreator: true });
    expect(creatorPrefs).not.toHaveBeenCalled();
    expect(system).not.toContain('CREATOR PREFERENCES');
  });

  it('a failing read leaves the turn as it was', async () => {
    const llm = scriptedLlm({ director: [{ text: 'Sure.' }] });
    const ctx = testContext(newSession(freshDoc()), { llm });
    ctx.creatorPrefs = async () => {
      throw new Error('down');
    };
    await runDirectorTurn(ctx, { text: 'next', attachments: [] });
    expect(systemOf(llm)).not.toContain('CREATOR PREFERENCES');
  });
});

describe('creatorPrefsCanApply', () => {
  it('holds until the comic has both a look and a planned page, and for an older comic missing either field', () => {
    expect(creatorPrefsCanApply(freshDoc())).toBe(true);
    expect(creatorPrefsCanApply(plannedDoc())).toBe(false);
    expect(creatorPrefsCanApply({ ...plannedDoc(), style: { status: 'empty', refs: [], options: [] } })).toBe(true);
    expect(creatorPrefsCanApply({ ...plannedDoc(), pages: [] })).toBe(true);
    expect(creatorPrefsCanApply({ pages: plannedDoc().pages } as unknown as ComicDoc)).toBe(true);
    expect(creatorPrefsCanApply({ style: plannedDoc().style } as unknown as ComicDoc)).toBe(true);
    expect(creatorPrefsCanApply(null)).toBe(true);
  });
});
