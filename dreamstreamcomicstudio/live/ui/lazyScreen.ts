// A screen that is fetched when it is opened, drawn only once its stylesheet is really in.
//
// The build already waits for a lazy file's CSS, but only the first time it is asked for: once a sheet's download has
// begun, a second screen that needs the same one is drawn at once, styled or not. So one dropped connection left every
// later monitor screen bare until a reload, and the Invite sheet could open unstyled over a page still loading its own.
// Here every screen waits for the sheets still on their way, and asks again, once, for one that failed. A sheet that
// fails twice is a screen that didn't open (ScreenBoundary offers the reload).
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

const SHEETS = 'link[rel="stylesheet"]';

/** The first load's own sheets: they hold up the first paint, so they are not waited for here. */
const first = new WeakSet<Element>();
/** How each sheet's download ended; one that isn't here is still on its way. */
const ended = new WeakMap<Element, 'in' | 'failed'>();
/** The second try for a sheet that failed, shared by every screen that asks while it runs. */
const retries = new WeakMap<Element, Promise<void>>();

if (typeof document !== 'undefined') {
  for (const link of document.querySelectorAll(SHEETS)) first.add(link);
  // A <link>'s load and error don't bubble, but they do pass the document on the way down.
  for (const [type, how] of [['load', 'in'], ['error', 'failed']] as const) {
    document.addEventListener(type, (e) => {
      if (e.target instanceof HTMLLinkElement) ended.set(e.target, how);
    }, true);
  }
}

/** Our own files only: a sheet something else put in the page (a browser extension) never holds a screen up. */
const laterSheets = (): HTMLLinkElement[] =>
  typeof document === 'undefined' ? [] : [...document.querySelectorAll<HTMLLinkElement>(SHEETS)].filter((l) => !first.has(l) && l.href.startsWith(`${location.origin}/`));

const settled = (link: HTMLLinkElement) =>
  new Promise<void>((resolve, reject) => {
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => reject(new Error(`Unable to load the stylesheet ${link.href}`)), { once: true });
  });

/** Ask for a failed sheet again, in the same place in <head> so the order its rules win in stays. */
function again(link: HTMLLinkElement): Promise<void> {
  let retry = retries.get(link);
  if (!retry) {
    const fresh = link.cloneNode() as HTMLLinkElement;
    retry = settled(fresh);
    retries.set(link, retry);
    link.replaceWith(fresh);
  }
  return retry;
}

async function ready(link: HTMLLinkElement): Promise<void> {
  if (ended.get(link) === 'in') return;
  if (ended.get(link) !== 'failed') {
    try {
      return await settled(link);
    } catch {
      // It failed while this screen waited: the one second try below.
    }
  }
  await again(link);
}

/** What `load` brings, once every stylesheet asked for since the first load is in. */
export async function withStyles<T>(load: () => Promise<T>): Promise<T> {
  let got: T;
  try {
    got = await load();
  } catch (error) {
    // The build gives up when a sheet fails, before it fetches the screen: ask for the screen again, and for the sheet
    // below. Anything else that failed (the screen's own file) is not ours to retry.
    if (!laterSheets().some((l) => ended.get(l) === 'failed')) throw error;
    got = await load();
  }
  await Promise.all(laterSheets().map(ready));
  return got;
}

/** `React.lazy` for a named component whose file may bring its own stylesheet. */
export const lazyScreen = <T extends ComponentType<any>>(load: () => Promise<T>): LazyExoticComponent<T> =>
  lazy(() => withStyles(load).then((component) => ({ default: component })));
