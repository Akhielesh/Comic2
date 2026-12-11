import React from 'react';
import { Button } from './ds/Button';

/** Apple's logo mark, the artwork Apple's Sign in with Apple guidelines put before the words; it takes the label colour. */
const APPLE_MARK = 'M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701';

/**
 * Apple's button styles, by theme, from the styles Apple's Sign in with Apple guidelines allow:
 * - light: "white with outline", the Button `outline` variant (Google's look: a white face, an ink mark and label, a
 *   hairline edge), so the form's own submit stays the card's one primary (clean-and-smooth C1);
 * - dark: "white", the only style Apple allows on a dark background: the ink fill (white in dark) with the canvas
 *   for the mark and label. Beside "Enter Studio" on a desk view it is a second primary, a named exception
 *   (clean-and-smooth.md §6).
 * Apple asks for no other colour, so the dark hover only dims it.
 */
export const APPLE_BUTTON_DARK = 'dark:border-transparent dark:bg-[var(--ds-ink)] dark:text-[var(--ds-canvas)] dark:hover:border-transparent dark:hover:bg-[var(--ds-ink)] dark:hover:opacity-90';

/** "Continue with Apple": full width, the same height as the other sign-in buttons (44 px on touch). */
export function AppleSignInButton({ loading, disabled, onClick }: { loading: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <Button type="button" variant="outline" size="lg" data-provider="apple" className={`w-full ${APPLE_BUTTON_DARK}`} loading={loading} disabled={disabled} onClick={onClick}>
      {loading ? null : <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className="size-[1.125rem]" fill="currentColor"><path d={APPLE_MARK} /></svg>}
      Continue with Apple
    </Button>
  );
}
