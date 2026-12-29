// The studio follows its own work from page to page (useStudio), and a page's fields and sheets go with it when it
// changes. This says when somebody is in the middle of something on the board, so the studio waits:
//   • a text field there has the cursor;
//   • a form there holds words nobody has sent yet (a note not added): most fields save on leaving them, a form waits
//     for its own button;
//   • a sheet or dialog is open, unless it is the one for talking to the Director (the phone's ask sheet), which stays.
// The message box is not on the board, so typing to the Director never holds the studio back.

const BOARD = '[data-board]';
const TEXT_INPUTS = new Set(['text', 'search', 'url', 'email', 'tel', 'number', 'password']);

type TextField = HTMLInputElement | HTMLTextAreaElement;

const boardField = (target: EventTarget | null): TextField | null => {
  if (!(target instanceof HTMLTextAreaElement) && !(target instanceof HTMLInputElement && TEXT_INPUTS.has(target.type))) return null;
  return !target.readOnly && target.closest(BOARD) ? target : null;
};

/** Fields inside a form on the board that were typed in, for as long as they are on screen with words in them. */
const unsent = new Set<TextField>();
const wordsWaiting = (): boolean => {
  for (const field of unsent) if (!field.isConnected || !field.value.trim()) unsent.delete(field);
  return unsent.size > 0;
};

const sheetOpen = (): boolean => Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).some((el) => !el.querySelector('[data-composer]') && !el.closest('[data-composer]'));

/** Changing page now would take something from the person's hands. */
export const boardInUse = (): boolean => typeof document !== 'undefined' && (!!boardField(document.activeElement) || wordsWaiting() || sheetOpen());

/** Told on every keystroke in a field on the board, and on leaving one (the next field comes next); returns how to stop. */
export const onBoardTyping = (typed: () => void): (() => void) => {
  if (typeof document === 'undefined') return () => undefined;
  const onField = (e: Event) => {
    const field = boardField(e.target);
    if (!field) return;
    if (e.type === 'input' && field.form && field.type !== 'search') unsent.add(field);
    typed();
  };
  document.addEventListener('input', onField, true);
  document.addEventListener('focusout', onField, true);
  return () => {
    document.removeEventListener('input', onField, true);
    document.removeEventListener('focusout', onField, true);
  };
};
