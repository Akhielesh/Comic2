// ux-studio-chat-cards-viewport-breakpoints: cards inside the conversation laid out by the VIEWPORT (`sm:`), so an
// iPad's 768 px window gave the ~280 px chat column three 60 px style tiles and two one-word-per-line starter columns.
// They now size to their own container, and the style tagline clamps with an ellipsis (`block` used to cancel it).
// The container queries themselves are checked on the real layout by tests/e2e/layout.smoke.spec.ts (@composer): the
// style picker's tiles and the empty conversation's starters, each against its own container's width.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { StylePresetsCard } from '../library/StylePresetsCard';
import { EmptyConversation } from './EmptyConversation';
import { RendersCard } from './cards/RendersCard';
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
    return screen.getByRole('radiogroup', { name: 'Pick a look' });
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

// The line under a finished drawing (PageStepRow). A 320 px phone leaves the chat 288 px: the words take at most two
// lines and the buttons one row, so the card grows by two finger-high rows (88 px) at the most. In IBM Plex Sans the
// fullest row measures 279 px: "See what changed" 130, "2 versions" 94, "Next" 47, and two gaps of 4.
describe('the line under a finished drawing fits a 320 px phone', () => {
  const card = (words: { line?: RegExp } = {}) => {
    const base = makeSampleDoc();
    const drawn = (id: string, at: number) => ({ path: `u/x/p/${id}.webp`, source: 'generated' as const, at });
    const doc = {
      ...base,
      pages: base.pages.map((p) => ({ ...p, render: { status: 'stale' as const, history: [drawn(`${p.id}_before`, 1)], asset: drawn(p.id, 2) } }))
    };
    render(<RendersCard card={{ type: 'renders', id: 'fit', label: 'Drawing pages', targets: doc.pages.map((p) => ({ kind: 'page' as const, id: p.id })) }} studio={makeFakeStudio({ doc })} />);
    const line = document.querySelector('[data-page-step]')!;
    if (words.line) expect(line.textContent).toMatch(words.line);
    return line as HTMLElement;
  };

  it('two rows: words of at most two lines, then one row of three buttons that wraps only for larger text', () => {
    const line = card({ line: /^Page 1 changed since it was drawn\./ });
    expect(line.children).toHaveLength(2);
    expect(classes(line.children[0])).toEqual(expect.arrayContaining(['line-clamp-2', '[overflow-wrap:anywhere]']));
    expect(classes(line.children[1])).toEqual(expect.arrayContaining(['flex', 'flex-wrap', 'min-w-0', 'gap-1']));
    const buttons = within(line).getAllByRole('button');
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['See what changed', '2 versions', 'Next page']);
    // "page" gives way on a phone; the button keeps its whole name.
    expect(classes(within(buttons[2]).getByText('page'))).toEqual(['hidden', 'sm:inline']);
    expect(buttons[2]).toHaveAccessibleName('Next page: page 2');
  });

  it('every button is a full finger target on touch, and the column can shrink around it all', () => {
    const line = card();
    expect(classes(line)).toContain('min-w-0');
    const [lead, versions, next] = within(line).getAllByRole('button');
    expect(classes(lead)).toContain('coarse:h-11');
    for (const quiet of [versions, next]) expect(classes(quiet)).toEqual(expect.arrayContaining(['coarse:h-10', 'tap-target']));
  });

  it('the pictures stay one row that scrolls sideways inside the column', () => {
    card();
    const group = screen.getByRole('radiogroup', { name: 'Pages in this run' });
    expect(classes(group)).toEqual(expect.arrayContaining(['flex', 'flex-nowrap', 'shrink-0']));
    expect(classes(group.parentElement)).toEqual(expect.arrayContaining(['overflow-x-auto', 'overscroll-x-contain']));
  });
});
