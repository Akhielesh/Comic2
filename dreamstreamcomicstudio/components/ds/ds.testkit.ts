/**
 * Test helpers for the components/ds suites (not a test file: no `.test.` in the name). `expectClasses`
 * asserts every class of the given recipe strings is on the element — so a variant that stops rendering
 * its Atlas classes, or a class `cn` (tailwind-merge) silently drops, fails by name.
 */
import { expect, vi } from 'vitest';

export const classesOf = (...recipes: string[]): string[] => recipes.flatMap((r) => r.split(/\s+/)).filter(Boolean);

export function expectClasses(el: Element, ...recipes: string[]): void {
  const missing = classesOf(...recipes).filter((c) => !el.classList.contains(c));
  expect(missing, `missing on <${el.tagName.toLowerCase()} class="${el.getAttribute('class')}">`).toEqual([]);
}

type InViewCallback = (entries: Array<Pick<IntersectionObserverEntry, 'target' | 'isIntersecting'>>) => void;

/**
 * A stand-in IntersectionObserver for suites that need "on screen" (useInViewPause, useRefreshWhenStale). Call it
 * in a beforeEach (vitest's unstubAllGlobals removes it); `report(el, true)` says what a scroll would, through every
 * observer watching `el`. Wrap the call in act() when it renders.
 */
export function installInViewObserver(): { report: (target: Element, isIntersecting: boolean) => void } {
  const records: Array<{ callback: InViewCallback; targets: Set<Element> }> = [];
  class InViewObserver {
    private readonly record: { callback: InViewCallback; targets: Set<Element> };
    constructor(callback: InViewCallback) {
      this.record = { callback, targets: new Set() };
      records.push(this.record);
    }
    observe(target: Element) {
      this.record.targets.add(target);
    }
    unobserve(target: Element) {
      this.record.targets.delete(target);
    }
    disconnect() {
      this.record.targets.clear();
    }
  }
  vi.stubGlobal('IntersectionObserver', InViewObserver);
  return {
    report: (target, isIntersecting) => {
      for (const r of records) if (r.targets.has(target)) r.callback([{ target, isIntersecting }]);
    }
  };
}
