import { describe, expect, it } from 'vitest';
import { odtText, readOdt } from './odt.js';
import { allLines, lines, odt, png } from './words.testkit.js';

const read = (...how: Parameters<typeof odt>) => readOdt(odt(...how));
const said = (...how: Parameters<typeof odt>): string[] => allLines(read(...how));
const para = (words: string, style = ''): string => `<text:p${style ? ` text:style-name="${style}"` : ''}>${words}</text:p>`;
const textStyle = (name: string, props: string): string => `<style:style style:name="${name}" style:family="text"><style:text-properties ${props}/></style:style>`;

describe('an OpenDocument text', () => {
  it('reads words, spaces, looks, links and headings', () => {
    const pages = read(
      `<text:h text:outline-level="1">One</text:h>${para('A <text:span text:style-name="T1">bold</text:span><text:s text:c="2"/>and<text:tab/><text:span text:style-name="T2">raised</text:span><text:line-break/><text:a xlink:href="https://example.org/">out</text:a> <text:a xlink:href="#there">in</text:a> <text:a xlink:href="vnd.sun.star.script:x">no</text:a>')}<text:h text:outline-level="2"><text:bookmark text:name="there"/>Two</text:h>`,
      { auto: textStyle('T1', 'fo:font-weight="bold"') + textStyle('T2', 'style:text-position="super 58%"'), meta: '<dc:title>Notes</dc:title><meta:initial-creator>A. Field</meta:initial-creator>' }
    );
    expect(allLines(pages, true)).toEqual(['1 h1: One', '2 p: A {bold|bold} \u00a0and\t{shift=up|raised}\n{link=https://example.org/|out} {to=3|in} no', '3 h2: Two']);
    expect([pages.title, pages.author, pages.outline.map((o) => `${o.depth} ${o.title}`)]).toEqual(['Notes', 'A. Field', ['0 One', '1 Two']]);
  });

  it('counts lists inside lists, goes on where it says so and numbers headings', () => {
    const levels = '<text:list-level-style-number text:level="1" style:num-format="1" style:num-suffix="."/><text:list-level-style-number text:level="2" style:num-format="a" style:num-suffix=")" text:display-levels="2"/>';
    const item = (words: string, inner = '', attrs = ''): string => `<text:list-item ${attrs}>${para(words)}${inner}</text:list-item>`;
    expect(
      said(
        `<text:list text:style-name="L1">${item('a', `<text:list>${item('b')}${item('c')}</text:list>`)}${item('d', `<text:list>${item('e')}</text:list>`)}</text:list>${para('between')}<text:list text:style-name="L1" text:continue-numbering="true">${item('f')}${item('g', '', 'text:start-value="9"')}</text:list><text:list text:style-name="L1">${item('h')}</text:list><text:list text:style-name="L2">${item('dot')}</text:list><text:h text:outline-level="1">H</text:h><text:h text:outline-level="2">I</text:h>`,
        {
          auto: `<text:list-style style:name="L1">${levels}</text:list-style><text:list-style style:name="L2"><text:list-level-style-bullet text:level="1" text:bullet-char="•"/></text:list-style>`,
          styles: '<text:outline-style style:name="Outline"><text:outline-level-style text:level="1" style:num-format="1"/><text:outline-level-style text:level="2" style:num-format="1" text:display-levels="2"/></text:outline-style>'
        }
      )
    ).toEqual(['1. a', '  1.a) b', '  1.b) c', '2. d', '  2.a) e', 'p: between', '3. f', '9. g', '1. h', '- dot', 'h1: 1 H', 'h2: 1.1 I']);
  });

  it('keeps the number of a line nobody has written on yet, and says what was ticked and chosen in a form', () => {
    const level = '<text:list-level-style-number text:level="1" style:num-format="1" style:num-suffix="."/>';
    const mark = (type: string, facts: [string, string][]): string => `<field:fieldmark field:type="vnd.oasis.opendocument.field.${type}">${facts.map(([n, v]) => `<field:param field:name="${n}" field:value="${v}"/>`).join('')}</field:fieldmark>`;
    const form = `${mark('FORMCHECKBOX', [['Checkbox_Checked', 'true']])} yes ${mark('FORMCHECKBOX', [])} no ${mark('FORMDROPDOWN', [['Dropdown_ListEntry', 'Monthly'], ['Dropdown_ListEntry', 'Weekly'], ['Dropdown_Selected', '1']])}`;
    expect(said(`<text:list text:style-name="L1">${['a', '', 'c'].map((w) => `<text:list-item>${para(w)}</text:list-item>`).join('')}</text:list>${para(form)}`, { auto: `<text:list-style style:name="L1">${level}</text:list-style>` })).toEqual(['1. a', '2. ', '3. c', 'p: \u2611 yes \u2610 no Weekly']);
  });

  it('reads tables, notes, frames, pictures and pages', () => {
    const cell = (words: string, attrs = ''): string => `<table:table-cell ${attrs}>${para(words)}</table:table-cell>`;
    const pages = read(
      `<table:table><table:table-column table:number-columns-repeated="2" table:style-name="C"/><table:table-header-rows><table:table-row>${cell('A')}${cell('B')}</table:table-row></table:table-header-rows><table:table-row>${cell('wide', 'table:number-columns-spanned="2"')}<table:covered-table-cell/></table:table-row></table:table>${para('With a note<text:note text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body><text:p>Said below.</text:p></text:note-body></text:note>.<draw:frame svg:width="2.54cm" svg:height="1in"><draw:image xlink:href="Pictures/a.png"/><svg:desc>A hill</svg:desc></draw:frame>')}${para('next', 'P1')}${para('<draw:frame><draw:text-box><text:p>In a box</text:p></draw:text-box></draw:frame>')}`,
      { auto: '<style:style style:name="C" style:family="table-column"><style:table-column-properties style:column-width="1in"/></style:style><style:style style:name="P1" style:family="paragraph"><style:paragraph-properties fo:break-before="page" fo:text-align="center"/></style:style>', more: [{ name: 'Pictures/a.png', data: png(10, 10) }] }
    );
    expect(allLines(pages)).toEqual(['table 96,96', '  head [A] [B]', '  row [>2 wide]', 'p: With a note{shift=up note=f1|1}.', 'picture Pictures/a.png 96x96 "A hill"', 'page', 'p center: next', 'p: In a box']);
    expect(lines(pages.notes.f1, true)).toEqual(['f1.1 p: Said below.']);
  });

  it('shows changes as the final text, counts them, and refuses a locked file', () => {
    const pages = read(`<text:tracked-changes><text:changed-region><text:deletion><text:p>gone</text:p></text:deletion></text:changed-region></text:tracked-changes>${para('Kept<text:change/> words<office:annotation><text:p>hm</text:p></office:annotation>.')}`);
    expect(allLines(pages)).toEqual(['p: Kept words.']);
    expect(pages.left).toEqual(['1 tracked change, shown as accepted', '1 comment']);
    expect(() => read(para('x'), { more: [{ name: 'META-INF/manifest.xml', data: '<manifest:manifest xmlns:manifest="m"><manifest:file-entry><manifest:encryption-data/></manifest:file-entry></manifest:manifest>' }] })).toThrow(expect.objectContaining({ code: 'password' }));
  });

  it('gives the same ids every time and its words with places', () => {
    const file = odt(`<text:h text:outline-level="1">One</text:h>${para('Words.')}`);
    expect(readOdt(file)).toEqual(readOdt(file));
    expect(odtText(file).sections).toEqual([{ index: 0, label: 'One', at: 'b:1', text: 'One\n\nWords.' }]);
  });
});
