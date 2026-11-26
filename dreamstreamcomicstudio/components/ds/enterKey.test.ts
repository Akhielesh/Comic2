// @vitest-environment node
// The shared Enter rule (components/ds/enterKey.ts): IME commits never act, touch Enter is a newline, ⌘/Ctrl+Enter
// always sends, and a single-line field commits on a plain Enter only.
import { describe, expect, it } from 'vitest';
import { enterAction, isCommitEnter, isImeComposing, IME_KEY_CODE } from './enterKey';

describe('enterAction', () => {
  it('fine pointer: Enter sends, Shift+Enter is a newline', () => {
    expect(enterAction({ key: 'Enter' }, false)).toBe('send');
    expect(enterAction({ key: 'Enter', shiftKey: true }, false)).toBe('newline');
  });

  it('coarse pointer: Enter is a newline (the Send button sends); Shift+Enter too', () => {
    expect(enterAction({ key: 'Enter' }, true)).toBe('newline');
    expect(enterAction({ key: 'Enter', shiftKey: true }, true)).toBe('newline');
  });

  it('⌘/Ctrl+Enter always sends, on any pointer', () => {
    for (const coarse of [true, false]) {
      expect(enterAction({ key: 'Enter', metaKey: true }, coarse)).toBe('send');
      expect(enterAction({ key: 'Enter', ctrlKey: true }, coarse)).toBe('send');
    }
  });

  it('an IME commit never sends or adds a line: isComposing, React nativeEvent, or Safari keyCode 229', () => {
    for (const coarse of [true, false]) {
      expect(enterAction({ key: 'Enter', isComposing: true }, coarse)).toBe('none');
      expect(enterAction({ key: 'Enter', nativeEvent: { isComposing: true } }, coarse)).toBe('none');
      expect(enterAction({ key: 'Enter', keyCode: IME_KEY_CODE }, coarse)).toBe('none');
      expect(enterAction({ key: 'Enter', nativeEvent: { keyCode: IME_KEY_CODE } }, coarse)).toBe('none');
      // Even ⌘/Ctrl+Enter waits for the composition to end.
      expect(enterAction({ key: 'Enter', metaKey: true, isComposing: true }, coarse)).toBe('none');
    }
  });

  it('any other key does nothing', () => {
    expect(enterAction({ key: 'a' }, false)).toBe('none');
    expect(enterAction({ key: 'Tab' }, true)).toBe('none');
  });
});

describe('isImeComposing', () => {
  it('reads every way a browser reports a composition', () => {
    expect(isImeComposing({ key: 'Enter' })).toBe(false);
    expect(isImeComposing({ key: 'Enter', keyCode: 13 })).toBe(false);
    expect(isImeComposing({ key: 'Enter', nativeEvent: { isComposing: false, keyCode: 13 } })).toBe(false);
    expect(isImeComposing({ key: 'Process', keyCode: 229 })).toBe(true);
    expect(isImeComposing({ key: 'Enter', isComposing: true })).toBe(true);
  });
});

describe('isCommitEnter', () => {
  it('commits on a plain Enter (any modifier), never on an IME commit or another key', () => {
    expect(isCommitEnter({ key: 'Enter' })).toBe(true);
    expect(isCommitEnter({ key: 'Enter', shiftKey: true })).toBe(true);
    expect(isCommitEnter({ key: 'Enter', isComposing: true })).toBe(false);
    expect(isCommitEnter({ key: 'Enter', keyCode: IME_KEY_CODE })).toBe(false);
    expect(isCommitEnter({ key: 'Escape' })).toBe(false);
  });
});
