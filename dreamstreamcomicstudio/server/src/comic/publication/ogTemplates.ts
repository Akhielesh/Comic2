// The link-card designs beyond today's Cover card (PUB-1; docs/features/publishing-releases.md): Poster, Panel, Quote,
// Issue and Peek inside, drawn by software from the comic's own published art, lettering face and colours. The layout
// is the SAME pure plan the Publish sheet previews (shared/comic/release/cardLayout.ts): this file only paints it with
// sharp + Pango/HarfBuzz and the vendored faces (server/assets/fonts), $0, no model.
//
// - 'cover' never comes here: it stays ogImage.ts renderOgCard, byte-identical (OG_RENDER_REV unchanged).
// - Every user word reaches Pango only through escPango; each planned line is drawn on its own, so the line breaks are
//   the plan's (the client's preview) exactly.
// - Pictures are read before the sharp slot is taken; the whole card then renders inside ONE slot of the shared gate
//   (withSharpSlot), like renderOgCard. JPEG ≤ 300 KB (quality steps down when larger).
// - A face the vendored set lacks falls back through the Noto families (no tofu); scripts the fonts cannot draw are the
//   caller's to swap for the source-language title (scriptsCovered), as for the Cover card.

import crypto from 'node:crypto';
import sharp, { type OverlayOptions } from 'sharp';
import { OG_TEMPLATE_VERSION } from '../../../../shared/comic/publication.js';
import { fontFaceMeta } from '../../../../shared/comic/lettering/fonts.js';
import type { AnyFontId } from '../../../../shared/comic/lettering/proFonts.js';
import type { CardImage, CardLayoutPlan, CardSource, CardText } from '../../../../shared/comic/release/cardLayout.js';
import { SHARP_INPUT, withSharpSlot } from '../imageMeasure.js';
import { ensureOgFonts, escPango, markSvg, OG_H, OG_MARK_TEXT, OG_MAX_BYTES, OG_W } from './ogImage.js';

/** Bumped when the drawn templates change, so a card made by an older drawing gets a new file name. */
export const OG_TEMPLATE_REV = 't1';

/** The vendored family that draws a lettering face (fontconfig names; README tables). */
const VENDORED_FAMILY: Partial<Record<string, string>> = {
  bangers: 'Bangers',
  'luckiest-guy': 'Luckiest Guy',
  'lilita-one': 'Lilita One',
  fredoka: 'Fredoka',
  kalam: 'Kalam',
  cinzel: 'Cinzel',
  atkinson: 'Atkinson Hyperlegible',
  'bowlby-one-sc': 'Bowlby One SC',
  bungee: 'Bungee'
};
const NOTO_FALLBACK = 'Noto Sans,Noto Sans Devanagari,Noto Sans Bengali,Noto Sans Tamil,Noto Sans Telugu,Noto Sans Kannada,Noto Sans Malayalam,Noto Sans Gujarati,Noto Sans Gurmukhi,Noto Sans Arabic';

/** Pango family list for a face: the vendored family (or the Noto script family it names), then the Noto fallbacks. */
export const pangoFamilies = (fontId: AnyFontId): string => {
  const vendored = VENDORED_FAMILY[fontId];
  if (vendored) return `${vendored},${NOTO_FALLBACK}`;
  const family = fontFaceMeta(fontId)?.family;
  return family && family.startsWith('Noto ') ? `${family},${NOTO_FALLBACK}` : NOTO_FALLBACK;
};
/** Only the Noto faces ship more than one weight here; the masthead faces ship the weight their preset draws. */
const pangoWeight = (fontId: AnyFontId, weight: number): string => {
  if (VENDORED_FAMILY[fontId]) return '';
  return weight >= 700 ? ' Bold' : weight >= 600 ? ' SemiBold' : '';
};

const HEX8 = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/;
const colorOf = (hex: string): { rgb: string; alpha: number } => {
  const m = HEX8.exec(hex || '');
  if (!m) return { rgb: '#FFFFFF', alpha: 100 };
  return { rgb: `#${m[1]}`, alpha: m[2] ? Math.round((parseInt(m[2], 16) / 255) * 100) : 100 };
};
const escXml = (text: string): string => String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** A stable key for a picture source (the loader's map key, and part of the card's hash). */
export const sourceKey = (src: CardSource): string => (src.kind === 'cover' ? 'cover' : `page:${src.pageId}:${[src.box.x, src.box.y, src.box.w, src.box.h].join(',')}`);

/**
 * Content hash of a template card (12 hex): the drawn plan and the published paths its pictures come from. Changes
 * with any word, size, colour, picture or the template revision, so a changed card is a new URL.
 */
export const templateOgHash = (plan: CardLayoutPlan, paths: Record<string, string>): string =>
  crypto
    .createHash('sha1')
    .update(JSON.stringify([OG_TEMPLATE_VERSION, OG_TEMPLATE_REV, plan, Object.keys(paths).sort().map((k) => [k, paths[k]])]))
    .digest('hex')
    .slice(0, 12);

const roundedMask = (w: number, h: number, r: number) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}" ry="${r}" fill="#fff"/></svg>`);

/** One picture cut and fitted to its rect (a page part, or the whole cover), rounded when asked. */
async function pictureLayer(img: CardImage, buf: Buffer): Promise<OverlayOptions | null> {
  const w = Math.max(1, Math.round(img.rect.w));
  const h = Math.max(1, Math.round(img.rect.h));
  let pipe = sharp(buf, SHARP_INPUT).rotate();
  if (img.src.kind === 'page') {
    const meta = await sharp(buf, SHARP_INPUT).rotate().metadata();
    const swap = (meta.orientation || 1) >= 5;
    const iw = (swap ? meta.height : meta.width) || 0;
    const ih = (swap ? meta.width : meta.height) || 0;
    if (!iw || !ih) return null;
    const left = Math.max(0, Math.min(iw - 1, Math.round(img.src.box.x * iw)));
    const top = Math.max(0, Math.min(ih - 1, Math.round(img.src.box.y * ih)));
    const width = Math.max(1, Math.min(iw - left, Math.round(img.src.box.w * iw)));
    const height = Math.max(1, Math.min(ih - top, Math.round(img.src.box.h * ih)));
    pipe = sharp(await pipe.extract({ left, top, width, height }).png().toBuffer());
  }
  let out = pipe.resize(w, h, { fit: 'cover', position: 'attention' });
  if (img.blur) out = out.blur(28).modulate({ brightness: 0.55, saturation: 1.1 });
  let data = await out.removeAlpha().png().toBuffer();
  if (img.radius > 0) data = await sharp(data).ensureAlpha().composite([{ input: roundedMask(w, h, img.radius), blend: 'dest-in' }]).png().toBuffer();
  return { input: data, left: Math.max(0, Math.round(img.rect.x)), top: Math.max(0, Math.round(img.rect.y)) };
}

/** One planned line, as Pango draws it. */
async function lineLayer(t: CardText, line: string, color: string): Promise<{ buf: Buffer; w: number; h: number }> {
  const c = colorOf(color);
  const markup = `<span foreground="${c.rgb}"${c.alpha < 100 ? ` fgalpha="${c.alpha}%"` : ''}>${escPango(line)}</span>`;
  const { data, info } = await sharp({ text: { text: markup, font: `${pangoFamilies(t.fontId)}${pangoWeight(t.fontId, t.weight)} ${Math.round(t.size)}px`, rgba: true, wrap: 'none' } })
    .png()
    .toBuffer({ resolveWithObject: true });
  // The plan measured this line to fit; a face that sets it wider than the card is scaled into it (never a failed card).
  if (info.width > OG_W - 8 || info.height > OG_H) {
    const scaled = await sharp(data).resize(Math.min(info.width, OG_W - 8), Math.min(info.height, OG_H), { fit: 'inside' }).png().toBuffer({ resolveWithObject: true });
    return { buf: scaled.data, w: scaled.info.width, h: scaled.info.height };
  }
  return { buf: data, w: info.width, h: info.height };
}

async function textLayers(t: CardText): Promise<OverlayOptions[]> {
  const out: OverlayOptions[] = [];
  for (let i = 0; i < t.lines.length; i += 1) {
    const line = t.lines[i];
    if (!line.trim()) continue;
    const fill = await lineLayer(t, line, t.color);
    const top = Math.round(t.y - t.size * 0.82 + i * t.lineHeight);
    const left = Math.round(t.anchor === 'middle' ? t.x - fill.w / 2 : t.anchor === 'start' ? t.x : t.x - fill.w);
    if (t.stroke && t.stroke.width > 0) {
      const outline = await lineLayer(t, line, t.stroke.color);
      const d = Math.max(1, Math.round(t.stroke.width));
      for (const [dx, dy] of [[-d, 0], [d, 0], [0, -d], [0, d], [-d, -d], [d, d], [-d, d], [d, -d]] as const) {
        out.push({ input: outline.buf, left: Math.max(0, left + dx), top: Math.max(0, top + dy) });
      }
    }
    out.push({ input: fill.buf, left: Math.max(0, left), top: Math.max(0, top) });
  }
  return out;
}

const shapeSvg = (plan: CardLayoutPlan): Buffer | null => {
  if (!plan.shapes.length) return null;
  const defs: string[] = [];
  const rects = plan.shapes.map((s, i) => {
    const fill = colorOf(s.fill);
    if (s.fade) {
      defs.push(`<linearGradient id="f${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${escXml(fill.rgb)}" stop-opacity="0"/><stop offset="1" stop-color="${escXml(fill.rgb)}" stop-opacity="${s.opacity}"/></linearGradient>`);
      return `<rect x="${s.rect.x}" y="${s.rect.y}" width="${s.rect.w}" height="${s.rect.h}" rx="${s.radius}" fill="url(#f${i})"/>`;
    }
    return `<rect x="${s.rect.x}" y="${s.rect.y}" width="${s.rect.w}" height="${s.rect.h}" rx="${s.radius}" fill="${escXml(fill.rgb)}" fill-opacity="${s.opacity}"/>`;
  });
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${OG_W}" height="${OG_H}"><defs>${defs.join('')}</defs>${rects.join('')}</svg>`);
};

/**
 * Paint a template plan to a 1200×630 progressive JPEG ≤ 300 KB. `pictures` maps sourceKey → bytes (read by the caller
 * before this takes its sharp slot); a missing picture leaves its rect on the card's ground colour.
 */
export async function renderTemplateCard(plan: CardLayoutPlan, pictures: ReadonlyMap<string, Buffer | null>): Promise<{ jpeg: Buffer; w: 1200; h: 630 }> {
  await ensureOgFonts();
  return withSharpSlot(async () => {
    const ground = colorOf(plan.ground).rgb;
    const base = sharp({ create: { width: OG_W, height: OG_H, channels: 3, background: ground } });
    const layers: OverlayOptions[] = [];
    for (const img of plan.images) {
      const buf = pictures.get(sourceKey(img.src));
      if (!buf) continue;
      try {
        const layer = await pictureLayer(img, buf);
        if (layer) layers.push(layer);
      } catch {
        /* an unreadable picture leaves its place on the ground colour */
      }
    }
    const shapes = shapeSvg(plan);
    if (shapes) layers.push({ input: shapes, left: 0, top: 0 });
    for (const t of plan.texts) layers.push(...(await textLayers(t)));
    // The Comic Studio mark, bottom right, as on the Cover card (outside the square: it is the product's, not the comic's).
    const markText = await sharp({ text: { text: `<span foreground="#FFFFFF" fgalpha="90%">${escPango(OG_MARK_TEXT)}</span>`, font: 'Noto Sans SemiBold 18px', rgba: true } })
      .png()
      .toBuffer({ resolveWithObject: true });
    const markLeft = 1130 - markText.info.width;
    const markTop = 586;
    layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${markText.info.width + 60}" height="40"><rect width="${markText.info.width + 60}" height="40" rx="12" fill="#000" fill-opacity="0.35"/></svg>`), left: Math.max(0, markLeft - 52), top: markTop - 2 });
    layers.push({ input: markText.data, left: Math.max(0, markLeft), top: markTop + Math.round((36 - markText.info.height) / 2) });
    layers.push({ input: markSvg(), left: Math.max(0, markLeft - 46), top: markTop });
    const composed = await base.composite(layers).png().toBuffer();
    let jpeg = await sharp(composed).jpeg({ quality: 82, progressive: true, mozjpeg: true, chromaSubsampling: '4:2:0' }).toBuffer();
    if (jpeg.byteLength > OG_MAX_BYTES) jpeg = await sharp(composed).jpeg({ quality: 72, progressive: true, mozjpeg: true, chromaSubsampling: '4:2:0' }).toBuffer();
    if (jpeg.byteLength > OG_MAX_BYTES) jpeg = await sharp(composed).jpeg({ quality: 60, progressive: true, mozjpeg: true, chromaSubsampling: '4:2:0' }).toBuffer();
    return { jpeg, w: 1200 as const, h: 630 as const };
  });
}
