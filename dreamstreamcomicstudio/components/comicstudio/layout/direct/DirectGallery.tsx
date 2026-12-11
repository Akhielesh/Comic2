// Gallery demo "Direct a panel" (VIS-1; docs/features/direct.md): the Panel sheet's body on a synthetic comic, three
// ways: a page not drawn yet (every pick saved to the plan, free), a drawn page whose panel 2 changed since (the bar's
// "Changed since drawn" and "Redraw panel 2 · price", ink only), and the big-picture variant (Camera · Faces · Light and
// the Magic row). A tap lands on the local copy here: nothing reaches a server and nothing spends. The QA scene `direct`
// and the tests read the same synthetic comic.

import React, { useCallback, useMemo, useRef, useState } from 'react';
import { cn } from '../../../../lib/utils';
import { MUTED, OVERLINE, RADIUS_PANEL } from '../../../chat/studioDesign';
import { createEmptyDoc, emptyRender, pageSpecHash, type Character, type ComicDoc, type Page } from '../../../../shared/comic/doc';
import { applyOps, type DocOp } from '../../../../shared/comic/ops';
import { partsOf } from '../../../../shared/comic/parts';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities';
import { directEdit } from '../../../../shared/comic/direct/ops';
import type { DirectTab } from '../../../../shared/comic/direct/profile';
import type { PatchOptions, StudioActOutcome, StudioController, StudioSelection } from '../../types';
import { normalizeUndoLabel } from '../../useUndo';
import { DirectPanel } from './DirectPanel';

export type DirectDemoState = 'planned' | 'drawn' | 'changed';

const person = (id: string, name: string, summary: string): Character => ({ id, name, tier: 'lead', look: { summary }, refs: [], sheet: emptyRender() });

/** The panels' confirmed edges (the person's own cuts), so a drawn panel can be redrawn on its own. */
const BOXES = [
  { x: 0.01, y: 0.01, w: 0.98, h: 0.48 },
  { x: 0.01, y: 0.51, w: 0.48, h: 0.48 },
  { x: 0.51, y: 0.51, w: 0.48, h: 0.48 }
];

/**
 * A synthetic two-person comic, one page of three panels. planned: not drawn. drawn: drawn from its own plan (parts and
 * spec hash stamped, as a fresh drawing is). changed: drawn, then panel 2 made a close-up at night in the sheet.
 * kids: a picture book, so the sheet shows its big pictures.
 */
export const directDemoDoc = (state: DirectDemoState = 'planned', opts: { kids?: boolean } = {}): ComicDoc => {
  const doc = createEmptyDoc(opts.kids ? 'proj_direct_demo_kids' : 'proj_direct_demo', 'The Lantern Path', 1_700_000_000_000);
  doc.brief = { ...doc.brief, premise: 'Two friends follow a lantern trail through the market.', audience: opts.kids ? 'kids 5-8' : 'teens and adults' };
  if (opts.kids) doc.format = { ...doc.format, kind: 'storybook' };
  doc.cast = [
    person('c_maya', 'Maya', 'A tall girl with a green scarf and short black hair.'),
    person('c_leo', 'Leo', 'A small boy in a yellow raincoat.'),
    { ...person('c_lantern', 'Lantern', 'A paper lantern with a painted fish.'), tier: 'extra', kind: 'object' }
  ];
  const page: Page = {
    id: 'pg_direct_1',
    n: 1,
    summary: 'Maya and Leo find the first lantern.',
    layout: 'Row 1: one wide panel. Row 2: two equal panels side by side.',
    panels: [
      { id: 'pn_direct_1', n: 1, size: 'wide', shot: 'establishing', action: 'The night market, strings of lanterns overhead.', castIds: ['c_maya', 'c_leo'], lines: [] },
      { id: 'pn_direct_2', n: 2, size: 'medium', shot: 'medium', action: 'Maya points at a lantern with a painted fish.', castIds: ['c_maya', 'c_leo'], lines: [] },
      { id: 'pn_direct_3', n: 3, size: 'medium', shot: 'medium', action: 'Leo grins and reaches for it.', castIds: ['c_leo'], lines: [] }
    ],
    render: emptyRender(),
    balloons: []
  };
  doc.pages = [page];
  if (state === 'planned') return doc;
  page.render = {
    ...emptyRender(),
    status: 'ready',
    asset: { path: 'gallery/direct-page.svg', source: 'generated', at: 1, w: 600, h: 900 },
    cuts: { status: 'ok', by: 'user', at: 1, cuts: page.panels.map((panel, i) => ({ panelId: panel.id, drawn: i + 1, box: BOXES[i], conf: 1 })) }
  };
  page.render = { ...page.render, parts: partsOf(doc, page), specHash: pageSpecHash(doc, page) };
  if (state === 'drawn') return doc;
  let next = doc;
  for (const change of [{ kind: 'shot', shot: 'close_up' }, { kind: 'mood', mood: 'night' }] as const) {
    const edit = directEdit(next, { pageId: page.id, panelId: 'pn_direct_2' }, change);
    if (edit.ok) next = applyOps(next, edit.ops);
  }
  return next;
};

/** What a paid step answers in the Gallery: refused in words, so its run ends (panelFixModel settlePanelFixRun). */
const GALLERY_PREVIEW: StudioActOutcome = {
  ok: false,
  aborted: false,
  retryable: false,
  refused: true,
  gated: false,
  error: 'This is a preview: nothing is drawn or charged here.'
};

/** A local studio over one synthetic comic: picks apply to the copy here with a real undo stack; nothing is sent. */
export const useDirectDemoStudio = (initial: ComicDoc, onOps?: (ops: DocOp[], opts?: PatchOptions) => void): StudioController => {
  const [doc, setDoc] = useState(initial);
  const [selection, setSelection] = useState<StudioSelection | null>(null);
  const stack = useRef<{ doc: ComicDoc; label?: string }[]>([]);
  const [, bump] = useState(0);
  const docRef = useRef(doc);
  docRef.current = doc;
  const patch = useCallback(
    async (ops: DocOp[], opts?: PatchOptions) => {
      onOps?.(ops, opts);
      // Named as the studio's own undo stack names an entry (useUndo normalizeUndoLabel).
      if (opts?.undo !== false) stack.current.push({ doc: docRef.current, label: normalizeUndoLabel(opts?.label) });
      setDoc((d) => applyOps(d, ops));
    },
    [onOps]
  );
  const undo = useCallback(() => {
    const entry = stack.current.pop();
    if (!entry) return;
    setDoc(entry.doc);
    bump((n) => n + 1);
  }, []);
  return useMemo(
    () =>
      ({
        doc,
        caps: DEFAULT_CAPS,
        selection,
        setSelection,
        urlFor: () => undefined,
        patch,
        // A paid step here is a preview: it answers at once in words (nothing is sent, drawn or charged), so a Redraw
        // or a quick fix settles instead of spinning.
        act: async () => GALLERY_PREVIEW,
        refresh: async () => undefined,
        runClientAction: () => undefined,
        openPage: () => undefined,
        setTab: () => undefined,
        uploadRef: async () => ({}),
        undo,
        canUndo: stack.current.length > 0,
        undoLabel: stack.current[stack.current.length - 1]?.label,
        canRedo: false
      }) as unknown as StudioController,
    // The stack is read at render (the doc changes with every pick and every undo).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, selection, patch, undo]
  );
};

const Demo: React.FC<{ title: string; note: string; doc: ComicDoc; panelId: string; tab?: DirectTab; testId: string }> = ({ title, note, doc: initial, panelId, tab, testId }) => {
  const studio = useDirectDemoStudio(initial);
  const [current, setCurrent] = useState(panelId);
  const page = initial.pages[0];
  return (
    <figure className="m-0 flex min-w-0 flex-col gap-1.5" data-testid={testId}>
      <figcaption className="flex min-w-0 flex-col gap-0.5">
        <span className={OVERLINE}>{title}</span>
        <span className={cn('text-[12px] leading-snug', MUTED)}>{note}</span>
      </figcaption>
      <div className={cn('min-w-0 max-w-[420px] overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)]', RADIUS_PANEL)}>
        <DirectPanel studio={studio} pageId={page.id} panelId={current} onPanel={setCurrent} onClose={() => setCurrent(panelId)} {...(tab ? { initialTab: tab } : {})} />
      </div>
    </figure>
  );
};

export const DirectGallery: React.FC = () => (
  <div className="grid min-w-0 gap-5 lg:grid-cols-2" data-testid="direct-gallery">
    <Demo
      title="Before it is drawn"
      note="Every picture is a free change to the plan, with its own Undo."
      doc={directDemoDoc('planned')}
      panelId="pn_direct_2"
      tab="camera"
      testId="direct-gallery-planned"
    />
    <Demo
      title="Drawn, then changed"
      note="Panel 2 became a close-up at night after it was drawn: the bar says so and offers to redraw only that panel."
      doc={directDemoDoc('changed')}
      panelId="pn_direct_2"
      tab="mood"
      testId="direct-gallery-changed"
    />
    <Demo
      title="Big pictures"
      note="A picture book: Camera, Faces and Light, four big tiles a row and the Magic row."
      doc={directDemoDoc('planned', { kids: true })}
      panelId="pn_direct_2"
      tab="people"
      testId="direct-gallery-kids"
    />
  </div>
);

export default DirectGallery;
