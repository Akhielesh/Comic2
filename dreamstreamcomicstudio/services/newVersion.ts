// A release replaces the files an open page still asks for. When one of them cannot be fetched, check whether that is
// why, and offer a refresh; the page is never reloaded under the person's hands.

import { toast } from '../components/ds/Toast';

export const loadPageAgain = (): void => window.location.reload();

const ENTRY = 'script[type="module"][src*="/assets/"]';

/** The page as served now starts from another script than this one did. Static files only, never /api. */
export const newVersionOut = async (): Promise<boolean> => {
  const here = document.querySelector(ENTRY)?.getAttribute('src');
  if (!here) return false;
  try {
    const page = await fetch(window.location.href, { cache: 'no-store', headers: { accept: 'text/html' } });
    const html = await page.text();
    return page.ok && html.includes('/assets/') && !html.includes(here);
  } catch {
    return false;
  }
};

let telling: Promise<boolean> | null = null;
const lookAndTell = async (): Promise<boolean> => {
  const out = await newVersionOut();
  // Gone, whether the person closed it or another message took its place: the next missing file says it again.
  const gone = () => void (telling = null);
  if (out) toast({ title: 'New version ready', message: 'Refresh to use it.', tone: 'active', duration: 0, action: { label: 'Refresh', onClick: loadPageAgain }, onDismiss: gone, onLost: gone });
  else telling = null;
  return out;
};
/** Says so once, however many files are missing. False: no new version is out. */
export const tellIfNewVersion = (): Promise<boolean> => (telling ??= lookAndTell());

/** A menu whose file could not be fetched: a new version if that is why, else the connection. The page stays as it is. */
export const tellMenuDidNotOpen = async (): Promise<void> => {
  if (!(await tellIfNewVersion())) toast({ title: 'That menu didn’t open', message: 'Check your connection, then try again.', tone: 'attention' });
};
