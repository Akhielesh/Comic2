// "All looks" (the Book card and the chat's looks card): the Look tab, open on "Choose a look". A comic that has a look
// opens that tab on "Your look", where none is listed. One request, taken once by the tab: at once when it is on screen,
// else when it opens.

let wanted = false;
const listeners = new Set<() => void>();

/** Call it right before `setTab('style')`. */
export const askForLooks = (): void => {
  wanted = true;
  listeners.forEach((tell) => tell());
};

/** Whether the looks were asked for since the last time (and no longer after this). */
export const takeLooksAsked = (): boolean => {
  const asked = wanted;
  wanted = false;
  return asked;
};

export const onLooksAsked = (tell: () => void): (() => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};
