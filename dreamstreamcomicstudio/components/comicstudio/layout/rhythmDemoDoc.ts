// A synthetic twelve-page comic for the book strip's gallery demos, QA scene and tests: a moment for each page, panels
// that say which picture matters, and layouts from the real chooser. No person's comic and no model output.

import type { ComicDoc, LayoutBeat, Page, Panel } from '../../../shared/comic/doc';
import { createEmptyDoc, emptyRender } from '../../../shared/comic/doc';
import { chooseCompositions, withChoices } from '../../../shared/comic/composition/choose';
import { effectiveLayout } from '../../../shared/comic/pageGeometry';
import { thumbOfPage } from './layoutModel';
import { outlineD } from './thumbShapes';

interface Beat {
  beat: LayoutBeat;
  /** Which picture matters most (1-based). */
  star: number;
  place: string;
  actions: readonly string[];
}

const STORY: readonly Beat[] = [
  { beat: 'open', star: 1, place: 'harbour', actions: ['The lamp on Gull Point goes out.', 'Mara looks up from her nets.', 'Every boat in the bay turns.'] },
  { beat: 'establish', star: 1, place: 'lighthouse', actions: ['The lighthouse, dark against the storm.', 'Mara ties up the boat.', 'The door is open.'] },
  { beat: 'talk', star: 2, place: 'lighthouse', actions: ['Old Finn sits by a cold stove.', 'He holds out a broken lens.', 'Mara takes it.', 'Finn shakes his head.'] },
  { beat: 'build', star: 4, place: 'stairs', actions: ['Up the first turn of the stairs.', 'Up the second.', 'The rail gives way.', 'She hangs over the dark.'] },
  { beat: 'action', star: 2, place: 'stairs', actions: ['Her hand slips.', 'She swings for the ledge.', 'Boots find stone.', 'The lens is safe.'] },
  { beat: 'reveal', star: 3, place: 'lamp room', actions: ['The last door.', 'Something moves inside.', 'A thousand gulls fill the lamp room.'] },
  { beat: 'quiet', star: 1, place: 'lamp room', actions: ['Mara sits among them.', 'One gull hops onto her knee.'] },
  { beat: 'montage', star: 1, place: 'lamp room', actions: ['She cleans the glass.', 'She trims the wick.', 'She sets the lens.', 'She strikes a match.', 'It goes out.', 'She strikes another.'] },
  { beat: 'turn', star: 3, place: 'bay', actions: ['A boat heads for the rocks.', 'The captain sees nothing.', 'The gulls lift as one.'] },
  { beat: 'climax', star: 1, place: 'bay', actions: ['White wings show the way through.', 'The boat turns.', 'Mara lights the lamp.'] },
  { beat: 'talk', star: 1, place: 'harbour', actions: ['The crew wave from the quay.', 'Finn laughs for the first time.', 'He gives her the keys.', 'She gives one back.'] },
  { beat: 'close', star: 1, place: 'lighthouse', actions: ['The lamp turns. One gull stays.'] }
];

const panelsOf = (n: number, b: Beat): Panel[] =>
  b.actions.map((action, k) => ({
    id: `pn_${n}_${k + 1}`,
    n: k + 1,
    size: k + 1 === b.star ? 'large' : 'medium',
    shot: k === 0 && (b.beat === 'establish' || b.beat === 'open') ? 'establishing' : k + 1 === b.star ? 'wide' : 'medium',
    action,
    castIds: [],
    placeId: b.place,
    lines: []
  })) as unknown as Panel[];

/** A drawn page's picture for the demos: a small night-sea scene in each of its panels. */
const artFor = (doc: ComicDoc, page: Page): string => {
  const skies = ['#2b4c7e', '#3d5a80', '#293241', '#1d3557', '#415a77', '#33415c'];
  const scenes = thumbOfPage(doc, page).cells.map((c, i) => {
    const b = { x: c.box.x * 1000, y: c.box.y * 1500, w: c.box.w * 1000, h: c.box.h * 1500 };
    const sea = b.y + b.h * 0.62;
    return (
      `<clipPath id="c${i}"><path d="${outlineD({ x: b.x + 10, y: b.y + 10, w: b.w - 20, h: b.h - 20 }, c.shape)}"/></clipPath>` +
      `<g clip-path="url(#c${i})"><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="${skies[(page.n + i) % skies.length]}"/>` +
      `<circle cx="${b.x + b.w * (0.3 + 0.13 * ((i + page.n) % 4))}" cy="${b.y + b.h * 0.3}" r="${Math.min(b.w, b.h) * 0.12}" fill="#f6e7a1"/>` +
      `<rect x="${b.x}" y="${sea}" width="${b.w}" height="${b.h}" fill="#14213d"/><path d="M${b.x + b.w * 0.35} ${sea}h${b.w * 0.3}l-${b.w * 0.06} ${b.h * 0.1}h-${b.w * 0.18}z" fill="#e9c46a"/></g>`
    );
  });
  return `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1500"><rect width="1000" height="1500" fill="#fdfaf3"/>${scenes.join('')}</svg>`)}`;
};

/** Every page's demo picture by its path (drawn pages only use theirs). */
export const rhythmDemoImages = (doc: ComicDoc): Record<string, string> =>
  Object.fromEntries(doc.pages.flatMap((p) => (p.render.asset ? [[p.render.asset.path, artFor(doc, p)]] : [])));

export interface RhythmDemoOptions {
  /** Pages already drawn, by number. */
  drawn?: readonly number[];
  /** Pages the person laid out, by number. */
  chosen?: readonly number[];
  /** Pages drawn into cells: the slanted, round and full-bleed layouts are among the choices. */
  cells?: boolean;
  /** Only the first pages have arrived; the Director is still planning. */
  arrived?: number;
  /** Planned before page families: every page keeps the rows its sizes give it. */
  older?: boolean;
}

/** The demo comic. */
export const rhythmDemoDoc = (opts: RhythmDemoOptions = {}): ComicDoc => {
  const base = createEmptyDoc('doc_gallery_strip', 'The Lamp at Gull Point', 1);
  const format = { ...base.format, pageAspect: '2:3' as const, pageCount: STORY.length, lettering: 'overlay' as const };
  let doc: ComicDoc = { ...base, format: opts.older ? format : { ...format, layoutFamily: 'cinematic', layoutVariety: 'varied' }, gate: null };
  doc.pages = STORY.map((b, i) => ({ id: `pg_${i + 1}`, n: i + 1, summary: b.actions[0], layout: '', panels: panelsOf(i + 1, b), render: emptyRender(), balloons: [] }) as unknown as Page);
  if (opts.older) doc.pages = doc.pages.map((p) => ({ ...p, layout: effectiveLayout(p, doc.format) }));
  else {
    const hints = Object.fromEntries(STORY.map((b, i) => [`pg_${i + 1}`, { beat: b.beat, star: b.star }]));
    doc.pages = withChoices(doc.pages, chooseCompositions(doc, { hints, cells: !!opts.cells }));
  }
  doc.pages = doc.pages.map((p): Page => {
    if (opts.drawn?.includes(p.n)) return { ...p, render: { ...emptyRender(), status: 'ready', asset: { path: `gallery/strip-${p.n}.png`, source: 'generated', at: 1, w: 1000, h: 1500 } } as Page['render'] };
    if (opts.chosen?.includes(p.n) && p.composition) return { ...p, composition: { ...p.composition, by: 'person' } };
    return p;
  });
  if (opts.arrived !== undefined) {
    doc = { ...doc, pages: doc.pages.slice(0, opts.arrived), directorDraft: { status: 'planning', idea: 'A lighthouse goes dark.' } as ComicDoc['directorDraft'] };
  }
  return doc;
};

/** The demo comic after an edit left page 5 with page 4's layout: a repeat for Re-pace the book to break up. */
export const rhythmDemoWithRepeat = (opts: RhythmDemoOptions = {}): ComicDoc => {
  const doc = rhythmDemoDoc(opts);
  const four = doc.pages[3];
  return {
    ...doc,
    pages: doc.pages.map((p) =>
      p.n === 5 ? { ...p, layout: four.layout, panels: p.panels.map((x, i) => ({ ...x, size: four.panels[i].size })), composition: { ...four.composition!, beat: p.composition!.beat } } : p
    )
  };
};
