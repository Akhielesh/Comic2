// Where a list was left: how far it was scrolled and what it was showing, for the way back to it. In memory only, so a
// reload or another tab starts at the top.

export interface KeptPlace<V> {
  top: number;
  view: V;
}

const places = new Map<string, KeptPlace<unknown>>();

export const keepPlace = <V>(key: string, place: KeptPlace<V>): void => void places.set(key, place);
export const keptPlace = <V>(key: string): KeptPlace<V> | undefined => places.get(key) as KeptPlace<V> | undefined;
export const forgetPlaces = (): void => places.clear();

/** What scrolls `el`: the nearest box around it that scrolls, or the page. */
export const scrollRootOf = (el: Element): Element => {
  for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) {
    if (/^(auto|scroll)$/.test(getComputedStyle(box).overflowY)) return box;
  }
  return document.scrollingElement ?? document.documentElement;
};
