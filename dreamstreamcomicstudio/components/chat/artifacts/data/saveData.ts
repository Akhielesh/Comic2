// What a table or a chart can be taken away as: pasted into a sheet, saved as a file, or copied as a picture.
import { triggerDownload } from '../../../../services/chatUtils';

export type Grid = readonly (readonly string[])[];

/** A cell a spreadsheet would run as a formula is kept as words. A plain negative number is left alone. */
const safe = (text: string): string => (/^[=@\t\r]|^[+-](?![\d.,\s]*%?$)/.test(text) ? `'${text}` : text);
const quoted = (text: string): string => (/[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);

export const toCsv = (grid: Grid): string => grid.map((row) => row.map((cell) => quoted(safe(cell))).join(',')).join('\r\n');
/** Tabs and lines, which is what a sheet expects from the clipboard. */
export const toTsv = (grid: Grid): string => grid.map((row) => row.map((cell) => safe(cell).replace(/[\t\n\r]+/g, ' ')).join('\t')).join('\n');

export const fileStem = (title: string | undefined, fallback: string): string =>
  (title ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || fallback;

/** The mark at the front makes a sheet read the accents right. */
export const saveCsv = (grid: Grid, stem: string): void => triggerDownload(`${stem}.csv`, new Blob([`\uFEFF${toCsv(grid)}`], { type: 'text/csv;charset=utf-8' }));

export const copyText = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

export interface PictureWords {
  title?: string;
  say?: string;
  /** The names of the series and their colours, as a line under the sentence. */
  keys?: readonly { name: string; color: string }[];
  caption?: string;
}

const NS = 'http://www.w3.org/2000/svg';
/** What a drawing needs to look the same away from its page. */
const KEPT = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'stroke-opacity', 'opacity', 'font-size', 'font-weight', 'text-anchor', 'dominant-baseline', 'paint-order', 'vector-effect'] as const;

const wrap = (text: string, width: number, size: number): string[] => {
  const most = Math.max(12, Math.floor(width / (size * 0.53)));
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if (line && line.length + word.length + 1 > most) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
};

/** The drawing with its title, its sentence and its source around it, as one SVG that stands on its own. */
export const standaloneSvg = (svg: SVGSVGElement, words: PictureWords): { source: string; width: number; height: number } => {
  const box = svg.getBoundingClientRect();
  const w = Math.round(box.width) || Number(svg.getAttribute('width')) || 640;
  const h = Math.round(box.height) || Number(svg.getAttribute('height')) || 320;
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const from = [svg, ...svg.querySelectorAll<SVGElement>('*')];
  const to = [copy, ...copy.querySelectorAll<SVGElement>('*')];
  from.forEach((el, i) => {
    const style = getComputedStyle(el);
    for (const name of KEPT) {
      const value = style.getPropertyValue(name);
      if (value) to[i].style.setProperty(name, value);
    }
    to[i].removeAttribute('class');
  });
  const page = getComputedStyle(svg);
  const token = (name: string, fallback: string) => page.getPropertyValue(name).trim() || fallback;
  const [ink, muted, paper] = [token('--ds-ink', 'black'), token('--ds-muted', 'gray'), token('--ds-canvas', 'white')];
  const pad = 24;
  const out = document.createElementNS(NS, 'svg');
  let y = pad;
  const write = (text: string, size: number, color: string, weight = 400, x = pad) => {
    const el = document.createElementNS(NS, 'text');
    el.setAttribute('x', String(x));
    el.setAttribute('y', String(y + size));
    el.setAttribute('font-size', String(size));
    el.setAttribute('font-weight', String(weight));
    el.style.fill = color;
    el.textContent = text;
    out.append(el);
  };
  const lines = (text: string | undefined, size: number, color: string, weight?: number) => {
    for (const line of text ? wrap(text, w, size) : []) {
      write(line, size, color, weight);
      y += Math.round(size * 1.45);
    }
  };
  lines(words.title, 17, ink, 600);
  lines(words.say, 14, ink);
  if (words.keys?.length) {
    let x = pad;
    y += 6;
    for (const key of words.keys) {
      const wide = 24 + key.name.length * 7;
      if (x > pad && x + wide > pad + w) {
        x = pad;
        y += 18;
      }
      const dot = document.createElementNS(NS, 'rect');
      for (const [k, v] of Object.entries({ x, y: y + 2, width: 10, height: 10, rx: 2 })) dot.setAttribute(k, String(v));
      const probe = document.createElement('span');
      probe.style.color = key.color;
      svg.parentElement?.append(probe);
      dot.style.fill = getComputedStyle(probe).color || ink;
      probe.remove();
      out.append(dot);
      write(key.name, 12, muted, 400, x + 15);
      x += wide;
    }
    y += 18;
  }
  y += 10;
  copy.setAttribute('x', String(pad));
  copy.setAttribute('y', String(y));
  copy.setAttribute('width', String(w));
  copy.setAttribute('height', String(h));
  copy.setAttribute('overflow', 'visible');
  out.append(copy);
  y += h + 12;
  lines(words.caption, 12, muted);
  const width = w + pad * 2;
  const height = y + pad - 8;
  const back = document.createElementNS(NS, 'rect');
  back.setAttribute('width', String(width));
  back.setAttribute('height', String(height));
  back.style.fill = paper;
  out.prepend(back);
  out.setAttribute('xmlns', NS);
  out.setAttribute('width', String(width));
  out.setAttribute('height', String(height));
  out.setAttribute('viewBox', `0 0 ${width} ${height}`);
  out.setAttribute('font-family', 'Inter, "Segoe UI", Helvetica, Arial, sans-serif');
  return { source: new XMLSerializer().serializeToString(out), width, height };
};

const toPng = async ({ source, width, height }: { source: string; width: number; height: number }): Promise<Blob> => {
  const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    await new Promise<void>((done, fail) => {
      img.onload = () => done();
      img.onerror = () => fail(new Error('picture'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width * 2;
    canvas.height = height * 2;
    canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('picture'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
};

/** Puts the picture on the clipboard, or saves it as a file where the browser has no clipboard for pictures. */
export const takePicture = async (svg: SVGSVGElement, words: PictureWords, stem: string): Promise<'copied' | 'saved' | 'failed'> => {
  let blob: Blob;
  try {
    blob = await toPng(standaloneSvg(svg, words));
  } catch {
    return 'failed';
  }
  try {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) throw new Error('clipboard');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return 'copied';
  } catch {
    triggerDownload(`${stem}.png`, blob);
    return 'saved';
  }
};
