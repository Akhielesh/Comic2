// DEV ONLY: the drawn-to-the-layout eval (LAY-2, docs/features/page-compositions.md § LAY-2). It SPENDS on the owner's
// own key; it never runs in CI and never reads a platform key. Agents and CI never run it.
//
//   npx tsx server/scripts/layoutEval.ts --spend [--models <id,id>] [--pages 3] [--families action,manga]
//
// Needs the owner's own key in LAYOUT_EVAL_OPENROUTER_KEY or LAYOUT_EVAL_GEMINI_KEY (a BYOK key they pay for). It
// refuses to start without --spend, without one of those, or when CI is set (evalGuard, tested in layoutEval.test.ts).
//
// For each candidate image model and each cells composition in the catalog (grouped by its home family): a synthetic
// one-page comic (invented words, no person) composed in that entry, its page prompt the real compilePage with the cells
// legend, and the real grey cells guide (renderCellsGuide) sent as the PAGE LAYOUT GUIDE. Each drawing is measured as the
// studio measures it ($0, panelize/cells.ts measureCells). It reports, per model and family: how many pages came out ok,
// loose and off, the mean score, the refusal rate and what it cost — and the families whose pages too often do not follow
// their cells, to add to CELLS_WITHDRAWN (shared/comic/composition/catalog.ts): those families then draw from their
// row-safe fallback, as before LAY-2.

import { pathToFileURL } from 'node:url';

/** The owner's own keys (BYOK). Never a platform key. */
export const EVAL_KEY_ENV = 'LAYOUT_EVAL_OPENROUTER_KEY';
export const EVAL_GEMINI_KEY_ENV = 'LAYOUT_EVAL_GEMINI_KEY';

/** A family is advised withdrawn when more than this share of its pages came out off (over at least MIN_PAGES pages). */
export const WITHDRAW_OFF_SHARE = 0.25;
export const MIN_PAGES = 4;

export type EvalGuard = { ok: true; keys: { openrouter?: string; gemini?: string } } | { ok: false; reason: string };

/** Whether the eval may start: --spend, not CI, and the owner's own key. Pure (tested); main() exits on a refusal. */
export const evalGuard = (argv: readonly string[], env: Readonly<Record<string, string | undefined>>): EvalGuard => {
  if (!argv.includes('--spend')) return { ok: false, reason: 'This eval spends on your own key. Run it again with --spend to go ahead.' };
  if (env.CI) return { ok: false, reason: 'The layout eval never runs in CI.' };
  const openrouter = (env[EVAL_KEY_ENV] || '').trim();
  const gemini = (env[EVAL_GEMINI_KEY_ENV] || '').trim();
  if (!openrouter && !gemini) return { ok: false, reason: `Set ${EVAL_KEY_ENV} or ${EVAL_GEMINI_KEY_ENV} to your own key (BYOK). Nothing was run.` };
  return { ok: true, keys: { ...(openrouter ? { openrouter } : {}), ...(gemini ? { gemini } : {}) } };
};

export interface FamilyRow {
  model: string;
  family: string;
  pages: number;
  ok: number;
  loose: number;
  off: number;
  refused: number;
  failed: number;
  scores: number[];
  usd: number;
}

/**
 * The families to withdraw from cells drawing: on any model, more than WITHDRAW_OFF_SHARE of the pages it measured came
 * out off (refusals and failures are not counted either way), with at least MIN_PAGES measured. Pure (tested).
 */
export const withdrawAdvice = (rows: readonly FamilyRow[]): string[] => {
  const out = new Set<string>();
  for (const r of rows) {
    const measured = r.ok + r.loose + r.off;
    if (measured >= MIN_PAGES && r.off / measured > WITHDRAW_OFF_SHARE) out.add(r.family);
  }
  return [...out].sort();
};

const value = (argv: readonly string[], name: string) => {
  const at = argv.indexOf(`--${name}`);
  return at >= 0 ? argv[at + 1] : undefined;
};

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const guard = evalGuard(argv, process.env);
  if (!guard.ok) {
    console.error(guard.reason);
    process.exitCode = 1;
    return;
  }
  // Heavy modules load only once the guard says yes (the test imports this file for the guard alone).
  const { createEmptyDoc, emptyRender, normalizeDoc } = await import('../../shared/comic/doc.js');
  const { applyOp } = await import('../../shared/comic/ops.js');
  const { COMPOSITIONS, homeFamily, isCellsEntry } = await import('../../shared/comic/composition/catalog.js');
  const { cellsOf } = await import('../../shared/comic/composition/cells.js');
  const { getImageModel, nearestAspect, nearestResolution, TIER_PRESETS } = await import('../../shared/comic/models.js');
  const { compilePage, LAYOUT_REFERENCE_PATH } = await import('../src/comic/prompts.js');
  const { renderCellsGuide } = await import('../src/comic/panelize/wireframe.js');
  const { measureCells } = await import('../src/comic/panelize/cells.js');
  const { createImageGenerator, looksLikeRefusal } = await import('../src/comic/imageClient.js');
  type ComicDoc = ReturnType<typeof createEmptyDoc>;
  type Page = ComicDoc['pages'][number];

  const keys = {
    ...(guard.keys.openrouter ? { openrouter: { key: guard.keys.openrouter, byok: true } } : {}),
    ...(guard.keys.gemini ? { gemini: { key: guard.keys.gemini, byok: true } } : {})
  };
  const pagesPer = Math.max(1, Math.min(8, Number(value(argv, 'pages')) || 3));
  const families = value(argv, 'families')
    ?.split(',')
    .map((f) => f.trim())
    .filter(Boolean);
  const models = (value(argv, 'models') || [TIER_PRESETS.standard.model, TIER_PRESETS.pro.model].join(',')).split(',').map((m) => m.trim()).filter(Boolean);
  const entries = COMPOSITIONS.filter((c) => isCellsEntry(c) && (!families?.length || families.includes(homeFamily(c))));
  const images = createImageGenerator(keys);
  const rows: FamilyRow[] = [];
  const ACTIONS = ['A small fox runs up a green hill with a kite.', 'The kite rises into a windy sky.', 'The fox laughs, holding the string tight.', 'Clouds roll over the hill.', 'The kite dips toward a tree.', 'The fox waves from the hilltop.'];

  /** A synthetic one-page comic composed in `id`, lettered over the art (invented words, no person). */
  const composedDoc = (id: string, n: number, family: string): { doc: ComicDoc; page: Page } => {
    const base = normalizeDoc(createEmptyDoc(`layout_eval_${id}`, 'The Kite Day', 0));
    const page: Page = {
      id: 'pg1',
      n: 1,
      summary: '',
      layout: '',
      panels: Array.from({ length: n }, (_, k) => ({ id: `p${k + 1}`, n: k + 1, size: 'medium' as const, shot: 'medium' as const, action: ACTIONS[k % ACTIONS.length], castIds: [], lines: [] })),
      render: emptyRender(),
      balloons: []
    };
    const doc0: ComicDoc = { ...base, format: { ...base.format, lettering: 'overlay', layoutFamily: family as ComicDoc['format']['layoutFamily'] }, pages: [page] };
    const doc = applyOp(doc0, { op: 'page_composition', pageId: 'pg1', composition: { id, v: 1, by: 'person' } });
    return { doc, page: doc.pages[0] };
  };

  for (const modelId of models) {
    const spec = getImageModel(modelId);
    if (!spec) {
      console.warn(`skip ${modelId}: not in the registry`);
      continue;
    }
    const byFamily = new Map<string, FamilyRow>();
    for (const entry of entries) {
      const family = homeFamily(entry);
      const row = byFamily.get(family) ?? { model: spec.nickname, family, pages: 0, ok: 0, loose: 0, off: 0, refused: 0, failed: 0, scores: [], usd: 0 };
      byFamily.set(family, row);
      const { doc, page } = composedDoc(entry.id, entry.panels, family);
      const cells = cellsOf(doc, page);
      const aspect = nearestAspect(spec, '2:3');
      const resolution = nearestResolution(spec, '2K');
      const guide = await renderCellsGuide(cells, aspect, resolution);
      const guideUrl = `data:${guide.mimeType};base64,${guide.buffer.toString('base64')}`;
      const compiled = compilePage(doc, page, { layoutGuide: true, cells });
      const references = compiled.references.flatMap((r) => (r.path === LAYOUT_REFERENCE_PATH ? [{ label: r.label, dataUrl: guideUrl }] : []));
      for (let take = 1; take <= pagesPer; take += 1) {
        row.pages += 1;
        try {
          const result = await images({ spec, resolution, aspect, prompt: compiled.prompt, references, singleRequest: true });
          row.usd += result.costUsd ?? 0;
          const verdict = await measureCells(result.dataUrl, cells, { family });
          if (!verdict) {
            row.failed += 1;
            console.warn(`  ${spec.nickname} ${entry.id} ${take}: couldn't be measured`);
            continue;
          }
          row[verdict.status] += 1;
          row.scores.push(verdict.score);
          console.log(`  ${spec.nickname} ${entry.id} ${take}: ${verdict.status} (${verdict.score.toFixed(2)})`);
        } catch (err) {
          const message = String((err as Error)?.message || err);
          if (looksLikeRefusal(message) || /safety|refus|blocked/i.test(message)) row.refused += 1;
          else row.failed += 1;
          console.warn(`  ${spec.nickname} ${entry.id} ${take}: ${looksLikeRefusal(message) ? 'refused' : 'failed'}`);
        }
      }
    }
    rows.push(...byFamily.values());
  }

  const mean = (v: number[]) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : NaN);
  const pct = (n: number, d: number) => `${Math.round((n / Math.max(1, d)) * 100)}%`;
  console.log('\nmodel                         family        pages    ok  loose    off  score  refused  failed     cost');
  for (const r of rows) {
    const measured = r.ok + r.loose + r.off;
    console.log(
      [
        r.model.padEnd(28),
        r.family.padEnd(12),
        String(r.pages).padStart(6),
        pct(r.ok, measured).padStart(5),
        pct(r.loose, measured).padStart(6),
        pct(r.off, measured).padStart(6),
        mean(r.scores).toFixed(2).padStart(6),
        pct(r.refused, r.pages).padStart(8),
        String(r.failed).padStart(7),
        `$${r.usd.toFixed(3)}`.padStart(8)
      ].join(' ')
    );
  }
  const withdraw = withdrawAdvice(rows);
  console.log(
    withdraw.length
      ? `\nWithdraw from cells drawing (add to CELLS_WITHDRAWN in shared/comic/composition/catalog.ts): ${withdraw.join(', ')}`
      : '\nEvery family followed its cells often enough: CELLS_WITHDRAWN stays as it is.'
  );
}

// Runs only as the entry point (`npx tsx server/scripts/layoutEval.ts`), never on import.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(String((err as Error)?.message || err));
    process.exitCode = 1;
  });
}
