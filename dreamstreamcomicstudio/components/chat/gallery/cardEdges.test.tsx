// @vitest-environment jsdom
// The small view of a card has no edge in an answer, but it is drawn with one in the Gallery, beside other cards and on
// a board: there its words keep the card's own space to the edge.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DENSITY_AWARE_TYPES } from '../artifacts/ChatArtifacts';
import { WidgetFrame } from '../artifacts/WidgetFrame';
import { GALLERY_DEMOS } from '../ComponentGallery';

vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
afterEach(cleanup);

/** Words of a drawn card that no part between them and its edge holds off. Words placed on a picture have a place of their own. */
const touching = (root: HTMLElement): string[] => {
  const out: string[] = [];
  for (const card of root.querySelectorAll('[data-surface="card"]')) {
    const walk = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const words = walk.currentNode.nodeValue?.trim();
      let el = walk.currentNode.parentElement;
      if (!words || el?.closest('.sr-only, style, script, svg, [aria-hidden="true"], [role="img"], [style*="left"], [data-game]')) continue;
      while (el && el !== card && !/(?:^|[\s:])(?:p|px|pl|ps)-/.test(el.getAttribute('class') ?? '')) el = el.parentElement;
      if (el === card) out.push(words);
    }
  }
  return out;
};

describe('the small view as a drawn card', () => {
  it('keeps its words off the edge, in every example', { timeout: 120_000 }, async () => {
    const found: string[] = [];
    for (const demo of GALLERY_DEMOS) {
      if (!demo.type || !DENSITY_AWARE_TYPES.has(demo.type)) continue;
      const { container } = render(<WidgetFrame type={demo.type} densityAware forcedDensity="compact"><React.Suspense fallback={null}>{demo.node}</React.Suspense></WidgetFrame>);
      await act(async () => undefined);
      const words = touching(container);
      if (words.length) found.push(`${demo.title}: ${words.slice(0, 3).join(' | ')}`);
      cleanup();
    }
    expect(found).toEqual([]);
  });
});
