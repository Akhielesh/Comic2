// A link card drawn as SVG from its plan (PUB-1; shared/comic/release/cardLayout.ts): the Publish sheet's design tiles,
// its messenger preview and the Gallery. The server paints the SAME plan with sharp + Pango (ogTemplates.ts), and both
// fit the words with the registry estimate, so the lines break where the published card breaks them. Pictures come from
// the comic's own art through the studio's signed URLs; a part of a page is a nested viewBox over the whole drawing.

import React, { useId, useMemo } from 'react';
import type { AssetRef, ComicDoc } from '../../../shared/comic/doc';
import type { Box } from '../../../shared/comic/doc';
import type { CardImage, CardLayoutPlan, CardSource } from '../../../shared/comic/release/cardLayout';
import { fontString } from '../../../shared/comic/lettering/fonts';
import type { FontId } from '../../../shared/comic/lettering/style';
import { useLetteringFontsReady } from '../lettering/useLetteringFontsReady';

export type UrlFor = (asset?: AssetRef | string | null, opts?: { width?: number }) => string | undefined;

/** The drawing a card source points at: its URL and its pixel size (for the crop's viewBox). */
export const sourceArt = (doc: Pick<ComicDoc, 'cover' | 'pages' | 'format'>, src: CardSource, urlFor: UrlFor, width = 1080): { href?: string; w: number; h: number } => {
  const asset = src.kind === 'cover' ? doc.cover?.render?.asset : doc.pages.find((p) => p.id === src.pageId)?.render?.asset;
  const [fw, fh] = String(doc.format?.pageAspect || '2:3').split(':').map(Number);
  const w = asset?.w || 1000;
  const h = asset?.h || Math.round(w / (fw > 0 && fh > 0 ? fw / fh : 2 / 3));
  return { href: asset ? urlFor(asset, { width }) : undefined, w, h };
};

/**
 * A part (box, 0..1) of a drawing filling a rect: a nested <svg> whose viewBox is the box in the drawing's pixels,
 * sliced to the rect's shape. Exported for the crop picker's thumbnails.
 */
export const CropImage: React.FC<{ href?: string; w: number; h: number; box?: Box; x: number; y: number; width: number; height: number }> = ({ href, w, h, box, x, y, width, height }) => {
  if (!href) return null;
  const b = box ?? { x: 0, y: 0, w: 1, h: 1 };
  return (
    <svg x={x} y={y} width={width} height={height} viewBox={`${b.x * w} ${b.y * h} ${b.w * w} ${b.h * h}`} preserveAspectRatio="xMidYMid slice" aria-hidden>
      <image href={href} x={0} y={0} width={w} height={h} preserveAspectRatio="none" />
    </svg>
  );
};

export interface CardArtProps {
  plan: CardLayoutPlan;
  doc: Pick<ComicDoc, 'cover' | 'pages' | 'format'>;
  urlFor: UrlFor;
  /** The dashed centre square that WhatsApp, Discord and iMessage crop to. */
  squareGuide?: boolean;
  /** Draw the product mark at the bottom right, as the published card does (off for small tiles). */
  mark?: boolean;
  className?: string;
  /** An accessible name; absent = decorative (a tile's label names it). */
  label?: string;
}

export const CardArt: React.FC<CardArtProps> = ({ plan, doc, urlFor, squareGuide, mark = true, className, label }) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const fonts = useMemo(() => [...new Set(plan.texts.map((t) => t.fontId))] as FontId[], [plan]);
  const sample = useMemo(() => plan.texts.flatMap((t) => t.lines).join(' ').slice(0, 200), [plan]);
  useLetteringFontsReady(fonts, { weights: [400, 600, 700], sample });
  const image = (img: CardImage, i: number) => {
    const art = sourceArt(doc, img.src, urlFor, img.slot === 'backdrop' ? 480 : 1080);
    const box = img.src.kind === 'page' ? img.src.box : undefined;
    const clip = img.radius > 0 ? `${uid}-c${i}` : undefined;
    return (
      <g key={`i${i}`} clipPath={clip ? `url(#${clip})` : undefined} filter={img.blur ? `url(#${uid}-blur)` : undefined}>
        {clip && (
          <clipPath id={clip}>
            <rect x={img.rect.x} y={img.rect.y} width={img.rect.w} height={img.rect.h} rx={img.radius} />
          </clipPath>
        )}
        <CropImage href={art.href} w={art.w} h={art.h} box={box} x={img.rect.x} y={img.rect.y} width={img.rect.w} height={img.rect.h} />
      </g>
    );
  };
  return (
    <svg
      viewBox={`0 0 ${plan.w} ${plan.h}`}
      className={className}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
      data-card-template={plan.template}
    >
      <defs>
        <filter id={`${uid}-blur`} x="-5%" y="-5%" width="110%" height="110%">
          <feGaussianBlur stdDeviation="28" />
          <feComponentTransfer>
            <feFuncR type="linear" slope="0.55" />
            <feFuncG type="linear" slope="0.55" />
            <feFuncB type="linear" slope="0.55" />
          </feComponentTransfer>
        </filter>
        {plan.shapes.map((s, i) =>
          s.fade ? (
            <linearGradient key={i} id={`${uid}-f${i}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={s.fill} stopOpacity="0" />
              <stop offset="1" stopColor={s.fill} stopOpacity={s.opacity} />
            </linearGradient>
          ) : null
        )}
      </defs>
      <rect width={plan.w} height={plan.h} fill={plan.ground} />
      {plan.images.map(image)}
      {plan.shapes.map((s, i) => (
        <rect key={`s${i}`} x={s.rect.x} y={s.rect.y} width={s.rect.w} height={s.rect.h} rx={s.radius} fill={s.fade ? `url(#${uid}-f${i})` : s.fill} fillOpacity={s.fade ? undefined : s.opacity} />
      ))}
      {plan.texts.map((t, i) => (
        <g key={`t${i}`} lang={t.lang}>
          {t.lines.map((line, j) => (
            <text
              key={j}
              x={t.x}
              y={t.y + j * t.lineHeight}
              textAnchor={t.anchor}
              fill={t.color.slice(0, 7)}
              fillOpacity={t.color.length === 9 ? parseInt(t.color.slice(7), 16) / 255 : undefined}
              stroke={t.stroke?.color}
              strokeWidth={t.stroke ? t.stroke.width * 2 : undefined}
              strokeLinejoin="round"
              paintOrder="stroke"
              style={{ font: fontString(t.fontId, t.size, t.weight, false) }}
            >
              {line}
            </text>
          ))}
        </g>
      ))}
      {mark && (
        <g aria-hidden>
          <rect x={968} y={584} width={170} height={40} rx={12} fill="#000000" fillOpacity={0.35} />
          <text x={1053} y={610} textAnchor="middle" fill="#ffffff" fillOpacity={0.9} style={{ font: '600 18px "Noto Sans", system-ui, sans-serif' }}>
            Comic Studio
          </text>
        </g>
      )}
      {squareGuide && (
        <rect x={(plan.w - plan.h) / 2 + 1} y={1} width={plan.h - 2} height={plan.h - 2} fill="none" stroke="#ffffff" strokeOpacity={0.85} strokeWidth={3} strokeDasharray="14 10" data-square-guide />
      )}
    </svg>
  );
};

export default CardArt;
