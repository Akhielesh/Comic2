// A stored picture on a board page: the size it asks for, what stays on screen while links come and go, and the one
// quiet state when a file cannot be shown.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { AssetRef } from '../../../shared/comic/doc';
import { dropFile, providePictureLinks, type PictureTrouble } from '../live/pictureLinks';
import { Picture, fileForWidth } from './Picture';

const PATH = 'u/p/pages/1.webp';
const asset: AssetRef = {
  path: PATH,
  w: 1600,
  h: 2400,
  at: 1,
  source: 'generated',
  variants: [
    { path: 'u/p/pages/1.480.webp', w: 480, h: 720 },
    { path: 'u/p/pages/1.1080.webp', w: 1080, h: 1620 }
  ]
} as AssetRef;
const link = (path: string, token = 'a') => `https://cdn.test/${path}?token=${token}`;

const boxes = (width: number) => vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width, height: width * 1.5, top: 0, left: 0, right: width, bottom: width * 1.5, x: 0, y: 0, toJSON: () => ({}) } as DOMRect);
const phase = () => document.querySelector('[data-picture-phase]')!.getAttribute('data-picture-phase');
/** The browser delivered the file: jsdom loads nothing, so its size is given here. */
const arrive = (img: HTMLElement, width = 480) => {
  Object.defineProperty(img, 'naturalWidth', { value: width, configurable: true });
  Object.defineProperty(img, 'complete', { value: true, configurable: true });
  fireEvent.load(img);
};

beforeEach(() => {
  vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(1);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const file of ['1.webp', '1.480.webp', '1.1080.webp']) dropFile(`https://cdn.test/u/p/pages/${file}`);
});

describe('fileForWidth', () => {
  it('takes the smallest stored size that fills the box, a little stretch allowed, and never the original while sizes exist', () => {
    expect(fileForWidth(asset, 200, 1).path).toBe('u/p/pages/1.480.webp');
    expect(fileForWidth(asset, 200, 2).path).toBe('u/p/pages/1.480.webp');
    expect(fileForWidth(asset, 560, 1).path).toBe('u/p/pages/1.480.webp');
    expect(fileForWidth(asset, 640, 1).path).toBe('u/p/pages/1.1080.webp');
    expect(fileForWidth(asset, 1400, 2)).toEqual({ path: 'u/p/pages/1.1080.webp', heavy: false });
    expect(fileForWidth({ ...asset, variants: undefined }, 200, 1)).toEqual({ path: PATH, heavy: true });
  });
});

describe('Picture', () => {
  it('asks once, for the size its box needs', () => {
    boxes(300);
    const urlFor = vi.fn((p: unknown) => link(p as string));
    render(<Picture asset={asset} urlFor={urlFor} alt="Page 1" />);
    expect(new Set(urlFor.mock.calls.map((c) => c[0]))).toEqual(new Set(['u/p/pages/1.480.webp']));
    expect(screen.getByAltText('Page 1')).toHaveAttribute('src', link('u/p/pages/1.480.webp'));
  });

  it('waits on the comic’s own colour until the file is there, then shows it', () => {
    boxes(300);
    const { rerender } = render(<Picture asset={asset} urlFor={() => undefined} alt="Page 1" />);
    expect(phase()).toBe('wait');
    expect(screen.getByRole('img', { name: 'Loading Page 1' })).toBeInTheDocument();
    rerender(<Picture asset={asset} urlFor={(p) => link(p as string)} alt="Page 1" />);
    expect(phase()).toBe('wait');
    arrive(screen.getByAltText('Page 1'));
    expect(phase()).toBe('ready');
  });

  it('a link that runs out, and the new one for the same file, change nothing on screen', () => {
    boxes(300);
    const { rerender } = render(<Picture asset={asset} urlFor={(p) => link(p as string, 'a')} alt="Page 1" />);
    arrive(screen.getByAltText('Page 1'));
    rerender(<Picture asset={asset} urlFor={() => undefined} alt="Page 1" />);
    expect(phase()).toBe('ready');
    expect(screen.getByAltText('Page 1')).toHaveAttribute('src', link('u/p/pages/1.480.webp', 'a'));
    rerender(<Picture asset={asset} urlFor={(p) => link(p as string, 'b')} alt="Page 1" />);
    // Same file, newer signature: the picture is not downloaded a second time.
    expect(phase()).toBe('ready');
    expect(screen.getByAltText('Page 1')).toHaveAttribute('src', link('u/p/pages/1.480.webp', 'a'));
  });

  it('a picture seen on one screen stands in on the next while its larger copy arrives', () => {
    const box = boxes(300);
    const first = render(<Picture asset={asset} urlFor={(p) => link(p as string)} alt="Page 1" />);
    arrive(screen.getByAltText('Page 1'));
    first.unmount();
    box.mockReturnValue({ width: 900, height: 1350, top: 0, left: 0, right: 900, bottom: 1350, x: 0, y: 0, toJSON: () => ({}) } as DOMRect);
    render(<Picture asset={asset} urlFor={(p) => link(p as string)} alt="Page 1, large" />);
    expect(screen.getByAltText('Page 1, large')).toHaveAttribute('src', link('u/p/pages/1.1080.webp'));
    expect(phase()).toBe('ready');
    expect(document.querySelector('img[aria-hidden]')).toHaveAttribute('src', link('u/p/pages/1.480.webp'));
  });

  it('a file that cannot be shown says so once, with Try again; a refused one is never shown from memory', () => {
    boxes(300);
    let trouble: PictureTrouble | undefined;
    const retry = vi.fn();
    const stop = providePictureLinks({ trouble: () => trouble, retry });
    const { rerender } = render(<Picture asset={asset} urlFor={(p) => link(p as string)} alt="Page 1" />);
    arrive(screen.getByAltText('Page 1'));
    trouble = 'denied';
    rerender(<Picture asset={asset} urlFor={() => undefined} alt="Page 1" />);
    expect(phase()).toBe('lost');
    expect(screen.queryByAltText('Page 1')).toBeNull();
    expect(document.body.textContent).toContain('This picture didn’t load.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again: Page 1' }));
    // The size was refused, so the original is what is asked for.
    expect(retry).toHaveBeenCalledWith([PATH]);
    act(() => stop());
  });

  it('the same link is tried again by itself twice, then the person is told', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    boxes(300);
    render(<Picture asset={asset} urlFor={(p) => link(p as string)} alt="Page 1" />);
    fireEvent.error(screen.getByAltText('Page 1'));
    expect(phase()).toBe('wait');
    act(() => void vi.advanceTimersByTime(2_000));
    fireEvent.error(screen.getByAltText('Page 1'));
    expect(phase()).toBe('wait');
    act(() => void vi.advanceTimersByTime(8_000));
    fireEvent.error(screen.getByAltText('Page 1'));
    expect(phase()).toBe('lost');
    act(() => void vi.advanceTimersByTime(60_000));
    expect(phase()).toBe('lost');
    fireEvent.click(screen.getByRole('button', { name: 'Try again: Page 1' }));
    expect(phase()).toBe('wait');
    arrive(screen.getByAltText('Page 1'));
    expect(phase()).toBe('ready');
  });

  it('in a long wall the link is asked for only when the tile comes near', () => {
    boxes(300);
    let seen: (entries: { isIntersecting: boolean; target: Element }[]) => void = () => undefined;
    const observed: Element[] = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: typeof seen) {
          seen = cb;
        }
        observe(el: Element) {
          observed.push(el);
        }
        unobserve() {}
        disconnect() {}
      }
    );
    const urlFor = vi.fn((p: unknown) => link(p as string));
    // Its own scroller, so this test gets an observer of its own.
    render(
      <div style={{ overflowY: 'auto' }} ref={(el) => { if (el) Object.defineProperty(el, 'clientHeight', { value: 500 }); }}>
        <Picture asset={asset} urlFor={urlFor} alt="Page 1" whenNear />
      </div>
    );
    expect(urlFor).not.toHaveBeenCalled();
    act(() => seen(observed.map((target) => ({ isIntersecting: true, target }))));
    expect(urlFor).toHaveBeenCalled();
  });

  it('a blocked picture is never asked for', () => {
    boxes(300);
    const urlFor = vi.fn(() => 'https://cdn.test/x');
    render(<Picture asset={{ ...asset, safety: { assessed: 'X' } } as AssetRef} urlFor={urlFor} alt="Page 1" />);
    expect(urlFor).not.toHaveBeenCalled();
    expect(document.querySelector('img')).toBeNull();
  });
});
