import React, { useRef } from 'react';
import { Blocks, Component, FlipHorizontal2, MousePointer2, Play, RotateCcw, Ruler, Slice, Square, X } from 'lucide-react';
import type { DesignAxis } from '../../../../shared/design3d/spec';
import type { SolvedDesign } from '../../../../shared/design3d/solve';
import { cn } from '../../../../lib/utils';
import { Button, Collapse, LiveDot, Progress, Segmented, Slider, Switch } from '../../../ds';
import { FADE_IN, FOCUS_RING_FLUSH, PRESS, RADIUS_CONTROL, SEGMENTED_ACTIVE } from '../../studioDesign';
import { AXIS_WORDS, lengthWords, measureSpans, sectionWords, type StageBuild, type StageMeasure, type StageSection } from './uiModel';
import { SMALL_ACTION } from './uiRecipes';
import { useSignal, type Signal } from './uiStore';

// The instrument's tools: one is in hand at a time (Pick is the resting one), and the console under the stage
// holds what the tool in hand needs. What a tool did stays when another is picked up: a cut stays cut and a
// design stays pulled apart, with a dot on the tool that is still at work, so a cut-open design can be measured.

export type ToolId = 'pick' | 'measure' | 'section' | 'explode' | 'build';

const TOOLS: { id: ToolId; label: string; hint: string; icon: typeof Ruler }[] = [
  { id: 'pick', label: 'Pick', hint: 'Pick a part to read about it', icon: MousePointer2 },
  { id: 'measure', label: 'Measure', hint: 'Measure between two points (M)', icon: Ruler },
  { id: 'section', label: 'Section', hint: 'Cut the design open (X)', icon: Slice },
  { id: 'explode', label: 'Pull apart', hint: 'Pull the parts apart', icon: Component },
  { id: 'build', label: 'Assemble', hint: 'Watch the design go together part by part', icon: Blocks }
];

interface ToolRailProps {
  tool: ToolId;
  /** Tools whose work is still showing: a cut that is on, a design pulled apart. */
  working: ReadonlySet<ToolId>;
  build: Signal<StageBuild>;
  consoleId: string;
  onTool: (tool: ToolId) => void;
}

const WorkingDot: React.FC<{ on: boolean }> = ({ on }) =>
  on ? (
    <>
      <span aria-hidden className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-[var(--ds-ink)]" />
      <span className="sr-only">, on</span>
    </>
  ) : null;

/** The assembly tells its own dot: it is at work while it plays. */
const BuildDot: React.FC<{ build: Signal<StageBuild> }> = ({ build }) => <WorkingDot on={useSignal(build).playing} />;

export const ToolRail: React.FC<ToolRailProps> = ({ tool, working, build, consoleId, onTool }) => (
  <div
    role="toolbar"
    aria-label="Tools"
    // A row under the stage on a narrow card; a column beside it once there is room. No name breaks inside a word, whatever
    // the text around the card does with long ones.
    className="flex shrink-0 gap-0.5 border-t border-[var(--ds-hairline)] bg-[var(--ds-segment-track)] p-1 [overflow-wrap:normal] d3-rail"
  >
    {TOOLS.map((t) => {
      const on = tool === t.id;
      return (
        <button
          key={t.id}
          type="button"
          aria-pressed={on}
          aria-controls={t.id !== 'pick' && on ? consoleId : undefined}
          title={t.hint}
          // The tool in hand goes back to Pick when it is pressed again.
          onClick={() => onTool(on ? 'pick' : t.id)}
          // Each tool is as wide as its name needs, and shares what is left: five equal ones cut the two longest names
          // on a phone. On a narrow one "Pull apart" takes two lines, and where five names cannot stand the icons do. No
          // tool is narrower than a fingertip (44 px).
          className={`${cn(
            'relative flex min-h-11 flex-auto flex-col items-center justify-center gap-0.5 px-0.5 py-1 text-xs font-medium leading-4 transition-colors duration-[var(--ds-motion-fast)] ease-[var(--ds-ease)] motion-reduce:transition-none [@container(min-width:34rem)]:flex-none',
            RADIUS_CONTROL,
            PRESS,
            on ? SEGMENTED_ACTIVE : 'text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]'
          )} ${FOCUS_RING_FLUSH}`}
        >
          <t.icon className="size-4 shrink-0" aria-hidden />
          <span className="min-w-10 text-center [@container(max-width:15.9rem)]:sr-only">{t.label}</span>
          {t.id === 'build' ? <BuildDot build={build} /> : <WorkingDot on={working.has(t.id)} />}
        </button>
      );
    })}
  </div>
);

const CONSOLE_TEXT = 'text-[12px] leading-5 text-[var(--ds-ink)]';
const QUIET = 'text-[12px] leading-5 text-[var(--ds-muted)]';

const AXES: { value: DesignAxis; label: string; title: string }[] = [
  { value: 'x', label: 'X', title: 'Cut across the width' },
  { value: 'y', label: 'Y', title: 'Cut across the depth' },
  { value: 'z', label: 'Z', title: 'Cut across the height' }
];

const MeasureConsole: React.FC<{ measure: StageMeasure | null; onClear: () => void }> = ({ measure, onClear }) => {
  const spans = measure ? measureSpans(measure) : null;
  return (
    <>
      <p className={cn(QUIET, 'min-w-0 flex-1 basis-[12rem]')}>{measure ? 'Click two more points to measure again.' : 'Click two points on the model to measure between them.'}</p>
      {measure && spans && (
        <>
          <dl className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5 tabular-nums [overflow-wrap:anywhere]" aria-live="polite">
            <div className="flex items-baseline gap-1.5">
              <dt className={QUIET}>Distance</dt>
              <dd className="text-[13px] font-semibold leading-5 text-[var(--ds-ink)]">{lengthWords(measure.distance)}</dd>
            </div>
            {(['x', 'y', 'z'] as const).map((axis, i) => (
              <div key={axis} className="flex items-baseline gap-1">
                <dt className={QUIET} title={`Along the ${AXIS_WORDS[axis].across}`}>
                  {axis.toUpperCase()}
                </dt>
                <dd className={CONSOLE_TEXT}>{lengthWords(spans[i])}</dd>
              </div>
            ))}
          </dl>
          <Button size="sm" variant="ghost" className={SMALL_ACTION} onClick={onClear}>
            <X aria-hidden /> Clear
          </Button>
        </>
      )}
    </>
  );
};

interface SectionConsoleProps {
  solved: SolvedDesign;
  section: StageSection;
  on: boolean;
  onChange: (next: StageSection) => void;
  onToggle: (on: boolean) => void;
}

const SectionConsole: React.FC<SectionConsoleProps> = ({ solved, section, on, onChange, onToggle }) => (
  <>
    <label className={cn(CONSOLE_TEXT, 'flex shrink-0 items-center gap-2 font-medium')}>
      <Switch checked={on} onCheckedChange={onToggle} />
      Cut
    </label>
    <Segmented value={section.axis} onChange={(axis) => onChange({ ...section, axis })} options={AXES} label="Which way the cut goes" size="sm" disabled={!on} className="shrink-0" />
    <Slider
      value={section.at}
      min={0}
      max={1}
      step={0.01}
      disabled={!on}
      onValueChange={(at) => onChange({ ...section, at })}
      aria-label="Where the cut is"
      valueText={() => sectionWords(solved, section)}
      className="d3-slider flex-1 basis-[8rem]"
    />
    <p className={cn(on ? CONSOLE_TEXT : QUIET, 'w-[9.5rem] shrink-0 tabular-nums')}>{on ? sectionWords(solved, section) : 'The cut is off'}</p>
    <Button size="sm" variant="ghost" className={SMALL_ACTION} aria-pressed={Boolean(section.flip)} disabled={!on} onClick={() => onChange({ ...section, flip: !section.flip })} title="Show the other side of the cut">
      <FlipHorizontal2 aria-hidden /> Flip
    </Button>
  </>
);

const ExplodeConsole: React.FC<{ explode: number; onExplode: (v: number) => void }> = ({ explode, onExplode }) => (
  <>
    <label className={cn(CONSOLE_TEXT, 'flex min-w-0 flex-1 basis-[12rem] items-center gap-2 font-medium')}>
      <span className="shrink-0">Pull apart</span>
      <Slider value={explode} min={0} max={1} step={0.02} onValueChange={onExplode} valueText={(v) => `${Math.round(v * 100)} percent`} className="d3-slider flex-1" />
    </label>
    <p className={cn(CONSOLE_TEXT, 'w-10 shrink-0 text-right tabular-nums')}>{Math.round(explode * 100)}%</p>
    <Button size="sm" variant="ghost" className={SMALL_ACTION} disabled={explode === 0} onClick={() => onExplode(0)}>
      <RotateCcw aria-hidden /> Put back
    </Button>
  </>
);

interface BuildConsoleProps {
  solved: SolvedDesign;
  build: Signal<StageBuild>;
  onPlay: () => void;
  onStop: () => void;
}

const BuildConsole: React.FC<BuildConsoleProps> = ({ solved, build, onPlay, onStop }) => {
  const b = useSignal(build);
  const total = solved.parts.length;
  const name = b.part ? solved.parts.find((p) => p.part.id === b.part)?.part.name : undefined;
  const done = !b.playing && b.share >= 1;
  const percent = Math.round(b.share * 100);
  return (
    <>
      {b.playing ? (
        <Button size="sm" variant="secondary" className={SMALL_ACTION} onClick={onStop}>
          <Square aria-hidden /> Stop
        </Button>
      ) : (
        <Button size="sm" variant="secondary" className={SMALL_ACTION} onClick={onPlay}>
          <Play aria-hidden /> {done ? 'Play again' : 'Play'}
        </Button>
      )}
      <div className="min-w-0 flex-1 basis-[12rem]">
        <p className={cn(b.playing || done ? CONSOLE_TEXT : QUIET, 'flex min-w-0 items-center gap-1.5 [overflow-wrap:anywhere]')} aria-live="polite">
          {b.playing && <LiveDot className="shrink-0 text-[var(--ds-ink)]" />}
          {/* The part being placed keeps to one line, so nothing jumps while it plays. The explanation is read whole. */}
          <span className={cn('min-w-0', b.playing && 'truncate')}>
            {b.playing ? (name ? `Placing ${name}` : 'Starting') : done ? `All ${total} parts placed` : 'Puts the design together part by part, in the order it was designed.'}
          </span>
          {b.playing && <span className="ml-auto shrink-0 tabular-nums">{percent}%</span>}
        </p>
        {(b.playing || done) && <Progress value={percent} size="sm" label="Assembly" valueText={`${percent} percent`} className="mt-1" />}
      </div>
    </>
  );
};

interface ToolConsoleProps {
  id: string;
  tool: ToolId;
  solved: SolvedDesign;
  measure: StageMeasure | null;
  onClearMeasure: () => void;
  section: StageSection;
  sectionOn: boolean;
  onSection: (next: StageSection) => void;
  onSectionToggle: (on: boolean) => void;
  explode: number;
  onExplode: (v: number) => void;
  build: Signal<StageBuild>;
  onPlay: () => void;
  onStop: () => void;
}

/** The strip under the stage with what the tool in hand needs. Pick needs nothing, so the strip closes. */
export const ToolConsole: React.FC<ToolConsoleProps> = (p) => {
  // While the strip closes it still shows the tool that was put down, so it does not empty before it is gone.
  const last = useRef<ToolId>('pick');
  if (p.tool !== 'pick') last.current = p.tool;
  const shown = last.current;
  return (
    <Collapse open={p.tool !== 'pick'} id={p.id}>
      {/* Keyed by tool, so one tool's controls fade in rather than morph out of the last one's. */}
      <div key={shown} role="group" aria-label={TOOLS.find((t) => t.id === shown)?.label} className={cn('flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-[var(--ds-hairline)] bg-[var(--ds-surface)] px-2.5 py-2', FADE_IN)}>
        {shown === 'measure' && <MeasureConsole measure={p.measure} onClear={p.onClearMeasure} />}
        {shown === 'section' && <SectionConsole solved={p.solved} section={p.section} on={p.sectionOn} onChange={p.onSection} onToggle={p.onSectionToggle} />}
        {shown === 'explode' && <ExplodeConsole explode={p.explode} onExplode={p.onExplode} />}
        {shown === 'build' && <BuildConsole solved={p.solved} build={p.build} onPlay={p.onPlay} onStop={p.onStop} />}
      </div>
    </Collapse>
  );
};
