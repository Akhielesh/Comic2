// The Panel sheet's pictures (VIS-1; docs/features/direct.md): one small framed drawing per tile — a shot, a camera
// angle, a light, a face, a pose. Procedural SVG in currentColor after LayoutGlyph: $0, no assets, right in light and
// dark themes, and never colour alone (every tile carries its word). Decorative: the tile's label names it.

import React from 'react';
import type { ShotType } from '../../../../shared/comic/doc';
import type { AngleId, FaceId, MoodId, PoseId } from '../../../../shared/comic/direct/vocab';

const VIEW = 48;

/** `size` in px; without one the picture fills its tile (72%, centred by the tile). */
const Frame: React.FC<{ children: React.ReactNode; size?: number; tilt?: number }> = ({ children, size, tilt = 0 }) => (
  <svg width={size ?? '72%'} height={size ?? '72%'} viewBox={`0 0 ${VIEW} ${VIEW}`} aria-hidden focusable="false" className="shrink-0" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <g transform={tilt ? `rotate(${tilt} 24 24)` : undefined}>
      <rect x={3} y={3} width={42} height={42} rx={5} strokeOpacity={0.35} strokeWidth={1.5} />
      {children}
    </g>
  </svg>
);

/** A person seen from the front: head at (cx, cy) of radius r, shoulders and a body of `body` × r below. */
const Person: React.FC<{ cx: number; cy: number; r: number; body?: number; filled?: boolean }> = ({ cx, cy, r, body = 3, filled }) => (
  <g>
    <circle cx={cx} cy={cy} r={r} fill={filled ? 'currentColor' : 'none'} />
    <path d={`M${cx - r * 1.6} ${cy + r * (1.2 + body)} V${cy + r * 2.4} Q${cx - r * 1.6} ${cy + r * 1.3} ${cx} ${cy + r * 1.3} Q${cx + r * 1.6} ${cy + r * 1.3} ${cx + r * 1.6} ${cy + r * 2.4} V${cy + r * (1.2 + body)}`} />
  </g>
);

export const ShotGlyph: React.FC<{ shot: ShotType | 'auto'; size?: number }> = ({ shot, size }) => {
  switch (shot) {
    case 'auto':
      return (
        <Frame size={size}>
          <path d="M16 30 L24 14 L32 30 M19 25 H29" />
        </Frame>
      );
    case 'establishing':
      return (
        <Frame size={size}>
          <path d="M5 34 H43 M9 34 V24 H17 V34 M30 34 V20 L35 16 L40 20 V34" strokeWidth={1.5} />
          <Person cx={23} cy={29} r={1.4} body={2} />
        </Frame>
      );
    case 'wide':
      return (
        <Frame size={size}>
          <path d="M5 36 H43" strokeWidth={1.5} />
          <Person cx={24} cy={24} r={2.4} body={4} />
        </Frame>
      );
    case 'full':
      return (
        <Frame size={size}>
          <circle cx={24} cy={11} r={4} />
          <path d="M24 15 V30 M17 21 L24 18 L31 21 M24 30 L19 41 M24 30 L29 41" />
        </Frame>
      );
    case 'medium':
      return <Frame size={size}><Person cx={24} cy={17} r={6} body={5} /></Frame>;
    case 'close_up':
      return (
        <Frame size={size}>
          <circle cx={24} cy={22} r={11} />
          <path d="M8 45 Q10 35 24 35 Q38 35 40 45" />
        </Frame>
      );
    case 'extreme_close_up':
      return (
        <Frame size={size}>
          <path d="M8 24 Q16 15 22 24 Q16 31 8 24 Z M26 24 Q32 15 40 24 Q32 31 26 24 Z" />
          <circle cx={15} cy={24} r={2.4} fill="currentColor" />
          <circle cx={33} cy={24} r={2.4} fill="currentColor" />
        </Frame>
      );
    case 'over_shoulder':
      return (
        <Frame size={size}>
          <Person cx={30} cy={19} r={4.5} body={4} />
          <path d="M4 45 V34 Q6 26 14 24 Q20 23 20 30 V45 Z" fill="currentColor" fillOpacity={0.35} />
        </Frame>
      );
    case 'insert':
      return (
        <Frame size={size}>
          <path d="M14 16 H32 V34 Q32 38 28 38 H18 Q14 38 14 34 Z M32 21 Q39 21 39 26 Q39 31 32 31" />
        </Frame>
      );
    case 'pov':
      return (
        <Frame size={size}>
          <Person cx={24} cy={15} r={4} body={3.4} />
          <path d="M6 45 Q9 36 15 38 L17 45 M42 45 Q39 36 33 38 L31 45" />
        </Frame>
      );
    default:
      return <Frame size={size}>{null}</Frame>;
  }
};

export const AngleGlyph: React.FC<{ angle: AngleId | 'auto'; size?: number }> = ({ angle, size }) => {
  // A small figure, and the camera (a box with a lens) where it looks from.
  const camera = (x: number, y: number, rot: number) => (
    <g transform={`translate(${x} ${y}) rotate(${rot})`}>
      <rect x={-5} y={-3.5} width={8} height={7} rx={1.5} fill="currentColor" fillOpacity={0.3} />
      <path d="M3 -2 L7 -4 V4 L3 2" />
    </g>
  );
  switch (angle) {
    case 'auto':
      return (
        <Frame size={size}>
          <path d="M16 30 L24 14 L32 30 M19 25 H29" />
        </Frame>
      );
    case 'eye':
      return <Frame size={size}><Person cx={33} cy={17} r={3.5} body={6} />{camera(13, 17, 0)}</Frame>;
    case 'low':
      return <Frame size={size}><Person cx={31} cy={13} r={3.5} body={6} />{camera(12, 38, -40)}</Frame>;
    case 'high':
      return <Frame size={size}><Person cx={31} cy={25} r={3.5} body={4} />{camera(12, 10, 35)}</Frame>;
    case 'bird':
      return (
        <Frame size={size}>
          <circle cx={24} cy={29} r={4} />
          <path d="M17 29 Q17 37 24 37 Q31 37 31 29" />
          {camera(24, 11, 90)}
        </Frame>
      );
    case 'worm':
      return <Frame size={size}><Person cx={26} cy={11} r={3} body={7} />{camera(13, 41, -65)}<path d="M5 43 H43" strokeWidth={1.5} /></Frame>;
    case 'tilt':
      return (
        <Frame size={size} tilt={-14}>
          <Person cx={24} cy={18} r={4.5} body={5} />
          <path d="M8 38 H40" strokeWidth={1.5} />
        </Frame>
      );
    default:
      return <Frame size={size}>{null}</Frame>;
  }
};

const rays = (cx: number, cy: number, r1: number, r2: number, n: number, from = 0, to = 360) =>
  Array.from({ length: n }, (_, i) => {
    const a = ((from + ((to - from) * i) / Math.max(1, to - from === 360 ? n : n - 1)) * Math.PI) / 180;
    return `M${(cx + Math.cos(a) * r1).toFixed(1)} ${(cy + Math.sin(a) * r1).toFixed(1)} L${(cx + Math.cos(a) * r2).toFixed(1)} ${(cy + Math.sin(a) * r2).toFixed(1)}`;
  }).join(' ');

const moon = 'M30 12 A11 11 0 1 0 36 32 A9 9 0 1 1 30 12 Z';

export const MoodGlyph: React.FC<{ mood: MoodId | 'auto'; size?: number }> = ({ mood, size }) => {
  switch (mood) {
    case 'auto':
      return (
        <Frame size={size}>
          <path d="M16 30 L24 14 L32 30 M19 25 H29" />
        </Frame>
      );
    case 'daylight':
      return <Frame size={size}><circle cx={24} cy={24} r={7} /><path d={rays(24, 24, 11, 16, 8)} /></Frame>;
    case 'golden':
      return <Frame size={size}><path d="M6 32 H42" /><path d="M15 32 A9 9 0 0 1 33 32" /><path d={rays(24, 32, 13, 17, 5, 200, 340)} /><path d="M10 38 H38" strokeOpacity={0.5} /></Frame>;
    case 'sunrise':
      return <Frame size={size}><path d="M6 34 H42" /><path d="M17 34 A7 7 0 0 1 31 34" /><path d="M24 22 V14 M20 18 L24 14 L28 18" /></Frame>;
    case 'blue_hour':
      return <Frame size={size}><path d="M6 32 H42 M10 38 H38" /><path d="M12 32 V26 H18 V32 M28 32 V22 H34 V32" strokeWidth={1.5} /><circle cx={36} cy={12} r={1.2} fill="currentColor" /></Frame>;
    case 'night':
      return <Frame size={size}><path d={moon} fill="currentColor" fillOpacity={0.25} /><circle cx={13} cy={14} r={1.3} fill="currentColor" /><circle cx={17} cy={34} r={1.1} fill="currentColor" /><circle cx={39} cy={38} r={1} fill="currentColor" /></Frame>;
    case 'moonlight':
      return <Frame size={size}><circle cx={24} cy={17} r={8} fill="currentColor" fillOpacity={0.25} /><path d="M10 40 L24 25 L38 40" strokeOpacity={0.6} /></Frame>;
    case 'lamplight':
      return <Frame size={size}><path d="M24 8 V14 M18 14 H30 L28 24 H20 Z M24 24 V40 M18 40 H30" /><path d={rays(24, 22, 10, 14, 5, 30, 150)} strokeOpacity={0.6} /></Frame>;
    case 'neon':
      return <Frame size={size}><rect x={9} y={14} width={30} height={18} rx={4} /><path d="M14 27 L18 19 L22 27 L26 19 L30 27 L34 19" /></Frame>;
    case 'storm':
      return <Frame size={size}><path d="M14 24 Q10 24 10 20 Q10 15 16 15 Q18 9 25 10 Q31 10 33 15 Q39 15 39 20 Q39 24 34 24 Z" /><path d="M25 26 L21 33 H27 L23 41" /></Frame>;
    case 'fog':
      return <Frame size={size}><path d="M9 16 H39 M12 23 H36 M9 30 H39 M14 37 H34" strokeOpacity={0.7} /></Frame>;
    case 'spooky':
      return <Frame size={size}><path d="M15 40 V22 Q15 12 24 12 Q33 12 33 22 V40 L29 36 L24 40 L19 36 Z" /><circle cx={20.5} cy={22} r={1.6} fill="currentColor" /><circle cx={27.5} cy={22} r={1.6} fill="currentColor" /></Frame>;
    case 'backlit':
      return <Frame size={size}><path d={rays(24, 22, 13, 19, 9)} strokeOpacity={0.6} /><Person cx={24} cy={18} r={4.5} body={5} filled /></Frame>;
    default:
      return <Frame size={size}>{null}</Frame>;
  }
};

/** One face: eyes, brows and a mouth on a round head. */
export const FaceGlyph: React.FC<{ face: FaceId | 'auto'; size?: number }> = ({ face, size }) => {
  const head = <circle cx={24} cy={24} r={16} />;
  const dots = (
    <>
      <circle cx={18} cy={21} r={1.8} fill="currentColor" />
      <circle cx={30} cy={21} r={1.8} fill="currentColor" />
    </>
  );
  const parts: Record<FaceId | 'auto', React.ReactNode> = {
    auto: <path d="M16 30 L24 14 L32 30 M19 25 H29" />,
    happy: <>{dots}<path d="M17 28 Q24 34 31 28" /></>,
    laughing: <><path d="M15 21 Q18 18 21 21 M27 21 Q30 18 33 21" /><path d="M16 27 H32 Q31 35 24 35 Q17 35 16 27 Z" fill="currentColor" fillOpacity={0.3} /></>,
    sad: <>{dots}<path d="M17 32 Q24 26 31 32" /></>,
    crying: <>{dots}<path d="M17 32 Q24 26 31 32" /><path d="M16 25 Q14 29 16 30 Q18 29 16 25 Z" fill="currentColor" /></>,
    angry: <>{dots}<path d="M14 16 L21 19 M34 16 L27 19 M18 31 H30" /></>,
    scared: <><circle cx={18} cy={21} r={3} /><circle cx={30} cy={21} r={3} /><path d="M14 15 Q18 12 21 14 M27 14 Q30 12 34 15" /><path d="M18 32 Q21 29 24 32 Q27 29 30 32" /></>,
    surprised: <><circle cx={18} cy={20} r={2.6} /><circle cx={30} cy={20} r={2.6} /><ellipse cx={24} cy={31} rx={3} ry={4} /></>,
    thinking: <><circle cx={20} cy={21} r={1.8} fill="currentColor" /><circle cx={32} cy={20} r={1.8} fill="currentColor" /><path d="M19 30 Q22 28 25 30 Q28 32 30 30" /></>,
    sleepy: <><path d="M15 22 Q18 24 21 22 M27 22 Q30 24 33 22" /><path d="M21 31 H27" /><path d="M34 8 H39 L34 13 H39" strokeWidth={1.5} /></>,
    shy: <>{dots}<path d="M20 29 Q24 31 28 29" /><path d="M12 26 L15 25 M33 25 L36 26" strokeOpacity={0.6} /></>,
    determined: <>{dots}<path d="M14 17 H21 M27 17 H34 M18 31 H30" /></>,
    cheeky: <><circle cx={18} cy={21} r={1.8} fill="currentColor" /><path d="M27 21 Q30 19 33 21" /><path d="M17 28 Q24 33 31 28" /><path d="M24 31 Q25 36 28 32" /></>
  };
  return (
    <Frame size={size}>
      {face === 'auto' ? null : head}
      {parts[face]}
    </Frame>
  );
};

/** A stick figure per pose: head (x, y) and its lines. */
const POSE_LINES: Record<PoseId, { head: [number, number]; d: string }> = {
  stand: { head: [24, 10], d: 'M24 14 V29 M24 18 L18 26 M24 18 L30 26 M24 29 L20 41 M24 29 L28 41' },
  walk: { head: [24, 10], d: 'M24 14 L23 29 M24 18 L18 24 M24 18 L30 25 M23 29 L17 40 M23 29 L30 40' },
  run: { head: [27, 10], d: 'M26 14 L22 28 M25 18 L17 20 M25 18 L33 24 M22 28 L13 33 M22 28 L30 40' },
  jump: { head: [24, 8], d: 'M24 12 V25 M24 16 L16 9 M24 16 L32 9 M24 25 L17 31 M24 25 L31 31' },
  sit: { head: [20, 12], d: 'M20 16 V29 M20 20 L27 26 M20 29 H31 V40 M14 29 H36' },
  kneel: { head: [22, 12], d: 'M22 16 V30 M22 20 L29 26 M22 30 H31 V40 M22 30 L21 40' },
  lie: { head: [10, 33], d: 'M14 34 H32 M20 34 L24 29 M32 34 L40 36 M32 34 L40 32 M6 39 H42' },
  wave: { head: [24, 11], d: 'M24 15 V30 M24 19 L31 12 L33 6 M24 19 L18 27 M24 30 L20 41 M24 30 L28 41' },
  point: { head: [20, 11], d: 'M20 15 V30 M20 19 L36 17 M20 19 L15 27 M20 30 L16 41 M20 30 L24 41' },
  reach: { head: [22, 12], d: 'M22 16 L24 30 M23 19 L33 9 M23 19 L32 13 M24 30 L19 41 M24 30 L29 41' },
  hug: { head: [17, 11], d: 'M17 15 V30 M17 19 L29 22 M17 30 L14 41 M17 30 L20 41 M31 11 A3.5 3.5 0 1 0 31 11.1 M31 15 V30 M31 30 L28 41 M31 30 L34 41' },
  carry: { head: [24, 9], d: 'M24 13 V28 M24 17 L18 21 L22 24 M24 17 L30 21 L26 24 M17 22 H31 V27 H17 Z M24 28 L20 40 M24 28 L28 40' },
  hide: { head: [30, 14], d: 'M30 18 V30 M30 21 L23 25 M30 30 L27 39 M30 30 L33 39 M8 22 H22 V40 H8 Z' },
  fall: { head: [14, 30], d: 'M18 28 L30 20 M24 24 L25 33 M24 24 L20 15 M30 20 L38 22 M30 20 L33 11' },
  fly: { head: [36, 18], d: 'M32 20 H14 M26 20 L32 12 M26 20 L30 27 M14 20 L7 16 M14 20 L7 24' },
  fight: { head: [22, 11], d: 'M22 15 L23 28 M22 19 L30 17 L32 21 M22 19 L28 23 M23 28 L16 40 M23 28 L31 40' }
};

export const PoseGlyph: React.FC<{ pose: PoseId | 'auto'; size?: number }> = ({ pose, size }) => {
  if (pose === 'auto') {
    return (
      <Frame size={size}>
        <path d="M16 30 L24 14 L32 30 M19 25 H29" />
      </Frame>
    );
  }
  const p = POSE_LINES[pose];
  return (
    <Frame size={size}>
      <circle cx={p.head[0]} cy={p.head[1]} r={3.5} />
      <path d={p.d} />
    </Frame>
  );
};
