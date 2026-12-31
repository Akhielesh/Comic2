// layerRunAbove / releaseLayerRun (backStack.ts): when App writes its own entry (entering, switching or leaving Comic
// Studio, a new view), the entries of the sheets of the view it leaves are popped in App's ONE traversal — never left
// as dead entries under the new view, never popped a second time by the back stack itself.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HISTORY_LAYERS_KEY, backStackSettling, historyLayers, layerMark, layerRunAbove, leaveLayer, openLayers, popLayer, pushLayer, releaseLayerRun, resetBackStack } from './backStack';

const settle = () => new Promise((r) => setTimeout(r, 30));

describe('layerRunAbove and releaseLayerRun', () => {
  beforeEach(() => {
    resetBackStack();
    window.history.replaceState({}, '', '/?view=studio&id=c1');
  });
  afterEach(() => {
    resetBackStack();
    vi.restoreAllMocks();
  });

  it('is 0 with no layer entry on top', () => {
    expect(layerRunAbove()).toBe(0);
  });

  it('counts a layer closed in the same tap (the panel drawer) without touching it; released, the back stack never pops it', async () => {
    const back = vi.spyOn(window.history, 'back');
    const go = vi.spyOn(window.history, 'go');
    const drawer = pushLayer('side:panel', vi.fn());
    popLayer(drawer);
    expect(layerRunAbove()).toBe(1);
    // A peek changes nothing: asked again, the same.
    expect(layerRunAbove()).toBe(1);
    releaseLayerRun(1);
    await settle();
    // The host pops it, in its own traversal.
    expect(back).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
    expect(historyLayers()).toEqual([drawer]);
  });

  it('without a release, a closed layer still pops its own entry (a peek cancels nothing)', async () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    const sheet = pushLayer('sheet:tools', vi.fn());
    popLayer(sheet);
    expect(layerRunAbove()).toBe(1);
    await settle();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('counts the whole closed run (a studio unmounting with a sheet over the page editor)', async () => {
    const editor = pushLayer('page-editor', vi.fn());
    const sheet = pushLayer('sheet:settings', vi.fn());
    popLayer(sheet);
    popLayer(editor);
    expect(layerRunAbove()).toBe(2);
    releaseLayerRun(2);
    await settle();
    expect(historyLayers()).toEqual([editor, sheet]);
  });

  it('an open layer ends the run: it and the entries under it stay', () => {
    const sheet = pushLayer('sheet:tools', vi.fn());
    const menu = pushLayer('sheet:menu', vi.fn());
    const top = pushLayer('ds-dialog', vi.fn());
    popLayer(top);
    expect(layerRunAbove()).toBe(1);
    expect(openLayers()).toEqual(['sheet:tools', 'sheet:menu']);
    expect(historyLayers()).toEqual([sheet, menu, top]);
  });

  it('a closed layer under an open one is not counted (the open one keeps its entry on top)', () => {
    const sheet = pushLayer('sheet:tools', vi.fn());
    pushLayer('sheet:menu', vi.fn());
    popLayer(sheet);
    expect(layerRunAbove()).toBe(0);
  });

  it('open layers opened before the mark belong to the view being left; one opened since ends the run', () => {
    const closeDrawer = vi.fn();
    pushLayer('side:panel', closeDrawer);
    const mark = layerMark();
    expect(layerRunAbove()).toBe(0);
    expect(layerRunAbove({ before: mark })).toBe(1);
    // Released: out of the stack WITHOUT its close (its host is going away), so Back never closes it again.
    releaseLayerRun(1);
    expect(openLayers()).toEqual([]);
    expect(closeDrawer).not.toHaveBeenCalled();
    // While its entry is popping it is owned: nothing adopts it, and the host waits for its own landing.
    expect(layerRunAbove()).toBeNull();

    resetBackStack();
    pushLayer('side:panel', vi.fn());
    const before = layerMark();
    pushLayer('ds-dialog', vi.fn()); // the new view's dialog, opened as it mounted
    expect(layerRunAbove({ before })).toBe(0);
  });

  it('counts entries nothing of this page load owns (a sheet left open at a reload)', () => {
    window.history.replaceState({ [HISTORY_LAYERS_KEY]: ['sheet:settings#oldload.4'] }, '', '/?view=studio&id=c1');
    expect(layerRunAbove()).toBe(1);
    expect(layerRunAbove({ before: layerMark() })).toBe(1);
  });

  it('is null while a back-stack traversal is still landing, and forced once the host has waited', () => {
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    const reader = pushLayer('reader:c1', vi.fn());
    leaveLayer(reader, vi.fn(), 10_000);
    expect(go).toHaveBeenCalledWith(-1);
    expect(layerRunAbove()).toBeNull();
    // The leaving layer is still owned: a forced look stops at it.
    expect(layerRunAbove({ force: true })).toBe(0);
  });
});

describe('one layer closing half a second after another', () => {
  beforeEach(() => {
    resetBackStack();
    window.history.replaceState({}, '', '/?view=studio&id=c1');
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    resetBackStack();
    vi.restoreAllMocks();
  });

  it('the first one’s tidying up never misses the step back the second one is waiting for', () => {
    const land = () => {
      window.history.replaceState({ [HISTORY_LAYERS_KEY]: historyLayers().slice(0, -1) }, '');
      window.dispatchEvent(new PopStateEvent('popstate'));
    };
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    popLayer(pushLayer('sheet:ask', vi.fn()));
    vi.advanceTimersByTime(1);
    land();
    expect(backStackSettling()).toBe(false);

    vi.advanceTimersByTime(490);
    popLayer(pushLayer('sheet:tools', vi.fn()));
    vi.advanceTimersByTime(1);
    expect(back).toHaveBeenCalledTimes(2);
    // Its step back takes a moment to land, and the first sheet's timer runs out meanwhile.
    vi.advanceTimersByTime(20);
    expect(backStackSettling()).toBe(true);
    land();
    expect(backStackSettling()).toBe(false);
    expect(layerRunAbove()).toBe(0);
  });
});
