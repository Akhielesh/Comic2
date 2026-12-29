// Self-tests for the harness itself (P1-QA): every assertion must be able to FAIL. Synthetic pages
// seed one defect per check and the scanner has to report it (and nothing on a clean page); the
// allowlist must be valid, scoped and owner-tagged. Runs in the `harness-selftest` project only.

import { expect, test } from '@playwright/test';
import { scanLayout } from './helpers/layoutAsserts';
import { loadAllowlist, triage, validateAllowlist, type Allowlist, type Finding } from './helpers/allowlist';

const BASE_CSS = `<style>*{box-sizing:border-box} body{margin:0;font:16px/1.4 sans-serif} button{font:inherit}</style>`;
const page = (body: string) => `<!doctype html><html><head><meta name="viewport" content="width=device-width">${BASE_CSS}</head><body>${body}</body></html>`;
const checksOf = (fs: Finding[]) => [...new Set(fs.map((f) => f.check))].sort();

test.describe('layout scanner', () => {
  test('a clean page has no findings', async ({ page: p }) => {
    await p.setContent(
      page(`<main><nav aria-label="x" data-tabbar><button style="width:48px;height:48px">A</button></nav>
        <p style="width:300px">Short calm text.</p><button style="width:120px;height:48px;margin:8px">Save</button></main>`)
    );
    const f = await scanLayout(p, { checks: ['overflow', 'offscreen', 'clip', 'self-clip', 'spill', 'collision', 'popover', 'landmarks', 'hit-target', 'hover-only'] });
    expect(f.map((x) => `${x.check}:${x.sig}:${x.detail}`)).toEqual([]);
  });

  test('page overflow and offscreen elements', async ({ page: p }) => {
    await p.setContent(page(`<main><div style="width:1400px;height:20px;background:#ccc">wide</div></main>`));
    const f = await scanLayout(p, { checks: ['overflow', 'offscreen'] });
    expect(checksOf(f)).toEqual(['offscreen', 'overflow']);
  });

  test('horizontal scrollers are allowed (internal scrolling)', async ({ page: p }) => {
    await p.setContent(page(`<main><div style="overflow-x:auto;width:300px"><div style="width:1400px">chips chips chips</div></div></main>`));
    expect(await scanLayout(p, { checks: ['overflow', 'offscreen'] })).toEqual([]);
  });

  test('clipping by a hidden ancestor, but not with an ellipsis or a line clamp', async ({ page: p }) => {
    await p.setContent(
      page(`<main>
        <div style="overflow:hidden;width:100px;height:40px"><span style="display:inline-block;width:300px">clipped text that runs off</span></div>
        <div style="overflow:hidden;width:100px"><span style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">ellipsis text that is long</span></div>
        <div style="overflow:hidden;width:100px;height:40px"><p style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;margin:0">clamped text clamped text clamped text clamped text</p></div>
      </main>`)
    );
    const f = await scanLayout(p, { checks: ['clip', 'self-clip'] });
    expect(f.filter((x) => x.check === 'clip').map((x) => x.label)).toEqual(['clipped text that runs off']);
    expect(f.filter((x) => x.check === 'self-clip')).toEqual([]);
  });

  test('spill of an unbroken word and a clipped input', async ({ page: p }) => {
    await p.setContent(
      page(`<main><p style="width:120px">Supercalifragilisticexpialidociouslylongunbrokenword</p>
        <input aria-label="Title" style="width:80px" value="A very long title that cannot fit in this field">
        <input aria-label="Ok" style="width:80px;text-overflow:ellipsis" value="A very long title that cannot fit">
        <textarea aria-label="Notes" style="height:30px;overflow:hidden">line one\nline two\nline three\nline four</textarea></main>`)
    );
    const f = await scanLayout(p, { checks: ['spill', 'input-clip', 'textarea-clip'] });
    expect(checksOf(f)).toEqual(['input-clip', 'spill', 'textarea-clip']);
    expect(f.find((x) => x.check === 'input-clip')?.label).toMatch(/Title/);
  });

  test('visible text collisions, but not popovers over content', async ({ page: p }) => {
    await p.setContent(
      page(`<main style="position:relative;height:300px">
        <span style="position:absolute;left:10px;top:10px">Overlapping label one</span>
        <span style="position:absolute;left:30px;top:14px">Overlapping label two</span>
        <span style="position:absolute;left:10px;top:200px">Under the menu</span>
        <div role="menu" style="position:absolute;left:0;top:190px;background:#fff;padding:8px"><span>Menu item text</span></div>
      </main>`)
    );
    const f = await scanLayout(p, { checks: ['collision'] });
    expect(f).toHaveLength(1);
    expect(f[0].label).toBe('Overlapping label one <> Overlapping label two');
  });

  test('hit-area pseudo-elements are not text spill', async ({ page: p }) => {
    await p.setContent(page(`<style>.tap-target{position:relative}.tap-target::after{content:"";position:absolute;left:50%;top:50%;width:44px;height:44px;transform:translate(-50%,-50%)}</style><main><button class="tap-target" style="font-size:12px">1</button></main>`));
    expect(await scanLayout(p, { checks: ['spill'] })).toEqual([]);
  });

  test('a listbox scrolled inside a strip is not an offscreen popover', async ({ page: p }) => {
    await p.setContent(page(`<main><div style="overflow-x:auto;width:300px"><div role="listbox" aria-label="Timeline" style="width:2000px;display:flex">pages</div></div></main>`));
    expect(await scanLayout(p, { checks: ['popover'] })).toEqual([]);
  });

  test('popovers outside the viewport', async ({ page: p }) => {
    await p.setContent(page(`<main><div role="dialog" aria-label="Spend" style="position:fixed;left:700px;top:10px;width:300px;height:80px;background:#eee">Spend</div></main>`));
    const f = await scanLayout(p, { checks: ['popover'] });
    expect(f.map((x) => x.check)).toEqual(['popover']);
  });

  test('balloons outside the page and colliding', async ({ page: p }) => {
    await p.setContent(
      page(`<main><div data-testid="comic-page" data-page-id="pg_1" style="position:relative;width:300px;height:400px;margin:40px;overflow:visible;background:#fafafa">
        <svg width="300" height="400" style="position:absolute;inset:0;overflow:visible">
          <g data-testid="balloon" data-line-id="l1" class="ds-lettering-balloon"><rect x="-30" y="10" width="120" height="50"/></g>
          <g data-testid="balloon" data-line-id="l2" class="ds-lettering-balloon"><rect x="100" y="200" width="120" height="60"/></g>
          <g data-testid="balloon" data-line-id="l3" class="ds-lettering-balloon"><rect x="120" y="210" width="120" height="60"/></g>
        </svg></div></main>`)
    );
    const f = await scanLayout(p, { checks: ['balloon-outside', 'balloon-collision'] });
    expect(f.filter((x) => x.check === 'balloon-outside').map((x) => x.label)).toEqual(['l1']);
    expect(f.filter((x) => x.check === 'balloon-collision').map((x) => x.label)).toEqual(['l2 × l3']);
  });

  test('the lettering inspector over the editor page (fx-editor)', async ({ page: p }) => {
    const editor = (inspector: string, extra = '') =>
      page(`<main><div role="dialog" aria-modal="true" aria-label="Page 1 editor" style="position:fixed;inset:0;display:flex">
        <div data-testid="editor-canvas-area" style="position:relative;flex:1"><div data-testid="comic-page" style="position:absolute;left:100px;top:20px;width:300px;height:450px;background:#ddd">
          <div data-testid="balloon-hit" aria-pressed="true" style="position:absolute;left:20px;top:380px;width:80px;height:40px"></div></div></div>
        ${inspector}${extra}</div></main>`);
    // A floating panel over the page fails; one beside it passes.
    await p.setContent(editor(`<div data-testid="lettering-inspector" data-presentation="floating" style="position:fixed;left:300px;top:40px;width:320px;height:300px;background:#fff">Lettering</div>`));
    expect((await scanLayout(p, { checks: ['editor-inspector'] })).map((x) => x.check)).toEqual(['editor-inspector']);
    await p.setContent(editor(`<div data-testid="lettering-inspector" data-presentation="floating" style="position:fixed;left:412px;top:40px;width:320px;height:300px;background:#fff">Lettering</div>`));
    expect(await scanLayout(p, { checks: ['editor-inspector'] })).toEqual([]);
    // A sheet over the selected balloon fails, and so does one stacked over an open tools sheet; one under it passes.
    await p.setContent(editor(`<div data-testid="lettering-inspector" data-presentation="sheet" style="position:fixed;left:0;right:0;bottom:0;height:250px;background:#fff">Lettering</div>`));
    expect((await scanLayout(p, { checks: ['editor-inspector'] })).map((x) => x.detail)).toEqual([expect.stringMatching(/over the selected balloon/)]);
    await p.setContent(
      editor(
        `<div data-testid="lettering-inspector" data-presentation="sheet" style="position:fixed;left:0;right:0;bottom:0;height:120px;background:#fff">Lettering</div>`,
        `<div data-tools="sheet" data-detent="peek" style="position:fixed;left:0;right:0;bottom:0;height:200px;background:#eee">Page tools</div>`
      )
    );
    expect((await scanLayout(p, { checks: ['editor-inspector'] })).map((x) => x.detail)).toEqual([expect.stringMatching(/stacked over the open Page tools sheet/)]);
  });

  test('editor aside past its dialog', async ({ page: p }) => {
    await p.setContent(page(`<main><div role="dialog" style="position:fixed;left:0;top:0;width:600px;height:400px;overflow:hidden;display:flex"><div style="flex:none;width:400px"></div><aside aria-label="Page tools" style="flex:none;width:400px">Tools</aside></div></main>`));
    const f = await scanLayout(p, { checks: ['editor-aside'] });
    expect(f.map((x) => x.check)).toContain('editor-aside');
  });

  test('44 px hit targets: small targets and stolen corners fail, ::after expansion passes', async ({ page: p }) => {
    await p.setContent(
      page(`<style>.tap{position:relative}.tap::after{content:"";position:absolute;inset:-10px}</style><main style="padding:40px">
        <button aria-label="Tiny" style="width:24px;height:24px;margin:30px">x</button>
        <button aria-label="Expanded" class="tap" style="width:28px;height:28px;margin:30px;border:0">y</button>
        <button aria-label="Round" style="width:44px;height:44px;border-radius:50%;margin:30px;border:0">o</button>
        <div style="position:relative;margin:30px"><button aria-label="Big" style="width:60px;height:60px">z</button><span style="position:absolute;left:44px;top:0;width:20px;height:20px;background:red;display:block">!</span></div>
        <div role="tabpanel" tabindex="0" aria-label="Panel" style="height:20px;margin:30px">one line of panel text</div>
        <div tabindex="0" aria-label="Focusable" style="width:20px;height:20px;margin:30px">f</div>
      </main>`)
    );
    const f = await scanLayout(p, { checks: ['hit-target'] });
    // A tab panel's tabindex is a keyboard stop, not a touch target; any other tabindex=0 element is held to 44 px.
    expect(f.map((x) => x.label).sort()).toEqual(['Big', 'Focusable', 'Tiny']);
  });

  test('floating chrome over a target is layering, a neighbour in the flow is not', async ({ page: p }) => {
    await p.setContent(
      page(`<main style="padding:40px;position:relative">
        <button aria-label="Tile" style="width:60px;height:60px;display:block;margin:0">tile</button>
        <div style="position:absolute;left:40px;top:40px;width:200px;pointer-events:none"><button aria-label="Jump" style="pointer-events:auto;width:60px;height:24px;margin-left:20px;margin-top:2px">j</button></div>
        <div style="margin-top:20px"><button aria-label="Left" style="width:44px;height:44px;margin:0">l</button><button aria-label="Overlap" style="width:44px;height:44px;margin-left:-6px;position:relative">o</button></div>
      </main>`)
    );
    const f = await scanLayout(p, { checks: ['hit-target'] });
    // Tile: a probe lands on the floating pill (ignored). Jump: genuinely small. Left: its neighbour overlaps it.
    expect(f.map((x) => x.label).sort()).toEqual(['Jump', 'Left']);
  });

  test('a target half scrolled out of its scroller is skipped; one cut by a fixed overflow:hidden box is not', async ({ page: p }) => {
    await p.setContent(
      page(`<main style="padding:20px">
        <div style="height:100px;overflow-y:auto;width:200px"><div style="height:50px"></div><button aria-label="Half" style="width:60px;height:60px;display:block">h</button><div style="height:300px"></div></div>
        <div style="height:30px;overflow:hidden;width:200px;margin-top:40px"><button aria-label="Cut" style="width:60px;height:60px;display:block;margin-top:-6px">c</button></div>
      </main>`)
    );
    const f = await scanLayout(p, { checks: ['hit-target'] });
    expect(f.map((x) => x.label)).toEqual(['Cut']);
  });

  test('a small target flush against the screen edge is still measured', async ({ page: p }) => {
    await p.setContent(
      page(`<main>
        <button aria-label="Corner" style="position:fixed;right:0;top:0;width:24px;height:24px;border:0">x</button>
        <button aria-label="Edge ok" style="position:fixed;left:0;bottom:0;width:48px;height:48px;border:0">o</button>
        <button aria-label="Scrolled away" style="position:fixed;left:200px;top:-30px;width:24px;height:24px">s</button>
      </main>`)
    );
    const f = await scanLayout(p, { checks: ['hit-target'] });
    expect(f.map((x) => x.label)).toEqual(['Corner']);
  });

  test('a target whose box ends half a pixel past the screen edge: 44 px passes, a small one still fails', async ({ page: p }) => {
    // Chromium rounds a probe point before it hit-tests: one within half a pixel of the far edge finds nothing on any
    // page, so it is past the edge like the bezel, not a stolen corner. Every probe it can hit-test still counts.
    await p.setContent(
      page(`<main>
        <button aria-label="Whole half past" style="position:fixed;left:100px;bottom:-0.5px;width:44px;height:44px;border:0">w</button>
        <button aria-label="Right half past" style="position:fixed;right:-0.5px;top:200px;width:44px;height:44px;border:0">r</button>
        <button aria-label="Small half past" style="position:fixed;left:300px;bottom:-0.5px;width:24px;height:24px;border:0">s</button>
      </main>`)
    );
    const f = await scanLayout(p, { checks: ['hit-target'] });
    expect(f.map((x) => x.label)).toEqual(['Small half past']);
  });

  test('hover-only controls on touch', async ({ page: p }) => {
    await p.setContent(
      page(`<main><div style="opacity:0.2"><button aria-label="Delete">del</button></div><div style="opacity:0;pointer-events:none"><button aria-label="Hidden">h</button></div>
        <div style="position:relative;width:120px;height:80px;background:#ddd"><button aria-label="Remove photo" style="position:absolute;right:2px;top:2px;width:44px;height:44px;opacity:0">x</button></div>
        <div style="position:relative;width:120px;height:80px"><button aria-label="Covered" style="position:absolute;inset:0;opacity:0">c</button><div style="position:absolute;inset:0;background:#eee"></div></div>
        <label style="position:relative;display:inline-block;padding:12px">Upload<input type="file" aria-label="Upload" style="position:absolute;inset:0;opacity:0"></label></main>`)
    );
    const f = await scanLayout(p, { checks: ['hover-only'] });
    // Translucent (0.2) and invisible-but-tappable (opacity 0, on top) fail; pointer-events:none, a covered
    // invisible button and a styled file-input overlay do not.
    expect(f.map((x) => x.label).sort()).toEqual(['Delete', 'Remove photo']);
  });

  test('safe areas and the hinge', async ({ page: p }) => {
    await p.setContent(page(`<main><button aria-label="Top" style="position:fixed;top:4px;left:300px;width:48px;height:48px">t</button><button aria-label="Fold" style="position:fixed;top:200px;left:380px;width:48px;height:48px">f</button></main>`));
    const f = await scanLayout(p, { checks: ['safe-area', 'hinge'], safeArea: { top: 40, right: 0, bottom: 0, left: 0 }, hinge: { start: 400, end: 400 } });
    expect(f.map((x) => `${x.check}:${x.label}`).sort()).toEqual(['hinge:Fold', 'safe-area:Top']);
  });

  test('one spark per viewport: two visible create fills fail; hidden, collapsed or below-the-fold ones do not count (CL-0 #5)', async ({ page: p }) => {
    const create = (label: string, style = '') => `<button data-slot="button" data-variant="create" style="width:120px;height:44px;${style}">${label}</button>`;
    await p.setContent(page(`<main>${create('New comic')}${create('Start a comic')}<button data-slot="button" data-variant="default" style="width:120px;height:44px">Approve</button></main>`));
    const two = await scanLayout(p, { checks: ['one-spark'] });
    expect(two.map((x) => x.check)).toEqual(['one-spark']);
    expect(two[0].label).toBe('Start a comic');
    expect(two[0].detail).toMatch(/2 spark fills in the 800×600 viewport: New comic \| Start a comic/);
    await p.setContent(
      page(`<main>${create('New comic')}${create('Hidden', 'display:none')}${create('Invisible', 'visibility:hidden')}
        <div aria-hidden="true">${create('Dormant')}</div><div style="height:1400px"></div>${create('Below the fold')}</main>`)
    );
    expect(await scanLayout(p, { checks: ['one-spark'] })).toEqual([]);
  });

  test('landmarks and the layout class', async ({ page: p }) => {
    await p.setContent(page(`<div class="gesture-root" data-layout="split"><main>a</main><main>b</main><div data-tabbar style="height:50px">tabs</div></div>`));
    const f = await scanLayout(p, { checks: ['landmarks', 'layout-class'], expectLayout: 'single' });
    expect(f.map((x) => x.check).sort()).toEqual(['landmarks', 'landmarks', 'layout-class']);
  });

  test('the page resting behind an open modal still counts as its one main', async ({ page: p }) => {
    const resting = (dialog: string, main = '<main>a</main>') => page(`<div inert>${main}</div>${dialog}`);
    const dialog = '<div role="dialog" aria-modal="true" aria-label="Pick" style="width:200px;height:80px">Pick one</div>';
    await p.setContent(resting(dialog));
    expect(await scanLayout(p, { checks: ['landmarks'] })).toEqual([]);
    // The other way a dialog rests the page: hidden from assistive tech, the dialog marked by its role alone.
    await p.setContent(page('<main aria-hidden="true">a</main><div role="dialog" aria-label="Pick" style="width:200px;height:80px">Pick one</div>'));
    expect(await scanLayout(p, { checks: ['landmarks'] })).toEqual([]);
    await p.setContent(resting(''));
    expect((await scanLayout(p, { checks: ['landmarks'] })).map((x) => x.label)).toEqual(['0 main landmarks']);
    await p.setContent(resting(dialog, '<main>a</main><main>b</main>'));
    expect((await scanLayout(p, { checks: ['landmarks'] })).map((x) => x.label)).toEqual(['2 main landmarks']);
  });
});

test.describe('allowlist', () => {
  test('allowlist.json is valid, scoped and owner-tagged', () => {
    expect(validateAllowlist(loadAllowlist())).toEqual([]);
  });

  test('triage separates false positives, known failures and new findings', () => {
    const list: Allowlist = {
      version: 1,
      falsePositives: [{ id: 'fp', check: 'collision', owner: 'P1-QA', reason: 'floating pill by design', match: { label: 'Jump' } }],
      knownFailures: [{ id: 'kf', check: 'hit-target', owner: 'P1-SHELL', reason: 'chip row targets are 32 px', projects: ['galaxy-*'], match: { ctx: 'Board' }, removeBy: 'wave3' }],
      knownTestFailures: []
    };
    const w = { project: 'galaxy-s8-360', surface: 'studio', scene: 'chat' };
    const findings: Finding[] = [
      { check: 'collision', sig: 'button', label: 'Jump to latest', ctx: '' },
      { check: 'hit-target', sig: 'button', label: 'Story', ctx: 'Board' },
      { check: 'hit-target', sig: 'button', label: 'Send', ctx: 'Composer' }
    ];
    const t = triage(findings, w, list);
    expect(t.allowed.map((a) => a.entry.id)).toEqual(['fp', 'kf']);
    expect(t.fresh.map((f) => f.label)).toEqual(['Send']);
    expect(triage(findings, { ...w, project: 'pixel-8' }, list).fresh.map((f) => f.label)).toEqual(['Story', 'Send']);
  });

  test('validation rejects unscoped or ownerless known failures', () => {
    const bad: Allowlist = {
      version: 1,
      falsePositives: [],
      knownFailures: [{ id: 'everything', check: 'collision', owner: 'someone', reason: 'x', removeBy: '' } as never],
      knownTestFailures: [{ id: 'everything', test: '(', owner: 'P1-X', reason: 'r', mode: 'maybe' as never }]
    };
    const problems = validateAllowlist(bad).join('\n');
    expect(problems).toMatch(/owner must be a package id/);
    expect(problems).toMatch(/reason is required/);
    expect(problems).toMatch(/removeBy/);
    expect(problems).toMatch(/must be scoped/);
    expect(problems).toMatch(/duplicate id/);
    expect(problems).toMatch(/mode must be/);
    expect(problems).toMatch(/not a valid regex/);
  });
});
