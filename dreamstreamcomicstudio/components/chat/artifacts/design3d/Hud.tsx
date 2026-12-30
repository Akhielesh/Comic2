import React from 'react';
import { massWords, tidyNumber, type SolvedDesign } from '../../../../shared/design3d/solve';
import { reportLevel, type CheckLevel, type EngineReport } from '../../../../shared/design3d/engines';
import { cn } from '../../../../lib/utils';
import { CountUp } from '../../../ds';
import { DENSITY, FOCUS_RING, PRESS, RADIUS_CONTROL } from '../../studioDesign';
import type { ViewMode } from './engine';
import { scaleBar, triadAxes, turnDegrees, type StageView } from './uiModel';
import { useSignal, type Signal } from './uiStore';
import { LEVEL_ICON, LEVEL_WORD } from './uiLevels';
import './uiHud.css';

// The heads-up layer over the stage: the frame's corner marks, the design's key figures, one mark per engine
// report, and (over the live 3D view) how the view is turned and how long a round length is at this zoom.
// Every figure comes from the solved design or from the stage itself; the view readouts appear only once the
// stage has reported a view, so nothing here is ever a made-up number. The layer does not take the pointer,
// except its report marks: the model stays draggable through it.
//
// Its colours are the few named in uiHud.css, because the stage behind it is not always the page's colour.

/** A readout plate: the colour of the stage behind it, with a hairline. */
const PLATE = cn('border border-[var(--d3-line)] bg-[var(--d3-plate)]', RADIUS_CONTROL);
const KEY = 'text-[var(--d3-muted)]';
const VALUE = 'tabular-nums text-[var(--d3-ink)]';

const LEVEL_INK: Record<CheckLevel, string> = {
  ok: 'text-[var(--d3-ok)]',
  note: 'text-[var(--d3-muted)]',
  warn: 'text-[var(--d3-warn)]',
  fail: 'text-[var(--d3-fail)]'
};

/** A figure that counts up to its value, keeping two decimals of it on the way. */
const Figure: React.FC<{ value: number; words: (n: number) => string }> = ({ value, words }) => <CountUp value={Math.round(value * 100)} format={(n) => words(n / 100)} />;

const Triad: React.FC<{ view: StageView }> = ({ view }) => {
  const c = 22;
  const reach = 13;
  const axes = triadAxes(view.azimuth, view.elevation);
  return (
    <svg viewBox="0 0 44 44" className="size-11 shrink-0" aria-hidden>
      {axes.map((a) => {
        const long = Math.hypot(a.x, a.y);
        // The letter sits just past the tip. An axis pointing at the eye (or away) has no direction on screen: its
        // letter goes to the side the other two leave free.
        let dx = long > 0.15 ? a.x / long : 0;
        let dy = long > 0.15 ? a.y / long : 0;
        if (long <= 0.15) {
          const sx = axes.reduce((sum, o) => (o === a ? sum : sum + o.x), 0);
          const sy = axes.reduce((sum, o) => (o === a ? sum : sum + o.y), 0);
          const sl = Math.hypot(sx, sy) || 1;
          dx = -sx / sl;
          dy = -sy / sl;
        }
        const far = long > 0.15 ? long * reach + 6 : 9;
        return (
          <g key={a.axis} opacity={a.toward < -0.05 ? 0.45 : 1}>
            <line x1={c} y1={c} x2={c + a.x * reach} y2={c - a.y * reach} strokeWidth={1.25} strokeLinecap="round" className="stroke-[var(--d3-ink)]" />
            <text x={c + dx * far} y={c - dy * far} textAnchor="middle" dominantBaseline="central" fontSize={8} fontWeight={600} className="fill-[var(--d3-ink)]">
              {a.axis.toUpperCase()}
            </text>
          </g>
        );
      })}
      <circle cx={c} cy={c} r={1.5} className="fill-[var(--d3-ink)]" />
    </svg>
  );
};

/** How the view is turned: the axes as the eye sees them, and the two angles. */
const ViewReadout: React.FC<{ view: Signal<StageView | null> }> = ({ view }) => {
  const v = useSignal(view);
  if (!v) return null;
  return (
    <div className={cn(PLATE, 'flex items-center gap-1.5 py-0.5 pl-0.5 pr-2')} data-hud="view">
      <Triad view={v} />
      <dl className="grid grid-cols-[auto_auto] gap-x-1.5 text-[11px] leading-4">
        <dt className={KEY} title="Azimuth: how far round the design the view has turned">
          Az
        </dt>
        <dd className={cn(VALUE, 'text-right')}>{turnDegrees(v.azimuth)}°</dd>
        <dt className={KEY} title="Elevation: how high the view looks from">
          El
        </dt>
        <dd className={cn(VALUE, 'text-right')}>{Math.round(v.elevation)}°</dd>
      </dl>
    </div>
  );
};

/** A bar that stands for a round length at this zoom. */
const ScaleReadout: React.FC<{ view: Signal<StageView | null> }> = ({ view }) => {
  const v = useSignal(view);
  const bar = v ? scaleBar(v.scale) : null;
  if (!bar) return null;
  return (
    <div className={cn(PLATE, 'ml-auto px-2 pb-1.5 pt-1')} data-hud="scale" title="A length at the centre of the view; things nearer or farther are drawn a little bigger or smaller">
      <p className={cn(VALUE, 'text-center text-[11px] leading-4')}>
        <span className="sr-only">Scale: this bar is </span>
        {bar.label}
      </p>
      <span aria-hidden className="block h-1.5 border-x border-b border-[var(--d3-ink)]" style={{ width: `${Math.max(12, Math.round(bar.px))}px` }} />
    </div>
  );
};

/** The part under the pointer: what a click would pick. */
const HoverReadout: React.FC<{ hover: Signal<string | null> }> = ({ hover }) => {
  const name = useSignal(hover);
  if (!name) return null;
  return (
    <p className={cn(PLATE, 'min-w-0 max-w-[12rem] truncate px-2 py-1 text-[11px] leading-4 text-[var(--d3-ink)]')} data-hud="hover">
      {name}
    </p>
  );
};

interface EngineMarksProps {
  reports: readonly EngineReport[];
  /** The report whose checks colour the parts now. */
  tinted: string | null;
  onReport: (id: string) => void;
  className?: string;
}

/**
 * One mark per engine report: its level as a shape, its name where there is room (always on the one that is
 * colouring the parts). A press opens the report and colours the parts its checks name.
 */
const EngineMarks: React.FC<EngineMarksProps> = ({ reports, tinted, onReport, className }) =>
  reports.length ? (
    <ul aria-label="Checks" className={cn('gap-1', className)}>
      {reports.map((r) => {
        const level = reportLevel(r);
        const on = tinted === r.id;
        return (
          <li key={r.id} className="shrink-0">
            <button
              type="button"
              aria-pressed={on}
              aria-label={`${r.label}: ${LEVEL_WORD[level]}`}
              title={`${r.label}: ${LEVEL_WORD[level]}. ${r.headline}`}
              onClick={() => onReport(r.id)}
              className={`${cn(
                'pointer-events-auto inline-flex h-7 min-w-7 items-center justify-center gap-1 border bg-[var(--d3-plate)] px-1.5 text-[11px] font-medium leading-4 text-[var(--d3-ink)]',
                RADIUS_CONTROL,
                DENSITY.coarseSquare,
                PRESS,
                on ? 'border-[var(--d3-ink)]' : 'border-[var(--d3-line)]'
              )} ${FOCUS_RING}`}
            >
              {React.createElement(LEVEL_ICON[level], { className: cn('size-3.5 shrink-0', LEVEL_INK[level]), 'aria-hidden': true })}
              <span aria-hidden className={on ? 'inline' : 'hidden [@container(min-width:34rem)]:inline'}>
                {r.label}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  ) : null;

/**
 * The same marks as a line under a narrow stage, where a column of them over the model would cover it: under a
 * finger each is a full touch target, and five of those do not fit over a phone's stage. With room they are in
 * the layer over the stage instead; only one of the two is ever shown.
 */
export const EngineDock: React.FC<Omit<EngineMarksProps, 'className'>> = (props) =>
  props.reports.length ? (
    <div className="d3-hud ds-fade-edge-x shrink-0 overflow-x-auto border-t border-[var(--ds-hairline)] p-1 [scrollbar-width:none] [@container(min-width:34rem)]:hidden [&::-webkit-scrollbar]:hidden" data-look="flat">
      <EngineMarks {...props} className="flex w-max" />
    </div>
  ) : null;

interface HudProps {
  look: ViewMode;
  /** The live 3D view is on the stage (not the flat drawing). */
  live: boolean;
  solved: SolvedDesign;
  version: number;
  reports: readonly EngineReport[];
  /** The report whose checks colour the parts now. */
  tinted: string | null;
  onReport: (id: string) => void;
  view: Signal<StageView | null>;
  hover: Signal<string | null>;
  /** One line on how to use the stage, shown in place of the part under the pointer. */
  hint?: string;
}

export const Hud: React.FC<HudProps> = ({ look, live, solved, version, reports, tinted, onReport, view, hover, hint }) => {
  const parts = solved.parts.length;
  return (
    <div className="d3-hud pointer-events-none absolute inset-0 flex flex-col justify-between gap-2 p-2.5" data-look={live ? look : 'flat'}>
      {/* The 3D view's focus ring (the box around this layer has the keyboard): inside the frame, where the stage's
          own edge would cut an outline off, over the picture, and in the layer's ink so it shows on any stage. */}
      <span aria-hidden className="absolute inset-0 hidden border-2 border-[var(--d3-ink)] group-focus-visible/stage:block" />
      {/* A new look or a new version plays the marks' arrival again. */}
      <React.Fragment key={`${live ? look : 'flat'}:${version}`}>
        <span aria-hidden className="d3-sweep" />
        {(['tl', 'tr', 'bl', 'br'] as const).map((at) => (
          <span key={at} aria-hidden className="d3-corner" data-at={at} />
        ))}
      </React.Fragment>

      <div className="flex min-w-0 items-start justify-between gap-1.5">
        <dl className={cn(PLATE, 'grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-2 px-2 py-1 text-[11px] leading-4 [@container(min-width:34rem)]:shrink-0')} data-hud="figures">
          <dt className={KEY}>Size</dt>
          <dd className={VALUE}>
            <Figure value={solved.size[0]} words={tidyNumber} /> × <Figure value={solved.size[1]} words={tidyNumber} /> × <Figure value={solved.size[2]} words={tidyNumber} /> mm
          </dd>
          <dt className={KEY}>Mass</dt>
          <dd className={VALUE}>
            about <Figure value={solved.mass} words={massWords} />
          </dd>
          <dt className={KEY}>Parts</dt>
          <dd className={VALUE}>
            <CountUp value={parts} />
            {solved.instanceCount !== parts && (
              <>
                , <CountUp value={solved.instanceCount} /> placed
              </>
            )}
          </dd>
          <dt className={KEY}>Version</dt>
          <dd className={VALUE}>{version}</dd>
        </dl>

        <EngineMarks reports={reports} tinted={tinted} onReport={onReport} className="ml-auto hidden min-w-0 flex-wrap justify-end [@container(min-width:34rem)]:flex" />
      </div>

      {live && (
        // Wraps upwards: on a narrow stage the hint and the part's name take the line above the view and the scale.
        <div className="relative flex min-w-0 flex-wrap-reverse items-end gap-1.5">
          <ViewReadout view={view} />
          <ScaleReadout view={view} />
          <div className="flex min-w-0 basis-full justify-center">
            {hint ? <p className={cn(PLATE, 'min-w-0 truncate px-2 py-1 text-[11px] leading-4 text-[var(--d3-ink)]')}>{hint}</p> : <HoverReadout hover={hover} />}
          </div>
        </div>
      )}
    </div>
  );
};
