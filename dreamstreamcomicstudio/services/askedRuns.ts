// Which answers this tab asked for itself. What a finished answer sets off (the summary of older messages, the next
// questions, what to remember) is bought by the page that asked, so two devices on one chat never buy it twice. That page
// may have been reloaded meanwhile: this tab's sessionStorage remembers its last run ids (random, nothing about the
// chat), so the answer it picks up again is still its own.

const KEY = 'ds_chat_asked_runs';
const KEPT = 12;

let here: string[] = [];

const read = (): string[] => {
  try {
    const list: unknown = JSON.parse(window.sessionStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
};

export const rememberAsked = (runId: string): void => {
  here = [...new Set([...read(), ...here])].filter((id) => id !== runId).concat(runId).slice(-KEPT);
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(here));
  } catch {
    /* storage is unavailable: known until the page is gone */
  }
};

export const askedHere = (runId: string): boolean => here.includes(runId) || read().includes(runId);
