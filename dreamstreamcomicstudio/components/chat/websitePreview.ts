// The document a chat-built web page runs in when it is shown inside the app.
//
// The page is code a model wrote, so it runs in a sandboxed frame of its own origin (WebsiteCard.tsx): it can never
// reach this app, its storage or the person's session. What is added here goes in front of the page, before any of its
// own markup is read, so nothing in the page can move or undo it. The downloaded file is the page without it.

import { webPageTitle } from '../../shared/websitePage';
import { probeScript } from './pageTrial';

/** `allow-same-origin` must never be here: with `allow-scripts` it would hand the page this app's origin. */
export const PREVIEW_SANDBOX = 'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-pointer-lock allow-downloads';
/** While it is tried out nobody is at the page, so it opens and saves nothing. */
export const TRIAL_SANDBOX = 'allow-scripts allow-forms';

/**
 * What a game or a tool may ask the browser for. Each works in a frame of its own origin; none reaches the person's data.
 * Sound is not on the list: it starts with a press in the page, never by itself.
 */
export const PREVIEW_ALLOW = 'fullscreen; clipboard-write; gamepad; accelerometer; gyroscope';
/** Nobody presses anything in a trial, so there a page may start its sound. The probe keeps it silent (pageTrial.ts). */
export const TRIAL_ALLOW = `${PREVIEW_ALLOW}; autoplay`;

/**
 * What the page may load: its own code, styles and data, the code the app puts in, Google's fonts, and pictures, sound
 * and film from any https address. Not fetch, sockets, form posts, frames, or scripts from elsewhere.
 */
const PREVIEW_CSP = [
  "default-src 'none'",
  // The page is already all script. A calculator that works a sum out from text may do so here as it does in its file.
  "script-src 'unsafe-inline' 'unsafe-eval' data: blob:",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com data:',
  'img-src https: data: blob:',
  'media-src https: data: blob:',
  'connect-src data: blob:',
  "form-action 'none'",
  "frame-src 'none'",
  "base-uri 'none'"
].join('; ');

// In a frame made from text, "#menu" and "about.html" are addresses of the app around it: a link would load the app
// inside its own preview. The base below makes them addresses of the page itself. Links to a part of the page go
// there, links out open a tab, and the rest stay put. None of it leaves a step in the browser's own history, where the
// app's Back would have to walk through it: the page gets a history of its own. A frame of its own origin also has no
// storage and no cookies, and a page that touches them would stop: it gets ones that forget. Nor has it an address to
// make other addresses from: "?c=red" on top of about:srcdoc gets one that stands for the page.
//
// Going to a part of the page, or to a field that takes the keys, moves the page and nothing else. The browser's own
// scrollIntoView and focus go on through the frame and scroll the chat under the reader, and the option that keeps them
// in (container: 'nearest') stops at the first box that only clips. So every box of the page is moved in turn: first at
// a stroke, to see where each ends up, then back and there again the way the page asked for.
const PREVIEW_BASE = '<base href="about:srcdoc">';
const PREVIEW_SCRIPT = `(function(){
var kept={getItem:function(k){return Object.prototype.hasOwnProperty.call(this,k)?this[k]:null},setItem:function(k,v){this[k]=v},removeItem:function(k){delete this[k]},clear:function(){for(var k of Object.keys(this))delete this[k]},key:function(i){return Object.keys(this)[i]||null},get length(){return Object.keys(this).length}};
['localStorage','sessionStorage'].forEach(function(n){try{Object.defineProperty(window,n,{value:new Proxy(Object.create(kept),{set:function(all,k,v){all[k]=String(v);return true}}),configurable:true})}catch(e){}});
var jar={};
try{Object.defineProperty(document,'cookie',{configurable:true,get:function(){return Object.keys(jar).map(function(k){return k+'='+jar[k]}).join('; ')},set:function(v){
var c=String(v).split(';')[0],i=c.indexOf('='),k=c.slice(0,Math.max(i,0)).trim();if(/max-age=\\s*(0|-)|expires=[^;]*1970/i.test(v))delete jar[k];else jar[k]=c.slice(i+1).trim()}})}catch(e){}
var here=history,past=[],swap=here.replaceState,put=function(s,u){u=u==null?undefined:String(u);try{swap.call(here,s,'',u&&u.charAt(0)==='#'?'about:srcdoc'+u:u)}catch(e){swap.call(here,s,'')}};
var leave=function(){past.push([here.state,location.hash])};
here.replaceState=function(s,t,u){put(s,u)};
here.pushState=function(s,t,u){leave();put(s,u)};
here.back=function(){var p=past.pop(),h=location.hash;if(!p)return;put(p[0],p[1]||'#');setTimeout(function(){dispatchEvent(new PopStateEvent('popstate',{state:p[0]}));if(location.hash!==h)dispatchEvent(new HashChangeEvent('hashchange'))})};
here.forward=function(){};
here.go=function(n){if(n<0)here.back();else if(!n)location.reload()};
var U=URL;window.URL=class URL extends U{constructor(u,b){super(u,b!==undefined&&/^about:/.test(b)?'https://page.invalid/':b)}};
var px=function(v,room){return /%$/.test(v)?parseFloat(v)*room/100:parseFloat(v)||0};
var by=function(at,size,room,to){return to==='center'?at+(size-room)/2:to==='end'?at+size-room:to!=='nearest'?at:(at<0)===(at+size>room)?0:(at<0)===(size<=room)?at:at+size-room};
var go=function(el,how){
var mine=getComputedStyle(el),went=[],up=function(b){return b.parentElement||b.getRootNode().host};
for(var b=el,box=up(b)||b;box&&getComputedStyle(b).position!=='fixed';b=box,box=up(b)){
var w=box.clientWidth,h=box.clientHeight;if(box.scrollHeight<=h&&box.scrollWidth<=w)continue;
var s=getComputedStyle(box),r=el.getBoundingClientRect(),o=box===document.documentElement?{left:0,top:0}:box.getBoundingClientRect(),x=box.scrollLeft,y=box.scrollTop,to=how.inline||'nearest';
if(mine.direction==='rtl')to={start:'end',end:'start'}[to]||to;
var pad=function(side,room){return px(s['scrollPadding'+side],room)},gap=function(side){return px(mine['scrollMargin'+side],0)};
box.scrollTo({behavior:'instant',
left:x+by(r.left-gap('Left')-o.left-box.clientLeft-pad('Left',w),r.width+gap('Left')+gap('Right'),w-pad('Left',w)-pad('Right',w),to),
top:y+by(r.top-gap('Top')-o.top-box.clientTop-pad('Top',h),r.height+gap('Top')+gap('Bottom'),h-pad('Top',h)-pad('Bottom',h),how.block||'start')});
if(box.scrollLeft!==x||box.scrollTop!==y)went.push([box,x,y,box.scrollLeft,box.scrollTop])}
went.forEach(function(m){m[0].scrollTo({left:m[1],top:m[2],behavior:'instant'})});
went.forEach(function(m){m[0].scrollTo({left:m[3],top:m[4],behavior:how.behavior||'auto'})})};
Element.prototype.scrollIntoView=function(o){go(this,o&&typeof o==='object'?o:{block:o===false?'end':'start'})};
Element.prototype.scrollIntoViewIfNeeded=function(){go(this,{block:'nearest'})};
var focus=HTMLElement.prototype.focus;HTMLElement.prototype.focus=function(o){focus.call(this,Object.assign({},o,{preventScroll:true}));if((!o||!o.preventScroll)&&this.getRootNode().activeElement===this)go(this,{block:'nearest'})};
addEventListener('click',function(e){
var a=e.target&&e.target.closest?e.target.closest('a[href],area[href]'):null;if(!a)return;
var h=(a.getAttribute('href')||'').trim();
if(a.hasAttribute('download')||/^javascript:/i.test(h))return;
if(/^(https?:|mailto:|tel:)/i.test(h)){a.target='_blank';a.rel='noopener noreferrer';return}
var handled=e.defaultPrevented;e.preventDefault();if(handled||h.charAt(0)!=='#')return;
var id=h.slice(1);try{id=decodeURIComponent(id)}catch(x){}
if(a.hash!==location.hash){leave();try{location.replace('about:srcdoc'+h)}catch(x){location.hash=h}}
var t=id&&id!=='top'?document.getElementById(id):document.documentElement;
if(t)t.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
});
})();`;

const oneLine = (code: string): string => code.replace(/\n/g, ' ');
const BEFORE_USE = oneLine(PREVIEW_SCRIPT + probeScript(false));
const BEFORE_TRIAL = oneLine(PREVIEW_SCRIPT + probeScript(true));

/**
 * The page, ready for the preview frame's `srcDoc`. It reports the errors it runs into; with `tryOut` it is also tried
 * out as soon as it has loaded (pageTrial.ts). `word` is what its reports are signed with. What is added is one line, so
 * line N of the page is line N + 1 here.
 */
export const previewDoc = (html: string, tryOut = false, word = ''): string =>
  `<!doctype html>${PREVIEW_BASE}<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}"><script data-word="${word}">${tryOut ? BEFORE_TRIAL : BEFORE_USE}</script>\n${html}`;

/** "Bluebird Bakery | Austin" downloads as "bluebird-bakery-austin.html". */
export const pageFileName = (html: string): string => {
  const slug = webPageTitle(html).normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 60).replace(/^-+|-+$/g, '');
  return `${slug || 'web-page'}.html`;
};
