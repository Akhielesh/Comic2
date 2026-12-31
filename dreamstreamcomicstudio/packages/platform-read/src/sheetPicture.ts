// One picture of a workbook, by its place in the file. What it is, its bytes decide: only kinds a browser draws as a still
// picture come out, and a drawing (SVG) is written anew from the few things that may be in it.
import type { ReadCaps } from './caps.js';
import { pictureFrom, type KeptPicture } from './wash.js';
import { openZip } from './zip.js';

export const sheetPicture = (bytes: Uint8Array, caps: ReadCaps, part: string): KeptPicture | null => {
  const zip = openZip(bytes, caps);
  if (!/(?:^|\/)(?:media|Pictures)\/[^/]+$/.test(part) || !zip.has(part) || zip.size(part) > caps.pictureBytes) return null;
  return pictureFrom(zip.bytes(part), caps);
};
