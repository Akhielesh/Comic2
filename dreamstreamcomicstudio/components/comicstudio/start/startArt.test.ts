// The chips' pictures exist and state their own size (no layout shift, no blank tile).
import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { START_FEELS, START_KINDS } from '../../../shared/comic/startLines';
import { FEEL_ART_SIZE, FORMAT_ART, feelArtSrc } from './startArt';
import { START_SEEDS } from './StorySeeds';

/** A lossy webp's own width and height (VP8 frame header, or VP8X when it has extras). */
const webpSize = (src: string): { width: number; height: number } => {
  const b = readFileSync(path.join(process.cwd(), 'public', src));
  const chunk = b.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
  return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
};

describe('the start’s pictures', () => {
  it('every kind has its little page', () => {
    for (const { kind } of START_KINDS) expect(webpSize(FORMAT_ART[kind].src), kind).toEqual({ width: FORMAT_ART[kind].width, height: FORMAT_ART[kind].height });
  });
  it('every feel has its moment', () => {
    for (const { id } of START_FEELS) expect(webpSize(feelArtSrc(id)), id).toEqual(FEEL_ART_SIZE);
  });
  it('every story picture is there', () => {
    for (const s of START_SEEDS) expect(webpSize(s.src), s.id).toEqual({ width: s.width, height: s.height });
  });
});
