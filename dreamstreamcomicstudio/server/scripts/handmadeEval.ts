// DEV ONLY — the handmade style eval. It SPENDS on the developer's own key; it never runs in CI and never reads a
// platform key.
//
//   npx tsx server/scripts/handmadeEval.ts --spend [--models <id,id>] [--books 6]
//
// Needs your own key in HANDMADE_EVAL_OPENROUTER_KEY or HANDMADE_EVAL_GEMINI_KEY (a BYOK key you pay for). It refuses
// to start without --spend, without one of those, or when CI is set.
//
// For each candidate image model it draws one page of N synthetic books (seeded generated shapes, never a real child's
// book): the cover is a synthetic marker-and-crayon drawing (shared/comic/handmade/__fixtures__/synthArt.ts), the page
// prompt is the real handmade compilePage with the cover as its STYLE BOARD, and the page goes through the real paper
// finish (handmade/paper.ts) and style meter. With a text route it also runs the real page check with the board as
// THE ARTIST'S OWN DRAWING. It reports, per model: the pass rate of the rule the studio uses (fit ≥ 0.7 and sameHand ≥
// 0.6), the mean fit and sameHand, the refusal rate, and what it cost. These numbers freeze the thresholds before a
// release (docs/features/handmade-books.md § The eval).

import sharp from 'sharp';
import { createEmptyDoc, normalizeDoc, type ComicDoc, type Page } from '../../shared/comic/doc.js';
import { applyOps } from '../../shared/comic/ops.js';
import { measureHand } from '../../shared/comic/handmade/fingerprint.js';
import { handmadeStyle } from '../../shared/comic/handmade/style.js';
import { HANDMADE_PASS } from '../../shared/comic/handmade/draw.js';
import { synthArt } from '../../shared/comic/handmade/__fixtures__/synthArt.js';
import type { Rgba } from '../../shared/comic/handmade/image.js';
import type { PaperSpec } from '../../shared/comic/handmade/types.js';
import { getImageModel, nearestAspect, nearestResolution, TIER_PRESETS } from '../../shared/comic/models.js';
import { compilePage } from '../src/comic/prompts.js';
import { createImageGenerator, looksLikeRefusal } from '../src/comic/imageClient.js';
import { createLlmClient } from '../src/comic/llm.js';
import { analyzePageRender } from '../src/comic/vision.js';
import { finishOnPaper } from '../src/comic/handmade/paper.js';
import type { StudioKeys } from '../src/comic/types.js';

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const value = (name: string) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : undefined;
};

const PAPER: PaperSpec = { base: '#f7f5ee', rule: { color: '#96bae2', pitch: 0.035, first: 0.1, width: 0.0025 }, margin: { color: '#e27a7e', x: 0.12 }, aspect: 0.75 };

const png = async (img: Rgba) => `data:image/png;base64,${(await sharp(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength), { raw: { width: img.w, height: img.h, channels: 4 } }).png().toBuffer()).toString('base64')}`;

/** A synthetic handmade book with one storyboard page (invented words only). */
const bookDoc = (seed: number): ComicDoc => {
  const base = createEmptyDoc(`eval_${seed}`, 'The Kite Day', 0);
  const doc = applyOps(normalizeDoc({ ...base, format: { ...base.format, pageAspect: '3:4', lettering: 'overlay' } }), [
    { op: 'character', id: 'c_pip', patch: { name: 'Pip', tier: 'lead', look: { summary: 'a girl in a red dress with a brown ponytail' }, refs: [] } }
  ]);
  const page: Page = {
    id: 'pg1',
    n: 1,
    summary: '',
    layout: 'Row 1: one wide panel. Row 2: two equal panels.',
    panels: [
      { id: 'p1', n: 1, size: 'wide', shot: 'full', action: 'Pip runs up a green hill with a kite.', castIds: ['c_pip'], lines: [] },
      { id: 'p2', n: 2, size: 'medium', shot: 'medium', action: 'The kite rises into the sky.', castIds: [], lines: [] },
      { id: 'p3', n: 3, size: 'medium', shot: 'close_up', action: 'Pip smiles up at the kite.', castIds: ['c_pip'], lines: [] }
    ],
    render: { status: 'none', history: [] },
    balloons: []
  };
  return { ...doc, pages: [page] };
};

interface Row {
  model: string;
  pages: number;
  passed: number;
  refused: number;
  failed: number;
  fit: number[];
  sameHand: number[];
  usd: number;
}

async function main(): Promise<void> {
  if (!flag('spend')) throw new Error('This eval spends on your own key. Run it again with --spend to go ahead.');
  if (process.env.CI) throw new Error('The handmade eval never runs in CI.');
  const openrouter = process.env.HANDMADE_EVAL_OPENROUTER_KEY;
  const gemini = process.env.HANDMADE_EVAL_GEMINI_KEY;
  if (!openrouter && !gemini) throw new Error('Set HANDMADE_EVAL_OPENROUTER_KEY or HANDMADE_EVAL_GEMINI_KEY to your own key (BYOK).');
  const keys: StudioKeys = { ...(openrouter ? { openrouter: { key: openrouter, byok: true } } : {}), ...(gemini ? { gemini: { key: gemini, byok: true } } : {}) };
  const books = Math.max(1, Math.min(20, Number(value('books')) || 6));
  const models = (value('models') || [TIER_PRESETS.standard.model, TIER_PRESETS.pro.model].join(',')).split(',').map((m) => m.trim()).filter(Boolean);
  const images = createImageGenerator(keys);
  const llm = createLlmClient(keys);
  const rows: Row[] = [];

  for (const id of models) {
    const spec = getImageModel(id);
    if (!spec) {
      console.warn(`skip ${id}: not in the registry`);
      continue;
    }
    const row: Row = { model: spec.nickname, pages: 0, passed: 0, refused: 0, failed: 0, fit: [], sameHand: [], usd: 0 };
    for (let seed = 1; seed <= books; seed += 1) {
      const cover = synthArt({ seed: 1000 + seed, style: 'hand', w: 768, h: 1024 });
      const hand = await measureHand(cover);
      const board = await png(cover);
      let doc = bookDoc(seed);
      doc = { ...doc, handmade: { v: 1, status: 'planned', photos: [], order: [], share: { hideByline: true }, paper: PAPER, hand }, style: { ...doc.style, ...handmadeStyle(hand), board: { path: 'eval/board.png', source: 'derived', at: 0 } } };
      const compiled = compilePage(doc, doc.pages[0], { storyFixes: true });
      row.pages += 1;
      try {
        const result = await images({
          spec,
          resolution: nearestResolution(spec, '2K'),
          aspect: nearestAspect(spec, '3:4'),
          prompt: compiled.prompt,
          references: [{ label: 'STYLE BOARD', dataUrl: board }],
          singleRequest: true
        });
        row.usd += result.costUsd ?? 0;
        const done = await finishOnPaper({ dataUrl: result.dataUrl, paper: PAPER, pageId: `eval_${seed}`, hand });
        const fit = done.fit?.score ?? 0;
        row.fit.push(fit);
        let sameHand: number | undefined;
        try {
          const check = await analyzePageRender({ doc, page: doc.pages[0], dataUrl: done.page, llm, handmade: { board, cast: [{ id: 'c_pip', name: 'Pip' }] } });
          sameHand = check.handmade?.sameHand;
          row.usd += check.costUsd ?? 0;
        } catch (err) {
          console.warn(`  page check failed (${(err as Error).message?.slice(0, 80)})`);
        }
        if (sameHand !== undefined) row.sameHand.push(sameHand);
        if (fit >= HANDMADE_PASS.fit && (sameHand === undefined || sameHand >= HANDMADE_PASS.sameHand)) row.passed += 1;
        console.log(`  ${spec.nickname} book ${seed}: fit ${fit.toFixed(2)}${sameHand !== undefined ? `, same hand ${sameHand.toFixed(2)}` : ''}${done.fit?.flags.length ? ` (${done.fit.flags.join(', ')})` : ''}`);
      } catch (err) {
        const message = String((err as Error)?.message || err);
        if (looksLikeRefusal(message) || /safety|refus|blocked/i.test(message)) row.refused += 1;
        else row.failed += 1;
        console.warn(`  ${spec.nickname} book ${seed}: ${looksLikeRefusal(message) ? 'refused' : 'failed'}`);
      }
    }
    rows.push(row);
  }

  const mean = (v: number[]) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : NaN);
  console.log('\nmodel                         pages  pass   fit   same hand  refused  failed   cost      per page');
  for (const r of rows) {
    console.log(
      [
        r.model.padEnd(28),
        String(r.pages).padStart(6),
        `${Math.round((r.passed / Math.max(1, r.pages)) * 100)}%`.padStart(6),
        mean(r.fit).toFixed(2).padStart(6),
        (r.sameHand.length ? mean(r.sameHand).toFixed(2) : '—').padStart(11),
        `${Math.round((r.refused / Math.max(1, r.pages)) * 100)}%`.padStart(9),
        String(r.failed).padStart(7),
        `$${r.usd.toFixed(3)}`.padStart(8),
        `$${(r.usd / Math.max(1, r.pages)).toFixed(4)}`.padStart(12)
      ].join(' ')
    );
  }
}

main().catch((err) => {
  console.error(String((err as Error)?.message || err));
  process.exitCode = 1;
});
