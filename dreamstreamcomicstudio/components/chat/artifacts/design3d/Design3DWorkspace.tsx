import React, { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Box, CircleHelp, Compass, Download, Focus, Loader2, Maximize2, Minimize2, MousePointer2, PanelRightOpen, Tags, TriangleAlert } from 'lucide-react';
import type { Design3DArtifact } from '../../../../apiTypes';
import { massWords, sizeWords, solveDesign, tidyNumber, type SolvedDesign } from '../../../../shared/design3d/solve';
import { reportLevel, runDesignEngines, type CheckLevel, type EngineCheck, type EngineReport } from '../../../../shared/design3d/engines';
import '../../../../shared/design3d/engines/index';
import { requestDesignOf } from '../../../../shared/design3d/session';
import { cn } from '../../../../lib/utils';
import { Button, COLLAPSE_SETTLE_MS, Collapse, IconButton, Segmented, useReducedMotion } from '../../../ds';
import { CHART_PLOT_BG, CHIP, CHIP_VARIANT, OVERLINE, RADIUS_CONTROL, STATUS_INK, STATUS_SURFACE } from '../../studioDesign';
import { useChatPanel } from '../../panelContext';
import { IsoPreview } from './IsoPreview';
import { claimViewer, releaseViewer, useIsActiveViewer } from './activeViewer';
import type { ViewMode, ViewPreset } from './engine';
import type { StageHandle, StageLabel } from './Design3DStage';
import { EngineDock, Hud } from './Hud';
import { PartFilters } from './PartFilters';
import { PartInspector } from './PartInspector';
import { PartList } from './PartList';
import { OVERVIEW, ReportTabs } from './ReportTabs';
import { StageFlyout, StageMenuItem, StageMenuSeparator } from './StageMenu';
import { ToolConsole, ToolRail, type ToolId } from './ToolRail';
import {
  NO_FILTER,
  SHORTCUTS,
  ghostedParts,
  groupFacets,
  hiddenParts,
  knownParts,
  leadingReports,
  materialFacets,
  partLevels,
  stageKeyAction,
  tintsOf,
  withAttached,
  type PartFilter,
  type PartOrder,
  type StageBuild,
  type StageMeasure,
  type StageSection,
  type StageView
} from './uiModel';
import { SMALL_ACTION } from './uiRecipes';
import { createSignal } from './uiStore';

// The 3D design instrument: the stage with its heads-up layer, the bar of looks and view controls above it,
// the tools beside it and their console under it; then what the design is made of (filters and the part list)
// and what is known about it (the picked part, the engines' reports). None of it needs WebGL, so it works the
// same over the flat drawing (a browser with no 3D, or a card that is not the live one) as over the live
// stage, which is loaded only when a card comes into view.

// The live stage: the only part that loads the 3D library, and only when a card needs it.
const Design3DStage = lazy(() => import('./Design3DStage'));

const LOOK_STORE = 'ds.design3d.look.v1';
const LOOKS: { value: ViewMode; label: string }[] = [
  { value: 'hologram', label: 'Hologram' },
  { value: 'solid', label: 'Solid' },
  { value: 'xray', label: 'X-ray' },
  { value: 'blueprint', label: 'Blueprint' }
];
const VIEWS: { value: ViewPreset; label: string }[] = [
  { value: 'iso', label: 'From an angle' },
  { value: 'front', label: 'From the front' },
  { value: 'top', label: 'From above' },
  { value: 'right', label: 'From the side' }
];

const readLook = (): ViewMode => {
  try {
    const v = localStorage.getItem(LOOK_STORE);
    return LOOKS.some((l) => l.value === v) ? (v as ViewMode) : 'hologram';
  } catch {
    return 'hologram';
  }
};

const canTry3d = (): boolean => typeof window !== 'undefined' && 'WebGLRenderingContext' in window && typeof IntersectionObserver !== 'undefined';

const save = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};

const fileName = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'design';

const EMPTY: ReadonlySet<string> = new Set();
const NO_BUILD: StageBuild = { share: 0, part: null, playing: false };
const sameView = (a: StageView | null, b: StageView | null): boolean => a === b || (!!a && !!b && a.azimuth === b.azimuth && a.elevation === b.elevation && a.scale === b.scale);
const sameBuild = (a: StageBuild, b: StageBuild): boolean => a.share === b.share && a.part === b.part && a.playing === b.playing;

export interface DesignSummary {
  solved: SolvedDesign;
  reports: EngineReport[];
  /** "318 × 318 × 92 mm". */
  size: string;
  mass: string;
  /** The worst thing any engine found, or null when all is fine. */
  worst: { level: CheckLevel; text: string } | null;
}

/** The design solved and checked, once per version. */
export const useDesignSummary = (data: Design3DArtifact): DesignSummary =>
  useMemo(() => {
    const solved = solveDesign(data);
    const reports = runDesignEngines(data, solved);
    let worst: DesignSummary['worst'] = null;
    for (const level of ['fail', 'warn'] as const) {
      for (const r of reports) {
        const found = r.checks.find((c) => c.level === level);
        if (found && !worst) worst = { level, text: found.text };
      }
    }
    return { solved, reports, size: sizeWords(solved.size), mass: massWords(solved.mass), worst };
  }, [data]);

/** The report a card opens on: one with a problem leads, else the overview. */
const firstTab = (reports: readonly EngineReport[]): string => reports.find((r) => reportLevel(r) === 'fail')?.id ?? OVERVIEW;

interface WorkspaceProps {
  data: Design3DArtifact;
  summary: DesignSummary;
  /** `card`: a fixed stage with the details under it. `panel`: fills its parent, live at once. */
  layout: 'card' | 'panel';
}

export const Design3DWorkspace: React.FC<WorkspaceProps> = ({ data, summary, layout }) => {
  const { solved, reports } = summary;
  const id = useId();
  const consoleId = `${id}-console`;
  const reduced = useReducedMotion();
  const openPanel = useChatPanel();
  const frame = useRef<HTMLDivElement>(null);
  const reportsBox = useRef<HTMLDivElement>(null);
  const inspectorBox = useRef<HTMLDivElement>(null);
  const stage = useRef<StageHandle | null>(null);
  const latest = useRef(data);
  latest.current = data;

  const [look, setLook] = useState<ViewMode>(readLook);
  const [explode, setExplode] = useState(0);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(EMPTY);
  const [isolated, setIsolated] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(data.focus?.[0] ?? null);
  const [labelsOn, setLabelsOn] = useState(true);
  const [wanted, setWanted] = useState(layout === 'panel' && canTry3d());
  const [failed, setFailed] = useState(false);
  const [engaged, setEngaged] = useState(false);
  const [used, setUsed] = useState(false);
  const [full, setFull] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [tool, setTool] = useState<ToolId>('pick');
  const [section, setSection] = useState<StageSection>({ axis: 'x', at: 0.5 });
  const [sectionOn, setSectionOn] = useState(false);
  const [measure, setMeasure] = useState<StageMeasure | null>(null);
  const [filter, setFilter] = useState<PartFilter>(NO_FILTER);
  const [order, setOrder] = useState<PartOrder>('design');
  const [tab, setTab] = useState<string>(() => firstTab(reports));
  /** The report whose checks colour the parts, or one of its checks alone. */
  const [tint, setTint] = useState<{ report: string; check?: EngineCheck } | null>(null);
  const view = useMemo(() => createSignal<StageView | null>(null, sameView), []);
  const build = useMemo(() => createSignal<StageBuild>(NO_BUILD, sameBuild), []);
  const hover = useMemo(() => createSignal<string | null>(null), []);

  const groups = useMemo(() => groupFacets(solved), [solved]);
  const materials = useMemo(() => materialFacets(solved), [solved]);

  const active = useIsActiveViewer(id);
  const live3d = wanted && active && !failed;

  // The card turns live when it scrolls into view; the panel is live from the start.
  useEffect(() => {
    if (layout === 'panel') {
      if (canTry3d()) claimViewer(id);
      return () => releaseViewer(id);
    }
    const el = frame.current;
    if (!el || !canTry3d()) return () => releaseViewer(id);
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setWanted(true);
        claimViewer(id);
        io.disconnect();
      },
      { threshold: 0.4 }
    );
    io.observe(el);
    return () => {
      io.disconnect();
      releaseViewer(id);
    };
  }, [id, layout]);

  // A new version keeps the person's view; what no longer exists is dropped, and what the AI points at is picked.
  useEffect(() => {
    const has = (part: string) => data.parts.some((p) => p.id === part);
    setSelected((cur) => data.focus?.[0] ?? (cur && has(cur) ? cur : null));
    setHidden((cur) => {
      const kept = [...cur].filter(has);
      return kept.length === cur.size ? cur : new Set(kept);
    });
    setIsolated((cur) => (cur && has(cur) ? cur : null));
  }, [data]);
  // A filter on a group or a material the new version no longer has would leave every part out.
  useEffect(() => {
    setFilter((cur) => {
      const kept = { ...cur, groups: cur.groups.filter((g) => groups.some((f) => f.value === g)), materials: cur.materials.filter((m) => materials.some((f) => f.value === m)) };
      return kept.groups.length === cur.groups.length && kept.materials.length === cur.materials.length ? cur : kept;
    });
  }, [groups, materials]);
  useEffect(() => {
    const known = (report: string) => reports.some((r) => r.id === report);
    setTab((cur) => (cur === OVERVIEW || known(cur) ? cur : OVERVIEW));
    // A single check belongs to the version it was found in; its report carries over.
    setTint((cur) => (cur && known(cur.report) ? (cur.check ? { report: cur.report } : cur) : null));
  }, [reports]);

  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === frame.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // A card gives the wheel and the drag back to the page when the person clicks away from it.
  useEffect(() => {
    if (!engaged) return;
    const away = (e: PointerEvent) => {
      if (frame.current && !frame.current.contains(e.target as Node)) setEngaged(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [engaged]);

  // What the stage told us belongs to the stage that told it: when the live view goes, so do its readings.
  useEffect(() => {
    if (live3d) return;
    view.set(null);
    build.set(NO_BUILD);
    hover.set(null);
    setMeasure(null);
    setTool('pick');
  }, [live3d, view, build, hover]);

  const pickLook = (value: ViewMode) => {
    setLook(value);
    try {
      localStorage.setItem(LOOK_STORE, value);
    } catch {
      /* private mode: the look just is not remembered */
    }
  };

  const select = useCallback((part: string | null) => setSelected(part), []);
  const onHover = useCallback((part: string | null) => hover.set(part ? (latest.current.parts.find((p) => p.id === part)?.name ?? null) : null), [hover]);
  const onUse = useCallback(() => setUsed(true), []);
  const onFail = useCallback(() => setFailed(true), []);
  const onView = useCallback((v: StageView) => view.set(v), [view]);
  const onBuild = useCallback((b: StageBuild) => build.set(b), [build]);
  const onMeasure = useCallback((m: StageMeasure | null) => setMeasure(m), []);

  const toggleHidden = (part: string) =>
    setHidden((cur) => {
      const next = new Set(cur);
      if (next.has(part)) next.delete(part);
      else next.add(part);
      return next;
    });

  const clearMeasure = () => {
    stage.current?.clearMeasure();
    setMeasure(null);
  };

  /** Scroll something of this card into sight, as little as it takes, when what was just pressed changed it. */
  const bringIntoView = (box: React.RefObject<HTMLElement | null>, after = 0) => {
    if (full) return;
    // Read when it is time to scroll: what is being opened may not be on the page yet.
    const go = () => box.current?.scrollIntoView?.({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
    if (after > 0) window.setTimeout(go, after);
    else go();
  };

  /** A part picked in the list: its details open in another place on the card, so bring them into sight. */
  const selectInList = (part: string | null) => {
    setSelected(part);
    // The details take a moment to open the first time; a part swapped for another is already there.
    if (part) bringIntoView(inspectorBox, selected || reduced ? 0 : COLLAPSE_SETTLE_MS);
  };

  /** Take a tool in hand. Leaving the measuring tool puts its measurement away; taking up the cut turns it on. */
  const takeTool = (next: ToolId) => {
    setUsed(true);
    if (tool === 'measure' && next !== 'measure') clearMeasure();
    if (next === 'section') setSectionOn(true);
    setTool(next);
  };

  const levels = useMemo(() => partLevels(reports), [reports]);
  const changed = useMemo(() => new Set(knownParts(solved, data.changed ?? [])), [solved, data.changed]);
  const ghost = useMemo(() => ghostedParts(solved, filter, { named: levels, changed }), [solved, filter, levels, changed]);
  const hiddenNow = useMemo(() => hiddenParts(solved, hidden, isolated), [solved, hidden, isolated]);
  const leading = useMemo(() => leadingReports(reports), [reports]);
  const named = useMemo(() => knownParts(solved, [...levels.keys()]).length, [solved, levels]);
  const tints = useMemo(() => {
    const report = tint ? reports.find((r) => r.id === tint.report) : undefined;
    const found = report ? tintsOf(tint?.check ? [tint.check] : report.checks) : undefined;
    // A report whose checks name no part colours nothing: the parts keep their own colours.
    return found?.size ? found : undefined;
  }, [tint, reports]);

  /** Bring parts into plain sight: nothing a person asks to be shown stays hidden, set aside or filtered out. */
  const reveal = (ids: readonly string[]) => {
    if (ids.some((part) => hidden.has(part))) setHidden((cur) => new Set([...cur].filter((h) => !ids.includes(h))));
    if (isolated && ids.some((part) => !withAttached(solved, isolated).has(part))) setIsolated(null);
    if (ids.some((part) => ghost.has(part))) setFilter(NO_FILTER);
  };

  const point = (report: EngineReport, check: EngineCheck) => {
    const ids = knownParts(solved, check.parts ?? []);
    if (!ids.length) return;
    setUsed(true);
    reveal(ids);
    setSelected(ids[0]);
    setTint({ report: report.id, check });
    stage.current?.frame(ids);
    bringIntoView(frame);
  };

  /** A report's mark on the stage: open the report and colour the parts its checks name; again to stop. */
  const openReport = (report: string) => {
    setUsed(true);
    if (tint?.report === report && !tint.check) {
      setTint(null);
      return;
    }
    setTab(report);
    setTint({ report });
    bringIntoView(reportsBox);
  };

  /** The same from inside a report: the colour shows on the stage, so the stage comes into sight. */
  const tintReport = (report: string | null) => {
    setTint(report ? { report } : null);
    if (report) bringIntoView(frame);
  };

  const toggleFull = () => {
    const el = frame.current;
    if (!el) return;
    if (document.fullscreenElement === el) void document.exitFullscreen();
    else void el.requestFullscreen?.().catch(() => undefined);
  };

  const download = async (kind: 'stl' | 'glb' | 'png' | 'json') => {
    const base = fileName(data.title);
    setBusy(kind);
    try {
      if (kind === 'json') save(new Blob([JSON.stringify(requestDesignOf(data), null, 2)], { type: 'application/json' }), `${base}.json`);
      else if (!stage.current) return;
      else if (kind === 'stl') save(await stage.current.exportStl(), `${base}.stl`);
      else if (kind === 'glb') save(await stage.current.exportGlb(), `${base}.glb`);
      else {
        const res = await fetch(stage.current.snapshot());
        save(await res.blob(), `${base}.png`);
      }
    } catch {
      /* the file was not made; the menu stays usable */
    } finally {
      setBusy(null);
    }
  };

  /** The keys of the 3D view, while the view itself has the keyboard (never while a slider or a field does). */
  const onStageKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey) return;
    const action = stageKeyAction(e.key);
    if (!action) return;
    if (action.type === 'clear') {
      // Escape puts one thing away at a time, and is left alone when there is nothing to put away.
      if (selected) setSelected(null);
      else if (tint) setTint(null);
      else if (measure) clearMeasure();
      else return;
    } else if (!live3d) return;
    else if (action.type === 'look') pickLook(action.look);
    else if (action.type === 'fit') stage.current?.frame();
    else if (action.type === 'labels') setLabelsOn((v) => !v);
    else if (action.type === 'measure') takeTool(tool === 'measure' ? 'pick' : 'measure');
    else if (action.type === 'section') {
      if (sectionOn) {
        setSectionOn(false);
        if (tool === 'section') setTool('pick');
      } else takeTool('section');
    } else if (action.type === 'nudge') {
      if (!sectionOn) return;
      setSection((cur) => ({ ...cur, at: Math.max(0, Math.min(1, Number((cur.at + action.by).toFixed(2)))) }));
    }
    e.preventDefault();
  };

  const picked = selected ? solved.parts.find((p) => p.part.id === selected) : undefined;
  // While the inspector closes it still shows the part that was let go.
  const lastPicked = useRef(picked);
  if (picked) lastPicked.current = picked;
  const inspected = picked ?? lastPicked.current;

  const labels = useMemo<StageLabel[]>(() => {
    if (!labelsOn) return [];
    const out: StageLabel[] = (data.callouts ?? []).filter((c) => c.part !== selected).map((c) => ({ part: c.part, text: c.text }));
    const name = selected ? data.parts.find((p) => p.id === selected)?.name : undefined;
    if (selected && name) out.push({ part: selected, text: name, picked: true });
    return out;
  }, [data, labelsOn, selected]);
  const sizes = useMemo(() => ({ width: `${tidyNumber(solved.size[0])} mm`, depth: `${tidyNumber(solved.size[1])} mm`, height: `${tidyNumber(solved.size[2])} mm` }), [solved]);

  const working = useMemo(() => new Set<ToolId>([...(sectionOn ? (['section'] as const) : []), ...(explode > 0 ? (['explode'] as const) : [])]), [sectionOn, explode]);

  const changedNames = [...changed].map((c) => data.parts.find((p) => p.id === c)?.name).filter(Boolean);
  const label = `3D model of ${data.title}: ${solved.parts.length} parts, ${summary.size}`;
  const live = layout === 'panel' || full || engaged;
  const fills = layout === 'panel' || full;
  const total = solved.parts.length;
  const isolatedName = isolated ? solved.parts.find((p) => p.part.id === isolated)?.part.name : undefined;
  const tinted = tint?.report ?? null;

  const instrument = (
    <div
      ref={frame}
      onPointerDown={() => setEngaged(true)}
      className={cn(
        'relative isolate flex min-w-0 flex-col overflow-hidden border border-[var(--ds-hairline)] [container-type:inline-size]',
        // Full screen has nothing behind it but the browser's black: the page's own opaque colour goes under the bars.
        full ? 'h-full w-full bg-[var(--ds-canvas)]' : cn(RADIUS_CONTROL, layout === 'panel' && 'min-h-[20rem] flex-[3]')
      )}
    >
      <div className="relative flex min-w-0 flex-wrap items-center gap-1.5 border-b border-[var(--ds-hairline)] p-1.5">
        {live3d ? (
          <Segmented value={look} onChange={pickLook} options={LOOKS} label="How the model is drawn" size="sm" />
        ) : failed || !canTry3d() ? (
          <p className="min-w-0 flex-1 px-1 text-[12px] leading-5 text-[var(--ds-muted)]">This browser cannot show the 3D view. The drawing shows every part.</p>
        ) : (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setWanted(true);
              claimViewer(id);
            }}
          >
            <Box aria-hidden /> Open the 3D view
          </Button>
        )}
        <div className="ml-auto flex items-center gap-0.5">
          {live3d && (
            <>
              <StageFlyout label="Choose a view" icon={<Compass className="size-4" />}>
                {VIEWS.map((v) => (
                  <StageMenuItem key={v.value} onSelect={() => stage.current?.setView(v.value)}>
                    {v.label}
                  </StageMenuItem>
                ))}
                <StageMenuSeparator />
                <StageMenuItem checked={labelsOn} hint="L" onSelect={() => setLabelsOn((v) => !v)}>
                  Labels
                </StageMenuItem>
              </StageFlyout>
              <IconButton label="Fit the whole design" size="sm" onClick={() => stage.current?.frame()}>
                <Focus className="size-4" />
              </IconButton>
              {/* Under a finger the bar keeps to what fits a phone: the labels are in the view menu too. */}
              <IconButton label={labelsOn ? 'Hide labels' : 'Show labels'} size="sm" aria-pressed={labelsOn} className="hidden fine:inline-flex" onClick={() => setLabelsOn((v) => !v)}>
                <Tags className="size-4" />
              </IconButton>
            </>
          )}
          {layout === 'card' && openPanel && !full && (
            <IconButton label="Open beside the chat" size="sm" onClick={() => openPanel({ type: 'design_3d', data })}>
              <PanelRightOpen className="size-4" />
            </IconButton>
          )}
          {live3d && (
            <IconButton label={full ? 'Leave full screen' : 'Full screen'} size="sm" onClick={toggleFull}>
              {full ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
            </IconButton>
          )}
          <StageFlyout label="Download" busy={busy !== null} icon={busy ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> : <Download className="size-4" />}>
            {live3d && (
              <>
                <StageMenuItem onSelect={() => void download('stl')}>For 3D printing (.stl)</StageMenuItem>
                <StageMenuItem onSelect={() => void download('glb')}>3D model (.glb)</StageMenuItem>
                <StageMenuItem onSelect={() => void download('png')}>Picture of this view (.png)</StageMenuItem>
              </>
            )}
            <StageMenuItem onSelect={() => void download('json')}>Design data (.json)</StageMenuItem>
          </StageFlyout>
          {live3d && (
            <StageFlyout label="Keyboard shortcuts" kind="panel" icon={<CircleHelp className="size-4" />} className="hidden fine:inline-flex">
              <p className={cn(OVERLINE, 'mb-1.5')}>With the 3D view in focus</p>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1 text-[12px] leading-5">
                {SHORTCUTS.map((s) => (
                  <React.Fragment key={s.does}>
                    <dt className="flex gap-0.5">
                      {s.keys.map((k) => (
                        <kbd key={k} className="min-w-5 rounded-[var(--ds-radius-sm)] border border-[var(--ds-hairline)] px-1 text-center font-sans text-[11px] leading-5 text-[var(--ds-ink)]">
                          {k}
                        </kbd>
                      ))}
                    </dt>
                    <dd className="text-[var(--ds-muted)]">{s.does}</dd>
                  </React.Fragment>
                ))}
              </dl>
            </StageFlyout>
          )}
        </div>
      </div>

      <div className={cn('flex min-h-0 min-w-0 flex-col-reverse [@container(min-width:34rem)]:flex-row', fills && 'flex-1')}>
        {live3d && <ToolRail tool={tool} working={working} build={build} consoleId={consoleId} onTool={takeTool} />}
        <EngineDock reports={leading} tinted={tinted} onReport={openReport} />
        <div
          role="group"
          tabIndex={0}
          aria-label={`3D view of ${data.title}`}
          aria-keyshortcuts={live3d ? '1 2 3 4 F M X L Escape' : 'Escape'}
          data-look={live3d ? look : 'flat'}
          onKeyDown={onStageKey}
          onPointerDown={(e) => {
            // The canvas cannot take the keyboard itself: a press on the model gives it to the view.
            if (e.target instanceof HTMLCanvasElement) e.currentTarget.focus({ preventScroll: true });
          }}
          // The view's focus ring is drawn by the heads-up layer, inside the frame and over the picture (Hud.tsx).
          className={cn('group/stage relative min-h-0 min-w-0 overflow-hidden outline-none', CHART_PLOT_BG, fills ? 'min-h-[14rem] flex-1' : 'h-[18rem] [@container(min-width:34rem)]:h-[24rem] [@container(min-width:34rem)]:flex-1')}
        >
          {live3d ? (
            <Suspense
              fallback={
                <div className="absolute inset-0 flex items-center justify-center">
                  <Loader2 className="size-5 animate-spin text-[var(--ds-muted)] motion-reduce:animate-none" aria-label="Opening the 3D view" />
                </div>
              }
            >
              <Design3DStage
                ref={stage}
                solved={solved}
                changed={data.changed ?? []}
                mode={look}
                explode={explode}
                hidden={hiddenNow}
                selected={selected}
                live={live}
                motion={!reduced}
                autoRotate={!used && !reduced && look === 'hologram'}
                labels={labels}
                sizes={sizes}
                label={label}
                onSelect={select}
                onHover={onHover}
                onUse={onUse}
                onFail={onFail}
                ghost={ghost}
                tints={tints}
                section={sectionOn ? section : null}
                tool={tool === 'measure' ? 'measure' : 'pick'}
                onMeasure={onMeasure}
                onView={onView}
                onBuild={onBuild}
              />
            </Suspense>
          ) : (
            <div className="absolute inset-0 px-3 pb-3 pt-16">
              <IsoPreview solved={solved} label={label} hidden={hiddenNow} ghost={ghost} tints={tints} selected={selected} onSelect={select} />
            </div>
          )}
          <Hud
            look={look}
            live={live3d}
            solved={solved}
            version={data.version}
            reports={leading}
            tinted={tinted}
            onReport={openReport}
            view={view}
            hover={hover}
            hint={live3d && !live ? 'Click the model to turn and zoom it' : undefined}
          />
        </div>
      </div>

      {live3d && (
        <ToolConsole
          id={consoleId}
          tool={tool}
          solved={solved}
          measure={measure}
          onClearMeasure={clearMeasure}
          section={section}
          sectionOn={sectionOn}
          onSection={setSection}
          onSectionToggle={setSectionOn}
          explode={explode}
          onExplode={setExplode}
          build={build}
          onPlay={() => stage.current?.playBuild()}
          onStop={() => stage.current?.stopBuild()}
        />
      )}
    </div>
  );

  const details = (
    <div className={cn('min-w-0 space-y-3', layout === 'panel' && 'min-h-0 flex-[2] overflow-y-auto pr-1')}>
      {(changedNames.length > 0 || (data.removed?.length ?? 0) > 0) && (
        <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 text-[12px] leading-5 text-[var(--ds-ink)]">
          <span className={cn(CHIP, CHIP_VARIANT.filled, 'tabular-nums')}>Version {data.version}</span>
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {changedNames.length > 0 && <>New or changed: {changedNames.join(', ')}. </>}
            {data.removed?.length ? <>Taken out: {data.removed.join(', ')}.</> : null}
          </span>
        </p>
      )}
      {solved.warnings.length > 0 && (
        <ul className="space-y-1.5">
          {solved.warnings.map((w) => (
            <li key={w} className={cn('flex items-start gap-1.5 border px-2.5 py-1.5 text-[12px] leading-5 text-[var(--ds-ink)]', RADIUS_CONTROL, STATUS_SURFACE.attention)}>
              <TriangleAlert className={cn('mt-0.5 size-4 shrink-0', STATUS_INK.attention)} aria-hidden />
              <span className="min-w-0 [overflow-wrap:anywhere]">{w}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="ds-stagger grid min-w-0 grid-cols-1 items-start gap-x-4 gap-y-3 [@container(min-width:34rem)]:grid-cols-2">
        <div className="min-w-0 space-y-3">
          <Collapse open={Boolean(picked)}>
            {inspected && (
              <div ref={inspectorBox} className="scroll-my-3">
              <PartInspector
                solved={solved}
                solvedPart={inspected}
                title={data.title}
                hidden={hidden.has(inspected.part.id)}
                isolated={isolated === inspected.part.id}
                canFrame={live3d}
                level={levels.get(inspected.part.id)}
                changed={changed.has(inspected.part.id)}
                onHide={() => toggleHidden(inspected.part.id)}
                onFrame={() => stage.current?.frame([inspected.part.id])}
                onIsolate={() => setIsolated((cur) => (cur === inspected.part.id ? null : inspected.part.id))}
                onClose={() => setSelected(null)}
                onPick={(part) => {
                  reveal([part]);
                  setSelected(part);
                }}
              />
              </div>
            )}
          </Collapse>
          {!picked && (
            <p className="flex items-center gap-1.5 text-[12px] leading-5 text-[var(--ds-muted)]">
              <MousePointer2 className="size-3.5 shrink-0" aria-hidden />
              Pick a part in the model or the list to read about it.
            </p>
          )}
          <div ref={reportsBox} className="min-w-0 scroll-mt-4">
            <ReportTabs reports={leading} tab={tab} onTab={setTab} tinted={tint && !tint.check ? tint.report : null} onTint={tintReport} onPoint={point} />
          </div>
        </div>

        <section aria-label="Parts" className="min-w-0 space-y-2.5">
          <PartFilters filter={filter} onFilter={setFilter} groups={groups} materials={materials} namedCount={named} changedCount={changed.size} shown={total - ghost.size} total={total} order={order} onOrder={setOrder} />
          {(isolatedName || hidden.size > 0) && (
            <p className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[12px] leading-5 text-[var(--ds-ink)]">
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {isolatedName ? `Showing only ${isolatedName} and what is attached to it.` : `${hidden.size} ${hidden.size === 1 ? 'part is' : 'parts are'} hidden.`}
              </span>
              <Button
                size="sm"
                variant="ghost"
                className={SMALL_ACTION}
                onClick={() => {
                  setIsolated(null);
                  setHidden(EMPTY);
                }}
              >
                Show every part
              </Button>
            </p>
          )}
          {/* A long list scrolls in its own box in a card (a design may have two hundred parts); the panel's details already scroll. */}
          <div className={cn('min-w-0', layout === 'card' && 'max-h-[30rem] overflow-y-auto pr-1')}>
            <PartList solved={solved} order={order} selected={selected} hidden={hiddenNow} ghost={ghost} levels={levels} changed={changed} onSelect={selectInList} onToggleHidden={toggleHidden} />
          </div>
        </section>
      </div>
    </div>
  );

  return (
    <div className={cn('min-w-0 [container-type:inline-size]', layout === 'panel' ? 'flex h-full min-h-0 flex-col gap-3 p-3' : 'space-y-3')}>
      {instrument}
      {details}
    </div>
  );
};
