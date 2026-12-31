import { JSDOM, VirtualConsole } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { readProbe, type PageTrial, type ProbeWord } from './pageTrial';
import { previewDoc } from './websitePreview';

// The probe and the preview's stand-ins run as they do in the frame. jsdom has no layout and no canvas: both are filled
// in just far enough for a page to have something to press and to draw on. The window is 400 high; data-top is where an
// element stands in the page, data-size how large it is, data-high how long what it holds is, for a box that scrolls.

const page = (body: string): string => `<!doctype html>\n<html>\n<body>\n${body}\n</body>\n</html>`;

const WORD = 'k7';

interface Run {
  window: JSDOM['window'];
  words: ProbeWord[];
  heard: (kind: ProbeWord['kind']) => Promise<ProbeWord>;
  /** Everything that left the frame, as it was sent. */
  sent: unknown[];
  /** Every box that was moved: which, how far down, and how. */
  moves: string[];
}

const run = (html: string, tryOut: boolean): Run => {
  const words: ProbeWord[] = [];
  const sent: unknown[] = [];
  const moves: string[] = [];
  const waiting = new Map<string, (word: ProbeWord) => void>();
  const { window } = new JSDOM(previewDoc(html, tryOut, WORD), {
    url: 'about:srcdoc',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    includeNodeLocations: true,
    virtualConsole: new VirtualConsole(),
    beforeParse(w) {
      const box = (el: HTMLElement) => {
        const root = el.ownerDocument.documentElement;
        const [width, height] = (el.dataset.size ?? '320x160').split('x').map(Number);
        const top = Number(el.dataset.top ?? 0) - root.scrollTop;
        return { x: 0, y: top, left: 0, top, right: width, bottom: top + height, width, height };
      };
      const canvas = new Map<unknown, unknown>();
      class CanvasRenderingContext2D {
        constructor(readonly canvas: unknown) {}
      }
      for (const m of ['fill', 'stroke', 'fillRect', 'strokeRect', 'clearRect', 'fillText', 'strokeText', 'drawImage', 'putImageData', 'beginPath', 'moveTo', 'lineTo']) {
        Object.assign(CanvasRenderingContext2D.prototype, { [m]: () => {} });
      }
      Object.assign(w, { CanvasRenderingContext2D, PointerEvent: w.PointerEvent ?? w.MouseEvent, matchMedia: () => ({ matches: true }) });
      Object.assign(w.Element.prototype, {
        getBoundingClientRect(this: HTMLElement) { return box(this); },
        // The browser's own goes on through the frame and scrolls the app: the page must never get it.
        scrollIntoView() { throw new Error('scrolled the app'); },
        scrollTo(this: HTMLElement, { top = 0, behavior }: ScrollToOptions) {
          this.scrollTop = Math.max(0, Math.min(top, Number(this.dataset.high ?? 0) - 400));
          moves.push(`${this.tagName} ${this.scrollTop} ${behavior}`);
        }
      });
      Object.defineProperty(w.Element.prototype, 'clientHeight', { configurable: true, get: () => 400 });
      Object.defineProperty(w.Element.prototype, 'scrollHeight', { configurable: true, get(this: HTMLElement) { return Number(this.dataset.high ?? 0); } });
      Object.defineProperty(w.HTMLElement.prototype, 'innerText', { configurable: true, get(this: HTMLElement) {
        const copy = this.cloneNode(true) as HTMLElement;
        copy.querySelectorAll('script, style').forEach((el) => el.remove());
        return copy.textContent;
      } });
      w.HTMLCanvasElement.prototype.getContext = function getContext(this: unknown, kind: string) {
        if (kind !== '2d') return {};
        if (!canvas.has(this)) canvas.set(this, new CanvasRenderingContext2D(this));
        return canvas.get(this);
      } as never;
      // As in a browser, a page that writes itself anew once it is read loses every listener. jsdom keeps them.
      const listening: Parameters<EventTarget['removeEventListener']>[] = [];
      const listen = w.EventTarget.prototype.addEventListener;
      w.EventTarget.prototype.addEventListener = function add(this: EventTarget, ...how) {
        if (this === w || this === w.document) listening.push([how[0], how[1] as EventListener, how[2]]);
        return listen.apply(this ?? w, how);
      };
      const write = w.Document.prototype.write;
      w.Document.prototype.write = function anew(this: Document, ...what) {
        if (this.readyState !== 'loading') listening.splice(0).forEach((l) => [w, w.document].forEach((on) => on.removeEventListener(...l)));
        return write.apply(this, what);
      };
      w.document.elementFromPoint = () => w.document.querySelector('[data-front]') ?? w.document.querySelector('canvas');
      w.postMessage = ((data: unknown) => {
        sent.push(data);
        const word = readProbe(data);
        if (!word) return;
        words.push(word);
        waiting.get(word.kind)?.(word);
      }) as never;
    }
  });
  const heard = (kind: ProbeWord['kind']) =>
    new Promise<ProbeWord>((resolve) => {
      const known = words.find((w) => w.kind === kind);
      if (known) resolve(known);
      else waiting.set(kind, resolve);
    });
  return { window, words, heard, sent, moves };
};

const tried = async (body: string): Promise<PageTrial> => {
  const { window, heard } = run(page(body), true);
  const word = await heard('tried');
  window.close();
  return (word as { trial: PageTrial }).trial;
};

describe.concurrent('trying a page out', { timeout: 20_000 }, () => {
  it('a sketch pad that waits to be drawn on is not empty, and is drawn on', async () => {
    const trial = await tried(`<canvas id="k"></canvas><script>
      const k = document.getElementById('k'), x = k.getContext('2d'); let on = false;
      k.addEventListener('pointerdown', (e) => { on = true; k.setPointerCapture(e.pointerId); x.beginPath(); });
      k.addEventListener('pointermove', (e) => { if (on) { x.lineTo(e.clientX, e.clientY); x.stroke(); } });
    </script>`);
    expect(trial).toEqual({ buttons: 0, keys: false, drag: true, errors: [] });
  });

  it('a canvas nothing was asked of yet is not empty either', async () => {
    const trial = await tried(`<p>A code for any address</p><input id="t"><button>Make</button><canvas id="k"></canvas><script>document.getElementById('k').getContext('2d')</script>`);
    expect(trial).toEqual({ buttons: 1, fields: 1, keys: false, errors: [] });
  });

  it('a moving picture that never draws is empty; one that draws, or draws in 3D, is not', async () => {
    const loop = (kind: string, draw: string) => `<canvas id="k"></canvas><script>const x = document.getElementById('k').getContext('${kind}'); (function f() { ${draw} requestAnimationFrame(f); })()</script>`;
    expect((await tried(loop('2d', 'x.clearRect(0,0,9,9);'))).empty).toBe('drawing');
    expect((await tried(loop('2d', 'x.fillRect(0,0,9,9);'))).empty).toBeUndefined();
    expect((await tried(loop('webgl2', ''))).empty).toBeUndefined();
  });

  it('Copy, full screen, cookies and addresses of its own work', async () => {
    const trial = await tried(`<p id="p"></p><button id="a">Copy</button><button id="b">Full screen</button><button id="c">About</button><script>
      document.cookie = 'seen=1; path=/';
      if (document.cookie !== 'seen=1') throw new Error('no cookie');
      a.onclick = async () => { await navigator.clipboard.writeText('x'); a.textContent = 'Copied'; };
      b.onclick = () => document.documentElement.requestFullscreen();
      c.onclick = () => { history.pushState({ v: 1 }, '', '/about'); if (history.state.v !== 1) throw new Error('no state'); };
    </script>`);
    expect(trial).toEqual({ buttons: 3, keys: false, errors: [] });
  });

  it('what a preview cannot give is no fault of the page', async () => {
    const trial = await tried(`<button id="a">Save</button><script>a.onclick = () => { throw new Error('SecurityError: access to the database is denied'); }</script>`);
    expect(trial).toEqual({ buttons: 1, keys: false, errors: [], refused: true });
  });

  it('finds what breaks under a drag, a slider and a link, with the line of the page', async () => {
    const drag = await tried(`<canvas id="k"></canvas><script>\nk.addEventListener('pointermove', (e) => { if (e.buttons) nowhere.go(); });\n</script>`);
    expect(drag.errors).toEqual([{ said: expect.stringContaining('nowhere is not defined'), line: 5 }]);
    const slider = await tried(`<input type="range" id="r"><script>r.oninput = () => missing.set(r.value)</script>`);
    expect(slider).toMatchObject({ fields: 1, errors: [{ said: expect.stringContaining('missing is not defined') }] });
    const link = await tried(`<a href="#work">Work</a><p id="work"></p><script>addEventListener('hashchange', () => view.show())</script>`);
    expect(link).toMatchObject({ links: 1, errors: [{ said: expect.stringContaining('view is not defined') }] });
  });

  it('a canvas that waits for a click is clicked, and one that waits for a finger is not accused', async () => {
    const taps = (listen: string) => `<canvas id="k"></canvas><script>const x = k.getContext('2d'); let hits = 0; ${listen}; (function f() { x.clearRect(0,0,9,9); if (hits) x.fillRect(0,0,9,9); requestAnimationFrame(f); })()</script>`;
    for (const listen of ["k.addEventListener('click', () => hits++)", 'k.onclick = () => hits++', "document.addEventListener('click', () => hits++)"]) {
      expect(await tried(taps(listen)), listen).toEqual({ buttons: 0, keys: false, drag: true, errors: [] });
    }
    for (const listen of ["k.addEventListener('touchstart', () => hits++)", 'k.ontouchstart = () => hits++']) {
      expect(await tried(taps(listen)), listen).toEqual({ buttons: 0, keys: false, errors: [] });
    }
    // Neither is one that waits for a wheel or a file.
    for (const listen of ["k.addEventListener('wheel', () => hits++)", "k.addEventListener('dblclick', () => hits++)", 'k.ondrop = () => hits++']) expect(await tried(taps(listen)), listen).toEqual({ buttons: 0, keys: false, errors: [] });
    expect(await tried(taps("k.addEventListener('pointerup', () => hits++)"))).toEqual({ buttons: 0, keys: false, drag: true, errors: [] });
    // Swipes beside the keys excuse nothing: the keys were pressed, and still nothing was drawn.
    expect(await tried(taps("k.addEventListener('touchstart', () => {}); addEventListener('keydown', () => {})"))).toMatchObject({ keys: true, empty: 'drawing' });
    // A button elsewhere says nothing about the canvas.
    expect(await tried(`<button id="b">Next</button>${taps("b.addEventListener('click', () => {})")}`)).toMatchObject({ buttons: 1, empty: 'drawing' });
  });

  it('goes to a canvas far down at a stroke, also on a page that scrolls smoothly', async () => {
    const { window, heard, moves } = run(page(`<style>html { scroll-behavior: smooth }</style><canvas id="k" data-top="1500"></canvas><script>document.documentElement.dataset.high = '5000'; k.onpointerdown = () => {};</script>`), true);
    expect(((await heard('tried')) as { trial: PageTrial }).trial).toMatchObject({ drag: true, errors: [] });
    expect(moves.at(-1)).toBe('HTML 1380 instant');
    window.close();
  });

  it('fills a booking form as a visitor would, so what its button does is tried too', async () => {
    const trial = await tried(`<form id="f"><input required><input type="tel" required><input type="date" required><input type="time" required>
      <input type="password" required minlength="8"><input type="url" required><label><input type="radio" name="r" required>Two</label>
      <label><input type="checkbox" required>I agree</label><input type="hidden" name="h"><button>Book</button></form>
      <script>f.onsubmit = (e) => { e.preventDefault(); table.book(); }</script>`);
    expect(trial).toMatchObject({ buttons: 1, fields: 8, errors: [{ said: expect.stringContaining('table is not defined') }] });
  });

  it('a page shows by its shapes, its fields and its own elements too, not only by words', async () => {
    const shown = {
      'a colour': '<div style="background-color: rgb(255, 210, 122)"></div>',
      'a drawn ground': '<style>.sky { background-image: linear-gradient(red, blue) }</style><div class="sky"></div>',
      'a notepad': '<textarea placeholder="Write"></textarea>',
      'an element of its own': `<my-app></my-app><script>customElements.define('my-app', class extends HTMLElement { connectedCallback() { this.attachShadow({ mode: 'open' }).innerHTML = '<h1>Habits</h1>'; } })</script>`
    };
    for (const [what, html] of Object.entries(shown)) expect((await tried(html)).empty, what).toBeUndefined();
    // The ground of the page itself is not something to see.
    expect((await tried('<style>body { background: rgb(17, 17, 17) }</style><div id="app"></div>')).empty).toBe('page');
    // Nor is one that an app gives itself before it draws a thing.
    const app = (more: string) => tried(`<style>#app { background-color: rgb(17, 17, 17) } i { background-color: rgb(255, 210, 122) }</style><div id="app" data-size="1024x768">${more}</div>`);
    expect((await app('')).empty).toBe('page');
    expect((await app('<i></i>')).empty).toBeUndefined();
  });

  it('a field left empty is not shown to anyone, because the browser would scroll the app to it', async () => {
    const form = `<form><input type="file" id="d" required><button>Book</button></form><script>d.addEventListener('invalid', (e) => setTimeout(() => { document.body.dataset.kept = String(e.defaultPrevented); }))</script>`;
    const { window, heard } = run(page(form), true);
    await heard('tried');
    expect(window.document.body.dataset.kept).toBe('true');
    window.close();
    // The person sees what is missing.
    const theirs = run(page(form), false).window;
    theirs.document.querySelector('button')!.click();
    await new Promise((r) => setTimeout(r, 20));
    expect(theirs.document.body.dataset.kept).toBe('false');
    theirs.close();
  });

  it('a page that is already going when it opens has left', async () => {
    const { window, words } = run(page('<p>Moved</p>'), true);
    window.dispatchEvent(new window.Event('pagehide'));
    window.close();
    expect(words.at(-1)).toEqual({ kind: 'left' });
  });

  it('hears what breaks after a page has written itself anew', async () => {
    const trial = await tried(`<h1>Quiz</h1><button id="b">Finish</button><script>b.onclick = () => { document.write('<h1>Done</h1><button onclick="nowhere.go()">Again</button>'); document.close(); }</script>`);
    expect(trial).toMatchObject({ buttons: 2, errors: [{ said: expect.stringContaining('nowhere is not defined') }] });
  });

  it('starts a game whose button is in another language, before the keys', async () => {
    const { window, heard } = run(page(`<canvas id="k"></canvas><button id="t" aria-label="Ton" data-size="40x40">T</button><button id="b" data-size="200x60" data-front>Los geht's</button><script>
      const did = document.body.dataset; b.onclick = () => { did.order = (did.order ?? '') + 'start '; }; t.onclick = () => { did.order = (did.order ?? '') + 'sound '; };
      addEventListener('keydown', (e) => { if (e.key === 'Enter') did.order = (did.order ?? '') + 'keys '; });
    </script>`), true);
    expect(((await heard('tried')) as { trial: PageTrial }).trial).toEqual({ buttons: 2, keys: true, errors: [] });
    expect(window.document.body.dataset.order).toBe('start keys sound ');
    window.close();
  });

  it('a file of its own that is not there is an error; one from elsewhere that did not load is not', async () => {
    const { window, words } = run(page('<link rel="stylesheet" href="style.css"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter"><link rel="icon" href="favicon.ico"><script src="app.js"></script><img src="hero.jpg"><p>x</p>'), false);
    await new Promise((r) => setTimeout(r, 50));
    // As in a browser, a stylesheet that is not there says nothing.
    window.document.querySelectorAll('link[href^=http], script, img').forEach((el) => el.dispatchEvent(new window.Event('error')));
    window.close();
    const said = words.flatMap((w) => (w.kind === 'error' ? [w.error.said] : []));
    expect(new Set(said)).toEqual(new Set(['Could not load style.css', 'Could not load app.js']));
  });

  it('what only a file can do is said: a dialog of the browser, printing, a form that goes to an address', async () => {
    const parts = {
      alert: '<button id="a">Go</button><script>a.onclick = () => alert("x")</script>',
      confirm: '<button id="a">Go</button><script>a.onclick = () => { if (confirm("x")) nowhere.go(); }</script>',
      prompt: '<button id="a">Go</button><script>a.onclick = () => { if (prompt("x") !== null) nowhere.go(); }</script>',
      print: '<button id="a">Go</button><script>a.onclick = () => window.print()</script>',
      form: '<form action="https://forms.example/f"><button>Sign up</button></form>'
    };
    for (const [what, html] of Object.entries(parts)) expect(await tried(html), what).toEqual({ buttons: 1, keys: false, errors: [], refused: true });
    // A form the page reads itself needs nothing.
    expect(await tried('<form id="f" action="https://forms.example/f"><button>Sign up</button></form><script>f.onsubmit = (e) => e.preventDefault()</script>')).toEqual({ buttons: 1, keys: false, errors: [] });
  });

  it('storage keeps what a page sets by name, and lists what it kept', async () => {
    const trial = await tried(`<button id="a">Save</button><script>a.onclick = () => {
      localStorage.best = 7; localStorage.setItem('note-1', 'flour');
      const is = [localStorage.getItem('best'), localStorage.best, localStorage['note-1'], localStorage.getItem('getItem'), String(localStorage.length), Object.keys(localStorage).join(), localStorage.key(1)];
      if (is.join('|') !== '7|7|flour||2|best,note-1|note-1' || typeof localStorage.best !== 'string') throw new Error(is.join('|'));
      localStorage.removeItem('best'); if (localStorage.getItem('best') !== null) throw new Error('still there');
      localStorage.clear(); if (localStorage.length || sessionStorage.length) throw new Error('not empty');
    }</script>`);
    expect(trial).toEqual({ buttons: 1, keys: false, errors: [] });
  });

  it('a page can make an address from its own, and a wrong one is still wrong', async () => {
    const trial = await tried(`<button id="a">Share</button><script>a.onclick = () => {
      if (new URL('?c=ff0066', location.href).searchParams.get('c') !== 'ff0066' || !(new URL('https://a.example') instanceof URL)) throw new Error('no address');
      new URL('not an address');
    }</script>`);
    expect(trial.errors).toEqual([expect.objectContaining({ said: expect.stringContaining('not an address') })]);
  });

  it('a page that shows itself a little later is waited for', async () => {
    expect(await tried(`<div id="app"></div><script>setTimeout(() => { app.innerHTML = '<h1>Here</h1><button>Go</button>'; }, 1500)</script>`)).toEqual({ buttons: 1, keys: false, errors: [] });
    expect((await tried('<div></div>')).empty).toBe('page');
  });
});

describe('the preview', () => {
  it('a menu link reaches its part of the page and tells the page, without a step in the browser history', async () => {
    const { window, moves } = run(page(`<a href="#work">Work</a><a href="about.html">About</a><section id="work" data-top="1500"></section><script>
      addEventListener('hashchange', () => { document.body.dataset.at = location.hash; });
      addEventListener('popstate', () => { document.body.dataset.back = 'yes'; });
    </script>`), false);
    window.document.documentElement.dataset.high = '5000';
    const steps = window.history.length;
    const [work, about] = window.document.querySelectorAll('a');
    work.click();
    await new Promise((r) => setTimeout(r, 50));
    expect(window.document.body.dataset.at).toBe('#work');
    expect(moves.at(-1)).toBe('HTML 1500 auto');
    expect(window.history.length).toBe(steps);
    const away = new window.MouseEvent('click', { bubbles: true, cancelable: true });
    about.dispatchEvent(away);
    expect(away.defaultPrevented).toBe(true);
    window.history.back();
    await new Promise((r) => setTimeout(r, 50));
    expect(window.document.body.dataset.back).toBe('yes');
    window.close();
  });

  it('a page that scrolls to a part of itself or to a field moves its own boxes, and never the app', async () => {
    const { window, moves } = run(page('<main data-high="0"><section id="far" data-top="1500"></section></main><input id="field" data-top="900" data-size="200x40"><p id="words" data-top="2000"></p>'), false);
    const root = window.document.documentElement;
    root.dataset.high = '5000';
    const at = (id: string) => window.document.getElementById(id)!;
    const goes = (go: () => void) => { root.scrollTop = 0; moves.length = 0; go(); return moves.at(-1); };
    expect(goes(() => at('far').scrollIntoView())).toBe('HTML 1500 auto');
    // First at a stroke, to see where it ends; then from where it was, the way the page asked for.
    expect(goes(() => at('far').scrollIntoView({ behavior: 'smooth', block: 'center' }))).toBe('HTML 1380 smooth');
    expect(moves).toEqual(['HTML 1380 instant', 'HTML 0 instant', 'HTML 1380 smooth']);
    expect(goes(() => at('far').scrollIntoView(false))).toBe('HTML 1260 auto');
    expect(goes(() => (at('far') as HTMLElement & { scrollIntoViewIfNeeded(): void }).scrollIntoViewIfNeeded())).toBe('HTML 1260 auto');
    expect(goes(() => at('field').focus())).toBe('HTML 540 auto');
    expect(goes(() => at('field').focus({ preventScroll: true }))).toBeUndefined();
    expect(goes(() => at('words').focus())).toBeUndefined();
    window.close();
  });

  it('signs what it says with the word of its frame, which the page never sees', async () => {
    const { window, sent, heard } = run(page(`<p>x</p><script>const first = document.scripts[0]; document.body.dataset.seen = String(first !== document.currentScript || document.head.innerHTML.includes('postMessage'));
      parent = { postMessage() { document.body.dataset.caught = 'yes'; } }; late.go();</script>`), false);
    await heard('error');
    expect(sent.length).toBeGreaterThan(1);
    expect(sent.every((m) => (m as { word?: string }).word === WORD)).toBe(true);
    expect(window.document.body.dataset.seen).toBe('false');
    expect(window.document.body.dataset.caught).toBeUndefined();
    window.close();
  });

  it('says that it goes away, also after it has written itself anew', async () => {
    const gone = (html: string, act: (w: JSDOM['window']) => void) => {
      const { window, words } = run(page(html), false);
      act(window);
      window.dispatchEvent(new window.Event('pagehide'));
      window.close();
      // Said once, or one farewell would count as two.
      expect(words.filter((w) => w.kind === 'gone')).toHaveLength(1);
      return words.at(-1);
    };
    expect(gone('<p>x</p>', () => {})).toEqual({ kind: 'gone', hand: false });
    expect(gone('<p>x</p>', (w) => Object.defineProperty(w.navigator, 'userActivation', { value: { hasBeenActive: true } }))).toEqual({ kind: 'gone', hand: true });
    expect(gone('<p>x</p>', (w) => Object.defineProperty(w.navigator, 'userActivation', { get() { throw new Error('no'); } }))).toEqual({ kind: 'gone', hand: false });
    expect(gone('<p>x</p>', (w) => { w.document.open(); w.document.write('<p>y</p>'); w.document.close(); })).toEqual({ kind: 'gone', hand: false });
    expect(gone('<script>document.open(); document.write("<p>y</p>")</script>', () => {})).toEqual({ kind: 'gone', hand: false });
  });

  it('passes Escape on when the page has no use for it', async () => {
    const press = async (html: string) => {
      const { window, words } = run(page(html), false);
      window.document.body.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 20));
      window.close();
      return words.some((w) => w.kind === 'escape');
    };
    expect(await press('<p>x</p>')).toBe(true);
    expect(await press(`<p>x</p><script>addEventListener('keydown', (e) => e.preventDefault())</script>`)).toBe(false);
  });
});
