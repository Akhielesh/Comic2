// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { type Rgba, topLevelSplit } from '../../tests/config/cssTokens';
import { DARK, LIGHT, RULES, SHEETS, THEMES, type ThemeName, color, contrast, declaration, onto } from './streamTokens';

/**
 * WCAG 2.x contrast of Stream Studio's text on the surfaces it sits on, in light and in dark:
 *   1. every token pair the app paints text with (ink, muted, faint, the status inks on every surface and on their own
 *      tints, the button, toast and badge fills and their labels) at 4.5:1;
 *   2. a scan of EVERY rule in every stylesheet that colours text with a token: on the background the same rule sets, or
 *      else on the page's surfaces, at 4.5:1, or 3:1 for large text (24 px, or 18.66 px bold);
 *   3. marks that are not text (focus outline, field edges, status dots, an off switch) at 3:1.
 * Disabled controls and placeholders are exempt (WCAG 1.4.3). The usage card's list is usageContrast.unit.test.ts.
 */
const AA = 4.5;
const LARGE = 3;

const SURFACES = ['--bg', '--panel', '--panel-2', '--panel-3', '--hover', '--sidebar', '--raised'] as const;
const TEXT = ['--text', '--muted', '--faint', '--accent-ink', '--accent', '--green', '--amber', '--blue', '--live'] as const;

/** A surface, opaque: a translucent one is painted over what it sits on. */
const surface = (v: string, t: ThemeName, under = '--panel') => onto(color(v, t), color(under, t));

describe('text on every surface (4.5:1)', () => {
  it('reads both themes', () => {
    for (const k of ['--bg', '--panel', '--text', '--muted', '--faint', '--accent', '--live-mark']) for (const m of [LIGHT, DARK]) expect(m.has(k), k).toBe(true);
  });

  for (const t of THEMES) {
    for (const fg of TEXT) {
      it(`${fg} on every surface (${t})`, () => {
        for (const bg of SURFACES) expect(contrast(color(fg, t), surface(bg, t)), `${fg} on ${bg} (${t})`).toBeGreaterThanOrEqual(AA);
        // The active nav row and a menu's row under the pointer (translucent) carry ink or muted words.
        if (fg !== '--text' && fg !== '--muted') return;
        expect(contrast(color(fg, t), surface('--nav-active', t, '--sidebar')), `${fg} on the active nav row (${t})`).toBeGreaterThanOrEqual(AA);
        expect(contrast(color(fg, t), surface('--row-hover', t, '--raised')), `${fg} on a menu's hovered row (${t})`).toBeGreaterThanOrEqual(AA);
      });
    }

    it(`status inks on their own tint: pills, banners (${t})`, () => {
      for (const hue of ['green', 'amber', 'blue', 'live']) {
        const tint = surface(`--${hue}-wash`, t);
        expect(contrast(color(`--${hue}`, t), tint), `--${hue} on --${hue}-wash (${t})`).toBeGreaterThanOrEqual(AA);
        expect(contrast(color('--text', t), tint), `--text on --${hue}-wash (${t})`).toBeGreaterThanOrEqual(AA);
      }
    });

    it(`labels on fills: buttons, toasts, badges, the red LIVE fill, the stage (${t})`, () => {
      const pairs: [string, string][] = [
        ['--on-accent', '--accent'], // solid button, pills, tab badge
        ['--on-accent', '--accent-2'], // solid button, hovered
        ['--bg', '--text'], // the phone tab bar's current pill
        ['--text', '--raised'], // the toast, menus, sheets
        ['#ffffff', '--live-fill'], // Go live, REC, End, missed-call badge, LIVE over video
        ['#ffffff', '--call-fill'], // answer a call
        ['#ffffff', '--green-solid'], // done steps, ready checks
        ['#ffffff', '--amber-solid'],
        ['#ffffff', '--stage'],
        ...['green', 'amber', 'info', 'live'].map((k): [string, string] => [`--stage-${k}`, '--stage']), // status words and dots on the picture
        ['--accent-ink', '--accent-wash'],
        // Avatar initials on each of the three discs (Avatar's data-tone).
        ['--avatar-ink', '--avatar-0'],
        ['--avatar-ink', '--avatar-1'],
        ['--avatar-ink', '--avatar-2'],
      ];
      for (const [fg, bg] of pairs) expect(contrast(color(fg, t), surface(bg, t)), `${fg} on ${bg} (${t})`).toBeGreaterThanOrEqual(AA);
    });

    it(`marks reach 3:1: focus outline, field edges, status dots and bars (${t})`, () => {
      for (const bg of ['--bg', '--panel', '--panel-2', '--raised']) {
        for (const mark of ['--focus', '--control-border', '--green', '--amber', '--live']) expect(contrast(color(mark, t), surface(bg, t)), `${mark} on ${bg} (${t})`).toBeGreaterThanOrEqual(LARGE);
      }
      expect(contrast(color('#fafafa', t), color('--stage', t)), 'the light focus ring on the stage').toBeGreaterThanOrEqual(LARGE);
    });
  }
});

describe('controls whose state is a mark or a word', () => {
  const rulesFor = (selector: string) => RULES.flatMap(({ rules }) => rules.filter((r) => r.selector.trim() === selector && !r.parents.length));
  for (const t of THEMES) {
    it(`an off switch shows its shape and its knob at 3:1 (WCAG 1.4.11) (${t})`, () => {
      // The grey track alone is 1.48:1 on a white card: an edge on it and a hairline round the knob do the work.
      expect(declaration(rulesFor('.toggle')[0].body, 'box-shadow')).toBe('inset 0 0 0 1px var(--control-border)');
      expect(declaration(rulesFor('.toggle-knob')[0].body, 'box-shadow')).toMatch(/^0 0 0 1px var\(--control-border\)/);
      for (const bg of ['--bg', '--panel', '--panel-2', '--raised']) expect(contrast(color('--control-border', t), surface(bg, t)), `the track's edge on ${bg} (${t})`).toBeGreaterThanOrEqual(LARGE);
      const hairlineOnTrack = onto(color('--control-border', t), color('--switch-off', t));
      expect(contrast(color('#ffffff', t), hairlineOnTrack), `the knob against its hairline (${t})`).toBeGreaterThanOrEqual(LARGE);
    });
  }
});

/** What a box sets for itself: every top-level rule whose selector list names it, in the order the sheets load. */
function scope(box: string, t: ThemeName) {
  const own = new Map<string, string>();
  for (const { rules } of RULES) {
    for (const r of rules) {
      if (r.parents.length || !topLevelSplit(r.selector).some((s) => s.trim() === box)) continue;
      for (const m of r.body.matchAll(/(?:^|;)\s*(--[\w-]+)\s*:\s*([^;]+)/g)) own.set(m[1], m[2].trim());
    }
  }
  return (token: string): Rgba => color(own.get(token) ?? token, t);
}

describe('boxes on the dark picture keep to it in both looks', () => {
  const STAGE = (t: ThemeName) => color('--stage', t);
  for (const t of THEMES) {
    it(`the running camera's panel, its dimmed screen, the bedside screen and the chip on the picture say a status in the stage's inks (${t})`, () => {
      // .db-val, the meter bars and every .state-dot in them read these four names.
      for (const box of ['.cam-panel', '.cam-dim', '.bedside', '.state-chip']) {
        for (const ink of ['--green', '--amber', '--blue', '--live']) expect(contrast(scope(box, t)(ink), STAGE(t)), `${ink} in ${box} (${t})`).toBeGreaterThanOrEqual(AA);
      }
    });

    it(`the one action on it stands out: Watch replay, Leave the seat, Resume video (${t})`, () => {
      for (const box of ['.viewer-slate', '.gv-waiting', '.cam-privacy']) {
        const at = scope(box, t);
        for (const fill of ['--accent', '--accent-2']) {
          expect(contrast(at(fill), STAGE(t)), `${box} ${fill} (${t})`).toBeGreaterThanOrEqual(LARGE);
          expect(contrast(at('--on-accent'), at(fill)), `${box} the label on ${fill} (${t})`).toBeGreaterThanOrEqual(AA);
        }
      }
    });

    it(`keyboard focus: a light ring on the picture, the page's own on a light box over it (${t})`, () => {
      for (const box of ['.preview-wrap', '.viewer-stage', '.mstudio-fill', '.phone', '.gv-stage', '.call-root', '.call-mini', '.call-ring', '.cam-run', '.mv-stage', '.bedside', '.ze-frame']) {
        expect(contrast(scope(box, t)('--focus'), STAGE(t)), `${box} (${t})`).toBeGreaterThanOrEqual(LARGE);
      }
      for (const box of ['.card', '.sheet', '.banner', '.ms-chatsheet', '.cam-sheet', '.cam-cal', '.mv-soothe']) {
        expect(contrast(scope(box, t)('--focus'), surface('--panel', t)), `${box} (${t})`).toBeGreaterThanOrEqual(LARGE);
      }
    });
  }

  it('a pressed control on the picture stays readable under the pointer', () => {
    const under = RULES.flatMap(({ rules }) => rules).find((r) => topLevelSplit(r.selector).some((s) => s.trim() === '.ov-pill.btn-like.active:hover'))!;
    expect(contrast(color(declaration(under.body, 'color')!, 'light'), color(declaration(under.body, 'background')!, 'light'))).toBeGreaterThanOrEqual(AA);
  });
});

/* ------------------------------------------------------------------------------------------------ */

const isTokenColour = (v: string) => /var\(--/.test(v) && !/currentcolor|inherit/i.test(v);
/** Placeholders and disabled controls (WCAG 1.4.3), and dots: a status dot's colour is its fill
 *  (currentColor for its pulse), not text. */
const exempt = (selector: string) => /::?placeholder|:disabled|\[disabled\]|\[aria-disabled|[\w-]*dot\b(?![\w-])/.test(selector);
const px = (v: string | null) => (v && /^([\d.]+)px$/.exec(v) ? Number(/^([\d.]+)px$/.exec(v)![1]) : null);

/** The background a rule paints its own box with, when it's a resolvable colour. */
function ownBackground(body: string, t: ThemeName): Rgba | null | 'unknown' {
  const v = declaration(body, 'background-color') ?? declaration(body, 'background');
  if (!v) return null;
  try {
    return color(v, t);
  } catch {
    return 'unknown'; // a gradient or image: what's under the text isn't knowable from here
  }
}

/** Status words written on the always-dark picture: measured there, not on the page. */
const STAGE_INK = /^var\(--stage-(?:green|amber|info|live)\)$/;

describe('every rule that colours text with a token', () => {
  it('reads every stylesheet', () => {
    for (const f of ['app', 'calls', 'callsPage', 'features', 'meeting', 'monitor', 'screens', 'settings', 'studio', 'tokens', 'usage']) expect(SHEETS).toContain(`styles/${f}.css`);
  });

  for (const t of THEMES) {
    it(`reaches AA (${t})`, () => {
      const findings: string[] = [];
      let checked = 0;
      for (const { file, rules } of RULES) {
        for (const r of rules) {
          if (r.parents.some((p) => /prefers-contrast|forced-colors/.test(p))) continue;
          const fgValue = declaration(r.body, 'color');
          if (!fgValue || !isTokenColour(fgValue) || exempt(r.selector)) continue;
          let fg: Rgba;
          try {
            fg = color(fgValue, t);
          } catch {
            continue; // a token this rule scopes itself (resolved where it's set)
          }
          const size = px(declaration(r.body, 'font-size'));
          const weight = Number(declaration(r.body, 'font-weight') ?? 400);
          const need = size != null && (size >= 24 || (size >= 18.66 && weight >= 700)) ? LARGE : AA;
          const own = ownBackground(r.body, t);
          if (own === 'unknown') continue;
          const stage = STAGE_INK.test(fgValue);
          const under = stage ? ['--stage'] : ['--bg', '--panel', '--panel-2'];
          for (const bg of own ? [onto(own, color(stage ? '--stage' : '--panel', t))] : under.map((s) => color(s, t))) {
            checked += 1;
            const got = contrast(fg, bg);
            if (got < need) findings.push(`${file} ${r.selector} { color: ${fgValue} }: ${got.toFixed(2)} (needs ${need})`);
          }
        }
      }
      expect(checked).toBeGreaterThan(300);
      expect([...new Set(findings)]).toEqual([]);
    });
  }
});
