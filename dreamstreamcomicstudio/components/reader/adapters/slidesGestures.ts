// Slides under a hand: two fingers, a trackpad or a wheel with ctrl held make them larger and the point between the fingers
// stays under them; two taps go close to a spot and back; a swipe to the side goes to the next slide.
import { SWIPE_MIN_PX } from '../../ds/Lightbox';
import { prefersReducedMotion } from '../../ds/useReducedMotion';
import type { Held, SlideStage } from './slidesStage';

/** Safari on a Mac tells a trackpad's pinch with events of its own. */
interface GestureEvent extends UIEvent {
  scale: number;
  clientX: number;
  clientY: number;
}
interface Zooming {
  scale: number;
  held: Held | null;
  /** For fingers: how far apart they were. */
  apart: number;
}
const TAPS_MS = 300;
const GROW_MS = 220;
const SWIPE_MS = 700;
/** How much closer two taps go. */
const CLOSER = 2.4;
const SAFARI = ['gesturestart', 'gesturechange', 'gestureend'] as const;

export class SlideGestures {
  private zooming: Zooming | null = null;
  private wanted: { scale: number; x: number; y: number } | null = null;
  private frame = 0;
  private settle: ReturnType<typeof setTimeout> | undefined;
  private touch: { x: number; y: number; at: number; top: number; left: number; moved: boolean; many: boolean } | null = null;
  private lastTap: { x: number; y: number; at: number } | null = null;

  constructor(private stage: SlideStage) {
    const { host } = stage;
    host.addEventListener('wheel', this.onWheel, { passive: false });
    host.addEventListener('touchstart', this.onTouchStart, { passive: true });
    host.addEventListener('touchmove', this.onTouchMove, { passive: false });
    host.addEventListener('touchend', this.onTouchEnd, { passive: false });
    host.addEventListener('touchcancel', this.onTouchEnd, { passive: false });
    for (const name of SAFARI) host.addEventListener(name, this.onGesture as EventListener, { passive: false });
  }
  end(): void {
    const { host } = this.stage;
    host.removeEventListener('wheel', this.onWheel);
    host.removeEventListener('touchstart', this.onTouchStart);
    host.removeEventListener('touchmove', this.onTouchMove);
    host.removeEventListener('touchend', this.onTouchEnd);
    host.removeEventListener('touchcancel', this.onTouchEnd);
    for (const name of SAFARI) host.removeEventListener(name, this.onGesture as EventListener);
    clearTimeout(this.settle);
    cancelAnimationFrame(this.frame);
  }

  private at(clientX: number, clientY: number): { x: number; y: number } {
    const area = this.stage.host.getBoundingClientRect();
    return { x: clientX - area.left, y: clientY - area.top };
  }
  private begin(x: number, y: number, apart = 1): Zooming {
    this.stage.holding = true;
    return (this.zooming = { scale: this.stage.shownAt, held: this.stage.pointUnder(x, y), apart });
  }
  /** Once a frame, however many events come. */
  private zoom(scale: number, x: number, y: number): void {
    this.wanted = { scale, x, y };
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      this.apply();
    });
  }
  private apply(): void {
    const { wanted, zooming } = this;
    if (wanted) this.stage.zoomAt(wanted.scale, wanted.x, wanted.y, zooming?.held ?? null);
    this.wanted = null;
  }
  private done(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.apply();
    this.zooming = null;
    this.stage.holding = false;
    this.stage.zoomSettled();
  }

  private onWheel = (e: WheelEvent): void => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const { x, y } = this.at(e.clientX, e.clientY);
    const zooming = this.zooming ?? this.begin(x, y);
    const by = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
    // A click of a mouse's wheel is one step; a trackpad says many small ones.
    zooming.scale = Math.min(6, Math.max(0.05, zooming.scale * (Math.abs(by) >= 40 ? Math.exp(-Math.sign(by) * 0.16) : Math.exp(-by * 0.01))));
    this.zoom(zooming.scale, x, y);
    clearTimeout(this.settle);
    this.settle = setTimeout(() => this.done(), 180);
  };
  private onGesture = (e: GestureEvent): void => {
    e.preventDefault();
    if (this.touch) return;
    const { x, y } = this.at(e.clientX, e.clientY);
    if (e.type === 'gesturestart') this.begin(x, y);
    if (!this.zooming) return;
    if (e.type === 'gesturechange') this.zoom(this.zooming.scale * e.scale, x, y);
    if (e.type === 'gestureend') this.done();
  };

  private between(touches: TouchList): { apart: number; x: number; y: number } {
    const [a, b] = [touches[0], touches[1]];
    return { apart: Math.max(24, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)), ...this.at((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2) };
  }
  private onTouchStart = (e: TouchEvent): void => {
    const { host } = this.stage;
    if (e.touches.length === 1) {
      const { clientX, clientY } = e.touches[0];
      this.touch = { x: clientX, y: clientY, at: performance.now(), top: host.scrollTop, left: host.scrollLeft, moved: false, many: false };
      return;
    }
    if (this.touch) this.touch.many = true;
    if (e.touches.length !== 2) return;
    const { apart, x, y } = this.between(e.touches);
    this.begin(x, y, apart);
  };
  private onTouchMove = (e: TouchEvent): void => {
    const { zooming, touch } = this;
    if (zooming && e.touches.length === 2) {
      if (e.cancelable) e.preventDefault();
      const { apart, x, y } = this.between(e.touches);
      return this.zoom((zooming.scale * apart) / zooming.apart, x, y);
    }
    if (touch && Math.hypot(e.touches[0].clientX - touch.x, e.touches[0].clientY - touch.y) > 10) touch.moved = true;
  };
  private onTouchEnd = (e: TouchEvent): void => {
    if (this.zooming) {
      if (e.touches.length < 2) this.done();
      return;
    }
    const { touch, lastTap } = this;
    const { host } = this.stage;
    if (e.touches.length) return;
    this.touch = null;
    this.lastTap = null;
    if (e.type === 'touchcancel' || !touch || touch.many || window.getSelection()?.isCollapsed === false) return;
    const now = performance.now();
    const { clientX, clientY } = e.changedTouches[0];
    if (touch.moved) {
      const [dx, dy] = [clientX - touch.x, clientY - touch.y];
      const across = Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) > Math.abs(dy) * 1.8 && now - touch.at < SWIPE_MS;
      // Where the slide is wider than the window the same movement shows its other side.
      if (across && host.scrollWidth <= host.clientWidth + 1 && Math.abs(host.scrollTop - touch.top) < 24) this.stage.goTo(this.stage.current().number + (dx < 0 ? 1 : -1), { smooth: true });
      return;
    }
    if (now - touch.at > 260 || host.scrollTop !== touch.top || (e.target as Element).closest?.('button,[role="link"]')) return;
    if (lastTap && now - lastTap.at < TAPS_MS && Math.hypot(lastTap.x - touch.x, lastTap.y - touch.y) < 28) {
      if (e.cancelable) e.preventDefault();
      return this.twice(touch.x, touch.y);
    }
    this.lastTap = { x: touch.x, y: touch.y, at: now };
  };

  private twice(clientX: number, clientY: number): void {
    const { stage } = this;
    const { x, y } = this.at(clientX, clientY);
    const from = stage.shownAt;
    const fit = stage.fitWidth;
    const to = from > fit * 1.05 ? fit : fit * CLOSER;
    this.begin(x, y);
    const began = performance.now();
    const long = prefersReducedMotion() ? 0 : GROW_MS;
    const step = (): void => {
      const part = long ? Math.min(1, (performance.now() - began) / long) : 1;
      this.wanted = { scale: from * (to / from) ** (1 - (1 - part) ** 3), x, y };
      this.apply();
      if (part < 1) this.frame = requestAnimationFrame(step);
      else this.done();
    };
    step();
  }
}
