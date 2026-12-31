/**
 * Where focus goes when a control takes itself away (the coach's Skip, "Redraw the changed pages" once its job starts): the
 * studio's main region, made focusable for that one moment only (a tabindex left on it would take focus on every click
 * inside it), so the next Tab carries on from the work instead of the top of the page.
 */
export const handFocusToMain = (): void => {
  if (typeof document === 'undefined') return;
  const main = document.getElementById('studio-main');
  if (!main) return;
  if (!main.hasAttribute('tabindex')) {
    main.setAttribute('tabindex', '-1');
    main.addEventListener('blur', () => main.removeAttribute('tabindex'), { once: true });
  }
  main.focus({ preventScroll: true });
};
