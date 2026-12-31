// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { READ_CAPS } from './caps.js';
import { ReadRefusal } from './contract.js';
import { HTML_ENTITIES } from './entities.js';
import { childOf, childrenOf, findNode, readXml, textOf, xmlReader, xmlTree, type XmlOptions } from './xml.js';

const heard = (xml: string, options?: XmlOptions): string => {
  const said: string[] = [];
  readXml(xml, { open: (name, attrs) => said.push(`<${name}${Object.keys(attrs).map((k) => ` ${k}=${attrs[k]}`).join('')}>`), close: (name) => said.push(`</${name}>`), text: (t) => said.push(t) }, options);
  return said.join('');
};
const refusal = (work: () => unknown): string => {
  try {
    work();
  } catch (error) {
    if (error instanceof ReadRefusal) return error.code;
    throw error;
  }
  return 'read';
};

describe('readXml', () => {
  it('names elements without their prefix and attributes both ways', () => {
    expect(heard('<w:p w:val="1"><w:t xml:space="preserve"> a &amp; b </w:t><w:br/></w:p>')).toBe('<p w:val=1 val=1><t xml:space=preserve space=preserve> a & b </t><br></br></p>');
  });
  it('keeps an attribute without a prefix over one that has it', () => {
    let seen: (string | undefined)[] = [];
    readXml('<p:sldId r:id="rId2" id="256"/>', { open: (_n, a) => { seen = [a.id, a['r:id'], a.toString as unknown as string | undefined]; } });
    expect(seen).toEqual(['256', 'rId2', undefined]);
  });
  it('gives CDATA as words, and says nothing of comments and instructions', () => {
    expect(heard('<?xml version="1.0"?><!-- no --><a><![CDATA[<b> & c]]><?php echo 1 ?></a>')).toBe('<a><b> & c</a>');
  });
  it('replaces only its own five entities: what a file defines stands for nothing', () => {
    const laughs = `<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol">${Array.from({ length: 9 }, (_, i) => `<!ENTITY lol${i + 1} "${`&lol${i || ''};`.repeat(10)}">`).join('')}]><a>&lol9;</a>`;
    const said = heard(laughs);
    expect(said.length).toBeLessThan(40);
    expect(heard('<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a b="&x;">&x;</a>')).toBe('<a b=&x;>&x;</a>');
  });
  it('knows the names a web page may use only when it is told to', () => {
    expect(heard('<p>a&nbsp;b&eacute;&mdash;</p>', { entities: HTML_ENTITIES })).toBe('<p>a\u00a0b\u00e9\u2014</p>');
    expect(heard('<p>&nbsp;</p>')).toBe('<p>&nbsp;</p>');
  });
  it('refuses what is nested or repeated past the limits', () => {
    expect(refusal(() => heard('<a>'.repeat(5000)))).toBe('unsafe');
    expect(refusal(() => heard(`<a>${'<b/>'.repeat(200)}</a>`, { caps: { ...READ_CAPS, xmlNodes: 100 } }))).toBe('too-large');
  });
  it('refuses what stops in the middle or is not XML, unless it is asked to forgive', () => {
    for (const bad of ['', '<a><b></a>', '<a>words', '<a', 'words', '<a b=c/>']) expect(refusal(() => heard(bad))).toBe('damaged');
    expect(heard('<a><b>words</a>', { forgive: true })).toContain('words');
    expect(heard('<a><b>words', { forgive: true })).toBe('<a><b>words</b></a>');
  });
  it('reads a part that comes in pieces, cut anywhere', () => {
    const xml = '<s:row r="1"><s:c t="s"><s:v>12 &amp; 13 é</s:v></s:c></s:row>';
    for (let cut = 1; cut < xml.length; cut += 1) {
      let words = '';
      const reader = xmlReader({ text: (t) => { words += t; } });
      reader.write(xml.slice(0, cut));
      reader.write(xml.slice(cut));
      reader.end();
      expect(words).toBe('12 & 13 é');
    }
  });
});

describe('xmlTree', () => {
  it('is a small part as a tree', () => {
    const tree = xmlTree('<Relationships><Relationship Id="rId1" Target="a.xml"/><Relationship Id="rId2" Target="b.xml">x<i>y</i></Relationship></Relationships>');
    expect(childrenOf(tree, 'Relationship').map((r) => r.attrs.Target)).toEqual(['a.xml', 'b.xml']);
    expect(textOf(tree)).toBe('xy');
    expect(textOf(findNode(tree, 'i'))).toBe('y');
    expect(childOf(tree, 'nothing')).toBeUndefined();
  });
});
