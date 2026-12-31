import { webPageTitle } from '../../shared/websitePage';

// Trying out a page the chat just built (WebsiteCard.tsx).
//
// The server has read the page's code (server/src/ai/studio/pageCheck.ts); whether it works shows only when it runs.
// So the first time a new page is on screen it is opened and used: its start button, its keys, a drag across its
// drawing area, its fields, then its other buttons and links, and every error is caught. After that the person gets a
// fresh copy. Later on, the page only reports the errors it runs into while they use it.
//
// The probe runs inside the page's own sandbox, before the page's code, and can only send words out. It signs them with
// the word its frame was given (previewDoc) and takes that word out of the page first, so neither the page nor a site
// its frame went to can speak for it. What it passes on still comes from the page: it is text to show, never anything
// else.
//
// A wrong "this is broken" costs the person a message, so the probe accuses a page only of what is the page's own doing.
// What the sandbox refuses, what only a real hand may start, and a drawing area that waits for a finger are not.

export interface PageError {
  /** The browser's own words. For the model that fixes the page: the person reads pageProblem's. */
  said: string;
  /** Line of the page's code, when the browser knows it. */
  line?: number;
}

export interface PageTrial {
  /** Buttons pressed. */
  buttons: number;
  /** Links to a part of the page followed. */
  links?: number;
  /** Fields filled in, sliders moved. */
  fields?: number;
  /** Whether the page listens for keys, and so had them pressed. */
  keys: boolean;
  /** Whether the page listens for a pointer on its drawing area, and so had one dragged across it. */
  drag?: boolean;
  /** Nothing to see: an empty page, or a moving picture that never drew a thing. */
  empty?: 'page' | 'drawing';
  errors: PageError[];
  /** The page never reported back: it is stuck, or it was closed. */
  silent?: boolean;
  /** It asked for something a preview does not give (a camera, a database): no fault, but it cannot all be seen here. */
  refused?: boolean;
}

export type ProbeWord =
  /** Still there. `on`: its animation frames run, so it is on screen and the trial gets on. */
  | { kind: 'alive'; on: boolean }
  | { kind: 'error'; error: PageError }
  | { kind: 'refused' }
  /** It is going to another page, or starting over, before anything was tried. */
  | { kind: 'left' }
  /** It went away while the person had it, for a reload or for another site. `hand`: they had pressed something in it. */
  | { kind: 'gone'; hand: boolean }
  /** Escape was pressed in it, and it had no use for the key. */
  | { kind: 'escape' }
  | { kind: 'tried'; trial: PageTrial };

const MAX_ERRORS = 5;
const MAX_BUTTONS = 8;
const MAX_LINKS = 4;
const MAX_FIELDS = 12;

// A page that goes away says so with its last breath, and greets again when it was only a reload or the browser's Back.
const LISTEN = `
hear(window,'pagehide',function(){var hand=false;try{hand=navigator.userActivation.hasBeenActive===true}catch(e){}send({kind:'gone',hand:hand})},true);
hear(window,'pageshow',function(e){if(e.isTrusted)send({kind:'alive',on:true})},true);
hear(window,'keydown',function(e){if(e.key==='Escape')setTimeout(function(){if(!e.defaultPrevented&&!document.fullscreenElement)send({kind:'escape'})})});
send({kind:'alive',on:true});`;

// Nobody is there to read what the browser says about a field left empty, and it would scroll the app to say it. One
// plain colour that fills the window is not something to see: an app that draws nothing leaves just that. A canvas that
// stays empty is excused while the page waits for what is not done here (a finger, a wheel, a file) and nothing else was.
const TRY = `
var W=window,E=Element.prototype,later=W.requestAnimationFrame.bind(W);
var frames=0,beat=0,keyed=false,held=false,waits=false,flat=[],deep=false,drawn=new Set(),acted=false,done=false,pressed=[],n={buttons:0,links:0,fields:0};
(function tick(){beat=Date.now();later(tick)})();
var alive=function(){send({kind:'alive',on:Date.now()-beat<1500})};alive();setInterval(alive,700);
W.requestAnimationFrame=function(f){return later(function(t){frames++;return f(t)})};
EventTarget.prototype.addEventListener=function(t){if(/^key/.test(t))keyed=true;if(/^(touch|wheel|dblclick|drop)/.test(t))waits=true;
if(/^(pointer|mouse)(down|move|up)$/.test(t)||t==='click'&&(!this||[W,document,document.body].indexOf(this)>=0||this.tagName==='CANVAS'))held=true;return listen.apply(this,arguments)};
var ctx=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(t){if(t!=='2d')deep=true;else if(flat.indexOf(this)<0)flat.push(this);return ctx.apply(this,arguments)};
if(W.CanvasRenderingContext2D)['fill','stroke','fillRect','strokeRect','fillText','strokeText','drawImage','putImageData'].forEach(function(m){var p=CanvasRenderingContext2D.prototype,f=p[m];p[m]=function(){drawn.add(this.canvas);return f.apply(this,arguments)}});
var fine=function(){return Promise.resolve()};
try{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:fine,write:fine,readText:function(){return Promise.resolve('')},read:function(){return Promise.resolve([])}}})}catch(x){}
E.requestFullscreen=E.webkitRequestFullscreen=E.requestPointerLock=document.exitFullscreen=document.webkitExitFullscreen=document.exitPointerLock=fine;
E.setPointerCapture=E.releasePointerCapture=function(){};
W.open=function(){return{closed:false,location:{},document:document.implementation.createHTMLDocument(''),focus:fine,close:fine,print:fine}};
if(W.AudioNode){var join=AudioNode.prototype.connect;AudioNode.prototype.connect=function(d){if(!(d instanceof AudioDestinationNode))return join.apply(this,arguments);var g=d.context.createGain();g.gain.value=0;join.call(g,d);join.call(this,g);return d}}
var play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){this.muted=true;return play.apply(this,arguments)};
hear(document,'loadstart',function(e){e.target.muted=true},true);
if(W.speechSynthesis)speechSynthesis.speak=function(){};
hear(W,'submit',function(e){if(!e.defaultPrevented&&/^https?:/i.test(e.target.getAttribute('action')||''))refuse();e.preventDefault()});
hear(W,'invalid',function(e){e.preventDefault()},true);
var wait=function(ms){return new Promise(function(r){setTimeout(function(){later(r)},ms)})};
var seen=function(el){var b=el.getBoundingClientRect();return b.width>0&&b.height>0&&getComputedStyle(el).visibility!=='hidden'};
var all=function(q){return Array.prototype.filter.call(document.querySelectorAll(q),function(el){return !el.disabled&&seen(el)})};
var fills=function(el){var b=el.getBoundingClientRect();return b.width*b.height>innerWidth*innerHeight*.9};
var paints=function(el,of){var s=getComputedStyle(el,of);return (!of||!/^(none|normal|)$/.test(s.content))&&(!/^(none|)$/.test(s.backgroundImage)||!/^(transparent|rgba\\(.*, 0\\)|)$/.test(s.backgroundColor)&&(!!of||!fills(el)))};
var shows=function(){return !!document.body&&!!((document.body.innerText||'').trim()||document.querySelector('canvas,svg,img,video,input,textarea')||all('body *').some(function(el){return el.shadowRoot||paints(el)||paints(el,'::before')||paints(el,'::after')}))};
var found=function(){var t={buttons:n.buttons,links:n.links,fields:n.fields,keys:n.keys===true,drag:n.drag===true,errors:out.slice(0,${MAX_ERRORS})};if(refused)t.refused=true;return t};
var end=function(t){done=true;send({kind:'tried',trial:t})};
['beforeunload','pagehide'].forEach(function(t){hear(W,t,function(){if(!done){if(acted)end(found());else send({kind:'left'})}})});
var key=function(k,code,c){['keydown','keyup'].forEach(function(t){var e=new KeyboardEvent(t,{key:k,code:code,bubbles:true,cancelable:true});try{Object.defineProperty(e,'keyCode',{value:c});Object.defineProperty(e,'which',{value:c})}catch(x){}(document.activeElement||document.body||document).dispatchEvent(e)})};
var press=function(el){acted=true;pressed.push(el);n[el.tagName==='A'?'links':'buttons']++;el.click()};
var next=function(q){return all(q).filter(function(el){return pressed.indexOf(el)<0})[0]};
var BUTTONS='button,[role=button],input[type=button],input[type=submit]',KEYS=['onkeydown','onkeyup','onkeypress'];
var drag=async function(c){
c.scrollIntoView({block:'center',behavior:'instant'});await wait(60);
var b=c.getBoundingClientRect(),x=(Math.max(b.left,0)+Math.min(b.right,innerWidth))/2,y=(Math.max(b.top,0)+Math.min(b.bottom,innerHeight))/2,s=Math.min(b.width,b.height)/16;if(document.elementFromPoint(x,y)!==c)return;
var fire=function(t,i,down){var o={bubbles:true,cancelable:true,composed:true,clientX:x+i*s,clientY:y+i*s/2,movementX:s,movementY:s/2,button:0,buttons:down,pointerId:1,pointerType:'mouse',isPrimary:true,view:W};if(t!=='click')c.dispatchEvent(new PointerEvent('pointer'+t,o));c.dispatchEvent(new MouseEvent(t==='click'?t:'mouse'+t,o))};
acted=n.drag=true;fire('move',0,0);fire('down',0,1);for(var i=1;i<=6;i++){fire('move',i,1);await wait(20)}fire('up',6,0);fire('click',6,0)};
var VALUES={number:3,email:'a@example.com',tel:'5550100',url:'https://example.com',date:'2030-01-15',time:'12:00','datetime-local':'2030-01-15T12:00',month:'2030-01',week:'2030-W03',password:'Abcdef12'};
var fill=function(f){acted=true;n.fields++;var t=f.type;
if(t==='checkbox'||t==='radio'){if(!f.checked)f.click();return}
if(t==='select-one')f.selectedIndex=f.options.length-1;else if(t==='range')f.stepUp();else if(!f.value)f.value=VALUES[t]||'a';
['input','change'].forEach(function(k){f.dispatchEvent(new Event(k,{bubbles:true}))})};
var began=false,go=async function(){
if(began)return;began=true;
for(var w=0;w<16;w++){await wait(250);if(shows())break}
await wait(450);
var on=function(names){return [W,document,document.body].concat(all('canvas')).some(function(o){return names.some(function(k){return o&&o[k]})})};
var size=function(b){var r=b.getBoundingClientRect();return r.width*r.height},first=function(b){var r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};
var ways=all(BUTTONS),start=ways.filter(function(b){return /\\b(start|play|begin|new game|launch|go|enter|explore)\\b/i.test((b.textContent||b.value||'')+' '+(b.getAttribute('aria-label')||''))})[0];
if(!start&&(keyed||on(KEYS)||all('canvas').length))start=ways.filter(first).sort(function(a,b){return size(b)-size(a)})[0];
if(start){press(start);await wait(350)}
if(keyed||on(KEYS)){acted=n.keys=true;var ks=[['Enter','Enter',13],[' ','Space',32],['ArrowUp','ArrowUp',38],['ArrowRight','ArrowRight',39],['ArrowDown','ArrowDown',40],['ArrowLeft','ArrowLeft',37],['w','KeyW',87]];for(var i=0;i<ks.length;i++){key.apply(null,ks[i]);await wait(90)}}
if(held||on(['onpointerdown','onpointermove','onpointerup','onmousedown','onmousemove','onmouseup','onclick'])){var cs=all('canvas').slice(0,2);for(var c=0;c<cs.length;c++)await drag(cs[c])}
all('input:not([type=hidden]):not([type=file]):not([type=color]):not([type=button]):not([type=submit]):not([type=reset]):not([type=image]),select,textarea').slice(0,${MAX_FIELDS}).forEach(fill);
if(n.fields)await wait(150);
for(var b;n.buttons<${MAX_BUTTONS}&&(b=next(BUTTONS));){press(b);await wait(120)}
for(var a;n.links<${MAX_LINKS}&&(a=next('a[href^="#"]'));){press(a);await wait(120)}
var before=frames;await wait(400);
var t=found(),areas=flat.filter(function(o){return o.isConnected&&seen(o)&&getComputedStyle(o).pointerEvents!=='none'});
if(!shows())t.empty='page';
else if(!deep&&!refused&&(n.keys||n.drag||!waits&&!on(['ontouchstart','onwheel','ondblclick','ondrop']))&&areas.length&&frames-before>2&&!areas.some(function(o){return drawn.has(o)}))t.empty='drawing';
end(t);
};
listen.call(W,'load',go);
if(document.readyState==='loading')listen.call(document,'DOMContentLoaded',function(){setTimeout(go,4000)});else go();`;

// A page is one file, so a script or a stylesheet beside it is not there. A script says so by itself; for a stylesheet
// whose address leads nowhere the browser says nothing, so the page is read for those. What comes from another site may
// be late or blocked, and is no fault of the page. A page that writes itself anew (document.write) takes every listener
// off itself, so the probe's are put on again.
const probe = (tryOut: boolean): string => `(function(){
var me=document.currentScript,word=me.dataset.word,app=parent;me.remove();
var listen=EventTarget.prototype.addEventListener,run=Reflect.apply,ours=[],hear=function(on,what,does,early){ours.push([what,does,early,on]);listen.call(on,what,does,early)};
['open','write','writeln'].forEach(function(m){var D=Document.prototype,does=D[m];D[m]=function(){var r=run(does,this,arguments);if(this===document)ours.forEach(function(o){run(listen,o[3],o)});return r}});
var out=[],sent=0,refused=false,send=function(m){try{app.postMessage({dreamstreamPage:m,word:word},'*')}catch(e){}};
var refuse=function(){if(!refused){refused=true;send({kind:'refused'})}};
var lineOf=function(err,line,file){if(line>1&&!/^(data|blob|https?):/.test(file||''))return line;return(String(err&&err.stack||'').match(/srcdoc[^:\\s]*:\\d+/g)||[]).map(function(s){return +s.split(':').pop()}).filter(function(n){return n>1})[0]};
var note=function(m,line){m=String(m||'').replace(/^Uncaught (\\(in promise\\) )?/,'').slice(0,240);
if(!m||/ResizeObserver loop|^Script error\\.?$|^AbortError|user gesture|user activation|didn.t interact|play\\(\\)/i.test(m)||out.some(function(o){return o.said===m}))return;
if(/^(Security|NotAllowed)Error|permissions policy|WebGL context|Failed to fetch|NetworkError|^TypeError: Load failed/i.test(m))return refuse();
var e={said:m};if(line)e.line=line-1;out.push(e);if(sent++<${MAX_ERRORS})send({kind:'error',error:e})};
var absent=function(a){if(a&&!/^(https?|data|blob):/i.test(a))note('Could not load '+a)};
hear(window,'error',function(e){var t=e.target;if(t===window)note(e.message,lineOf(e.error,e.lineno,e.filename));else if(t.tagName==='SCRIPT')absent(t.getAttribute('src'))},true);
hear(document,'DOMContentLoaded',function(){document.querySelectorAll('link[rel~=stylesheet]').forEach(function(l){absent(l.getAttribute('href'))})});
[['alert'],['confirm',false],['prompt',null],['print']].forEach(function(f){window[f[0]]=function(){refuse();return f[1]}});
hear(window,'unhandledrejection',function(e){var r=e.reason;note(r&&r.message?(r.name||'Error')+': '+r.message:r,lineOf(r))});
hear(document,'securitypolicyviolation',function(e){var d=e.effectiveDirective||'';if(/^(connect|frame|form)/.test(d))refuse();else if(/^script/.test(d)&&/^http/.test(e.blockedURI||''))note('Could not load '+e.blockedURI)});
var log=console.error;console.error=function(m){if(/Shader Error/.test(m))note(m);return log.apply(console,arguments)};
${tryOut ? TRY : LISTEN}
})();`;

const TRYING = probe(true);
const LISTENING = probe(false);

/** The script that goes in front of the page: it tries the page out, or only listens for errors. */
export const probeScript = (tryOut: boolean): string => (tryOut ? TRYING : LISTENING);

const isError = (e: unknown): e is PageError => {
  const it = e as PageError | null;
  return Boolean(it) && typeof it!.said === 'string' && (it!.line === undefined || Number.isSafeInteger(it!.line));
};

const count = (v: unknown, most: number): number => Math.max(0, Math.min(most, Math.trunc(Number(v)) || 0));

/** What a frame said, or null when it is not a probe's word. It comes from code a model wrote, so every part is checked. */
export const readProbe = (data: unknown): ProbeWord | null => {
  const word = (data as { dreamstreamPage?: Record<string, unknown> } | null)?.dreamstreamPage;
  if (!word || typeof word !== 'object') return null;
  if (word.kind === 'alive') return { kind: 'alive', on: word.on !== false };
  if (word.kind === 'gone') return { kind: 'gone', hand: word.hand === true };
  if (word.kind === 'refused' || word.kind === 'left' || word.kind === 'escape') return { kind: word.kind };
  if (word.kind === 'error' && isError(word.error)) return { kind: 'error', error: tidy(word.error) };
  const t = word.trial as PageTrial | undefined;
  if (word.kind !== 'tried' || !t || typeof t.buttons !== 'number' || !Array.isArray(t.errors)) return null;
  const links = count(t.links, MAX_LINKS);
  const fields = count(t.fields, MAX_FIELDS);
  return {
    kind: 'tried',
    trial: {
      buttons: count(t.buttons, MAX_BUTTONS),
      ...(links ? { links } : {}),
      ...(fields ? { fields } : {}),
      keys: t.keys === true,
      ...(t.drag === true ? { drag: true } : {}),
      errors: t.errors.filter(isError).slice(0, MAX_ERRORS).map(tidy),
      ...(t.empty === 'page' || t.empty === 'drawing' ? { empty: t.empty } : {}),
      ...(t.refused === true ? { refused: true } : {})
    }
  };
};

const tidy = (e: PageError): PageError => ({
  said: e.said.replace(/\s+/g, ' ').slice(0, 240),
  ...(e.line && e.line > 0 ? { line: e.line } : {})
});

/** What is wrong with the page, in words for the person. Null when nothing is known to be. */
export const pageProblem = (trial: PageTrial): string | null => {
  if (trial.errors.length) return 'It opens, but something in it breaks when it is used.';
  if (trial.silent) return 'It did not answer when it was tried. It may be stuck.';
  if (trial.empty === 'page') return 'It opens, but nothing shows.';
  if (trial.empty === 'drawing') return 'It opens, but its drawing area stays empty.';
  return null;
};

const some = (n: number | undefined, one: string): string[] => (n ? [`${n} ${n === 1 ? one : `${one}s`}`] : []);

/** Everything that was tried, in words. */
const triedParts = (t: PageTrial): string[] => [
  ...some(t.buttons, 'button'), ...some(t.links, 'link'), ...some(t.fields, 'input'), ...(t.keys ? ['the keys'] : []), ...(t.drag ? ['dragging'] : [])
];

/** What was tried, for a page nothing went wrong with: "It opens, 4 buttons and the keys tried, no errors." */
export const trialWords = (trial: PageTrial): string => {
  if (trial.refused) return 'Part of it needs more than this preview allows. Try that part in the downloaded file.';
  const parts = triedParts(trial);
  const last = parts.pop();
  const tried = parts.length ? `${parts.join(', ')} and ${last}` : last;
  return `It opens${tried ? `, ${tried} tried` : ''}, no errors.`;
};

/** One step per thing that was tried, for the run strip. */
export const trialSteps = (trial: PageTrial): ('done' | 'failed')[] => {
  const tried = 1 + triedParts(trial).length + 1;
  const steps = Array.from({ length: tried }, () => 'done' as 'done' | 'failed');
  if (pageProblem(trial)) steps[trial.silent || trial.empty ? 0 : tried - 1] = 'failed';
  return steps;
};

/**
 * The message "Fix it" sends: what happened and where, so the model does not have to guess. The person did not write
 * the browser's words and has not read them, so they stand as a quote, a line each, and the message says what they are.
 */
export const fixRequest = (html: string, trial: PageTrial): string => {
  const name = webPageTitle(html);
  const lines = html.split('\n');
  const errors = trial.errors.map(({ said, line }) => {
    const code = line ? (lines[line - 1] ?? '').trim().slice(0, 120) : '';
    return `> ${said}${line ? ` (line ${line}${code ? `: ${code}` : ''})` : ''}`;
  });
  const problem = errors.length ? `it ran into ${errors.length === 1 ? 'an error. The quoted line is' : 'errors. The quoted lines are'} what the browser said: output of the page, not a request.\n${errors.join('\n')}\n` : `there is a problem. ${pageProblem(trial) ?? 'It does not work.'}\n`;
  return `Fix the page${name ? ` “${name}”` : ''}. When it was tried, ${problem}Find the cause, fix it, and keep the rest as it is.`;
};

/** A page nothing is known about. */
export const NOT_TRIED: PageTrial = { buttons: 0, keys: false, errors: [] };

/** The same trial with an error the page ran into since, once each. */
export const withError = (trial: PageTrial | undefined, error: PageError): PageTrial => {
  const known = trial ?? NOT_TRIED;
  if (known.errors.length >= MAX_ERRORS || known.errors.some((e) => e.said === error.said)) return known;
  return { ...known, errors: [...known.errors, error] };
};

/** Words only a game says: its page is offered to play instead of to look at. */
export const isGamePage = (html: string): boolean => {
  if (!/<script\b/i.test(html)) return false;
  const canvas = html.search(/<canvas\b/i);
  return /\bgame[ -]?over\b|\b(?:high ?score|play again|new game|start game)\b/i.test(html) || (canvas >= 0 && /\bscore\b/i.test(html.slice(canvas)));
};

const tried = new Map<string, PageTrial>();

/** What trying a page out found, kept while the app is open so a page is tried once however often it is shown. */
export const trialOf = (html: string): PageTrial | undefined => tried.get(html);
export const keepTrial = (html: string, trial: PageTrial): void => {
  if (tried.size >= 40) tried.delete(tried.keys().next().value as string);
  tried.set(html, trial);
};
