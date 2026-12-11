// Reader patch sanitizer (contract §5.4 `reader`): enums and booleans, ≤ 140-char credits/dedication,
// null clears (deep-merge op), rejected alias guidedDefault, whole-batch rejection, and the shared
// sanitizePatchOps path (the same validator the UI's "Reader look" panel uses).
import { describe, expect, it } from 'vitest';
import { applyOps } from '../../../../shared/comic/ops.js';
import { DEFAULT_READER, creatorTurnOf, pageSpecHash, pickReader, readAloudOf, readerOf } from '../../../../shared/comic/doc.js';
import { inverseOps } from '../../../../shared/comic/undo.js';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities.js';
import { DOC_LIMITS } from '../../../../shared/comic/limits.js';
import { plannedDoc } from '../orchestrator.fakes.js';
import { sanitizePatchOps } from '../jobs.js';
import { opSanitizerFor } from './index.js';
import { READER_SANITIZERS, cleanReaderText, sanitizeReaderPatch } from './reader.js';
import type { SanitizeCtx } from '../extensions.js';
import { StudioError } from '../types.js';

const sctx: SanitizeCtx = { userId: 'user-1', caps: DEFAULT_CAPS, rating: 'PG-13', now: 1_800_000_000_000 };

const rejects = (fn: () => unknown, re: RegExp) => {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(StudioError);
    expect((err as StudioError).status).toBe(400);
    expect((err as StudioError).userMessage).toMatch(re);
    return;
  }
  throw new Error('expected a 400');
};

describe('registry', () => {
  it('owns the reader op (no NOT_AVAILABLE stub left)', () => {
    expect(READER_SANITIZERS.map((s) => s.op)).toEqual(['reader']);
    expect(opSanitizerFor('reader')).toBe(READER_SANITIZERS[0]);
  });
});

describe('sanitizeReaderPatch', () => {
  it('keeps only the keys that were sent, with clean values', () => {
    expect(sanitizeReaderPatch({ turn: 'slide' })).toEqual({ turn: 'slide' });
    expect(sanitizeReaderPatch({ turn: 'flip', turnChosen: true })).toEqual({ turn: 'flip', turnChosen: true });
    expect(sanitizeReaderPatch({ paperTexture: false, ambient: true, guidedOverview: false })).toEqual({ paperTexture: false, ambient: true, guidedOverview: false });
    expect(sanitizeReaderPatch({ credits: '  Written by   Asha\nand Ravi  ' })).toEqual({ credits: 'Written by Asha and Ravi' });
  });

  it('a creator’s pick of the paper turn sticks; undoing it on an old comic brings the flip back', () => {
    // Comics saved before the flip came back stored 'paper' as the default: that reads as the flip.
    const doc = plannedDoc();
    doc.reader = { turn: 'paper', guidedOverview: true, paperTexture: true, ambient: true };
    expect(creatorTurnOf(readerOf(doc))).toBe('flip');
    const ops = sanitizePatchOps(doc, [{ op: 'reader', patch: { turn: 'paper', turnChosen: true } }], sctx);
    const picked = applyOps(doc, ops);
    expect(readerOf(picked)).toMatchObject({ turn: 'paper', turnChosen: true });
    expect(creatorTurnOf(readerOf(picked))).toBe('paper');
    const inverse = inverseOps(doc, ops);
    expect(inverse).toEqual([{ op: 'reader', patch: expect.objectContaining({ turn: 'paper', turnChosen: null }) }]);
    const undone = applyOps(picked, sanitizePatchOps(picked, inverse, sctx));
    expect(readerOf(undone).turnChosen).toBeUndefined();
    expect(creatorTurnOf(readerOf(undone))).toBe('flip');
  });

  it('null and empty text clear a key (deep-merge op: null = clear)', () => {
    expect(sanitizeReaderPatch({ credits: null })).toEqual({ credits: null });
    expect(sanitizeReaderPatch({ dedication: '   ' })).toEqual({ dedication: null });
  });

  it('rejects bad enums, non-booleans, non-text, too-long text, unknown keys and empty patches', () => {
    rejects(() => sanitizeReaderPatch({ turn: 'curl' }), /flip, paper, slide, fade/);
    rejects(() => sanitizeReaderPatch({ turnChosen: 'yes' }), /turnChosen must be true/);
    rejects(() => sanitizeReaderPatch({ turnChosen: false }), /turnChosen must be true/);
    rejects(() => sanitizeReaderPatch({ ambient: 'yes' }), /ambient must be true or false/);
    rejects(() => sanitizeReaderPatch({ credits: 42 }), /credits line must be text/);
    rejects(() => sanitizeReaderPatch({ credits: 'x'.repeat(DOC_LIMITS.readerTextChars + 1) }), /to 140 characters \(it has 141\)/);
    rejects(() => sanitizeReaderPatch({ sound: true }), /Unknown reader setting: sound/);
    rejects(() => sanitizeReaderPatch({}), /Nothing to change/);
    rejects(() => sanitizeReaderPatch(null), /Invalid reader settings/);
    rejects(() => sanitizeReaderPatch(['turn']), /Invalid reader settings/);
  });

  it('explains instead of silently dropping the rejected alias guidedDefault', () => {
    rejects(() => sanitizeReaderPatch({ guidedDefault: true }), /Guided View has been removed/);
  });

  it('strips control and bidi-override characters from text', () => {
    expect(cleanReaderText('For\u0000 Mia‮ and​ Leo')).toBe('For Mia and Leo');
  });

  it('drops lone surrogates (jsonb rejects them) and keeps whole emoji', () => {
    expect(cleanReaderText('For Mia \uD83C and Leo \uDC00🦊')).toBe('For Mia and Leo 🦊');
    expect(sanitizeReaderPatch({ credits: 'Art: Maya \uD83E' })).toEqual({ credits: 'Art: Maya' });
  });
});

describe('through sanitizePatchOps (the UI path)', () => {
  it('commits a clean reader op that merges onto the defaults and never stales a page', () => {
    const doc = plannedDoc();
    const hashes = doc.pages.map((p) => pageSpecHash(doc, p));
    const ops = sanitizePatchOps(doc, [{ op: 'reader', patch: { turn: 'fade', credits: 'By the Rao family' } }], sctx);
    expect(ops).toEqual([{ op: 'reader', patch: { turn: 'fade', credits: 'By the Rao family' } }]);
    const next = applyOps(doc, ops);
    expect(readerOf(next)).toEqual({ ...DEFAULT_READER, turn: 'fade', credits: 'By the Rao family' });
    expect(next.pages.map((p) => pageSpecHash(next, p))).toEqual(hashes);
    const cleared = applyOps(next, sanitizePatchOps(next, [{ op: 'reader', patch: { credits: null } }], sctx));
    expect(readerOf(cleared).credits).toBeUndefined();
    expect(readerOf(cleared).turn).toBe('fade');
  });

  it('Read to me: a creator’s on/off sticks, null hands it back to the book’s kind, undo restores it (fn-readaloud)', () => {
    rejects(() => sanitizeReaderPatch({ readAloud: 'yes' }), /readAloud must be true or false/);
    expect(sanitizeReaderPatch({ readAloud: false })).toEqual({ readAloud: false });
    expect(sanitizeReaderPatch({ readAloud: null })).toEqual({ readAloud: null });
    const doc = plannedDoc();
    // An older comic with no choice: storybooks read aloud, everything else waits for the reader to choose it.
    expect(doc.reader?.readAloud).toBeUndefined();
    expect(readAloudOf(doc)).toBe(doc.format.kind === 'storybook');
    expect(readAloudOf({ ...doc, format: { ...doc.format, kind: 'storybook' } })).toBe(true);
    const on = applyOps(doc, sanitizePatchOps(doc, [{ op: 'reader', patch: { readAloud: true } }], sctx));
    expect(readAloudOf(on)).toBe(true);
    const back = applyOps(on, inverseOps(doc, [{ op: 'reader', patch: { readAloud: true } }]));
    expect(readerOf(back).readAloud).toBeUndefined();
    const offStorybook = applyOps({ ...doc, format: { ...doc.format, kind: 'storybook' } }, [{ op: 'reader', patch: { readAloud: false } }]);
    expect(readAloudOf(offStorybook)).toBe(false);
    // Anything but a boolean is never stored.
    expect(pickReader({ readAloud: 'on' }).readAloud).toBeUndefined();
  });

  it('Readers hear the cast: off unless turned on; on is stored, off clears it, undo restores; old comics keep their hash (TR-1)', () => {
    rejects(() => sanitizeReaderPatch({ castAudio: 'yes' }), /castAudio must be true or false/);
    expect(sanitizeReaderPatch({ castAudio: true })).toEqual({ castAudio: true });
    expect(sanitizeReaderPatch({ castAudio: false })).toEqual({ castAudio: null });
    const doc = plannedDoc();
    expect(readerOf(doc).castAudio).toBeUndefined();
    const on = applyOps(doc, sanitizePatchOps(doc, [{ op: 'reader', patch: { castAudio: true } }], sctx));
    expect(readerOf(on).castAudio).toBe(true);
    const off = applyOps(on, sanitizePatchOps(on, [{ op: 'reader', patch: { castAudio: false } }], sctx));
    expect(readerOf(off).castAudio).toBeUndefined();
    expect(readerOf(applyOps(on, inverseOps(doc, [{ op: 'reader', patch: { castAudio: true } }]))).castAudio).toBeUndefined();
    // Only `true` is ever stored (absent stays absent, so a comic that never used it hashes as before).
    expect(pickReader({ castAudio: 'on' }).castAudio).toBeUndefined();
    expect(pickReader({ castAudio: false }).castAudio).toBeUndefined();
    expect(pickReader({}).castAudio).toBeUndefined();
  });

  it('one bad reader op rejects the whole batch', () => {
    const doc = plannedDoc();
    rejects(
      () => sanitizePatchOps(doc, [{ op: 'brief', patch: { title: 'Ok' } }, { op: 'reader', patch: { turn: 'spin' } }], sctx),
      /Page-turn style/
    );
  });
});
