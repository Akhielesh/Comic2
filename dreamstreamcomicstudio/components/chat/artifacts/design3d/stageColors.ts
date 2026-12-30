import type { StageColors } from './engine';

// WebGL cannot read CSS variables, so the 3D stage resolves the theme's tokens to plain colours here and
// reads them again whenever the theme changes. Every colour on the stage comes from a token: the hologram's
// light is the sky hue, a picked part the orange hue, lines the ink, and the hologram's stage the darker of
// ink and canvas (ink on the light theme, canvas on the dark one).

const hex = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');

/** A CSS colour as #rrggbb (any alpha dropped), or the fallback when the browser cannot read it. */
const plain = (ctx: CanvasRenderingContext2D | null, value: string, fallback: string): string => {
  if (!ctx || !value) return fallback;
  ctx.fillStyle = fallback;
  ctx.fillStyle = value;
  const out = String(ctx.fillStyle);
  if (out.startsWith('#')) return out.slice(0, 7);
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(out);
  return m ? `#${hex(Number(m[1]))}${hex(Number(m[2]))}${hex(Number(m[3]))}` : fallback;
};

export const readStageColors = (el: HTMLElement): StageColors => {
  const probe = document.createElement('span');
  probe.style.display = 'none';
  el.appendChild(probe);
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = document.createElement('canvas').getContext('2d');
  } catch {
    ctx = null;
  }
  const read = (token: string, fallback: string): string => {
    probe.style.color = `var(${token})`;
    return plain(ctx, getComputedStyle(probe).color, fallback);
  };
  const dark = document.documentElement.classList.contains('dark');
  const colors: StageColors = {
    glow: read('--ds-hue-7', 'deepskyblue'),
    mark: read('--ds-hue-3', 'darkorange'),
    ink: read('--ds-ink', 'black'),
    line: read('--ds-muted', 'gray'),
    stage: read(dark ? '--ds-canvas' : '--ds-ink', 'black'),
    paper: read('--ds-surface', 'white')
  };
  probe.remove();
  return colors;
};
