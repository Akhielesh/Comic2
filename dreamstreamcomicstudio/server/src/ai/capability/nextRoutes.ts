// The real next steps when something could not be done the first way. Every route is built here from a checked tool
// name, an official address or the person's own words: a model never supplies one, so a card cannot point anywhere we
// did not choose. A route is a way to get the answer, never an answer.

import { REFRESHABLE_TOOLS, type NextRoute, type NextRoutesArtifact } from '../../../../apiTypes.js';
import { isOfficialLink, codespaceLink, mapsSearchLink, newRepoLink, quotePageLink, repoIn, type OfficialLink } from '../../../../shared/officialLinks.js';
import { suggestedImageRatio, IMAGE_PROMPT_LIMIT } from '../../../../shared/standaloneImage.js';
import { resolveMarketSymbol } from '../tools/stocks.js';
import type { ToolExecResult, ToolFailure } from '../tools/types.js';
import { ACCOUNTS, officialPageAsked, tickersIn, type AccountId } from './intents.js';
import { abilityOfTool, isAccountAbility, type AbilityId, type CapabilityState } from './abilities.js';

export const MAX_ROUTES = 4;
const ASK_LIMIT = 2_000;

export interface NextStep {
  title: string;
  reason?: string;
  routes: NextRoute[];
  /** Send the person's question again once an account is linked. */
  asksAgain?: boolean;
}

const refreshable = (tool: string): boolean => (REFRESHABLE_TOOLS as readonly string[]).includes(tool);
const link = (l: OfficialLink | null): NextRoute[] =>
  l && isOfficialLink(l.url) ? [{ kind: 'open_link', label: l.label, hint: l.hint, url: l.url, host: l.host }] : [];
const oneLine = (text: string, max: number): string => text.replace(/\s+/g, ' ').trim().slice(0, max).trim();
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

const retry = (tool: string, args: Record<string, unknown>): NextRoute[] =>
  refreshable(tool) ? [{ kind: 'retry_tool', label: 'Try again now', hint: 'Reads the same source again, here.', tool, args }] : [];
const watch = (tool: string, args: Record<string, unknown>, hint: string): NextRoute[] =>
  refreshable(tool) ? [{ kind: 'monitor', label: 'Keep a live card here', hint, tool, args }] : [];
const send = (label: string, text: string, hint?: string): NextRoute => ({ kind: 'send', label, text, ...(hint ? { hint } : {}) });

export const connectRoute = (id: AccountId, again = false): NextRoute => ({
  kind: 'connect',
  connectorId: id,
  label: `${again ? 'Reconnect' : 'Connect'} ${ACCOUNTS[id].name}`,
  hint: 'Google asks you to confirm.',
  ...(again ? { again: true } : {})
});

/**
 * The accounts to link before the question can be answered. `reads` false: the model of this turn may not read them
 * either way, so the question is not sent again by itself.
 */
export const connectStep = (accounts: readonly AccountId[], { again = false, reads = true }: { again?: boolean; reads?: boolean } = {}): NextStep | null => {
  const ids = Array.from(new Set(accounts)).slice(0, MAX_ROUTES);
  if (!ids.length) return null;
  const names = ids.map((id) => ACCOUNTS[id].name).join(' and ');
  return {
    title: again ? `Reconnect ${names}` : `Connect ${names}`,
    reason: again
      ? `Access to ${ids.map((id) => ACCOUNTS[id].holds).join(' and ')} has run out. Nothing was read.`
      : `Answering this means reading ${ids.map((id) => ACCOUNTS[id].holds).join(' and ')}, which is not linked yet. ${reads ? 'Nothing was read.' : 'The model used here does not read linked accounts, so pick another one too.'}`,
    routes: ids.map((id) => connectRoute(id, again)),
    asksAgain: reads
  };
};

/** A picture that is drawn only when the person taps, with the price said first. */
export const pictureStep = (prompt: string, aspect?: string): NextStep => {
  const brief = oneLine(prompt, IMAGE_PROMPT_LIMIT);
  const ratio = aspect || suggestedImageRatio(brief);
  return {
    title: 'Draw this picture',
    routes: [{ kind: 'draw_picture', label: 'Draw it', prompt: brief, ...(ratio ? { aspect: ratio } : {}) }]
  };
};

/** No way to draw here yet: the one thing that opens it. */
export const pictureKeyStep = (): NextStep => ({
  title: 'Add an image key to draw pictures here',
  reason: 'New pictures use your own image account.',
  routes: [{ kind: 'open_settings', tab: 'general', label: 'Open settings', hint: 'Add a key under API keys.' }]
});

/** The page on GitHub that finishes what was asked, or the one question it needs first. */
export const officialStep = (text: string, args: { page?: string; owner?: string; repo?: string; branch?: string; name?: string; description?: string; visibility?: string } = {}): NextStep | null => {
  const page = args.page === 'codespace' || args.page === 'new_repo' ? args.page : officialPageAsked(text);
  if (page === 'codespace') {
    // Only a repository the person wrote: one found by a search is somebody's, not necessarily theirs.
    const typed = repoIn(text);
    const named = str(args.owner) && str(args.repo) ? { owner: str(args.owner), repo: str(args.repo) } : null;
    const written = named && text.toLowerCase().includes(`${named.owner}/${named.repo}`.toLowerCase()) ? named : typed;
    const opened = written ? link(codespaceLink(written, { branch: str(args.branch) || undefined })) : [];
    if (opened.length) return { title: 'Open the codespace on GitHub', reason: 'GitHub starts codespaces on its own page, signed in as you.', routes: opened };
    return {
      title: 'Which repository?',
      reason: 'A codespace opens for one repository, written as owner/name.',
      routes: [{ kind: 'compose', label: 'Name the repository', text: 'Open a codespace for ' }, ...link(newRepoLink())]
    };
  }
  if (page === 'new_repo') {
    return {
      title: 'Create the repository on GitHub',
      reason: 'GitHub creates repositories on its own page, signed in as you.',
      routes: link(newRepoLink({ name: args.name, description: args.description, visibility: args.visibility }))
    };
  }
  return null;
};

const marketSymbols = (args: Record<string, unknown>): string[] => {
  const many = args.symbols ?? args.holdings;
  const list = Array.isArray(many) ? many.map((s) => (typeof s === 'string' ? s : str((s as { symbol?: unknown } | null)?.symbol))) : [str(args.symbol) || str(args.coin)];
  return list.map((s) => s.trim()).filter(Boolean).slice(0, 8);
};

/**
 * What to offer after a tool did not get its answer. Null when nothing real is left to offer, and for a call that was
 * simply made wrong (the model fixes that itself in the next round).
 */
export const routesForFailure = (tool: string, args: Record<string, unknown>, failure: ToolFailure): NextStep | null => {
  const ability = abilityOfTool(tool);
  if (failure === 'input') return null;
  if (failure === 'not_connected') return ability && isAccountAbility(ability.id) ? connectStep([ability.id]) : null;
  if (failure === 'not_configured') return null;
  const empty = failure === 'empty';
  const again = empty ? [] : retry(tool, args);
  switch (ability?.id) {
    case 'markets': {
      const symbols = marketSymbols(args);
      const name = symbols.join(', ');
      return {
        title: name ? `Get the live price for ${oneLine(name, 60)}` : 'Get the live price',
        reason: empty ? 'The market data source has nothing under that name.' : 'The market data source did not answer just now.',
        routes: [
          ...again,
          ...(symbols.length === 1 && tool === 'get_stock' ? link(quotePageLink(resolveMarketSymbol(symbols[0]))) : []),
          ...(empty ? [] : watch(tool, args, 'It fills in when the source answers, and reads again when you come back.')),
          ...(name ? [send('Look at the news instead', `What is the latest news on ${oneLine(name, 80)}?`)] : [])
        ]
      };
    }
    case 'weather': {
      const where = str(args.location) || str(args.city) || str(args.place);
      return {
        title: where ? `Get the weather for ${oneLine(where, 60)}` : 'Get the weather',
        reason: empty ? 'That place was not found.' : 'The weather service did not answer just now.',
        routes: [
          ...again,
          ...(empty ? [{ kind: 'compose' as const, label: 'Name the place another way', text: "What's the weather in " }] : []),
          ...(empty ? [] : watch(tool, args, 'It fills in when the service answers, and reads again when you come back.')),
          ...(where ? [send('Search the web for it', `Search the web for today's weather forecast in ${oneLine(where, 80)}`)] : [])
        ]
      };
    }
    case 'places': {
      const what = [str(args.query), str(args.near) && `near ${str(args.near)}`].filter(Boolean).join(' ') || (Array.isArray(args.places) ? args.places.filter((p) => typeof p === 'string').slice(0, 1).join('') : '') || str(args.to) || str(args.destination);
      const routes = [...again, ...link(mapsSearchLink(what)), ...(what ? [send('Search the web for it', `Search the web for ${oneLine(what, 120)}`)] : [])];
      return routes.length
        ? { title: what ? `Find ${oneLine(what, 60)}` : 'Find it on a map', reason: empty ? 'The place search has nothing for that.' : 'The place search did not answer just now.', routes }
        : null;
    }
    case 'news': {
      const about = str(args.query) || str(args.topic);
      return {
        title: about ? `Get the news on ${oneLine(about, 60)}` : 'Get the news',
        reason: empty ? 'No headlines matched.' : 'The news source did not answer just now.',
        routes: [...again, ...(about ? [send('Search the web for it', `Search the web for the latest on ${oneLine(about, 120)}`)] : [])]
      };
    }
    case 'video': {
      const about = str(args.query);
      if (tool === 'check_video' || !about) return null;
      return {
        title: `Find videos on ${oneLine(about, 60)}`,
        reason: empty ? 'No videos matched.' : 'The video search did not answer just now.',
        routes: [
          ...again,
          ...link({
            url: `https://www.youtube.com/results?search_query=${encodeURIComponent(oneLine(about, 200))}`,
            host: 'www.youtube.com',
            label: 'Search on YouTube',
            hint: 'Opens YouTube.'
          })
        ]
      };
    }
    case 'currency':
      return again.length && !empty ? { title: 'Get the exchange rate', reason: 'The rate source did not answer just now.', routes: again } : null;
    default:
      return again.length && !empty ? { title: 'Try that again', reason: 'The source did not answer just now.', routes: again } : null;
  }
};

/** The next step for a result that did not come through: the tool's own when it gave one, else the usual one. */
export const stepForResult = (tool: string, args: Record<string, unknown>, out: Pick<ToolExecResult, 'failure' | 'routes' | 'nextStep'>): NextStep | null => {
  if (!out.failure) return null;
  if (out.nextStep) return out.nextStep;
  const usual = routesForFailure(tool, args, out.failure);
  if (!out.routes?.length) return usual;
  const pick = out.routes.length > 1 && out.routes.every((r) => r.kind === 'send');
  return pick ? { title: 'Which one do you mean?', routes: out.routes } : { title: usual?.title ?? 'Next steps', ...(usual?.reason ? { reason: usual.reason } : {}), routes: out.routes };
};

/**
 * The real ways to get something done that an answer said could not be. `asked` is the person's own words. Where the
 * right way is a model using the tool, which only another message can start, it offers exactly that message. Null when
 * there is none, and for a new picture: no model stands between a draw button and the picture, and the answer may have
 * been a refusal, so only the model offers that one (offer_picture).
 */
export const routesForAbility = (id: AbilityId, asked: string, state: CapabilityState): NextStep | null => {
  const ask = oneLine(asked.split('\n')[0] || '', 300);
  if (isAccountAbility(id)) return state.connectable.includes(id) ? connectStep([id], { reads: state.readsAccounts }) : null;
  if (id === 'picture') return null;
  if (id === 'official') return officialStep(asked);
  if (id === 'markets') {
    const [symbol] = tickersIn(asked);
    if (symbol) {
      const args = { symbol };
      return {
        title: `Get the live price for ${symbol}`,
        reason: 'It was not looked up in this answer.',
        routes: [
          { kind: 'retry_tool', label: 'Get it now', hint: 'Reads the market data source, here.', tool: 'get_stock', args },
          ...watch('get_stock', args, 'It reads again whenever you come back to it.'),
          ...link(quotePageLink(resolveMarketSymbol(symbol)))
        ]
      };
    }
  }
  return ask ? { title: 'This can be done here', reason: 'The answer above did not use the tool for it.', routes: [send('Ask again and use the tool', `${ask}\n\n${USE_THE_TOOL[id] ?? USE_THE_TOOL.web}`)] } : null;
};

const USE_THE_TOOL: Partial<Record<AbilityId, string>> & { web: string } = {
  web: 'Search the web for this and show me the sources.',
  show: 'Find pictures of it and show them here.',
  video: 'Find the video and show it here.',
  markets: 'Get the live price.',
  weather: 'Get the live forecast.',
  news: 'Get the latest headlines.',
  flights: 'Search the flights.',
  places: 'Find it on the map.',
  currency: 'Use the live exchange rate.',
  remind: 'Prepare it as a calendar event I can confirm.',
  watch: 'Make a live card I can come back to.',
  chart: 'Draw it as a chart here.',
  files: 'Make the file and give me the download.',
  code: 'Run it with Python and show me the output.'
};

/** A ChatArtifact whose data is known. */
export interface NextRoutesCard {
  type: 'next_routes';
  data: NextRoutesArtifact;
}

const routeKey = (r: NextRoute): string => {
  const { label: _label, hint: _hint, ...what } = r;
  return JSON.stringify(what);
};

/** One card from everything this turn could not finish: best first, no doubles, four routes at most. */
export const nextRoutesCard = (steps: readonly NextStep[], ask?: string): NextRoutesCard | null => {
  const seen = new Set<string>();
  const routes: NextRoute[] = [];
  // Every step gets its best route before any gets its second.
  for (let depth = 0; routes.length < MAX_ROUTES && steps.some((s) => s.routes.length > depth); depth += 1) {
    for (const step of steps) {
      const route = step.routes[depth];
      if (!route || routes.length >= MAX_ROUTES) continue;
      if (route.kind === 'open_link' && !isOfficialLink(route.url)) continue;
      const key = routeKey(route);
      if (seen.has(key)) continue;
      seen.add(key);
      routes.push(route);
    }
  }
  if (!routes.length) return null;
  const single = steps.length === 1 ? steps[0] : null;
  const again = steps.some((s) => s.asksAgain) && routes.some((r) => r.kind === 'connect') ? (ask || '').trim().slice(0, ASK_LIMIT) : '';
  const data: NextRoutesArtifact = {
    title: single?.title ?? 'Next steps',
    ...(single?.reason ? { reason: single.reason } : steps.length > 1 ? { reason: 'Some of this did not come through the first time.' } : {}),
    ...(again ? { ask: again } : {}),
    routes
  };
  return { type: 'next_routes', data };
};

/**
 * A button as the model hears of it. This line stands outside the marks around what a tool returned, so nothing an outside
 * source wrote may be in it. A question to send can be a name from one (a coin, a title), so only its kind is said; the
 * name itself is in the result, inside the marks.
 */
const buttonWords = (r: NextRoute): string =>
  r.kind === 'send' ? 'a question to send with one tap, on what the result says' : oneLine(r.label.replace(/[^\p{L}\p{M}\p{N} .,'&()+\-/]/gu, ' '), 40);

/** What the model reads beside a failed result, so its words match the card the person gets. */
export const nextRouteLine = (step: NextStep): string =>
  `NEXT STEP FOR THE PERSON: a card under your answer offers: ${Array.from(new Set(step.routes.slice(0, MAX_ROUTES).map(buttonWords))).join('; ')}. Say in one line what did not come through, point to the card, and answer the rest from another tool if one fits. Do not call it impossible and do not make up a value.`;

