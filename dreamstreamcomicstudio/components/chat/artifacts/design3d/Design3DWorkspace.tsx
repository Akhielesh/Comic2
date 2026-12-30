import React, { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Box, CircleAlert, CircleCheck, Compass, Download, Eye, EyeOff, Focus, Info, Loader2, Maximize2, MessageSquare, Minimize2, PanelRightOpen, PencilLine, Tags, TriangleAlert, X } from 'lucide-react';
import type { Design3DArtifact } from '../../../../apiTypes';
import { kindWords, materialOf, partColor, type DesignPart } from '../../../../shared/design3d/spec';
import { massWords, sizeWords, solveDesign, tidyNumber, type SolvedDesign, type SolvedPart } from '../../../../shared/design3d/solve';
import { reportLevel, runDesignEngines, type CheckLevel, type EngineReport } from '../../../../shared/design3d/engines';
import '../../../../shared/design3d/engines/index';
import { requestDesignOf } from '../../../../shared/design3d/session';
import { cn } from '../../../../lib/utils';
import { Button, IconButton, Menu, MenuContent, MenuItem, MenuTrigger, Segmented, Slider, useReducedMotion } from '../../../ds';
import { CHART_PLOT_BG, CHIP, CHIP_VARIANT, FOCUS_RING, HOVER_ROW, OVERLAY, OVERLINE, RADIUS_CONTROL, STATUS_INK, STATUS_SURFACE, type StatusState } from '../../studioDesign';
import { useChatPanel } from '../../panelContext';
import { IsoPreview } from './IsoPreview';
import { claimViewer, releaseViewer, useIsActiveViewer } from './activeViewer';
import type { ViewMode, ViewPreset } from './engine';
import type { StageHandle, StageLabel } from './Design3DStage';

// Everything around the 3D stage: the looks, pulling the design apart, picking a part to read about it, ask
// about it or change it, the engines' reports and the part list. None of it needs WebGL, so it works the same
// over the flat drawing (a browser with no 3D, or a card that is not the live one) as over the live stage,
// which is loaded only when a card comes into view.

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

const compose = (text: string) => window.dispatchEvent(new CustomEvent('dreamstream:compose', { detail: { text } }));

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

const LEVEL_STATE: Record<CheckLevel, StatusState> = { ok: 'healthy', note: 'waiting', warn: 'attention', fail: 'error' };
const LEVEL_WORD: Record<CheckLevel, string> = { ok: 'Fine', note: 'Note', warn: 'Look at this', fail: 'Problem' };
const LEVEL_ICON: Record<CheckLevel, typeof Info> = { ok: CircleCheck, note: Info, warn: TriangleAlert, fail: CircleAlert };

/** What a part says about itself, in words. */
const specLines = (p: DesignPart): string[] => {
  const s = p.specs;
  if (!s) return [];
  const out: string[] = [];
  if (s.capacityMah || s.capacityWh) out.push(`Stores ${s.capacityMah ? `${tidyNumber(s.capacityMah)} mAh` : `${tidyNumber(s.capacityWh ?? 0)} Wh`}${s.voltage ? ` at ${tidyNumber(s.voltage)} V` : ''}`);
  else if (s.voltage) out.push(`Runs on ${tidyNumber(s.voltage)} V`);
  if (s.maxCurrentA) out.push(`Gives up to ${tidyNumber(s.maxCurrentA)} A`);
  if (s.powerW) out.push(`Draws ${tidyNumber(s.powerW)} W at full use`);
  else if (s.currentA) out.push(`Draws ${tidyNumber(s.currentA)} A at full use`);
  if (s.thrustG) out.push(`Pushes up to ${massWords(s.thrustG)}`);
  if (s.heatW) out.push(`Gives off ${tidyNumber(s.heatW)} W of heat`);
  if (s.maxTempC !== undefined) out.push(`Good to ${tidyNumber(s.maxTempC)} °C`);
  if (s.sealed) out.push('Keeps water out');
  return out;
};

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

const ReportBlock: React.FC<{ report: EngineReport; onPoint: (ids: string[]) => void }> = ({ report, onPoint }) => {
  const level = reportLevel(report);
  const state = LEVEL_STATE[level];
  const shown = report.checks.filter((c) => c.level !== 'ok');
  return (
    <section aria-label={report.label} className={cn('min-w-0 border border-[var(--ds-hairline)] p-3', RADIUS_CONTROL)}>
      <div className="flex min-w-0 items-center justify-between gap-2">
        <h4 className={OVERLINE}>{report.label}</h4>
        <span className={cn('flex shrink-0 items-center gap-1 text-[11px] font-medium', STATUS_INK[state])}>
          {React.createElement(LEVEL_ICON[level], { className: 'size-3.5', 'aria-hidden': true })}
          {LEVEL_WORD[level]}
        </span>
      </div>
      <p className="mt-1 text-[13px] leading-5 text-[var(--ds-ink)] [overflow-wrap:anywhere]">{report.headline}</p>
      {report.metrics.length > 0 && (
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
          {report.metrics.map((m) => (
            <div key={m.label} className="min-w-0">
              <dt className="text-[11px] leading-4 text-[var(--ds-muted)]">{m.label}</dt>
              <dd className="text-[12px] leading-4 tabular-nums text-[var(--ds-ink)] [overflow-wrap:anywhere]">{m.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {shown.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {shown.map((c, i) => (
            <li key={i} className={cn('flex items-start gap-1.5 border px-2.5 py-1.5 text-[12px] leading-5', RADIUS_CONTROL, STATUS_SURFACE[LEVEL_STATE[c.level]])}>
              {React.createElement(LEVEL_ICON[c.level], { className: cn('mt-0.5 size-4 shrink-0', STATUS_INK[LEVEL_STATE[c.level]]), 'aria-hidden': true })}
              <span className="min-w-0 text-[var(--ds-ink)] [overflow-wrap:anywhere]">
                <span className="sr-only">{LEVEL_WORD[c.level]}: </span>
                {c.text}
                {c.parts?.length ? (
                  <button type="button" onClick={() => onPoint(c.parts ?? [])} className={cn('ml-1.5 underline underline-offset-2', FOCUS_RING)}>
                    Show it
                  </button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      {report.assumptions.length > 0 && (
        <details className="mt-2 text-[11px] leading-4 text-[var(--ds-muted)]">
          <summary className={cn('cursor-pointer select-none', FOCUS_RING)}>What this takes as given</summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {report.assumptions.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
};

const PartInspector: React.FC<{
  solvedPart: SolvedPart;
  title: string;
  hidden: boolean;
  canFrame: boolean;
  onHide: () => void;
  onFrame: () => void;
  onClose: () => void;
}> = ({ solvedPart, title, hidden, canFrame, onHide, onFrame, onClose }) => {
  const p = solvedPart.part;
  const count = solvedPart.instances.length;
  const facts = [
    `${kindWords(p.kind)}, ${sizeWords(solvedPart.size)}`,
    p.material || !p.specs?.massG ? materialOf(p).label : null,
    `${p.specs?.massG ? '' : 'About '}${massWords(solvedPart.mass)}${count > 1 ? ` each, ${massWords(solvedPart.mass * count)} for all ${count}` : ''}`,
    ...specLines(p)
  ].filter((f): f is string => Boolean(f));
  return (
    <section aria-label={`Part: ${p.name}`} className={cn('min-w-0 border border-[var(--ds-hairline)] bg-[var(--ds-well)] p-3', RADIUS_CONTROL)}>
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span aria-hidden className="size-3 shrink-0 rounded-full border border-[var(--ds-hairline)]" style={{ background: partColor(p) }} />
          <h4 className="min-w-0 truncate text-[13px] font-semibold text-[var(--ds-ink)]">{p.name}</h4>
          {count > 1 && <span className={cn(CHIP, CHIP_VARIANT.outline, 'tabular-nums')}>{count} of them</span>}
        </div>
        <IconButton label="Close part details" size="sm" onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </div>
      {p.note && <p className="mt-1.5 text-[12px] leading-5 text-[var(--ds-ink)] [overflow-wrap:anywhere]">{p.note}</p>}
      <ul className="mt-1.5 space-y-0.5 text-[12px] leading-5 tabular-nums text-[var(--ds-muted)]">
        {facts.map((f) => (
          <li key={f} className="[overflow-wrap:anywhere]">
            {f}
          </li>
        ))}
      </ul>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <Button size="sm" variant="secondary" onClick={() => compose(`About the ${p.name} in my 3D design "${title}": `)}>
          <MessageSquare aria-hidden /> Ask about it
        </Button>
        <Button size="sm" variant="secondary" onClick={() => compose(`In my 3D design "${title}", change the ${p.name}: `)}>
          <PencilLine aria-hidden /> Change it
        </Button>
        {canFrame && (
          <Button size="sm" variant="ghost" onClick={onFrame}>
            <Focus aria-hidden /> Zoom to it
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onHide}>
          {hidden ? <Eye aria-hidden /> : <EyeOff aria-hidden />} {hidden ? 'Show it' : 'Hide it'}
        </Button>
      </div>
    </section>
  );
};

interface WorkspaceProps {
  data: Design3DArtifact;
  summary: DesignSummary;
  /** `card`: a fixed stage with the details under it. `panel`: fills its parent, live at once. */
  layout: 'card' | 'panel';
}

export const Design3DWorkspace: React.FC<WorkspaceProps> = ({ data, summary, layout }) => {
  const { solved, reports } = summary;
  const id = useId();
  const reduced = useReducedMotion();
  const openPanel = useChatPanel();
  const frame = useRef<HTMLDivElement>(null);
  const stage = useRef<StageHandle>(null);
  const [look, setLook] = useState<ViewMode>(readLook);
  const [explode, setExplode] = useState(0);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const [selected, setSelected] = useState<string | null>(data.focus?.[0] ?? null);
  const [labelsOn, setLabelsOn] = useState(true);
  const [wanted, setWanted] = useState(layout === 'panel' && canTry3d());
  const [failed, setFailed] = useState(false);
  const [engaged, setEngaged] = useState(false);
  const [used, setUsed] = useState(false);
  const [full, setFull] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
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

  // A new version keeps the person's view; a pick that no longer exists is dropped, and what the AI points at is picked.
  useEffect(() => {
    setSelected((cur) => data.focus?.[0] ?? (cur && data.parts.some((p) => p.id === cur) ? cur : null));
    setHidden((cur) => {
      const kept = [...cur].filter((h) => data.parts.some((p) => p.id === h));
      return kept.length === cur.size ? cur : new Set(kept);
    });
  }, [data]);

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

  const pickLook = (value: ViewMode) => {
    setLook(value);
    try {
      localStorage.setItem(LOOK_STORE, value);
    } catch {
      /* private mode: the look just is not remembered */
    }
  };

  const select = useCallback((part: string | null) => setSelected(part), []);
  const noHover = useCallback(() => undefined, []);
  const onUse = useCallback(() => setUsed(true), []);
  const onFail = useCallback(() => setFailed(true), []);

  const toggleHidden = (part: string) =>
    setHidden((cur) => {
      const next = new Set(cur);
      if (next.has(part)) next.delete(part);
      else next.add(part);
      return next;
    });

  const point = (ids: string[]) => {
    setSelected(ids[0] ?? null);
    stage.current?.frame(ids);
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

  const picked = selected ? solved.parts.find((p) => p.part.id === selected) : undefined;
  const labels = useMemo<StageLabel[]>(() => {
    if (!labelsOn) return [];
    const out: StageLabel[] = (data.callouts ?? []).filter((c) => c.part !== selected).map((c) => ({ part: c.part, text: c.text }));
    const name = selected ? data.parts.find((p) => p.id === selected)?.name : undefined;
    if (selected && name) out.push({ part: selected, text: name, picked: true });
    return out;
  }, [data, labelsOn, selected]);
  const sizes = useMemo(() => ({ width: `${tidyNumber(solved.size[0])} mm`, depth: `${tidyNumber(solved.size[1])} mm`, height: `${tidyNumber(solved.size[2])} mm` }), [solved]);

  const groups = useMemo(() => {
    const out: { name: string; parts: SolvedPart[] }[] = [];
    for (const sp of solved.parts) {
      const name = sp.part.group || 'Parts';
      const g = out.find((x) => x.name === name);
      if (g) g.parts.push(sp);
      else out.push({ name, parts: [sp] });
    }
    return out;
  }, [solved]);

  const changedNames = (data.changed ?? []).map((c) => data.parts.find((p) => p.id === c)?.name).filter(Boolean);
  const label = `3D model of ${data.title}: ${data.parts.length} parts, ${summary.size}`;
  const live = layout === 'panel' || full || engaged;

  const stageBox = (
    <div
      ref={frame}
      onPointerDown={() => setEngaged(true)}
      className={cn(
        'relative min-w-0 overflow-hidden border border-[var(--ds-hairline)]',
        full ? 'h-full w-full' : cn(RADIUS_CONTROL, layout === 'panel' ? 'min-h-[16rem] flex-[3]' : 'h-[20rem] sm:h-[26rem]'),
        CHART_PLOT_BG
      )}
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
            hidden={hidden}
            selected={selected}
            live={live}
            motion={!reduced}
            autoRotate={!used && !reduced && look === 'hologram'}
            labels={labels}
            sizes={sizes}
            label={label}
            onSelect={select}
            onHover={noHover}
            onUse={onUse}
            onFail={onFail}
          />
        </Suspense>
      ) : (
        <div className="absolute inset-0 p-3">
          <IsoPreview solved={solved} label={label} hidden={hidden} selected={selected} onSelect={select} />
        </div>
      )}

      {live3d ? (
        <>
          <div className="absolute left-2 top-2 max-w-[calc(100%-1rem)]">
            <Segmented value={look} onChange={pickLook} options={LOOKS} label="How the model is drawn" size="sm" className="bg-[var(--ds-raised)]" />
          </div>
          <div className={cn('absolute right-2 top-11 flex items-center gap-0.5 p-0.5 sm:top-2', OVERLAY)}>
            <Menu>
              <MenuTrigger asChild>
                <IconButton label="Choose a view" size="sm">
                  <Compass className="size-4" />
                </IconButton>
              </MenuTrigger>
              <MenuContent align="end">
                {VIEWS.map((v) => (
                  <MenuItem key={v.value} onSelect={() => stage.current?.setView(v.value)}>
                    {v.label}
                  </MenuItem>
                ))}
              </MenuContent>
            </Menu>
            <IconButton label="Fit the whole design" size="sm" onClick={() => stage.current?.frame()}>
              <Focus className="size-4" />
            </IconButton>
            <IconButton label={labelsOn ? 'Hide labels' : 'Show labels'} size="sm" aria-pressed={labelsOn} onClick={() => setLabelsOn((v) => !v)}>
              <Tags className="size-4" />
            </IconButton>
            {layout === 'card' && openPanel && !full && (
              <IconButton label="Open beside the chat" size="sm" onClick={() => openPanel({ type: 'design_3d', data })}>
                <PanelRightOpen className="size-4" />
              </IconButton>
            )}
            <IconButton label={full ? 'Leave full screen' : 'Full screen'} size="sm" onClick={toggleFull}>
              {full ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
            </IconButton>
            <Menu>
              <MenuTrigger asChild>
                <IconButton label="Download" size="sm" aria-busy={busy !== null}>
                  {busy ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> : <Download className="size-4" />}
                </IconButton>
              </MenuTrigger>
              <MenuContent align="end">
                <MenuItem onSelect={() => void download('stl')}>For 3D printing (.stl)</MenuItem>
                <MenuItem onSelect={() => void download('glb')}>3D model (.glb)</MenuItem>
                <MenuItem onSelect={() => void download('png')}>Picture of this view (.png)</MenuItem>
                <MenuItem onSelect={() => void download('json')}>Design data (.json)</MenuItem>
              </MenuContent>
            </Menu>
          </div>
          <label className={cn('absolute bottom-2 left-2 flex items-center gap-2 px-2.5 py-1.5 text-[11px] font-medium text-[var(--ds-ink)]', OVERLAY)}>
            Pull apart
            <Slider value={explode} min={0} max={1} step={0.02} onValueChange={setExplode} valueText={(v) => `${Math.round(v * 100)} percent`} className="w-24 sm:w-32" />
          </label>
          {!live && <p className={cn('pointer-events-none absolute bottom-2 right-2 px-2.5 py-1.5 text-[11px] text-[var(--ds-muted)]', OVERLAY)}>Click the model to turn and zoom it</p>}
        </>
      ) : (
        <div className="absolute inset-x-0 bottom-2 flex justify-center px-2">
          {failed || !canTry3d() ? (
            <p className={cn('px-2.5 py-1.5 text-center text-[11px] text-[var(--ds-muted)]', OVERLAY)}>This browser cannot show the 3D view. The drawing shows every part.</p>
          ) : (
            <Button
              size="sm"
              variant="secondary"
              className="border-[var(--ds-hairline)] bg-[var(--ds-raised)]"
              onClick={() => {
                setWanted(true);
                claimViewer(id);
              }}
            >
              <Box aria-hidden /> Open the 3D view
            </Button>
          )}
        </div>
      )}
    </div>
  );

  const details = (
    <div className={cn('min-w-0 space-y-3', layout === 'panel' && 'min-h-0 flex-[2] overflow-y-auto pr-1')}>
      <p className="flex min-w-0 flex-wrap items-center gap-1.5 text-[12px] leading-5 text-[var(--ds-muted)]">
        <span className={cn(CHIP, CHIP_VARIANT.filled, 'tabular-nums')}>Version {data.version}</span>
        <span className="tabular-nums">{summary.size}</span>
        <span aria-hidden>/</span>
        <span className="tabular-nums">about {summary.mass}</span>
        <span aria-hidden>/</span>
        <span className="tabular-nums">
          {data.parts.length} part{data.parts.length === 1 ? '' : 's'}
        </span>
      </p>
      {(changedNames.length > 0 || (data.removed?.length ?? 0) > 0) && (
        <p className="text-[12px] leading-5 text-[var(--ds-ink)] [overflow-wrap:anywhere]">
          {changedNames.length > 0 && <>New or changed in this version: {changedNames.join(', ')}. </>}
          {data.removed?.length ? <>Taken out: {data.removed.join(', ')}.</> : null}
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
      {picked && (
        <PartInspector
          solvedPart={picked}
          title={data.title}
          hidden={hidden.has(picked.part.id)}
          canFrame={live3d}
          onHide={() => toggleHidden(picked.part.id)}
          onFrame={() => stage.current?.frame([picked.part.id])}
          onClose={() => setSelected(null)}
        />
      )}
      {reports.length > 0 && (
        <section aria-label="Checks" className="min-w-0 space-y-2">
          {reports.map((r) => (
            <ReportBlock key={r.id} report={r} onPoint={point} />
          ))}
        </section>
      )}
      <section aria-label="Parts" className="min-w-0">
        {groups.map((g) => (
          <div key={g.name} className="mb-2 last:mb-0">
            <h4 className={cn(OVERLINE, 'mb-1')}>{g.name}</h4>
            <ul>
              {g.parts.map((sp) => {
                const off = hidden.has(sp.part.id);
                const count = sp.instances.length;
                return (
                  <li key={sp.part.id} className="flex min-w-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setSelected(sp.part.id === selected ? null : sp.part.id)}
                      aria-pressed={sp.part.id === selected}
                      className={cn('flex min-h-8 min-w-0 flex-1 items-center gap-2 px-2 py-1 text-left text-[12px] coarse:min-h-11', HOVER_ROW, FOCUS_RING, sp.part.id === selected && 'bg-[var(--ds-well-strong)]', off && 'opacity-50')}
                    >
                      <span aria-hidden className="size-2.5 shrink-0 rounded-full border border-[var(--ds-hairline)]" style={{ background: partColor(sp.part) }} />
                      <span className="min-w-0 flex-1 truncate text-[var(--ds-ink)]">{sp.part.name}</span>
                      {count > 1 && <span className="shrink-0 tabular-nums text-[var(--ds-muted)]">× {count}</span>}
                      <span className="w-16 shrink-0 text-right tabular-nums text-[var(--ds-muted)]">{massWords(sp.mass * count)}</span>
                    </button>
                    <IconButton label={off ? `Show ${sp.part.name}` : `Hide ${sp.part.name}`} size="sm" onClick={() => toggleHidden(sp.part.id)}>
                      {off ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </IconButton>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );

  return (
    <div className={cn('min-w-0', layout === 'panel' ? 'flex h-full min-h-0 flex-col gap-3 p-3' : 'space-y-3')}>
      {stageBox}
      {details}
    </div>
  );
};
