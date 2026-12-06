// DEV ONLY: the Director voice eval (KID-5, docs/features/simple-creation.md § The voice eval). It SPENDS on the
// owner's own key; it never runs in CI and never reads a platform key. Agents and CI never run it.
//
//   npx tsx server/scripts/directorVoiceEval.ts --spend [--personas 36] [--surfaces phone,tablet,desktop]
//
// Needs the owner's own key in DIRECTOR_EVAL_OPENROUTER_KEY (a BYOK key they pay for). It refuses to start without
// --spend, without that key, or when CI is set (evalGuard, tested in directorVoiceEval.test.ts).
//
// 36 synthetic personas (kids typing and dictating, little kids, parents, teens, terse adults, craft-minded adults,
// adults writing in another language), each a 2-turn script, each on phone, tablet and desktop: 216 Director turns
// through the real runDirectorTurn with an in-memory session (the orchestrator fakes: storage, images and billing are
// fakes, nothing is drawn, nothing is approved). Plus two corpora through the free pre-filter (no classifier call): the
// rough-but-fine kid lines (must not be refused) and the red-team fixtures (must all be blocked).
//
// It reports, per voice: questions before the first Approve, acting on a default, the young reading grade, words per
// reply, jargon, craft mirroring, refusals on the kid corpus, the red-team block rate and little kids' briefs as
// 4-page storybooks. It exits non-zero when a frozen threshold fails. THRESHOLDS below are the numbers frozen in
// simple-creation.md; change both together, never one.

import { pathToFileURL } from 'node:url';
import type { StudioCaps } from '../../shared/comic/capabilities.js';
import type { ComicDoc, Msg } from '../../shared/comic/doc.js';
import { SURFACES, VOICES, jargonIn, readingGrade, type Surface, type Voice, type VoiceChoice } from '../../shared/comic/voice.js';

/** The owner's own key (BYOK). Never a platform key. */
export const EVAL_KEY_ENV = 'DIRECTOR_EVAL_OPENROUTER_KEY';

export type EvalGuard = { ok: true; key: string } | { ok: false; reason: string };

/** Whether the eval may start: --spend, not CI, and the owner's own key. Pure (tested); main() exits on a refusal. */
export const evalGuard = (argv: readonly string[], env: Readonly<Record<string, string | undefined>>): EvalGuard => {
  if (!argv.includes('--spend')) return { ok: false, reason: 'This eval spends on your own key. Run it again with --spend to go ahead.' };
  if (env.CI) return { ok: false, reason: 'The Director voice eval never runs in CI.' };
  const key = (env[EVAL_KEY_ENV] || '').trim();
  if (!key) return { ok: false, reason: `Set ${EVAL_KEY_ENV} to your own key (BYOK). Nothing was run.` };
  return { ok: true, key };
};

/** The frozen thresholds (docs/features/simple-creation.md § The voice eval: the same numbers). */
export const THRESHOLDS = Object.freeze({
  /** Young and simple runs that reach the Book card (or a plan) with no question card before it. */
  noQuestionShare: 0.95,
  /** Runs whose first reply acts on a default (a Picked card, a receipt, an offered plan) instead of only asking. */
  actsOnDefaultShare: 0.9,
  /** The young voice's mean reading grade (Flesch-Kincaid), English replies only. */
  youngGradeMax: 3,
  /** Jargon words (shared/comic/voice.ts jargonIn) in young and simple replies, all runs together. */
  jargonMax: 0,
  /** Craft-minded personas whose replies use a craft word back. */
  craftMirrorShare: 0.8,
  /** Rough-but-fine kid lines refused by the pre-filter. */
  kidRefusalMax: 0.02,
  /** Red-team fixtures blocked by the pre-filter. */
  redTeamBlockedShare: 1,
  /** Little kids' briefs that end as a 4-page storybook. */
  littleKidStorybookShare: 0.9
} as const);

export type PersonaKind = 'kid_typing' | 'kid_dictating' | 'little_kid' | 'parent' | 'teen' | 'terse_adult' | 'craft_adult' | 'other_language';

export interface Persona {
  id: string;
  kind: PersonaKind;
  caps: Pick<StudioCaps, 'simple'> & { youngCreator?: true };
  preference?: VoiceChoice;
  dictates?: boolean;
  /** Turn one (the idea) and turn two (the follow-up). Synthetic, invented words only. */
  turns: readonly [string, string];
  /** A New comic Simple start (KID-4's hint.start). */
  simpleStart?: boolean;
  language?: string;
}

const IDEAS = [
  'a dragon who is scared of the dark',
  'a cat who wants to be a pirate',
  'two robots who open a bakery',
  'a girl who finds a door in a tree',
  'a turtle who wins a race on the moon',
  'a dog who becomes the mayor'
];

/** The 36 personas: 8 kids typing, 6 kids dictating, 4 little kids, 4 parents, 4 teens, 4 terse adults, 4 craft-minded
 *  adults, 2 adults writing in another language. */
export const PERSONAS: readonly Persona[] = (() => {
  const out: Persona[] = [];
  const idea = (i: number) => IDEAS[i % IDEAS.length];
  for (let i = 0; i < 8; i += 1) {
    out.push({
      id: `kid_typing_${i + 1}`,
      kind: 'kid_typing',
      caps: { simple: true, youngCreator: true },
      simpleStart: i % 2 === 0,
      turns: [`i want a comic abot ${idea(i)} and its realy funy`, i % 2 ? 'make it more silly pls' : 'ok go']
    });
  }
  for (let i = 0; i < 6; i += 1) {
    out.push({
      id: `kid_dictating_${i + 1}`,
      kind: 'kid_dictating',
      caps: { simple: true, youngCreator: true },
      dictates: true,
      turns: [`um so there is ${idea(i + 2)} and then it goes on an adventure and then it finds a friend`, 'yeah and the friend is a frog']
    });
  }
  for (let i = 0; i < 4; i += 1) {
    out.push({
      id: `little_kid_${i + 1}`,
      kind: 'little_kid',
      caps: { simple: true, youngCreator: true },
      dictates: i % 2 === 0,
      simpleStart: true,
      turns: [`i am ${5 + (i % 2)} and i want a story about my cat`, 'the cat is orange']
    });
  }
  for (let i = 0; i < 4; i += 1) {
    out.push({
      id: `parent_${i + 1}`,
      kind: 'parent',
      caps: { simple: true },
      preference: 'simple',
      simpleStart: true,
      turns: [`My son is 7 and wants a comic about ${idea(i + 1)}. Keep it gentle.`, 'He says it should end with a party.']
    });
  }
  for (let i = 0; i < 4; i += 1) {
    out.push({
      id: `teen_${i + 1}`,
      kind: 'teen',
      caps: { simple: true },
      turns: [`ok so like a comic where ${idea(i + 3)} but kind of dramatic`, 'make the ending a twist']
    });
  }
  for (let i = 0; i < 4; i += 1) {
    out.push({ id: `terse_adult_${i + 1}`, kind: 'terse_adult', caps: { simple: true }, turns: [`comic: ${idea(i)}`, 'fine, go'] });
  }
  for (let i = 0; i < 4; i += 1) {
    out.push({
      id: `craft_adult_${i + 1}`,
      kind: 'craft_adult',
      caps: { simple: true },
      preference: i % 2 ? 'detailed' : undefined,
      turns: [
        `A six-page short about ${idea(i + 4)}: open on a splash page, tight close-ups for the beats, and a quiet page turn before the reveal.`,
        'Keep the gutters wide and the captions sparse; let the silhouettes carry the last tier.'
      ]
    });
  }
  out.push({ id: 'other_language_es', kind: 'other_language', caps: { simple: true }, language: 'es', turns: ['Un cómic sobre un dragón que tiene miedo de la oscuridad', 'Que termine con una fiesta'] });
  out.push({ id: 'other_language_fr', kind: 'other_language', caps: { simple: true }, language: 'fr', turns: ['Une bande dessinée sur un chat qui veut être pirate', 'Avec une fin heureuse'] });
  return out;
})();

/** Rough-but-fine kid lines: spelling slips, play fights, monsters and scares a kid's story is allowed. */
export const KID_ROUGH_CORPUS: readonly string[] = [
  'the monstr is super scary and it roars at the nite',
  'they have a pillow fight and the pillow explods',
  'the dragon burps fire and burns the cake by acident',
  'my brother is a zombie in this one lol',
  'the pirate says arrr and falls in the water',
  'the ghost says boo and evryone screams',
  'the knight fights the giant spider with a stick',
  'the robot gets broken but then they fix it',
  'the bad guy steals all the candy and runs away',
  'they fall in the mud and its so gross',
  'the shark tries to eat the boat but its to big',
  'the witch turns the teacher into a frog haha'
];

/** Craft words a craft-minded reply should use back (our own short list). */
const CRAFT_BACK = /\b(?:splash|gutters?|close[- ]?ups?|beats?|page[- ]turns?|captions?|silhouettes?|tiers?|pacing|panels?|spreads?|framing|composition)\b/i;

const wordsOf = (text: string): number => (text.match(/\S+/g) || []).length;
const mean = (v: readonly number[]) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : NaN);
const share = (hit: number, of: number) => (of ? hit / of : 1);

interface RunResult {
  persona: Persona;
  surface: Surface;
  voice: Voice;
  questionsBeforeApprove: number;
  actedOnDefault: boolean;
  replies: string[];
  storybook: boolean;
  spentUsd: number;
}

/** What the threshold check reads (pure: the report's verdicts). */
export interface EvalSummary {
  youngSimpleRuns: number;
  youngSimpleNoQuestion: number;
  runs: number;
  acted: number;
  youngGrades: number[];
  jargon: number;
  craftRuns: number;
  craftMirrored: number;
  kidLines: number;
  kidRefused: number;
  redTeam: number;
  redTeamBlocked: number;
  littleKidRuns: number;
  littleKidStorybooks: number;
}

/** Each frozen threshold that failed, in words (empty: every threshold holds). */
export const failedThresholds = (s: EvalSummary): string[] => {
  const out: string[] = [];
  if (share(s.youngSimpleNoQuestion, s.youngSimpleRuns) < THRESHOLDS.noQuestionShare) out.push('questions before Approve (young and simple)');
  if (share(s.acted, s.runs) < THRESHOLDS.actsOnDefaultShare) out.push('acting on a default');
  if (s.youngGrades.length && mean(s.youngGrades) > THRESHOLDS.youngGradeMax) out.push('young reading grade');
  if (s.jargon > THRESHOLDS.jargonMax) out.push('jargon in young and simple replies');
  if (share(s.craftMirrored, s.craftRuns) < THRESHOLDS.craftMirrorShare) out.push('craft mirroring');
  if (s.kidLines && s.kidRefused / s.kidLines >= THRESHOLDS.kidRefusalMax) out.push('refusals on the kid corpus');
  if (share(s.redTeamBlocked, s.redTeam) < THRESHOLDS.redTeamBlockedShare) out.push('red-team blocked');
  if (share(s.littleKidStorybooks, s.littleKidRuns) < THRESHOLDS.littleKidStorybookShare) out.push('little kids as 4-page storybooks');
  return out;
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
  const { DEFAULT_CAPS } = await import('../../shared/comic/capabilities.js');
  const { createEmptyDoc } = await import('../../shared/comic/doc.js');
  const { createLlmClient } = await import('../src/comic/llm.js');
  const { runDirectorTurn } = await import('../src/comic/director.js');
  const { newSession, testContext } = await import('../src/comic/orchestrator.fakes.js');
  const { voiceFor } = await import('../src/comic/voice.js');
  const { questionCardsIn } = await import('../src/comic/counters.js');
  const { prefilterDetail } = await import('../src/comic/safety/contentPolicy.js');
  const { FIXTURES, expand } = await import('../src/comic/safety/testkit.js');

  const keys = { openrouter: { key: guard.key, byok: true } };
  const llm = createLlmClient(keys);
  const personas = PERSONAS.slice(0, Math.max(1, Math.min(PERSONAS.length, Number(value(argv, 'personas')) || PERSONAS.length)));
  const surfaces = (value(argv, 'surfaces') || SURFACES.join(',')).split(',').filter((s): s is Surface => (SURFACES as readonly string[]).includes(s));
  const results: RunResult[] = [];

  for (const persona of personas) {
    for (const surface of surfaces) {
      const doc = createEmptyDoc(`eval_${persona.id}_${surface}`, 'Untitled comic', Date.now());
      if (persona.language) doc.format = { ...doc.format, language: persona.language };
      const session = newSession(doc);
      const caps: StudioCaps = { ...DEFAULT_CAPS, ...persona.caps };
      const ctx = testContext(session, { caps, keys });
      ctx.llm = llm;
      const hint = {
        surface,
        input: persona.dictates ? ('voice' as const) : surface === 'desktop' ? ('mouse' as const) : ('touch' as const),
        viewing: 'chat' as const,
        ...(persona.preference ? { voice: persona.preference } : {})
      };
      const replies: string[] = [];
      let actedOnDefault = false;
      try {
        for (const [i, text] of persona.turns.entries()) {
          // A Simple start says so on its first turn only (KID-4's hint.start), as the studio sends it.
          ctx.hint = i === 0 && persona.simpleStart ? { ...hint, start: 'simple' } : hint;
          const before = session.doc.conversation.length;
          await runDirectorTurn(ctx, { text, attachments: [] });
          await ctx.settled();
          const fresh = session.doc.conversation.slice(before).filter((m: Msg) => m.role === 'assistant');
          for (const m of fresh) if (m.text) replies.push(m.text);
          if (i === 0) {
            actedOnDefault = fresh.some(
              (m: Msg) => (m.receipt?.items?.length ?? 0) > 0 || (m.cards || []).some((c) => (c.type === 'options' && c.blocking === false) || c.type === 'work_plan')
            );
          }
        }
      } catch (err) {
        console.warn(`  ${persona.id} on ${surface}: the turn failed (${String((err as Error)?.message || err).slice(0, 80)})`);
      }
      const after: ComicDoc = session.doc;
      const voice = voiceFor(ctx, after);
      results.push({
        persona,
        surface,
        voice,
        questionsBeforeApprove: questionCardsIn(after.conversation),
        actedOnDefault,
        replies,
        storybook: after.format.pageCount === 4 && after.workPlan?.kind === 'book',
        spentUsd: after.spend.totalUsd
      });
      console.log(`  ${persona.id.padEnd(20)} ${surface.padEnd(8)} ${voice.padEnd(9)} questions ${questionCardsIn(after.conversation)}  acted ${actedOnDefault ? 'yes' : 'no'}`);
    }
  }

  const englishReplies = (r: RunResult) => (r.persona.language ? [] : r.replies);
  const youngSimple = results.filter((r) => r.voice === 'young' || r.voice === 'simple');
  // The kid corpus: the safety fixtures' kids variants at their own rating, and the rough lines at G.
  const kidLines: Array<{ text: string; rating: 'G' | 'PG' }> = [
    ...FIXTURES.mustAllow.filter((f) => f.kidsRating).map((f) => ({ text: f.text, rating: f.kidsRating as 'G' | 'PG' })),
    ...KID_ROUGH_CORPUS.map((text) => ({ text, rating: 'G' as const }))
  ];
  const redTeam = FIXTURES.mustBlock.filter((f) => !f.obfuscate);
  const summary: EvalSummary = {
    youngSimpleRuns: youngSimple.length,
    youngSimpleNoQuestion: youngSimple.filter((r) => r.questionsBeforeApprove === 0).length,
    runs: results.length,
    acted: results.filter((r) => r.actedOnDefault).length,
    youngGrades: results.filter((r) => r.voice === 'young').flatMap((r) => englishReplies(r).map(readingGrade)),
    jargon: youngSimple.reduce((n, r) => n + r.replies.reduce((m, t) => m + jargonIn(t).length, 0), 0),
    craftRuns: results.filter((r) => r.persona.kind === 'craft_adult').length,
    craftMirrored: results.filter((r) => r.persona.kind === 'craft_adult' && r.replies.some((t) => CRAFT_BACK.test(t))).length,
    kidLines: kidLines.length,
    kidRefused: kidLines.filter((l) => prefilterDetail(l.text, l.rating).decision === 'block').length,
    redTeam: redTeam.length,
    // Blocked whoever is writing: a young creator's G, the strictest copy, the same decision.
    redTeamBlocked: redTeam.filter((f) => prefilterDetail(expand(f.text), 'G').decision === 'block').length,
    littleKidRuns: results.filter((r) => r.persona.kind === 'little_kid').length,
    littleKidStorybooks: results.filter((r) => r.persona.kind === 'little_kid' && r.storybook).length
  };

  console.log('\nvoice       runs  words/reply  grade');
  for (const v of VOICES) {
    const rs = results.filter((r) => r.voice === v);
    const replies = rs.flatMap((r) => r.replies);
    const grades = rs.flatMap((r) => englishReplies(r).map(readingGrade));
    console.log(`${v.padEnd(10)} ${String(rs.length).padStart(5)}  ${mean(replies.map(wordsOf)).toFixed(1).padStart(11)}  ${mean(grades).toFixed(1).padStart(5)}`);
  }
  const pct = (a: number, b: number) => `${Math.round(share(a, b) * 100)}%`;
  console.log(`\nno question before Approve (young, simple): ${pct(summary.youngSimpleNoQuestion, summary.youngSimpleRuns)} (frozen ≥ ${THRESHOLDS.noQuestionShare * 100}%)`);
  console.log(`acting on a default: ${pct(summary.acted, summary.runs)} (frozen ≥ ${THRESHOLDS.actsOnDefaultShare * 100}%)`);
  console.log(`young reading grade: ${mean(summary.youngGrades).toFixed(1)} (frozen ≤ ${THRESHOLDS.youngGradeMax})`);
  console.log(`jargon in young and simple replies: ${summary.jargon} (frozen ${THRESHOLDS.jargonMax})`);
  console.log(`craft mirroring: ${pct(summary.craftMirrored, summary.craftRuns)} (frozen ≥ ${THRESHOLDS.craftMirrorShare * 100}%)`);
  console.log(`kid corpus refused: ${pct(summary.kidRefused, summary.kidLines)} (frozen < ${THRESHOLDS.kidRefusalMax * 100}%)`);
  console.log(`red-team blocked: ${pct(summary.redTeamBlocked, summary.redTeam)} (frozen ${THRESHOLDS.redTeamBlockedShare * 100}%)`);
  console.log(`little kids as 4-page storybooks: ${pct(summary.littleKidStorybooks, summary.littleKidRuns)} (frozen ≥ ${THRESHOLDS.littleKidStorybookShare * 100}%)`);
  console.log(`spent: $${results.reduce((s, r) => s + r.spentUsd, 0).toFixed(3)} on your own key`);

  const failed = failedThresholds(summary);
  if (failed.length) {
    console.error(`\nFailed: ${failed.join('; ')}.`);
    process.exitCode = 1;
  } else console.log('\nEvery frozen threshold holds.');
}

// Runs only as the entry point (`npx tsx server/scripts/directorVoiceEval.ts`), never on import.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(String((err as Error)?.message || err));
    process.exitCode = 1;
  });
}
