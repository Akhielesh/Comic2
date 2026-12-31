// A text or a file of code for the printer: every row, set once more for paper in a page of its own that only the printer
// sees. The words go in as text, so nothing of the file can become part of that page.
import { CODE_PARTS } from '../../../services/reader/codeParts';
import type { LineDoc } from './lineDoc';
import css from './lines.css?inline';

const PAPER = `
@page { margin: 18mm 16mm; }
:root {
  --ds-ink: black; --ds-muted: dimgray; --ds-canvas: white; --ds-hairline: silver; --ds-success: green; --ds-danger: firebrick;
  --read-size: 11pt; --read-leading: 1.5; --row: 1.5em;
  --ds-hue-2: mediumvioletred; --ds-hue-3: chocolate; --ds-hue-4: teal; --ds-hue-5: darkviolet; --ds-hue-6: olivedrab; --ds-hue-7: steelblue;
}
html, body { margin: 0; background: white; }
.lines { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.lines .line { orphans: 2; widows: 2; }
.lines[data-even] .line { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 9pt; }
.lines[data-numbers] .line::before { position: static; }
`;

let last: (() => void) | null = null;

export const printLines = async (doc: LineDoc, name: string): Promise<void> => {
  last?.();
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  // It has to be there to be printed, but not to be seen.
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:180mm;height:1px;border:0;opacity:0;pointer-events:none';
  document.body.append(frame);
  const paper = frame.contentDocument;
  const view = frame.contentWindow;
  const clear = (): void => {
    if (last === clear) last = null;
    frame.remove();
  };
  last = clear;
  try {
    if (!paper || !view) throw new Error('no page to print from');
    paper.title = name;
    const style = paper.createElement('style');
    style.textContent = css + PAPER;
    paper.head.append(style);
    const flowing = doc.as === 'text' && !doc.even;
    const page = paper.createElement('div');
    page.className = 'lines';
    page.dataset.as = doc.as;
    page.dataset.wrap = '';
    if (flowing) {
      page.dataset.flowing = '';
      page.dataset.face = 'serif';
    } else page.dataset.even = '';
    if (doc.as === 'code') page.dataset.numbers = '';
    page.style.setProperty('--digits', String(String(doc.lines).length));
    await new Promise((resolve) => setTimeout(resolve, 20));
    const rows = doc.rows(flowing ? 'flowing' : 'lines');
    let colour = 0;
    for (let i = 0; i < rows.count; i += 1) {
      const el = paper.createElement('div');
      el.className = 'line';
      if (rows.line[i]) el.dataset.line = String(rows.line[i]);
      if (rows.joined[i]) el.dataset.joined = '';
      let at = rows.from[i];
      const to = rows.to[i];
      if (flowing && !doc.text.slice(at, to).trim()) el.dataset.blank = '';
      const { colours } = doc;
      if (colours) {
        while (colour * 3 < colours.length && colours[colour * 3 + 1] <= at) colour += 1;
        for (let k = colour; k * 3 < colours.length && colours[k * 3] < to; k += 1) {
          const [a, b] = [Math.max(at, colours[k * 3]), Math.min(to, colours[k * 3 + 1])];
          if (b <= a) continue;
          if (a > at) el.append(doc.text.slice(at, a));
          const span = paper.createElement('span');
          span.className = `code-${CODE_PARTS[colours[k * 3 + 2]]}`;
          span.textContent = doc.text.slice(a, b);
          el.append(span);
          at = b;
        }
      }
      if (at < to) el.append(doc.text.slice(at, to));
      page.append(el);
    }
    paper.body.append(page);
    view.addEventListener('afterprint', () => setTimeout(clear, 500), { once: true });
    view.focus();
    view.print();
    // Some browsers never say that they are done.
    setTimeout(clear, 10 * 60_000);
  } catch (error) {
    clear();
    throw error;
  }
};
