// @vitest-environment node
// The featured comic's frame has the cover's shape before the picture is there (libraryCards.ts coverShapeOf): what it
// says of every Studio Original is what the cover's file is.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { expect, it, vi } from 'vitest';

vi.mock('../../../services/supabase', () => ({ supabase: {} }));

import { ORIGINAL_SLUGS, PUBLISHABLE_ORIGINAL_KEYS } from '../../../shared/comic/originals';
import { coverShapeOf, isLandscape, type LibraryCard } from './libraryCards';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

it.each(PUBLISHABLE_ORIGINAL_KEYS)('%s fills its frame', async (key) => {
  const { width, height } = await sharp(path.join(ROOT, 'server/assets/originals', key, 'cover.webp')).metadata();
  const card = { editorial: true, slug: ORIGINAL_SLUGS[key], id: key, name: key } as LibraryCard;
  const [w, h] = (coverShapeOf(card) ?? (isLandscape(card) ? '3/2' : '2/3')).split('/').map(Number);
  expect(Math.abs(width! / height! - w / h)).toBeLessThan(0.005);
});
