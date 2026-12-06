// DEV ONLY: the same-hand eval (STY-3, docs/features/style-from-drawings.md § Same hand). It SPENDS on the owner's own
// key; it never runs in CI and never reads a platform key. Agents and CI never run it.
//
//   npx tsx server/scripts/styleEval.ts --spend [--models <id,id>] [--pages 4] [--media marker_crayon,ink_pen]
//
// Needs the owner's own key in STYLE_EVAL_OPENROUTER_KEY or STYLE_EVAL_GEMINI_KEY (a BYOK key they pay for). It refuses
// to start without --spend, without one of those, or when CI is set (evalGuard, tested in styleEval.test.ts).
//
// For each candidate image model and each synthetic medium (seeded generated drawings, never a person's drawing): the
// set is 4 drawings in that medium, measured as the studio measures them (bands, centre, palette); the page prompt is
// the real compilePage of a comic those drawings lead (Exactly like mine), with the drawings sent as THE ARTIST'S OWN
// DRAWING n. Each drawn page is measured ($0, the shared styleFit) and goes through the real page check with the best
// drawing beside it (the sameHand answer). It reports, per model and medium: the pass rate of the rule the studio uses
// (STYLE_PASS: fit and sameHand), the mean fit and sameHand, the flags seen, the refusal rate, and what it cost. These
// numbers freeze the thresholds before a release; change both together, never one.

import { pathToFileURL } from 'node:url';
import type { QcStyle } from '../../shared/comic/doc.js';
import { stylePasses } from '../../shared/comic/style/thresholds.js';

/** The owner's own keys (BYOK). Never a platform key. */
export const EVAL_KEY_ENV = 'STYLE_EVAL_OPENROUTER_KEY';
export const EVAL_GEMINI_KEY_ENV = 'STYLE_EVAL_GEMINI_KEY';

export type EvalGuard = { ok: true; keys: { openrouter?: string; gemini?: string } } | { ok: false; reason: string };

/** Whether the eval may start: --spend, not CI, and the owner's own key. Pure (tested); main() exits on a refusal. */
export const evalGuard = (argv: readonly string[], env: Readonly<Record<string, string | undefined>>): EvalGuard => {
  if (!argv.includes('--spend')) return { ok: false, reason: 'This eval spends on your own key. Run it again with --spend to go ahead.' };
  if (env.CI) return { ok: false, reason: 'The same-hand eval never runs in CI.' };
  const openrouter = (env[EVAL_KEY_ENV] || '').trim();
  const gemini = (env[EVAL_GEMINI_KEY_ENV] || '').trim();
  if (!openrouter && !gemini) return { ok: false, reason: `Set ${EVAL_KEY_ENV} or ${EVAL_GEMINI_KEY_ENV} to your own key (BYOK). Nothing was run.` };
  return { ok: true, keys: { ...(openrouter ? { openrouter } : {}), ...(gemini ? { gemini } : {}) } };
};

/** One drawn page's verdict by the studio's own rule (a page the check never answered is judged on its fit alone). */
export const evalPasses = (check: QcStyle): boolean => stylePasses(check, { fitOnly: check.sameHand === undefined }) === true;

const value = (argv: readonly string[], name: string) => {
  const at = argv.indexOf(`--${name}`);
  return at >= 0 ? argv[at + 1] : undefined;
};

interface Row {
  model: string;
  medium: string;
  pages: number;
  passed: number;
  refused: number;
  failed: number;
  fit: number[];
  sameHand: number[];
  flags: Record<string, number>;
  usd: number;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const guard = evalGuard(argv, process.env);
  if (!guard.ok) {
    console.error(guard.reason);
    process.exitCode = 1;
    return;
  }
  // Heavy modules load only once the guard says yes (the test imports this file for the guard alone).
  const { default: sharp } = await import('sharp');
  const { createEmptyDoc, normalizeDoc } = await import('../../shared/comic/doc.js');
  const { bandsOf, centreOf, measureStyle } = await import('../../shared/comic/style/fingerprint.js');
  const { styleFit } = await import('../../shared/comic/style/styleFit.js');
  const { profileKeyOf } = await import('../../shared/comic/style/sampleSet.js');
  const { SYNTH_MEDIA, synthStyle } = await import('../../shared/comic/style/__fixtures__/synthStyles.js');
  const { getImageModel, nearestAspect, nearestResolution, TIER_PRESETS } = await import('../../shared/comic/models.js');
  const { compilePage } = await import('../src/comic/prompts.js');
  const { createImageGenerator, looksLikeRefusal } = await import('../src/comic/imageClient.js');
  const { createLlmClient } = await import('../src/comic/llm.js');
  const { analyzePageRender } = await import('../src/comic/vision.js');
  const { qcStyleFrom } = await import('../src/comic/style/pageCheck.js');
  const { decodeRgba } = await import('../src/comic/handmade/flatten.js');
  const { MEASURE_LONG } = await import('../../shared/comic/style/fingerprint.js');
  type Rgba = ReturnType<typeof synthStyle>;
  type ComicDoc = ReturnType<typeof createEmptyDoc>;

  const png = async (img: Rgba) =>
    `data:image/png;base64,${(await sharp(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength), { raw: { width: img.w, height: img.h, channels: 4 } }).png().toBuffer()).toString('base64')}`;

  const keys = {
    ...(guard.keys.openrouter ? { openrouter: { key: guard.keys.openrouter, byok: true } } : {}),
    ...(guard.keys.gemini ? { gemini: { key: guard.keys.gemini, byok: true } } : {})
  };
  const pagesPer = Math.max(1, Math.min(12, Number(value(argv, 'pages')) || 4));
  const media = (value(argv, 'media') || SYNTH_MEDIA.join(',')).split(',').map((m) => m.trim()).filter((m): m is (typeof SYNTH_MEDIA)[number] => (SYNTH_MEDIA as readonly string[]).includes(m));
  const models = (value(argv, 'models') || [TIER_PRESETS.standard.model, TIER_PRESETS.pro.model].join(',')).split(',').map((m) => m.trim()).filter(Boolean);
  const images = createImageGenerator(keys);
  const llm = createLlmClient(keys);
  const rows: Row[] = [];

  /** A synthetic comic its drawings lead (Exactly like mine), one page of invented words. */
  const ledDoc = async (medium: (typeof SYNTH_MEDIA)[number]): Promise<{ doc: ComicDoc; drawings: Map<string, string> }> => {
    const set = [1, 2, 3, 4].map((seed) => synthStyle({ medium, seed }));
    const fps = await Promise.all(set.map((img) => measureStyle(img)));
    const paths = set.map((_, i) => `eval/${medium}/d${i + 1}.png`);
    const drawings = new Map<string, string>();
    for (let i = 0; i < set.length; i += 1) drawings.set(paths[i], await png(set[i]));
    const refs = paths.map((path, i) => ({ path, source: 'upload' as const, at: 0, w: set[i].w, h: set[i].h, photo: false, ...(i === 0 ? { best: true as const } : {}) }));
    const base = normalizeDoc(createEmptyDoc(`style_eval_${medium}`, 'The Kite Day', 0));
    const doc: ComicDoc = {
      ...base,
      style: {
        ...base.style,
        spec: '',
        presetId: undefined,
        lead: 'samples',
        strength: 'exact',
        refs,
        profile: { v: 1, key: profileKeyOf(refs), status: 'measured', at: 0, samples: paths, bands: bandsOf(fps), centre: centreOf(fps), palette: [...new Set(fps.flatMap((f) => f.palette))].slice(0, 8) }
      },
      pages: [
        {
          id: 'pg1',
          n: 1,
          summary: '',
          layout: 'Row 1: one wide panel. Row 2: two equal panels.',
          panels: [
            { id: 'p1', n: 1, size: 'wide', shot: 'full', action: 'A small fox runs up a green hill with a kite.', castIds: [], lines: [] },
            { id: 'p2', n: 2, size: 'medium', shot: 'medium', action: 'The kite rises into the sky.', castIds: [], lines: [] },
            { id: 'p3', n: 3, size: 'medium', shot: 'close_up', action: 'The fox smiles up at the kite.', castIds: [], lines: [] }
          ],
          render: { status: 'none', history: [] },
          balloons: []
        }
      ]
    };
    return { doc, drawings };
  };

  for (const id of models) {
    const spec = getImageModel(id);
    if (!spec) {
      console.warn(`skip ${id}: not in the registry`);
      continue;
    }
    for (const medium of media) {
      const { doc, drawings } = await ledDoc(medium);
      const profile = doc.style.profile!;
      const best = drawings.get(profile.samples[0])!;
      const row: Row = { model: spec.nickname, medium, pages: 0, passed: 0, refused: 0, failed: 0, fit: [], sameHand: [], flags: {}, usd: 0 };
      for (let take = 1; take <= pagesPer; take += 1) {
        const compiled = compilePage(doc, doc.pages[0], { storyFixes: true, styleSamples: true });
        const references = compiled.references.flatMap((r) => {
          const dataUrl = drawings.get(r.path);
          return dataUrl ? [{ label: r.label, dataUrl, ...(r.sample ? { sample: true as const } : {}) }] : [];
        });
        row.pages += 1;
        try {
          const result = await images({ spec, resolution: nearestResolution(spec, '2K'), aspect: nearestAspect(spec, '2:3'), prompt: compiled.prompt, references, singleRequest: true });
          row.usd += result.costUsd ?? 0;
          const bytes = Buffer.from(result.dataUrl.split(',')[1] ?? '', 'base64');
          const fp = await measureStyle(await decodeRgba(bytes, MEASURE_LONG * 2));
          const fit = styleFit(fp, profile.bands!, { strength: 'exact', ...(profile.centre ? { centre: profile.centre } : {}), ...(profile.palette?.length ? { palette: profile.palette } : {}) });
          let answer: Parameters<typeof qcStyleFrom>[1];
          try {
            const check = await analyzePageRender({ doc, page: doc.pages[0], dataUrl: result.dataUrl, llm, style: { sample: best, inspired: false } });
            answer = check.style;
            row.usd += check.costUsd ?? 0;
          } catch (err) {
            console.warn(`  page check failed (${String((err as Error)?.message).slice(0, 80)})`);
          }
          const merged = qcStyleFrom(fit, answer);
          row.fit.push(fit.score);
          if (merged.sameHand !== undefined) row.sameHand.push(merged.sameHand);
          for (const f of fit.flags) row.flags[f] = (row.flags[f] ?? 0) + 1;
          if (evalPasses(merged)) row.passed += 1;
          console.log(`  ${spec.nickname} ${medium} ${take}: fit ${fit.score.toFixed(2)}${merged.sameHand !== undefined ? `, same hand ${merged.sameHand.toFixed(2)}` : ''}${fit.flags.length ? ` (${fit.flags.join(', ')})` : ''}`);
        } catch (err) {
          const message = String((err as Error)?.message || err);
          if (looksLikeRefusal(message) || /safety|refus|blocked/i.test(message)) row.refused += 1;
          else row.failed += 1;
          console.warn(`  ${spec.nickname} ${medium} ${take}: ${looksLikeRefusal(message) ? 'refused' : 'failed'}`);
        }
      }
      rows.push(row);
    }
  }

  const mean = (v: number[]) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : NaN);
  console.log('\nmodel                         medium          pages  pass   fit   same hand  refused  failed   cost      flags');
  for (const r of rows) {
    console.log(
      [
        r.model.padEnd(28),
        r.medium.padEnd(15),
        String(r.pages).padStart(6),
        `${Math.round((r.passed / Math.max(1, r.pages)) * 100)}%`.padStart(6),
        mean(r.fit).toFixed(2).padStart(6),
        (r.sameHand.length ? mean(r.sameHand).toFixed(2) : '—').padStart(11),
        `${Math.round((r.refused / Math.max(1, r.pages)) * 100)}%`.padStart(9),
        String(r.failed).padStart(7),
        `$${r.usd.toFixed(3)}`.padStart(8),
        ` ${Object.entries(r.flags).map(([f, n]) => `${f}×${n}`).join(', ') || '—'}`
      ].join(' ')
    );
  }
}

// Runs only as the entry point (`npx tsx server/scripts/styleEval.ts`), never on import.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(String((err as Error)?.message || err));
    process.exitCode = 1;
  });
}
