// Stream Studio icon set. Stroke-based, 24×24, currentColor.
import React, { createElement as h } from 'react';

const P = (d: string, extra?: Record<string, unknown>) => h('path', { d, ...(extra || {}) });

const ICONS: Record<string, React.ReactElement[]> = {
  // nav
  apps: [P('M5 5h.01M12 5h.01M19 5h.01M5 12h.01M12 12h.01M19 12h.01M5 19h.01M12 19h.01M19 19h.01', { strokeWidth: 3 })],
  grid: [P('M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z')],
  broadcast: [P('M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2'), P('M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4'), h('circle', { cx: 12, cy: 12, r: 2, fill: 'currentColor', stroke: 'none' })],
  sliders: [P('M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6')],
  chart: [P('M3 3v18h18'), P('M7 14l3-4 4 3 5-7')],
  film: [P('M3 4h18v16H3zM7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4')],
  // transport / av
  mic: [P('M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z'), P('M5 11a7 7 0 0 0 14 0M12 18v3')],
  micOff: [P('M9 9v2a3 3 0 0 0 5.1 2.1M15 9.3V5a3 3 0 0 0-5.9-.7'), P('M5 11a7 7 0 0 0 10.7 6M19 11a7 7 0 0 1-.6 2.8M12 18v3'), P('M3 3l18 18')],
  video: [P('M2 6.5A1.5 1.5 0 0 1 3.5 5h11A1.5 1.5 0 0 1 16 6.5v11A1.5 1.5 0 0 1 14.5 19h-11A1.5 1.5 0 0 1 2 17.5z'), P('M16 9.5l6-3.5v12l-6-3.5')],
  videoOff: [P('M16 16v1.5A1.5 1.5 0 0 1 14.5 19h-11A1.5 1.5 0 0 1 2 17.5v-11A1.5 1.5 0 0 1 3.5 5H10'), P('M16 9.5l6-3.5v12l-2-1.2'), P('M3 3l18 18')],
  screen: [P('M2 4h20v12H2zM8 20h8M12 16v4')],
  record: [h('circle', { cx: 12, cy: 12, r: 6, fill: 'currentColor', stroke: 'none' })],
  stop: [h('rect', { x: 7, y: 7, width: 10, height: 10, rx: 2, fill: 'currentColor', stroke: 'none' })],
  pause: [P('M8 5v14M16 5v14')],
  play: [P('M7 4l13 8-13 8z', { fill: 'currentColor', stroke: 'none' })],
  // studio panels
  layers: [P('M12 2l9 5-9 5-9-5z'), P('M3 12l9 5 9-5M3 17l9 5 9-5')],
  users: [P('M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2'), h('circle', { cx: 9, cy: 7, r: 4 }), P('M22 21v-2a4 4 0 0 0-3-3.9M16 3.1A4 4 0 0 1 16 11')],
  user: [P('M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2'), h('circle', { cx: 12, cy: 7, r: 4 })],
  userPlus: [P('M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2'), h('circle', { cx: 9, cy: 7, r: 4 }), P('M19 8v6M22 11h-6')],
  qr: [P('M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3z'), P('M6 6h1v1H6zM17 6h1v1h-1zM6 17h1v1H6z'), P('M14 14h3v3h-3zM20 14v1M14 20h1M18 18h3v3h-3')],
  chat: [P('M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.8-.8L3 21l1.9-5.2A8.4 8.4 0 0 1 4 11.5a8.5 8.5 0 0 1 17 0z')],
  activity: [P('M22 12h-4l-3 9L9 3l-3 9H2')],
  signal: [P('M2 20h.01M7 20v-4M12 20v-8M17 20v-12M22 20V4')],
  gear: [h('circle', { cx: 12, cy: 12, r: 3 }), P('M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 0 1-4 0v-.1A1.6 1.6 0 0 0 7 19.4a1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0-1.1-2.7H1a2 2 0 0 1 0-4h.1A1.6 1.6 0 0 0 2.6 7a1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H7a1.6 1.6 0 0 0 1-1.5V1a2 2 0 0 1 4 0v.1A1.6 1.6 0 0 0 17 2.6a1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V7a1.6 1.6 0 0 0 1.5 1H23a2 2 0 0 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z')],
  sparkles: [P('M12 3l1.9 4.6L18.5 9.5 13.9 11.4 12 16l-1.9-4.6L5.5 9.5l4.6-1.9z'), P('M19 14l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z')],
  image: [h('rect', { x: 3, y: 3, width: 18, height: 18, rx: 2 }), h('circle', { cx: 8.5, cy: 8.5, r: 1.5 }), P('M21 15l-5-5L5 21')],
  // the Library and Models, drawn as in the other studios' lists (components/nav/placeIcons.ts)
  books: [h('rect', { x: 3, y: 3, width: 8, height: 18, rx: 1 }), P('M7 3v18M20.4 18.9c.2.5-.1 1.1-.6 1.3l-1.9.7c-.5.2-1.1-.1-1.3-.6L11.1 5.1c-.2-.5.1-1.1.6-1.3l1.9-.7c.5-.2 1.1.1 1.3.6Z')],
  chip: [h('rect', { x: 4, y: 4, width: 16, height: 16, rx: 2 }), h('rect', { x: 8, y: 8, width: 8, height: 8, rx: 1 }), P('M12 20v2M12 2v2M17 20v2M17 2v2M2 12h2M2 17h2M2 7h2M20 12h2M20 17h2M20 7h2M7 20v2M7 2v2')],
  bell: [P('M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9'), P('M13.7 21a2 2 0 0 1-3.4 0')],
  keyboard: [h('rect', { x: 2, y: 5, width: 20, height: 14, rx: 2 }), P('M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M8 16h8')],
  // generic
  maximize: [P('M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3')],
  more: [h('circle', { cx: 12, cy: 5, r: 1.6, fill: 'currentColor', stroke: 'none' }), h('circle', { cx: 12, cy: 12, r: 1.6, fill: 'currentColor', stroke: 'none' }), h('circle', { cx: 12, cy: 19, r: 1.6, fill: 'currentColor', stroke: 'none' })],
  x: [P('M18 6L6 18M6 6l12 12')],
  check: [P('M20 6L9 17l-5-5')],
  search: [h('circle', { cx: 11, cy: 11, r: 7 }), P('M21 21l-4.3-4.3')],
  copy: [h('rect', { x: 9, y: 9, width: 12, height: 12, rx: 2 }), P('M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1')],
  link: [P('M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.5 1.5M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1.5-1.5')],
  chevronRight: [P('M9 18l6-6-6-6')],
  chevronDown: [P('M6 9l6 6 6-6')],
  chevronLeft: [P('M15 18l-6-6 6-6')],
  arrowRight: [P('M5 12h14M13 6l6 6-6 6')],
  arrowLeft: [P('M19 12H5M11 18l-6-6 6-6')],
  eye: [P('M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z'), h('circle', { cx: 12, cy: 12, r: 3 })],
  volume: [P('M11 5L6 9H2v6h4l5 4z'), P('M16 8a5 5 0 0 1 0 8M19 5a9 9 0 0 1 0 14')],
  volumeOff: [P('M11 5L6 9H2v6h4l5 4z'), P('M22 9l-6 6M16 9l6 6')],
  heart: [P('M20.8 5.6a5 5 0 0 0-7.1 0L12 7.3l-1.7-1.7a5 5 0 1 0-7.1 7.1L12 21.4l8.8-8.7a5 5 0 0 0 0-7.1z')],
  sun: [h('circle', { cx: 12, cy: 12, r: 4 }), P('M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4')],
  moon: [P('M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z')],
  plus: [P('M12 5v14M5 12h14')],
  trash: [P('M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6')],
  edit: [P('M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7'), P('M18.5 2.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z')],
  refresh: [P('M21 2v6h-6M3 22v-6h6'), P('M21 8a9 9 0 0 0-15-3L3 8M3 16a9 9 0 0 0 15 3l3-3')],
  download: [P('M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3')],
  share: [h('circle', { cx: 18, cy: 5, r: 3 }), h('circle', { cx: 6, cy: 12, r: 3 }), h('circle', { cx: 18, cy: 19, r: 3 }), P('M8.6 13.5l6.8 4M15.4 6.5l-6.8 4')],
  calendar: [h('rect', { x: 3, y: 4, width: 18, height: 18, rx: 2 }), P('M3 10h18M8 2v4M16 2v4')],
  clock: [h('circle', { cx: 12, cy: 12, r: 9 }), P('M12 7v5l3 2')],
  star: [P('M12 2l3 6.5 7 .9-5 4.9 1.2 7L12 18l-6.4 3.3L7 15.3 2 10.4l7-.9z')],
  lock: [h('rect', { x: 4, y: 11, width: 16, height: 10, rx: 2 }), P('M8 11V7a4 4 0 0 1 8 0v4')],
  globe: [h('circle', { cx: 12, cy: 12, r: 9 }), P('M3 12h18M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18z')],
  alert: [P('M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z'), P('M12 9v4M12 17h.01')],
  info: [h('circle', { cx: 12, cy: 12, r: 9 }), P('M12 16v-4M12 8h.01')],
  wifi: [P('M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M2 9a15 15 0 0 1 20 0'), h('circle', { cx: 12, cy: 19.5, r: 1, fill: 'currentColor', stroke: 'none' })],
  flag: [P('M4 22V4M4 4h13l-2 4 2 4H4')],
  flip: [P('M12 3v18M7 8L3 12l4 4M17 8l4 4-4 4')],
  send: [P('M22 2L11 13M22 2l-7 20-4-9-9-4z')],
  mail: [P('M3 5h18v14H3z'), P('M3 6l9 7 9-7')],
  target: [h('circle', { cx: 12, cy: 12, r: 9 }), h('circle', { cx: 12, cy: 12, r: 5 }), h('circle', { cx: 12, cy: 12, r: 1.4, fill: 'currentColor', stroke: 'none' })],
  gauge: [P('M4.5 18a9 9 0 1 1 15 0'), P('M12 13l4-5'), h('circle', { cx: 12, cy: 13, r: 1.4, fill: 'currentColor', stroke: 'none' })],
  pin: [P('M12 2a6 6 0 0 0-6 6c0 4 6 12 6 12s6-8 6-12a6 6 0 0 0-6-6z'), h('circle', { cx: 12, cy: 8, r: 2 })],
  shield: [P('M12 2l8 4v5c0 5-3.5 9-8 11-4.5-2-8-6-8-11V6z'), P('M9 12l2 2 4-4')],
  // baby monitor + accounts + help
  baby: [h('circle', { cx: 12, cy: 12, r: 9 }), P('M9 10h.01M15 10h.01'), P('M9.5 15a3.5 3.5 0 0 0 5 0'), P('M12 3c1.5 0 2 1.2 1.2 2')],
  battery: [h('rect', { x: 2, y: 7, width: 18, height: 10, rx: 2 }), P('M22 11v2'), P('M6 10v4M10 10v4')],
  bottle: [P('M10 2h4M10 2v3l-2 3v12a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2V8l-2-3V2'), P('M8 12h8M8 16h8')],
  // baby tracker
  diaper: [P('M3 7h18v3a9 9 0 0 1-9 9 9 9 0 0 1-9-9z'), P('M3 10c3 0 5 2 5.5 5M21 10c-3 0-5 2-5.5 5')],
  breast: [P('M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16z'), h('circle', { cx: 12, cy: 13, r: 2.2 }), P('M12 5V3')],
  drop: [P('M12 2.7l5.7 6.3a8 8 0 1 1-11.4 0z')],
  pill: [P('M10.5 20.5a5 5 0 0 1-7-7l10-10a5 5 0 0 1 7 7z'), P('M8.5 8.5l7 7')],
  thermo: [P('M14 14.8V4a2 2 0 0 0-4 0v10.8a4 4 0 1 0 4 0z'), P('M12 18v-6')],
  ruler: [P('M3 17L17 3l4 4L7 21z'), P('M7 13l2 2M10 10l2 2M13 7l2 2')],
  spoon: [P('M12 13c3 0 5-2.7 5-6s-2-5-5-5-5 1.7-5 5 2 6 5 6zM12 13v9')],
  timer: [h('circle', { cx: 12, cy: 13, r: 8 }), P('M12 9v4l2.5 2M10 2h4M12 2v3')],
  pump: [P('M7 3h10v4l-3 3v4a2 2 0 0 1-4 0v-4L7 7z'), P('M9 18h6l-1 4h-4z')],
  music: [P('M9 18V5l12-2v13'), h('circle', { cx: 6, cy: 18, r: 3 }), h('circle', { cx: 18, cy: 16, r: 3 })],
  cloud: [P('M17.5 19H8a6 6 0 1 1 1.3-11.9A5 5 0 0 1 19 9.5a4.5 4.5 0 0 1-1.5 9.5z')],
  help: [h('circle', { cx: 12, cy: 12, r: 9 }), P('M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3'), P('M12 17h.01')],
  compass: [h('circle', { cx: 12, cy: 12, r: 9 }), P('M16.2 7.8l-2.1 6.3-6.3 2.1 2.1-6.3z')],
  logout: [P('M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4'), P('M16 17l5-5-5-5M21 12H9')],
  monitor: [h('rect', { x: 2, y: 3, width: 20, height: 14, rx: 2 }), P('M8 21h8M12 17v4')],
  // baby monitor sounds & calling
  siren: [P('M7 18v-6a5 5 0 0 1 10 0v6'), P('M5 21h14v-3H5z'), P('M12 2v2M4.2 5.2l1.4 1.4M19.8 5.2l-1.4 1.4M2 12h2M20 12h2')],
  zap: [P('M13 2L4 14h7l-1 8 9-12h-7z')],
  smile: [h('circle', { cx: 12, cy: 12, r: 9 }), P('M8.5 14a4.5 4.5 0 0 0 7 0'), P('M9 9.5h.01M15 9.5h.01')],
  wind: [P('M3 8h11a3 3 0 1 0-3-3'), P('M3 12h16a3 3 0 1 1-3 3'), P('M3 16h7')],
  phone: [P('M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z')],
  eyeOff: [P('M17.9 17.9A10.1 10.1 0 0 1 12 20c-7 0-10-8-10-8a18.5 18.5 0 0 1 5.1-5.9M9.9 4.2A9.1 9.1 0 0 1 12 4c7 0 10 8 10 8a18.5 18.5 0 0 1-2.2 3.2'), P('M14.1 14.1a3 3 0 1 1-4.2-4.2'), P('M2 2l20 20')],
  zoomIn: [h('circle', { cx: 11, cy: 11, r: 7 }), P('M21 21l-4.3-4.3M11 8v6M8 11h6')],
  checklist: [P('M10 6h11M10 12h11M10 18h11'), P('M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17')],
  plug: [P('M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0z'), P('M12 18v4')],
  book: [P('M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z'), P('M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5')],
  ear: [P('M6 8.5a6 6 0 1 1 12 0c0 3.5-3 4.5-3 7.5a3 3 0 0 1-6 0'), P('M9.5 8.5a2.5 2.5 0 0 1 5 0')],
};

export interface IconProps {
  name: string;
  size?: number;
  stroke?: number;
  className?: string;
  style?: React.CSSProperties;
}

export function Icon({ name, size = 18, stroke = 1.7, className, style }: IconProps) {
  const inner = ICONS[name];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={className}
      style={style}
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {(inner || []).map((el, i) => React.cloneElement(el, { key: i }))}
    </svg>
  );
}
