// ux-studio-chat-cards-viewport-breakpoints: cards inside the conversation laid out by the VIEWPORT (`sm:`), so an
// iPad's 768 px window gave the ~280 px chat column three 60 px style tiles and two one-word-per-line starter columns.
// They now size to their own container, and the style tagline clamps with an ellipsis (`block` used to cancel it).
// The container queries themselves are checked on the real layout by tests/e2e/layout.smoke.spec.ts (@composer): the
// style picker's tiles and the empty conversation's starters, each against its own container's width.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StylePresetsCard } from '../library/StylePresetsCard';
import { EmptyConversation } from './EmptyConversation';
import { makeFakeStudio, makeSampleDoc } from './testing/fixtures';

afterEach(() => vi.unstubAllGlobals());

const classes = (el: Element | null) => (el?.getAttribute('class') || '').split(/\s+/);
const viewportGrid = (el: Element | null) => classes(el).filter((c) => /^(sm|md|lg|xl):(grid-cols|gap)/.test(c));

describe('style tiles size to their card, not the viewport', () => {
  const renderCard = (presetIds: string[]) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 503 })));
    const doc = makeSampleDoc();
    doc.style = { status: 'empty', refs: [], options: [] };
    render(<StylePresetsCard card={{ type: 'style_presets', id: 'c1', presetIds }} message={{ id: 'm', role: 'assistant', text: '', at: 0 }} studio={makeFakeStudio({ doc })} />);
    return screen.getByRole('radiogroup', { name: 'Pick a style' });
  };

  it('two columns, three once the card itself is 22rem wide; the card is the size container', () => {
    const group = renderCard(['noir-ink', 'manga-screentone', 'watercolor-storybook', 'retro-pop']);
    expect(viewportGrid(group)).toEqual([]);
    expect(classes(group)).toEqual(expect.arrayContaining(['grid', 'grid-cols-2', '[@container(min-width:22rem)]:grid-cols-3']));
    expect(classes(group.parentElement)).toContain('[container-type:inline-size]');
  });

  it('two styles stay two columns at any width', () => {
    const group = renderCard(['noir-ink', 'manga-screentone']);
    expect(classes(group)).toContain('grid-cols-2');
    expect(classes(group).some((c) => c.includes('grid-cols-3'))).toBe(false);
  });

  it('the tagline clamps to two lines with an ellipsis: `block` no longer overrides the clamp', () => {
    renderCard(['noir-ink', 'manga-screentone', 'watercolor-storybook']);
    const taglines = Array.from(document.querySelectorAll('[data-style-tagline]'));
    expect(taglines).toHaveLength(3);
    for (const t of taglines) {
      expect(classes(t)).toContain('line-clamp-2');
      expect(classes(t)).not.toContain('block');
    }
  });
});

describe('the empty conversation’s starters size to the column', () => {
  it('one column, two once the conversation gives them 22rem; never by the viewport', () => {
    render(<EmptyConversation onSend={() => undefined} />);
    const starters = screen.getByRole('group', { name: 'Starter ideas' });
    expect(viewportGrid(starters)).toEqual([]);
    expect(classes(starters)).toEqual(expect.arrayContaining(['grid', '[@container(min-width:22rem)]:grid-cols-2']));
    expect(classes(starters.parentElement)).toContain('[container-type:inline-size]');
  });
});
