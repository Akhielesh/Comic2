// The cast Table read on the server (TR-1; owner decision 23). The voice provider is always a fake: never a paid call.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS, tableReadCapsFromEnv, type StudioCaps } from '../../../../shared/comic/capabilities.js';
import type { ComicDoc } from '../../../../shared/comic/doc.js';
import { tableReadStatus } from '../../../../shared/comic/tableRead.js';
import { startAction } from '../jobs.js';
import { fakeBilling, newSession, plannedDoc, testContext } from '../orchestrator.fakes.js';
import { recoveryOps } from '../session.js';
import { createDirectorTurn } from '../tools.js';
import { readerToolGroup } from '../tools/reader.js';
import type { StudioKeys } from '../types.js';
import { quoteTableRead, resetAudioStoreCheckForTests, setTableReadDepsForTests, TABLE_READ_LEASE_MS, withTableReadKey } from './run.js';
import { parseVoiceAnswer, ttsModel, voicePrompt, VoiceError } from './voice.js';
import { pcmToWav, toWav, wavDurationMs } from './wav.js';

const CAPS: StudioCaps = { ...DEFAULT_CAPS, tableRead: true };
const PLATFORM: StudioKeys = { gemini: { key: 'gem-test', byok: false } };

/** One second of silence as the provider sends it (24 kHz, 16-bit mono PCM), with its usage. */
const PCM = Buffer.alloc(48_000);
const answer = () => ({
  candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: PCM.toString('base64') } }] } }],
  usageMetadata: { promptTokenCount: 30, candidatesTokenCount: 25 }
});
const ok = () => new Response(JSON.stringify(answer()), { status: 200, headers: { 'content-type': 'application/json' } });

const settledDoc = (): ComicDoc => {
  const doc = plannedDoc();
  doc.planStatus = 'approved';
  return doc;
};

let calls: { body: { contents: { parts: { text: string }[] }[]; generationConfig: { speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: string } } } } } }[];
const fetchWith = (reply: (i: number) => Response | Promise<Response>) =>
  vi.fn(async (_url: unknown, init?: { body?: string }) => {
    calls.push({ body: JSON.parse(String(init?.body)) });
    return reply(calls.length - 1);
  }) as unknown as typeof fetch;

const setup = (opts: { doc?: ComicDoc; keys?: StudioKeys; caps?: StudioCaps; billing?: ReturnType<typeof fakeBilling> } = {}) => {
  const session = newSession(opts.doc ?? settledDoc());
  const billing = opts.billing ?? fakeBilling();
  const ctx = testContext(session, { keys: opts.keys ?? PLATFORM, caps: opts.caps ?? CAPS, billing });
  return { session, ctx, billing };
};

const record = async (ctx: ReturnType<typeof setup>['ctx'], extra: Record<string, unknown> = {}) => {
  const lang = ctx.session.doc.format.language;
  const quotedUsd = quoteTableRead(ctx, lang).usd;
  const started = await startAction(ctx, { type: 'table_read', lang, quotedUsd, ...extra } as never, { confirmed: true });
  await started.done;
  return started;
};

beforeEach(() => {
  calls = [];
  resetAudioStoreCheckForTests();
  setTableReadDepsForTests({ fetch: fetchWith(() => ok()), sleep: async () => undefined });
  for (const level of ['info', 'warn', 'log', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
});
afterEach(() => {
  setTableReadDepsForTests(null);
  vi.restoreAllMocks();
});

describe('Table read: only the person’s Approve starts it', () => {
  it('refuses a Director turn, a plan step and an unconfirmed ask: nothing reserved, nothing voiced', async () => {
    const { ctx, billing } = setup();
    const lang = ctx.session.doc.format.language;
    const quotedUsd = quoteTableRead(ctx, lang).usd;
    const director = await startAction(ctx, { type: 'table_read', lang, quotedUsd }, { confirmed: true, collectCard: () => undefined });
    expect(director.outcome).toMatchObject({ status: 'blocked' });
    const plan = await startAction(ctx, { type: 'table_read', lang, quotedUsd }, { confirmed: true, planStep: true });
    expect(plan.outcome).toMatchObject({ status: 'blocked' });
    expect(billing.reserves).toHaveLength(0);
    expect(calls).toHaveLength(0);
    expect(ctx.session.doc.tableRead).toBeUndefined();
  });

  it('a price that grew past the quote asks again (no recording)', async () => {
    const doc = settledDoc();
    // Long lines, so the read costs more than the one-cent tolerance of a stale quote.
    for (const page of doc.pages) for (const panel of page.panels) for (const line of panel.lines) line.text = 'and then the long night went on '.repeat(40).trim();
    const { ctx, billing } = setup({ doc });
    expect(quoteTableRead(ctx, 'en').usd).toBeGreaterThan(0.02);
    const out = await startAction(ctx, { type: 'table_read', lang: 'en', quotedUsd: 0.000001 }, { confirmed: true });
    expect(out.outcome.status).toBe('gated');
    expect(billing.reserves).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });

  it('an own-key person without a Gemini key of their own is told why, and nothing is spent', async () => {
    const { ctx, billing } = setup({ caps: { ...CAPS, byok: true } });
    const out = await startAction(ctx, { type: 'table_read', lang: 'en', quotedUsd: 1 }, { confirmed: true });
    expect(out.outcome).toMatchObject({ status: 'blocked' });
    expect(out.outcome.message).toMatch(/Gemini key/);
    expect(billing.reserves).toHaveLength(0);
  });

  it('the kill switch and an unsettled story offer nothing', async () => {
    const off = setup({ caps: { ...CAPS, tableRead: false } });
    expect((await startAction(off.ctx, { type: 'table_read', lang: 'en', quotedUsd: 1 }, { confirmed: true })).outcome.status).toBe('blocked');
    const draft = plannedDoc();
    const early = setup({ doc: draft });
    expect((await startAction(early.ctx, { type: 'table_read', lang: 'en', quotedUsd: 1 }, { confirmed: true })).outcome.message).toMatch(/settled/);
  });
});

describe('Table read: recording', () => {
  it('records every line once, in voices that stay, charges what was used and says so', async () => {
    const { ctx, billing } = setup();
    const before = tableReadStatus(ctx.session.doc);
    expect(before.missing).toHaveLength(5); // title, tagline, one line on each of three pages
    const started = await record(ctx);
    expect(started.outcome.status).toBe('started');
    const doc = ctx.session.doc;
    const after = tableReadStatus(doc);
    expect(after.current).toHaveLength(5);
    expect(after.changed).toHaveLength(0);
    expect(calls).toHaveLength(5);
    expect(billing.settled).toHaveLength(5);
    // The cast it recorded with is stored: Maya keeps her voice from now on.
    expect(doc.tableRead?.cast.c_maya).toBe(before.cast.find((m) => m.id === 'c_maya')?.voice);
    expect(doc.tableRead?.editions.en.run).toBeUndefined();
    const spend = doc.spend.entries.find((e) => e.kind === 'table_read');
    expect(spend?.usd).toBeGreaterThan(0);
    expect(spend?.estimated).toBe(false);
    const last = doc.conversation[doc.conversation.length - 1];
    expect(last.text).toMatch(/table read is ready/);
    expect(last.nextSteps?.[0]?.client).toEqual({ type: 'open_reader', tableRead: true });
    // Each line was acted: a shout or a whisper is told so, the narrator reads the title.
    expect(calls[0].body.contents[0].parts[0].text).toMatch(/^Announce the title/);
  });

  it('records again only what changed, and removes the old recording', async () => {
    const { ctx } = setup();
    await record(ctx);
    const oldPath = ctx.session.doc.tableRead!.editions.en.clips.ln_2_2.path;
    calls = [];
    ctx.session.commit([{ op: 'line', pageId: 'pg_2', panelId: 'pn_2_2', id: 'ln_2_2', patch: { text: 'Hold the gate!' } } as never]);
    const status = tableReadStatus(ctx.session.doc);
    expect(status.changed).toEqual(['ln_2_2']);
    await record(ctx);
    expect(calls).toHaveLength(1);
    const clip = ctx.session.doc.tableRead!.editions.en.clips.ln_2_2;
    expect(clip.path).not.toBe(oldPath);
    expect(ctx.assetsFake.removed).toContain(oldPath);
    expect(tableReadStatus(ctx.session.doc).changed).toHaveLength(0);
    // Up to date: nothing is called, nothing is spent.
    calls = [];
    const again = await record(ctx);
    expect(again.outcome.status).toBe('nothing');
    expect(calls).toHaveLength(0);
  });

  it('a line the provider refuses costs nothing and is named; a transient error is tried again', async () => {
    setTableReadDepsForTests({
      fetch: fetchWith((i) => (i === 0 ? new Response('busy', { status: 503 }) : i === 2 ? new Response('no', { status: 400 }) : ok())),
      sleep: async () => undefined
    });
    const { ctx, billing } = setup();
    await record(ctx);
    const status = tableReadStatus(ctx.session.doc);
    expect(status.current).toHaveLength(4);
    expect(status.missing).toHaveLength(1);
    expect(billing.released).toContain('voice_failed');
    const last = ctx.session.doc.conversation[ctx.session.doc.conversation.length - 1];
    expect(last.text).toMatch(/1 line could not be recorded/);
  });

  it('Stop keeps the lines already being voiced and starts no more; only those count', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    setTableReadDepsForTests({ fetch: fetchWith(async () => (await gate, ok())), sleep: async () => undefined });
    const { ctx, billing } = setup();
    const lang = ctx.session.doc.format.language;
    const started = await startAction(ctx, { type: 'table_read', lang, quotedUsd: quoteTableRead(ctx, lang).usd }, { confirmed: true });
    await vi.waitFor(() => expect(calls).toHaveLength(3));
    ctx.session.abort.abort();
    release();
    await started.done;
    expect(calls).toHaveLength(3);
    expect(billing.settled).toHaveLength(3);
    expect(tableReadStatus(ctx.session.doc).current).toHaveLength(3);
    const last = ctx.session.doc.conversation[ctx.session.doc.conversation.length - 1];
    expect(last.text).toMatch(/Stopped after 3 of 5 lines/);
  });

  it('Stop on the sheet stops only the recording: the session (a Director turn, the pages drawing) is left alone', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    setTableReadDepsForTests({ fetch: fetchWith(async () => (await gate, ok())), sleep: async () => undefined });
    const { ctx, billing } = setup();
    const lang = ctx.session.doc.format.language;
    const started = await startAction(ctx, { type: 'table_read', lang, quotedUsd: quoteTableRead(ctx, lang).usd }, { confirmed: true });
    await vi.waitFor(() => expect(calls).toHaveLength(3));
    const stop = await startAction(ctx, { type: 'table_read_stop' }, { confirmed: true, origin: 'user' });
    expect(stop.outcome.status).toBe('done');
    // The session's own Stop was never pulled: a turn in flight and the pages drawing carry on.
    expect(ctx.session.abort.signal.aborted).toBe(false);
    release();
    await started.done;
    expect(calls).toHaveLength(3);
    expect(billing.settled).toHaveLength(3);
    expect(ctx.session.doc.conversation.at(-1)?.text).toMatch(/Stopped after 3 of 5 lines/);
    // Nothing records now: Stop says so plainly.
    expect((await startAction(ctx, { type: 'table_read_stop' }, { confirmed: true })).outcome.status).toBe('nothing');
  });

  it('a slow or failing stretch renews the lease: every line outcome does once half of it is gone', async () => {
    const t0 = Date.now();
    let now = t0;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    let first!: () => void;
    let rest!: () => void;
    const firstGate = new Promise<void>((r) => (first = r));
    const restGate = new Promise<void>((r) => (rest = r));
    // Every line fails (nothing lands, so nothing is flushed for clips), and the first one only after 3 minutes.
    setTableReadDepsForTests({ fetch: fetchWith(async (i) => (await (i === 0 ? firstGate : restGate), new Response('no', { status: 400 }))), sleep: async () => undefined });
    const { ctx } = setup();
    const lang = ctx.session.doc.format.language;
    const started = await startAction(ctx, { type: 'table_read', lang, quotedUsd: quoteTableRead(ctx, lang).usd }, { confirmed: true });
    await vi.waitFor(() => expect(calls).toHaveLength(3));
    expect(ctx.session.doc.tableRead?.editions[lang]?.run?.leaseUntil).toBe(t0 + TABLE_READ_LEASE_MS);
    now = t0 + 3 * 60_000;
    first();
    await vi.waitFor(() => expect(ctx.session.doc.tableRead?.editions[lang]?.run?.leaseUntil).toBe(now + TABLE_READ_LEASE_MS));
    expect(ctx.session.doc.tableRead?.editions[lang]?.run?.failed).toBe(1);
    rest();
    await started.done;
    expect(ctx.session.doc.tableRead?.editions[lang]?.run).toBeUndefined();
  });

  it('recordings nothing reads any more go at the run’s end: a deleted line’s, a removed edition’s', async () => {
    const { ctx } = setup();
    await record(ctx);
    const gone = ctx.session.doc.tableRead!.editions.en.clips.ln_2_2.path;
    const orphan = 'u/u1/p/proj/audio/orphan_fr.wav';
    ctx.session.commit([
      { op: 'table_read', patch: { lang: 'fr', clips: { ln_1_2: { hash: 'abcdef12', path: orphan, ms: 900, at: 1 } } } },
      { op: 'line', pageId: 'pg_2', panelId: 'pn_2_2', id: 'ln_2_2', patch: null } as never,
      { op: 'line', pageId: 'pg_1', panelId: 'pn_1_2', id: 'ln_1_2', patch: { text: 'A new first line.' } } as never
    ]);
    await record(ctx);
    const after = ctx.session.doc.tableRead!;
    expect(after.editions.en.clips.ln_2_2).toBeUndefined();
    expect(after.editions.fr).toBeUndefined();
    expect(ctx.assetsFake.removed).toEqual(expect.arrayContaining([gone, orphan]));
    // Every line still in the script keeps its recording.
    expect(tableReadStatus(ctx.session.doc).current).toHaveLength(4);
  });

  it('no more credit stops the run and keeps what was recorded', async () => {
    const { ctx } = setup({ billing: fakeBilling(2) });
    await record(ctx);
    expect(calls.length).toBeLessThanOrEqual(2);
    expect(tableReadStatus(ctx.session.doc).current.length).toBe(calls.length);
    const last = ctx.session.doc.conversation[ctx.session.doc.conversation.length - 1];
    expect(last.text).toMatch(/no more credit/);
  });

  it('storage that refuses audio stops the run before any paid call', async () => {
    const { ctx, billing } = setup();
    ctx.assetsFake.saveAudio = async () => {
      throw new Error('mime type audio/wav is not supported');
    };
    await record(ctx);
    expect(billing.reserves).toHaveLength(0);
    expect(calls).toHaveLength(0);
    expect(ctx.session.doc.conversation.at(-1)?.text).toMatch(/can’t save its recordings yet/);
  });

  it('Do these lines again records only those lines, as a small direct ask', async () => {
    const { ctx } = setup();
    await record(ctx);
    calls = [];
    const keys = ['ln_1_2'];
    const started = await startAction(ctx, { type: 'table_read_redo', lang: 'en', keys, quotedUsd: quoteTableRead(ctx, 'en', keys).usd }, { confirmed: true });
    await started.done;
    expect(calls).toHaveLength(1);
    expect(ctx.session.doc.conversation.at(-1)?.text).toMatch(/Recorded 1 line again/);
  });

  it('a second "Do these lines again" for a take already replaced records nothing and costs nothing', async () => {
    const { ctx, billing } = setup();
    await record(ctx);
    const keys = ['ln_1_2', 'ln_2_2'];
    // The takes the tap saw (as after a dropped connection hid the first redo's answer).
    const seen = Object.fromEntries(keys.map((k) => [k, ctx.session.doc.tableRead!.editions.en.clips[k].at]));
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
    const first = await startAction(ctx, { type: 'table_read_redo', lang: 'en', keys: ['ln_1_2'], takes: seen, quotedUsd: quoteTableRead(ctx, 'en', ['ln_1_2'], seen).usd }, { confirmed: true });
    await first.done;
    expect(ctx.session.doc.tableRead!.editions.en.clips.ln_1_2.at).not.toBe(seen.ln_1_2);
    calls = [];
    const reserved = billing.reserves.length;
    // The same tap again with the takes it saw: only the line not yet done again is recorded, and only it is priced.
    expect(quoteTableRead(ctx, 'en', keys, seen).usd).toBe(quoteTableRead(ctx, 'en', ['ln_2_2'], seen).usd);
    const again = await startAction(ctx, { type: 'table_read_redo', lang: 'en', keys, takes: seen, quotedUsd: quoteTableRead(ctx, 'en', keys, seen).usd }, { confirmed: true });
    await again.done;
    expect(calls).toHaveLength(1);
    expect(billing.reserves.length - reserved).toBe(1);
    // Every line asked for was already done again: nothing recorded, nothing spent, said so.
    calls = [];
    const none = await startAction(ctx, { type: 'table_read_redo', lang: 'en', keys: ['ln_1_2'], takes: seen, quotedUsd: 0.01 }, { confirmed: true });
    await none.done;
    expect(none.outcome).toMatchObject({ status: 'nothing', message: 'Those lines were already recorded again. Nothing was spent.' });
    expect(calls).toHaveLength(0);
  });

  it('a voice picked for someone is theirs (free), and their lines become changed', async () => {
    const { ctx } = setup();
    await record(ctx);
    const maya = tableReadStatus(ctx.session.doc).cast.find((m) => m.id === 'c_maya')!;
    const other = ['Puck', 'Kore', 'Fenrir'].find((v) => v !== maya.voice && !tableReadStatus(ctx.session.doc).cast.some((m) => m.voice === v))!;
    const out = await startAction(ctx, { type: 'table_read_voice', id: 'c_maya', voice: other }, { confirmed: true });
    expect(out.outcome.status).toBe('done');
    expect(ctx.session.doc.tableRead?.cast.c_maya).toBe(other);
    expect(tableReadStatus(ctx.session.doc).changed.sort()).toEqual(['ln_1_2', 'ln_2_2']);
    // Someone else's voice is refused (everyone sounds different).
    const taken = tableReadStatus(ctx.session.doc).cast.find((m) => m.id === 'c_arjun')!.voice;
    expect((await startAction(ctx, { type: 'table_read_voice', id: 'c_maya', voice: taken }, { confirmed: true })).outcome.status).toBe('blocked');
  });

  it('a restart after the lease ends the run and keeps every recorded line', () => {
    const doc = settledDoc();
    doc.tableRead = { cast: {}, editions: { en: { clips: {}, run: { total: 5, done: 2, failed: 0, leaseUntil: 1000 } } } };
    expect(recoveryOps(doc, { now: 1000 + TABLE_READ_LEASE_MS, allInFlight: true })).toContainEqual({ op: 'table_read', patch: { lang: 'en', run: null } });
  });
});

describe('Table read: who can record, and with which model', () => {
  it('caps say whether a voice key can record for this person (the run’s own rule)', () => {
    expect(withTableReadKey(CAPS, PLATFORM).tableReadKey).toBe(true);
    // An own-key person with only an OpenRouter key: nothing can record.
    expect(withTableReadKey({ ...CAPS, byok: true }, { openrouter: { key: 'sk-or-own', byok: true } }).tableReadKey).toBe(false);
    expect(withTableReadKey({ ...CAPS, byok: true }, { gemini: { key: 'gem-own', byok: true } }).tableReadKey).toBe(true);
    // DreamStream's allowance with no platform Gemini key.
    expect(withTableReadKey(CAPS, { openrouter: { key: 'sk-or-platform', byok: false } }).tableReadKey).toBe(false);
    // The switch off: nothing said about keys.
    expect(withTableReadKey({ ...CAPS, tableRead: false }, PLATFORM)).not.toHaveProperty('tableReadKey');
  });

  it('the server env’s voice model reaches the caps, so the sheet quotes what the server charges', () => {
    expect(tableReadCapsFromEnv({}, false)).toEqual({ tableRead: true });
    expect(tableReadCapsFromEnv({ COMIC_TTS_MODEL: 'google/gemini-x-tts' }, false)).toEqual({ tableRead: true, tableReadModel: 'gemini-x-tts' });
    expect(ttsModel({ COMIC_TTS_MODEL: 'google/gemini-x-tts' })).toBe('gemini-x-tts');
    expect(tableReadCapsFromEnv({ COMIC_TTS_MODEL: 'bad model!' }, false)).toEqual({ tableRead: true });
    expect(tableReadCapsFromEnv({ COMIC_TABLE_READ: 'off', COMIC_TTS_MODEL: 'gemini-x-tts' }, false)).toEqual({ tableRead: false });
  });
});

describe('Table read: the Director only offers it', () => {
  it('offer_table_read adds the chip to the sheet and records nothing', async () => {
    const { ctx, billing } = setup();
    const turn = createDirectorTurn({ userText: 'can I hear it read?' });
    const tool = readerToolGroup.tools(ctx, turn).find((t) => t.spec.function.name === 'offer_table_read');
    expect(tool).toBeDefined();
    const said = await tool!.execute({});
    expect(said).toMatch(/approves it themselves/);
    expect(turn.nextSteps.map((s) => s.client)).toContainEqual({ type: 'open_reader', tableRead: true });
    expect(billing.reserves).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });

  it('young and simple creators get the chip in plain words', async () => {
    const { ctx } = setup({ caps: { ...CAPS, simple: true, youngCreator: true } });
    const turn = createDirectorTurn({ userText: 'read it to me' });
    const tool = readerToolGroup.tools(ctx, turn).find((t) => t.spec.function.name === 'offer_table_read');
    await tool!.execute({});
    expect(turn.nextSteps.map((s) => s.label)).toContain('Hear your story');
  });

  it('is not offered when no voice key can record for this person', () => {
    const { ctx } = setup({ keys: { openrouter: { key: 'sk-or-test', byok: false } } });
    expect(readerToolGroup.tools(ctx, createDirectorTurn()).map((t) => t.spec.function.name)).not.toContain('offer_table_read');
  });

  it('is not offered with an approval open, or with the switch off', () => {
    const open = setup();
    open.session.doc.gate = { id: 'g1', status: 'open' } as never;
    const names = readerToolGroup.tools(open.ctx, createDirectorTurn()).map((t) => t.spec.function.name);
    expect(names).not.toContain('offer_table_read');
    const off = setup({ caps: { ...CAPS, tableRead: false } });
    expect(readerToolGroup.tools(off.ctx, createDirectorTurn()).map((t) => t.spec.function.name)).not.toContain('offer_table_read');
  });
});

describe('Table read audio and provider answers', () => {
  it('PCM becomes a WAV of the right length; a WAV is kept as it is', () => {
    const wav = pcmToWav(PCM, 24_000);
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wavDurationMs(wav)).toBe(1000);
    expect(toWav(PCM, 'audio/L16;codec=pcm;rate=24000')?.ms).toBe(1000);
    expect(toWav(wav, 'audio/wav')?.wav).toBe(wav);
    expect(toWav(Buffer.alloc(0), 'audio/wav')).toBeNull();
  });

  it('reads the audio and usage, and names an answer with no audio', () => {
    const r = parseVoiceAnswer(answer());
    expect(r.audio.length).toBe(PCM.length);
    expect(r).toMatchObject({ promptTokens: 30, audioTokens: 25 });
    expect(() => parseVoiceAnswer({ candidates: [{ finishReason: 'SAFETY', content: { parts: [] } }] })).toThrow(VoiceError);
    expect(voicePrompt('Whisper, quietly and close.', ' Over here ')).toBe('Whisper, quietly and close: Over here');
  });
});
