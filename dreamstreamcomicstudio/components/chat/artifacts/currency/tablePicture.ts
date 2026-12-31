// The small table as a picture: a phone keeps it with its photos and shows it without a network. Drawn in the browser on
// a canvas, black on white so it reads in the sun and in the dark; nothing is sent anywhere.

export interface TableColumn {
  title: string;
  rows: readonly (readonly [string, string])[];
}
export interface TablePicture {
  title: string;
  columns: readonly TableColumn[];
  /** Small lines at the foot: the rate, its day, who published it. */
  notes: readonly string[];
}

const W = 1080;
const PAD = 64;
const ROW = 74;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/** How tall the picture is for a table. */
export const pictureHeight = (t: TablePicture): number => PAD + 76 + 64 + Math.max(...t.columns.map((c) => c.rows.length), 1) * ROW + 40 + t.notes.length * 42 + PAD - 20;

export const drawTable = (ctx: CanvasRenderingContext2D, t: TablePicture): void => {
  const height = pictureHeight(t);
  const col = (W - PAD * 2 - 56) / Math.max(1, t.columns.length);
  ctx.fillStyle = 'rgb(255,255,255)';
  ctx.fillRect(0, 0, W, height);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = 'rgb(17,17,17)';
  ctx.font = `600 46px ${FONT}`;
  ctx.fillText(t.title, PAD, PAD + 44, W - PAD * 2);
  let y = PAD + 76;
  t.columns.forEach((c, i) => {
    const x = PAD + i * (col + 56);
    ctx.fillStyle = 'rgb(90,90,90)';
    ctx.font = `400 32px ${FONT}`;
    ctx.fillText(c.title, x, y + 44, col);
    c.rows.forEach(([a, b], r) => {
      const base = y + 64 + r * ROW + 50;
      ctx.fillStyle = 'rgb(222,222,222)';
      ctx.fillRect(x, base - 50, col, 2);
      ctx.font = `400 38px ${FONT}`;
      ctx.fillStyle = 'rgb(90,90,90)';
      ctx.textAlign = 'left';
      ctx.fillText(a, x, base, col * 0.46);
      ctx.fillStyle = 'rgb(17,17,17)';
      ctx.font = `600 38px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(b, x + col, base, col * 0.52);
      ctx.textAlign = 'left';
    });
  });
  y = height - PAD - (t.notes.length - 1) * 42;
  ctx.fillStyle = 'rgb(90,90,90)';
  ctx.font = `400 28px ${FONT}`;
  t.notes.forEach((n, i) => ctx.fillText(n, PAD, y + i * 42, W - PAD * 2));
};

/** Hands the picture to the phone's own share sheet, or saves it. "shared", "saved", "closed" when the person changed their mind, null when it did not work. */
export const keepTable = async (t: TablePicture, name: string): Promise<'shared' | 'saved' | 'closed' | null> => {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = pictureHeight(t);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  drawTable(ctx, t);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  if (!blob) return null;
  const file = new File([blob], name, { type: 'image/png' });
  if (window.matchMedia?.('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return 'closed';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'saved';
};
