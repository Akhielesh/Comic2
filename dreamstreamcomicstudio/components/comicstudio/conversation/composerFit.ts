// The studio composer adapts to its OWN width, never the viewport's: a 290 px chat column on a tablet is as tight as a
// phone, and a 390 px column on a laptop is tighter than most phones. The row of tools is the same at every width (+,
// the mic, Send); only the words beside them step aside in a tight box.

/** From this composer width: the long placeholder, "{Tier} · {Model}", and Queue and Stop drawing spelled out. */
export const ROOMY_PX = 400;

/** `width` 0 = not measured yet: a phone stands in for tight, anything else for roomy. */
export const composerRoomy = (width: number, phone: boolean): boolean => (width > 0 ? width >= ROOMY_PX : !phone);
