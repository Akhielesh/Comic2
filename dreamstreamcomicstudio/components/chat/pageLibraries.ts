import { importsIn, pageModule } from '../../shared/pageModules';
// The package does not give its core file a name to import, so its two parts are named by their place.
import three from '../../node_modules/three/build/three.module.js?url&no-inline';
import core from '../../node_modules/three/build/three.core.js?url&no-inline';
import OrbitControls from 'three/addons/controls/OrbitControls.js?url&no-inline';
import RoomEnvironment from 'three/addons/environments/RoomEnvironment.js?url&no-inline';
import RoundedBoxGeometry from 'three/addons/geometries/RoundedBoxGeometry.js?url&no-inline';
import SimplexNoise from 'three/addons/math/SimplexNoise.js?url&no-inline';
import Sky from 'three/addons/objects/Sky.js?url&no-inline';
import EffectComposer from 'three/addons/postprocessing/EffectComposer.js?url&no-inline';
import MaskPass from 'three/addons/postprocessing/MaskPass.js?url&no-inline';
import OutputPass from 'three/addons/postprocessing/OutputPass.js?url&no-inline';
import Pass from 'three/addons/postprocessing/Pass.js?url&no-inline';
import RenderPass from 'three/addons/postprocessing/RenderPass.js?url&no-inline';
import ShaderPass from 'three/addons/postprocessing/ShaderPass.js?url&no-inline';
import UnrealBloomPass from 'three/addons/postprocessing/UnrealBloomPass.js?url&no-inline';
import CSS2DRenderer from 'three/addons/renderers/CSS2DRenderer.js?url&no-inline';
import CopyShader from 'three/addons/shaders/CopyShader.js?url&no-inline';
import LuminosityHighPassShader from 'three/addons/shaders/LuminosityHighPassShader.js?url&no-inline';
import OutputShader from 'three/addons/shaders/OutputShader.js?url&no-inline';
import BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js?url&no-inline';

// three.js inside a page the chat built. The page writes `import * as THREE from 'three'` and nothing else; what it
// imports goes into the page itself, as an import map of data: addresses. So the page runs in its sandbox, which has no
// network, and as one downloaded file. The code is our own copy of the npm package: only its addresses are in the app,
// and a file is fetched when the first page asks for it.

/** Where each file is, by the name its code goes by in a page. */
const FILES: Record<string, string> = {
  three,
  'three.core.js': core,
  'three/addons/controls/OrbitControls.js': OrbitControls,
  'three/addons/environments/RoomEnvironment.js': RoomEnvironment,
  'three/addons/geometries/RoundedBoxGeometry.js': RoundedBoxGeometry,
  'three/addons/math/SimplexNoise.js': SimplexNoise,
  'three/addons/objects/Sky.js': Sky,
  'three/addons/postprocessing/EffectComposer.js': EffectComposer,
  'three/addons/postprocessing/MaskPass.js': MaskPass,
  'three/addons/postprocessing/OutputPass.js': OutputPass,
  'three/addons/postprocessing/Pass.js': Pass,
  'three/addons/postprocessing/RenderPass.js': RenderPass,
  'three/addons/postprocessing/ShaderPass.js': ShaderPass,
  'three/addons/postprocessing/UnrealBloomPass.js': UnrealBloomPass,
  'three/addons/renderers/CSS2DRenderer.js': CSS2DRenderer,
  'three/addons/shaders/CopyShader.js': CopyShader,
  'three/addons/shaders/LuminosityHighPassShader.js': LuminosityHighPassShader,
  'three/addons/shaders/OutputShader.js': OutputShader,
  'three/addons/utils/BufferGeometryUtils.js': BufferGeometryUtils
};

interface Part {
  /** Its code, as an address a page can import. */
  address: string;
  /** The files it imports, by name. */
  needs: string[];
}

const readFile = async (url: string): Promise<string> => {
  // The dev server rewrites the imports of a script it serves; ?raw is the file as it is.
  if (import.meta.env.DEV) return ((await import(/* @vite-ignore */ `${url.split('?')[0]}?raw`)) as { default: string }).default;
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`The 3D library did not load (${answer.status}).`);
  return answer.text();
};

/** Code as an address, on one line and safe inside a script of the page. */
const asAddress = (code: string): string => `data:text/javascript,${code.replace(/[%#"\\<]|[^\x20-\x7e]/gu, encodeURIComponent)}`;

const FROM = /(\bfrom\s*|\bimport\s*)(["'])(three|\.\.?\/[^"']+)\2/g;

const readPart = async (name: string): Promise<Part> => {
  const needs = new Set<string>();
  // Code in an address has no folder to look in: './Pass.js' is asked for by its whole name instead.
  const code = (await readFile(FILES[name])).replace(FROM, (_, from: string, quote: string, path: string) => {
    const full = path === 'three' ? path : new URL(path, `https://page/${name}`).pathname.slice(1);
    needs.add(full);
    return `${from}${quote}${full}${quote}`;
  });
  return { address: asAddress(code), needs: [...needs] };
};

const kept = new Map<string, Promise<Part>>();

/** One file, read once while the app is open. A failed read is not kept, so the next page tries again. */
const part = (name: string): Promise<Part> => {
  const known = kept.get(name);
  if (known) return known;
  const read = readPart(name);
  read.catch(() => kept.delete(name));
  kept.set(name, read);
  return read;
};

/** These modules and everything they need. */
const gather = async (names: string[]): Promise<Map<string, Part>> => {
  const found = names.map(async (name): Promise<[string, Part][]> => {
    const it = await part(name);
    return [...(await gather(it.needs)), [name, it]];
  });
  return new Map((await Promise.all(found)).flat());
};

interface Scripts {
  /** Where the first one starts; 0 without any. */
  first: number;
  /** The page's own import map: from its tag to the end of </script>, and the text in it. */
  map?: { start: number; end: number; text: string };
}

/**
 * Where the page's scripts stand, leaving out what only looks like one: in a comment, a style, a title or a text field.
 * The page is read once from front to back, whatever it holds (as pageScripts in shared/websitePage.ts, which gives the
 * code and not the places).
 */
const scriptsOf = (html: string): Scripts => {
  const found: Scripts = { first: 0 };
  const next = /<!--|<(script|style|title|textarea)(?=[\s/>])/gi;
  for (let m = next.exec(html); m; m = next.exec(html)) {
    const script = m[1]?.toLowerCase() === 'script';
    if (script) found.first ||= m.index;
    const from = m[1] ? html.indexOf('>', next.lastIndex) : html.indexOf('-->', m.index + 2);
    if (from < 0) break;
    next.lastIndex = from + 1;
    if (!m[1]) continue;
    const close = new RegExp(`</${m[1]}(?=[\\s/>])`, 'gi');
    close.lastIndex = from + 1;
    const last = close.exec(html)?.index ?? -1;
    const end = last < 0 ? -1 : html.indexOf('>', last);
    if (end < 0) break;
    if (script && /\btype\s*=\s*["']?importmap\b/i.test(html.slice(m.index, from))) {
      found.map = { start: m.index, end: end + 1, text: html.slice(from + 1, last) };
      break;
    }
    next.lastIndex = end + 1;
  }
  return found;
};

type ImportMap = { imports?: Record<string, string> };

/** The import map a page brought itself. */
const ownMap = ({ map }: Scripts): ImportMap => {
  try {
    return (JSON.parse(map?.text || '{}') as ImportMap | null) ?? {};
  } catch {
    return {};
  }
};

/** What the page imports that we have: the name it uses, and the module that name stands for. */
const imported = (html: string): [name: string, ours: string][] => {
  const own = ownMap(scriptsOf(html)).imports ?? {};
  return importsIn(html).flatMap((name) => {
    const ours = pageModule(name) ?? pageModule(String(own[name] ?? ''));
    return ours ? [[name, ours] as [string, string]] : [];
  });
};

/** The page uses code we bring along (shared/pageModules.ts). */
export const usesPageLibrary = (html: string): boolean => imported(html).length > 0;

/**
 * The page with the code of every module it imports inside it, so it runs in the preview and as a single file. Nothing
 * else changes, and line N of the page stays line N. Rejects when the code could not be fetched.
 */
export const withPageLibraries = async (html: string): Promise<string> => {
  const names = imported(html);
  if (!names.length) return html;
  const scripts = scriptsOf(html);
  const own = ownMap(scripts);
  const imports: Record<string, string> = { ...own.imports };
  for (const [name, ours] of names) if (name !== ours) imports[name] = asAddress(`export * from '${ours}'`);
  for (const [name, { address }] of await gather(names.map(([, ours]) => ours))) imports[name] = address;
  const map = `<script type="importmap">${JSON.stringify({ ...own, imports }).replace(/</g, '\\u003c')}</script>`;
  // The page's own map goes, all but its line ends: a page has one.
  const { start, end } = scripts.map ?? { start: scripts.first, end: scripts.first };
  const page = html.slice(0, start) + html.slice(start, end).replace(/[^\n]/g, '') + html.slice(end);
  // Before the first script, because a map counts only for what is imported after it. Not at the top of the page: that
  // would push its <meta charset> out of the part a browser reads to find it.
  return page.slice(0, scripts.first) + map + page.slice(scripts.first);
};
