// Which note each note tile is turned to, on this device.
const SHOWN_KEY = 'ds.board.padNote.v1';
export const shownNote = (tileId: string): string | undefined => { try { return (JSON.parse(localStorage.getItem(SHOWN_KEY) ?? '{}') as Record<string, string>)[tileId]; } catch { return undefined; } };
export const rememberNote = (tileId: string, id: string) => { try { localStorage.setItem(SHOWN_KEY, JSON.stringify({ ...(JSON.parse(localStorage.getItem(SHOWN_KEY) ?? '{}') as object), [tileId]: id })); } catch { /* it opens on the newest */ } };
