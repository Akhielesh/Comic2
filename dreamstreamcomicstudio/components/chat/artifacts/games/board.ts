// Drawing the games share: a canvas as sharp as the screen, and a box with round corners.

/** Fits a canvas to its size on the page at the screen's own sharpness, and hands back what to draw with. */
export const fitCanvas = (el: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D | null => {
  const sharp = Math.min(2, window.devicePixelRatio || 1);
  const [w, h] = [Math.round(width * sharp), Math.round(height * sharp)];
  if (el.width !== w || el.height !== h) {
    el.width = w;
    el.height = h;
  }
  const ctx = el.getContext('2d');
  ctx?.setTransform(sharp, 0, 0, sharp, 0, 0);
  return ctx;
};

export const roundBox = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number): void => {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};
