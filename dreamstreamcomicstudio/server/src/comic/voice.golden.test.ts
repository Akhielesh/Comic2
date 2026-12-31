// The same request in each voice, on a phone and on a desktop (docs/features/simple-creation.md): how much of the reply
// shows, what waits behind More, how many chips it offers, and the VOICE block the model read. No paid call: the model
// is scripted.

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, type ComicDoc, type RefAsset } from '../../../shared/comic/doc.js';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities.js';
import type { HintInput } from '../../../shared/comic/events.js';
import { CHIP_CAPS } from '../../../shared/comic/chipPolicy.js';
import { firstAnswerOf, fullReplyText, sentencesOf, voiceProfile, type Surface, type VoiceChoice } from '../../../shared/comic/voice.js';
import { runDirectorTurn } from './director.js';
import { newSession, scriptedLlm, testContext } from './orchestrator.fakes.js';
import { LOOK_UP_FACT } from './tools/facts.js';

const LONG_REPLY =
  'Love it, Mia is in. Her cape is red now. The dog gets a tiny hat. I kept the lake from your first idea. Next we can plan the pages. Or we can pick a style first.';
const ON: StudioCaps = { ...DEFAULT_CAPS, simple: true };

/** A comic a few messages in (`first`: its very first message, whose answer retells the story whole). */
const docIn = (voice?: VoiceChoice, first = false): ComicDoc => {
  const doc = createEmptyDoc('proj-golden');
  const conversation: ComicDoc['conversation'] = first ? [] : [{ id: 'u0', role: 'user', text: 'Hello there', at: 1 }, { id: 'a0', role: 'assistant', text: 'Hello.', at: 2 }];
  return { ...doc, conversation, ...(voice ? { settings: { ...doc.settings, voice } } : {}) };
};

async function turn(opts: { voice?: VoiceChoice; surface: Surface; caps?: StudioCaps; reply?: string; text?: string; input?: HintInput; first?: boolean }) {
  const session = newSession(docIn(opts.voice, opts.first));
  const llm = scriptedLlm({ director: [{ text: opts.reply ?? LONG_REPLY }] });
  const ctx = testContext(session, { llm, caps: opts.caps ?? ON });
  ctx.hint = { surface: opts.surface, input: opts.input ?? (opts.surface === 'phone' ? 'touch' : 'mouse'), viewing: 'chat' };
  await runDirectorTurn(ctx, { text: opts.text ?? 'Mia wears a red cape and her dog wears a hat.', attachments: [] });
  const reply = [...session.doc.conversation].reverse().find((m) => m.role === 'assistant')!;
  const system = llm.calls[0].messages[0].content as string;
  return { reply, system, llm, ctx };
}

describe('the same request in three voices', () => {
  const cases: Array<{ voice: VoiceChoice; surface: Surface }> = (['simple', 'balanced', 'detailed'] as const).flatMap((voice) =>
    (['phone', 'desktop'] as const).map((surface) => ({ voice, surface }))
  );

  for (const { voice, surface } of cases) {
    it(`${voice} on a ${surface}: the first sentences show, the rest waits behind More, chips within the cap`, async () => {
      const { reply, system } = await turn({ voice, surface });
      const shown = voiceProfile(voice, surface).shown;
      expect(sentencesOf(reply.text)).toHaveLength(shown);
      expect(reply.more).toBeTruthy();
      // Nothing is lost: what shows and what waits make the whole reply, in order.
      expect(fullReplyText(reply)).toBe(LONG_REPLY);
      expect((reply.suggestions || []).length).toBeLessThanOrEqual(CHIP_CAPS[voice]);
      expect(system).toContain(`VOICE (${voice}):`);
    });
  }

  it('the first answer of a comic shows its whole story: two sentences young and simple, three otherwise, never folded', async () => {
    for (const voice of ['simple', 'balanced', 'detailed'] as const) {
      const story = 'Mia wears a red cape and never takes it off. Her dog steals it the night the lighthouse goes dark.';
      const { reply, system } = await turn({ voice, surface: 'phone', first: true, reply: story });
      expect(reply.text, voice).toBe(story);
      expect(reply.more, voice).toBeUndefined();
      const lengths = firstAnswerOf(voiceProfile(voice, 'phone'));
      expect(lengths.shown, voice).toBe(voice === 'simple' ? 2 : 3);
      // The block says how long it may be, and later answers keep the shorter length.
      const later = await turn({ voice, surface: 'phone' });
      expect(system, voice).not.toBe(later.system);
      expect(system, voice).toContain(`${lengths.actWords} words`);
    }
  });

  it('shows fewer sentences on a phone than on a desktop for the balanced voice', async () => {
    const phone = await turn({ voice: 'balanced', surface: 'phone' });
    const desktop = await turn({ voice: 'balanced', surface: 'desktop' });
    expect(sentencesOf(phone.reply.text).length).toBeLessThan(sentencesOf(desktop.reply.text).length);
  });

  it('never folds a price behind More', async () => {
    const reply = 'Love it. Mia is in. The dog gets a hat. Drawing both pages is ≈ $0.24. Tap Approve when ready.';
    const { reply: msg } = await turn({ voice: 'simple', surface: 'phone', reply });
    // The price sentence shows (in this person's terms: the test account is on the allowance, so no dollars at all).
    expect(msg.text).toMatch(/Drawing both pages is /);
    expect(msg.text).not.toContain('$');
    expect(msg.more || '').not.toMatch(/Drawing both pages/);
  });

  it('talks young to an under-13 account: no recap card, a short shown part, two chips at most', async () => {
    const { reply, system } = await turn({ surface: 'desktop', caps: { ...ON, youngCreator: true } });
    expect(system).toContain('VOICE (young):');
    expect(system).toContain('friendly art buddy');
    expect(sentencesOf(reply.text)).toHaveLength(2);
    expect((reply.cards || []).some((c) => c.type === 'recap')).toBe(false);
    expect((reply.suggestions || []).length).toBeLessThanOrEqual(2);
  });

  it('with the voices off reads balanced, still folds the rest behind More, and keeps the original lines', async () => {
    const { reply, system } = await turn({ surface: 'desktop', caps: { ...DEFAULT_CAPS }, voice: 'simple' });
    expect(system).toContain('VOICE (balanced):');
    expect(sentencesOf(reply.text)).toHaveLength(3);
    expect(fullReplyText(reply)).toBe(LONG_REPLY);
  });
});

describe('a young creator on another voice', () => {
  it('keeps the young-only rules when an under-13 account picks Detailed (owner decisions #3, #4)', async () => {
    const { system } = await turn({ voice: 'detailed', surface: 'desktop', caps: { ...ON, youngCreator: true } });
    expect(system).toContain('VOICE (detailed):');
    expect(system).toContain('Never suggest the Library');
    expect(system).toContain('Never ask for names, age, school or home');
  });

  it('keeps them for a young age said in this comic too, and drops them for an adult', async () => {
    const young = await turn({ voice: 'balanced', surface: 'desktop', text: "I'm 9 and Mia wears a red cape." });
    expect(young.system).toContain('Never suggest the Library');
    const adult = await turn({ voice: 'balanced', surface: 'desktop', text: 'Mia, age 9, wears a red cape.' });
    expect(adult.system).not.toContain('Never suggest the Library');
  });
});

describe('the hint', () => {
  it('reads words that came in by voice back first, before the reply streams', async () => {
    const { reply, ctx } = await turn({ surface: 'phone', input: 'voice', reply: 'Done — the cape is red.', caps: { ...DEFAULT_CAPS } });
    // The quote ends its own sentence, so no second stop follows it.
    expect(reply.text).toBe('I heard: “Mia wears a red cape and her dog wears a hat.”\n\nDone — the cape is red.');
    const deltas = ctx.events.filter((e) => e.type === 'delta').map((e) => (e as { text: string }).text);
    expect(deltas[0]).toBe('I heard: “Mia wears a red cape and her dog wears a hat.”');
    expect(deltas[1]).toBe('\n\n');
  });
});

describe('a side question', () => {
  it('gets look_up_fact as its only tool, nothing in the comic changes, and the source stays shown', async () => {
    const answer = 'A giraffe can grow to about 5.5 metres tall. That is taller than a bus. Its neck alone is about 2 metres. Want Mia to ride one in the story?\nSource: https://en.wikipedia.org/wiki/Giraffe';
    const { reply, llm } = await turn({ surface: 'phone', voice: 'simple', text: 'How tall is a giraffe?', reply: answer });
    expect(llm.calls[0].tools!.map((t) => t.function.name)).toEqual([LOOK_UP_FACT]);
    expect(llm.calls[0].messages[0].content).toContain('SIDE QUESTION');
    expect(reply.text.endsWith('Source: https://en.wikipedia.org/wiki/Giraffe')).toBe(true);
  });

  it('changes nothing in the comic, even with a drawing from an earlier message still unassigned', async () => {
    const doc = docIn('simple');
    const drawing = { path: 'u/user-1/p/proj-golden/ref/up-drawing.webp', source: 'upload', at: 1, photo: false, subject: 'person', caption: 'a crayon drawing of a girl' } as RefAsset;
    doc.conversation = [
      { id: 'm0', role: 'user', text: 'my drawing', at: 1, attachments: [drawing] },
      { id: 'm1', role: 'assistant', text: 'Lovely!', at: 2 }
    ];
    const session = newSession(doc);
    const comic = () => JSON.stringify({ style: session.doc.style, cast: session.doc.cast });
    const before = comic();
    const llm = scriptedLlm({ director: [{ text: 'About 5.5 metres tall.' }] });
    const ctx = testContext(session, { llm, caps: ON });
    ctx.assetsFake.files.set(drawing.path, 'data:image/png;base64,RFJBVw==');
    await runDirectorTurn(ctx, { text: 'How tall is a giraffe?', attachments: [] });
    expect(llm.calls[0].tools!.map((t) => t.function.name)).toEqual([LOOK_UP_FACT]);
    // The drawing waits for a turn about the comic: no look, no hero, no Picked card, nothing on a receipt.
    expect(comic()).toBe(before);
    const reply = session.doc.conversation.at(-1)!;
    expect((reply.cards || []).filter((c) => c.type === 'options')).toEqual([]);
    expect(reply.receipt).toBeUndefined();
  });

  it('waits while a question card is open: the answer to it is never a side turn', async () => {
    const doc = docIn('simple');
    doc.conversation = [
      { id: 'm0', role: 'user', text: 'a comic about a giraffe', at: 1 },
      { id: 'm1', role: 'assistant', text: 'Which look?', at: 2, cards: [{ type: 'options', id: 'c1', question: 'Which look?', choices: [{ id: 'o1', label: 'Bright' }] }] }
    ];
    const session = newSession(doc);
    const llm = scriptedLlm({ director: [{ text: 'Quite tall.' }] });
    const ctx = testContext(session, { llm, caps: ON });
    ctx.hint = { surface: 'phone', input: 'touch', viewing: 'chat' };
    await runDirectorTurn(ctx, { text: 'How tall is a giraffe?', attachments: [] });
    expect(llm.calls[0].tools!.map((t) => t.function.name)).not.toEqual([LOOK_UP_FACT]);
  });

  it('is never a question about the comic or one of its names', async () => {
    const { llm } = await turn({ surface: 'desktop', text: 'How tall is the giraffe on page 2?', reply: 'Quite tall.' });
    expect(llm.calls[0].tools!.map((t) => t.function.name)).not.toEqual([LOOK_UP_FACT]);
  });
});
