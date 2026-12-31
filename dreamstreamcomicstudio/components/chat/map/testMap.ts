// For tests only: what Leaflet needs from a page and jsdom does not have. Import this before anything that may load a
// map. The map is 800 by 400 px, nothing is animated and no tile is fetched (jsdom does not load pictures).
import { vi } from 'vitest';

Object.defineProperty(SVGSVGElement.prototype, 'createSVGRect', { configurable: true, value: () => ({}) });
export const box = { width: 800, height: 400 };
for (const [name, of] of [['clientWidth', 'width'], ['offsetWidth', 'width'], ['clientHeight', 'height'], ['offsetHeight', 'height']] as const) {
  Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => box[of] });
}
const media = window.matchMedia;
export const coarse = { on: false };
window.matchMedia = ((query: string) => ({ ...media.call(window, query), matches: /reduced-motion/.test(query) || (coarse.on && /pointer: coarse/.test(query)) })) as typeof window.matchMedia;
window.requestAnimationFrame = ((run: FrameRequestCallback) => window.setTimeout(() => run(performance.now()), 0)) as typeof window.requestAnimationFrame;
window.cancelAnimationFrame = (id) => window.clearTimeout(id);

/** How many maps have been built. */
export const countMaps = async (): Promise<() => number> => {
  const L = (await import('leaflet')).default;
  const built = vi.spyOn(L, 'map');
  return () => built.mock.calls.length;
};
export const pinNamed = (name: RegExp | string): HTMLElement | undefined =>
  [...document.querySelectorAll<HTMLElement>('.ds-map-mark[aria-label]')].find((el) => (typeof name === 'string' ? el.getAttribute('aria-label')!.includes(name) : name.test(el.getAttribute('aria-label')!)));
