// Which note each note tile is turned to, on this device.
const SHOWN_KEY = 'ds.board.padNote.v1';
export const shownNote = (tileId: string): string | undefined => { try { return (JSON.parse(localStorage.getItem(SHOWN_KEY) ?? '{}') as Record<string, string>)[tileId]; } catch { return undefined; } };
/** The board bar can turn a note tile that is already open to the note it just wrote. */
const fans = new Set<(tileId: string, id: string) => void>();
export const onNoteShown = (fn: (tileId: string, id: string) => void) => { fans.add(fn); return () => void fans.delete(fn); };
export const turnToNote = (tileId: string, id: string) => { rememberNote(tileId, id); for (const fn of fans) fn(tileId, id); };
export const rememberNote = (tileId: string, id: string) => { try { localStorage.setItem(SHOWN_KEY, JSON.stringify({ ...(JSON.parse(localStorage.getItem(SHOWN_KEY) ?? '{}') as object), [tileId]: id })); } catch { /* it opens on the newest */ } };
