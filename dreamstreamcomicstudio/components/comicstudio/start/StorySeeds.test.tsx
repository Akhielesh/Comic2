// Story seeds (KID-3, docs/features/simple-creation.md § The right book): three picture starters; a tap sends the
// picture's premise; a phone swipes, a phone held sideways, a tablet and a desktop show three across; right to left the
// row follows the page; every picture is decoration at its file's own size. The empty studio shows them for the young
// and simple voices and keeps the written starters for everyone else.
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { EmptyConversation } from '../conversation/EmptyConversation';
import { STORY_SEEDS, StorySeeds } from './StorySeeds';

afterEach(cleanup);

const AT_320 = formFactorFor({ w: 320, h: 640, coarse: true });
const SIDEWAYS = formFactorFor({ w: 844, h: 390, coarse: true });
const AT_768 = formFactorFor({ w: 768, h: 1024, coarse: true });
const AT_1440 = formFactorFor({ w: 1440, h: 900, coarse: false });

const renderAt = (ff: ReturnType<typeof formFactorFor>, node: React.ReactElement, dir: 'ltr' | 'rtl' = 'ltr') =>
  render(
    <FormFactorProvider value={ff}>
      <div dir={dir}>{node}</div>
    </FormFactorProvider>
  );

/** A WebP file's own pixel size, from its header (VP8X, VP8 or VP8L). */
const webpSize = (file: string): [number, number] => {
  const b = fs.readFileSync(file);
  const chunk = b.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  if (chunk === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  const v = b.readUInt32LE(21);
  return [1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)];
};

describe('StorySeeds', () => {
  it('three picture starters named by their titles, each described by its premise; a tap sends the premise', () => {
    const onPick = vi.fn();
    renderAt(AT_1440, <StorySeeds onPick={onPick} />);
    const group = screen.getByRole('group', { name: 'Picture starters' });
    const tiles = within(group).getAllByRole('button');
    expect(tiles.map((t) => t.getAttribute('data-story-seed'))).toEqual(['smallest-rescuer', 'paper-boat', 'robot-friend']);
    expect(tiles.map((t) => t.textContent)).toEqual(['The smallest rescuer', 'The paper boat', 'A robot friend in space']);
    for (const [i, t] of tiles.entries()) {
      expect(t).toHaveAccessibleName(STORY_SEEDS[i].title);
      expect(t).toHaveAccessibleDescription(STORY_SEEDS[i].text);
    }
    fireEvent.click(within(group).getByRole('button', { name: 'The paper boat' }));
    expect(onPick).toHaveBeenCalledExactlyOnceWith('Two friends race along the canal at dusk to catch a paper boat before the rain comes.');
  });

  it('the pictures are decoration at their files’ own sizes, loaded lazily (no layout shift)', () => {
    const { container } = renderAt(AT_1440, <StorySeeds onPick={vi.fn()} />);
    const imgs = Array.from(container.querySelectorAll('img'));
    expect(imgs).toHaveLength(3);
    for (const [i, img] of imgs.entries()) {
      const seed = STORY_SEEDS[i];
      expect(img).toHaveAttribute('alt', '');
      expect(img).toHaveAttribute('loading', 'lazy');
      expect(img.getAttribute('src')).toBe(seed.src);
      const file = path.join(process.cwd(), 'public', seed.src);
      expect(fs.existsSync(file), seed.src).toBe(true);
      expect(webpSize(file)).toEqual([seed.width, seed.height]);
      expect(img).toHaveAttribute('width', String(seed.width));
      expect(img).toHaveAttribute('height', String(seed.height));
    }
  });

  it.each([
    ['a phone at 320 swipes', AT_320, 'swipe'],
    ['a phone held sideways shows three across', SIDEWAYS, 'grid'],
    ['a tablet at 768 shows three across', AT_768, 'grid'],
    ['a desktop at 1440 shows three across', AT_1440, 'grid']
  ])('%s', (_name, ff, layout) => {
    renderAt(ff, <StorySeeds onPick={vi.fn()} />);
    const group = screen.getByRole('group', { name: 'Picture starters' });
    expect(group).toHaveAttribute('data-story-seeds', layout);
    const classes = group.className.split(/\s+/);
    if (layout === 'swipe') {
      expect(classes).toEqual(expect.arrayContaining(['flex', 'snap-x', 'overflow-x-auto']));
      for (const t of within(group).getAllByRole('button')) expect(t.className.split(/\s+/)).toEqual(expect.arrayContaining(['shrink-0', 'snap-start']));
    } else {
      expect(classes).toEqual(expect.arrayContaining(['grid', 'grid-cols-3']));
    }
  });

  it.each([
    ['320', AT_320],
    ['768', AT_768],
    ['1440', AT_1440]
  ])('right to left at %s: the row follows the page (logical start), in the same order', (_w, ff) => {
    renderAt(ff, <StorySeeds onPick={vi.fn()} />, 'rtl');
    const group = screen.getByRole('group', { name: 'Picture starters' });
    expect(group.closest('[dir="rtl"]')).not.toBeNull();
    const tiles = within(group).getAllByRole('button');
    expect(tiles.map((t) => t.getAttribute('data-story-seed'))).toEqual(['smallest-rescuer', 'paper-boat', 'robot-friend']);
    // Logical sides only: nothing pins the row or a title to the left.
    for (const t of tiles) expect(t.className).toContain('text-start');
    expect(group.innerHTML).not.toMatch(/\b(?:text-left|ml-|pl-|left-)/);
  });

  it('disabled while the studio is busy: a tap sends nothing', () => {
    const onPick = vi.fn();
    renderAt(AT_320, <StorySeeds onPick={onPick} disabled />);
    const tile = screen.getByRole('button', { name: 'The smallest rescuer' });
    expect(tile).toBeDisabled();
    fireEvent.click(tile);
    expect(onPick).not.toHaveBeenCalled();
  });
});

describe('the empty studio', () => {
  it('the young and simple voices: one question, the picture starters, and the other ways in', () => {
    const onSend = vi.fn();
    renderAt(AT_768, <EmptyConversation onSend={onSend} pictures />);
    expect(screen.getByRole('heading', { name: 'What should your story be about?' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Starter ideas' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'A robot friend in space' }));
    expect(onSend).toHaveBeenCalledExactlyOnceWith(STORY_SEEDS[2].text);
    expect(screen.getByRole('button', { name: /Paste a script/ })).toBeInTheDocument();
  });

  it('everyone else keeps the written starters', () => {
    renderAt(AT_768, <EmptyConversation onSend={vi.fn()} />);
    expect(screen.getByRole('heading', { name: "What's your comic about?" })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Starter ideas' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Picture starters' })).toBeNull();
  });
});
