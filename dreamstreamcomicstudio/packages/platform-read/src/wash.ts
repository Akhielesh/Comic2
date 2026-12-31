// An Office package built again from the parts that only show something. For every Office renderer that is not our own: it
// is given what comes out of here and never the file.
//
//   officeWash(zip, caps)       part by part, each when it is asked for (the slides reader)
//   washOffice(bytes, caps)     the whole package once more, as a file
//
// A part stays when it is reached from the start of the package through a relation of a kind listed in STAYS. Everything
// else is not there afterwards: macros, embedded files and controls, the sources of charts, sounds and films, notes to
// other programs. A part of XML is written out again element by element, so a document type, a comment or an instruction
// never comes through; elements that load, run or point at something are left out, and so is every address in an attribute.
// The only thing outside the file that is still named is where a person's own click may lead: https, http or mailto.
import { zipSync } from 'fflate';
import { SaxesParser } from 'saxes';
import { cleanLink, pictureLook, plural } from './blocks.js';
import { READ_CAPS, type ReadCaps } from './caps.js';
import { ReadRefusal } from './contract.js';
import { relationsOf } from './officePackage.js';
import { rebuildSvg } from './svgPicture.js';
import { xmlTree } from './xml.js';
import { openZip, type Zip } from './zip.js';

/** What a relation leads to: a part of XML, a picture, a typeface, or an address for a person to follow. */
export type KeptAs = 'xml' | 'picture' | 'font' | 'link';

/** Every relation that may stay, by the end of its type. What is not here is not kept, whatever it is. */
const STAYS: Readonly<Record<string, KeptAs>> = {
  officeDocument: 'xml', 'core-properties': 'xml', theme: 'xml', themeOverride: 'xml', tableStyles: 'xml', image: 'picture', font: 'font', hyperlink: 'link',
  // Word
  styles: 'xml', numbering: 'xml', settings: 'xml', fontTable: 'xml', footnotes: 'xml', endnotes: 'xml', comments: 'xml', header: 'xml', footer: 'xml',
  // PowerPoint
  slide: 'xml', slideLayout: 'xml', slideMaster: 'xml', notesSlide: 'xml', notesMaster: 'xml', presProps: 'xml',
  // Excel
  worksheet: 'xml', chartsheet: 'xml', sharedStrings: 'xml', drawing: 'xml', table: 'xml',
  // What all three have
  chart: 'xml', chartUserShapes: 'xml', chartStyle: 'xml', chartColorStyle: 'xml', diagramData: 'xml', diagramLayout: 'xml', diagramQuickStyle: 'xml', diagramColors: 'xml', diagramDrawing: 'xml'
};

/** Elements that load, run or point at something, wherever they stand; all they hold goes with them. */
const GONE = new Set([
  'altChunk', 'control', 'controls', 'OLEObject', 'oleObjects', 'ocx', 'externalData', 'externalReferences', 'connections', 'attachedTemplate', 'mailMerge', 'subDoc', 'dataBinding', 'docVars',
  'videoFile', 'audioFile', 'quickTimeFile', 'wavAudioFile', 'audioCd', 'media', 'snd', 'sndAc', 'timing', 'transition', 'custDataLst', 'legacyDrawing', 'legacyDrawingHF', 'webPublishObjects', 'smartTags',
  'instrText', 'delInstrText', 'hlinkMouseOver', 'hlinkHover', 'script', 'HTMLFrame'
]);
/** Formulas: the stored results stay and nothing can be worked out, or asked for, again. */
const GONE_IN_SHEETS = new Set(['f', 'formula', 'formula1', 'formula2', 'definedNames', 'dataValidations']);

/** Attributes that are a person's words, where an address is only something somebody wrote. */
const WORDS = new Set(['descr', 'title', 'name', 'tooltip', 'displayName']);
/** Attributes that name a kind of thing with the address of its description. Nothing is ever read from there. */
const NAMES = new Set(['uri', 'minVer', 'uniqueId', 'loTypeId', 'qsTypeId', 'csTypeId', 'loCatId', 'qsCatId', 'csCatId']);
const DESCRIBED = /^(?:https?:\/\/(?:schemas\.(?:openxmlformats|microsoft)\.(?:org|com)|purl\.oclc\.org|www\.w3\.org)\/|urn:)/i;
/** An address, or something that acts as one. */
const LEADS_OUT = /^[\s\u0000-\u001f]*(?:[a-z][a-z0-9+.-]*:[/\\]{2}|[/\\]{2}|(?:javascript|vbscript|data|file|blob|mhtml|about|res|ms-[a-z-]+):)|url\(|expression\(/i; // eslint-disable-line no-control-regex
/** Whoever draws a slide writes colours and typefaces into a style, and there a function can ask for an address, with its
    name spelled in signs if need be. No value of Office's has one but the pattern of a number. */
const ACTS = /[\w-]\(|\\/;
const PATTERNS = new Set(['formatCode']);
/** Colours are kept by what they are. */
const HEX = /^[0-9a-f]{6}$/i;
const COLOURS: ReadonlyMap<string, RegExp> = new Map([['srgbClr val', HEX], ['sysClr lastClr', HEX], ['sysClr val', /^\w+$/], ['prstClr val', /^\w+$/], ['schemeClr val', /^\w+$/]]);
/** What a click on a slide may do: go somewhere in the same slides. */
const INSIDE_ACTION = /^ppaction:\/\/(?:hlinkshowjump\?jump=(?:first|last|next|previous)slide|hlinksldjump|noaction)$/i;

const RELATIONS = new Set(['http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'http://purl.oclc.org/ooxml/officeDocument/relationships']);
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
/** Where the few types that are not Office's own first ones are described. */
const TYPES: Readonly<Record<string, string>> = {
  'core-properties': 'http://schemas.openxmlformats.org/package/2006/relationships/metadata',
  chartStyle: 'http://schemas.microsoft.com/office/2011/relationships',
  chartColorStyle: 'http://schemas.microsoft.com/office/2011/relationships',
  diagramDrawing: 'http://schemas.microsoft.com/office/2007/relationships'
};
const PACKAGE_RELATIONS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const XMLNS = 'http://www.w3.org/2000/xmlns/';

export interface KeptRelation {
  id: string;
  /** The end of its type: "slideLayout". */
  type: string;
  as: KeptAs;
  /** A part's name, or for a link the address. */
  target: string;
}
export interface KeptPicture {
  /** Decided from the bytes; a drawing (SVG) is built again. Windows metafiles stay as they are: no browser draws them. */
  mime: string;
  /** The ending that goes with it. */
  ending: string;
  bytes: Uint8Array;
}

export interface OfficeWash {
  /** The part that holds the rest: "ppt/presentation.xml". */
  main: string;
  /** What a part leads to, as far as it stays. */
  relations(part: string): readonly KeptRelation[];
  /**
   * A part of XML written out again; null when there is none. `words`: a last look at the words of the file. `without`:
   * relations (by id) that did not stay after all.
   */
  xml(part: string, how?: { words?: (words: string, element: string) => string; without?: ReadonlySet<string> }): string | null;
  /** The relations of a part as a part of their own. `as` names a target otherwise, or leaves the relation out with null. */
  relationsXml(part: string, as?: (relation: KeptRelation) => string | null | undefined): string;
  picture(part: string): KeptPicture | null;
  /** What did not stay, in plain words, for the relations that were looked at so far. */
  /** `shown`: the parts that are shown some other way, so nobody is told that they are not. */
  left(shown?: ReadonlySet<string>): string[];
}

const escapeWords = (s: string): string => s.replace(/[&<>\r]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&#13;'));
const escapeValue = (s: string): string => s.replace(/[&<>"\n\r\t]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : `&#${c.charCodeAt(0)};`));

/** From one part to another, as a relation writes it: "../media/image1.png". */
const wayTo = (from: string, to: string): string => {
  const a = from.split('/').slice(0, -1);
  const b = to.split('/');
  let same = 0;
  while (same < a.length && same < b.length - 1 && a[same] === b[same]) same += 1;
  return [...a.slice(same).map(() => '..'), ...b.slice(same)].join('/');
};

const rebuild = (source: string, relations: ReadonlySet<string>, caps: ReadCaps, words?: (words: string, element: string) => string): string => {
  const parser = new SaxesParser({ position: false, xmlns: true });
  const out: string[] = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'];
  const names: string[] = [];
  let depth = 0;
  let nodes = 0;
  /** Inside something that is left out: how deep. */
  let skipping = 0;
  /** The last element has nothing in it yet and its tag is still open. */
  let bare = false;
  const close = (): void => {
    if (bare) out.push('>');
    bare = false;
  };
  parser.on('error', (error) => {
    if (/entity/.test(error.message)) return;
    throw new ReadRefusal('damaged');
  });
  parser.on('opentag', (tag) => {
    depth += 1;
    nodes += 1;
    if (depth > caps.xmlDepth) throw new ReadRefusal('unsafe');
    if (nodes > caps.xmlNodes) throw new ReadRefusal('too-large');
    if (skipping || GONE.has(tag.local) || (GONE_IN_SHEETS.has(tag.local) && tag.uri.includes('spreadsheetml'))) {
      skipping += 1;
      return;
    }
    close();
    let line = `<${tag.name}`;
    for (const full in tag.attributes) {
      const { local, uri, value } = tag.attributes[full];
      if (uri === XMLNS || full === 'xmlns') {
        // A name for a kind of element; nothing reads what stands at that address.
        line += ` ${full}="${escapeValue(value)}"`;
        continue;
      }
      if (RELATIONS.has(uri) ? !relations.has(value) : local === 'action' ? !INSIDE_ACTION.test(value) : local === 'schemaLocation' || local === 'instr') continue;
      if (LEADS_OUT.test(value) && !WORDS.has(local) && !(NAMES.has(local) && DESCRIBED.test(value)) && local !== 'action') continue;
      if ((ACTS.test(value) && !WORDS.has(local) && !PATTERNS.has(local)) || COLOURS.get(`${tag.local} ${local}`)?.test(value) === false) continue;
      line += ` ${full}="${escapeValue(value)}"`;
    }
    out.push(line);
    names.push(tag.local);
    bare = true;
  });
  parser.on('closetag', (tag) => {
    depth -= 1;
    if (skipping) {
      skipping -= 1;
      return;
    }
    names.pop();
    out.push(bare ? '/>' : `</${tag.name}>`);
    bare = false;
  });
  const say = (text: string): void => {
    if (skipping || !names.length || !text) return;
    close();
    out.push(escapeWords(words ? words(text, names[names.length - 1]) : text));
  };
  parser.on('text', say);
  parser.on('cdata', say);
  parser.write(source).close();
  return out.join('');
};

const ENDINGS: Readonly<Record<string, string>> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp', 'image/avif': 'avif', 'image/svg+xml': 'svg', 'image/x-emf': 'emf', 'image/x-wmf': 'wmf' };

/** What the bytes are, whatever their name says; null for anything that is no picture. */
export const pictureFrom = (bytes: Uint8Array, caps: ReadCaps = READ_CAPS): KeptPicture | null => {
  const kept = (mime: string, b = bytes): KeptPicture | null => (ENDINGS[mime] ? { mime, ending: ENDINGS[mime], bytes: b } : null);
  const look = pictureLook(bytes);
  if (look && look.mime !== 'image/svg+xml') return (look.width ?? 1) * (look.height ?? 1) > caps.picturePixels ? null : kept(look.mime);
  const u32 = (at: number): number => (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;
  if (bytes.length > 88 && u32(0) === 1 && u32(40) === 0x464d4520) return kept('image/x-emf');
  if (bytes.length > 18 && (u32(0) === 0x9ac6cdd7 || (u32(0) === 0x00090001 && (bytes[5] === 1 || bytes[5] === 3)))) return kept('image/x-wmf');
  const head = new TextDecoder().decode(bytes.subarray(0, 4096));
  if (!/<(?:\w+:)?svg[\s>]/.test(head) || bytes.length > 8_000_000) return null;
  try {
    const drawing = rebuildSvg(xmlTree(new TextDecoder().decode(bytes), { caps, forgive: true }));
    return drawing ? kept('image/svg+xml', new TextEncoder().encode(drawing.svg)) : null;
  } catch {
    return null;
  }
};

/** What is counted when it does not stay, and how it is called. */
const LEFT: readonly (readonly [RegExp, string, string?])[] = [
  [/^(?:oleObject|package|subDocument)$/, 'embedded file'],
  [/^aFChunk$/, 'inserted file'],
  [/^(?:control|activeXControlBinary|ctrlProp)$/, 'control'],
  [/^(?:video|audio|media)$/, 'sound or film', 'sounds and films'],
  [/^(?:externalLink|externalLinkPath|attachedTemplate|frame|mailMergeSource)$/, 'link to another file', 'links to other files']
];

export const officeWash = (zip: Zip, caps: ReadCaps = READ_CAPS): OfficeWash => {
  const known = new Map<string, KeptRelation[]>();
  const left = new Map<string, Set<string>>();
  const leave = (what: string, which: string): void => void (left.get(what) ?? left.set(what, new Set()).get(what))?.add(which);

  const relations = (part: string): KeptRelation[] => {
    const was = known.get(part);
    if (was) return was;
    const kept: KeptRelation[] = [];
    known.set(part, kept);
    for (const [id, { type, target, outside }] of relationsOf(zip, part, caps)) {
      const as = Object.hasOwn(STAYS, type) ? STAYS[type] : undefined;
      if (type === 'vbaProject') leave('macros', target);
      if (as === 'link') {
        const address = outside ? cleanLink(target) : undefined;
        if (address) kept.push({ id, type, as, target: address });
        else if (outside) leave('link that cannot be followed', target);
      } else if (as && !outside && zip.has(target)) kept.push({ id, type, as, target });
      else if (as === 'picture' && outside) leave('picture from the web', target);
      else {
        // The workbook behind a chart is no file somebody put there.
        const found = type === 'package' && /(?:^|\/)charts\/[^/]*$/.test(part) ? undefined : LEFT.find(([re]) => re.test(type));
        if (found) leave(found[1], target);
      }
    }
    return kept;
  };

  const mainOf = (): string => {
    const start = relations('').find((r) => r.type === 'officeDocument');
    if (!start) throw new ReadRefusal('damaged');
    return start.target;
  };
  const main = mainOf();

  return {
    main,
    relations,
    xml(part, { words, without } = {}) {
      if (!zip.has(part)) return null;
      return rebuild(zip.text(part), new Set(relations(part).map((r) => r.id).filter((id) => !without?.has(id))), caps, words);
    },
    relationsXml(part, as) {
      const rows = relations(part).map((r) => {
        const said = r.as === 'link' ? r.target : as?.(r);
        const target = said === undefined ? wayTo(part, r.target) : said;
        return target === null ? '' : `<Relationship Id="${escapeValue(r.id)}" Type="${TYPES[r.type] ?? OFFICE}/${r.type}" Target="${escapeValue(target)}"${r.as === 'link' ? ' TargetMode="External"' : ''}/>`;
      });
      return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${PACKAGE_RELATIONS}">${rows.join('')}</Relationships>`;
    },
    picture(part) {
      if (!zip.has(part) || zip.size(part) > caps.pictureBytes) return null;
      return pictureFrom(zip.bytes(part), caps);
    },
    left: (shown) =>
      [...left].flatMap(([what, which]) => {
        if (what === 'macros') return what;
        const size = [...which].filter((part) => !shown?.has(part)).length;
        if (!size) return [];
        const many = LEFT.find(([, one]) => one === what)?.[2] ?? (what === 'picture from the web' ? 'pictures from the web' : what.startsWith('link that') ? 'links that cannot be followed' : undefined);
        return plural(size, what, many);
      })
  };
};

const relsName = (part: string): string => {
  const at = part.lastIndexOf('/') + 1;
  return `${part.slice(0, at)}_rels/${part.slice(at)}.rels`;
};
/** What a part of XML says it is; only Office's own kinds, and none that says it holds macros. */
const contentTypes = (zip: Zip, caps: ReadCaps): ((part: string) => string) => {
  const own = new Map<string, string>();
  if (zip.has('[Content_Types].xml'))
    for (const node of xmlTree(zip.text('[Content_Types].xml'), { caps }).children)
      if (typeof node !== 'string' && node.name === 'Override' && node.attrs.PartName && node.attrs.ContentType) own.set(node.attrs.PartName.replace(/^\/+/, '').toLowerCase(), node.attrs.ContentType);
  return (part) => {
    const type = own.get(part.toLowerCase()) ?? '';
    const macros = /^application\/vnd\.ms-(word|excel|powerpoint)\.(\w+)\.macroEnabled\.(?:main|12)(\+xml)?$/i.exec(type);
    if (macros) return `application/vnd.openxmlformats-officedocument.${macros[1].toLowerCase() === 'word' ? 'wordprocessingml' : macros[1].toLowerCase() === 'excel' ? 'spreadsheetml' : 'presentationml'}.${macros[2]}.main+xml`;
    return /^application\/vnd\.(?:openxmlformats-(?:officedocument|package)|ms-office)\.[\w.+-]+\+xml$/.test(type) ? type : 'application/xml';
  };
};

export interface WashedOffice {
  bytes: Uint8Array;
  left: string[];
}

/** The whole package once more: a file that holds nothing but what this module lets stay. */
export const washOffice = (bytes: Uint8Array, caps: ReadCaps = READ_CAPS): WashedOffice => {
  const zip = openZip(bytes, caps);
  const wash = officeWash(zip, caps);
  const typeOf = contentTypes(zip, caps);
  const out: Record<string, Uint8Array> = {};
  const words = new TextEncoder();
  const types = new Map<string, string>([['rels', 'application/vnd.openxmlformats-package.relationships+xml'], ['xml', 'application/xml']]);
  const overrides: string[] = [];
  /** A picture's name with the ending its bytes ask for; null for one that is none. */
  const named = new Map<string, string | null>();
  const place = (r: KeptRelation): string | null => {
    let name = named.get(r.target);
    if (name !== undefined) return name;
    if (r.as === 'font') {
      name = `${r.target.replace(/\.[^./]*$/, '')}.${/\.odttf$/i.test(r.target) ? 'odttf' : 'fntdata'}`;
      out[name] = zip.bytes(r.target);
      types.set(/odttf$/.test(name) ? 'odttf' : 'fntdata', /odttf$/.test(name) ? 'application/vnd.openxmlformats-officedocument.obfuscatedFont' : 'application/x-fontdata');
    } else {
      const picture = wash.picture(r.target);
      name = picture ? `${r.target.replace(/\.[^./]*$/, '')}.${picture.ending}` : null;
      // Two pictures that differ only in a wrong ending keep apart.
      if (name && out[name]) name = name.replace(/\.(\w+)$/, `-${named.size}.$1`);
      if (picture && name) {
        out[name] = picture.bytes;
        types.set(picture.ending, picture.mime);
      }
    }
    named.set(r.target, name);
    return name;
  };
  const seen = new Set(['']);
  for (const part of seen) {
    const relations = wash.relations(part);
    const targets = new Map(relations.map((r) => [r.id, r.as === 'xml' ? r.target : r.as === 'link' ? '' : place(r)]));
    if (part) {
      out[part] = words.encode(wash.xml(part, { without: new Set([...targets].filter(([, to]) => to === null).map(([id]) => id)) }) ?? '');
      overrides.push(`<Override PartName="/${escapeValue(part)}" ContentType="${escapeValue(typeOf(part))}"/>`);
    }
    if (!relations.length) continue;
    for (const r of relations) if (r.as === 'xml') seen.add(r.target);
    out[relsName(part)] = words.encode(
      wash.relationsXml(part, (r) => {
        const to = targets.get(r.id);
        return to ? wayTo(part, to) : null;
      })
    );
  }
  out['[Content_Types].xml'] = words.encode(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${[...types].map(([ending, type]) => `<Default Extension="${ending}" ContentType="${type}"/>`).join('')}${overrides.join('')}</Types>`
  );
  const { '[Content_Types].xml': first, ...rest } = out;
  return { bytes: zipSync({ '[Content_Types].xml': first, ...rest }, { level: 1 }), left: wash.left() };
};
