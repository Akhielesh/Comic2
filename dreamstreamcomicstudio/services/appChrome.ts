// The Studio inside the iOS app, as chrome (docs/ios/README.md § 3.4; docs/features/ios-app-bridge.md § 6): no browser
// feel, and the person's text size. Loaded with services/appBridge.ts (never in a page's first load) and run only
// inside the app on a Studio page (startAppBridge): outside the app nothing here is ever called, so the web is untouched.
//
// No browser feel (EXPERIENCE.md § 6.1 f). One root attribute, `data-ds-app` on <html>, and one stylesheet keyed to it:
// no tap highlight; on chrome (buttons, tabs, menus, chips' controls, headers, the dock) no text selection, no long-press
// callout and no page zoom from a double tap or a pinch that starts there; fields keep selection and callouts; the
// conversation's words, the reader and the art are not chrome and keep everything (the reader's own pinch included).
// Every rule is wrapped in :where(), so it weighs nothing: any component that sets its own touch-action or selection
// keeps it. The one thing the page makes room for is the app's own Close (EXPERIENCE.md § 2.4), which floats in the top
// corner over every page but the studio's (whose header has its own way out): there a page's header starts below the
// clock and past Close, so nothing of it lies under either.
//
// Text size (EXPERIENCE.md § 6.4). A v2 app passes its Dynamic Type as `textScale`; the studio holds it to the range its
// chrome is built for (STUDIO_TYPE_MIN–STUDIO_TYPE_MAX) and sets it as `--ds-type-scale` on <html>. Each stylesheet with
// an absolute `font-size` (px, rem, pt or a `--ds-text-*` token) or an absolute `line-height` gets one restated copy
// beside it: every rule of that sheet that declares either property is copied with the same selector, the same media
// and in the same order, the absolute values as `calc(<value> * var(--ds-type-scale, 1))` and every other value (em, %,
// unitless line heights, keywords) as it is. The copy mirrors its sheet for both properties, so a later `leading-*`
// still beats an earlier `text-sm` line height exactly as in the source: the cascade is unchanged and only the sizes
// grow. Stylesheets that load later (a lazy screen's CSS) are restated when they land. Inline styles are never touched:
// comic lettering (SVG attributes and inline sizes) and art are content and keep their size. A new scale (the app's
// fresh `app.context`) is one property change. The studio's bars (its header, the Chat · Board · Read tab bar or rail,
// the Director Dock's row) keep their size, as an iOS app's own navigation and tab bars do: their rows are fixed, and
// everything they open (menus, sheets, the Director) scales. Below the default size, fields (inputs, text areas,
// selects, editable text) keep their own size: under 16 px WebKit zooms the page when a field gets focus, the browser
// feel this module exists to remove, and the studio's fields are 16 px on touch for exactly that reason.

/** The root attribute the in-app chrome rules key on. */
export const APP_CHROME_ATTR = 'data-ds-app';
/** The custom property every restated size reads. */
export const TYPE_SCALE_PROP = '--ds-type-scale';
/** The smallest and largest scale the studio's chrome takes (the app may say 0.8–3.2; § 3.4). */
export const STUDIO_TYPE_MIN = 0.85;
export const STUDIO_TYPE_MAX = 1.5;

const STYLE_ID = 'ds-app-chrome';
const RESTATED_ATTR = 'data-ds-type-scale';

/** Chrome: what a person taps, never what they read or copy. */
const CHROME = [
  'button',
  '[role="button"]',
  '[role="tab"]',
  '[role="tablist"]',
  '[role="toolbar"]',
  '[role="menu"]',
  '[role="menubar"]',
  '[role="menuitem"]',
  '[role="menuitemradio"]',
  '[role="menuitemcheckbox"]',
  '[role="option"]',
  '[role="listbox"]',
  '[role="switch"]',
  '[role="radio"]',
  '[role="radiogroup"]',
  '[role="checkbox"]',
  '[role="slider"]',
  'label',
  'summary',
  'header',
  'nav',
  'footer',
  '[data-director-dock]'
].join(',');
const FIELDS = 'input,textarea,select,[contenteditable]:not([contenteditable="false"])';

/** The width the app's Close takes from the left safe area: 20 px in, 44 px wide. */
const CLOSE_ROOM = '64px';
const PAGE_HEADERS = '[data-slot="app-header"],[data-slot="app-header-skeleton"],[data-slot="settings-header"]';

/** The in-app chrome stylesheet (zero specificity throughout, see the header). */
export const APP_CHROME_CSS = [
  `:where(html[${APP_CHROME_ATTR}]){-webkit-tap-highlight-color:transparent}`,
  // No double-tap zoom anywhere in the studio; a pinch still reaches what allows it (the reader's page).
  `:where(html[${APP_CHROME_ATTR}]) :where(body){touch-action:manipulation}`,
  `:where(html[${APP_CHROME_ATTR}]) :where(${CHROME}){-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;touch-action:pan-x pan-y}`,
  // After the chrome rule: a field inside a header or a label keeps selection, its callout and typing.
  `:where(html[${APP_CHROME_ATTR}]) :where(${FIELDS}){-webkit-user-select:text;user-select:text;-webkit-touch-callout:default}`,
  // (The comics column inside AppHeader keeps the side safe area itself; Settings' row does not.)
  `:where(html[${APP_CHROME_ATTR}]) :where(${PAGE_HEADERS}){padding-top:var(--sa-top,0px);padding-left:${CLOSE_ROOM}}`,
  `:where(html[${APP_CHROME_ATTR}]) :where([data-slot="settings-header"]){padding-left:calc(${CLOSE_ROOM} + var(--sa-left,0px))}`
].join('\n');

/** The studio's bars: fixed rows that keep their type at its own size (see the header). */
export const TYPE_SCALE_BARS = '[data-header],[data-tabbar],[data-rail],[data-director-dock]';
/** Put the bars back on the default scale (zero specificity: a property set on the bar itself beats inheritance). */
export const TYPE_SCALE_BARS_CSS = `:where(${TYPE_SCALE_BARS}){${TYPE_SCALE_PROP}:1}`;
/** On <html> while the scale is below 1: fields keep their own size (see the header: WebKit's focus zoom). */
export const TYPE_SMALLER_ATTR = 'data-ds-type-smaller';
/** Fields on the default scale below it (zero specificity, like the bars; above 1 they grow with everything else). */
export const TYPE_SMALLER_FIELDS_CSS = `:where(html[${TYPE_SMALLER_ATTR}]) :where(${FIELDS}){${TYPE_SCALE_PROP}:1}`;
/** On <html> only while a new scale lands: nothing transitions then (a new text size is not a motion). */
export const TYPE_SCALING_ATTR = 'data-ds-type-scaling';
const TYPE_SCALING_CSS = [':where(html[ATTR]) *', ':where(html[ATTR]) *::before', ':where(html[ATTR]) *::after']
  .map((selector) => selector.replace('ATTR', TYPE_SCALING_ATTR))
  .join(',')
  .concat('{transition:none!important}');

/** The scale the studio applies for the app's `textScale` (1 when the app says nothing). */
export const studioTypeScale = (textScale: number | null | undefined): number => {
  if (typeof textScale !== 'number' || !Number.isFinite(textScale)) return 1;
  return Math.round(Math.min(STUDIO_TYPE_MAX, Math.max(STUDIO_TYPE_MIN, textScale)) * 100) / 100;
};

// ── Restating sizes ────────────────────────────────────────────────────────────────────────────────────────────────

const ABSOLUTE = /\d(?:px|rem|pt)\b|var\(--ds-text-/;
/** Units that already follow something else (the parent, the viewport, a container): never scaled again. */
const RELATIVE = /\d(?:%|em\b|ex\b|ch\b|vw\b|vh\b|vmin\b|vmax\b|[sdl]v[hw]\b|cq[whib]\b)/;

/** Whether a `font-size` or `line-height` value is an absolute size the type scale restates. */
export const scalesWithType = (value: string): boolean =>
  !!value && ABSOLUTE.test(value) && !RELATIVE.test(value) && !value.includes(TYPE_SCALE_PROP);

const scaled = (value: string): string => `calc(${value} * var(${TYPE_SCALE_PROP}, 1))`;

type RuleLike = CSSRule & { selectorText?: string; style?: CSSStyleDeclaration; cssRules?: CSSRuleList };

/** One rule list's copy: every rule that declares a size, and whether any of them had an absolute one to scale. */
const restateList = (rules: CSSRuleList | readonly CSSRule[]): { css: string[]; scales: boolean } => {
  const css: string[] = [];
  let scales = false;
  for (const rule of Array.from(rules as ArrayLike<CSSRule>) as RuleLike[]) {
    if (typeof rule.selectorText === 'string' && rule.style) {
      const decls: string[] = [];
      for (const prop of ['font-size', 'line-height']) {
        const value = rule.style.getPropertyValue(prop).trim();
        if (!value) continue;
        // Absolute sizes grow with the scale; everything else is copied as it is, so the copy keeps the source's order
        // for this property (a later `line-height:1.625` still beats an earlier `line-height:1.25rem`).
        const grows = scalesWithType(value);
        scales ||= grows;
        decls.push(`${prop}:${grows ? scaled(value) : value}${rule.style.getPropertyPriority(prop) === 'important' ? ' !important' : ''}`);
      }
      if (decls.length) css.push(`${rule.selectorText}{${decls.join(';')}}`);
      continue;
    }
    if (rule.cssRules && rule.cssRules.length) {
      const text = rule.cssText;
      const open = text.indexOf('{');
      if (open <= 0 || !text.startsWith('@')) continue;
      const inner = restateList(rule.cssRules);
      scales ||= inner.scales;
      if (inner.css.length) css.push(`${text.slice(0, open).trim()}{${inner.css.join('')}}`);
    }
  }
  return { css, scales };
};

/**
 * The restated copy of one rule list, as CSS text (nested group rules keep their prelude: @media, @supports, …): every
 * rule that declares a `font-size` or `line-height`, in order, absolute values scaled and the rest as they are. Empty
 * when nothing in the list is absolute: such a sheet needs no copy, since the copies of the sheets around it already sit
 * where their own sheets do.
 */
export const restateRules = (rules: CSSRuleList | readonly CSSRule[]): string[] => {
  const { css, scales } = restateList(rules);
  return scales ? css : [];
};

let restatedSheets = new WeakSet<Node>();
let observer: MutationObserver | null = null;

const ownRule = (node: Node | null): boolean =>
  !!node && node instanceof Element && (node.id === STYLE_ID || node.hasAttribute(RESTATED_ATTR));

/** Restate one stylesheet's sizes in a <style> right after it. A sheet the page cannot read (another origin) is skipped. */
const restateSheet = (sheet: CSSStyleSheet | null): void => {
  const owner = sheet?.ownerNode;
  if (!sheet || !owner || restatedSheets.has(owner) || ownRule(owner)) return;
  let rules: CSSRuleList;
  try {
    rules = sheet.cssRules;
  } catch {
    return;
  }
  restatedSheets.add(owner);
  const css = restateRules(rules);
  if (!css.length) return;
  const style = document.createElement('style');
  style.setAttribute(RESTATED_ATTR, '');
  style.textContent = css.join('\n');
  owner.parentNode?.insertBefore(style, owner.nextSibling);
};

const restateNode = (node: Node): void => {
  if (!(node instanceof HTMLStyleElement || node instanceof HTMLLinkElement) || ownRule(node)) return;
  if (node instanceof HTMLLinkElement && !/\bstylesheet\b/i.test(node.rel)) return;
  const sheet = node.sheet as CSSStyleSheet | null;
  if (sheet) restateSheet(sheet);
  else node.addEventListener('load', () => restateSheet(node.sheet as CSSStyleSheet | null), { once: true });
};

let restating = false;

/**
 * Restate every stylesheet on the page now, and each one that lands later, and keep the bars at size (and, below the
 * default size, the fields). Once per page.
 */
const restateAll = (): void => {
  if (restating || typeof document === 'undefined') return;
  restating = true;
  for (const sheet of Array.from(document.styleSheets)) restateSheet(sheet);
  const bars = document.createElement('style');
  bars.setAttribute(RESTATED_ATTR, 'bars');
  bars.textContent = `${TYPE_SCALE_BARS_CSS}\n${TYPE_SMALLER_FIELDS_CSS}\n${TYPE_SCALING_CSS}`;
  document.head.appendChild(bars);
  if (typeof MutationObserver !== 'function') return;
  observer = new MutationObserver((records) => {
    for (const record of records) record.addedNodes.forEach(restateNode);
  });
  observer.observe(document.head, { childList: true });
};

// ── The page ───────────────────────────────────────────────────────────────────────────────────────────────────────

let chromeStyle: HTMLStyleElement | null = null;

/** Turn the in-app chrome on (idempotent): the root attribute and its stylesheet. */
export const markAppChrome = (): void => {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (!root.hasAttribute(APP_CHROME_ATTR)) root.setAttribute(APP_CHROME_ATTR, '');
  if (chromeStyle?.isConnected) return;
  chromeStyle = document.createElement('style');
  chromeStyle.id = STYLE_ID;
  chromeStyle.textContent = APP_CHROME_CSS;
  document.head.appendChild(chromeStyle);
};

/**
 * Apply the app's text size: `textScale` held to the studio's range. 1 (or none) clears the property, so every size is
 * its own again; anything else sets it and restates the page's sizes the first time. The same size again does nothing.
 * A new size lands at once, with transitions held off while the page takes it: a control that transitions everything
 * would otherwise animate its words to the new size, which reduced motion forbids and nobody asked for.
 */
export const applyTextScale = (textScale: number | null | undefined): number => {
  const scale = studioTypeScale(textScale);
  if (typeof document === 'undefined') return scale;
  const root = document.documentElement;
  const value = scale === 1 ? '' : String(scale);
  if (root.style.getPropertyValue(TYPE_SCALE_PROP) === value) return scale;
  if (scale !== 1) restateAll();
  root.setAttribute(TYPE_SCALING_ATTR, '');
  // Below the default size the fields keep theirs (TYPE_SMALLER_FIELDS_CSS): no focus zoom.
  root.toggleAttribute(TYPE_SMALLER_ATTR, scale < 1);
  if (scale === 1) root.style.removeProperty(TYPE_SCALE_PROP);
  else root.style.setProperty(TYPE_SCALE_PROP, value);
  // Take the new sizes now, while nothing may transition; afterwards nothing has changed, so nothing starts.
  void root.offsetWidth;
  root.removeAttribute(TYPE_SCALING_ATTR);
  return scale;
};

/** Tests only: take the attribute, the property and every added stylesheet away. */
export const resetAppChromeForTests = (): void => {
  observer?.disconnect();
  observer = null;
  restating = false;
  restatedSheets = new WeakSet<Node>();
  if (typeof document === 'undefined') return;
  document.documentElement.removeAttribute(APP_CHROME_ATTR);
  document.documentElement.removeAttribute(TYPE_SCALING_ATTR);
  document.documentElement.removeAttribute(TYPE_SMALLER_ATTR);
  document.documentElement.style.removeProperty(TYPE_SCALE_PROP);
  chromeStyle = null;
  for (const el of Array.from(document.head.children)) if (ownRule(el)) el.remove();
};
