// layerHandoff.ts: App reaches the back stack through it, so the first load does not carry backStack.ts. Before the
// back stack has opened a layer no layer of this page load exists: every layer id on the entry was left by a reload
// and is App's to pop; from its first layer on, the back stack answers.
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.resetModules();
  window.history.replaceState({}, '', '/');
});

describe('layerHandoff', () => {
  it('without the back stack: stale layer ids are App’s to pop, nothing to release, mark 0', async () => {
    const handoff = await import('./layerHandoff');
    window.history.replaceState({ [handoff.HISTORY_LAYERS_KEY]: ['sheet:settings#oldload.2', 'page-editor#oldload.1'] }, '', '/?view=studio&id=c1');
    expect(handoff.layerRunAbove({ before: 5 })).toBe(2);
    expect(handoff.layersOnEntry()).toBe(2);
    expect(() => handoff.releaseLayerRun(2)).not.toThrow();
    expect(handoff.layerMark()).toBe(0);
    window.history.replaceState({}, '', '/?view=studio&id=c1');
    expect(handoff.layerRunAbove()).toBe(0);
  });

  it('from the back stack’s first layer on it answers: an open layer is not App’s to pop', async () => {
    const handoff = await import('./layerHandoff');
    const stack = await import('./backStack');
    stack.resetBackStack();
    window.history.replaceState({}, '', '/?view=studio&id=c1');
    stack.pushLayer('sheet:tools', vi.fn());
    expect(handoff.layerRunAbove()).toBe(0);
    // The open layer's entry is on top all the same: App never pops it as one of its own.
    expect(handoff.layersOnEntry()).toBe(1);
    expect(handoff.layerMark()).toBe(stack.layerMark());
    expect(handoff.layerRunAbove({ before: handoff.layerMark() })).toBe(1);
    expect(stack.LEAVE_SETTLE_MS).toBe(handoff.LEAVE_SETTLE_MS);
    stack.resetBackStack();
  });
});
