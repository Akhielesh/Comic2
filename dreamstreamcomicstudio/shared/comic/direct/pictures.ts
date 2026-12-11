// Picture questions and the chat's Change card (VIS-5; docs/features/direct.md § The Director in pictures). Pure.
//
// pictureVisualOf reads an ask_user option's picture of a direction — a shot (with an angle), a light, a pose or a face —
// against the one vocabulary (vocab.ts), so "Closer or wider?" is drawn by the same glyphs as the Panel sheet's tiles and
// can only name a tile that exists. The model may write the id in the kind's own field ({kind:'shot', shot:'close_up'})
// or in `id` ({kind:'shot', id:'close_up'}). Anything else is undefined: the option keeps working without its picture.
//
// pictureWords says the picture in words (the tile's label), for screen readers and the settled line.
//
// changeCardOf is the chat card a landed take earns when the Director started it from the person's words: the page's
// current drawing is a directed take (VersionMeta.change, server-written) for the panel that run redrew.

import type { ComicDoc, OptionVisual } from '../doc.js';
import { angleOf, FACES, moodOf, POSES, shotOf } from './vocab.js';

type PictureVisual = Extract<OptionVisual, { kind: 'shot' | 'mood' | 'pose' | 'face' }>;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const idOf = (raw: Record<string, unknown>, key: string): string => {
  const v = raw[key] ?? raw.id;
  return typeof v === 'string' ? v.trim().toLowerCase().replace(/[\s-]+/g, '_') : '';
};

/** The four direction kinds a picture option may show. */
export const PICTURE_KINDS = ['shot', 'mood', 'pose', 'face'] as const;
export const isPictureKind = (kind: unknown): kind is PictureVisual['kind'] => (PICTURE_KINDS as readonly unknown[]).includes(kind);

/** A direction picture checked against the vocabulary, or undefined (an unknown id, kind or shape). */
export function pictureVisualOf(raw: unknown): PictureVisual | undefined {
  if (!isObj(raw) || !isPictureKind(raw.kind)) return undefined;
  switch (raw.kind) {
    case 'shot': {
      const shot = shotOf(idOf(raw, 'shot'));
      if (!shot) return undefined;
      const angle = typeof raw.angle === 'string' ? angleOf(raw.angle.trim().toLowerCase()) : undefined;
      return { kind: 'shot', shot: shot.id, ...(angle ? { angle: angle.id } : {}) };
    }
    case 'mood': {
      const mood = moodOf(idOf(raw, 'mood'));
      return mood ? { kind: 'mood', mood: mood.id } : undefined;
    }
    case 'pose': {
      const id = idOf(raw, 'pose');
      const pose = POSES.find((p) => p.id === id);
      return pose ? { kind: 'pose', pose: pose.id } : undefined;
    }
    case 'face': {
      const id = idOf(raw, 'face');
      const face = FACES.find((f) => f.id === id);
      return face ? { kind: 'face', face: face.id } : undefined;
    }
    default:
      return undefined;
  }
}

/** The picture in words ("Close-up from below", "Night", "Run", "Laughing"); '' for a picture this build does not know. */
export function pictureWords(v: unknown, kid = false): string {
  const p = pictureVisualOf(v);
  if (!p) return '';
  if (p.kind === 'shot') {
    const shot = shotOf(p.shot)!;
    const angle = p.angle ? angleOf(p.angle) : undefined;
    const name = kid ? shot.kid : shot.label;
    return angle && angle.id !== 'eye' ? `${name}, ${(kid ? angle.kid : angle.label).toLowerCase()}` : name;
  }
  if (p.kind === 'mood') {
    const mood = moodOf(p.mood)!;
    return kid ? mood.kid : mood.label;
  }
  const entry = p.kind === 'pose' ? POSES.find((x) => x.id === p.pose)! : FACES.find((x) => x.id === p.face)!;
  return kid ? entry.kid : entry.label;
}

/** The chat card for a directed take that landed on `pageId` (undefined unless the page's drawing is that take). */
export function changeCardOf(doc: Pick<ComicDoc, 'pages'>, pageId: string, panelId: string, id: string): import('../doc.js').ChangeCard | undefined {
  const page = doc.pages.find((p) => p.id === pageId);
  const r = page?.render;
  const path = r?.asset?.path;
  if (!page || !r || r.status !== 'ready' || !path || !r.parentPath || r.parentPath === path) return undefined;
  if (!r.change?.panelIds?.includes(panelId)) return undefined;
  return { type: 'change', id, pageId, panelIds: [panelId], path, parentPath: r.parentPath };
}
