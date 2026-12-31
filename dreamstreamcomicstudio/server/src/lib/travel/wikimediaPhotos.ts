// Real pictures of real places, from Wikimedia Commons, each with its author and licence.
//
// A picture is used only when three things hold: its licence is free, it names its author, and its own title or
// categories say it shows the place. A sight without such a picture has none. Everything is asked in batches: one
// call for up to fifty articles, one for up to fifty files.

import type { TripImage } from '../../../../shared/trip/types.js';
import { TtlCache } from '../cache.js';
import { lineHolds, nameWords, sameName } from './names.js';
import { kmBetween, orStop, wikiApi, wikiPageUrl } from './wikimedia.js';

export const WIKIPEDIA_CREDIT = 'Wikipedia, CC BY-SA 4.0';

const DAY_MS = 86_400_000;
const BATCH = 50;
/** Commons serves fixed widths: 960 and 330 are the ones nearest what the board shows. */
const WIDE = 960;
const SMALL = 330;

export interface Near {
  name: string;
  country?: string;
  lat?: number;
  lng?: number;
}

const inBatches = <T>(list: T[]): T[][] => Array.from({ length: Math.ceil(list.length / BATCH) }, (_, i) => list.slice(i * BATCH, (i + 1) * BATCH));

/** Look keys up in a cache, ask for the rest together, and remember what came back. Never throws. */
const together = async <T>(cache: TtlCache<T | null>, keys: string[], ask: (missing: string[]) => Promise<Map<string, T>>): Promise<Map<string, T>> => {
  const wanted = [...new Set(keys.filter(Boolean))];
  const missing = wanted.filter((k) => cache.get(k) === undefined);
  const fresh = new Map<string, T>();
  for (const batch of inBatches(missing)) {
    try {
      const found = await ask(batch);
      for (const k of batch) {
        cache.set(k, found.get(k) ?? null);
        if (found.has(k)) fresh.set(k, found.get(k)!);
      }
    } catch {
      // Not answered: nothing is remembered, and the pictures of this batch are left out.
    }
  }
  return new Map(wanted.flatMap((k) => {
    const v = fresh.get(k) ?? cache.get(k);
    return v ? [[k, v] as const] : [];
  }));
};

// ------------------------------------------------------------ Wikidata ------

export interface WikidataLinks {
  /** In how many wikis it has a page: a fair measure of how well known a sight is. */
  count: number;
  /** Its English Wikipedia article. */
  article?: string;
}
const linkCache = new TtlCache<WikidataLinks | null>(7 * DAY_MS, 3_000);
const linkCalls = new TtlCache<Map<string, WikidataLinks>>(5_000, 50);

/** How well known these items are, and their English articles. Items that could not be read are left out. */
export const wikidataLinks = (ids: string[], signal?: AbortSignal): Promise<Map<string, WikidataLinks>> => {
  const wanted = [...new Set(ids.filter((id) => /^Q\d{1,12}$/.test(id)))].slice(0, 200).sort();
  // Two specialists ask for the same list in the same moment: they share one answer.
  const shared = linkCalls.getOrSet(wanted.join('|'), () =>
    together(linkCache, wanted, async (batch) => {
      const data = await wikiApi<{ entities?: Record<string, { sitelinks?: Record<string, { title?: string }> }> }>('www.wikidata.org', { action: 'wbgetentities', ids: batch.join('|'), props: 'sitelinks' });
      return new Map(
        Object.entries(data.entities ?? {}).flatMap(([id, e]) => {
          if (!e?.sitelinks) return [];
          const article = e.sitelinks.enwiki?.title;
          return [[id, { count: Object.keys(e.sitelinks).length, ...(article ? { article } : {}) }] as const];
        })
      );
    })
  );
  return orStop(shared, signal, new Map());
};

// ----------------------------------------------------------- Wikipedia ------

export interface Article {
  title: string;
  url: string;
  lat?: number;
  lng?: number;
  /** Wikipedia's own short line: "15th-century Inca citadel in Peru". */
  description?: string;
  /** The file of its lead picture, when that is a free one. */
  file?: string;
}
interface WikiPage {
  title: string;
  index?: number;
  missing?: boolean;
  pageimage?: string;
  description?: string;
  coordinates?: { lat: number; lon: number }[];
  pageprops?: { disambiguation?: string };
}
interface WikiAnswer {
  query?: { pages?: WikiPage[]; redirects?: { from: string; to: string }[]; normalized?: { from: string; to: string }[] };
}
const ARTICLE = { prop: 'pageimages|coordinates|description|pageprops', piprop: 'name', pilicense: 'free', pilimit: '50', colimit: '50', ppprop: 'disambiguation', redirects: '1' };

const articleOf = (p: WikiPage): Article | null => {
  if (p.missing || p.pageprops?.disambiguation !== undefined || !p.title) return null;
  const c = p.coordinates?.[0];
  return {
    title: p.title,
    url: wikiPageUrl('en.wikipedia.org', p.title),
    ...(c && Number.isFinite(c.lat) && Number.isFinite(c.lon) ? { lat: c.lat, lng: c.lon } : {}),
    ...(p.description ? { description: p.description.slice(0, 160) } : {}),
    ...(p.pageimage ? { file: fileName(p.pageimage) } : {})
  };
};

const titleSafe = (s: string): string => s.replace(/[|[\]{}#<>\u0000-\u001f]/g, ' ').replace(/[\s_]+/g, ' ').trim().slice(0, 120);
const fileName = (s: string): string => {
  const name = titleSafe(s.replace(/^(file|image):/i, ''));
  return name.charAt(0).toUpperCase() + name.slice(1);
};

/** Follow the API's own notes on what it renamed. */
const follow = (answer: WikiAnswer): ((title: string) => string) => {
  const moved = new Map([...(answer.query?.normalized ?? []), ...(answer.query?.redirects ?? [])].map((r) => [r.from, r.to]));
  return (title) => {
    let t = title;
    for (let i = 0; i < 3 && moved.has(t); i += 1) t = moved.get(t)!;
    return t;
  };
};

const articleCache = new TtlCache<Article | null>(7 * DAY_MS, 3_000);

/** English articles by title, redirects followed. */
const articlesByTitle = (titles: string[]): Promise<Map<string, Article>> =>
  together(articleCache, titles.map(titleSafe), async (batch) => {
    const answer = await wikiApi<WikiAnswer>('en.wikipedia.org', { ...ARTICLE, titles: batch.join('|') });
    const to = follow(answer);
    const pages = new Map((answer.query?.pages ?? []).map((p) => [p.title, p]));
    return new Map(batch.flatMap((t) => {
      const p = pages.get(to(t));
      const a = p ? articleOf(p) : null;
      return a ? [[t, a] as const] : [];
    }));
  });

const SIGHT_KM = 60;

/** Is this article about something here? Without a point on either side there is no telling, so: no. */
const isHere = (a: Article, near: Near, km: number): boolean =>
  a.lat !== undefined && a.lng !== undefined && near.lat !== undefined && near.lng !== undefined && kmBetween({ lat: a.lat, lng: a.lng }, { lat: near.lat, lng: near.lng }) <= km;

const titlesFor = (name: string, near: Near): string[] => {
  // A person writes "the Colosseum"; the article is called "Colosseum".
  const bare = name.replace(/^the\s+/i, '');
  return [bare, `${bare}, ${near.name}`, `${bare} (${near.name})`].map(titleSafe);
};
const searchCache = new TtlCache<Article | null>(DAY_MS, 1_000);

/** The article of a sight near one of these places, or null. It must be on the map within `km` of it. Never throws. */
export const articleFor = (name: string, near: Near | Near[], signal?: AbortSignal, km = SIGHT_KM): Promise<Article | null> => {
  const places = (Array.isArray(near) ? near : [near]).slice(0, 8);
  const here = (a: Article) => places.some((p) => isHere(a, p, km));
  const find = async (): Promise<Article | null> => {
    const titles = [...new Set(places.flatMap((p) => titlesFor(name, p)))];
    const byTitle = await articlesByTitle(titles);
    for (const t of titles) {
      const a = byTitle.get(t);
      if (a && here(a)) return a;
    }
    // One place narrows a search; a list of them would only confuse it.
    const where = places.length === 1 ? [places[0].name, places[0].country] : [places[0]?.country];
    const answer = await wikiApi<WikiAnswer>('en.wikipedia.org', { ...ARTICLE, generator: 'search', gsrsearch: titleSafe([name, ...where].filter(Boolean).join(' ')), gsrlimit: '6', gsrnamespace: '0' });
    const hits = [...(answer.query?.pages ?? [])].sort((a, b) => (a.index ?? 99) - (b.index ?? 99)).map(articleOf);
    // What stands in brackets only tells namesakes apart: "Moray (Inca ruin)" is Moray.
    return hits.find((a): a is Article => !!a && sameName(name, a.title.replace(/\s*\([^)]*\)$/, ''), places.flatMap((p) => [p.name, p.country ?? ''])) && here(a)) ?? null;
  };
  const key = [nameWords(name).join(' '), km, ...places.map((p) => `${p.name},${p.country},${p.lat?.toFixed(1)},${p.lng?.toFixed(1)}`)].join('|');
  return orStop(searchCache.getOrSet(key, find), signal, null);
};

// ------------------------------------------------------------- Commons ------

interface CommonsPage {
  title: string;
  index?: number;
  missing?: boolean;
  imageinfo?: {
    url?: string;
    thumburl?: string;
    descriptionurl?: string;
    width?: number;
    height?: number;
    mime?: string;
    extmetadata?: Record<string, { value?: unknown } | undefined>;
  }[];
}
interface CommonsAnswer {
  query?: { pages?: CommonsPage[]; redirects?: { from: string; to: string }[]; normalized?: { from: string; to: string }[] };
}

export interface CommonsPicture {
  /** File name without "File:". */
  file: string;
  url: string;
  thumb?: string;
  width: number;
  height: number;
  author: string;
  licence: string;
  pageUrl: string;
  categories: string[];
  /** Commons editors marked it as a good picture. */
  good: boolean;
}

/** Licences that let anyone show the picture with a credit. Non-commercial and no-derivatives ones are not among them. */
export const isFreeLicence = (name: string): boolean => /^(cc0\b|cc[ -]by(-sa)?[ -]?\d|cc[ -]by(-sa)?$|public domain\b|pd\b|no restrictions\b|attribution$)/i.test(name.trim()) && !/\b(nc|nd)\b/i.test(name);

const NAMED_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' };
/** Commons sends some values as HTML: only the words are kept. */
const wordsOf = (html: unknown): string =>
  (typeof html === 'string' ? html.slice(0, 2_000) : '')
    .replace(/<[^<>]{0,1000}>/g, ' ')
    .replace(/&(?:#(\d{1,6})|(amp|lt|gt|quot|nbsp));/g, (_, n: string, w: string) => (w ? NAMED_ENTITIES[w] : Number(n) > 31 && Number(n) < 0xd800 ? String.fromCharCode(Number(n)) : ' '))
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The author as one short name. Null when nobody is named: such a picture cannot be credited. */
export const authorOf = (artist: unknown, licence: string): string | null => {
  let name = wordsOf(artist).replace(/^(user|photo(graph)?( by)?|author|by)\s*:\s*/i, '').replace(/\s*\((talk|discussion)( [^)]{0,30})?\)/gi, '').trim();
  // The template for an unknown author writes it twice, once for machines.
  const half = name.slice(0, Math.floor(name.length / 2)).trim();
  if (half && `${half} ${half}` === name) name = half;
  if (!name || /^unknown/i.test(name)) return /^(cc0|public domain|pd|no restrictions)/i.test(licence.trim()) ? 'unknown author' : null;
  return name.length > 80 ? `${name.slice(0, 79).trimEnd()}…` : name;
};

const onWikimedia = (raw: unknown, hosts: string[]): string | undefined => {
  try {
    const u = new URL(String(raw));
    return u.protocol === 'https:' && hosts.includes(u.hostname) ? u.href : undefined;
  } catch {
    return undefined;
  }
};
const PICTURE_HOSTS = ['upload.wikimedia.org', 'thumb.wikimedia.org'];
/** Drawings and sheets that stand for a place but do not show it. */
const NOT_A_VIEW = /\b(maps?|mapa|plano?|locator|logo|flags?|bandera|coat of arms|escudo|seal|montage|collage|diagram|poster|stamp|chart|floor ?plan|signature|icon|banner)\b/i;

const pictureOf = (p: CommonsPage): CommonsPicture | null => {
  const info = p.imageinfo?.[0];
  const meta = info?.extmetadata;
  if (p.missing || !info || !meta || !/^image\/(jpeg|png|webp)$/.test(info.mime ?? '')) return null;
  const file = p.title.replace(/^File:/, '');
  const licence = wordsOf(meta.LicenseShortName?.value).slice(0, 60);
  const author = isFreeLicence(licence) ? authorOf(meta.Artist?.value, licence) : null;
  const url = onWikimedia(info.thumburl ?? info.url, PICTURE_HOSTS);
  const [width, height] = [Number(info.width), Number(info.height)];
  if (!author || !url || !(width >= 640) || !(height >= 360)) return null;
  const categories = wordsOf(meta.Categories?.value).split('|').map((c) => c.trim()).filter(Boolean);
  if (NOT_A_VIEW.test(file.replace(/[_.-]/g, ' ')) || categories.some((c) => /^(maps|logos|flags|coats of arms|montages|collages)\b/i.test(c))) return null;
  return {
    file, url, width, height, author, licence, categories,
    pageUrl: onWikimedia(info.descriptionurl, ['commons.wikimedia.org']) ?? wikiPageUrl('commons.wikimedia.org', p.title),
    good: /featured|quality|valued|potd/i.test(wordsOf(meta.Assessments?.value))
  };
};

const META = 'LicenseShortName|Artist|Categories|Assessments';
const INFO = { prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: String(WIDE), iiextmetadatafilter: META, iiextmetadatalanguage: 'en' };
const pictureCache = new TtlCache<CommonsPicture | null>(21 * DAY_MS, 3_000);

/** Small versions of these files, by file name. The address comes from Commons: a width made up here would be refused. */
const smallOnes = async (files: string[]): Promise<Map<string, string>> => {
  if (!files.length) return new Map();
  const answer = await wikiApi<CommonsAnswer>('commons.wikimedia.org', { prop: 'imageinfo', iiprop: 'url', iiurlwidth: String(SMALL), titles: files.map((f) => `File:${f}`).join('|') });
  return new Map((answer.query?.pages ?? []).flatMap((p) => {
    const thumb = onWikimedia(p.imageinfo?.[0]?.thumburl, PICTURE_HOSTS);
    return thumb ? [[p.title.replace(/^File:/, ''), thumb] as const] : [];
  }));
};
const withSmall = async (pictures: CommonsPicture[]): Promise<CommonsPicture[]> => {
  const small = await smallOnes(pictures.map((p) => p.file)).catch(() => new Map<string, string>());
  return pictures.map((p) => (small.has(p.file) ? { ...p, thumb: small.get(p.file)! } : p));
};

const picturesByFile = (files: string[]): Promise<Map<string, CommonsPicture>> =>
  together(pictureCache, files.map(fileName), async (batch) => {
    const answer = await wikiApi<CommonsAnswer>('commons.wikimedia.org', { ...INFO, titles: batch.map((f) => `File:${f}`).join('|'), redirects: '1' });
    const to = follow(answer as WikiAnswer);
    const pictures = await withSmall((answer.query?.pages ?? []).map(pictureOf).filter((p): p is CommonsPicture => !!p));
    const byFile = new Map(pictures.map((p) => [p.file, p]));
    return new Map(batch.flatMap((f) => {
      const p = byFile.get(to(`File:${f}`).replace(/^File:/, ''));
      return p ? [[f, p] as const] : [];
    }));
  });

/** Does the picture say, in its title or one of its categories, that it shows one of these? */
export const showsPlace = (p: Pick<CommonsPicture, 'file' | 'categories'>, names: string[]): boolean => {
  const lines = [p.file.replace(/\.\w{2,5}$/, ''), ...p.categories];
  return names.some((n) => lines.some((line) => lineHolds(line, n)));
};

const imageOf = (p: CommonsPicture, alt: string): TripImage => ({ url: p.url, ...(p.thumb ? { thumb: p.thumb } : {}), alt, credit: `Photo: ${p.author}, ${p.licence}`, pageUrl: p.pageUrl });

// ----------------------------------------------------- pictures of sights ------

export interface PictureWish {
  name: string;
  /** Other names it goes by. */
  alt?: string;
  near: Near;
  /** A Commons file somebody chose for it (a guide's listing). */
  file?: string;
  /** Its English article, when known. */
  article?: string;
  wikidata?: string;
}

/** One picture for each wish, or null. Never throws. */
export const picturesFor = (wishes: PictureWish[], signal?: AbortSignal): Promise<(TripImage | null)[]> => {
  const find = async (): Promise<(TripImage | null)[]> => {
    const links = await wikidataLinks(wishes.filter((w) => !w.article).map((w) => w.wikidata ?? ''));
    const known = wishes.map((w) => w.article ?? links.get(w.wikidata ?? '')?.article);
    const articles = await articlesByTitle(wishes.flatMap((w, i) => (known[i] ? [known[i]!] : titlesFor(w.name, w.near))));
    const chosen = wishes.map((w, i) => {
      // An article the guide or Wikidata names is the right one; one found by its title has to be on the spot.
      if (known[i]) return articles.get(titleSafe(known[i]!));
      return titlesFor(w.name, w.near).map((t) => articles.get(t)).find((a) => a && isHere(a, w.near, SIGHT_KM));
    });
    const pictures = await picturesByFile(wishes.flatMap((w, i) => [w.file ?? '', chosen[i]?.file ?? '']));
    return wishes.map((w, i) => {
      const names = [w.name, w.alt ?? '', chosen[i]?.title.replace(/\s*[(,].*$/, '') ?? ''].filter(Boolean);
      const p = [w.file, chosen[i]?.file].map((f) => (f ? pictures.get(fileName(f)) : undefined)).find((x) => x && showsPlace(x, names));
      return p ? imageOf(p, w.name) : null;
    });
  };
  return orStop(find(), signal, wishes.map(() => null));
};

/** A picture of one sight near a place, or null. Searches for its article when the plain title does not lead to one. */
export const pictureFor = async (name: string, near: Near, signal?: AbortSignal): Promise<TripImage | null> => {
  const article = await articleFor(name, near, signal);
  return (await picturesFor([{ name, near, ...(article ? { article: article.title } : {}) }], signal))[0] ?? null;
};

// ----------------------------------------------------- pictures of places ------

/** Wide enough to stand at the top of a board, and not a strip. */
const isHeroShape = (p: CommonsPicture): boolean => p.width >= 1_200 && p.width / p.height >= 1.2 && p.width / p.height <= 2.6;
const heroCache = new TtlCache<CommonsPicture | null>(7 * DAY_MS, 500);

const searchHero = async (place: Near): Promise<CommonsPicture | null> => {
  const answer = await wikiApi<CommonsAnswer>('commons.wikimedia.org', {
    ...INFO, generator: 'search', gsrnamespace: '6', gsrlimit: '30', gsrsearch: `${titleSafe(`${place.name} ${place.country ?? ''}`)} filetype:bitmap`
  });
  const fit = (answer.query?.pages ?? [])
    .sort((a, b) => (a.index ?? 99) - (b.index ?? 99))
    .map(pictureOf)
    .filter((p): p is CommonsPicture => !!p && isHeroShape(p) && showsPlace(p, [place.name]))
    // A namesake elsewhere says another country, or none: the country has to stand on the picture too.
    .filter((p) => !place.country || lineHolds([p.file.replace(/\.\w{2,5}$/, ''), ...p.categories].join(' '), place.country));
  const wide = /\b(view|vista|panoram\w*|skyline|aerial|plaza|square|old town|cityscape|centre|center)\b/i;
  const score = (p: CommonsPicture) => (p.good ? 4 : 0) + (wide.test(p.file) || p.categories.some((c) => wide.test(c)) ? 2 : 0) + (lineHolds(p.file.replace(/\.\w{2,5}$/, ''), place.name) ? 1 : 0);
  const best = [...fit].sort((a, b) => score(b) - score(a))[0];
  return best ? (await withSmall([best]))[0] : null;
};

/** One wide picture for each place, or null: the lead picture of its article, else the best one on Commons. Never throws. */
export const heroesFor = (places: Near[], signal?: AbortSignal): Promise<(TripImage | null)[]> => {
  const titles = (p: Near) => [p.name, `${p.name}, ${p.country ?? ''}`].map(titleSafe);
  const find = async (): Promise<(TripImage | null)[]> => {
    const articles = await articlesByTitle(places.flatMap(titles));
    const lead = places.map((p) => titles(p).map((t) => articles.get(t)).find((a) => a && isHere(a, p, SIGHT_KM)));
    const pictures = await picturesByFile(lead.map((a) => a?.file ?? ''));
    return Promise.all(
      places.map(async (p, i) => {
        const own = lead[i]?.file ? pictures.get(lead[i]!.file!) : undefined;
        const alt = [p.name, p.country].filter(Boolean).join(', ');
        if (own && isHeroShape(own) && showsPlace(own, [p.name, lead[i]!.title.replace(/\s*[(,].*$/, '')])) return imageOf(own, alt);
        const found = await heroCache.getOrSet(alt, () => searchHero(p)).catch(() => null);
        return found ? imageOf(found, alt) : null;
      })
    );
  };
  return orStop(find(), signal, places.map(() => null));
};

/** Test hook: forget every remembered answer. */
export const __resetPictures = (): void => {
  for (const c of [linkCache, linkCalls, articleCache, searchCache, pictureCache, heroCache]) c.clear();
};
