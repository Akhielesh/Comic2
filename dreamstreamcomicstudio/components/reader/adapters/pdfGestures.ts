// Making the page larger by hand: two fingers, a trackpad, a wheel with ctrl held, and two taps, which fit the column under
// the finger to the screen. The point between the fingers stays under them, and the page is drawn sharp when they let go.
import { prefersReducedMotion } from '../../ds/useReducedMotion';
import type { PdfSelect } from './pdfSelect';
import type { PdfStage } from './pdfStage';

type Held = ReturnType<PdfStage['pointUnder']>;
/** Safari on a Mac tells a trackpad's pinch with events of its own. */
interface GestureEvent extends UIEvent {
  scale: number;
  clientX: number;
  clientY: number;
}
const TAPS_MS = 300;
const GROW_MS = 220;

export class PdfGestures {
  private pinch: { apart: number; scale: number; held: Held } | null = null;
  private latest: { scale: number; x: number; y: number } | null = null;
  private frame = 0;
  private settle: ReturnType<typeof setTimeout> | undefined;
  private wheel: { scale: number; held: Held } | null = null;
  private tap: { x: number; y: number; at: number; start: number; moved: boolean; many: boolean } | null = null;
  private lastTap: { x: number; y: number; at: number } | null = null;

  constructor(
    private stage: PdfStage,
    private select: PdfSelect
  ) {
    const { host } = stage;
    host.addEventListener('wheel', this.onWheel, { passive: false });
    host.addEventListener('touchstart', this.onTouchStart, { passive: true });
    host.addEventListener('touchmove', this.onTouchMove, { passive: false });
    host.addEventListener('touchend', this.onTouchEnd, { passive: false });
    host.addEventListener('touchcancel', this.onTouchEnd, { passive: false });
    host.addEventListener('pointerdown', this.onPointer, { capture: true });
    for (const name of ['gesturestart', 'gesturechange', 'gestureend']) host.addEventListener(name, this.onGesture as EventListener, { passive: false });
  }
  end(): void {
    const { host } = this.stage;
    host.removeEventListener('wheel', this.onWheel);
    host.removeEventListener('touchstart', this.onTouchStart);
    host.removeEventListener('touchmove', this.onTouchMove);
    host.removeEventListener('touchend', this.onTouchEnd);
    host.removeEventListener('touchcancel', this.onTouchEnd);
    host.removeEventListener('pointerdown', this.onPointer, { capture: true });
    for (const name of ['gesturestart', 'gesturechange', 'gestureend']) host.removeEventListener(name, this.onGesture as EventListener);
    clearTimeout(this.settle);
    cancelAnimationFrame(this.frame);
  }

  private onPointer = (e: PointerEvent): void => this.select.pointerWas(e.pointerType);

  private at(clientX: number, clientY: number): { x: number; y: number } {
    const area = this.stage.host.getBoundingClientRect();
    return { x: clientX - area.left, y: clientY - area.top };
  }
  private scaleUnder(): number {
    return this.stage.shownAt;
  }
  /** Once a frame, however many events come. */
  private zoom(scale: number, x: number, y: number, held: () => Held): void {
    this.latest = { scale, x, y };
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (this.latest) this.stage.zoomAt(this.latest.scale, this.latest.x, this.latest.y, held());
      this.latest = null;
    });
  }
  private done(): void {
    if (this.latest) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      const held = this.pinch?.held ?? this.wheel?.held;
      this.stage.zoomAt(this.latest.scale, this.latest.x, this.latest.y, held);
      this.latest = null;
    }
    this.pinch = null;
    this.wheel = null;
    this.stage.holding = false;
    this.stage.zoomSettled();
  }

  /* ---------------------------------------------------------------------------------------------- wheel and trackpad */

  private onWheel = (e: WheelEvent): void => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const { x, y } = this.at(e.clientX, e.clientY);
    this.wheel ??= { scale: this.scaleUnder(), held: this.stage.pointUnder(x, y) };
    const { wheel } = this;
    // The pointer may wander while the wheel turns: the page is held where it is now.
    if (Math.hypot(wheel.held.x - x, wheel.held.y - y) > 4) wheel.held = this.stage.pointUnder(x, y);
    const by = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
    // A click of a mouse's wheel is one step; a trackpad says many small ones.
    wheel.scale = Math.min(8, Math.max(0.1, wheel.scale * (Math.abs(by) >= 40 ? Math.exp(-Math.sign(by) * 0.16) : Math.exp(-by * 0.01))));
    this.stage.holding = true;
    this.zoom(wheel.scale, x, y, () => wheel.held);
    clearTimeout(this.settle);
    this.settle = setTimeout(() => this.done(), 180);
  };
  private gesture: { scale: number; held: Held } | null = null;
  private onGesture = (e: GestureEvent): void => {
    e.preventDefault();
    if (this.pinch || this.tap?.many) return;
    const { x, y } = this.at(e.clientX, e.clientY);
    if (e.type === 'gesturestart') this.gesture = { scale: this.scaleUnder(), held: this.stage.pointUnder(x, y) };
    const { gesture } = this;
    if (!gesture) return;
    this.stage.holding = true;
    if (e.type === 'gesturechange') this.zoom(gesture.scale * e.scale, x, y, () => gesture.held);
    if (e.type === 'gestureend') {
      this.gesture = null;
      this.done();
    }
  };

  /* ---------------------------------------------------------------------------------------------- fingers */

  private between(touches: TouchList): { apart: number; x: number; y: number } {
    const [a, b] = [touches[0], touches[1]];
    return { apart: Math.max(24, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)), ...this.at((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2) };
  }
  private onTouchStart = (e: TouchEvent): void => {
    if (e.touches.length === 1) {
      const { clientX, clientY } = e.touches[0];
      this.tap = { x: clientX, y: clientY, at: performance.now(), start: this.stage.host.scrollTop, moved: false, many: false };
      return;
    }
    if (this.tap) this.tap.many = true;
    if (e.touches.length !== 2) return;
    const { apart, x, y } = this.between(e.touches);
    this.pinch = { apart, scale: this.scaleUnder(), held: this.stage.pointUnder(x, y) };
    this.stage.holding = true;
  };
  private onTouchMove = (e: TouchEvent): void => {
    if (this.pinch && e.touches.length === 2) {
      if (e.cancelable) e.preventDefault();
      const { pinch } = this;
      const { apart, x, y } = this.between(e.touches);
      this.zoom((pinch.scale * apart) / pinch.apart, x, y, () => pinch.held);
      return;
    }
    const { tap } = this;
    if (tap && Math.hypot(e.touches[0].clientX - tap.x, e.touches[0].clientY - tap.y) > 10) tap.moved = true;
  };
  private onTouchEnd = (e: TouchEvent): void => {
    if (this.pinch) {
      if (e.touches.length < 2) this.done();
      return;
    }
    const { tap, lastTap } = this;
    this.tap = null;
    this.lastTap = null;
    const now = performance.now();
    if (e.type === 'touchcancel' || !tap || tap.moved || tap.many || now - tap.at > 260 || this.stage.host.scrollTop !== tap.start) return;
    if ((e.target as Element).closest?.('button')) return;
    if (lastTap && now - lastTap.at < TAPS_MS && Math.hypot(lastTap.x - tap.x, lastTap.y - tap.y) < 28) {
      if (e.cancelable) e.preventDefault();
      this.twice(tap.x, tap.y);
      return;
    }
    this.lastTap = { x: tap.x, y: tap.y, at: now };
  };

  /** Two taps: the column under the finger as wide as the screen, and two more go back. */
  private twice(clientX: number, clientY: number): void {
    const { stage } = this;
    const width = stage.host.clientWidth;
    const { x, y } = this.at(clientX, clientY);
    const now = this.scaleUnder();
    if (stage.zoomNow !== 'width' && stage.zoomNow !== 'page') {
      const fit = stage.fitWidth;
      if (now > fit * 1.05) {
        const held = stage.pointUnder(x, y);
        return this.grow(now, fit, held, x, y, x, y);
      }
    }
    const at = stage.pageAt(clientX, clientY, true);
    if (!at) return;
    let to = now * 2;
    let held = stage.pointUnder(x, y);
    let toX = x;
    if (at.words && at.words.turn === 0) {
      const { words } = at;
      const line = words.lines.find((l) => !l.aside && at.x >= l.box.x - 6 && at.x <= l.box.x + l.box.width + 6 && at.y >= l.box.y - 6 && at.y <= l.box.y + l.box.height + 6);
      const block = line && words.blocks[line.block];
      if (block) {
        const lines = words.lines.slice(block.first, block.last + 1);
        const left = Math.min(...lines.map((l) => l.box.x));
        const right = Math.max(...lines.map((l) => l.box.x + l.box.width));
        const fits = (width - 20) / ((right - left) * (96 / 72));
        to = Math.min(now * 3.2, Math.max(now * 1.25, fits));
        const middle = { ...held, fx: (left + right) / 2 / words.width };
        // Where the middle of the column is now, so that it moves from there to the middle of the screen.
        const from = x + (middle.fx - held.fx) * at.page.width;
        held = middle;
        toX = fits >= now * 1.25 ? width / 2 : from;
        return this.grow(now, to, held, from, y, toX, y);
      }
    }
    this.grow(now, to, held, x, y, toX, y);
  }
  private grow(from: number, to: number, held: Held, x0: number, y0: number, x1: number, y1: number): void {
    const { stage } = this;
    stage.holding = true;
    const began = performance.now();
    const long = prefersReducedMotion() ? 0 : GROW_MS;
    const step = (): void => {
      const part = long ? Math.min(1, (performance.now() - began) / long) : 1;
      const eased = 1 - (1 - part) ** 3;
      stage.zoomAt(from * (to / from) ** eased, x0 + (x1 - x0) * eased, y0 + (y1 - y0) * eased, held);
      if (part < 1) this.frame = requestAnimationFrame(step);
      else {
        this.frame = 0;
        this.done();
      }
    };
    step();
  }
}
