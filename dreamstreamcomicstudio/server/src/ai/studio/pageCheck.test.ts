import { describe, expect, it } from 'vitest';
import { PAGE_MODULES } from '../../../../shared/pageModules.js';
import { pageFault } from './pageCheck.js';

const page = (inner: string) => `<!doctype html><html><head><title>t</title></head><body>${inner}</body></html>`;
const own = { ownScripts: true };

/** 200 KB of each piece again and again, read in under 200 ms; the best of three, because other programs share the machine. */
const slowOn = (read: (text: string) => unknown, pieces: string[]): string[] =>
  pieces.filter((piece) => {
    const text = piece.repeat(Math.ceil(200_000 / piece.length)).slice(0, 200_000);
    return Math.min(...[1, 2, 3].map(() => {
      const from = performance.now();
      read(text);
      return performance.now() - from;
    })) > 200;
  });

describe('pageFault', () => {
  it.each([
    ['a page without a script', '<h1>Hi</h1>'],
    ['a working script', '<canvas id="c"></canvas><script>const c=document.getElementById("c");c.getContext("2d");</script>'],
    ['a module with top-level await', '<script type="module">await Promise.resolve();</script>'],
    ['data that is not code', '<script type="application/json">{"a":</script><script type="importmap">{</script>'],
    ['an id made by the script', '<div id="root"></div><script>root.innerHTML="<b id=\'score\'></b>";document.getElementById("score").textContent=1</script>'],
    ['an id set as a property', '<script>const d=document.createElement("div");d.id="board";document.getElementById("board")</script>'],
    ['ids built in a loop', '<script>for(const i of [1])x.innerHTML+=`<i id="cell-${i}"></i>`;document.getElementById("cell-1")</script>'],
    ['a module that imports what the app has', `<script type="module">import * as THREE from 'three';\nimport {\n  OrbitControls\n} from "three/addons/controls/OrbitControls.js";\nconst here = import.meta.url;\nawait 1;</script>`],
    ['a module that exports', '<script type="module">export const a = 1;</script>'],
    ['an id that is only compared', '<b id="go"></b><script>onclick = e => e.target.id === "go" && document.getElementById("go")</script>'],
    ['a script in a comment or a text field', '<!-- <script>let (</script> --><textarea><script>let (</script></textarea>'],
    ['ids built from a variable', '<script>el.id="cell-"+n;document.getElementById("cell-1")</script>']
  ])('finds nothing in %s', (_what, inner) => expect(pageFault(page(inner))).toBeNull());

  it('names a syntax error and the lines around it', () => {
    const fault = pageFault(page('<script>\nlet a = 1;\nfunction go( {\n}\n</script>'));
    expect(fault?.say).toMatch(/does not run at all/);
    expect(fault?.say).toContain('function go( {');
  });
  it('names a lookup of something the page does not have', () =>
    expect(pageFault(page('<div id="main"></div><script>document.getElementById("app").innerHTML="x"</script>'))?.say).toContain('#app'));
  it('names an id the page lacks, also when another one is set by a script', () =>
    expect(pageFault(page('<script>const d = document.createElement("p"); d.id = "board";\ndocument.getElementById("score")</script>'))?.say).toContain('#score'));
  it('names a script that never closes', () => expect(pageFault(page('<script>let a = 1;'))?.say).toContain('no closing </script>'));

  it('reads the syntax of a module that imports, and still knows the line', () => {
    const fault = pageFault(page(`<script type="module">\nimport {\n  Scene\n} from 'three';\nconst a = 1;\nlet b = ;\n</script>`), own);
    expect(fault?.say).toMatch(/does not run at all/);
    expect(fault?.say).toContain('let b = ;');
    expect(fault?.say).not.toContain('Scene');
  });
  it('names an import outside a module', () =>
    expect(pageFault(page(`<script>import * as THREE from 'three';</script>`))?.say).toContain('import statement outside a module'));

  describe('a script or module from elsewhere', () => {
    const phaser = page('<script src="https://cdn.example.com/phaser.js"></script>');
    const gsap = page(`<script type="module">import gsap from 'gsap'; gsap.to('a', {});</script>`);
    it('is a fault when the page has to bring its own, and the model hears what it can import', () => {
      expect(pageFault(phaser, own)?.say).toContain('phaser.js');
      expect(pageFault(gsap, own)?.say).toContain('gsap');
      for (const say of [pageFault(phaser, own)?.say, pageFault(gsap, own)?.say]) for (const name of PAGE_MODULES) expect(say).toContain(name);
    });
    it('is what the person wanted otherwise, and the rest of the page is still read', () => {
      expect(pageFault(phaser)).toBeNull();
      expect(pageFault(gsap)).toBeNull();
      expect(pageFault(page('<script src="https://cdn.example.com/chart.js"></script><script>let x = ;</script>'))?.say).toContain('let x = ;');
    });
    it('is no fault when the app has its own copy of it', () =>
      expect(pageFault(page(`<script type="module">import * as THREE from 'https://unpkg.com/three@0.160.0/build/three.module.js'; new THREE.Scene()</script>`), own)).toBeNull());
  });

  it.each([
    ['a template', '<h1>{{ title }}</h1><script>const rows = {{ rows|tojson }};</script>'],
    ['a template with blocks', '{% for r in rows %}<p>x</p>{% endfor %}<script src="https://cdn.example.com/a.js"></script>'],
    ['a template of a server page', '<script>const user = <?php echo json_encode($user); ?>;</script>'],
    ['a page with its script in a file beside it', '<script src="script.js"></script><script>document.getElementById("app")</script>'],
    ['a page with its modules beside it', '<script type="module">import { go } from "./game.js"; go(document.getElementById("app"));</script>']
  ])('says nothing about %s', (_what, inner) => {
    expect(pageFault(page(inner))).toBeNull();
    expect(pageFault(page(inner), own)).toBeNull();
  });

  it('never runs the page', () => {
    (globalThis as Record<string, unknown>).ran = false;
    pageFault(page('<script>globalThis.ran = true; while(true){}</script>'));
    pageFault(page('<script type="module">})(); globalThis.ran = true; (async () => {</script>'));
    expect((globalThis as Record<string, unknown>).ran).toBe(false);
  });
  it('reads any page quickly', () => {
    const pieces = ['<script>', '<script ', '<script></script>', '<!--', 'id=', 'id="', '\n', '{{', '{%a', '<%a', '<?', 'a'];
    expect(slowOn((x) => pageFault(x, own), pieces)).toEqual([]);
    expect(slowOn((x) => pageFault(page(`id=${x}<script>.id=${x}</script>`)), pieces)).toEqual([]);
    expect(slowOn((x) => pageFault(page(`<script type="module">${x}</script>`), own), ['import ', 'import a ', ';import a from ', 'getElementById("a");', 'setAttribute("id",', '(', '`', '{'])).toEqual([]);
    const ids = Array.from({ length: 8_000 }, (_, i) => `getElementById("a${i}")`).join(';');
    expect(slowOn(() => pageFault(page(`<script>${ids}</script>`)), ['a'])).toEqual([]);
  });
});
