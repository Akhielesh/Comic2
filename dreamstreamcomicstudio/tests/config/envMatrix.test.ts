// @vitest-environment node
/**
 * docs/infrastructure/ENV_MATRIX.md is the authoritative env-var → consumer map: the runbooks and the
 * Phase 0 owner checklist send the owner there. A paragraph dropped into the middle of a table turns
 * every row after it into paragraph text (GFM ends a table at the first line that isn't a row), so
 * those variables silently fall out of the map. Parse it the way GitHub renders it and check that
 * every row-looking line is in a table.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { describe, expect, it } from 'vitest';
import {
  COMPOSED_LAYOUTS_ENV,
  COMPOSED_LAYOUTS_FLAG_DEFAULT,
  COMPOSED_PAGES_ENV,
  COMPOSED_PAGES_FLAG_DEFAULT,
  DRAW_GUIDES_ENV,
  DRAW_GUIDES_FLAG_DEFAULT,
  drawGuidesCapsFromEnv,
  drawGuidesOn,
  LIVE_FLAG_DEFAULTS,
  PRESET_BOARD_ENV,
  PRESET_BOARD_FLAG_DEFAULT,
  STYLE_PAUSE_ENV,
  STYLE_PAUSE_FLAG_DEFAULT,
  STYLE_SAMPLES_ENV,
  STYLE_SAMPLES_FLAG_DEFAULT,
  composedLayoutsCapsFromEnv,
  composedPagesCapsFromEnv,
  liveCapsFromEnv,
  presetBoardCapsFromEnv,
  presetBoardOn,
  stylePauseCapsFromEnv,
  styleSamplesCapsFromEnv
} from '../../shared/comic/capabilities';
import { composedLayoutsOn, composedPagesOn } from '../../shared/comic/composition/family';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const FILE = 'docs/infrastructure/ENV_MATRIX.md';
const text = readFileSync(path.join(ROOT, FILE), 'utf8');

type Node = { type: string; children?: Node[]; value?: string; position?: { start: { line: number }; end: { line: number } } };
const tree = unified().use(remarkParse).use(remarkGfm).parse(text) as unknown as Node;

/** Line numbers (1-based) covered by GFM table nodes. */
const tableLines = new Set<number>();
const cellText = (n: Node): string => (n.value ?? '') + (n.children ?? []).map(cellText).join('');
const firstCells: string[] = [];
(function walk(n: Node) {
  if (n.type === 'table' && n.position) {
    for (let l = n.position.start.line; l <= n.position.end.line; l++) tableLines.add(l);
    for (const row of n.children ?? []) firstCells.push(cellText(row.children?.[0] ?? { type: 'text' }));
  }
  for (const c of n.children ?? []) walk(c);
})(tree);

describe(`${FILE} renders every variable inside a table`, () => {
  it('has no table row that GitHub would render as paragraph text', () => {
    const stray = text
      .split('\n')
      .map((line, i) => ({ line, n: i + 1 }))
      .filter(({ line, n }) => /^\|\s*\S/.test(line) && !tableLines.has(n))
      .map(({ line, n }) => `${n}: ${line.slice(0, 60)}`);
    expect(stray).toEqual([]);
  });

  it('keeps the build-time design-skin kill switch in the map (bridge D5)', () => {
    expect(firstCells.some((c) => c.includes('VITE_DS_SKIN_EVERYWHERE'))).toBe(true);
  });

  it('maps every variable the admin image spend reads, each in exactly one row (S2a: ST-A, ST-4)', () => {
    // The names come from the code, so a renamed or new variable fails here until the map follows.
    const adminSpend = readFileSync(path.join(ROOT, 'server/src/comic/library/adminSpend.ts'), 'utf8');
    const config = readFileSync(path.join(ROOT, 'server/src/config.ts'), 'utf8');
    const read = [...adminSpend.matchAll(/export const \w+_ENV = '([A-Z0-9_]+)'/g)].map((m) => m[1]);
    expect(read.sort()).toEqual(['COMIC_ADMIN_SPEND_KEY', 'COMIC_LIBRARY_MONTHLY_CAP_USD', 'DREAMSTREAMSTUDIO_MODELTEST']);
    // STY-5: the preset board flag is staged (off | admins | all) and read per person with the caps, not at boot.
    expect(config).not.toContain('COMIC_LIBRARY_PRESET_BOARD');
    expect(PRESET_BOARD_ENV).toBe('COMIC_LIBRARY_PRESET_BOARD');
    for (const name of [...read, PRESET_BOARD_ENV]) {
      const rows = firstCells.filter((c) => c.split(/[\s/→,]+/).includes(name));
      expect(rows, name).toHaveLength(1);
    }
  });

  it('maps every Program 5 server flag, each in exactly one row (R01: P5-TRUTH, P5-QC)', () => {
    // The names come from p5Flags.ts, so a renamed or new flag fails here until the map follows.
    const flags = readFileSync(path.join(ROOT, 'server/src/comic/p5Flags.ts'), 'utf8');
    const block = flags.slice(flags.indexOf('export const P5_FLAG_ENV'), flags.indexOf('} as const'));
    const read = [...block.matchAll(/:\s*'([A-Z0-9_]+)'/g)].map((m) => m[1]);
    expect(read.sort()).toEqual(['COMIC_QC_V2', 'COMIC_RUN_CHAINS', 'COMIC_STORY_FIXES']);
    for (const name of read) {
      const rows = firstCells.filter((c) => c.split(/[\s/→,`]+/).includes(name));
      expect(rows, name).toHaveLength(1);
    }
    // CARD_LINT_STAGE is a code constant, and the map says so (off means a redeploy).
    expect(firstCells.some((c) => c.includes('not an env var') && c.includes('CARD_LINT_STAGE'))).toBe(true);
  });

  it('keeps the live Worker’s Phase 0 variables in the map', () => {
    for (const name of ['ALLOWED_ORIGINS', 'DEVICE_TOKEN_JWK', 'ACT_TOKEN_KEY', 'SECURITY_HOOK_SECRET', 'OPS_KEY', 'APNS_KEY_P8', 'PUSH_IOS_VIA', 'RL_WS', 'CSP_REPORTS']) {
      expect(firstCells.some((c) => c.includes(name)), name).toBe(true);
    }
  });
});

/** The backend `vars` of api-proxy/wrangler.jsonc (its comments are whole lines; strings hold "https://"). */
const wranglerVars = (): Record<string, string> => {
  const raw = readFileSync(path.join(ROOT, 'api-proxy/wrangler.jsonc'), 'utf8');
  const json = raw
    .split('\n')
    .filter((line) => !/^\s*\/\//.test(line))
    .join('\n')
    .replace(/,(\s*[}\]])/g, '$1');
  return (JSON.parse(json) as { vars: Record<string, string> }).vars;
};

describe('Comic Studio stages set in production vars (R00)', () => {
  const vars = wranglerVars();

  it('the live agent is on for every creator (ag-queue): Up next, steering and the conflict guard are `all` in vars', () => {
    // The code defaults stay as they were (an env without these lines keeps admins / off), so going back is one env line.
    expect(LIVE_FLAG_DEFAULTS).toMatchObject({ queue: 'admins', steer: 'off', conflicts: 'admins' });
    for (const name of ['COMIC_LIVE_QUEUE', 'COMIC_STEER', 'COMIC_CONFLICT_GUARD']) expect(vars[name], name).toBe('all');
    // A creator who is not an admin gets all three, exactly as an admin does.
    for (const admin of [false, true]) expect(liveCapsFromEnv(vars, admin).liveAgent).toEqual({ queue: true, steer: true, conflicts: true });
    // The way back is an env change: admins again for the admin week, off for everyone.
    expect(liveCapsFromEnv({ ...vars, COMIC_LIVE_QUEUE: 'admins', COMIC_STEER: 'admins', COMIC_CONFLICT_GUARD: 'admins' }, false).liveAgent).toEqual({ queue: false, steer: false, conflicts: false });
    expect(liveCapsFromEnv({ ...vars, COMIC_STEER: 'off' }, true).liveAgent.steer).toBe(false);
    // The matrix rows say so, with the way back.
    for (const name of ['COMIC_LIVE_QUEUE', 'COMIC_STEER', 'COMIC_CONFLICT_GUARD']) {
      const row = text.split('\n').find((l) => l.startsWith(`| \`${name}\` |`)) ?? '';
      expect(row, name).toContain('**production: `all`**');
      expect(row, name).toContain('Way back');
    }
  });

  it('the truer-pages fixes are admins first: story fixes and the longer page check are set, scene chains are not', () => {
    expect(vars.COMIC_STORY_FIXES).toBe('admins');
    expect(vars.COMIC_QC_V2).toBe('admins');
    expect(vars.COMIC_RUN_CHAINS).toBeUndefined();
    const rowOf = (name: string) => text.split('\n').find((l) => l.startsWith(`| \`${name}\` |`)) ?? '';
    for (const name of ['COMIC_STORY_FIXES', 'COMIC_QC_V2']) expect(rowOf(name), name).toContain('**production: `admins`**');
    expect(rowOf('COMIC_RUN_CHAINS')).toContain('| unset (`off`) |');
    expect(rowOf('COMIC_RUN_CHAINS')).not.toContain('**production:');
  });

  it('sets no other live-agent stage: the dialogue fast path and Pro editor follow their code defaults', () => {
    for (const name of ['COMIC_DIALOGUE_FAST', 'COMIC_PRO_EDITOR_V2']) expect(vars[name], name).toBeUndefined();
    // SF-3: the recorded production value of the Pro editor flag is the code default, admins.
    expect(LIVE_FLAG_DEFAULTS.proEditorV2).toBe('admins');
    const row = text.split('\n').find((l) => l.startsWith('| `COMIC_PRO_EDITOR_V2` |')) ?? '';
    expect(row).toContain('recorded 2026-11-13');
  });
});

describe('Your drawings lead (STY-1): COMIC_STYLE_SAMPLES', () => {
  const vars = wranglerVars();
  const rowOf = (name: string) => text.split('\n').find((l) => l.startsWith(`| \`${name}\` |`)) ?? '';

  it('is all in production vars and in code (owner decision #22), and off turns it off for everyone', () => {
    expect(STYLE_SAMPLES_ENV).toBe('COMIC_STYLE_SAMPLES');
    expect(STYLE_SAMPLES_FLAG_DEFAULT).toBe('all');
    expect(vars.COMIC_STYLE_SAMPLES).toBe('all');
    for (const admin of [true, false]) {
      expect(styleSamplesCapsFromEnv(vars, admin).styleSamples).toBe(true);
      expect(styleSamplesCapsFromEnv({}, admin).styleSamples).toBe(true);
      expect(styleSamplesCapsFromEnv({ COMIC_STYLE_SAMPLES: 'off' }, admin).styleSamples).toBe(false);
    }
    expect(styleSamplesCapsFromEnv({ COMIC_STYLE_SAMPLES: 'admins' }, true).styleSamples).toBe(true);
    expect(styleSamplesCapsFromEnv({ COMIC_STYLE_SAMPLES: 'admins' }, false).styleSamples).toBe(false);
  });

  it('has exactly one matrix row, which states production all, the kill switch and the cost', () => {
    expect(firstCells.filter((c) => c.split(/[\s/→,`]+/).includes('COMIC_STYLE_SAMPLES'))).toHaveLength(1);
    const row = rowOf('COMIC_STYLE_SAMPLES');
    expect(row).toContain('**Production: `all`**');
    expect(row).toContain('Kill switch');
    expect(row).toContain('extra references');
    expect(row).toContain('style-from-drawings.md');
  });
});

describe('A preset look\'s preview as an inspiration sample (STY-5): COMIC_LIBRARY_PRESET_BOARD', () => {
  const vars = wranglerVars();
  const rowOf = (name: string) => text.split('\n').find((l) => l.startsWith(`| \`${name}\` |`)) ?? '';

  it('is admins in production vars (owner decision #22), off in code; a bare true means admins', () => {
    expect(PRESET_BOARD_FLAG_DEFAULT).toBe('off');
    expect(vars.COMIC_LIBRARY_PRESET_BOARD).toBe('admins');
    expect(presetBoardCapsFromEnv(vars, true).presetBoard).toBe(true);
    expect(presetBoardCapsFromEnv(vars, false).presetBoard).toBe(false);
    for (const admin of [true, false]) {
      expect(presetBoardCapsFromEnv({}, admin).presetBoard).toBe(false);
      expect(presetBoardCapsFromEnv({ COMIC_LIBRARY_PRESET_BOARD: 'off' }, admin).presetBoard).toBe(false);
      expect(presetBoardCapsFromEnv({ COMIC_LIBRARY_PRESET_BOARD: 'all' }, admin).presetBoard).toBe(true);
    }
    expect(presetBoardCapsFromEnv({ COMIC_LIBRARY_PRESET_BOARD: 'true' }, true).presetBoard).toBe(true);
    expect(presetBoardCapsFromEnv({ COMIC_LIBRARY_PRESET_BOARD: 'true' }, false).presetBoard).toBe(false);
    expect(presetBoardOn(undefined)).toBe(false);
    expect(presetBoardOn({ presetBoard: true })).toBe(true);
  });

  it('has exactly one matrix row, which names the stages, production admins and the kill switch', () => {
    const row = rowOf('COMIC_LIBRARY_PRESET_BOARD');
    for (const stage of ['`off`', '`admins`', '`all`']) expect(row).toContain(stage);
    expect(row).toContain('**Production: `admins`**');
    expect(row).toContain('Kill switch');
    expect(row).toContain('never the board');
    expect(row).toContain('style-from-drawings.md');
  });
});

describe('Same hand (STY-3): COMIC_STYLE_PAUSE, the page-1 pause kill switch', () => {
  const vars = wranglerVars();
  const rowOf = (name: string) => text.split('\n').find((l) => l.startsWith(`| \`${name}\` |`)) ?? '';

  it('is on by default and in production vars (owner decision 7), and off turns the pause into a note for everyone', () => {
    expect(STYLE_PAUSE_ENV).toBe('COMIC_STYLE_PAUSE');
    expect(STYLE_PAUSE_FLAG_DEFAULT).toBe('all');
    expect(vars.COMIC_STYLE_PAUSE).toBe('all');
    for (const admin of [true, false]) {
      expect(stylePauseCapsFromEnv(vars, admin).stylePause).toBe(true);
      expect(stylePauseCapsFromEnv({}, admin).stylePause).toBe(true);
      expect(stylePauseCapsFromEnv({ COMIC_STYLE_PAUSE: 'off' }, admin).stylePause).toBe(false);
    }
    expect(stylePauseCapsFromEnv({ COMIC_STYLE_PAUSE: 'admins' }, true).stylePause).toBe(true);
    expect(stylePauseCapsFromEnv({ COMIC_STYLE_PAUSE: 'admins' }, false).stylePause).toBe(false);
  });

  it('has exactly one matrix row, which states production all, the kill switch and what off does', () => {
    expect(firstCells.filter((c) => c.split(/[\s/→,`]+/).includes('COMIC_STYLE_PAUSE'))).toHaveLength(1);
    const row = rowOf('COMIC_STYLE_PAUSE');
    expect(row).toContain('**Production: `all`**');
    expect(row).toContain('Kill switch');
    expect(row).toContain('a note');
    expect(row).toContain('style-from-drawings.md');
  });
});

describe('Composed pages (LAY-2): COMIC_COMPOSED_PAGES', () => {
  const vars = wranglerVars();
  const rowOf = (name: string) => text.split('\n').find((l) => l.startsWith(`| \`${name}\` |`)) ?? '';

  it('is admins in production vars and in code (LAY-1 parity), staged off | admins | all, and decides composedPagesOn', () => {
    expect(COMPOSED_PAGES_ENV).toBe('COMIC_COMPOSED_PAGES');
    expect(COMPOSED_PAGES_FLAG_DEFAULT).toBe('admins');
    expect(vars.COMIC_COMPOSED_PAGES).toBe('admins');
    expect(composedPagesCapsFromEnv(vars, true).composedPages).toBe(true);
    expect(composedPagesCapsFromEnv(vars, false).composedPages).toBe(false);
    for (const admin of [true, false]) {
      expect(composedPagesCapsFromEnv({}, admin).composedPages).toBe(admin);
      expect(composedPagesCapsFromEnv({ COMIC_COMPOSED_PAGES: 'off' }, admin).composedPages).toBe(false);
      expect(composedPagesCapsFromEnv({ COMIC_COMPOSED_PAGES: 'all' }, admin).composedPages).toBe(true);
    }
    expect(composedPagesOn(composedPagesCapsFromEnv({ COMIC_COMPOSED_PAGES: 'all' }, false))).toBe(true);
    expect(composedPagesOn({ admin: true } as never)).toBe(false);
    expect(composedPagesOn(undefined)).toBe(false);
  });

  it('has exactly one matrix row, which names the stages, production admins, the price and the kill switch', () => {
    expect(firstCells.filter((c) => c.split(/[\s/→,`]+/).includes('COMIC_COMPOSED_PAGES'))).toHaveLength(1);
    const row = rowOf('COMIC_COMPOSED_PAGES');
    for (const stage of ['`off`', '`admins`', '`all`']) expect(row).toContain(stage);
    expect(row).toContain('**Production: `admins`**');
    expect(row).toContain('Kill switch');
    expect(row).toContain('extra references');
    expect(row).toContain('page-compositions.md');
  });
});

describe('Page layouts for everyone: COMIC_COMPOSED_LAYOUTS', () => {
  const vars = wranglerVars();
  const rowOf = (name: string) => text.split('\n').find((l) => l.startsWith(`| \`${name}\` |`)) ?? '';

  it('is on for everyone in code and in production, and brings the layouts without drawing into cells', () => {
    expect(COMPOSED_LAYOUTS_ENV).toBe('COMIC_COMPOSED_LAYOUTS');
    expect(COMPOSED_LAYOUTS_FLAG_DEFAULT).toBe('all');
    expect(vars.COMIC_COMPOSED_LAYOUTS).toBe('all');
    for (const admin of [true, false]) {
      expect(composedLayoutsCapsFromEnv({}, admin).composedLayouts).toBe(true);
      expect(composedLayoutsCapsFromEnv({ COMIC_COMPOSED_LAYOUTS: 'admins' }, admin).composedLayouts).toBe(admin);
      expect(composedLayoutsCapsFromEnv({ COMIC_COMPOSED_LAYOUTS: 'off' }, admin).composedLayouts).toBe(false);
    }
    const everyone = { ...composedLayoutsCapsFromEnv(vars, false), ...composedPagesCapsFromEnv(vars, false) };
    expect(composedLayoutsOn(everyone)).toBe(true);
    expect(composedPagesOn(everyone)).toBe(false);
    // Drawing into cells brings the layouts with it, whatever this switch says.
    expect(composedLayoutsOn({ composedLayouts: false, composedPages: true })).toBe(true);
    expect(composedLayoutsOn({ composedLayouts: false })).toBe(false);
    expect(composedLayoutsOn(undefined)).toBe(false);
  });

  it('has exactly one matrix row, which names the stages, that it is free, and the kill switch', () => {
    expect(firstCells.filter((c) => c.split(/[\s/→,`]+/).includes('COMIC_COMPOSED_LAYOUTS'))).toHaveLength(1);
    const row = rowOf('COMIC_COMPOSED_LAYOUTS');
    for (const stage of ['`off`', '`admins`', '`all`']) expect(row).toContain(stage);
    expect(row).toContain('**Production: `all`**');
    expect(row).toContain('no guide picture');
    expect(row).toContain('Kill switch');
  });
});

describe('Point and say (VIS-3): COMIC_DRAW_GUIDES', () => {
  const vars = wranglerVars();
  const rowOf = (name: string) => text.split('\n').find((l) => l.startsWith(`| \`${name}\` |`)) ?? '';

  it('is admins in production vars and in code (owner decision 22), staged off | admins | all, and decides drawGuidesOn', () => {
    expect(DRAW_GUIDES_ENV).toBe('COMIC_DRAW_GUIDES');
    expect(DRAW_GUIDES_FLAG_DEFAULT).toBe('admins');
    expect(vars.COMIC_DRAW_GUIDES).toBe('admins');
    expect(drawGuidesCapsFromEnv(vars, true).drawGuides).toBe(true);
    expect(drawGuidesCapsFromEnv(vars, false).drawGuides).toBe(false);
    for (const admin of [true, false]) {
      expect(drawGuidesCapsFromEnv({}, admin).drawGuides).toBe(admin);
      expect(drawGuidesCapsFromEnv({ COMIC_DRAW_GUIDES: 'off' }, admin).drawGuides).toBe(false);
      expect(drawGuidesCapsFromEnv({ COMIC_DRAW_GUIDES: 'all' }, admin).drawGuides).toBe(true);
    }
    expect(drawGuidesOn(drawGuidesCapsFromEnv({ COMIC_DRAW_GUIDES: 'all' }, false))).toBe(true);
    expect(drawGuidesOn({ admin: true } as never)).toBe(false);
    expect(drawGuidesOn(undefined)).toBe(false);
  });

  it('has exactly one matrix row, which names the stages, production admins, the price and the kill switch', () => {
    expect(firstCells.filter((c) => c.split(/[\s/→,`]+/).includes('COMIC_DRAW_GUIDES'))).toHaveLength(1);
    const row = rowOf('COMIC_DRAW_GUIDES');
    for (const stage of ['`off`', '`admins`', '`all`']) expect(row).toContain(stage);
    expect(row).toContain('**Production: `admins`**');
    expect(row).toContain('Kill switch');
    expect(row).toContain('direct.md');
    expect(row).toContain('pins, their typed or spoken words and the numbered spots keep working');
  });
});
