// The server half of the voices (docs/features/simple-creation.md): the VOICE block, the studio lines and their young
// guard, the voice a turn derives, the stated-age clamp and "talk simpler".

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, newId, type ComicDoc, type Msg } from '../../../shared/comic/doc.js';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { HEARD_LEADS, MODEL_NAME_RE, SURFACES, VOICES, VOICE_SAMPLES, jargonIn, plainCopy, readingGrade, sentencesOf, voiceProfile, type TurnIntent } from '../../../shared/comic/voice.js';
import { DIRECTOR_SYSTEM_PROMPT, failureWords } from './director.js';
import { shortCreditText } from './creditCheck.js';
import { costFormatter } from './costText.js';
import { publishPromptRules } from './tools/publish.js';
import { answersLastOffer } from '../../../shared/comic/voiceDoc.js';
import { routeIntent, voiceIntent } from './intents.js';
import { phaseHint } from './replies.js';
import { FIRST_COMIC_LINES, FIRST_COMIC_PAGES, VOICE_HISTORY, firstComicLine, firstComicVoice, signalTextsOf, statedYoungIn, turnRating, turnVoiceOf, viewingLine, voiceFor, voiceRules } from './voice.js';
import { BOOK_LENGTHS } from '../../../shared/comic/bookShape.js';
import { BALANCED_LINES } from './voice/lines/balanced.js';
import { LINE_POOLS, fillLine, lineVariants, studioLine, variantIndex, type LineKey } from './voice/lines/index.js';
import { YOUNG_LINES, YOUNG_REDIRECT_COPY } from './voice/lines/young.js';
import { fillTitle } from './safety/contentPolicy.js';
import { plannedDoc } from './orchestrator.fakes.js';

/** DIRECTOR_SYSTEM_PROMPT's length at the base this package started from (8cca9b29), before VOICE existed. */
const BASE_PROMPT_CHARS = 4261;
const VOICE_SAMPLES_OF = (voice: (typeof VOICES)[number]): readonly string[] => VOICE_SAMPLES[voice];
const ON: StudioCaps = { ...DEFAULT_CAPS, simple: true };
const OFF: StudioCaps = { ...DEFAULT_CAPS, simple: false };

const msg = (role: Msg['role'], text: string, extra: Partial<Msg> = {}): Msg => ({ id: newId('msg'), role, text, at: Date.now(), ...extra });
const docWith = (texts: string[], patch: Partial<ComicDoc> = {}): ComicDoc => {
  const doc = createEmptyDoc('proj-voice');
  return { ...doc, ...patch, conversation: texts.map((t, i) => msg(i % 2 ? 'assistant' : 'user', t)) };
};

/** Sample vars: a governed price, as costText words it for a person on DreamStream's allowance. */
const SAMPLE_VARS = {
  text: 'a cat in a hat',
  what: '2 pages',
  price: '≈2% of your usage',
  was: '≈1% of your usage',
  on: '',
  pages: '2 pages',
  cast: ', plus 1 new friend',
  name: 'Sunny',
  recap: 'a cat who finds a hat',
  list: 'Mia and her dog',
  pictures: '6 pictures',
  panels: '6 panels',
  first: '',
  err: 'the page was busy.',
  source: 'https://en.wikipedia.org/wiki/Cat',
  book: 'a 4-page picture book',
  asked: 100
};

const placeholders = (template: string): string[] => [...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('VOICE block', () => {
  const intents: TurnIntent[] = ['act', 'discuss', 'side', 'voice'];

  it('is 450 characters or fewer for every voice, surface and intent', () => {
    for (const voice of VOICES)
      for (const surface of SURFACES)
        for (const intent of intents) {
          for (const young of [false, true])
            for (const firstComic of [false, true]) {
              const block = voiceRules(voiceProfile(voice, surface), intent, { young, firstComic });
              expect(block.length, `${voice}/${surface}/${intent}${young ? '/young creator' : ''}${firstComic ? '/first comic' : ''}`).toBeLessThanOrEqual(450);
              expect(block.startsWith(`VOICE (${voice}):`)).toBe(true);
            }
        }
  });

  it('grows the director prompt by 15% or less over the base', () => {
    const longest = Math.max(
      ...VOICES.flatMap((v) => SURFACES.flatMap((s) => intents.flatMap((i) => [false, true].flatMap((young) => [false, true].map((firstComic) => voiceRules(voiceProfile(v, s), i, { young, firstComic }).length)))))
    );
    expect((DIRECTOR_SYSTEM_PROMPT.length + longest) / BASE_PROMPT_CHARS).toBeLessThanOrEqual(1.15);
    // Rules 2, 3 and 8 defer to it.
    expect(DIRECTOR_SYSTEM_PROMPT).toMatch(/2\. Understand out loud as VOICE says/);
    expect(DIRECTOR_SYSTEM_PROMPT).toMatch(/3\. Questions as VOICE says/);
    expect(DIRECTOR_SYSTEM_PROMPT).toMatch(/8\. [^\n]*Length: follow VOICE/);
  });

  it('carries the first comic’s three lines inside VOICE only for a first comic (first-comic-coach.md)', () => {
    // KID-3's shortest book, never a second list of lengths.
    expect(FIRST_COMIC_PAGES).toBe(BOOK_LENGTHS[0]);
    expect(FIRST_COMIC_LINES).toContain(`suggest ${BOOK_LENGTHS[0]} pages`);
    expect(FIRST_COMIC_LINES).toContain('free looks (suggest_presets)');
    expect(FIRST_COMIC_LINES).toContain('explain each step in a sentence');
    for (const voice of VOICES) {
      const first = voiceRules(voiceProfile(voice), 'act', { firstComic: true });
      const usual = voiceRules(voiceProfile(voice), 'act');
      expect(first, voice).toContain(FIRST_COMIC_LINES);
      expect(usual, voice).not.toContain('First comic');
      // One sample reply keeps the voice's example; the rest make room for the three lines.
      expect(first, voice).toContain(`E.g. “${VOICE_SAMPLES_OF(voice)[0]}”`);
      expect(first, voice).not.toContain(VOICE_SAMPLES_OF(voice)[1]);
      // The young-only rules stay whole on a young first-time creator.
      const young = voiceRules(voiceProfile(voice), 'act', { firstComic: true, young: true });
      expect(young, voice).toContain('Never ask for names, age, school or home. Never suggest the Library.');
    }
  });

  it('names only the first-comic offers that fit the comic now: a short book before any page, free looks only when offered', () => {
    const caps = { firstComic: true as const };
    const fresh = { pages: [], handmade: undefined };
    const planned = { pages: [{} as ComicDoc['pages'][number]], handmade: undefined };
    // A new first comic whose look is open: both offers.
    expect(firstComicVoice(caps, fresh, ['ask_user', 'suggest_presets'])).toEqual({ pages: true, looks: true });
    // Samples-led, or the look settled: the library group is not offered, so no preset is named over the person's own
    // drawings (STY-1), and suggest_presets is never asked for when it is not there.
    expect(firstComicVoice(caps, fresh, ['ask_user'])).toEqual({ pages: true, looks: false });
    // A plan already has its length.
    expect(firstComicVoice(caps, planned, ['suggest_presets'])).toEqual({ pages: false, looks: true });
    // A handmade book is the child's own pages, walked on its bench: no first-comic lines at all; nor for anyone else.
    expect(firstComicVoice(caps, { pages: [], handmade: {} as NonNullable<ComicDoc['handmade']> }, ['suggest_presets'])).toBe(false);
    expect(firstComicVoice({}, fresh, ['suggest_presets'])).toBe(false);
    // The words follow the offers; explaining each step always stays.
    expect(firstComicLine({ pages: true, looks: true })).toBe(FIRST_COMIC_LINES);
    expect(firstComicLine({ pages: true })).toBe(`First comic: suggest ${FIRST_COMIC_PAGES} pages; explain each step in a sentence.`);
    expect(firstComicLine({})).toBe('First comic: explain each step in a sentence.');
    const block = voiceRules(voiceProfile('balanced'), 'act', { firstComic: { pages: false, looks: false } });
    expect(block).toContain('First comic: explain each step in a sentence.');
    expect(block).not.toContain('suggest_presets');
    expect(block).not.toContain(`suggest ${FIRST_COMIC_PAGES} pages`);
  });

  it('makes the young voice a friendly art buddy that never asks for personal details or suggests the Library', () => {
    const young = voiceRules(voiceProfile('young'));
    expect(young).toContain('friendly art buddy');
    expect(young).toContain('Never ask for names, age, school or home');
    expect(young).toContain('Never suggest the Library');
    expect(young).toContain('Never ask before Approve');
    for (const voice of ['simple', 'balanced', 'detailed'] as const) expect(voiceRules(voiceProfile(voice))).not.toContain('art buddy');
  });

  it('keeps the young-only rules on a young creator whatever voice they chose (owner decisions #3, #4)', () => {
    for (const voice of ['simple', 'balanced', 'detailed'] as const) {
      const block = voiceRules(voiceProfile(voice), 'act', { young: true });
      expect(block, voice).toContain('Never ask for names, age, school or home');
      expect(block, voice).toContain('Never suggest the Library');
      expect(voiceRules(voiceProfile(voice), 'act'), voice).not.toContain('Never suggest the Library');
    }
    // An under-13 account on Detailed: the turn knows it is young (the voice is not).
    const tv = turnVoiceOf({ caps: { ...ON, youngCreator: true }, hint: { surface: 'desktop', input: 'mouse', viewing: 'chat', voice: 'detailed' } }, createEmptyDoc('p'));
    expect(tv.voice).toBe('detailed');
    expect(tv.young).toBe(true);
    // A young age said in this comic does the same.
    expect(turnVoiceOf({ caps: ON }, { ...createEmptyDoc('p'), settings: { ...createEmptyDoc('p').settings, voice: 'detailed' } }, { text: "I'm 9" }).young).toBe(true);
    expect(turnVoiceOf({ caps: ON }, createEmptyDoc('p'), { text: 'Mia, age 8, finds a dragon' }).young).toBe(false);
  });

  it('gives the discuss budget when talking it through and the shorter one on a phone', () => {
    expect(voiceRules(voiceProfile('balanced', 'desktop'), 'discuss')).toContain('220 words');
    expect(voiceRules(voiceProfile('balanced', 'phone'), 'discuss')).toContain('80 words');
    expect(voiceRules(voiceProfile('balanced', 'desktop'), 'act')).toContain('80 words');
    expect(voiceRules(voiceProfile('young'), 'act')).toContain('25 words');
  });

  it('asks for a short why on turns that change things (the reply’s receipt lists the what)', () => {
    for (const voice of ['balanced', 'detailed'] as const) {
      expect(voiceRules(voiceProfile(voice), 'act'), voice).toContain('Say why you changed it.');
      // Talking it through changes nothing, so no why.
      expect(voiceRules(voiceProfile(voice), 'discuss'), voice).not.toContain('Say why');
      expect(voiceRules(voiceProfile(voice), 'side'), voice).not.toContain('Say why');
    }
    // The voices that never ask say what they chose and why in the same breath.
    for (const voice of ['young', 'simple'] as const) {
      const block = voiceRules(voiceProfile(voice), 'act');
      expect(block, voice).toContain('choose, say what and why, say it can change');
      expect(block, voice).not.toContain('Say why you changed it.');
    }
  });

  it('shows no dollar sign in any sample (a governed person never reads one)', () => {
    for (const voice of VOICES) expect(voiceRules(voiceProfile(voice))).not.toMatch(/\$/);
  });
});

describe('studio lines', () => {
  it('reads variant 0 with no seed', () => {
    expect(studioLine('gate_stale', 'balanced', { what: '2 pages', price: '≈ $0.24', was: '≈ $0.20' })).toBe('Drawing 2 pages now costs ≈ $0.24, not ≈ $0.20. Approve to go ahead.');
    expect(studioLine('gate_added', 'balanced', { what: '6 pages', price: '≈ $0.60', added: 'the cover' })).toBe('Drawing 6 pages costs ≈ $0.60. That includes the cover, which the button left out.');
    expect(studioLine('style_locked', 'balanced', { name: 'Ink' })).toBe('The look is now “Ink”.');
    expect(studioLine('estimate_ready', 'balanced')).toBe('The price is ready. Approve it to start.');
    expect(studioLine('refusal', 'balanced')).toBe('The AI’s filter stopped that one. I can try a gentler version that keeps the idea.');
    expect(phaseHint(createEmptyDoc('p'))).toBe('Tell me about your story. Who is in it, and what happens?');
  });

  it('reads plainly in every voice: no long dash, no studio terms, one “!” at most, no price beside an Approve card', () => {
    const TERMS = /\b(?:sheets?|render\w*|gates?|breakdowns?|tokens?|lock(?:ed|s)?|estimate|plan of work|quoted?)\b/i;
    for (const [voice, pool] of Object.entries(LINE_POOLS)) {
      for (const [key, variants] of Object.entries(pool) as [LineKey, readonly string[]][]) {
        for (const v of variants) {
          const line = `${voice}.${key}: ${v}`;
          expect(v, line).not.toMatch(/[—–]/);
          expect(v, line).not.toMatch(TERMS);
          expect((v.match(/!/g) ?? []).length, line).toBeLessThanOrEqual(1);
          // The card under the reply says the price: only the lines about the price itself name it.
          if (/^(?:gate_(?!stale|added)|plan_|approve_price|estimate_ready)/.test(key)) expect(v, line).not.toContain('{price}');
        }
      }
    }
  });

  it('picks a variant per seed, the same one every time for the same seed', () => {
    const seeds = Array.from({ length: 40 }, (_, i) => `msg_${i}`);
    const picked = new Set(seeds.map((s) => variantIndex('gate_ready', lineVariants('gate_ready', 'balanced').length, s)));
    expect(picked.size).toBeGreaterThan(1);
    for (const s of seeds) expect(studioLine('gate_ready', 'balanced', SAMPLE_VARS, s)).toBe(studioLine('gate_ready', 'balanced', SAMPLE_VARS, s));
  });

  it('drops a missing var with the space before it and never touches the words filled in', () => {
    expect(fillLine('Drawing {what} now', {})).toBe('Drawing now');
    expect(fillLine('I can draw {what} for {price}{on} — tap', { what: 'x', price: 'y' })).toBe('I can draw x for y — tap');
    expect(fillLine('“{name}”.', { name: 'Wait ... what ?' })).toBe('“Wait ... what ?”.');
  });

  it('falls back to the balanced line for a key a voice leaves out', () => {
    expect(lineVariants('companions', 'detailed')).toBe(BALANCED_LINES.companions);
    expect(lineVariants('run_out', 'young')).toBe(YOUNG_LINES.run_out);
  });

  it('keeps the same facts in every variant of every voice', () => {
    // Facts: the placeholders. A young line drops the model ({on}) and reads pictures for panels; nothing else differs.
    const factsOf = (t: string, young: boolean) => placeholders(t).filter((p) => !(young && p === 'on')).map((p) => (p === 'panels' ? 'pictures' : p));
    for (const [voice, pool] of Object.entries(LINE_POOLS)) {
      for (const [key, variants] of Object.entries(pool) as [LineKey, readonly string[]][]) {
        // A key only the young voice has (run_short, model_kept) keeps the facts of its own first variant.
        const want = factsOf((BALANCED_LINES[key] ?? variants)[0], voice === 'young');
        expect(variants.length, `${voice}.${key}`).toBeGreaterThanOrEqual(1);
        for (const v of variants) expect(factsOf(v, voice === 'young'), `${voice}.${key}: ${v}`).toEqual(want);
      }
    }
    // Every balanced key has 2-4 variants (source has one: it is a link).
    for (const [key, variants] of Object.entries(BALANCED_LINES)) if (key !== 'source') expect(variants!.length, key).toBeGreaterThanOrEqual(2);
  });

  describe('young guard', () => {
    // Every variant as a young creator reads it: filled in, then through the kid glossary (what studioLine does).
    const rendered = Object.entries(YOUNG_LINES).flatMap(([key, variants]) => variants!.map((v) => ({ key, line: plainCopy(fillLine(v, SAMPLE_VARS), 'young') })));

    it('covers every key', () => {
      for (const key of Object.keys(BALANCED_LINES)) expect(YOUNG_LINES[key as LineKey], key).toBeDefined();
    });

    it('reads at grade 3.5 or lower, 18 words or fewer a sentence', () => {
      for (const { key, line } of rendered) {
        if (key === 'source' || key === 'heard') continue; // a link, and the child's own words
        expect(readingGrade(line), `${key}: ${line}`).toBeLessThanOrEqual(3.5);
        for (const s of sentencesOf(line)) expect(s.split(/\s+/).filter(Boolean).length, `${key}: ${s}`).toBeLessThanOrEqual(18);
      }
    });

    it('has no studio jargon, no model name and no dollar sign', () => {
      for (const { key, line } of rendered) {
        expect(jargonIn(line), `${key}: ${line}`).toEqual([]);
        expect(line, key).not.toMatch(MODEL_NAME_RE);
        expect(line, key).not.toContain('$');
      }
    });

    it('never opens two lines the same way', () => {
      const openings = rendered.map(({ line }) => line.toLowerCase().replace(/[^a-z' ]+/g, ' ').trim().split(/\s+/).slice(0, 3).join(' '));
      const dupes = openings.filter((o, i) => openings.indexOf(o) !== i);
      expect(dupes).toEqual([]);
    });

    it('the young redirects (a blocked or tricky idea) read the same way: grade 3.5, short sentences, no jargon, no $', () => {
      const lines = Object.entries(YOUNG_REDIRECT_COPY).flatMap(([key, copy]) => [
        { key, line: fillTitle(copy.text, 'Sunny and the Kite') },
        ...copy.options.map((o) => ({ key: `${key}.reply`, line: o.reply }))
      ]);
      for (const { key, line } of lines) {
        expect(readingGrade(line), `${key}: ${line}`).toBeLessThanOrEqual(3.5);
        for (const s of sentencesOf(line)) expect(s.split(/\s+/).filter(Boolean).length, `${key}: ${s}`).toBeLessThanOrEqual(18);
        expect(jargonIn(line), `${key}: ${line}`).toEqual([]);
        expect(line, key).not.toContain('$');
      }
      // A label is a tile's few words: 3 or fewer, plain (a grade means nothing for two words).
      for (const [key, copy] of Object.entries(YOUNG_REDIRECT_COPY)) {
        for (const o of copy.options) {
          expect(o.label.split(/\s+/).length, `${key}: ${o.label}`).toBeLessThanOrEqual(3);
          expect(jargonIn(o.label), `${key}: ${o.label}`).toEqual([]);
        }
      }
      const openings = Object.values(YOUNG_REDIRECT_COPY).map((c) => c.text.toLowerCase().replace(/[^a-z' ]+/g, ' ').trim().split(/\s+/).slice(0, 3).join(' '));
      expect(openings.filter((o, i) => openings.indexOf(o) !== i)).toEqual([]);
    });

    it('runs filled-in words through the kid glossary too', () => {
      expect(studioLine('gate_ready', 'young', { what: 'panel 2 and its lettering' })).not.toMatch(/\bpanel\b|\blettering\b/i);
    });

    it('never rewords the person’s own words, a name or a link', () => {
      for (const seed of ['a', 'b', 'c', 'd']) {
        expect(studioLine('heard', 'young', { text: 'put the cat in panel 2' }, seed)).toContain('“put the cat in panel 2”');
      }
      expect(studioLine('style_set', 'young', { name: 'Model Railway' })).toContain('Model Railway');
    });
  });

  it('every read-back opens with a lead the client knows (HEARD_LEADS), so the live fold never counts it', () => {
    for (const voice of VOICES) {
      for (const v of lineVariants('heard', voice)) expect(HEARD_LEADS.some((lead) => v.startsWith(`${lead} “`)), `${voice}: ${v}`).toBe(true);
    }
    expect(HEARD_LEADS.some((lead) => lead.endsWith(':'))).toBe(true);
  });

  it('never stacks a stop after a quote that already ends a sentence', () => {
    expect(studioLine('heard', 'balanced', { text: 'Mia wears a red cape.' })).toBe('I heard: “Mia wears a red cape.”');
    expect(studioLine('heard', 'balanced', { text: 'Can she fly?' })).toBe('I heard: “Can she fly?”');
    expect(studioLine('heard', 'balanced', { text: 'Mia wears a red cape' })).toBe('I heard: “Mia wears a red cape”.');
  });
});

describe('the voice a turn derives', () => {
  it('is balanced, always, with the voices off', () => {
    const doc = docWith(['I am 8 and I love cats'], { settings: { ...createEmptyDoc('p').settings, voice: 'simple' } });
    expect(voiceFor({ caps: { ...OFF, youngCreator: true }, hint: { surface: 'phone', input: 'touch', viewing: 'chat', voice: 'detailed' } }, doc)).toBe('balanced');
    expect(turnVoiceOf({ caps: OFF }, doc, { seed: 'msg_1' }).seed).toBeUndefined();
  });

  it('follows the comic, then the account, then an under-13 account, then a stated age, then how the person writes', () => {
    const base = createEmptyDoc('p');
    const withChoice = { ...base, settings: { ...base.settings, voice: 'detailed' as const } };
    expect(voiceFor({ caps: { ...ON, youngCreator: true } }, withChoice)).toBe('detailed');
    expect(voiceFor({ caps: ON, hint: { surface: 'desktop', input: 'mouse', viewing: 'chat', voice: 'simple' } }, base)).toBe('simple');
    expect(voiceFor({ caps: { ...ON, youngCreator: true }, hint: { surface: 'desktop', input: 'mouse', viewing: 'chat', voice: 'simple' } }, base)).toBe('young');
    expect(voiceFor({ caps: { ...ON, youngCreator: true } }, base)).toBe('young');
    expect(voiceFor({ caps: ON }, docWith(['hi, I am 9 years old'], {}))).toBe('young');
    expect(voiceFor({ caps: ON }, base, "I'm in 3rd grade")).toBe('young');
    expect(voiceFor({ caps: ON }, docWith(['Why does the splash page need a bleed?', 'ok', 'Why put the beat on a page turn?']))).toBe('detailed');
    expect(voiceFor({ caps: ON }, base)).toBe('balanced');
  });

  it('carries the seed only with the voices on, and the surface sets the lengths', () => {
    const tv = turnVoiceOf({ caps: ON, hint: { surface: 'phone', input: 'touch', viewing: 'chat' } }, createEmptyDoc('p'), { seed: 'msg_9' });
    expect(tv.seed).toBe('msg_9');
    expect(tv.profile.shown).toBe(2);
    expect(tv.profile.discussWords).toBe(80);
  });

  it('a message typing help had to fix a lot of leans simple for that turn (KID-5 hint.fixed), never young', () => {
    const base = createEmptyDoc('p');
    const hint = (fixed?: number) => ({ caps: ON, hint: { surface: 'phone' as const, input: 'touch' as const, viewing: 'chat' as const, ...(fixed !== undefined ? { fixed } : {}) } });
    const text = 'a dragon who is scared of the dark';
    // 3 of 8 words fixed: one ask for easy words.
    expect(voiceFor(hint(3), base, text)).toBe('simple');
    // Too few fixes, or too small a share of a long message: how the person writes is unchanged.
    expect(voiceFor(hint(2), base, text)).toBe('balanced');
    expect(voiceFor(hint(3), base, `${text} ${'and then the dragon flies over the hills '.repeat(3)}`)).toBe('balanced');
    expect(voiceFor(hint(), base, text)).toBe('balanced');
    // The message already in the comic (the turn reads it from the doc): the same.
    expect(voiceFor(hint(3), docWith([text]))).toBe('simple');
    // Craft words still cancel it; an under-13 account was young anyway.
    expect(voiceFor(hint(4), base, 'splash page then pacing beats')).toBe('balanced');
    expect(voiceFor({ ...hint(3), caps: { ...ON, youngCreator: true } }, base, text)).toBe('young');
    // The voices off: balanced, whatever the count.
    expect(voiceFor({ ...hint(5), caps: OFF }, base, text)).toBe('balanced');
  });

  it('skips option taps when reading how the person writes', () => {
    const doc = createEmptyDoc('p');
    doc.conversation = [
      msg('assistant', 'Which look?', { cards: [{ type: 'options', id: 'c1', question: 'Which look?', choices: [{ id: 'o1', label: 'Explain the splash page and the beat' }] }] }),
      msg('user', 'Explain the splash page and the beat'),
      msg('user', 'make it red')
    ];
    expect(signalTextsOf(doc)).toEqual([{ text: 'Explain the splash page and the beat', option: true }, { text: 'make it red' }]);
  });
});

describe('a stated young age', () => {
  it('clamps the turn to PG, only ever lowering it, and the newest age wins', () => {
    expect(turnRating('PG-13', docWith(['I am 8 and I want a dragon']))).toBe('PG');
    expect(turnRating('G', docWith(['I am 8']))).toBe('G');
    expect(turnRating('PG-13', docWith(['make a dragon comic']))).toBe('PG-13');
    expect(turnRating('PG-13', docWith(['I am 8', 'ok', 'kidding, I am 34']))).toBe('PG-13');
    expect(turnRating('PG-13', createEmptyDoc('p'), "I'm 7")).toBe('PG');
    // Not an age: page and chapter counts.
    expect(statedYoungIn(docWith(['make it 8 pages']))).toBe(false);
  });

  it('holds for the whole chat the comic keeps, not only the last 40 messages', () => {
    const long = docWith(['I am 8 and I want a dragon', ...Array.from({ length: 100 }, (_, i) => `make the dragon greener, take ${i + 1}`)]);
    expect(long.conversation.filter((m) => m.role === 'user').length).toBeGreaterThan(VOICE_HISTORY);
    expect(statedYoungIn(long)).toBe(true);
    expect(turnRating('PG-13', long, 'and add a castle')).toBe('PG');
  });
});

describe('what is on screen', () => {
  it('says "this page" means the page in view, unless something is selected', () => {
    const doc = plannedDoc();
    const page = doc.pages[1];
    expect(viewingLine(doc, { surface: 'desktop', input: 'mouse', viewing: `page:${page.id}` })).toBe(`Viewing: page ${page.n} is on screen; "this page" and "here" mean page ${page.n}.`);
    expect(viewingLine(doc, { surface: 'desktop', input: 'mouse', viewing: `page:${page.id}` }, { pageId: doc.pages[0].id })).toBe('');
    expect(viewingLine(doc, { surface: 'desktop', input: 'mouse', viewing: 'page:nope' })).toBe('');
    expect(viewingLine(doc, undefined)).toBe('');
  });
});

describe('"talk simpler" and friends', () => {
  it('sets the comic’s voice for free, also before any page exists, and answers in the voice it chose', () => {
    const empty = createEmptyDoc('p');
    const simpler = routeIntent(empty, 'talk simpler please', { voice: { on: true } });
    expect(simpler).toMatchObject({ kind: 'voice', ops: [{ op: 'settings', patch: { voice: 'simple' } }] });
    expect(simpler!.reply).toBe(studioLine('voice_simple', 'simple'));
    expect(routeIntent(empty, 'explain more', { voice: { on: true } })?.ops).toEqual([{ op: 'settings', patch: { voice: 'detailed' } }]);
    expect(routeIntent(empty, 'talk normally', { voice: { on: true } })?.ops).toEqual([{ op: 'settings', patch: { voice: 'balanced' } }]);
    const auto = voiceIntent('talk automatically', { on: true });
    expect(auto?.ops).toEqual([{ op: 'settings', patch: { voice: undefined } }]);
  });

  it('keeps a young creator young for "simpler" and does nothing with the voices off', () => {
    expect(voiceIntent('use easy words', { on: true, young: true })!.reply).toBe(studioLine('voice_simple', 'young'));
    expect(routeIntent(createEmptyDoc('p'), 'talk simpler', { voice: { on: false } })).toBeNull();
    expect(routeIntent(createEmptyDoc('p'), 'talk simpler')).toBeNull();
    // A longer message is the Director's.
    expect(voiceIntent('talk simpler about the dragon on page two please now', { on: true })).toBeNull();
  });

  it('leaves art directions, option taps and "tell me more" to the Director (the voice stays)', () => {
    const empty = createEmptyDoc('p');
    for (const text of ['Keep it simple', 'More detail', 'tell me more', 'go deeper', 'details']) {
      expect(routeIntent(empty, text, { voice: { on: true } }), text).toBeNull();
    }
    // A phrase that names the way of talking still switches, unless it answers what the last reply offered.
    expect(voiceIntent('talk simpler', { on: true })?.ops).toEqual([{ op: 'settings', patch: { voice: 'simple' } }]);
    expect(voiceIntent('talk simpler', { on: true, answering: true })).toBeNull();
  });
});

describe('a young creator, whatever the voice (owner decisions #3, #4)', () => {
  it('reads "Ask a grown-up for more" only when the allowance ran out; a LIMIT keeps its own words', () => {
    const tv = { voice: 'detailed' as const, young: true, seed: 'm1' };
    expect(failureWords({ code: 'BILLING_DENIED', userMessage: 'Your usage is used up. Ask for a top-up.' }, tv)).toMatch(/Ask a grown-up for more/);
    expect(failureWords({ code: 'LIMIT', userMessage: 'This comic is too large to save. Delete a page.' }, tv)).toBe('This comic is too large to save. Delete a page.');
    expect(failureWords({ code: 'BILLING_DENIED', userMessage: 'Your usage is used up. Ask for a top-up.' }, { voice: 'balanced', young: false })).toBe('Your usage is used up. Ask for a top-up.');
    // The young voice reads a failure in everyday words.
    expect(failureWords({ code: 'LIMIT', userMessage: 'That panel could not render.' }, { voice: 'young', young: true })).not.toMatch(/\bpanel\b|\brender\b/);
  });

  it('a paid step that does not fit reads drawing time, never credit, a top-up or a key', () => {
    const budget = { known: true as const, payer: 'allowance' as const, leftPct: 1, pctPerUsd: 10, exhausted: false };
    const cost = costFormatter();
    const young = shortCreditText(budget, { what: 'pages 1–3', usd: 0.2 }, cost, { pages: 1, usd: 0.06 }, { young: true });
    expect(young.text).toMatch(/drawing time/);
    expect(young.text).not.toMatch(/credit|top.?up|key|\$/i);
    expect(young.outcome).toMatch(/ask a grown-up for more, or draw what fits \(1 page\)/);
    expect(shortCreditText(budget, { what: 'pages 1–3', usd: 0.2 }, cost).text).toMatch(/^Not enough credit/);
  });

  it('the publish rules never point a young creator at the Library', () => {
    expect(publishPromptRules(true)).not.toMatch(/mention that Library/);
    expect(publishPromptRules(true)).toMatch(/Never suggest or mention the Library/);
    expect(publishPromptRules(false)).toMatch(/also lists it in the Library/);
  });
});

describe('a tap on what the last reply offered', () => {
  it('is an answer, never a way of talking', () => {
    const doc = createEmptyDoc('p');
    doc.conversation = [
      { id: 'a1', role: 'assistant', text: 'How busy should the background be?', at: 1, cards: [{ type: 'options', id: 'c1', question: 'How busy?', choices: [{ id: 'o1', label: 'Keep it simple' }, { id: 'o2', label: 'Lots going on' }] }] }
    ];
    expect(answersLastOffer(doc, 'Keep it simple')).toBe(true);
    expect(answersLastOffer(doc, 'talk simpler')).toBe(false);
    expect(answersLastOffer(createEmptyDoc('p'), 'Keep it simple')).toBe(false);
  });
});
