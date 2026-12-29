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

let telling = false;
export const tellIfNewVersion = async (): Promise<void> => {
  if (telling) return;
  telling = true;
  if (await newVersionOut()) {
    toast({ title: 'New version ready', message: 'Refresh to use it.', tone: 'active', duration: 0, action: { label: 'Refresh', onClick: loadPageAgain }, onDismiss: () => void (telling = false) });
  } else {
    telling = false;
  }
};
