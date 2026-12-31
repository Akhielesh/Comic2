// Reads a page the model wrote the way a browser would on its first pass, without running any of it: a script that
// does not parse, a script or module that is not there, or a lookup of an id the page never makes stops a page at once.
// What is found goes back to the model while the turn is still running (ai/chat.ts); what only shows when the page
// runs is found by its preview (components/chat/pageTrial.ts).

import vm from 'node:vm';
import { importsIn, PAGE_MODULES, pageModule, withoutImports } from '../../../../shared/pageModules.js';
import { type PageScript, pageScripts } from '../../../../shared/websitePage.js';

export interface PageFault {
  /** What is wrong, for the model that wrote the page. */
  say: string;
}

/** Marks another program fills in: {{ name }}, {% if %}, <% %>, <?php. Such a page is a template, not one to open. */
const TEMPLATE = /\{\{[^{}]*\}\}|\{%[^%]*%\}|<%[^%]*%>|<\?(?:php|=)/;
/** "https://…", "//cdn…", "data:…": a full address, so not a file that lies next to the page. */
const FULL_ADDRESS = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i;
const OWN_CODE = `A <script type="module"> can import only: ${PAGE_MODULES.join(', ')}. Write everything else into the page's own script`;

/** The first syntax error of a script, with the lines around it. Compiling reads the code and runs none of it. */
const syntaxFault = ({ code, module }: PageScript): string | null => {
  // A module is read as the body of a function: its imports are taken out, line for line.
  const read = module ? withoutImports(code).replace(/\bimport\.meta\b/g, '({})') : code;
  if (module && /^[ \t]*export\b/m.test(read)) return null;
  try {
    new vm.Script(module ? `(async()=>{"use strict";${read}\n})` : read, { filename: 'page' });
    return null;
  } catch (err) {
    if (!(err instanceof SyntaxError)) return null;
    const line = Number(/^page:(\d+)/.exec(String(err.stack))?.[1]) || 0;
    const near = line ? code.split('\n').slice(Math.max(0, line - 3), line + 1).join('\n').slice(0, 600) : '';
    return `${err.message}${near ? `, near:\n${near}` : ''}`;
  }
};

/** Ids that a script looks up by name and nothing in the page makes. */
const missingIds = (html: string, scripts: string): string[] => {
  // Ids built from pieces ("cell-" + i) could be any of them.
  if (/\bid\s*=\s*(?:["']\s*)?(?:\$\{|["']\s*\+)|\bid=["'][^"']*\$\{|\.id\s*=(?!=|\s*["'][^"']*["']\s*[;\n,)}])|setAttribute\(\s*["']id["']\s*,(?!\s*["'][^"']*["']\s*\))/.test(html)) return [];
  const made = new Set([...html.matchAll(/\bid\s*[=:]\s*\\?["'`]?([\w-]+)|["']id["']\s*,\s*["']([\w-]+)["']/g)].map((m) => m[1] ?? m[2]));
  const asked = [...scripts.matchAll(/getElementById\(\s*(["'`])([\w-]+)\1\s*\)/g)].map((m) => m[2]);
  return [...new Set(asked)].filter((id) => !made.has(id));
};

/**
 * What would stop the page when it opens; null when nothing was found. `ownScripts`: nobody asked for a library, so a
 * script or module from another site is a fault too, unless it is a module the app has its own copy of
 * (shared/pageModules.ts).
 */
export const pageFault = (html: string, opts: { ownScripts?: boolean } = {}): PageFault | null => {
  const page = html || '';
  const scripts = pageScripts(page);
  const imports = importsIn(page);
  // One file of several, or a template: the rest of it is not here, so nothing can be said about it.
  const besideIt = (address: string): boolean => Boolean(address) && !FULL_ADDRESS.test(address);
  if (TEMPLATE.test(page) || scripts.some((s) => besideIt(s.src)) || imports.some((name) => /^[./]/.test(name) && besideIt(name))) return null;
  if (opts.ownScripts) {
    const script = scripts.find((s) => s.src && !/^(?:data|blob):/i.test(s.src));
    if (script) return { say: `it loads a script from elsewhere (${script.src.slice(0, 120)}), which is blocked. ${OWN_CODE}` };
    const module = imports.find((name) => !pageModule(name));
    if (module) return { say: `it imports ${module.slice(0, 120)}, which is not there. ${OWN_CODE}` };
  }
  const own = scripts.filter((s) => !s.src);
  for (const script of own) {
    if (!script.closed) return { say: 'one of its scripts has no closing </script>, so nothing in it runs' };
    const fault = syntaxFault(script);
    if (fault) return { say: `its script does not run at all: ${fault}` };
  }
  const missing = missingIds(page, own.map((s) => s.code).join('\n'));
  if (missing.length) return { say: `its script looks up ${missing.map((id) => `#${id}`).slice(0, 6).join(', ')}, which the page does not have` };
  return null;
};
