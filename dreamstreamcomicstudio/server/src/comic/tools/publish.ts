// Director tool group "publish" (contract §12.1/§12.2; sharing.md §9). Owner: P1-PUBLISH.
//
//   publish_comic · get_share_link · unpublish_comic · update_publication      all FREE
//
// These tools NEVER act. Each posts a `publish` (or `share`) card into the director's message
// and returns an honest sentence; the user's tap on the card sends the StudioAction that does
// the work (actions/publish.ts). So the director can never publish, re-link or unpublish a
// comic on its own, and it can never claim it did (prompt rule below).
// Phase gate: at least one page drawn, or a publication exists.

import { newId, type Card, type ComicDoc } from '../../../../shared/comic/doc.js';
import { editionReadiness } from '../../../../shared/comic/i18n.js';
import { sameLanguage } from '../../../../shared/comic/languages.js';
import { languageName } from '../../../../shared/appLanguage.js';
import { buildShareUrl, type PublishRequest } from '../../../../shared/comic/publication.js';
import { COMICS_ORIGIN } from '../../../../services/productHost.js';
import { defineTool, toolArgError, type DirectorTool, type ToolGroup } from '../extensions.js';
import { getReadiness } from '../publication/publication.js';
import { drawnPages } from '../publication/snapshot.js';
import { safetyDeps } from '../safety/deps.js';
import type { DirectorTurn } from '../tools.js';
import type { StudioContext } from '../types.js';
import { youngCreatorOf } from '../../../../shared/comic/capabilities.js';
import { youngPersonIn } from '../../../../shared/comic/voiceDoc.js';
import { MASTHEAD_PRESET_IDS, isMastheadPreset, mastheadPreset } from '../../../../shared/comic/lettering/masthead.js';
import { CARD_TEMPLATES, CARD_TEMPLATE_LABEL, CARD_TONES, HEX6, RELEASE_LIMITS, cleanLine, type CardTemplate, type CardTone } from '../../../../shared/comic/release/card.js';
import { COPY_PROBLEM_WORDS, copyCheck, copyFactsOf, passingCopy, type CopyFacts } from '../../../../shared/comic/release/copyCheck.js';
import { quotePick } from '../../../../shared/comic/release/quotePick.js';
import { cardTemplateReady } from '../../../../shared/comic/release/cardInput.js';
import { releaseLookOf, releaseLookOps, releaseLookWords, sameReleaseLook, type ReleaseLook } from '../../../../shared/comic/release/look.js';
import { titleIdeas } from '../../../../shared/comic/finish.js';
import { commitGuarded } from './lettering.js';
import { isSetDoc, nextIssueCardLabel, seriesOf } from '../../../../shared/comic/release/set.js';
import { makeCollectionTool } from '../sets/collectionTool.js';
import { isUnreleased, resolveReleaseAsk, safeZone, spokenWhen } from '../../../../shared/comic/release/schedule.js';
import { turnTimeZone } from '../history/hooks.js';

const LANG_RE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,2}$/;
const langName = (l: string) => languageName(l);

const isLive = (doc: ComicDoc) => !!doc.publication && doc.publication.status === 'live' && !!doc.publication.slug;

/**
 * The LIVE moderation hold on this comic, read the way the Share sheet's publish reads it
 * (publishWithOutcome → projects.is_forced_private). The doc mirror keeps saying 'suspended' after a
 * moderator lifts a hold — the row stays suspended until the owner republishes — so the mirror alone
 * can never decide. null = couldn't tell (lookup failed, no row, or not this user's comic): the
 * caller refuses honestly rather than guess either way.
 */
async function liveHold(ctx: StudioContext): Promise<boolean | null> {
  try {
    const info = await safetyDeps().store.projectInfo(ctx.projectId);
    if (!info || info.ownerUserId !== ctx.userId) return null;
    return info.isForcedPrivate;
  } catch {
    return null;
  }
}

const PAUSED_MESSAGE = 'This comic is paused by moderation, so it cannot be published right now. Tell the user plainly; do not retry.';
const UNKNOWN_HOLD_MESSAGE =
  "Couldn't check whether the moderation pause on this comic has been lifted, so it can't be published from here right now. Tell the user plainly; they can try again in a moment or from the Share sheet.";

/** "Release look: Poster card · Storybook title" (PUB-1), only when the comic has one. */
export const releaseSummaryLine = (doc: ComicDoc): string[] => {
  const words = releaseLookWords(releaseLookOf(doc));
  return words ? [`Release look: ${words}. Change it with design_release (free).`] : [];
};

/** "Published: unlisted · /c/Ab3…" for the DOC SUMMARY (never the full slug in the prompt). */
export function publicationSummary(doc: ComicDoc): string[] {
  const m = doc.publication;
  if (!m) return ['Published: no (private). Offer publish_comic (unlisted) when every planned page is drawn.'];
  if (m.status === 'suspended') {
    return [
      'Published: paused by moderation — readers see "This link isn\'t active". Only if the user asks to publish again, call publish_comic: it checks whether the pause was lifted (a fresh publish that brings the same link back) and refuses otherwise.'
    ];
  }
  const langs = m.languages.map(langName).join(', ');
  const lines = [`Published: ${m.visibility} · /c/${(m.slug || '').slice(0, 3)}… · ${langs}. Later edits stay private until the user taps "Update" (publish_comic offers it).`];
  // PUB-5: a scheduled release (until then the link shows a Coming soon page).
  if (isUnreleased(m.releaseAt, Date.now())) {
    // In the zone the schedule was set in (the person's own); a mirror from before the zone was kept says UTC.
    lines.push(`Scheduled: comes out ${spokenWhen(m.releaseAt!, safeZone(m.releaseTz ?? 'UTC'))}; until then the link shows a Coming soon page. A new time: publish_comic with release_at; release now: publish_comic with release_at "now".`);
  }
  return lines;
}

/**
 * The publishing rules the director reads. For a young creator (an under-13 account, or a young age said in this comic)
 * the Library is never suggested (owner decision #4): the link stays unlisted unless they ask for the Library themselves.
 */
export const publishPromptRules = (young = false, scheduling = false): string =>
  [
    'PUBLISHING (tools publish_comic, get_share_link, unpublish_comic, update_publication — all free):',
    '- These tools only SHOW a card; the user taps it to publish. Never say a comic is published, shared, re-linked or unpublished until a `publication` change or a notice confirms it.',
    young
      ? '- Suggest publishing when every planned page is drawn and fresh, always UNLISTED (anyone with the link). Never suggest or mention the Library; use public only if the user asks for the Library themselves.'
      : '- Suggest publishing when every planned page is drawn and fresh. Default to UNLISTED (anyone with the link); mention that Library + link (public) also lists it in the Library.',
    '- When the user asks for "a link", call get_share_link. If the comic is not published yet, propose publish_comic with unlisted.',
    '- Share links are read-only: readers can read and (unless turned off) download, never edit.',
    '- RELEASE (design_release, propose_release_copy — free): offer ONE next step that fits this book (a title look, a kicker, a badge, or a link-card design), never a menu. A plain ask ("make the title gold", "use the quote card") is applied at once with design_release; the card it shows has Undo. Never ask a question to publish or design: no ask_user, no option chips.',
    young
      ? '- COPY: words on a cover or a card name a character, a place or a moment from THIS book; short, plain words; no sales words, no links, @names or prices; nothing from the last part of the story. Call propose_release_copy first; design_release refuses a line that breaks these rules.'
      : '- COPY: words on a cover or a card name a character, a place or a moment from THIS book; no hype or sales words ("epic", "must-read"); no links, @names or prices; no spoilers from the last 40% of the story. Call propose_release_copy for the facts and offer at most 3 lines; design_release refuses a line that breaks these rules.',
    '- SERIES (start_next_issue, add_to_series — free cards): "make a part 2", "what happens next?" once the book is done → start_next_issue (one card, no question). You never start an issue yourself; the person taps.',
    '- COLLECTIONS (make_collection — a free card): "make a magazine of my three dragon comics", "a book of all my stories", "a shelf for grandma" → make_collection {query, kind} (one card, no question; kind family for a family shelf). You never make it yourself; the person taps.',
    ...(scheduling
      ? [
          '- SCHEDULE (publish_comic release_at — free): "send it to grandma Sunday morning", "publish it Friday as issue 2" → ONE publish_comic card with release_at ("sunday morning", "friday 18:00", "tomorrow 6pm", "2026-12-14 09:00"; the person\'s own time zone; a day alone is 9 am) and the visibility they mean (family and grandma: unlisted). No question. Say the day and time back in one line, the way the tool result words it ("It comes out Sunday 14 December at 9:00 am."). Until then the link shows a Coming soon page with the cover and the date.'
        ]
      : [])
  ].join('\n');

const str = (v: unknown, max = 40): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const bool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined);
const int = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) ? v : undefined);

/** The doc's own key for a language code ("HI", "hi-IN" → "hi"): the original, else the edition it names; undefined when the doc has neither. */
function docLanguageKey(doc: ComicDoc, lang: string): string | undefined {
  const source = doc.format?.language || 'en';
  if (sameLanguage(lang, source)) return source;
  return Object.keys(doc.i18n?.editions || {}).find((e) => sameLanguage(e, lang));
}

/** The languages the model named, each as the doc's own key (readiness and the server look editions up by key). */
function readLanguages(doc: ComicDoc, raw: unknown): string[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || !raw.length) throw toolArgError('languages must be a non-empty list of language codes like ["en","hi"].');
  const out: string[] = [];
  for (const l of raw) {
    if (typeof l !== 'string' || !LANG_RE.test(l)) throw toolArgError(`"${String(l).slice(0, 20)}" is not a language code.`);
    if (!out.some((x) => sameLanguage(x, l))) out.push(l);
  }
  if (out.length > MAX_CARD_LANGUAGES) throw toolArgError(`At most ${MAX_CARD_LANGUAGES} languages.`);
  const unknown = out.filter((l) => !docLanguageKey(doc, l));
  if (unknown.length) {
    const source = doc.format.language;
    const editions = Object.keys(doc.i18n?.editions || {});
    throw toolArgError(`No ${unknown.map(langName).join(', ')} edition exists yet. Editions: ${[source, ...editions].map(langName).join(', ')}.`);
  }
  return [...new Set(out.map((l) => docLanguageKey(doc, l)!))];
}

type PublishCardData = Extract<Card, { type: 'publish' }>;

const publishCard = (mode: PublishCardData['mode'], request?: PublishRequest): PublishCardData => ({
  type: 'publish',
  id: newId('card'),
  mode,
  ...(request ? { request } : {}),
  status: 'pending'
});

/** The most languages one publication carries, the original included (the server's MAX_LANGUAGES, publication.ts; publish.test.ts ties the two). */
export const MAX_CARD_LANGUAGES = 12;

/** Why a card left an edition out: the edition's first blocking readiness issue, or the per-link cap. */
export type LeftOutWhy = 'missing' | 'stale' | 'unreviewed' | 'major_issue' | 'in_art_pages' | 'cap';
export interface LeftOutEdition {
  lang: string;
  why: LeftOutWhy;
}

/** [one language, several languages] — what is still missing, in words a creator reads. */
const WHY_WORDS: Record<Exclude<LeftOutWhy, 'cap'>, [string, string]> = {
  missing: ["isn't fully translated yet", "aren't fully translated yet"],
  stale: ['has lines that changed since translating', 'have lines that changed since translating'],
  unreviewed: ["isn't reviewed yet", "aren't reviewed yet"],
  major_issue: ['has lines the review flagged', 'have lines the review flagged'],
  in_art_pages: ['needs overlay lettering', 'need overlay lettering']
};

/** "a", "a and b", "a, b and c". */
export const andList = (items: string[]): string => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/**
 * The sentence that names the editions a Publish card left out ("Telugu isn't reviewed yet, so the card leaves it
 * out. Add it from the Share sheet once it's ready."), or '' when it left none out. Free of prices. The Share sheet
 * route holds for every account (Edit languages…); the one-tap "Add to the link" row is staged (EDITION_ON_LINK).
 */
export function leftOutLine(leftOut: readonly LeftOutEdition[]): string {
  const unready = leftOut.filter((x) => x.why !== 'cap');
  const capped = leftOut.filter((x) => x.why === 'cap');
  const out: string[] = [];
  if (unready.length) {
    const groups = new Map<Exclude<LeftOutWhy, 'cap'>, string[]>();
    for (const x of unready) {
      const why = x.why as Exclude<LeftOutWhy, 'cap'>;
      groups.set(why, [...(groups.get(why) || []), langName(x.lang)]);
    }
    const clauses = [...groups].map(([why, names]) => `${andList(names)} ${WHY_WORDS[why][names.length === 1 ? 0 : 1]}`);
    const one = unready.length === 1;
    out.push(`${andList(clauses)}, so the card leaves ${one ? 'it' : 'them'} out. Add ${one ? 'it' : 'them'} from the Share sheet once ${one ? "it's" : "they're"} ready.`);
  }
  if (capped.length) out.push(`One link carries at most ${MAX_CARD_LANGUAGES} languages, so the card leaves out ${andList(capped.map((x) => langName(x.lang)))}.`);
  return out.join(' ');
}

/**
 * The Publish card for this comic, built the same way for the director's publish_comic and the free
 * "publish it" router (intents.ts), so neither ever asks the server to publish a language that is not ready.
 *
 * - No link yet (a first publish): the original plus every edition editionReadiness calls publishable, the
 *   way the Share sheet pre-ticks them; when `languages` names some, only those. At most 12. The rest come
 *   back in `leftOut` (name them with leftOutLine). A request that names editions but not the original
 *   still starts readers in the first ready one it named (the server's rule for such a request).
 * - A link exists (live, or paused): `languages` as given, or none, so a plain Update keeps the link's
 *   languages; an unready one stays a blocker the caller names.
 *
 * `languages` must already be validated (readLanguages); a code spelled differently from the doc's ("HI") is read as
 * the doc's own edition.
 */
export function publishCardFor(doc: ComicDoc, visibility: PublishRequest['visibility'], languages?: string[]): { card: PublishCardData; request: PublishRequest; leftOut: LeftOutEdition[] } {
  const request: PublishRequest = { visibility };
  const leftOut: LeftOutEdition[] = [];
  if (!doc.publication?.slug) {
    const source = doc.format?.language || 'en';
    const named = languages?.length ? languages : null;
    // Each as the doc's own key: editionReadiness looks the edition up by its exact key.
    const candidates = (named ?? Object.keys(doc.i18n?.editions || {})).map((l) => docLanguageKey(doc, l) ?? l).filter((l) => !sameLanguage(l, source));
    const ready: string[] = [];
    for (const lang of candidates) {
      if (ready.includes(lang) || leftOut.some((x) => x.lang === lang)) continue;
      const r = editionReadiness(doc, lang);
      if (!r.publishable) leftOut.push({ lang, why: (r.issues.find((i) => i.blocking)?.code as LeftOutWhy | undefined) || 'missing' });
      else if (ready.length >= MAX_CARD_LANGUAGES - 1) leftOut.push({ lang, why: 'cap' });
      else ready.push(lang);
    }
    if (named || ready.length) request.languages = [source, ...ready];
    if (named && !named.some((l) => sameLanguage(l, source)) && ready.length) request.defaultLang = ready[0];
  } else if (languages) {
    request.languages = languages.map((l) => docLanguageKey(doc, l) ?? l);
  }
  return { card: publishCard(isLive(doc) ? 'update' : 'publish', request), request, leftOut };
}

function tools(ctx: StudioContext, turn: DirectorTurn): DirectorTool[] {
  const doc = () => ctx.session.doc;
  const young = youngCreatorOf(ctx.caps);
  const scheduling = ctx.caps?.releaseScheduling === true;

  const publishComic = defineTool(
    'publish_comic',
    'free',
    'Show the user a Publish card (it does NOT publish — the user taps it). Link only (unlisted) = anyone with the link; Library + link (public) = also listed in the Library. Links are read-only; readers may download unless allow_download is false.',
    {
      type: 'object',
      properties: {
        visibility: { type: 'string', enum: ['unlisted', 'public'] },
        languages: { type: 'array', items: { type: 'string' }, description: 'Editions to publish: finished translations beside the original, which is always published. Omitted on a first publish: every finished edition. A first publish leaves unfinished editions out and the reply names them.' },
        default_language: { type: 'string', description: 'The edition readers start in. Omitted: languages that leave out the original start readers in an edition they name (the live default if named, else the first); otherwise the live default stays, else the original.' },
        start_page: { type: 'integer', minimum: 1 },
        allow_download: { type: 'boolean' },
        // PUB-5: only once scheduling is on (the release column is there).
        ...(scheduling
          ? { release_at: { type: 'string', description: 'When it comes out, in the person\'s own time zone: "sunday morning", "friday 18:00", "tomorrow 6pm", "tonight", "2026-12-14 09:00" (a day alone is 9 am; 5 minutes to 60 days ahead), or "now" to release a scheduled one now. Omit to publish now.' } }
          : {})
      },
      required: ['visibility']
    },
    async (args) => {
      const d = doc();
      const visibility = args.visibility === 'public' ? 'public' : args.visibility === 'unlisted' ? 'unlisted' : null;
      if (!visibility) throw toolArgError('visibility must be "unlisted" or "public".');
      if (d.publication?.status === 'suspended') {
        // Same rule as the Share sheet (publishWithOutcome): the live hold decides, never the mirror alone.
        const held = await liveHold(ctx);
        if (held === null) return UNKNOWN_HOLD_MESSAGE;
        if (held) return PAUSED_MESSAGE;
        // Lifted: the row is still suspended, so this is a fresh publish (same link, fresh copies), not an update.
      }
      const languages = readLanguages(d, args.languages);
      // A first publish asks only for finished editions; the ones it leaves out are named below (PUB-5).
      const { card, request, leftOut } = publishCardFor(d, visibility, languages);
      const def = str(args.default_language, 20);
      if (def) {
        if (!LANG_RE.test(def)) throw toolArgError('default_language must be a language code.');
        // Readers can only start in an edition the card publishes: one it left out, or one it does not carry at all
        // (a slip like "fr"), keeps the card's own start (the first named ready edition, else the server's default).
        // The server always adds the original, so it counts as on the card.
        const onCard = request.languages ? [d.format?.language || 'en', ...request.languages].find((l) => sameLanguage(l, def)) : def;
        if (onCard && !leftOut.some((x) => sameLanguage(x.lang, def))) request.defaultLang = onCard;
      }
      const start = int(args.start_page);
      if (start !== undefined) request.startPage = Math.max(1, Math.min(500, start));
      const allowDownload = bool(args.allow_download);
      if (allowDownload !== undefined) request.allowDownload = allowDownload;
      // PUB-5: "send it to grandma Sunday morning": the day and time, read in the person's own zone.
      const ask = str(args.release_at, 40);
      let releaseWords = '';
      if (ask) {
        if (!scheduling) return 'Scheduling isn’t switched on yet, so no card was shown. Offer to publish it now instead.';
        if (/^now$/i.test(ask)) request.releaseAt = null;
        else if (d.publication?.status === 'live' && !isUnreleased(d.publication.releaseAt, Date.now())) {
          // A comic readers already have never goes back to a Coming soon page (the server refuses it too).
          return 'It’s already out, so it can’t be scheduled: readers already have it. No card was shown. Offer to update it now instead (publish_comic without release_at).';
        } else {
          const zone = safeZone(turnTimeZone(ctx) ?? 'UTC');
          const r = resolveReleaseAsk(ask, Date.now(), zone);
          if ('error' in r) throw toolArgError(r.error);
          request.releaseAt = r.at;
          request.releaseTz = zone;
          releaseWords = `It comes out ${spokenWhen(r.at, zone)}${zone === 'UTC' && !turnTimeZone(ctx) ? ' (UTC: their own time zone was not sent)' : ''}. Until then the link shows a Coming soon page. Say the day and time back in one line.`;
        }
      }

      const readiness = await getReadiness(ctx, d, request);
      if (!readiness.drawnPages) return 'Not ready: no page is drawn yet. Offer to draw the pages first (nothing was shown).';
      const busy = d.pages.filter((p) => p.render.status === 'queued' || p.render.status === 'rendering').map((p) => p.n);
      const blockers: string[] = [];
      if (busy.length) blockers.push(`page ${busy.join(', ')} still drawing`);
      // Only the editions this card would publish can block it (readiness lists every edition the doc holds).
      for (const l of readiness.languages.filter((x) => x.requested !== false && !x.publishable)) blockers.push(`${langName(l.lang)}: ${l.blocking[0] || 'not finished'}`);
      if (readiness.safety.blockedPages.length) blockers.push(`page ${readiness.safety.blockedPages.join(', ')} blocked by the content rules (the card can publish without ${readiness.safety.blockedPages.length === 1 ? 'it' : 'them'})`);
      const mode = card.mode;
      turn.cards.push(card);
      const missing = readiness.missing.filter((m) => m.kind === 'page').map((m) => m.n);
      const parts = [
        `${mode === 'update' ? 'Update' : 'Publish'} card shown: ${visibility}`,
        request.languages && request.languages.length > 1 ? `in ${request.languages.map(langName).join(' + ')}` : '',
        `${readiness.drawnPages}/${readiness.plannedPages} pages drawn`,
        missing.length ? `pages ${missing.join(', ')} not drawn (they would be left out)` : '',
        `safety: ${readiness.safety.status === 'cleared' ? 'cleared' : readiness.safety.status === 'blocked' ? 'some pages blocked' : 'will be checked when they tap Publish'}`
      ].filter(Boolean);
      const left = leftOutLine(leftOut);
      return `${parts.join(', ')}.${left ? ` ${left}` : ''}${releaseWords ? ` ${releaseWords}` : ''}${blockers.length ? ` Heads-up: ${blockers.join('; ')}.` : ''} Waiting for the user to confirm — it is NOT published yet.`;
    }
  );

  const getShareLink = defineTool(
    'get_share_link',
    'free',
    'Get the read-only share link of the published comic (optionally opening at a language or page) and show the Share card.',
    { type: 'object', properties: { language: { type: 'string' }, page: { type: 'integer', minimum: 1 } } },
    async (args) => {
      const d = doc();
      const m = d.publication;
      if (!m || !m.slug) return 'Not published yet — offer publish_comic with visibility "unlisted".';
      if (m.status === 'suspended') return 'The link is paused by moderation; readers currently see "This link isn\'t active". Do not share it.';
      const lang = str(args.language, 20);
      if (lang && !m.languages.some((l) => sameLanguage(l, lang))) {
        return `The ${langName(lang)} edition isn't published. Published: ${m.languages.map(langName).join(', ')}.${editionReadiness(d, lang).publishable ? ' It is ready — offer update_publication via publish_comic with that language.' : ''}`;
      }
      const page = int(args.page);
      const url = buildShareUrl(COMICS_ORIGIN, m.slug, { ...(lang ? { lang } : {}), ...(page ? { page } : {}) });
      turn.cards.push({ type: 'share', id: newId('card') });
      const ago = Math.max(0, Math.round((Date.now() - m.publishedAt) / 3_600_000));
      return `Link: ${url} (${m.visibility}, published ${ago < 1 ? 'under an hour' : `${ago} h`} ago). Share card shown. Give the user this exact link.`;
    }
  );

  const unpublishComic = defineTool(
    'unpublish_comic',
    'free',
    'Show an Unpublish card (it does NOT unpublish — the user must confirm). Unpublishing turns the link off for everyone; publishing again creates a NEW link.',
    { type: 'object', properties: {} },
    async () => {
      const d = doc();
      if (!d.publication) return 'The comic is not published, so there is nothing to unpublish.';
      turn.cards.push(publishCard('unpublish'));
      return 'Unpublish card shown. The link keeps working until the user confirms.';
    }
  );

  const updatePublicationTool = defineTool(
    'update_publication',
    'free',
    'Show a card that changes publication settings (visibility, default language, start page, downloads, embedding, showing the username) or gets a NEW link (regenerate_link: the old link stops working). Nothing changes until the user taps.',
    {
      type: 'object',
      properties: {
        visibility: { type: 'string', enum: ['unlisted', 'public'] },
        default_language: { type: 'string' },
        start_page: { type: 'integer', minimum: 1 },
        allow_download: { type: 'boolean' },
        allow_embed: { type: 'boolean', description: 'Whether websites may show the comic in a frame.' },
        // A young creator's byline is always off (the publish route forces it too): the setting is not theirs to offer.
        ...(young ? {} : { show_creator: { type: 'boolean', description: 'Whether readers see the public username (false keeps the author anonymous).' } }),
        regenerate_link: { type: 'boolean' }
      }
    },
    async (args) => {
      const d = doc();
      const m = d.publication;
      if (!m || m.status !== 'live') return 'Not published — offer publish_comic instead.';
      if (args.regenerate_link === true) {
        turn.cards.push(publishCard('regenerate'));
        return 'New-link card shown. The current link keeps working until the user confirms; after that it stops working for everyone.';
      }
      const request: PublishRequest = { visibility: args.visibility === 'public' || args.visibility === 'unlisted' ? args.visibility : m.visibility, languages: [...m.languages] };
      const def = str(args.default_language, 20);
      if (def) request.defaultLang = def;
      const start = int(args.start_page);
      if (start !== undefined) request.startPage = Math.max(1, Math.min(500, start));
      const allowDownload = bool(args.allow_download);
      if (allowDownload !== undefined) request.allowDownload = allowDownload;
      const allowEmbed = bool(args.allow_embed);
      if (allowEmbed !== undefined) request.allowEmbed = allowEmbed;
      const showCreator = young ? undefined : bool(args.show_creator);
      if (showCreator !== undefined) request.showCreator = showCreator;
      if (Object.keys(request).length <= 2 && request.visibility === m.visibility)
        return young && args.show_creator === true
          ? 'Nothing to change: a young creator’s name never shows on their comic (it stays off). Say so kindly.'
          : `Nothing to change. Settings: visibility, default_language, start_page, allow_download, allow_embed, ${young ? '' : 'show_creator, '}regenerate_link.`;
      turn.cards.push(publishCard('update', request));
      const changes = [request.allowDownload === false ? 'downloads off' : '', request.allowEmbed === false ? 'embedding off' : '', request.showCreator === true ? 'username shown' : request.showCreator === false ? 'username hidden' : ''].filter(Boolean);
      return `Update card shown (${[request.visibility, ...changes].join(', ')}). Tapping Update republishes the current version with these settings, so any edits made since publishing go live too (after the safety check) — tell the user that plainly. Nothing changes until the user taps.`;
    }
  );

  // ── PUB-1: the release look (free, applied at once, with Undo on its card) ──
  const copyFacts = (): CopyFacts => copyFactsOf(doc(), { kids: youngPersonIn(young, doc()) || doc().brief?.audience === 'kids' });
  const checkCopy = (text: string, what: string, needName: boolean, max: number): string => {
    const v = copyCheck(text, copyFacts(), { max, needName });
    if (!v.ok) throw toolArgError(`${what}: ${v.problems.map((p) => COPY_PROBLEM_WORDS[p]).join(' ')}`);
    return text;
  };

  const designRelease = defineTool(
    'design_release',
    'free',
    'Change how the comic is released, free and at once (the card it shows has Undo): the cover title look (a masthead preset), the title colour, the kicker line above the title, the issue badge ("No. 2"), and the link card people see before they tap. Never spends; never publishes.',
    {
      type: 'object',
      properties: {
        title_look: { type: 'string', enum: [...MASTHEAD_PRESET_IDS], description: 'classic, storybook, poster, manga, kicker (kicker + title), handwritten, magazine or minimal.' },
        title_colour: { type: 'string', description: 'The title fill, #rrggbb (pick one from the art).' },
        kicker: { type: 'string', description: `The small line above the title (≤ ${RELEASE_LIMITS.kickerChars} characters); "" removes it.` },
        badge: { type: 'string', description: `The badge words (≤ ${RELEASE_LIMITS.badgeChars} characters, e.g. "No. 2"); "" removes it.` },
        card: { type: 'string', enum: [...CARD_TEMPLATES], description: 'The link card: cover (today), poster, panel, quote, issue (needs a badge number) or peek (three panels).' },
        card_line: { type: 'string', description: `The card's one line (≤ ${RELEASE_LIMITS.lineChars} characters); "" removes it.` },
        card_tone: { type: 'string', enum: [...CARD_TONES], description: 'art (the art blurred), paper, ink, or colour (a colour from the art).' },
        quote: { type: 'string', description: 'The Quote card\'s line: one of the book\'s own lines from propose_release_copy, quoted exactly (the card shows it with who says it).' }
      }
    },
    async (args) => {
      const d = doc();
      const before = releaseLookOf(d);
      const next: ReleaseLook = { ...before };
      const coverArgs = ['title_look', 'title_colour', 'kicker', 'badge'].filter((k) => args[k] !== undefined);
      const keptCover = !!d.handmade && coverArgs.length > 0;
      if (keptCover) {
        if (args.card === undefined && args.card_line === undefined && args.card_tone === undefined && args.quote === undefined) return 'A handmade book keeps its cover exactly as the child drew it: only its link card can change. Say so kindly; nothing changed.';
      } else {
        if (args.title_look !== undefined) {
          if (!isMastheadPreset(args.title_look)) throw toolArgError(`title_look is one of: ${MASTHEAD_PRESET_IDS.join(', ')}.`);
          next.preset = args.title_look === 'classic' ? undefined : args.title_look;
        }
        if (args.title_colour !== undefined) {
          const c = String(args.title_colour).trim();
          if (!HEX6.test(c)) throw toolArgError('title_colour must be #rrggbb.');
          next.titleColor = c.toLowerCase();
        }
        if (args.kicker !== undefined) {
          const k = cleanLine(args.kicker, 200);
          next.kicker = k ? checkCopy(k, 'kicker', false, RELEASE_LIMITS.kickerChars) : undefined;
        }
        if (args.badge !== undefined) {
          const b = cleanLine(args.badge, 200);
          if (Array.from(b).length > RELEASE_LIMITS.badgeChars) throw toolArgError(`A badge is at most ${RELEASE_LIMITS.badgeChars} characters.`);
          next.badge = b ? { kind: 'text', text: checkCopy(b, 'badge', false, RELEASE_LIMITS.badgeChars) } : undefined;
        }
      }
      const card = { ...(next.card ?? { template: 'cover' as CardTemplate }) };
      let cardTouched = false;
      if (args.card !== undefined) {
        if (!(CARD_TEMPLATES as readonly unknown[]).includes(args.card)) throw toolArgError(`card is one of: ${CARD_TEMPLATES.join(', ')}.`);
        const ready = cardTemplateReady({ ...d, cover: { ...d.cover, ...(next.badge ? { badge: next.badge } : {}) } }, args.card as CardTemplate);
        if (!ready.ok) return `The ${CARD_TEMPLATE_LABEL[args.card as CardTemplate]} card can't be drawn for this comic yet: ${ready.why} Nothing changed.`;
        card.template = args.card as CardTemplate;
        cardTouched = true;
      }
      if (args.card_line !== undefined) {
        const line = cleanLine(args.card_line, 200);
        if (line) card.line = checkCopy(line, 'card_line', true, RELEASE_LIMITS.lineChars);
        else delete card.line;
        cardTouched = true;
      }
      if (args.card_tone !== undefined) {
        if (!(CARD_TONES as readonly unknown[]).includes(args.card_tone)) throw toolArgError(`card_tone is one of: ${CARD_TONES.join(', ')}.`);
        card.tone = args.card_tone as CardTone;
        cardTouched = true;
      }
      if (args.quote !== undefined) {
        // The Quote card quotes the book itself: the line must be one of its own quotable lines, word for word.
        const want = cleanLine(args.quote, 400).replace(/^[“"']+|[”"']+$/g, '').trim().toLowerCase();
        const hit = quotePick(d, 12).find((q) => q.text.toLowerCase() === want);
        if (!hit) throw toolArgError('quote must be one of the lines propose_release_copy listed, quoted exactly.');
        card.quoteLineId = hit.lineId;
        if (args.card === undefined) card.template = 'quote';
        cardTouched = true;
      }
      const designArgs = !!cleanLine(args.card_line, 200) || args.card_tone !== undefined || args.quote !== undefined;
      if (card.template === 'cover' && designArgs) {
        // Today's Cover card draws the comic's own title and description, nothing of a design's.
        return 'The Cover card shows the comic\'s own title and description: a line, a tone or a quote needs another design (poster, panel, quote, issue or peek). Nothing changed.';
      }
      if (cardTouched) next.card = card.template === 'cover' ? undefined : card;
      if (sameReleaseLook(before, next)) return 'Nothing to change: the release look is already like that.';
      const g = commitGuarded(ctx, turn, releaseLookOps(d, next), 'Release look');
      const after = releaseLookOf(g.after);
      // The card keeps the cover's exact title style from before, so its Undo puts the title back where it was.
      if (!sameReleaseLook(before, after)) turn.cards.push({ type: 'release_look', id: newId('card'), before, after, beforeTitleStyle: d.cover?.titleStyle ?? null });
      const painted = (g.after.cover?.lettering ?? 'in_art') !== 'overlay' && args.title_look !== undefined;
      const words = releaseLookWords(after) || 'the default look';
      return `Release look is now: ${words} (free, applied; the card shows Undo).${keptCover ? ' The cover stays exactly as the child drew it (a handmade book): only the link card changed.' : ''}${painted ? ' The cover title is painted into the art, so the title look shows on the link card, the kicker and the badge; a textless cover redraw (paid) would make the title itself editable — offer it only if asked.' : ''}${d.publication?.status === 'live' ? ' Readers see it after the user taps Update.' : ''}${g.note ? ` ${g.note}` : ''}`;
    }
  );

  const proposeReleaseCopy = defineTool(
    'propose_release_copy',
    'free',
    "The facts release copy is built from (title, logline, cast, places) and the book's own strongest lines from its first 60% (spoken by its lead), each already passing the copy rules. Write at most 3 options from these in your reply, or apply one with design_release.",
    { type: 'object', properties: {} },
    async () => {
      const d = doc();
      const facts = copyFacts();
      const leads = d.cast.filter((c) => c.tier === 'lead').map((c) => c.name);
      const others = d.cast.filter((c) => c.tier !== 'lead').map((c) => c.name);
      const quotes = passingCopy(quotePick(d, 12).map((q) => q.text), facts, { max: 80, needName: false, limit: 6 });
      // fn-premiere's title ideas (the latest "While it draws" card), through the same rules as every release line.
      const finishing = [...d.conversation].reverse().flatMap((m) => m.cards ?? []).find((c) => c.type === 'finishing');
      const ideas = passingCopy(titleIdeas(finishing?.type === 'finishing' ? finishing.titles : [], d, { kids: facts.kids }), facts, { max: 60, needName: false, limit: 3 });
      const lines = [
        `Title: ${d.cover?.title || d.brief?.title || 'Untitled'}`,
        d.brief?.logline ? `Logline: ${d.brief.logline}` : '',
        leads.length ? `Leads: ${leads.join(', ')}` : '',
        others.length ? `Also: ${others.slice(0, 6).join(', ')}` : '',
        d.places.length ? `Places: ${d.places.slice(0, 6).map((p) => p.name).join(', ')}` : '',
        quotes.length ? `Lines from the book (quote one exactly, or put it on the Quote card with design_release quote):\n${quotes.map((q) => `- "${q}"`).join('\n')}` : 'No spoken line from the first part of the story fits a card.',
        `Title look now: ${mastheadPreset(d.cover?.titleStyle?.preset).label}. Card now: ${CARD_TEMPLATE_LABEL[d.release?.card?.template ?? 'cover']}.`,
        ideas.length ? `Title ideas offered while it drew: ${ideas.join(' / ')}` : '',
        facts.kids ? 'This is a young reader\'s book: short, plain words.' : '',
        'Copy rules: name someone or somewhere from the book; no sales words; no links, @names or prices; nothing from the ending. Card line ≤ 40 characters, kicker ≤ 40.'
      ].filter(Boolean);
      return lines.join('\n');
    }
  );

  // ── PUB-2: series (free card tools; the person's one tap does the work, never the Director) ──
  const kidsWords = (): boolean => youngPersonIn(young, doc()) || ctx.caps?.simple === true;
  const startNextIssueTool = defineTool(
    'start_next_issue',
    'free',
    'Offer to start the next issue of this comic ("make a part 2", "what happens next?" once it is done): one free card the person taps. Issue 2 keeps the cast, look, lettering and page design, and you will know the story so far there. Never spends; nothing happens until they tap.',
    { type: 'object', properties: {} },
    async () => {
      const d = doc();
      if (isSetDoc(d)) return 'This is a series page: use its “+ Issue” instead.';
      if (d.handmade) return 'A handmade book can’t start a series yet. Say so kindly; they can start a new comic.';
      const pointer = seriesOf(d);
      const card: Card = { type: 'next_issue', id: newId('card'), mode: 'start', ...(pointer ? { seriesTitle: pointer.title } : { n: 2 }), ...(kidsWords() ? { kids: true as const } : {}) };
      turn.cards.push(card);
      return `Card shown: “${nextIssueCardLabel(card)}” (free). Tapping it makes the next issue with the same cast, look, lettering and page design, and opens it. Say that in one short line; nothing happens until they tap.`;
    }
  );
  const addToSeriesTool = defineTool(
    'add_to_series',
    'free',
    'Offer to make this comic issue 1 of a series (its own series page, with Next issue for readers), without starting a new issue yet. One free card the person taps. If it is already in a series, say which.',
    { type: 'object', properties: {} },
    async () => {
      const d = doc();
      if (isSetDoc(d)) return 'This is already a series page.';
      const pointer = seriesOf(d);
      if (pointer) return `This comic is already issue ${pointer.n} of “${pointer.title}”. Offer start_next_issue instead if they want more.`;
      if (d.handmade) return 'A handmade book can’t join a series yet.';
      turn.cards.push({ type: 'next_issue', id: newId('card'), mode: 'series', ...(kidsWords() ? { kids: true as const } : {}) });
      return 'Card shown: “Make it a series” (free). Nothing happens until they tap.';
    }
  );

  // ── PUB-3: collections (one free card; the person's tap makes it) ──
  const makeCollection = makeCollectionTool(ctx, turn, kidsWords);

  return [publishComic, getShareLink, unpublishComic, updatePublicationTool, designRelease, proposeReleaseCopy, startNextIssueTool, addToSeriesTool, makeCollection];
}

export const publishToolGroup: ToolGroup = {
  id: 'publish',
  priority: 40,
  when: (ctx) => {
    const doc = ctx.session.doc;
    return !!doc.publication || drawnPages(doc).length > 0;
  },
  tools,
  promptRules: (doc, ctx) => publishPromptRules(youngPersonIn(youngCreatorOf(ctx?.caps), doc), ctx?.caps?.releaseScheduling === true),
  summaryLines: (doc) => [...publicationSummary(doc), ...releaseSummaryLine(doc)],
  activity: {
    publish_comic: 'Preparing the publish card…',
    get_share_link: 'Getting the share link…',
    unpublish_comic: 'Preparing the unpublish card…',
    update_publication: 'Preparing the link settings…',
    design_release: 'Changing the release look…',
    propose_release_copy: 'Reading the book for release lines…',
    start_next_issue: 'Preparing the next issue card…',
    add_to_series: 'Preparing the series card…',
    make_collection: 'Finding your stories…'
  }
};
