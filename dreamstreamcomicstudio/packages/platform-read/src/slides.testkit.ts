// Small slides built from their parts, honest and hostile, for the tests of pptxText.ts and wash.ts.
import { makeZip, type Part } from './zip.testkit.js';

export const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
export type Rel = readonly [id: string, type: string, target: string, outside?: boolean];
export const rels = (rows: readonly Rel[]): string =>
  `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rows.map(([id, type, target, outside]) => `<Relationship Id="${id}" Type="${type.includes(':') ? type : `${OFFICE}/${type}`}" Target="${target}"${outside ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;

const EMU = 9525;
export type At = readonly [x: number, y: number, w: number, h: number];
export const xfrm = ([x, y, w, h]: At, tag = 'a:xfrm', attrs = ''): string => `<${tag}${attrs}><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></${tag}>`;
/** A paragraph: plain words, or runs of its own. */
export const para = (inner: string, props = ''): string => `<a:p>${props}${inner.startsWith('<') || !inner ? inner : run(inner)}</a:p>`;
export const run = (text: string, props = ''): string => `<a:r>${props ? `<a:rPr ${props}</a:rPr>` : ''}<a:t>${text}</a:t></a:r>`;
let ids = 10;
export const box = (paras: string, at?: At, how: { ph?: string; descr?: string; hidden?: boolean; sp?: string } = {}): string => {
  ids += 1;
  return `<p:sp><p:nvSpPr><p:cNvPr id="${ids}" name="Box ${ids}"${how.descr ? ` descr="${how.descr}"` : ''}${how.hidden ? ' hidden="1"' : ''}/><p:cNvSpPr/><p:nvPr>${how.ph ? `<p:ph ${how.ph}/>` : ''}</p:nvPr></p:nvSpPr><p:spPr>${at ? xfrm(at) : ''}${how.sp ?? ''}</p:spPr>${paras ? `<p:txBody><a:bodyPr/><a:lstStyle/>${paras.startsWith('<') ? paras : para(paras)}</p:txBody>` : ''}</p:sp>`;
};
export const title = (text: string): string => box(text, undefined, { ph: 'type="title"' });
export const picture = (id: string, at: At, descr = '', more = ''): string => {
  ids += 1;
  return `<p:pic><p:nvPicPr><p:cNvPr id="${ids}" name="Picture ${ids}"${descr ? ` descr="${descr}"` : ''}/><p:cNvPicPr/><p:nvPr>${more}</p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="${id}"/></p:blipFill><p:spPr>${xfrm(at)}</p:spPr></p:pic>`;
};
export const frame = (uri: string, inner: string, at: At): string => {
  ids += 1;
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${ids}" name="Frame ${ids}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${xfrm(at, 'p:xfrm')}<a:graphic><a:graphicData uri="${uri}">${inner}</a:graphicData></a:graphic></p:graphicFrame>`;
};
export const group = (at: At, inner: string, child: At = at): string =>
  `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="900" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="${at[0] * EMU}" y="${at[1] * EMU}"/><a:ext cx="${at[2] * EMU}" cy="${at[3] * EMU}"/><a:chOff x="${child[0] * EMU}" y="${child[1] * EMU}"/><a:chExt cx="${child[2] * EMU}" cy="${child[3] * EMU}"/></a:xfrm></p:grpSpPr>${inner}</p:grpSp>`;

export interface SlideParts {
  body: string;
  rels?: readonly Rel[];
  notes?: string;
  hidden?: boolean;
}
export interface DeckParts {
  slides: readonly SlideParts[];
  core?: string;
  /** Inside `p:presentation`, after its size. */
  more?: string;
  rels?: readonly Rel[];
  parts?: readonly Part[];
}
const tree = (inner: string): string => `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${inner}</p:spTree></p:cSld>`;

/** A slide is 1280 by 720 here. Its layout has a title across the top and a body under it. */
export const pptx = (deck: DeckParts): Uint8Array =>
  makeZip([
    { name: '[Content_Types].xml', data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml"/></Types>` },
    { name: '_rels/.rels', data: rels([['rId1', 'officeDocument', 'ppt/presentation.xml'], ['rId2', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml'], ['rId3', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail', 'docProps/thumbnail.jpeg']]) },
    { name: 'docProps/core.xml', data: `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">${deck.core ?? ''}</cp:coreProperties>` },
    {
      name: 'ppt/presentation.xml',
      data: `${HEAD}<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rMaster"/></p:sldMasterIdLst><p:sldIdLst>${deck.slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rSlide${i + 1}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${1280 * EMU}" cy="${720 * EMU}"/>${deck.more ?? ''}</p:presentation>`
    },
    { name: 'ppt/_rels/presentation.xml.rels', data: rels([['rMaster', 'slideMaster', 'slideMasters/slideMaster1.xml'], ...deck.slides.map((_, i): Rel => [`rSlide${i + 1}`, 'slide', `slides/slide${i + 1}.xml`]), ...(deck.rels ?? [])]) },
    { name: 'ppt/slideMasters/slideMaster1.xml', data: `${HEAD}<p:sldMaster ${NS}>${tree(box('Master title', [80, 40, 1120, 100], { ph: 'type="title"' }) + box('Master text', [80, 180, 1120, 460], { ph: 'type="body" idx="1"' }))}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:sldMaster>` },
    { name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', data: rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml']]) },
    { name: 'ppt/slideLayouts/slideLayout1.xml', data: `${HEAD}<p:sldLayout ${NS}>${tree(box('', undefined, { ph: 'type="title"' }) + box('', undefined, { ph: 'idx="1"' }) + box('', [700, 180, 500, 460], { ph: 'idx="2"' }))}</p:sldLayout>` },
    { name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]) },
    {
      name: 'ppt/theme/theme1.xml',
      data: `${HEAD}<a:theme ${NS} name="Plain"><a:themeElements><a:clrScheme name="x">${['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'].map((n, i) => `<a:${n}><a:srgbClr val="${['000000', 'FFFFFF'][i] ?? '336699'}"/></a:${n}>`).join('')}</a:clrScheme><a:fontScheme name="x"><a:majorFont><a:latin typeface="Calibri"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`
    },
    ...deck.slides.flatMap((s, i): Part[] => [
      { name: `ppt/slides/slide${i + 1}.xml`, data: `${HEAD}<p:sld ${NS}${s.hidden ? ' show="0"' : ''}>${tree(s.body)}</p:sld>` },
      { name: `ppt/slides/_rels/slide${i + 1}.xml.rels`, data: rels([['rLayout', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ...(s.notes ? [['rNotes', 'notesSlide', `../notesSlides/notesSlide${i + 1}.xml`] as Rel] : []), ...(s.rels ?? [])]) },
      ...(s.notes ? [{ name: `ppt/notesSlides/notesSlide${i + 1}.xml`, data: `${HEAD}<p:notes ${NS}>${tree(box('', undefined, { ph: 'type="sldImg"' }) + box(s.notes, undefined, { ph: 'type="body" idx="1"' }) + box('7', undefined, { ph: 'type="sldNum" idx="5"' }))}</p:notes>` }] : [])
    ]),
    ...(deck.parts ?? [])
  ]);

export const chartXml = (name: string, categories: readonly string[], series: Readonly<Record<string, readonly number[]>>, more = ''): string =>
  `${HEAD}<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" ${NS}><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:p>${run(name)}</a:p></c:rich></c:tx></c:title><c:plotArea><c:barChart><c:barDir val="col"/>${Object.entries(series)
    .map(
      ([label, values], i) =>
        `<c:ser><c:idx val="${i}"/><c:tx><c:strRef><c:f>Sheet1!$B$1</c:f><c:strCache><c:pt idx="0"><c:v>${label}</c:v></c:pt></c:strCache></c:strRef></c:tx><c:cat><c:strRef><c:strCache>${categories.map((c, k) => `<c:pt idx="${k}"><c:v>${c}</c:v></c:pt>`).join('')}</c:strCache></c:strRef></c:cat><c:val><c:numRef><c:numCache>${values.map((v, k) => `<c:pt idx="${k}"><c:v>${v}</c:v></c:pt>`).join('')}</c:numCache></c:numRef></c:val></c:ser>`
    )
    .join('')}</c:barChart></c:plotArea></c:chart>${more}</c:chartSpace>`;
