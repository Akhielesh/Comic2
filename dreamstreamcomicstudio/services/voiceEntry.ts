// "Talk by voice" (the landing's link, AUTH_WORKSPACE_PATHS.voice = /?view=chat&voice=1) asks Chat for one voice
// entry. The flag is read ONCE: the first look takes it out of the address bar (history.replaceState, keeping the
// history entry's state), so later visits to Chat, a reload or the sign-in return never repeat it.

let pending = false;

const capture = (): void => {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get('voice') !== '1') return;
    pending = true;
    url.searchParams.delete('voice');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    /* no history API: the flag is still taken once below */
  }
};

/** True while a voice entry waits to be taken (Chat opens on its chat view for it). */
export const hasVoiceEntry = (): boolean => {
  capture();
  return pending;
};

/** Take the voice entry: true once, then false until the address asks again. */
export const takeVoiceEntry = (): boolean => {
  capture();
  const was = pending;
  pending = false;
  return was;
};
