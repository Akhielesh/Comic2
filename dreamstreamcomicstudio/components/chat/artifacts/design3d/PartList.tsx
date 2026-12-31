import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Diff, Eye, EyeOff } from 'lucide-react';
import { partColor } from '../../../../shared/design3d/spec';
import { massWords, type SolvedDesign, type SolvedPart } from '../../../../shared/design3d/solve';
import type { CheckLevel } from '../../../../shared/design3d/engines';
import { cn } from '../../../../lib/utils';
import { IconButton } from '../../../ds';
import { FOCUS_RING, HOVER_ROW, OVERLINE } from '../../studioDesign';
import { assembliesOf, massOfAll, massShare, nameWithin, orderedParts, shareWords, worseLevel, type Assembly, type PartOrder } from './uiModel';
import { LEVEL_WORD, LevelIcon } from './uiLevels';

// The part list: every part with how many copies there are and what they weigh together, and under each row a
// quiet bar for its share of the design's mass. As designed it keeps the design's groups, each with its own
// total, and a component (a wheel, a battery pack) is one row that opens onto its own parts; by mass or by name it
// is one list of parts. A part the filters leave out stays in its place, dimmed.

interface PartListProps {
  solved: SolvedDesign;
  order: PartOrder;
  selected: string | null;
  /** Parts not drawn at all (hidden by hand, or outside what is isolated). */
  hidden: ReadonlySet<string>;
  /** Parts the filters leave out. */
  ghost: ReadonlySet<string>;
  /** The worst level a check gave each part it names. */
  levels: ReadonlyMap<string, CheckLevel>;
  changed: ReadonlySet<string>;
  onSelect: (id: string | null) => void;
  /** Hide these parts, or show them again when every one of them is hidden. */
  onToggleHidden: (ids: readonly string[]) => void;
  /** A search or a filter is on: the components that hold what it found are open. */
  finding: boolean;
}

/** A row of the list: a part, or a component with all its parts. */
type Row = { key: string; parts: SolvedPart[]; whole?: Assembly };

/** Consecutive parts of one component make one row. A component with a single part is just that part. */
const rowsOf = (parts: readonly SolvedPart[], whole: ReadonlyMap<string, Assembly>, together: boolean): Row[] => {
  const out: Row[] = [];
  const open = new Map<string, Row>();
  for (const sp of parts) {
    const of = together && sp.part.of ? whole.get(sp.part.of) : undefined;
    const row = of && of.parts.length > 1 ? open.get(of.id) : undefined;
    if (row) row.parts.push(sp);
    else {
      const made: Row = { key: of && of.parts.length > 1 ? `whole:${of.id}` : sp.part.id, parts: [sp], ...(of && of.parts.length > 1 ? { whole: of } : {}) };
      if (made.whole) open.set(made.whole.id, made);
      out.push(made);
    }
  }
  return out;
};

const ROW = 'relative flex min-h-8 min-w-0 flex-1 items-center overflow-hidden px-2 py-1 text-left text-[12px] motion-reduce:transition-none coarse:min-h-11';

const Marks: React.FC<{ changed: boolean; level?: CheckLevel }> = ({ changed, level }) => (
  <>
    {changed && (
      <span className="inline-flex shrink-0 text-[var(--ds-muted)]" title="Changed in this version">
        <Diff className="size-3.5" aria-hidden />
      </span>
    )}
    {level && level !== 'ok' && (
      <span className="inline-flex shrink-0" title={LEVEL_WORD[level]}>
        <LevelIcon level={level} className="size-3.5" />
      </span>
    )}
  </>
);

const ShareBar: React.FC<{ share: number }> = ({ share }) => <span aria-hidden className="absolute bottom-0 left-2 h-0.5 rounded-full d3-bar" style={{ width: `calc((100% - 1rem) * ${share.toFixed(4)})` }} />;

/** A row that is hidden or filtered out goes quiet and stays readable: it can still be picked, so its words are never faded. */
const nameInk = (quiet: boolean): string => (quiet ? 'text-[var(--ds-muted)]' : 'text-[var(--ds-ink)]');

export const PartList: React.FC<PartListProps> = ({ solved, order, selected, hidden, ghost, levels, changed, onSelect, onToggleHidden, finding }) => {
  const whole = useMemo(() => assembliesOf(solved), [solved]);
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  // A part picked in the model is shown in the list too: the component it belongs to opens. It can be closed again.
  const within = selected ? solved.parts.find((p) => p.part.id === selected)?.part.of : undefined;
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (selected === last.current) return;
    last.current = selected;
    if (within) setOpened((cur) => (cur.has(within) ? cur : new Set([...cur, within])));
  }, [selected, within]);
  const flip = (id: string) =>
    setOpened((cur) => {
      const next = new Set(cur);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const partRow = (sp: SolvedPart, inside?: Assembly) => {
    const id = sp.part.id;
    const off = hidden.has(id);
    const out = ghost.has(id);
    const count = sp.instances.length;
    const level = levels.get(id);
    const share = massShare(solved, sp);
    // Said in one piece: the row's figures sit side by side with no words between them, so the row is
    // read from this sentence (it starts with the name on screen) and the figures are for the eye.
    const name = nameWithin(sp, inside);
    const spoken = [
      name,
      count > 1 ? `${count} of them` : null,
      massWords(massOfAll(sp)),
      `${shareWords(share)} of the mass`,
      changed.has(id) ? 'changed in this version' : null,
      level && level !== 'ok' ? `a check says: ${LEVEL_WORD[level].toLowerCase()}` : null,
      off ? 'hidden' : null
    ]
      .filter(Boolean)
      .join(', ');
    return (
      <li key={id} className="flex min-w-0 items-center gap-1" data-part={id} data-ghost={out || undefined}>
        <button
          type="button"
          onClick={() => onSelect(id === selected ? null : id)}
          aria-pressed={id === selected}
          title={`${shareWords(share)} of the design's mass`}
          className={cn(ROW, HOVER_ROW, FOCUS_RING, id === selected && 'bg-[var(--ds-well-strong)]')}
        >
          <span aria-hidden className="flex min-w-0 flex-1 items-center gap-2">
            <span className={cn('size-2.5 shrink-0 rounded-full border border-[var(--ds-hairline)]', (out || off) && 'opacity-30')} style={{ background: partColor(sp.part) }} />
            <span className={cn('min-w-0 flex-1 truncate', nameInk(out || off))}>{name}</span>
            <Marks changed={changed.has(id)} level={level} />
            {count > 1 && <span className="shrink-0 tabular-nums text-[var(--ds-muted)]">× {count}</span>}
            <span className="w-14 shrink-0 text-right tabular-nums text-[var(--ds-muted)]">{massWords(massOfAll(sp))}</span>
          </span>
          <span className="sr-only">{spoken}</span>
          <ShareBar share={share} />
        </button>
        <IconButton label={off ? `Show ${sp.part.name}` : `Hide ${sp.part.name}`} size="sm" aria-pressed={off} onClick={() => onToggleHidden([id])}>
          {off ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </IconButton>
      </li>
    );
  };

  const wholeRow = ({ parts, whole: a }: Row & { whole: Assembly }) => {
    const ids = parts.map((p) => p.part.id);
    const out = ids.every((id) => ghost.has(id));
    const off = ids.every((id) => hidden.has(id));
    const open = opened.has(a.id) || (finding && !out);
    const mass = parts.reduce((sum, p) => sum + massOfAll(p), 0);
    const share = solved.mass > 0 ? Math.min(1, mass / solved.mass) : 0;
    const level = ids.reduce<CheckLevel>((worst, id) => worseLevel(worst, levels.get(id) ?? 'ok'), 'ok');
    const isNew = ids.some((id) => changed.has(id));
    const spoken = [
      a.name,
      `${parts.length} parts`,
      massWords(mass),
      `${shareWords(share)} of the mass`,
      isNew ? 'changed in this version' : null,
      level !== 'ok' ? `a check says: ${LEVEL_WORD[level].toLowerCase()}` : null,
      off ? 'hidden' : null
    ]
      .filter(Boolean)
      .join(', ');
    return (
      <li key={`whole:${a.id}`} data-component={a.id} data-ghost={out || undefined}>
        <div className="flex min-w-0 items-center gap-1">
          <button type="button" onClick={() => flip(a.id)} aria-expanded={open} title={`${shareWords(share)} of the design's mass`} className={cn(ROW, HOVER_ROW, FOCUS_RING)}>
            <span aria-hidden className="flex min-w-0 flex-1 items-center gap-2">
              <ChevronRight className={cn('-mx-0.5 size-3.5 shrink-0 text-[var(--ds-muted)] transition-transform motion-reduce:transition-none', open && 'rotate-90')} />
              <span className={cn('min-w-0 flex-1 truncate', out || off ? nameInk(true) : cn('font-medium', nameInk(false)))}>{a.name}</span>
              <Marks changed={isNew} level={level} />
              <span className="shrink-0 tabular-nums text-[var(--ds-muted)]">{parts.length} parts</span>
              <span className="w-14 shrink-0 text-right tabular-nums text-[var(--ds-muted)]">{massWords(mass)}</span>
            </span>
            <span className="sr-only">{spoken}</span>
            <ShareBar share={share} />
          </button>
          <IconButton label={off ? `Show ${a.name}` : `Hide ${a.name}`} size="sm" aria-pressed={off} onClick={() => onToggleHidden(ids)}>
            {off ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </IconButton>
        </div>
        {open && (
          <ul aria-label={`Parts of ${a.name}`} className="ml-3 border-l border-[var(--ds-hairline)] pl-1">
            {parts.map((sp) => partRow(sp, a))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <div className="min-w-0">
      {orderedParts(solved, order).map((section) => {
        const rows = rowsOf(section.parts, whole, order === 'design');
        return (
          <div key={section.name ?? 'all'} className="mb-2 d3-last-flush">
            {/* A component that is a group of its own is its own heading. */}
            {section.name && !(rows.length === 1 && rows[0].whole?.name === section.name) && (
              <div className="mb-1 flex min-w-0 items-baseline justify-between gap-2">
                <h4 className={cn(OVERLINE, 'min-w-0 truncate')}>{section.name}</h4>
                <span className="shrink-0 text-[11px] leading-4 tabular-nums text-[var(--ds-muted)]">
                  {section.parts.length} {section.parts.length === 1 ? 'part' : 'parts'}, {massWords(section.mass)}
                </span>
              </div>
            )}
            {/* The rows arrive one after another, and again when the order changes. */}
            <ul className="ds-stagger">{rows.map((row) => (row.whole ? wholeRow({ ...row, whole: row.whole }) : partRow(row.parts[0])))}</ul>
          </div>
        );
      })}
    </div>
  );
};
