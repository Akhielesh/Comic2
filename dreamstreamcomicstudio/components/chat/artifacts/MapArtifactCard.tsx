import React, { useMemo, useState } from 'react';
import type { MapArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { artifactMap, PLACE_KIND_SINGLE, type ArtifactPlace } from '../map/artifactMap';
import { formatKm } from '../map/geo';
import { PinSwatch } from '../map/PinFace';
import { DENSITY, FOCUS_RING, RADIUS_CONTROL, TRANSITION, WRAP_TEXT } from '../studioDesign';
import { Surface, SurfaceBody, SurfaceTitle, useCompact } from './kit';
import { InlineMap } from './InlineMap';

const FEW = 6;

/**
 * Places on a map. In an answer: where it is, how far apart, and the map with the names on it. In full: the same with
 * every place in a list that points at its pin.
 */
export const MapArtifactCard: React.FC<{ data: MapArtifact }> = ({ data }) => {
  const compact = useCompact();
  const [open, setOpen] = useState<string | null>(null);
  const [look, setLook] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const map = useMemo(() => artifactMap(data), [data]);
  if (!map.places.length) return null;
  const { places, area, far } = map;
  const count = `${places.length} ${places.length === 1 ? 'place' : 'places'}`;
  const title = data.title || (places.length === 1 ? places[0].name : area || count);
  const facts = [places.length > 1 ? count : null, area && !title.includes(area) ? `in ${area}` : null].filter(Boolean).join(' ');
  const said = [facts, facts && far ? far.charAt(0).toLowerCase() + far.slice(1) : far].filter(Boolean).join(', ');
  const shown = all || places.length <= FEW + 1 ? places : places.slice(0, FEW);
  const row = (p: ArtifactPlace) => (
    <button
      type="button" aria-pressed={open === p.key} onClick={() => setOpen(open === p.key ? null : p.key)}
      onMouseEnter={() => setLook(p.key)} onMouseLeave={() => setLook(null)} onFocus={() => setLook(p.key)} onBlur={() => setLook(null)}
      className={cn('flex w-full min-w-0 items-start gap-2 px-1.5 py-1.5 text-start text-[13px] leading-5 text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, TRANSITION, DENSITY.coarse, FOCUS_RING, (open === p.key || look === p.key) && 'bg-[var(--ds-hover)]')}
    >
      <PinSwatch pin={{ kind: p.kind, n: p.n, colour: p.colour, hue: p.n ? null : undefined }} />
      <span className={WRAP_TEXT}>
        <span className="font-medium">{p.name}</span>
        <span className="tabular-nums text-[var(--ds-muted)]"> {[p.kind === 'other' ? null : PLACE_KIND_SINGLE[p.kind].toLowerCase(), p.before && p.before.km > 0.01 ? `${formatKm(p.before.km)} from the stop before` : null].filter(Boolean).join(', ')}</span>
        {p.where ?? p.said ? <span className="block text-[12px] leading-[1.125rem] text-[var(--ds-muted)]">{p.where ?? p.said}</span> : null}
      </span>
    </button>
  );

  return (
    <Surface header={<><SurfaceTitle>{title}</SurfaceTitle>{said ? <p className={cn('m-0 text-[13px] leading-5 tabular-nums text-[var(--ds-muted)]', WRAP_TEXT)}>{said}</p> : null}</>}>
      <SurfaceBody>
        <InlineMap data={data} height={compact ? 190 : 320} open={open} onOpen={setOpen} focused={look} onFocus={setLook} quiet />
        {compact ? null : (
          <>
            <ol className={"m-0 mt-2 grid list-none grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))] gap-x-4 p-0"}>{shown.map((p) => <li key={p.key} className="min-w-0">{row(p)}</li>)}</ol>
            {shown.length < places.length ? <button type="button" onClick={() => setAll(true)} className={cn('mt-1 px-1.5 text-[13px] font-medium leading-5 text-[var(--ds-muted)] hover:text-[var(--ds-ink)]', RADIUS_CONTROL, TRANSITION, DENSITY.coarse, FOCUS_RING)}>Show {places.length - shown.length} more</button> : null}
          </>
        )}
      </SurfaceBody>
    </Surface>
  );
};
