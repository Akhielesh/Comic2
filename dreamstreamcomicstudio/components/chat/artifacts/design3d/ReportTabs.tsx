import React, { useId, useState } from 'react';
import { ChevronRight, Crosshair, Palette } from 'lucide-react';
import { reportLevel, type EngineCheck, type EngineReport } from '../../../../shared/design3d/engines';
import { cn } from '../../../../lib/utils';
import { Button, Collapse, Tabs, TabsContent, TabsList, TabsTrigger } from '../../../ds';
import { FADE_IN, FOCUS_RING, HOVER_ROW, RADIUS_CONTROL, STATUS_INK, STATUS_SURFACE } from '../../studioDesign';
import { leadingChecks } from './uiModel';
import { LEVEL_STATE, LEVEL_WORD, LevelIcon } from './uiLevels';
import { SMALL_ACTION } from './uiRecipes';

// What the engines found: an overview with every engine's answer in one line, and one tab per engine with its
// figures, its checks and what it took as given. A report with a problem comes first. "Show it" on a check
// picks the parts it names, frames them and colours them by the check's verdict.

export const OVERVIEW = 'overview';

interface ReportTabsProps {
  /** Worst first. */
  reports: readonly EngineReport[];
  tab: string;
  onTab: (tab: string) => void;
  /** The report whose checks colour the parts now. */
  tinted: string | null;
  onTint: (report: string | null) => void;
  /** Pick, frame and colour the parts a check names. */
  onPoint: (report: EngineReport, check: EngineCheck) => void;
}

const LevelWord: React.FC<{ report: EngineReport }> = ({ report }) => {
  const level = reportLevel(report);
  return (
    <span className={cn('flex shrink-0 items-center gap-1 text-[11px] font-medium leading-4', STATUS_INK[LEVEL_STATE[level]])}>
      <LevelIcon level={level} className="size-3.5" />
      {LEVEL_WORD[level]}
    </span>
  );
};

const Assumptions: React.FC<{ lines: readonly string[] }> = ({ lines }) => {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <div className="min-w-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className={cn('flex min-h-7 items-center gap-1 text-[11px] leading-4 text-[var(--ds-muted)] hover:text-[var(--ds-ink)] coarse:min-h-11', RADIUS_CONTROL, FOCUS_RING)}
      >
        <ChevronRight className={cn('size-3.5 shrink-0 transition-transform duration-[var(--ds-motion-fast)] ease-[var(--ds-ease)] motion-reduce:transition-none', open && 'rotate-90')} aria-hidden />
        What this takes as given
      </button>
      <Collapse open={open} id={id}>
        <ul className="list-disc space-y-0.5 pb-1 pl-5 text-[11px] leading-4 text-[var(--ds-muted)]">
          {lines.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      </Collapse>
    </div>
  );
};

const Report: React.FC<{ report: EngineReport; tinted: boolean; onTint: (on: boolean) => void; onPoint: (check: EngineCheck) => void }> = ({ report, tinted, onTint, onPoint }) => {
  const names = report.checks.some((c) => c.parts?.length);
  return (
    <div className={cn('min-w-0 space-y-2.5', FADE_IN)}>
      <div className="flex min-w-0 items-start justify-between gap-2">
        <p className="min-w-0 text-[13px] leading-5 text-[var(--ds-ink)] [overflow-wrap:anywhere]">{report.headline}</p>
        <LevelWord report={report} />
      </div>
      {report.metrics.length > 0 && (
        <dl className={cn('grid grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))] gap-px overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-hairline)]', RADIUS_CONTROL)}>
          {report.metrics.map((m) => (
            <div key={m.label} className="min-w-0 bg-[var(--ds-surface)] px-2 py-1.5">
              <dt className="text-[11px] leading-4 text-[var(--ds-muted)]">{m.label}</dt>
              <dd className="text-[13px] font-medium leading-5 tabular-nums text-[var(--ds-ink)] [overflow-wrap:anywhere]">{m.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {report.checks.length > 0 && (
        <ul className="space-y-1.5">
          {leadingChecks(report.checks).map((c, i) => (
            <li key={i} className={cn('flex items-start gap-1.5 border px-2.5 py-1.5 text-[12px] leading-5', RADIUS_CONTROL, c.level === 'ok' ? 'border-[var(--ds-hairline-soft)]' : STATUS_SURFACE[LEVEL_STATE[c.level]])}>
              <LevelIcon level={c.level} className="mt-0.5" />
              <span className="min-w-0 flex-1 text-[var(--ds-ink)] [overflow-wrap:anywhere]">
                <span className="sr-only">{LEVEL_WORD[c.level]}: </span>
                {c.text}
              </span>
              {c.parts?.length ? (
                <Button size="sm" variant="ghost" className={cn(SMALL_ACTION, '-my-0.5 -mr-1.5 shrink-0')} onClick={() => onPoint(c)}>
                  <Crosshair aria-hidden /> Show it
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        {report.assumptions.length > 0 && <Assumptions lines={report.assumptions} />}
        {names && (
          <Button size="sm" variant="ghost" aria-pressed={tinted} className={cn(SMALL_ACTION, 'ml-auto')} onClick={() => onTint(!tinted)} title="Colour the parts this report's checks name by what the checks found">
            <Palette aria-hidden /> {tinted ? 'Stop colouring the parts' : 'Colour the parts'}
          </Button>
        )}
      </div>
    </div>
  );
};

export const ReportTabs: React.FC<ReportTabsProps> = ({ reports, tab, onTab, tinted, onTint, onPoint }) => {
  if (!reports.length) return null;
  const current = tab === OVERVIEW || reports.some((r) => r.id === tab) ? tab : OVERVIEW;
  return (
    <section aria-label="Checks" className="min-w-0">
      <Tabs value={current} onValueChange={onTab}>
        <TabsList label="Checks" size="sm" fullWidth>
          <TabsTrigger value={OVERVIEW}>Overview</TabsTrigger>
          {reports.map((r) => (
            <TabsTrigger key={r.id} value={r.id}>
              <LevelIcon level={reportLevel(r)} className="size-3.5" />
              {r.label}
              <span className="sr-only">: {LEVEL_WORD[reportLevel(r)]}</span>
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={OVERVIEW}>
          <ul className={cn('space-y-1', FADE_IN)}>
            {reports.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => onTab(r.id)} className={cn('flex min-h-11 w-full min-w-0 items-start gap-2 px-2 py-1.5 text-left motion-reduce:transition-none', HOVER_ROW, FOCUS_RING)}>
                  <LevelIcon level={reportLevel(r)} className="mt-0.5" />
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-baseline justify-between gap-2">
                      <span className="min-w-0 truncate text-[12px] font-semibold leading-5 text-[var(--ds-ink)]">{r.label}</span>
                      <span className={cn('shrink-0 text-[11px] font-medium leading-4', STATUS_INK[LEVEL_STATE[reportLevel(r)]])}>{LEVEL_WORD[reportLevel(r)]}</span>
                    </span>
                    <span className="block text-[12px] leading-5 text-[var(--ds-muted)] [overflow-wrap:anywhere]">{r.headline}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </TabsContent>
        {reports.map((r) => (
          <TabsContent key={r.id} value={r.id}>
            <Report report={r} tinted={tinted === r.id} onTint={(on) => onTint(on ? r.id : null)} onPoint={(check) => onPoint(r, check)} />
          </TabsContent>
        ))}
      </Tabs>
    </section>
  );
};
