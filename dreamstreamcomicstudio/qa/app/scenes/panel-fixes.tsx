// QA scene `panel-fixes` (dr-panelfix; the scene contract is in qa/app/index.tsx): Fix one panel
// (docs/features/pro-edit.md § Fix one panel). A drawn page of a synthetic comic with its panels' edges checked, in
// "Change a panel" mode (VIS-1): one target per panel over the art, and panel 2's Panel sheet opens beside it on its Fix
// tab (a popover on a tablet or a desktop, a bottom sheet on a phone): hands, match the sheet, closer, brighter, an
// expression, say what's wrong, with the one price line in ink. A tap records fix_panel with its quote; nothing is
// drawn.
//
//   ?surface=app&scene=panel-fixes               open on panel 2, on DreamStream's allowance (a share of the usage, no $)
//                                 &who=key        on an own key (dollars)
//                                 &state=landed   panel 2 just fixed: "Panel 2 fixed", Undo (free) and History
//                                 &open=0         pick mode only: the targets and the one-line hint, nothing open
//
// Over the browser-safe QA controller (components/comicstudio/testing/qaController.ts): nothing reaches the network
// and nothing spends; a tapped fix and Undo are recorded in window.__qaOps. The allowance view reads a synthetic usage
// status published before the first render, so no status is fetched. Synthetic comic only.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import type { ComicDoc, Page } from '../../../shared/comic/doc';
import { estimateDocJobs } from '../../../shared/comic/plan';
import { panelFixJobs } from '../../../shared/comic/panelFix';
import { ComicPageView } from '../../../components/comicstudio/board/ComicPageView';
import { GhostButton } from '../../../components/comicstudio/board/ui';
import PanelPickLayer from '../../../components/comicstudio/layout/PanelPickLayer';
import { __resetPanelFixRuns, panelFixKey, rememberPanelFixRun } from '../../../components/comicstudio/layout/panelFixModel';
import { makeQaDoc } from '../../../components/comicstudio/testing/qaFixtures';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import { publishAllowanceStatus, type AllowanceStatus } from '../../../services/usageAllowance';
import type { QaAppScene } from '../index';

export type PanelFixesSceneWho = 'allowance' | 'key';
export type PanelFixesSceneState = 'ready' | 'landed';

/** A synthetic governed usage status: 62% left, one Standard page about 1.2% of the usage. */
const QA_ALLOWANCE: AllowanceStatus = {
  enabled: true, governed: true, pctUsed: 38, pctLeft: 62, exhausted: false, crossed: [30], resetsAt: null,
  friendlyUnits: { standardPages: 50, draftPages: 120, pctPerStandardPage: 1.2, label: 'about 50 standard comic pages left' },
  usePlatformAllowance: true, byokFallbackMode: 'ask', byokAvailable: false
};

/** The panel whose fixes open. */
export const PANEL_FIXES_SCENE_PANEL_N = 2;

/** Even rows of panels, as a person would confirm them: the first full width, the rest in pairs. */
const boxesFor = (count: number) => {
  const rows: number[][] = [[0]];
  for (let i = 1; i < count; i += 2) rows.push(i + 1 < count ? [i, i + 1] : [i]);
  const h = 1 / rows.length;
  const boxes: { x: number; y: number; w: number; h: number }[] = [];
  rows.forEach((row, r) => row.forEach((_, c) => boxes.push({ x: c / row.length + 0.01, y: r * h + 0.01, w: 1 / row.length - 0.02, h: h - 0.02 })));
  return boxes;
};

/** The heist fixture's first drawn page with its panels' edges confirmed (user cuts), no approval open; landed: panel 2's fix is the current drawing. */
export const panelFixesSceneDoc = (state: PanelFixesSceneState = 'ready'): ComicDoc => {
  const base = makeQaDoc('heist-12p');
  const index = base.pages.findIndex((p) => p.render.status === 'ready' && !!p.render.asset?.path && p.panels.length >= PANEL_FIXES_SCENE_PANEL_N);
  const pages = base.pages.map((p, i): Page => {
    if (i !== index) return p;
    const boxes = boxesFor(p.panels.length);
    const cuts = { status: 'ok' as const, by: 'user' as const, at: 1, cuts: p.panels.map((panel, j) => ({ panelId: panel.id, drawn: j + 1, box: boxes[j], conf: 1 })) };
    const asset = p.render.asset!;
    const render = { ...p.render, status: 'ready' as const, error: undefined, qc: undefined, cuts };
    if (state !== 'landed') return { ...p, render };
    const fixed = { ...asset, path: asset.path.replace(/(\.\w+)?$/, '-fix$1'), variants: undefined };
    return { ...p, render: { ...render, asset: fixed, history: [...render.history, asset], origin: 'edit', parentPath: asset.path } };
  });
  return { ...base, id: 'proj_qa_panel_fixes', gate: null, pages };
};

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

function PanelFixesScene() {
  const who = useMemo(() => param<PanelFixesSceneWho>('who', ['allowance', 'key'], 'allowance'), []);
  const state = useMemo(() => param<PanelFixesSceneState>('state', ['ready', 'landed'], 'ready'), []);
  const byok = who === 'key';
  // The allowance view reads a synthetic usage status, and a landed fix is remembered as this panel's (both before the
  // first render: nothing is fetched).
  const [init] = useState<QaSceneInit>(() => {
    if (who === 'allowance') publishAllowanceStatus(QA_ALLOWANCE);
    const doc = panelFixesSceneDoc(state);
    __resetPanelFixRuns();
    if (state === 'landed') {
      const page = doc.pages.find((p) => p.render.parentPath)!;
      const panel = page.panels.find((p) => p.n === PANEL_FIXES_SCENE_PANEL_N)!;
      const usd = estimateDocJobs(doc, panelFixJobs(), { byok }).usd;
      rememberPanelFixRun(panelFixKey(doc.id, page.id, panel.id), { fixId: 'hands', from: page.render.parentPath!, usd, landed: page.render.asset!.path });
    }
    return { doc, tab: 'pages', caps: byok ? { byok: true } : {} };
  });
  const studio = useQaController(init);
  const [picking, setPicking] = useState(true);
  const openFirst = useMemo(() => param<'1' | '0'>('open', ['1', '0'], '1') === '1', []);
  const doc = studio.doc;
  const page = doc?.pages.find((p) => p.render.cuts?.by === 'user');
  const panelId = page?.panels.find((p) => p.n === PANEL_FIXES_SCENE_PANEL_N)?.id;
  const imageUrl = page?.render.asset ? studio.urlFor(page.render.asset, { width: 720 }) : undefined;
  return (
    <main aria-labelledby="panel-fixes-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-3 px-4 pb-8 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Comic Studio · Pages</p>
        <h1 id="panel-fixes-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          Fix one panel
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
          Tap a panel, then Fix and a fix: only that panel is drawn again, in the same hand, and the lettering stays.{' '}
          {who === 'allowance' ? 'On DreamStream’s allowance: a share of the usage, never dollars.' : 'On an own key: dollars.'}
        </p>
        {doc && page && (
          <figure className="m-0 flex w-full min-w-0 max-w-[420px] flex-col gap-2">
            <ComicPageView
              doc={doc}
              page={page}
              imageUrl={imageUrl}
              urlForPath={(path, widthPx) => studio.urlFor(path, widthPx ? { width: widthPx } : undefined)}
              alt={`Page ${page.n}`}
              loading="eager"
              develop={false}
              className={picking ? 'isolate' : undefined}
            >
              {picking && (
                <PanelPickLayer
                  studio={studio}
                  page={page}
                  byok={byok}
                  onClose={() => setPicking(false)}
                  {...(openFirst && panelId ? { initialPanelId: panelId, initialTab: 'fix' as const } : {})}
                />
              )}
            </ComicPageView>
            <figcaption className="flex min-w-0 items-center justify-between gap-2">
              <span className={cn('text-[12px]', MUTED)}>Page {page.n}</span>
              <GhostButton size="xs" aria-pressed={picking} data-testid="change-a-panel" onClick={() => setPicking((on) => !on)}>
                {picking ? 'Done' : 'Change a panel'}
              </GhostButton>
            </figcaption>
          </figure>
        )}
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'panel-fixes', title: 'Pages: fix one panel (quick fixes, their price, Undo and History)', Scene: PanelFixesScene };
export default scene;
