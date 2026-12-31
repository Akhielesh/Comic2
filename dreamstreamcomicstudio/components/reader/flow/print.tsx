// A document or a book for the printer: all of it, set once more for paper in a page of its own that only the printer
// sees. Black on white, whatever the reader looks like; every table whole; chapters on new pages.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { FlowContext, Units } from './Blocks';
import css from './flow.css?inline';
import type { FlowDoc } from './flowDoc';

const PAPER = `
@page { margin: 20mm 18mm; }
:root {
  --ds-ink: black; --ds-muted: dimgray; --ds-canvas: white; --ds-surface: white; --ds-hairline: silver;
  --ds-control-border: gray; --ds-well: whitesmoke; --ds-focus: black; --ds-radius-control: 3px; --ds-radius-sm: 2px;
  --read-size: 11pt; --read-leading: 1.5; --flow-tall: 220mm;
}
html, body { margin: 0; background: white; }
.flow { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.flow a[data-note]::after { content: none; }
.flow a[data-link], .flow a[data-to] { text-decoration-color: silver; }
.flow .flow-break { break-after: page; border: 0; margin: 0 !important; }
.flow-chapter { break-before: page; }
.flow-table > div { mask-image: none !important; }
.flow table { min-width: 0 !important; max-width: 100%; }
.flow-item, .flow-note { break-inside: auto; }
`;
/** A picture that does not come is not waited for all day. */
const PICTURES_MS = 15_000;

let last: (() => void) | null = null;

export const printFlow = async (doc: FlowDoc, name: string): Promise<void> => {
  last?.();
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.title = '';
  // It has to be there to be printed, but not to be seen.
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:180mm;height:1px;border:0;opacity:0;pointer-events:none';
  document.body.append(frame);
  const paper = frame.contentDocument;
  const view = frame.contentWindow;
  if (!paper || !view) {
    frame.remove();
    throw new Error('no page to print from');
  }
  paper.title = name;
  if (doc.pages.language) paper.documentElement.lang = doc.pages.language;
  const style = paper.createElement('style');
  style.textContent = css + PAPER;
  paper.head.append(style);
  const page = paper.createElement('div');
  paper.body.append(page);
  const root = createRoot(page);
  const clear = (): void => {
    if (last === clear) last = null;
    root.unmount();
    frame.remove();
  };
  last = clear;
  try {
    const chapters: { from: number; to: number }[] = [];
    doc.units.forEach((unit, i) => {
      const now = chapters[chapters.length - 1];
      if (now && doc.units[now.from].chapter === unit.chapter) now.to = i + 1;
      else chapters.push({ from: i, to: i + 1 });
    });
    // Let the reader say that it is getting ready before the page stands still for a long book.
    await new Promise((resolve) => setTimeout(resolve, 30));
    flushSync(() =>
      root.render(
        <FlowContext.Provider value={{ doc, marks: null, sheet: false, sideways: new Map() }}>
          <div className="flow" data-paper="" data-wide="" data-face="serif" lang={doc.pages.language} dir={doc.direction}>
            {chapters.map((c, i) => <section key={c.from} className={i ? 'flow-chapter' : undefined}><Units from={c.from} to={c.to} /></section>)}
          </div>
        </FlowContext.Provider>
      )
    );
    const pictures = Array.from(paper.images, (img) => (typeof img.decode === 'function' ? img.decode().catch(() => undefined) : Promise.resolve(undefined)));
    await Promise.race([Promise.all(pictures), new Promise((resolve) => setTimeout(resolve, PICTURES_MS))]);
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
