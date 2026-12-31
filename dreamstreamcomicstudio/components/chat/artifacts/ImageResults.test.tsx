import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImageResultsArtifact } from '../../../apiTypes';
import { ImageResults, PICTURE_WAIT_MS } from './ImageResults';
import { PictureActions } from '../PictureActions';
import { TurnImages } from './TurnImages';
import { DensityProvider } from './kit';

const WIDTH = 640;
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ x: 0, y: 0, top: 0, left: 0, right: WIDTH, bottom: 400, width: WIDTH, height: 400, toJSON: () => ({}) }) as DOMRect);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

const picture = (i: number, extra: object = {}) => ({
  url: `https://cdn.example/${i}.jpg`,
  thumbnail: `https://thumb.example/${i}.jpg`,
  title: `Fox ${i}`,
  source: 'nature.example',
  pageUrl: `https://nature.example/${i}`,
  width: 1200,
  height: 800,
  ...extra
});
const many = (n: number): ImageResultsArtifact => ({ query: 'red foxes', images: Array.from({ length: n }, (_, i) => picture(i + 1)) });
const tiles = () => screen.getAllByRole('button', { name: /^Open picture/ });

describe('ImageResults', () => {
  it('reserves every picture’s space before anything loads, and says where each is from', () => {
    render(<ImageResults data={many(6)} />);
    expect(screen.getByText('Pictures of red foxes')).toBeTruthy();
    expect(screen.getByText('6 pictures')).toBeTruthy();
    expect(tiles()).toHaveLength(6);
    for (const t of tiles()) {
      expect(parseInt(t.style.width, 10)).toBeGreaterThan(0);
      expect(parseInt(t.style.height, 10)).toBeGreaterThan(0);
      expect(t.querySelector('[data-slot="skeleton"]')).toBeTruthy();
      expect(t.querySelector('img')!.getAttribute('referrerpolicy')).toBe('no-referrer');
    }
    expect(screen.getAllByText('nature.example')).toHaveLength(6);
  });

  it('shows three rows, then the rest on request', () => {
    // jsdom has no layout: each tile says which row it is in.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const row = this.tagName === 'BUTTON' ? this.closest('ul')?.parentElement : null;
      const at = row ? [...row.parentElement!.children].indexOf(row) : 0;
      return new DOMRect(0, at * 200, WIDTH, row ? 190 : 400);
    });
    const { container } = render(<ImageResults data={many(24)} />);
    const cut = () => container.querySelector<HTMLElement>('.overflow-hidden[style*="height"]:not(button)')?.style.height;
    expect(cut()).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show all 24' }));
    expect(cut()).toBeUndefined();
    expect(tiles()).toHaveLength(24);
    expect(screen.queryByRole('button', { name: 'Show all 24' })).toBeNull();
  });

  it('tries the full picture when the small copy fails, then says so and links to the page', () => {
    render(<ImageResults data={many(3)} />);
    const tile = tiles()[1];
    expect(tile.querySelector('img')!.getAttribute('src')).toBe('https://thumb.example/2.jpg');
    fireEvent.error(tile.querySelector('img')!);
    expect(tile.querySelector('img')!.getAttribute('src')).toBe('https://cdn.example/2.jpg');
    fireEvent.error(tile.querySelector('img')!);
    expect(tiles()).toHaveLength(2);
    expect(screen.getByText('Fox 2')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Open source: Fox 2' });
    expect(link.getAttribute('href')).toBe('https://nature.example/2');
    expect(link.getAttribute('rel')).toContain('noopener');
  });

  it('a picture that never answers is not left as an empty box: its other copy is tried, then the box says so', () => {
    vi.useFakeTimers();
    try {
      render(<ImageResults data={many(2)} />);
      fireEvent.load(tiles()[0].querySelector('img')!);
      act(() => { vi.advanceTimersByTime(PICTURE_WAIT_MS + 10); });
      expect(tiles()[1].querySelector('img')!.getAttribute('src')).toBe('https://cdn.example/2.jpg');
      act(() => { vi.advanceTimersByTime(PICTURE_WAIT_MS + 10); });
      expect(screen.getAllByText('Still loading')).toHaveLength(1);
      expect(tiles()[1].querySelector('[data-slot="skeleton"]')).toBeNull();
      // It is still being asked for: it shows if it arrives after all.
      expect(tiles()[1].querySelector('img')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('never trims a made picture, and does not print its internal maker id', () => {
    render(<ImageResults data={{ generated: true, images: [picture(1, { source: 'maker-id', pageUrl: undefined }), picture(2, { source: 'maker-id', pageUrl: undefined })] }} />);
    for (const t of tiles()) {
      fireEvent.load(t.querySelector('img')!);
      expect(t.querySelector('img')!.className).toContain('object-contain');
    }
    expect(screen.queryByText('maker-id')).toBeNull();
  });

  it('gives one picture the card, no taller than 420 px', () => {
    render(<ImageResults data={{ generated: true, images: [picture(1, { width: 1024, height: 1024 })] }} />);
    const [tile] = tiles();
    expect(tile.style.width).toBe('420px');
    expect(tile.style.height).toBe('420px');
    expect(tile.querySelector('img')!.getAttribute('src')).toBe('https://cdn.example/1.jpg');
  });

  it('says the licence and author a source states, and copies them as one line', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    try {
      const open = { license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', author: 'A. Painter' };
      render(<ImageResults data={{ query: 'red foxes', images: [picture(1, open), picture(2)] }} />);
      expect(screen.getAllByText('CC BY-SA 4.0')).toHaveLength(1);
      fireEvent.click(tiles()[0]);
      const dialog = await screen.findByRole('dialog', { name: 'Pictures of red foxes' });
      expect(within(dialog).getByRole('link', { name: 'CC BY-SA 4.0' }).getAttribute('href')).toBe(open.licenseUrl);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Copy credit' }));
      await within(dialog).findByText('Credit copied');
      expect(writeText).toHaveBeenCalledWith('"Fox 1" by A. Painter, from nature.example. CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/). https://nature.example/1');
      // The next picture's source states nothing, so nothing is claimed and there is nothing to copy.
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
      expect(within(dialog).queryByRole('button', { name: /credit/i })).toBeNull();
      expect(within(dialog).queryByRole('link', { name: 'CC BY-SA 4.0' })).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('is one row at glance size, with the rest counted', () => {
    render(
      <DensityProvider value="compact">
        <ImageResults data={many(12)} />
      </DensityProvider>
    );
    const shown = tiles().length;
    expect(shown).toBeGreaterThan(2);
    expect(screen.getByText(`+${12 - shown}`)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Show all/ })).toBeNull();
  });

  it('says in its glance how many, of what and from where', () => {
    render(<DensityProvider value="compact"><ImageResults data={{ query: 'red foxes', images: [picture(1), picture(2, { source: 'wild.example' })] }} /></DensityProvider>);
    expect(screen.getByText('2 pictures of red foxes')).toBeTruthy();
    expect(screen.getByText('From nature.example and wild.example')).toBeTruthy();
  });

  it('puts one picture beside its words in the glance, with what can be done with it', () => {
    const asked = vi.fn();
    window.addEventListener('dreamstream:compose', asked);
    render(<DensityProvider value="compact"><ImageResults data={{ images: [picture(1)] }} /></DensityProvider>);
    expect(screen.getByText('1,200 by 800 px')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Find more like this' }));
    expect(asked.mock.calls[0][0].detail.text).toBe('Find more pictures like “Fox 1” (https://nature.example/1)');
    window.removeEventListener('dreamstream:compose', asked);
  });

  it('gives a made picture to the next message, and a link to one that lives elsewhere', async () => {
    const attached = vi.fn();
    const asked = vi.fn();
    window.addEventListener('dreamstream:attach', attached);
    window.addEventListener('dreamstream:compose', asked);
    const made = 'data:image/png;base64,AAAA';
    const { unmount } = render(<ImageResults data={{ generated: true, images: [{ url: made, title: 'Lantern shop' }] }} />);
    expect(screen.queryByRole('button', { name: 'Find more like this' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Use in my next message' }));
    await waitFor(() => expect(attached.mock.calls[0]?.[0].detail).toEqual({ name: 'Lantern shop', mimeType: 'image/png', kind: 'image', dataUrl: made }));
    unmount();
    render(<ImageResults data={{ images: [picture(1)] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Use in my next message' }));
    await waitFor(() => expect(asked.mock.calls[0]?.[0].detail.text).toBe('About the picture “Fox 1” (https://nature.example/1): '));
    window.removeEventListener('dreamstream:attach', attached);
    window.removeEventListener('dreamstream:compose', asked);
  });

  it('can show only the ones whose source states a licence', () => {
    render(<ImageResults data={{ query: 'red foxes', images: [picture(1, { license: 'CC0 1.0' }), picture(2), picture(3, { license: 'CC BY 4.0' })] }} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Licence stated' }));
    expect(tiles().map((t) => t.getAttribute('aria-label'))).toEqual(['Open picture 1 of 2: Fox 1', 'Open picture 2 of 2: Fox 3']);
    cleanup();
    render(<ImageResults data={many(2)} />);
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByText(/No licence was stated for these/)).toBeTruthy();
  });

  it('opens the viewer on the picture pressed and gives focus back to the last one seen', async () => {
    render(<ImageResults data={many(6)} />);
    fireEvent.click(tiles()[2]);
    const dialog = await screen.findByRole('dialog', { name: 'Pictures of red foxes' });
    expect(within(dialog).getByRole('status').textContent).toBe('3 of 6');
    await waitFor(() => expect(document.activeElement?.getAttribute('data-slot')).toBe('lightbox'));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(within(dialog).getByRole('status').textContent).toBe('4 of 6');
    expect(within(dialog).getByRole('link', { name: 'nature.example' }).getAttribute('href')).toBe('https://nature.example/4');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Open picture 4 of 6: Fox 4'));
  });

  it('says so when there is nothing to show, and survives malformed data', () => {
    render(<ImageResults data={{ images: null } as unknown as ImageResultsArtifact} />);
    expect(screen.getByText('There are no pictures to show here.')).toBeTruthy();
    cleanup();
    render(<ImageResults data={null as unknown as ImageResultsArtifact} />);
    expect(screen.getByText('There are no pictures to show here.')).toBeTruthy();
  });
});

describe('PictureActions', () => {
  it('saves a made picture under its own name, and opens one from another site', () => {
    const { rerender } = render(<PictureActions src="data:image/jpeg;base64,AA" name="A fox, at dawn!" />);
    expect(screen.getByRole('link', { name: 'Save picture' }).getAttribute('download')).toBe('a-fox-at-dawn.jpg');
    rerender(<PictureActions src="https://cdn.example/1.jpg" name="Fox" />);
    const open = screen.getByRole('link', { name: 'Open the full picture in a new tab' });
    expect(open.getAttribute('target')).toBe('_blank');
    expect(open.hasAttribute('download')).toBe(false);
  });
});

describe('TurnImages', () => {
  const old = [{ url: 'https://cdn.example/1.jpg', title: 'Fox', source: 'https://www.nature.example/1' }, { url: 'https://cdn.example/2.jpg', title: 'Cub' }];

  it('draws an older chat’s pictures as the new card', async () => {
    await act(async () => void render(<TurnImages images={old} />));
    expect(tiles()).toHaveLength(2);
    expect(screen.getByText('nature.example')).toBeTruthy();
  });

  it('draws nothing when the turn’s own card shows them all, or there are none', async () => {
    const card = { type: 'image_results', data: { images: old } };
    const { container, rerender } = render(<TurnImages images={old} artifacts={[card]} />);
    expect(container.innerHTML).toBe('');
    rerender(<TurnImages images={undefined} artifacts={undefined} />);
    expect(container.innerHTML).toBe('');
  });
});
