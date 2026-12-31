// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { RULES, THEMES, color, contrast, declaration } from './streamTokens';

/**
 * The Usage UI's small text (11.5 to 13.5 px) must reach WCAG AA, 4.5:1, on the surfaces it sits on, in BOTH themes.
 * This reads the real CSS, wherever the rule lives (the Usage card brings usage.css; the cost lines that first-load
 * screens draw are in screens.css), so a hue too pale to read fails here.
 */

/** The last `color:` any sheet gives exactly this selector (grouped selectors included). */
function colorOf(selector: string): string | null {
  let found: string | null = null;
  for (const { rules } of RULES) {
    for (const r of rules) {
      if (!r.selector.split(',').map((s) => s.trim()).includes(selector)) continue;
      found = declaration(r.body, 'color') ?? found;
    }
  }
  return found;
}

const SMALL_TEXT = [
  '.usage-allow.is-warn .usage-pct', // the 80% state's percent
  '.usage-allow.is-full .usage-pct', // the 100% state's percent
  '.usage-empty', // "Nothing went through our servers this month…"
  '.usage-free .usage-group-title', // "FREE · ON YOUR DEVICES AND DIRECT LINKS"
  '.cost-line', // Quick start's path line (12 px), through our servers or not
  '.usage-card .faint', // "resets November 1", the card's foot note
];

describe('Usage UI contrast (WCAG AA, small text)', () => {
  for (const sel of SMALL_TEXT) {
    it(`${sel}: at least 4.5:1 on the panel in light and dark`, () => {
      const value = colorOf(sel);
      expect(value, `${sel} sets a colour`).toBeTruthy();
      for (const t of THEMES) for (const s of ['--panel', '--panel-2', '--bg']) expect(contrast(color(value!, t), color(s, t)), `${sel} on ${s} (${t})`).toBeGreaterThanOrEqual(4.5);
    });
  }
});
