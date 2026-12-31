// The one way from a card that says "you are signed out" to the sign-in page (the same window-event pattern as
// components/account/accountNav.ts): App answers with onSignInRequest. When nothing answers (an embed, a test page),
// the request loads the app's own sign-in address.

const SIGN_IN_EVENT = 'ds:sign-in';

/** Ask App for its sign-in page. What the person wrote stays saved on this device. */
export const requestSignIn = (): void => {
  if (typeof window === 'undefined') return;
  const handled = !window.dispatchEvent(new CustomEvent(SIGN_IN_EVENT, { cancelable: true }));
  if (!handled) window.location.assign('/?view=auth');
};

/** App's side: `open` shows the sign-in page. Returns the way to stop listening. */
export const onSignInRequest = (open: () => void): (() => void) => {
  const listen = (event: Event) => {
    event.preventDefault();
    open();
  };
  window.addEventListener(SIGN_IN_EVENT, listen);
  return () => window.removeEventListener(SIGN_IN_EVENT, listen);
};
