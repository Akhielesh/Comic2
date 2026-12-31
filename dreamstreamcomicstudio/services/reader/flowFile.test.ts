// @vitest-environment jsdom
// The words of a document or a book for the assistant and the library: by its headings, with places the reader opens again,
// and places kept from before the reader read these files this way.
import { describe, expect, it, vi } from 'vitest';
import { docx, epub, odt, p } from '../../packages/platform-read/src/words.testkit';
import { FlowDoc } from '../../components/reader/flow/flowDoc';
import type { LibraryFileKind } from '../../shared/library/types';
import { extractFrom } from '../library/text';
import { extractFlowText, readPages } from './flowFile';
import { atToPlace } from './place';
import { readerClient } from './readerClient';

const blob = (data: Uint8Array | string): Blob => {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return Object.assign(new Blob([bytes as BlobPart]), { arrayBuffer: async () => bytes.slice().buffer });
};
const word = docx({
  body: [p('Levels', '<w:pStyle w:val="Heading1"/>'), p('The water stood high.'), p('What next', '<w:pStyle w:val="Heading1"/>'), p('Mend the bridge.')].join(''),
  styles: '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style>'
});
const files: [LibraryFileKind, Uint8Array | string][] = [
  ['docx', word],
  ['odt', odt('<text:h text:outline-level="1">Levels</text:h><text:p>The water stood high.</text:p><text:h text:outline-level="1">What next</text:h><text:p>Mend the bridge.</text:p>')],
  ['rtf', '{\\rtf1\\ansi{\\stylesheet{\\s1 heading 1;}}\\pard\\s1\\outlinelevel0 Levels\\par\\pard The water stood high.\\par\\pard\\s1\\outlinelevel0 What next\\par\\pard Mend the bridge.\\par}'],
  ['html', '<!doctype html><title>x</title><body><nav>Menu</nav><h1>Levels</h1><p>The water stood high.</p><script>steal()</script><h1>What next</h1><p>Mend the bridge.</p>'],
  ['epub', epub({ pages: [['a.xhtml', '<h1>Levels</h1><p>The water stood high.</p>'], ['b.xhtml', '<h1>What next</h1><p>Mend the bridge.</p>']], nav: '<li><a href="a.xhtml">Levels</a></li><li><a href="b.xhtml">What next</a></li>' })]
];

describe('words for the assistant', () => {
  it.each(files)('%s: a section for each heading, each with a place that opens there', async (kind, data) => {
    const file = blob(data);
    const text = await extractFrom(file, { title: 'x', kind });
    expect(text.total).toBe(2);
    expect(text.sections.map((s) => s.label)).toEqual(['Levels', 'What next']);
    expect(text.sections[1].text).toContain('Mend the bridge.');
    expect(text.sections.map((s) => s.text).join(' ')).not.toMatch(/steal|<\w/);
    const client = readerClient(file);
    const doc = new FlowDoc(await readPages(file, kind as 'docx', client), kind === 'epub' ? 'book' : 'doc');
    client.end();
    for (const { at, title } of text.outline) {
      expect(at).toMatch(/^b:/);
      expect(doc.label(atToPlace(at)!)).toBe(title);
    }
  });
  it('every kind is read by the worker, a short web page too, and nothing of it on the page', async () => {
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString');
    const run = vi.fn(async () => ({ chapters: [], outline: [], notes: {}, pictures: {}, left: [] }));
    for (const [kind, data] of files) await readPages(blob(data), kind as 'docx', { run, end: () => undefined } as never);
    expect((run.mock.calls as unknown[][]).map(([job]) => job)).toEqual(files.map(([kind]) => kind));
    await extractFlowText(blob('<p>one</p>'), { title: 'x', kind: 'html' });
    expect(parse).not.toHaveBeenCalled();
  });
  it('gives the range asked for, and the same places every time', async () => {
    const [one, two] = [await extractFlowText(blob(word), { title: 'x', kind: 'docx' }), await extractFlowText(blob(word), { title: 'x', kind: 'docx' }, { from: 1, to: 1 })];
    expect(two.sections).toEqual([one.sections[1]]);
    expect(two.total).toBe(2);
  });
  it('a place kept as so many letters into the words still opens near them', async () => {
    const file = blob(word);
    const client = readerClient(file);
    const doc = new FlowDoc(await readPages(file, 'docx', client), 'doc');
    client.end();
    // "Levels", a gap, "The water stood high.", a gap, and into "What next".
    const spot = doc.spot(atToPlace(`c:${6 + 2 + 21 + 2 + 3}`)!)!;
    expect(doc.leaf(spot.block)?.text).toBe('What next');
    expect(spot.offset).toBe(3);
  });
  it('a file of another kind is not guessed at', async () => {
    await expect(extractFlowText(blob('x'), { title: 'x', kind: 'pdf' })).rejects.toMatchObject({ trouble: 'unsupported' });
  });
});
