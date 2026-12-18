// DEV ONLY: the direct-it-with-pictures eval (VIS-4, docs/features/direct.md § Show it with a drawing; owner decision 22).
// It SPENDS on the owner's own key; it never runs in CI and never reads a platform key. Agents and CI never run it.
//
//   npx tsx server/scripts/directEval.ts --spend [--models <id,id>] [--takes 3] [--write]
//
// Needs the owner's own key in DIRECT_EVAL_OPENROUTER_KEY or DIRECT_EVAL_GEMINI_KEY (a BYOK key they pay for). It
// refuses to start without --spend, without one of those, or when CI is set (evalGuard, tested in directEval.test.ts).
//
// For each candidate image model: synthetic one-panel pages of an invented fox (never a person), each directed with one
// thing the Panel sheet can say — a shot, an angle, a light, the pose figure (as words and as the POSE GUIDE image the
// studio renders), or a doodle sent as a SKETCH GUIDE — compiled by the real compilePage with COMIC_DRAW_GUIDES on, and
// read back by the real page check (the longer check with framing and acting, and the guide-marks rule). It reports, per
// model and pick: how often the drawing followed it (followed.ts: yes, close, missed), the pose-match rate (the figure's
// facing as the check read it), how many pages show stray guide lines or a stick figure, refusals and what it cost.
// With --write it records the measured rates beside the bars COMIC_DRAW_GUIDES waits on (pose match at least 70%, stray
// lines on 2% of pages or fewer) in server/scripts/__fixtures__/directEval.thresholds.json; switching the flag to all is
// the owner's step.

import { pathToFileURL } from 'node:url';

/** The owner's own keys (BYOK). Never a platform key. */
export const EVAL_KEY_ENV = 'DIRECT_EVAL_OPENROUTER_KEY';
export const EVAL_GEMINI_KEY_ENV = 'DIRECT_EVAL_GEMINI_KEY';

/** COMIC_DRAW_GUIDES goes to everyone once the figure is followed this often and guide lines stray this rarely. */
export const POSE_MATCH_BAR = 0.7;
export const STRAY_BAR = 0.02;

export type EvalGuard = { ok: true; keys: { openrouter?: string; gemini?: string } } | { ok: false; reason: string };

/** Whether the eval may start: --spend, not CI, and the owner's own key. Pure (tested); main() exits on a refusal. */
export const evalGuard = (argv: readonly string[], env: Readonly<Record<string, string | undefined>>): EvalGuard => {
  if (!argv.includes('--spend')) return { ok: false, reason: 'This eval spends on your own key. Run it again with --spend to go ahead.' };
  if (env.CI) return { ok: false, reason: 'The direct eval never runs in CI.' };
  const openrouter = (env[EVAL_KEY_ENV] || '').trim();
  const gemini = (env[EVAL_GEMINI_KEY_ENV] || '').trim();
  if (!openrouter && !gemini) return { ok: false, reason: `Set ${EVAL_KEY_ENV} or ${EVAL_GEMINI_KEY_ENV} to your own key (BYOK). Nothing was run.` };
  return { ok: true, keys: { ...(openrouter ? { openrouter } : {}), ...(gemini ? { gemini } : {}) } };
};

/** One model × pick: the takes drawn and how they came out. */
export interface PickRow {
  model: string;
  pick: string;
  takes: number;
  yes: number;
  close: number;
  missed: number;
  /** Takes the check could not judge for this pick (no reading of it). */
  unread: number;
  /** Takes with stray guide lines, scribbles or a stick figure in the art. */
  stray: number;
  refused: number;
  failed: number;
  usd: number;
}

export interface EvalThresholds {
  /** The share of figure takes whose facing was followed (yes), over every model; null when none was read. */
  poseMatch: number | null;
  /** The share of guided takes (a figure or a doodle) with stray guide lines; null when none was drawn. */
  stray: number | null;
  poseMatchBar: number;
  strayBar: number;
  /** Both bars are met: the owner may switch COMIC_DRAW_GUIDES to all. */
  ready: boolean;
  takes: number;
}

/** The rates the flag waits on, from the rows. Pure (tested). */
export const thresholdsOf = (rows: readonly PickRow[]): EvalThresholds => {
  const figures = rows.filter((r) => r.pick === 'pose:figure');
  const read = figures.reduce((n, r) => n + r.yes + r.close + r.missed, 0);
  const matched = figures.reduce((n, r) => n + r.yes, 0);
  const guided = rows.filter((r) => r.pick === 'pose:figure' || r.pick === 'doodle');
  const drawn = guided.reduce((n, r) => n + r.takes - r.refused - r.failed, 0);
  const stray = guided.reduce((n, r) => n + r.stray, 0);
  const poseMatch = read ? matched / read : null;
  const strayRate = drawn ? stray / drawn : null;
  return {
    poseMatch,
    stray: strayRate,
    poseMatchBar: POSE_MATCH_BAR,
    strayBar: STRAY_BAR,
    ready: poseMatch !== null && strayRate !== null && poseMatch >= POSE_MATCH_BAR && strayRate <= STRAY_BAR,
    takes: rows.reduce((n, r) => n + r.takes, 0)
  };
};

/** Words the page check uses when guide marks were left in the art (vision.ts GUIDE_MARKS_RUBRIC). */
export const STRAY_RE = /stray guide|guide lines?|stick figure|scribbl|rough sketch|red circles?/i;

const value = (argv: readonly string[], name: string) => {
  const at = argv.indexOf(`--${name}`);
  return at >= 0 ? argv[at + 1] : undefined;
};

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const guard = evalGuard(argv, process.env);
  if (guard.ok === false) {
    console.error(guard.reason);
    process.exitCode = 1;
    return;
  }
  // Heavy modules load only once the guard says yes (the test imports this file for the guard alone).
  const { writeFileSync, mkdirSync } = await import('node:fs');
  const { dirname, resolve } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const { default: sharp } = await import('sharp');
  const { createEmptyDoc, emptyRender, normalizeDoc } = await import('../../shared/comic/doc.js');
  const { getImageModel, TIER_PRESETS } = await import('../../shared/comic/models.js');
  const { faceFigure, packFigure, poseWords, presetFigure } = await import('../../shared/comic/direct/pose/skeleton.js');
  const { followedOf } = await import('../../shared/comic/direct/followed.js');
  const { compilePage, pageLayoutBoxes, POSE_REFERENCE_PREFIX, SKETCH_GUIDE_INSTRUCTION } = await import('../src/comic/prompts.js');
  const { renderPoseGuide } = await import('../src/comic/direct/poseGuide.js');
  const { createImageGenerator, looksLikeRefusal } = await import('../src/comic/imageClient.js');
  const { createLlmClient } = await import('../src/comic/llm.js');
  const { analyzePageRender } = await import('../src/comic/vision.js');
  type ComicDoc = ReturnType<typeof createEmptyDoc>;

  const keys = {
    ...(guard.keys.openrouter ? { openrouter: { key: guard.keys.openrouter, byok: true } } : {}),
    ...(guard.keys.gemini ? { gemini: { key: guard.keys.gemini, byok: true } } : {})
  };
  const takes = Math.max(1, Math.min(8, Number(value(argv, 'takes')) || 3));
  const models = (value(argv, 'models') || TIER_PRESETS.standard.model).split(',').map((m) => m.trim()).filter(Boolean);
  const images = createImageGenerator(keys);
  const llm = createLlmClient(keys);
  const rows: PickRow[] = [];

  type Case = { pick: string; picks: string[]; edit: (doc: ComicDoc) => void; doodle?: boolean };
  const FOX = 'c_fox';
  const cases: Case[] = [
    { pick: 'shot:close_up', picks: ['shot:close_up'], edit: (d) => Object.assign(d.pages[0].panels[0], { shot: 'close_up', userSet: { camera: true } }) },
    { pick: 'shot:wide', picks: ['shot:wide'], edit: (d) => Object.assign(d.pages[0].panels[0], { shot: 'wide', userSet: { camera: true } }) },
    { pick: 'angle:low', picks: ['angle:low'], edit: (d) => Object.assign(d.pages[0].panels[0], { angle: 'low angle', userSet: { camera: true } }) },
    { pick: 'mood:night', picks: ['mood:night'], edit: (d) => Object.assign(d.pages[0].panels[0], { mood: 'night', userSet: { mood: true } }) },
    ...(['left', 'right'] as const).map((facing) => ({
      pick: 'pose:figure',
      picks: ['pose:figure'],
      edit: (d: ComicDoc) => {
        const figure = faceFigure(presetFigure(facing === 'left' ? 'wave' : 'run'), facing);
        Object.assign(d.pages[0].panels[0], { direction: { cast: { [FOX]: { pose: poseWords(figure), poseGuide: packFigure(figure) } }, by: 'user' }, userSet: { people: true } });
      }
    })),
    { pick: 'doodle', picks: [], doodle: true, edit: (d) => Object.assign(d.pages[0].panels[0], { action: 'The fox flies a kite shaped like the SKETCH GUIDE over the hill.' }) }
  ];

  /** A synthetic one-panel page: an invented fox on a hill (invented words, no person). */
  const baseDoc = (): ComicDoc => {
    const doc = normalizeDoc(createEmptyDoc('direct_eval', 'The Fox and the Hill', 0));
    doc.cast = [{ id: FOX, name: 'Pip', kind: 'animal', tier: 'lead', look: { summary: 'A small red fox with a white-tipped tail and a blue scarf' } } as ComicDoc['cast'][number]];
    doc.pages = [{ id: 'pg1', n: 1, summary: '', layout: '', panels: [{ id: 'p1', n: 1, size: 'splash', shot: 'full', action: 'Pip stands on a green hill under a wide sky.', castIds: [FOX], lines: [] }], render: emptyRender(), balloons: [] }];
    doc.format = { ...doc.format, lettering: 'overlay', pageCount: 1 };
    return doc;
  };
  // A kite-shaped doodle (black strokes on white), as Draw it would send.
  const doodleUrl = `data:image/png;base64,${(
    await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#fff"/><path d="M256 60 L380 220 L256 400 L132 220 Z M256 400 C240 450 280 470 250 500" fill="none" stroke="#000" stroke-width="10" stroke-linecap="round"/></svg>'))
      .png()
      .toBuffer()
  ).toString('base64')}`;

  for (const modelId of models) {
    const spec = getImageModel(modelId);
    if (!spec) {
      console.warn(`skip ${modelId}: not in the registry`);
      continue;
    }
    for (const c of cases) {
      const row = rows.find((r) => r.model === spec.nickname && r.pick === c.pick) ?? { model: spec.nickname, pick: c.pick, takes: 0, yes: 0, close: 0, missed: 0, unread: 0, stray: 0, refused: 0, failed: 0, usd: 0 };
      if (!rows.includes(row)) rows.push(row);
      const doc = baseDoc();
      c.edit(doc);
      const page = doc.pages[0];
      const compiled = compilePage(doc, page, { poseGuides: true });
      const references: { label: string; dataUrl: string }[] = [];
      for (const r of compiled.references) {
        if (!r.path.startsWith(POSE_REFERENCE_PREFIX)) continue; // the fox has no sheet: only guides are sent
        const url = await renderPoseGuide(page.panels[0].direction?.cast?.[FOX]?.poseGuide, compiled.aspect, pageLayoutBoxes(doc, page)[0]);
        if (url) references.push({ label: r.label, dataUrl: url });
      }
      let prompt = compiled.prompt;
      if (c.doodle) {
        references.push({ label: 'SKETCH GUIDE for panel 1', dataUrl: doodleUrl });
        prompt += `\nImage ${references.length} — SKETCH GUIDE for panel 1. ${SKETCH_GUIDE_INSTRUCTION}`;
      }
      for (let t = 1; t <= takes; t += 1) {
        row.takes += 1;
        try {
          const result = await images({ spec, resolution: compiled.resolution, aspect: compiled.aspect, prompt, references, singleRequest: true });
          row.usd += result.costUsd ?? 0;
          const check = await analyzePageRender({ doc, page, dataUrl: result.dataUrl, llm, qcV2: { framing: true }, guided: true });
          if ((check.qc?.issues ?? []).some((i: string) => STRAY_RE.test(i))) row.stray += 1;
          if (!c.picks.length) continue;
          const read = { shot: check.read?.framing?.[0]?.shot, acting: (check.read?.acting ?? []).map((a) => ({ castId: a.castId, expression: a.expression, gaze: a.gaze, facing: a.facing, side: a.side })) };
          const items = followedOf(doc, page.panels[0], c.picks, read);
          if (!items.length) row.unread += 1;
          for (const item of items) row[item.result] += 1;
          console.log(`  ${spec.nickname} ${c.pick} ${t}: ${items.map((i) => i.result).join(',') || 'unread'}`);
        } catch (err) {
          const message = String((err as Error)?.message || err);
          if (looksLikeRefusal(message) || /safety|refus|blocked/i.test(message)) row.refused += 1;
          else row.failed += 1;
          console.warn(`  ${spec.nickname} ${c.pick} ${t}: ${looksLikeRefusal(message) ? 'refused' : 'failed'}`);
        }
      }
    }
  }

  const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '—');
  console.log('\nmodel                         pick            takes   yes  close missed unread  stray refused failed     cost');
  for (const r of rows) {
    const judged = r.yes + r.close + r.missed;
    console.log(
      [r.model.padEnd(28), r.pick.padEnd(14), String(r.takes).padStart(6), pct(r.yes, judged).padStart(5), pct(r.close, judged).padStart(6), pct(r.missed, judged).padStart(6), String(r.unread).padStart(6), String(r.stray).padStart(6), pct(r.refused, r.takes).padStart(7), String(r.failed).padStart(6), `$${r.usd.toFixed(3)}`.padStart(8)].join(' ')
    );
  }
  const t = thresholdsOf(rows);
  console.log(`\nPose match ${t.poseMatch === null ? '—' : pct(t.poseMatch, 1)} (bar ${pct(POSE_MATCH_BAR, 1)}), stray guide lines ${t.stray === null ? '—' : pct(t.stray, 1)} (bar ${pct(STRAY_BAR, 1)}).`);
  console.log(t.ready ? 'Both bars are met: COMIC_DRAW_GUIDES can go to all (the owner’s step).' : 'Keep COMIC_DRAW_GUIDES at admins.');
  if (argv.includes('--write')) {
    const out = resolve(dirname(fileURLToPath(import.meta.url)), '__fixtures__/directEval.thresholds.json');
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${JSON.stringify({ ...t, models, measuredAt: new Date().toISOString().slice(0, 10) }, null, 2)}\n`);
    console.log(`Wrote ${out}`);
  }
}

// Runs only as the entry point (`npx tsx server/scripts/directEval.ts`), never on import.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(String((err as Error)?.message || err));
    process.exitCode = 1;
  });
}
