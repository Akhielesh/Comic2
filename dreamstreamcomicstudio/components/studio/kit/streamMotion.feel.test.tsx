// @vitest-environment jsdom
// ImageDevelop and fn-feel's `ready` moment (docs/features/comic-studio-motion.md § Studio feel): the box holds the
// comic's own placeholder (ART_PLACEHOLDER) until the art arrives, a fresh picture plays one glow pass (DEVELOP) beside
// the existing opacity/transform develop, `onDevelop` fires when a develop starts (never when it doesn't), and a picture
// that developed on a surface never develops there again in the visit (`once`). Synthetic urls only.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ImageDevelop } from './streamMotion';
import { __resetPlayedOnce } from '../../ds/playedOnce';
import { ART_PLACEHOLDER, DEVELOP } from '../../chat/studioDesign';

const realAnimate = (Element.prototype as unknown as { animate?: unknown }).animate;
const realDecode = (HTMLImageElement.prototype as unknown as { decode?: unknown }).decode;
const realConnection = Object.getOwnPropertyDescriptor(navigator, 'connection');
const finishes: Array<() => void> = [];
let pendingDecode: { promise: Promise<void>; resolve: () => void };

const setReduced = (reduce: boolean) => {
  (window as unknown as { matchMedia: unknown }).matchMedia = (query: string) => ({
    matches: reduce && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => true,
    onchange: null
  });
};

beforeEach(() => {
  __resetPlayedOnce();
  finishes.length = 0;
  setReduced(false);
  (Element.prototype as unknown as { animate?: unknown }).animate = function () {
    let finish!: () => void;
    const finished = new Promise<void>((r) => (finish = r));
    finishes.push(finish);
    return { finished, cancel: vi.fn() } as unknown as Animation;
  };
  (HTMLImageElement.prototype as unknown as { decode?: unknown }).decode = vi.fn(() => {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => (resolve = r));
    pendingDecode = { promise, resolve };
    return promise;
  });
});

afterEach(() => {
  cleanup();
  if (realAnimate === undefined) delete (Element.prototype as unknown as { animate?: unknown }).animate;
  else (Element.prototype as unknown as { animate?: unknown }).animate = realAnimate;
  if (realDecode === undefined) delete (HTMLImageElement.prototype as unknown as { decode?: unknown }).decode;
  else (HTMLImageElement.prototype as unknown as { decode?: unknown }).decode = realDecode;
  if (realConnection) Object.defineProperty(navigator, 'connection', realConnection);
  else delete (navigator as unknown as { connection?: unknown }).connection;
  delete (window as unknown as { matchMedia?: unknown }).matchMedia;
  vi.restoreAllMocks();
});

const arrive = async (img: HTMLElement) => {
  act(() => {
    fireEvent.load(img);
  });
  await act(async () => {
    pendingDecode.resolve();
    await pendingDecode.promise;
  });
};
const finishAll = async () => {
  await act(async () => {
    for (const f of finishes) f();
    await Promise.resolve();
    await Promise.resolve();
  });
};

const page = (props: Partial<React.ComponentProps<typeof ImageDevelop>> = {}) => (
  <ImageDevelop src="https://cdn.test/u/proj/pages/p1-v2.png" alt="page one" once="page:u/proj/pages/p1-v2.png" {...props} />
);

describe('ImageDevelop: the ready moment', () => {
  it('waits on the comic’s own placeholder, then develops with one glow pass and says so once', async () => {
    const onDevelop = vi.fn();
    const { container } = render(page({ onDevelop }));
    const box = container.firstElementChild as HTMLElement;
    expect(container.querySelector('[data-develop-placeholder]')!.className).toContain(ART_PLACEHOLDER);
    expect(box.className).not.toContain(DEVELOP);
    expect(onDevelop).not.toHaveBeenCalled();
    await arrive(screen.getByAltText('page one'));
    expect(box.className).toContain(DEVELOP);
    expect(onDevelop).toHaveBeenCalledTimes(1);
    await finishAll();
    // The pass is over: the glow class leaves with the develop's own layers.
    expect(box.className).not.toContain(DEVELOP);
    expect(onDevelop).toHaveBeenCalledTimes(1);
  });

  it('played once: the same picture on the same surface only appears on a remount', async () => {
    const onDevelop = vi.fn();
    const first = render(page({ onDevelop }));
    await arrive(screen.getByAltText('page one'));
    await finishAll();
    first.unmount();
    const again = render(page({ onDevelop }));
    const box = again.container.firstElementChild as HTMLElement;
    // No gate: the picture is shown at once, with no placeholder, no develop and no second moment.
    expect(box.getAttribute('data-develop')).toBeNull();
    expect(again.container.querySelector('[data-develop-placeholder]')).toBeNull();
    expect(onDevelop).toHaveBeenCalledTimes(1);
  });

  it('another surface (its own once key) still develops the same picture', async () => {
    render(page());
    await arrive(screen.getByAltText('page one'));
    await finishAll();
    cleanup();
    const onDevelop = vi.fn();
    render(page({ once: 'thumb:u/proj/pages/p1-v2.png', onDevelop }));
    await arrive(screen.getByAltText('page one'));
    expect(onDevelop).toHaveBeenCalledTimes(1);
  });

  it('reduced motion and history: no develop, so no moment', async () => {
    setReduced(true);
    const onDevelop = vi.fn();
    const { container } = render(page({ onDevelop }));
    await arrive(screen.getByAltText('page one'));
    expect((container.firstElementChild as HTMLElement).className).not.toContain(DEVELOP);
    cleanup();
    setReduced(false);
    render(page({ onDevelop, active: false, once: 'page:other' }));
    expect(onDevelop).not.toHaveBeenCalled();
  });

  it('Save-Data: the develop still plays (opacity and transform), without the glow pass', async () => {
    Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
    const onDevelop = vi.fn();
    const { container } = render(page({ onDevelop }));
    await arrive(screen.getByAltText('page one'));
    expect(onDevelop).toHaveBeenCalledTimes(1);
    expect((container.firstElementChild as HTMLElement).className).not.toContain(DEVELOP);
  });
});
