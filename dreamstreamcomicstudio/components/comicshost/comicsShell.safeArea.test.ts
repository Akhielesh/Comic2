// @vitest-environment node
// The comics host's one column (.comics-shell-width: the header, the landing's main and footer) keeps clear of a
// landscape phone's side safe areas (index.html sets viewport-fit=cover, so the page draws under the notch and the
// rounded corners). Each side's gutter is the fluid page gutter or that side's inset, whichever is wider; the column
// stays centred inside the safe region and capped at 1460 px; with no insets it is exactly the column it always was.
// The landing's own column class restates no width, so it can never undo the insets.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const ruleBody = (css: string, selector: string): string => {
  const m = new RegExp(`(?:^|\\})\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(strip(css));
  if (!m) throw new Error(`no rule ${selector}`);
  return m[1];
};
const decls = (body: string): Record<string, string> =>
  Object.fromEntries(
    body
      .split(';')
      .map((d) => /^\s*([\w-]+)\s*:\s*([\s\S]+?)\s*$/.exec(d))
      .filter((m): m is RegExpExecArray => !!m)
      .map((m) => [m[1], m[2].replace(/\s+/g, ' ')])
  );

const shell = decls(ruleBody(readFileSync(path.join(HERE, 'comicsShell.css'), 'utf8'), '.comics-shell-width'));
const lockup = decls(ruleBody(readFileSync(path.join(HERE, 'comicsShell.css'), 'utf8'), ".comics-shell-width [data-slot='brand-lockup']"));
const landing = decls(ruleBody(readFileSync(path.join(HERE, 'comicsLanding.css'), 'utf8'), '.comics-landing-column'));

/** The column the rule lays out in a container `w` px wide (the CSS, in numbers). */
const column = (w: number, insets: { left: number; right: number }) => {
  const g = Math.min(64, Math.max(20, 0.04 * w));
  const gl = Math.max(g, insets.left);
  const gr = Math.max(g, insets.right);
  const width = Math.min(1460, w - gl - gr);
  const left = Math.max(gl, (w - 1460 + gl - gr) / 2);
  return { left, right: w - left - width, width };
};

describe('.comics-shell-width: the comics column and the side safe areas', () => {
  it('each side takes the wider of the page gutter and its own inset', () => {
    expect(shell['--comics-gutter']).toBe('clamp(20px, 4vw, 64px)');
    expect(shell['--comics-gutter-left']).toBe('max(var(--comics-gutter), var(--sa-left, 0px))');
    expect(shell['--comics-gutter-right']).toBe('max(var(--comics-gutter), var(--sa-right, 0px))');
    expect(shell.width).toBe('calc(100% - var(--comics-gutter-left) - var(--comics-gutter-right))');
    expect(shell['max-width']).toBe('1460px');
    expect(shell['margin-left']).toBe(
      'max(var(--comics-gutter-left), calc((100% - 1460px + var(--comics-gutter-left) - var(--comics-gutter-right)) / 2))'
    );
    expect(shell['margin-right']).toBe('auto');
    // The old symmetric gutter (blind to the insets) is gone.
    expect(Object.values(shell).join(';')).not.toContain('2 * clamp(');
  });

  it('a landscape iPhone (852 px, 59 px insets) keeps the column out of both bands', () => {
    const c = column(852, { left: 59, right: 59 });
    expect(c.left).toBe(59);
    expect(c.right).toBe(59);
    expect(c.width).toBe(852 - 118);
  });

  it('one-sided and uneven insets are each cleared; the column stays centred inside the safe region', () => {
    for (const w of [568, 740, 852, 932, 1180, 1600, 2560]) {
      for (const insets of [{ left: 48, right: 0 }, { left: 0, right: 48 }, { left: 59, right: 21 }]) {
        const c = column(w, insets);
        const g = Math.min(64, Math.max(20, 0.04 * w));
        expect(c.left, `${w} ${JSON.stringify(insets)}`).toBeGreaterThanOrEqual(Math.max(g, insets.left) - 1e-9);
        expect(c.right, `${w} ${JSON.stringify(insets)}`).toBeGreaterThanOrEqual(Math.max(g, insets.right) - 1e-9);
        expect(c.width).toBeLessThanOrEqual(1460);
      }
    }
  });

  it('with no insets it is the centred column it always was (100% minus two gutters, at most 1460 px)', () => {
    for (const w of [320, 360, 768, 1024, 1280, 1440, 1600, 2560]) {
      const g = Math.min(64, Math.max(20, 0.04 * w));
      const before = { width: Math.min(1460, w - 2 * g) };
      const now = column(w, { left: 0, right: 0 });
      expect(now.width).toBeCloseTo(before.width, 9);
      expect(now.left).toBeCloseTo((w - before.width) / 2, 9);
      expect(now.right).toBeCloseTo(now.left, 9);
    }
  });

  it('the brand’s home button hangs into the gutter (its 4 px optical shift), never into a side inset', () => {
    expect(lockup['margin-left']).toBe('max(-0.25rem, calc(var(--sa-left, 0px) - var(--comics-gutter-left)))');
    const shift = (w: number, inset: number) => {
      const gl = Math.max(Math.min(64, Math.max(20, 0.04 * w)), inset);
      return Math.max(-4, inset - gl);
    };
    expect(shift(1280, 0)).toBe(-4); // no inset: the mark lines up with the column, as before
    expect(shift(852, 59)).toBe(0); // the inset fills the gutter: the button starts on the column edge
    for (const [w, inset] of [[852, 59], [740, 28], [568, 21], [390, 0]] as const) {
      const gl = Math.max(Math.min(64, Math.max(20, 0.04 * w)), inset);
      expect(gl + shift(w, inset), `${w}/${inset}`).toBeGreaterThanOrEqual(inset);
    }
  });

  it('the landing column restates no width or margin, so it never undoes the insets', () => {
    for (const prop of ['width', 'max-width', 'margin', 'margin-inline', 'margin-left', 'margin-right']) expect(landing[prop], prop).toBeUndefined();
  });
});
