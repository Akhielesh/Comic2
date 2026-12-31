import React from 'react';
import { Check } from 'lucide-react';
import { PIN_ICONS, markColour, onMark, type MapPin } from './pins';
import type { LabelSide } from './layout';

// How a place looks on the map and in a legend. Every face is drawn around the point it marks (0, 0), so the pin, its
// name and the cluster that replaces it all point at the same spot. The shapes are in map.css.

const mark = (pin: Pick<MapPin, 'hue' | 'colour' | 'kind'>): React.CSSProperties => ({ '--mark': markColour(pin), '--on-mark': onMark(pin) }) as React.CSSProperties;

export interface PinFaceProps {
  pin: MapPin;
  /** Looked at, from here or from a list. */
  active?: boolean;
  /** The one whose details are open. */
  open?: boolean;
  /** Where its name is written; none when there is no room. */
  side?: LabelSide;
}

const Name: React.FC<{ side: LabelSide; strong?: boolean; children: React.ReactNode }> = ({ side, strong, children }) => (
  <span className="ds-pin-name" data-side={side} data-strong={strong || undefined}>{children}</span>
);

export const PinFace: React.FC<PinFaceProps> = ({ pin, active, open, side }) => {
  const Icon = PIN_ICONS[pin.kind];
  const on = active || open || undefined;
  // Looked at, a name is always written: beside the pin where there is room, above it where there is not.
  const at = side ?? (active ? 'top' : undefined);
  if (pin.look === 'dot') {
    return (
      <span className="ds-pin-dot" data-on={on} style={mark(pin)} aria-hidden="true">
        {at && <Name side={at} strong={active}>{pin.name}</Name>}
      </span>
    );
  }
  return (
    <span className="ds-pin" data-look={pin.n ? 'order' : pin.look === 'outline' ? 'outline' : undefined} data-on={on} style={mark(pin)} aria-hidden="true">
      <span className="ds-pin-tail" />
      <span className="ds-pin-disc">{pin.n ? <b data-long={pin.n.length > 2 || undefined}>{pin.n}</b> : <Icon strokeWidth={2.2} />}</span>
      {pin.picked && <span className="ds-pin-check"><Check strokeWidth={3.5} /></span>}
      {at && <Name side={at} strong={active}>{pin.name}</Name>}
    </span>
  );
};

/** How many of each kind, in the order the pins came. */
const kindsOf = (pins: readonly MapPin[]): { pin: MapPin; count: number }[] => {
  const out = new Map<string, { pin: MapPin; count: number }>();
  for (const pin of pins) {
    const known = out.get(pin.kind);
    if (known) known.count += 1;
    else out.set(pin.kind, { pin, count: 1 });
  }
  return [...out.values()];
};

/**
 * A town from far away: its name, how long the stay is, and what the board has in it. `less`: where there is no room for
 * all of it, 1 leaves out what is in it and 2 the stay as well. Looked at, it says everything.
 */
export const TownFace: React.FC<{ pin: MapPin; pins: readonly MapPin[]; active?: boolean; side?: LabelSide; less?: number }> = ({ pin, pins, active, side, less = 0 }) => {
  const Icon = pin.kind === 'home' ? PIN_ICONS.home : null;
  return (
    <span className="ds-town" data-on={active || undefined} aria-hidden="true">
      <span className="ds-town-dot" />
      {side || active ? (
        <span className="ds-town-tag" data-side={side ?? 'top'}>
          {Icon && <Icon strokeWidth={2.2} />}
          <b>{pin.name}</b>
          {pin.note && (active || less < 2) && <span>{pin.note}</span>}
          {pins.length > 0 && (active || less < 1) && (
            <i>
              {kindsOf(pins).map(({ pin: p, count }) => {
                const Kind = PIN_ICONS[p.kind];
                return <em key={p.kind} style={mark({ kind: p.kind })}><Kind strokeWidth={2.4} />{count}</em>;
              })}
            </i>
          )}
        </span>
      ) : null}
    </span>
  );
};

const RING = 15;
const ROUND = 2 * Math.PI * RING;

/** "2-4" for stops that follow each other, "2, 5" for those that do not: a count would read as a stop's number. */
export const stopsText = (pins: readonly Pick<MapPin, 'n'>[]): string | null => {
  if (!pins.length || pins.some((p) => !p.n)) return null;
  const n = [...new Set(pins.map((p) => Number(p.n)))].sort((a, b) => a - b);
  if (n.length < pins.length) return null;
  return n[n.length - 1] - n[0] === n.length - 1 ? `${n[0]}-${n[n.length - 1]}` : n.slice(0, 3).join(', ');
};

/** What a group is called where there is room for a name: its first place, and how many more. */
export const groupName = (pins: readonly Pick<MapPin, 'name'>[]): string => {
  const both = `${pins[0].name}, ${pins[1]?.name}`;
  return pins.length === 2 && both.length < 30 ? both : `${pins[0].name} +${pins.length - 1}`;
};

/** Several places too close together to tell apart: how many, and in the ring what they are. */
export const GroupFace: React.FC<{ pins: readonly MapPin[]; active?: boolean; side?: LabelSide }> = ({ pins, active, side }) => {
  const parts = new Map<string, number>();
  for (const p of pins) parts.set(markColour(p), (parts.get(markColour(p)) ?? 0) + 1);
  const stops = stopsText(pins);
  let from = 0;
  const gap = parts.size > 1 ? 2 : 0;
  return (
    <span className="ds-group" data-on={active || undefined} aria-hidden="true">
      <svg viewBox="-18 -18 36 36">
        {[...parts].map(([colour, count]) => {
          const long = (count / pins.length) * ROUND;
          const start = from;
          from += long;
          return <circle key={colour} r={RING} fill="none" strokeWidth={3} style={{ stroke: colour }} strokeDasharray={`${Math.max(1, long - gap)} ${ROUND}`} strokeDashoffset={-start} transform="rotate(-90)" />;
        })}
      </svg>
      <b data-long={!!stops || undefined}>{stops ?? pins.length}</b>
      {side && <Name side={side}>{groupName(pins)}</Name>}
    </span>
  );
};

/** The same mark, small, for a legend or a list row. */
export const PinSwatch: React.FC<{ pin: Pick<MapPin, 'kind' | 'hue' | 'colour' | 'n' | 'look'>; className?: string }> = ({ pin, className }) => {
  const Icon = PIN_ICONS[pin.kind];
  return (
    <span className={`ds-swatch${className ? ` ${className}` : ''}`} data-look={pin.n ? 'order' : pin.look === 'outline' ? 'outline' : undefined} style={mark(pin)} aria-hidden="true">
      {pin.n ? <b data-long={pin.n.length > 2 || undefined}>{pin.n}</b> : <Icon strokeWidth={2.2} />}
    </span>
  );
};
