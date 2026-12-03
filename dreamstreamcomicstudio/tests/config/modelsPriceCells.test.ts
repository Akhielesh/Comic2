// @vitest-environment node
/**
 * The Models workspace's price cells stay in the colour guards' sight (colourUseGuard.test.ts, sparkGuard.test.ts).
 * The guards see a price only where a listed formatter (priceDetect.ts PRICE_CALLS: tokenPriceText, imagePriceText,
 * observedCostText, …) is called inside the element. A local wrapper (`const price = (m) => tokenPriceText(…).compact`
 * rendered as `{price(m)}`, or a generic `[label, value]` row rendered as `<dd>{value}</dd>`) hid every price cell on
 * the page from both guards, so a hue could have been put on or beside a price for a governed person and both would
 * have passed. So: every formatter call in these files sits inside the JSX that shows it, and each price cell is seen.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { APP_ROOT } from './classLists';
import { costNamesOf, parse, PRICE_CALLS, priceIn } from './priceDetect';

/** Each file, the tag of its price cells, and how many there are. */
const FILES: Record<string, { tag: string; cells: number; what: string }> = {
  'components/models/LanguageModels.tsx': { tag: 'td|dd', cells: 4, what: 'input and output in the table and on a phone' },
  'components/models/ImageModels.tsx': { tag: 'dd', cells: 2, what: 'the reference price and the observed provider cost' },
  'components/ModelLibrary.tsx': { tag: 'dd', cells: 4, what: 'input and output in the detail and compare dialogs' },
  'components/models/PricePerformance.tsx': { tag: 'span', cells: 1, what: 'the output price beside each bar' }
};

const load = (rel: string) => {
  const sf = parse(readFileSync(path.join(APP_ROOT, rel), 'utf8'), rel);
  return { sf, costNames: costNamesOf(sf) };
};

const insideJsx = (node: ts.Node): boolean => {
  for (let n: ts.Node | undefined = node.parent; n && !ts.isSourceFile(n); n = n.parent) {
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) return true;
  }
  return false;
};

describe('Models workspace price cells', () => {
  for (const [rel, { tag, cells, what }] of Object.entries(FILES)) {
    it(`${rel}: every price formatter is called where it is shown`, () => {
      const { sf } = load(rel);
      const hidden: string[] = [];
      const visit = (n: ts.Node) => {
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && PRICE_CALLS.has(n.expression.text) && !insideJsx(n)) {
          hidden.push(`${n.expression.text}() at line ${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`);
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
      expect(hidden).toEqual([]);
    });

    it(`${rel}: the guards see a price in each price cell (${what})`, () => {
      const { sf, costNames } = load(rel);
      const tags = new Set(tag.split('|'));
      let seen = 0;
      const visit = (n: ts.Node) => {
        if (ts.isJsxElement(n) && tags.has(n.openingElement.tagName.getText(sf)) && priceIn(n, sf, costNames)) seen++;
        ts.forEachChild(n, visit);
      };
      visit(sf);
      expect(seen).toBe(cells);
    });
  }
});
