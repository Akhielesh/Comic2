// @vitest-environment node
// Who answers a chat turn: a source that works, with the person's locks, keys and money rules kept, and one plain line
// when it is not the one they chose.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetSharedKeyCircuit, markProviderRefused } from './providerCircuit.js';
import {
  chooseSource,
  directModelId,
  isBlindDirectModel,
  movedNotice,
  nextSource,
  noSourceMessage,
  readTurnRouting,
  sameModelElsewhere,
  seeingDirectModel,
  type SourceKeys,
  type TurnRouting
} from './turnSource.js';

vi.mock('../lib/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const ours = (key = 'k') => ({ key, byok: false });
const theirs = (key = 'own') => ({ key, byok: true });
const none = { key: null, byok: false };
const turn = (over: Partial<TurnRouting> = {}): TurnRouting => ({ strict: false, freeOnly: false, ...over });
const pick = (over: Partial<TurnRouting>, keys: SourceKeys, allowed?: (p: string) => boolean) => chooseSource(turn(over), keys, allowed);

beforeEach(() => __resetSharedKeyCircuit());

describe('what a request says', () => {
  it('a request without routing is an older client and is left to the older rule', () => {
    expect(readTurnRouting({ model: 'vendor/a', source: 'openai' }, { source: 'openai' })).toBeNull();
    expect(readTurnRouting(undefined)).toBeNull();
  });

  it('reads the picks of the chat and the two promises of Settings', () => {
    expect(readTurnRouting({ routing: 'pinned', model: ' vendor/a ', onlyThisModel: true, lockedSource: 'gemini' }, { source: 'openai' })).toEqual({
      asked: 'openai',
      locked: 'gemini',
      preferred: undefined,
      model: 'vendor/a',
      strict: true,
      freeOnly: false
    });
    // "Only this model" without a model is no promise, and an unknown source is none.
    expect(readTurnRouting({ routing: 'auto', onlyThisModel: true, preferredSource: 'nowhere' })).toMatchObject({ strict: false, preferred: undefined });
  });
});

describe('the source of a turn', () => {
  it('the picked source answers while its key works', () => {
    expect(pick({ asked: 'openai' }, { openrouter: ours(), openai: theirs() })).toEqual({ provider: 'openai', apiKey: 'own' });
  });

  it('a picked source without a key hands over, and says from where and why', () => {
    expect(pick({ asked: 'openai' }, { openrouter: ours(), openai: none })).toEqual({
      provider: 'openrouter',
      apiKey: 'k',
      moved: { from: 'openai', reason: 'no-key' }
    });
    expect(pick({ asked: 'openai' }, { openrouter: ours(), openai: none }, (p) => p !== 'openai')?.moved?.reason).toBe('off');
  });

  it('the picked model’s own source comes before Auto’s order, then the preferred one', () => {
    const keys: SourceKeys = { openrouter: none, nvidia: ours(), anthropic: ours(), gemini: ours() };
    expect(pick({ asked: 'openrouter', model: 'anthropic/claude-haiku-4.5' }, keys)?.provider).toBe('anthropic');
    expect(pick({ asked: 'openrouter', preferred: 'gemini' }, keys)?.provider).toBe('gemini');
  });

  it('a lock in Settings is never left', () => {
    expect(pick({ asked: 'openai', locked: 'openai' }, { openrouter: ours(), openai: none })).toBeNull();
    expect(pick({ locked: 'gemini' }, { openrouter: ours(), gemini: ours() })?.provider).toBe('gemini');
    expect(pick({ asked: 'openai', locked: 'gemini' }, { openai: none, gemini: ours() })).toMatchObject({ provider: 'gemini', moved: { from: 'openai' } });
  });

  it('"only this model" stays with its source', () => {
    expect(pick({ asked: 'openai', model: 'gpt-4o', strict: true }, { openrouter: ours(), openai: none })).toBeNull();
  });

  it('Free only moves to the gateway or nowhere', () => {
    expect(pick({ asked: 'openai', freeOnly: true }, { gemini: ours(), openai: none })).toBeNull();
    expect(pick({ asked: 'openai', freeOnly: true }, { openrouter: ours(), openai: none })?.provider).toBe('openrouter');
  });

  it('a preferred source is tried first and passed over when it has no key', () => {
    expect(pick({ preferred: 'gemini' }, { openrouter: ours(), gemini: ours() })).toEqual({ provider: 'gemini', apiKey: 'k' });
    expect(pick({ preferred: 'gemini' }, { openrouter: ours(), gemini: none })).toMatchObject({ provider: 'openrouter', moved: { from: 'gemini' } });
  });

  it('a source that turned our key down is passed over; a person’s own key is not', () => {
    markProviderRefused('openrouter');
    expect(pick({}, { openrouter: ours(), gemini: ours() })).toMatchObject({ provider: 'gemini', moved: { from: 'openrouter', reason: 'refused' } });
    expect(pick({}, { openrouter: theirs(), gemini: ours() })).toEqual({ provider: 'openrouter', apiKey: 'own' });
    // Nobody else: it is asked again rather than giving up.
    expect(pick({}, { openrouter: ours() })).toEqual({ provider: 'openrouter', apiKey: 'k' });
  });

  it('a chat with connected content goes to a confirmed source before another one', () => {
    const keys: SourceKeys = { openrouter: none, nvidia: ours(), openai: ours() };
    expect(chooseSource(turn({ asked: 'openrouter' }), keys, () => true, (id) => id === 'nvidia')?.provider).toBe('openai');
    expect(chooseSource(turn({ asked: 'openrouter' }), { nvidia: ours() }, () => true, () => true)?.provider).toBe('nvidia');
  });

  it('nothing works: no source', () => {
    expect(pick({}, {})).toBeNull();
  });
});

describe('the next source', () => {
  it('stays on the same purse when asked to', () => {
    const keys: SourceKeys = { openrouter: ours(), openai: theirs(), gemini: ours() };
    expect(nextSource(keys, { not: ['openrouter'], sameBilling: false })?.provider).toBe('gemini');
    expect(nextSource(keys, { not: ['openrouter'], sameBilling: true })?.provider).toBe('openai');
    expect(nextSource({ openrouter: ours(), openai: theirs() }, { not: ['openrouter'], sameBilling: false })).toBeNull();
  });

  it('a picture goes only where it can be seen', () => {
    const keys: SourceKeys = { nvidia: ours(), deepseek: ours(), gemini: ours() };
    expect(nextSource(keys, { not: [], sees: true })?.provider).toBe('gemini');
  });
});

describe('the same model under another name', () => {
  it('ignores the vendor prefix and the way versions are written', () => {
    expect(sameModelElsewhere('anthropic/claude-haiku-4.5', 'claude-haiku-4-5')).toBe(true);
    expect(sameModelElsewhere('vendor/a:free', 'vendor/a')).toBe(false);
    expect(sameModelElsewhere('', '')).toBe(false);
    expect(directModelId('openai', 'openai/gpt-4o-mini')).toBe('gpt-4o-mini');
    expect(directModelId('openai', 'vendor/unknown')).toBeUndefined();
  });

  it('knows who sees pictures', () => {
    expect(isBlindDirectModel('openai', 'gpt-4o-mini')).toBe(false);
    expect(isBlindDirectModel('deepseek', 'deepseek-chat')).toBe(true);
    expect(isBlindDirectModel('openai', 'a-model-nobody-listed')).toBe(false);
    expect(seeingDirectModel('deepseek')).toBeUndefined();
    expect(seeingDirectModel('gemini')).toBeTruthy();
  });
});

describe('the words', () => {
  const plain = (text: string) => {
    expect(text).not.toMatch(/!|—|undefined|_KEY|env\b/);
    return text;
  };

  it('names what was left, who answered, on whose bill, and what to do', () => {
    const note = movedNotice({ reason: 'no-key', source: 'openai' }, { provider: 'gemini', model: 'gemini-2.5-flash', own: true }, () => undefined);
    expect(plain(note.message)).toContain('There is no OpenAI key to use here');
    expect(note.message).toContain('on your own Google');
    expect(plain(note.fix!)).toContain('Settings');
  });

  it('a free answer is not said to use anything up', () => {
    const note = movedNotice({ reason: 'no-key', source: 'openai' }, { provider: 'openrouter', model: 'vendor/a:free', own: false });
    expect(note.message).not.toMatch(/usage/);
  });

  it('every reason reads as a sentence', () => {
    for (const reason of ['no-key', 'off', 'refused', 'not-chat', 'blind', 'without-picture', 'gateway', 'capped'] as const) {
      const note = movedNotice({ reason, model: 'vendor/a', source: 'openai' }, { provider: 'openrouter', model: 'vendor/b', own: false }, (id) => (id === 'vendor/a' ? 'Model A' : 'Model B'));
      expect(plain(note.message)).toMatch(/\.$/);
      expect(plain(note.fix || '')).toMatch(/\.$/);
      expect(note.message).toContain(reason === 'without-picture' ? 'Model A' : 'Model B');
    }
    expect(movedNotice({ reason: 'capped' }, { provider: 'openrouter', model: 'vendor/b:free', own: false }).message).not.toContain('you picked');
  });

  it('a turn nobody can take says which key is missing', () => {
    expect(noSourceMessage(turn({ locked: 'openai' }))).toMatchObject({ source: 'openai', locked: true });
    expect(plain(noSourceMessage(turn({ locked: 'openai' })).message)).toContain('answer this one with Auto');
    expect(noSourceMessage(turn({ locked: 'openai' }), () => false).message).toContain('turned off under Sources');
    expect(noSourceMessage(turn({ asked: 'openai', model: 'gpt-4o', strict: true }))).not.toHaveProperty('locked');
    plain(noSourceMessage(turn({ freeOnly: true })).message);
    plain(noSourceMessage(turn()).message);
  });
});
