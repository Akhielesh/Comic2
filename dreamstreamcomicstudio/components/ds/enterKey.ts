/**
 * What Enter does in a text field (contract §13.4), shared by every composer and every single-line field that
 * commits on Enter.
 *
 * - An IME composition (Japanese, Chinese, Korean…) owns the keyboard: the Enter that picks a candidate never sends
 *   and never commits. Browsers say so with `isComposing` (React: `nativeEvent.isComposing`); Safari reports the
 *   candidate Enter as keyCode 229 with `isComposing` false, so 229 counts as composing too.
 * - Multi-line composers (`enterAction`): ⌘/Ctrl+Enter always sends. On a coarse pointer (phones AND tablets) a plain
 *   Enter is a newline and the Send button sends, as in mainstream mobile chat apps, so a half-typed thought never
 *   goes out by accident. On a fine pointer Enter sends and Shift+Enter is a newline.
 * - Single-line fields (`isCommitEnter`): Enter commits unless it is an IME commit.
 *
 * Pure: pass the React event (or anything with the same fields) and, for composers, `useFormFactor().coarse`.
 */

/** The parts of a keyboard event these rules read (a React KeyboardEvent, a DOM KeyboardEvent or a plain object). */
export interface EnterKeyLike {
  key: string;
  shiftKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
  nativeEvent?: { isComposing?: boolean; keyCode?: number };
}

export type EnterAction = 'send' | 'newline' | 'none';

/** Safari's keyCode for a key pressed while an IME composition is open. */
export const IME_KEY_CODE = 229;

/** The key belongs to an open IME composition (never act on it). */
export const isImeComposing = (e: EnterKeyLike): boolean =>
  Boolean(e.isComposing || e.nativeEvent?.isComposing) || e.keyCode === IME_KEY_CODE || e.nativeEvent?.keyCode === IME_KEY_CODE;

/** A multi-line composer's Enter: 'send', 'newline' (the textarea's own default) or 'none' (not Enter, or an IME commit). */
export const enterAction = (e: EnterKeyLike, coarse: boolean): EnterAction => {
  if (e.key !== 'Enter' || isImeComposing(e)) return 'none';
  if (e.metaKey || e.ctrlKey) return 'send';
  if (coarse || e.shiftKey) return 'newline';
  return 'send';
};

/** A single-line field's Enter that commits (a rename, a title): Enter, and not an IME commit. */
export const isCommitEnter = (e: EnterKeyLike): boolean => e.key === 'Enter' && !isImeComposing(e);
