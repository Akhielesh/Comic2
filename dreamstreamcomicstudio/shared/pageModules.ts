// The code library a page built in chat may use: three.js, from our own copy. Everything else a page needs it writes
// itself. The server names these to the model and checks a page's imports against them (studio/pageCheck.ts); the
// preview and the downloaded file bring the code along (components/chat/pageLibraries.ts).

import { pageScripts } from './websitePage.js';

/** Module names a page's <script type="module"> can import. */
export const PAGE_MODULES: readonly string[] = [
  'three',
  'three/addons/controls/OrbitControls.js',
  'three/addons/environments/RoomEnvironment.js',
  'three/addons/geometries/RoundedBoxGeometry.js',
  'three/addons/math/SimplexNoise.js',
  'three/addons/objects/Sky.js',
  'three/addons/postprocessing/EffectComposer.js',
  'three/addons/postprocessing/RenderPass.js',
  'three/addons/postprocessing/ShaderPass.js',
  'three/addons/postprocessing/UnrealBloomPass.js',
  'three/addons/postprocessing/OutputPass.js',
  'three/addons/renderers/CSS2DRenderer.js',
  'three/addons/utils/BufferGeometryUtils.js'
];

const ADDON = /\bthree.*\/(?:addons|examples\/jsm)\/([\w/]+)/;
const CORE = /^three$|^https?:\/\/.*\bthree(?:@[^/]*)?(?:\/\+esm)?$|^https?:\/\/.*\bthree\.module(?:\.min)?\.js$/;
const RELEASE = /\bthree(?:\.js)?[@/]0\.(\d+)/;

/**
 * The one of PAGE_MODULES that a page means by a name, or by the address of a copy on another site. Before release 155
 * lights were counted differently: a page that asks for one of those would come out dark with ours, so it is not swapped.
 */
export const pageModule = (name: string): string | undefined => {
  const path = name.replace(/[?#].*/, '');
  if (Number(RELEASE.exec(path)?.[1] ?? 155) < 155) return undefined;
  const addon = ADDON.exec(path)?.[1];
  const ours = addon ? `three/addons/${addon}.js` : CORE.test(path) ? 'three' : '';
  return PAGE_MODULES.includes(ours) ? ours : undefined;
};

// Only what starts a statement: "import" also stands in comments and in the page's own words. The words between never
// run into the next import, so a long text without any quote is read once.
const STATEMENT = /(?:^|;)[ \t]*(?:import|export)\b((?:(?!\b(?:import|export)\b)[\w$*{}\s,])*)["']([^"'\n]+)["']/gm;
const CALL = /\bimport\s*\(\s*["']([^"'\n]+)["']/g;
const isImport = (clause: string): boolean => !clause.trim() || /\bfrom$/.test(clause.trimEnd());

/** The modules a page's scripts import, each once. */
export const importsIn = (html: string): string[] => {
  const out = new Set<string>();
  for (const { code } of pageScripts(html)) {
    for (const [, clause, name] of code.matchAll(STATEMENT)) if (isImport(clause)) out.add(name);
    for (const [, name] of code.matchAll(CALL)) out.add(name);
  }
  return [...out];
};

/** The code without its import statements; every other line keeps its number. */
export const withoutImports = (code: string): string =>
  code.replace(STATEMENT, (statement, clause: string) => (isImport(clause) ? statement.replace(/[^\n;]/g, '') : statement));
