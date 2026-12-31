// Official pages with the details already filled in, for the last step that belongs to another site.
//
// Pure builders over an allowlist: every part is checked and encoded here, so neither a model nor a page can put its own
// address on a card. A page that opens this way is finished by the person; nothing was created by the app.
//
// Formats: codespaces.new/OWNER/REPO (with /tree/BRANCH, ?quickstart=1) is documented by GitHub under "Facilitating quick
// creation and resumption of codespaces"; github.com/new takes name, description, visibility and owner. Yahoo Finance
// quote pages are addressed by the market symbol, and Nasdaq's by the ticker. Add a page only once its format is read from its owner's own help.

export interface OfficialLink {
  url: string;
  host: string;
  label: string;
  /** What the person still does there. */
  hint: string;
}

/** The only hosts a prefilled link may open. Subdomains are listed one by one. */
export const OFFICIAL_LINK_HOSTS: readonly string[] = Object.freeze([
  'codespaces.new',
  'github.com',
  'finance.yahoo.com',
  'www.nasdaq.com',
  'www.google.com',
  'mail.google.com',
  'www.youtube.com'
]);

/** A link the card may open: https, an allowlisted host, no name or password in it, the default port. */
export const isOfficialLink = (url: unknown): url is string => {
  if (typeof url !== 'string' || url.length > 2_000) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && OFFICIAL_LINK_HOSTS.includes(u.hostname);
  } catch {
    return false;
  }
};

/** GitHub's own rule for an account name: letters, digits and single hyphens inside, 39 at most. */
const GITHUB_OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const GITHUB_REPO = /^[A-Za-z0-9._-]{1,100}$/;

export interface RepoRef {
  owner: string;
  repo: string;
}

const repoRef = (owner: string, repo: string): RepoRef | null => {
  const name = repo.replace(/\.git$/i, '');
  return GITHUB_OWNER.test(owner) && GITHUB_REPO.test(name) && name !== '.' && name !== '..' ? { owner, repo: name } : null;
};

/** GitHub pages whose first part is not an account. */
const NOT_AN_OWNER = new Set(['features', 'topics', 'settings', 'orgs', 'sponsors', 'marketplace', 'search', 'login', 'about', 'pricing', 'new', 'apps']);

/**
 * The repository a person wrote: a GitHub address, or owner/name next to the word repo, repository, github or codespace.
 * Null when the words hold none, or more than one: it is asked for then, never guessed.
 */
export const repoIn = (text: string): RepoRef | null => {
  const found = new Map<string, RepoRef>();
  const add = (owner: string, repo: string) => {
    const ref = NOT_AN_OWNER.has(owner.toLowerCase()) ? null : repoRef(owner, repo.replace(/[.,;:!?)]+$/, ''));
    if (ref) found.set(`${ref.owner}/${ref.repo}`.toLowerCase(), ref);
  };
  for (const m of (text || '').matchAll(/\bgithub\.com[/:]([\w-]+)\/([\w.-]+)/gi)) add(m[1], m[2]);
  if (!found.size && /\b(?:repo(?:sitory)?|github|codespaces?)\b/i.test(text || '')) {
    for (const m of (text || '').matchAll(/(?:^|[\s"'`(])([A-Za-z0-9-]{1,39})\/([\w.-]{1,100})(?=$|[\s"'`),;:!?.])/g)) {
      // "his/her", "and/or" and "CI/CD" are not repositories: an owner/name pair has a digit, a dash, a dot or is spelled small.
      if (/^(?:and|or|his|her|he|she|yes|no|ci|cd|input|output|read|write|client|server|frontend|backend|i|a|n)$/i.test(m[1])) continue;
      add(m[1], m[2]);
    }
  }
  return found.size === 1 ? [...found.values()][0] : null;
};

/** Open (or resume) a codespace for a repository. */
export const codespaceLink = (ref: RepoRef, opts: { branch?: string; resume?: boolean } = {}): OfficialLink | null => {
  const ok = repoRef(ref.owner, ref.repo);
  if (!ok) return null;
  const branch = (opts.branch || '').trim();
  // Git's own limits on a branch name, narrowed to what can stand in an address.
  if (branch && (!/^[\w./-]{1,200}$/.test(branch) || /(?:^|\/)\.|\.\.|\/\/|^\/|\/$|\.lock$/.test(branch))) return null;
  const path = `${ok.owner}/${ok.repo}${branch ? `/tree/${branch.split('/').map(encodeURIComponent).join('/')}` : ''}`;
  return {
    url: `https://codespaces.new/${path}${opts.resume ? '?quickstart=1' : ''}`,
    host: 'codespaces.new',
    label: `Open a codespace for ${ok.owner}/${ok.repo}`,
    hint: 'Opens GitHub. You start it there.'
  };
};

/** The "New repository" page with its fields filled in. */
export const newRepoLink = (p: { name?: string; description?: string; visibility?: string } = {}): OfficialLink => {
  const q = new URLSearchParams();
  const name = (p.name || '').trim().replace(/\s+/g, '-');
  if (GITHUB_REPO.test(name) && name !== '.' && name !== '..') q.set('name', name);
  const about = (p.description || '').replace(/\s+/g, ' ').trim().slice(0, 350);
  if (about) q.set('description', about);
  if (p.visibility === 'private' || p.visibility === 'public') q.set('visibility', p.visibility);
  const query = q.toString();
  return {
    url: `https://github.com/new${query ? `?${query}` : ''}`,
    host: 'github.com',
    label: 'Open GitHub to create it',
    hint: 'Opens the new repository page. You create it there.'
  };
};

/** A market symbol as exchanges write them: NVDA, BRK-B, ^GSPC, GC=F, 7203.T. */
const SYMBOL = /^[A-Z0-9^][A-Z0-9.^=-]{0,14}$/;

/** The public quote page of a symbol. `symbol` is the resolved one (^GSPC, GC=F), not what the person typed. */
export const quotePageLink = (symbol: string): OfficialLink | null => {
  const s = (symbol || '').trim().toUpperCase();
  if (!SYMBOL.test(s)) return null;
  return {
    url: `https://finance.yahoo.com/quote/${encodeURIComponent(s)}`,
    host: 'finance.yahoo.com',
    label: 'Open the quote page',
    hint: 'Opens Yahoo Finance.'
  };
};

/**
 * The exchange's own page for a US-listed company or fund: Nasdaq publishes one for every US listing, NYSE ones included
 * (nasdaq.com/market-activity/stocks/ibm). Null for anything else: an index, a contract, a coin or a foreign listing.
 */
export const exchangePageLink = (symbol: string): OfficialLink | null => {
  const s = (symbol || '').trim().toLowerCase();
  if (!/^[a-z]{1,5}$/.test(s)) return null;
  return {
    url: `https://www.nasdaq.com/market-activity/stocks/${s}`,
    host: 'www.nasdaq.com',
    label: 'Open the exchange page',
    hint: 'Opens Nasdaq.'
  };
};

/** A Google Maps search for what the person asked for. */
export const mapsSearchLink = (query: string): OfficialLink | null => {
  const q = (query || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!q) return null;
  return {
    url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`,
    host: 'www.google.com',
    label: 'Open it in Google Maps',
    hint: 'Opens Google Maps.'
  };
};
