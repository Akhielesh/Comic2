import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Lightbox, LightboxDialog, type LightboxItem, type LightboxProps } from './Lightbox';

// The stage is 1000 × 600 with its corner at 0,0, so its centre is 500,300.
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ x: 0, y: 0, top: 0, left: 0, right: 1000, bottom: 600, width: 1000, height: 600, toJSON: () => ({}) }) as DOMRect);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const items: LightboxItem[] = [1, 2, 3, 4].map((n) => ({ key: `p${n}`, src: `https://cdn.example/${n}.jpg`, thumb: `https://thumb.example/${n}.jpg`, alt: `Page ${n}`, width: 2000, height: 1200 }));
const Viewer: React.FC<Partial<LightboxProps> & { start?: number }> = ({ start = 1, ...props }) => {
  const [index, setIndex] = useState(start);
  return <Lightbox items={items} index={index} onIndexChange={setIndex} label="Pages" immersive {...props} />;
};
const root = () => document.querySelector<HTMLElement>('[data-slot="lightbox"]')!;
const stage = () => document.querySelector<HTMLElement>('[data-slot="lightbox-stage"]')!;
const zoomed = () => document.querySelector<HTMLElement>('[data-lightbox-slide="current"] > div')!;
const view = () => {
  const m = /translate\((-?[\d.e-]+)px, (-?[\d.e-]+)px\) scale\(([\d.e-]+)\)/.exec(zoomed().style.transform);
  return m ? { x: +m[1], y: +m[2], k: +m[3] } : { x: 0, y: 0, k: 1 };
};
const under = (px: number, py: number) => { const v = view(); return [(px - 500 - v.x) / v.k, (py - 300 - v.y) / v.k]; };
const pointer = (type: string, id: number, x: number, y: number, pointerType = 'touch') => fireEvent(stage(), Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }), { pointerId: id, pointerType }));
const status = () => screen.getByRole('status').textContent;

describe('Lightbox zoom', () => {
  it('keeps the point under the cursor on a wheel, and stops the page from scrolling', () => {
    render(<Viewer />);
    const before = under(700, 180);
    let notPrevented = true;
    for (let i = 0; i < 4; i += 1) notPrevented = fireEvent.wheel(stage(), { deltaY: -100, clientX: 700, clientY: 180 });
    expect(notPrevented).toBe(false);
    expect(view().k).toBeGreaterThan(2);
    const after = under(700, 180);
    expect(after[0]).toBeCloseTo(before[0], 3);
    expect(after[1]).toBeCloseTo(before[1], 3);
  });

  it('leaves a plain wheel to the page when it sits inside one, but takes a trackpad pinch', () => {
    render(<Viewer immersive={false} />);
    expect(fireEvent.wheel(stage(), { deltaY: -100, clientX: 700, clientY: 180 })).toBe(true);
    expect(view().k).toBe(1);
    expect(fireEvent.wheel(stage(), { deltaY: -20, ctrlKey: true, clientX: 700, clientY: 180 })).toBe(false);
    expect(view().k).toBeGreaterThan(1);
  });

  it('pinches about the fingers', () => {
    render(<Viewer />);
    pointer('pointerdown', 1, 550, 300);
    pointer('pointerdown', 2, 650, 300);
    const before = under(600, 300);
    pointer('pointermove', 1, 500, 300);
    pointer('pointermove', 2, 700, 300);
    expect(view().k).toBeCloseTo(2, 5);
    expect(under(600, 300)[0]).toBeCloseTo(before[0], 3);
    pointer('pointerup', 1, 500, 300);
    pointer('pointerup', 2, 700, 300);
    expect(view().k).toBeCloseTo(2, 5);
    expect(status()).toBe('2 of 4');
  });

  it('goes to 2x and back on a double tap', () => {
    render(<Viewer />);
    const tap = () => {
      pointer('pointerdown', 1, 600, 300);
      pointer('pointerup', 1, 600, 300);
    };
    tap();
    tap();
    expect(view().k).toBe(2);
    tap();
    tap();
    expect(view().k).toBe(1);
  });

  it('moves a zoomed picture with a drag or the arrows instead of turning, and never past its edge', () => {
    render(<Viewer />);
    fireEvent.keyDown(root(), { key: '+' });
    fireEvent.keyDown(root(), { key: '+' });
    const k = view().k;
    expect(k).toBeCloseTo(2.25, 5);
    fireEvent.keyDown(root(), { key: 'ArrowRight' });
    expect(view().x).toBe(-80);
    pointer('pointerdown', 1, 500, 300);
    pointer('pointermove', 1, 100, 300);
    pointer('pointermove', 1, -5000, 300);
    pointer('pointerup', 1, -5000, 300);
    expect(view().x).toBeCloseTo((-1000 * (k - 1)) / 2, 5);
    expect(status()).toBe('2 of 4');
    fireEvent.keyDown(root(), { key: '0' });
    expect(view()).toEqual({ x: 0, y: 0, k: 1 });
    fireEvent.keyDown(root(), { key: 'ArrowRight' });
    expect(status()).toBe('3 of 4');
  });

  it('starts every picture at fit', () => {
    render(<Viewer />);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(view().k).toBeGreaterThan(1);
    fireEvent.click(screen.getByRole('button', { name: 'Next picture' }));
    expect(view().k).toBe(1);
    expect(document.querySelectorAll('[style*="scale("]')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Zoom out' })).toHaveProperty('disabled', true);
  });

  it('ignores browser shortcuts such as Ctrl and plus', () => {
    render(<Viewer />);
    fireEvent.keyDown(root(), { key: '+', ctrlKey: true });
    expect(view().k).toBe(1);
  });
});

describe('Lightbox pictures', () => {
  const full = () => [...document.querySelectorAll<HTMLImageElement>('[data-slot="lightbox-stage"] img:not([data-lightbox-thumb])')].map((i) => i.getAttribute('src'));

  it('loads the neighbours once the picture on show has arrived', () => {
    render(<Viewer />);
    expect(full()).toEqual(['https://cdn.example/2.jpg']);
    fireEvent.load(document.querySelector('[data-lightbox-slide="current"] img:not([data-lightbox-thumb])')!);
    expect(full().sort()).toEqual(['https://cdn.example/1.jpg', 'https://cdn.example/2.jpg', 'https://cdn.example/3.jpg']);
  });

  it('keeps the small copy and says so when the full picture does not load', () => {
    render(<Viewer />);
    fireEvent.error(document.querySelector('[data-lightbox-slide="current"] img:not([data-lightbox-thumb])')!);
    expect(screen.getByText('Small preview only. The full picture did not load.')).toBeTruthy();
    expect(document.querySelector('[data-lightbox-slide="current"] img[data-lightbox-thumb]')).toBeTruthy();
  });

  it('says a picture did not load when there is nothing to show, and offers no zoom', () => {
    render(<Viewer items={[{ key: 'a', src: 'https://cdn.example/x.jpg', alt: 'Gone' }]} start={0} />);
    fireEvent.error(document.querySelector('[data-lightbox-slide="current"] img')!);
    expect(screen.getByText('This picture did not load')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull();
  });

  it('closes on a pull down, and a mostly sideways one turns the page', () => {
    const onClose = vi.fn();
    render(<Viewer onClose={onClose} />);
    pointer('pointerdown', 1, 500, 200);
    pointer('pointermove', 1, 505, 260);
    pointer('pointermove', 1, 510, 400);
    pointer('pointerup', 1, 510, 400);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(status()).toBe('2 of 4');
  });

  it('forgets a gesture the browser took over', () => {
    render(<Viewer />);
    pointer('pointerdown', 1, 600, 300);
    act(() => void window.dispatchEvent(new Event('pointercancel')));
    pointer('pointerup', 1, 300, 300);
    expect(status()).toBe('2 of 4');
  });
});

describe('LightboxDialog', () => {
  const Opener: React.FC = () => {
    const [open, setOpen] = useState(false);
    const [index, setIndex] = useState(0);
    return (
      <>
        <button onClick={() => setOpen(true)}>Look</button>
        <LightboxDialog open={open} onOpenChange={setOpen} items={items} index={index} onIndexChange={setIndex} label="Pages" />
      </>
    );
  };

  it('takes focus on open and gives it back to what opened it', async () => {
    render(<Opener />);
    const look = screen.getByRole('button', { name: 'Look' });
    look.focus();
    fireEvent.click(look);
    expect(await screen.findByRole('dialog', { name: 'Pages' })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(root()));
    fireEvent.keyDown(root(), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(look));
  });

  it('keeps its Escape to itself, so what it was opened from stays open', async () => {
    const behind = vi.fn();
    window.addEventListener('keydown', behind);
    render(<Opener />);
    fireEvent.click(screen.getByRole('button', { name: 'Look' }));
    await waitFor(() => expect(document.activeElement).toBe(root()));
    fireEvent.keyDown(root(), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    window.removeEventListener('keydown', behind);
    expect(behind).not.toHaveBeenCalled();
  });
});
