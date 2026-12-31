import React, { useCallback, useState } from 'react';
import type { PackingListArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Checkbox } from '../../ds/Checkbox';
import { Progress } from '../../ds/Progress';
import { TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_FIGURE } from '../studioDesign';
import { Expandable, GlanceColumns, GlanceGrid, GlanceMeta, Surface, SurfaceBody, SurfaceTitle, useCompact, type GlanceFact } from './kit';

// A packing list to tick off.
//  - compact: how much is left and what comes next, in a sentence, then every group with its share packed. Pointing at
//    a group says what is still missing from it.
//  - detailed: every thing with a checkbox, in two columns where there is room, and the tips.
// The ticks stay in this browser: localStorage `ds.packing.v1`, a map from the list's id to its ticked "group:item" keys.

const STORAGE_KEY = 'ds.packing.v1';

/** "passport, visa and 2 more" */
const few = (items: readonly string[], max: number): string =>
  items.length > max + 1 ? `${items.slice(0, max).join(', ')} and ${items.length - max} more` : items.join(', ');

const loadChecked = (artifactId: string): Set<string> => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const map = JSON.parse(raw) as Record<string, unknown>;
    const entry = map?.[artifactId];
    if (Array.isArray(entry)) return new Set(entry.filter((v): v is string => typeof v === 'string'));
    return new Set();
  } catch {
    return new Set();
  }
};

const saveChecked = (artifactId: string, checked: Set<string>) => {
  try {
    let map: Record<string, unknown> = {};
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) map = parsed;
    }
    map[artifactId] = Array.from(checked);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Storage unavailable (private mode, SSR) — progress just won't persist.
  }
};

export const PackingListCard: React.FC<{ data: PackingListArtifact }> = ({ data }) => {
  const compact = useCompact();
  const [checked, setChecked] = useState<Set<string>>(() => loadChecked(data.id));

  const toggle = useCallback(
    (key: string) => {
      setChecked((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        saveChecked(data.id, next);
        return next;
      });
    },
    [data.id]
  );

  // Keys use ORIGINAL group indices so persisted state survives partial data.
  const groups = data.groups ?? [];
  const renderable = groups
    .map((g, gi) => ({ group: g, gi }))
    .filter(({ group }) => (group?.items?.length ?? 0) > 0);
  if (!renderable.length) return null;

  const all = renderable.map(({ group, gi }) => {
    const items = group.items.map((item, ii) => ({ item, key: `${gi}:${ii}`, packed: checked.has(`${gi}:${ii}`) }));
    return { gi, name: group.name || 'Other things', items, left: items.filter((i) => !i.packed).map((i) => i.item) };
  });
  // Count the list's own things, never the stored ticks: a list that changed may have left some behind.
  const total = all.reduce((n, g) => n + g.items.length, 0);
  const left = all.flatMap((g) => g.left);
  const done = total - left.length;
  const say = !left.length
    ? 'Everything is packed.'
    : `${done === 0 ? `${total} things` : `${left.length} of ${total} still`} to pack. Next: ${left.slice(0, 2).join(', ')}.`;

  if (compact) {
    const facts = all.map<GlanceFact>((g) => ({
      id: g.gi,
      label: g.name,
      value: g.left.length ? `${g.items.length - g.left.length} of ${g.items.length}` : 'All packed',
      share: (g.items.length - g.left.length) / g.items.length,
      detail: `${g.left.length ? 'Still to pack' : 'Packed'}: ${few(g.left.length ? g.left : g.items.map((i) => i.item), 3)}`
    }));
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <SurfaceTitle>{data.title}</SurfaceTitle>
            <GlanceMeta items={[data.destination, data.context]} />
          </div>
          <GlanceGrid say={say} facts={facts} className="mt-1" />
        </SurfaceBody>
      </Surface>
    );
  }

  return (
    <Surface
      header={
        <>
          <SurfaceTitle>{data.title}</SurfaceTitle>
          <GlanceMeta items={[data.destination, data.context]} />
        </>
      }
      right={
        <p className="m-0">
          <span className={WIDGET_FIGURE}>{done}</span> <span className={WIDGET_CAPTION}>of {total} packed</span>
        </p>
      }
    >
      <SurfaceBody>
        <Progress size="sm" value={done} max={total} label="Packed" valueText={`${done} of ${total}`} className="mb-4 mt-1" />
        <GlanceColumns>
          {all.map((g) => (
            <section key={g.gi}>
              <h4 className={cn('m-0 mb-1.5 flex items-baseline justify-between gap-2 font-semibold', WIDGET_BODY)}>
                {g.name}
                <span className={cn('font-normal', WIDGET_CAPTION)}>{g.left.length ? `${g.left.length} left` : 'Packed'}</span>
              </h4>
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0 coarse:gap-0">
                {g.items.map(({ item, key, packed }) => (
                  <li key={key} className="flex">
                    <Checkbox
                      checked={packed}
                      onCheckedChange={() => toggle(key)}
                      label={<span className={cn(TRANSITION, packed && 'text-[var(--ds-muted)] line-through decoration-[color:var(--ds-faint)]')}>{item}</span>}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </GlanceColumns>
      </SurfaceBody>
      {(data.tips?.length ?? 0) > 0 && (
        <Expandable moreLabel="Packing tips" lessLabel="Packing tips">
          <ul className={cn('m-0 flex list-disc flex-col gap-1.5 pb-3 pl-7 pr-3 marker:text-[var(--ds-muted)]', WIDGET_BODY)}>
            {data.tips!.map((tip, i) => <li key={i}>{tip}</li>)}
          </ul>
        </Expandable>
      )}
    </Surface>
  );
};
