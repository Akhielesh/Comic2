// What a site asks of programs (robots.txt, RFC 9309). A file a person asked for by hand is fetched for them as a
// browser would; a save the app makes by itself is a program's visit, so it keeps to what the site allows programs.
import { fetchPublicUrl } from '../ai/tools/mcpClient.js';
import { readTextCapped } from '../ai/tools/cappedBody.js';

/** The app's name in a robots.txt file; also the first word of its User-Agent. */
export const ROBOTS_NAME = 'dreamstreamcomicstudio';
export const LIBRARY_USER_AGENT = 'DreamStreamComicStudio/1.0 (+https://dreamstream.app; saves a file for one reader)';

interface Rule {
  allow: boolean;
  path: string;
}

/** The rules that apply to this app: the group that names it, else the one for everybody. */
export const robotsRules = (text: string): Rule[] => {
  const mine: Rule[] = [];
  const everyone: Rule[] = [];
  let named = false;
  let agents: string[] = [];
  let inRules = false;
  for (const raw of text.split(/\r\n?|\n/)) {
    const m = /^\s*([a-z-]+)\s*:\s*(.*)$/i.exec(raw.replace(/#.*$/, '').trim());
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === 'user-agent') {
      if (inRules) agents = [];
      inRules = false;
      agents.push(value.toLowerCase());
      if (value.toLowerCase() === ROBOTS_NAME) named = true;
    } else if (key === 'allow' || key === 'disallow') {
      inRules = true;
      if (!value) continue;
      const rule = { allow: key === 'allow', path: value };
      if (agents.includes(ROBOTS_NAME)) mine.push(rule);
      else if (agents.includes('*')) everyone.push(rule);
    }
  }
  return named ? mine : everyone;
};

/** `*` stands for anything and a final `$` for the end. Searched piece by piece: a hostile file cannot make it slow. */
const matches = (pattern: string, path: string): boolean => {
  const whole = pattern.endsWith('$');
  const [first, ...rest] = (whole ? pattern.slice(0, -1) : pattern).split('*');
  if (!path.startsWith(first)) return false;
  if (!rest.length) return !whole || path === first;
  let at = first.length;
  for (const piece of whole ? rest.slice(0, -1) : rest) {
    const found = path.indexOf(piece, at);
    if (found < 0) return false;
    at = found + piece.length;
  }
  return !whole || path.slice(at).endsWith(rest[rest.length - 1]);
};

/** The longest rule that fits decides; with none, it is allowed. */
export const robotsAllow = (rules: readonly Rule[], path: string): boolean => {
  let best: Rule | null = null;
  for (const rule of rules) {
    if (!matches(rule.path, path)) continue;
    if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) best = rule;
  }
  return best?.allow ?? true;
};

const KEEP_MS = 60 * 60 * 1000;
/** A site that takes longer over its few lines of robots.txt is not answering. */
const ANSWER_MS = 5_000;
const MAX_HOSTS = 200;
const known = new Map<string, { at: number; rules: Rule[] | 'closed' }>();

export const __forgetRobotsForTests = (): void => known.clear();

/** Whether the site lets a program fetch this address. No robots.txt means yes; a site that cannot answer means not now. */
export const siteAllowsPrograms = async (address: string, signal?: AbortSignal): Promise<boolean> => {
  const url = new URL(address);
  let entry = known.get(url.origin);
  if (!entry || Date.now() - entry.at > KEEP_MS) {
    let rules: Rule[] | 'closed';
    try {
      const res = await fetchPublicUrl(`${url.origin}/robots.txt`, { headers: { 'User-Agent': LIBRARY_USER_AGENT, Accept: 'text/plain' }, signal: AbortSignal.any([AbortSignal.timeout(ANSWER_MS), ...(signal ? [signal] : [])]) });
      if (res.ok) rules = robotsRules((await readTextCapped(res, 500_000)).text);
      else {
        await res.body?.cancel().catch(() => undefined);
        rules = res.status >= 500 || res.status === 429 ? 'closed' : [];
      }
    } catch {
      return false;
    }
    if (known.size >= MAX_HOSTS) known.delete(known.keys().next().value as string);
    entry = { at: Date.now(), rules };
    known.set(url.origin, entry);
  }
  return entry.rules !== 'closed' && robotsAllow(entry.rules, url.pathname + url.search);
};
