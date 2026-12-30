// The Studio inside the iOS app, as chrome (services/appChrome.ts; docs/features/ios-app-bridge.md § 6): the in-app
// stylesheet keyed to one root attribute, and the person's text size restating every absolute font size and line
// height of the page's stylesheets through `--ds-type-scale`, beside each sheet and in its order, inline styles untouched.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  APP_CHROME_ATTR,
  APP_CHROME_CSS,
  STUDIO_TYPE_MAX,
  STUDIO_TYPE_MIN,
  TYPE_SCALE_BARS_CSS,
  TYPE_SCALING_ATTR,
  TYPE_SMALLER_ATTR,
  TYPE_SMALLER_FIELDS_CSS,
  TYPE_SCALE_PROP,
  applyTextScale,
  markAppChrome,
  resetAppChromeForTests,
  restateRules,
  scalesWithType,
  studioTypeScale
} from './appChrome';

const addStyle = (css: string): HTMLStyleElement => {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
  return style;
};
const restatedAfter = (el: Element): string => {
  const next = el.nextElementSibling;
  return next?.hasAttribute('data-ds-type-scale') ? next.textContent ?? '' : '';
};
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
/** The head's own stylesheets that match (walked directly: jsdom's selector cache misses nodes inserted before others). */
const headStyles = (match: (el: Element) => boolean): Element[] => Array.from(document.head.children).filter(match);

afterEach(() => {
  resetAppChromeForTests();
  for (const el of Array.from(document.head.children)) if (el.tagName === 'STYLE') el.remove();
});

describe('the scale the studio applies', () => {
  it('holds the app’s textScale to the studio’s range, in hundredths; nothing said is 1', () => {
    expect(studioTypeScale(null)).toBe(1);
    expect(studioTypeScale(undefined)).toBe(1);
    expect(studioTypeScale(Number.NaN)).toBe(1);
    expect(studioTypeScale(1.234)).toBe(1.23);
    expect(studioTypeScale(3.2)).toBe(STUDIO_TYPE_MAX);
    expect(studioTypeScale(0.8)).toBe(STUDIO_TYPE_MIN);
  });

  it('restates absolute sizes and the --ds-text tokens; relative ones already follow and are left alone', () => {
    for (const v of ['13px', '0.875rem', '1.25rem', '12pt', 'var(--ds-text-base)', 'calc(1rem + 2px)']) expect(scalesWithType(v), v).toBe(true);
    for (const v of ['', '1.2', '1em', '0.85em', '80%', 'inherit', 'larger', 'clamp(12px,2.2vmin,20px)', '4vw', 'var(--ds-other)', `calc(13px * var(${TYPE_SCALE_PROP}, 1))`]) {
      expect(scalesWithType(v), v).toBe(false);
    }
  });
});

describe('restating a stylesheet', () => {
  it('keeps selectors, media and order, carries !important, copies relative sizes as they are, skips rules with no size', () => {
    const style = addStyle(
      [
        '.a{font-size:13px;color:red}',
        '.g{color:blue}',
        '.b{line-height:1.25rem;font-size:.875rem}',
        '.c{font-size:1em;line-height:1.5}',
        '.d{font-size:var(--ds-text-xl)}',
        '@media (min-width: 640px){.sm\\:e{font-size:14px}}',
        '.f{font-size:16px !important}'
      ].join('\n')
    );
    const css = restateRules((style.sheet as CSSStyleSheet).cssRules).join('\n');
    const s = `var(${TYPE_SCALE_PROP}, 1)`;
    expect(css).toContain(`.a{font-size:calc(13px * ${s})}`);
    expect(css).toMatch(new RegExp(`\\.b\\{(font-size:calc\\(\\.875rem \\* var\\(--ds-type-scale, 1\\)\\);line-height:calc\\(1\\.25rem|font-size:calc\\(0\\.875rem)`));
    // Relative sizes already follow; they are copied as they are, so the copy keeps the sheet's order (next test).
    expect(css).toContain('.c{font-size:1em;line-height:1.5}');
    expect(css).not.toContain('.g{');
    expect(css).not.toContain('color');
    expect(css).toContain(`.d{font-size:calc(var(--ds-text-xl) * ${s})}`);
    expect(css).toMatch(/@media \(min-width: 640px\)\s*\{\.sm\\:e\{font-size:calc\(14px \* var\(--ds-type-scale, 1\)\)\}\}/);
    expect(css).toContain(`.f{font-size:calc(16px * ${s}) !important}`);
    expect(css.indexOf('.a{')).toBeLessThan(css.indexOf('.b{'));
    expect(css.indexOf('.b{')).toBeLessThan(css.indexOf('.c{'));
    expect(css.indexOf('.c{')).toBeLessThan(css.indexOf('.d{'));
  });

  it('a later relative line height still beats an earlier absolute one (Tailwind: text-sm, then leading-relaxed)', () => {
    const style = addStyle(
      ['.a{font-size:14px;line-height:20px}', '.b{line-height:1}', '@media (min-width: 640px){.sm\\:c{line-height:1.625}}', '.d{font-size:inherit}'].join('\n')
    );
    const css = restateRules((style.sheet as CSSStyleSheet).cssRules).join('\n');
    expect(css).toContain('.a{font-size:calc(14px * var(--ds-type-scale, 1));line-height:calc(20px * var(--ds-type-scale, 1))}');
    expect(css).toContain('.b{line-height:1}');
    expect(css).toMatch(/@media \(min-width: 640px\)\s*\{\.sm\\:c\{line-height:1\.625\}\}/);
    expect(css).toContain('.d{font-size:inherit}');
    // In the source `.b` follows `.a`; in the copy (which sits after the source) it follows it too, so for an element
    // with both classes `.b`'s line height wins in both, as it did before any scale.
    expect(css.indexOf('.a{')).toBeLessThan(css.indexOf('.b{'));
    expect(css.indexOf('.b{')).toBeLessThan(css.indexOf('.sm\\:c{'));
  });

  it('a sheet with no absolute size needs no copy (the copies around it already sit where their sheets do)', () => {
    const relative = addStyle('.r{line-height:1.5;font-size:1.1em}');
    expect(restateRules((relative.sheet as CSSStyleSheet).cssRules)).toEqual([]);
    applyTextScale(1.3);
    // (The bars' own sheet goes at the end of the head; no restated copy follows this sheet.)
    expect(relative.nextElementSibling?.getAttribute('data-ds-type-scale')).not.toBe('');
  });

  it('a scale puts each sheet’s restated sizes right after it, once, and sets the property on the root', () => {
    const first = addStyle('.x{font-size:12px}');
    const second = addStyle('.y{font-size:20px}');
    expect(applyTextScale(1.3)).toBe(1.3);
    expect(document.documentElement.style.getPropertyValue(TYPE_SCALE_PROP)).toBe('1.3');
    expect(restatedAfter(first)).toContain('.x{font-size:calc(12px * var(--ds-type-scale, 1))}');
    expect(restatedAfter(second)).toContain('.y{font-size:calc(20px * var(--ds-type-scale, 1))}');
    applyTextScale(1.5);
    expect(headStyles((el) => el.getAttribute('data-ds-type-scale') === '')).toHaveLength(2);
    expect(document.documentElement.style.getPropertyValue(TYPE_SCALE_PROP)).toBe('1.5');
  });

  it('the studio’s bars (header, tab bar or rail, the Director Dock’s row) keep the default size, once', () => {
    applyTextScale(1.4);
    applyTextScale(1.2);
    const bars = headStyles((el) => el.getAttribute('data-ds-type-scale') === 'bars');
    expect(bars).toHaveLength(1);
    expect(bars[0].textContent).toContain(TYPE_SCALE_BARS_CSS);
    expect(TYPE_SCALE_BARS_CSS).toBe(':where([data-header],[data-tabbar],[data-rail],[data-director-dock]){--ds-type-scale:1}');
    // That the bars' type really stays put (and the rest grows) is measured in a browser: tests/e2e/studio.textscale.spec.ts.
  });

  it('below the default size the fields keep their own (WebKit zooms into a field under 16 px); above it they grow', () => {
    const root = document.documentElement;
    applyTextScale(STUDIO_TYPE_MIN);
    expect(root.hasAttribute(TYPE_SMALLER_ATTR)).toBe(true);
    const bars = headStyles((el) => el.getAttribute('data-ds-type-scale') === 'bars')[0];
    expect(bars.textContent).toContain(TYPE_SMALLER_FIELDS_CSS);
    // The rule's selector reaches the composer, a field, a select and editable text, never chrome or read-only text.
    const sheet = (bars as HTMLStyleElement).sheet as CSSStyleSheet;
    const rule = Array.from(sheet.cssRules).find((r) => (r as CSSStyleRule).selectorText?.includes(TYPE_SMALLER_ATTR)) as CSSStyleRule;
    expect(rule.style.getPropertyValue(TYPE_SCALE_PROP).trim()).toBe('1');
    const host = document.createElement('div');
    host.innerHTML = '<textarea></textarea><input><select></select><div contenteditable="true"></div><div contenteditable="false"></div><button>Go</button><p>Words</p>';
    document.body.appendChild(host);
    const [textarea, input, select, editable, readOnly, button, words] = Array.from(host.children);
    for (const el of [textarea, input, select, editable]) expect(el.matches(rule.selectorText), el.outerHTML).toBe(true);
    for (const el of [readOnly, button, words]) expect(el.matches(rule.selectorText), el.outerHTML).toBe(false);
    // Larger than the default: fields grow with everything else; the default: nothing held.
    applyTextScale(1.3);
    expect(root.hasAttribute(TYPE_SMALLER_ATTR)).toBe(false);
    expect(textarea.matches(rule.selectorText)).toBe(false);
    applyTextScale(0.9);
    expect(root.hasAttribute(TYPE_SMALLER_ATTR)).toBe(true);
    applyTextScale(1);
    expect(root.hasAttribute(TYPE_SMALLER_ATTR)).toBe(false);
    host.remove();
    // That the composer really stays at 16 px is measured in a browser: tests/e2e/studio.textscale.spec.ts.
  });

  it('a new size lands with transitions held off for that moment only; the same size again does nothing', () => {
    const root = document.documentElement;
    const held: boolean[] = [];
    const setProperty = root.style.setProperty.bind(root.style);
    const spy = vi.spyOn(root.style, 'setProperty').mockImplementation((name: string, value: string | null, priority?: string) => {
      held.push(root.hasAttribute(TYPE_SCALING_ATTR));
      setProperty(name, value, priority);
    });
    applyTextScale(1.4);
    applyTextScale(1.4);
    expect(held).toEqual([true]);
    expect(root.hasAttribute(TYPE_SCALING_ATTR)).toBe(false);
    spy.mockRestore();
    const bars = headStyles((el) => el.getAttribute('data-ds-type-scale') === 'bars')[0];
    expect(bars.textContent).toContain(`:where(html[${TYPE_SCALING_ATTR}]) *`);
    expect(bars.textContent).toContain('{transition:none!important}');
  });

  it('a stylesheet that lands later (a lazy screen) is restated when it arrives', async () => {
    applyTextScale(1.4);
    const late = addStyle('.late{font-size:11px}');
    await flush();
    expect(restatedAfter(late)).toContain('.late{font-size:calc(11px * var(--ds-type-scale, 1))}');
  });

  it('the default size clears the property, so every size is its own again; inline sizes are never touched', () => {
    addStyle('.x{font-size:12px}');
    const lettering = document.createElement('span');
    lettering.style.fontSize = '18px';
    document.body.appendChild(lettering);
    applyTextScale(1.4);
    applyTextScale(1);
    expect(document.documentElement.style.getPropertyValue(TYPE_SCALE_PROP)).toBe('');
    expect(lettering.style.fontSize).toBe('18px');
    lettering.remove();
  });

  it('nothing said: nothing restated, no property', () => {
    const style = addStyle('.x{font-size:12px}');
    expect(applyTextScale(null)).toBe(1);
    expect(restatedAfter(style)).toBe('');
    expect(document.documentElement.style.getPropertyValue(TYPE_SCALE_PROP)).toBe('');
  });
});

describe('no browser feel', () => {
  it('one attribute on the root and one stylesheet keyed to it, both idempotent', () => {
    markAppChrome();
    markAppChrome();
    expect(document.documentElement.hasAttribute(APP_CHROME_ATTR)).toBe(true);
    const sheets = headStyles((el) => el.id === 'ds-app-chrome');
    expect(sheets).toHaveLength(1);
    expect(sheets[0].textContent).toBe(APP_CHROME_CSS);
  });

  it('every rule weighs nothing and is keyed to the attribute, so the web and any component’s own choice win', () => {
    const rules = APP_CHROME_CSS.split('\n');
    for (const rule of rules) expect(rule.startsWith(`:where(html[${APP_CHROME_ATTR}])`), rule).toBe(true);
    // Chrome: no selection, no callout, no zoom from a tap or a pinch that starts there.
    expect(APP_CHROME_CSS).toMatch(/:where\(button,[^)]*\[data-director-dock\]\)\{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;touch-action:pan-x pan-y\}/);
    // Fields keep theirs, after the chrome rule.
    const fields = APP_CHROME_CSS.indexOf('input,textarea,select');
    expect(fields).toBeGreaterThan(APP_CHROME_CSS.indexOf('button,'));
    expect(APP_CHROME_CSS.slice(fields)).toContain('-webkit-user-select:text;user-select:text;-webkit-touch-callout:default');
    expect(APP_CHROME_CSS).toContain('-webkit-tap-highlight-color:transparent');
    // A double tap never zooms the page; a pinch still reaches what allows it (the reader's page).
    expect(APP_CHROME_CSS).toContain(':where(body){touch-action:manipulation}');
  });

  it('a page outside the studio starts its header below the clock and past the app’s Close', () => {
    // The app draws Close 20 px in from the left safe area, 44 px wide (EXPERIENCE.md § 2.4).
    expect(APP_CHROME_CSS).toContain('[data-slot="settings-header"]){padding-top:var(--sa-top,0px);padding-left:64px}');
    expect(APP_CHROME_CSS).toContain(':where([data-slot="settings-header"]){padding-left:calc(64px + var(--sa-left,0px))}');
    expect(APP_CHROME_CSS).toContain('[data-slot="app-header"],');
  });
});
