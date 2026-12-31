// A Markdown file as blocks: what the reader's worker does with it (the job `markdown` of parsers.ts). It becomes a page
// of words (markdownPage.ts), and that is read as any other page. A picture on the web is only pointed at.
import type { ReadCaps } from '../../packages/platform-read/src/caps';
import { ReadRefusal } from '../../packages/platform-read/src/contract';
import { decodeWords } from '../../packages/platform-read/src/decode';
import { readHtml } from '../../packages/platform-read/src/html';
import { htmlTree } from '../../packages/platform-read/src/htmlTree';
import type { XmlNode } from '../../packages/platform-read/src/xml';
import type { MarkdownPages, WebPicture } from './markdownFile';
import { markdownPage } from './markdownPage';

/** A stand-in the page parser takes for a picture: the head of a PNG, with a number behind it. */
const HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 100, 0, 0, 0, 100, 8, 6, 0, 0, 0];
const SIGN = 'on-the-web:';
const standIn = (n: number): string => `data:image/png;base64,${btoa(String.fromCharCode(...HEAD) + SIGN + n)}`;
const numberIn = (bytes: Uint8Array): number => {
  if (bytes.length > 60) return -1;
  const said = String.fromCharCode(...bytes.subarray(HEAD.length));
  return said.startsWith(SIGN) ? Number(said.slice(SIGN.length)) : -1;
};
const PIXELS = /^\s*(\d{1,4})(?:px)?\s*$/;

/** Puts a stand-in where a picture on the web is meant, and keeps its address. */
const setAside = (root: XmlNode): WebPicture[] => {
  const found: WebPicture[] = [];
  const at = new Map<string, number>();
  const open = [root];
  for (let node = open.pop(); node; node = open.pop()) {
    for (const child of node.children) if (typeof child !== 'string') open.push(child);
    const src = node.name === 'img' ? node.attrs.src?.trim() : undefined;
    if (!src || !/^(?:https?:)?\/\//i.test(src)) continue;
    let url: string;
    try {
      // An address without a lock could be read on its way, and the app's own pages are not allowed to ask for one.
      url = new URL(src.replace(/^(?:http:)?\/\//i, 'https://')).href;
    } catch {
      continue;
    }
    let n = at.get(url);
    if (n === undefined) {
      n = found.length;
      at.set(url, n);
      const width = PIXELS.exec(node.attrs.width ?? '')?.[1];
      found.push({ url, ...(width ? { width: Number(width) } : {}) });
    }
    node.attrs.src = standIn(n);
    // The stand-in has no shape of its own to go by.
    delete node.attrs.width;
    delete node.attrs.height;
  }
  return found;
};

export const markdownBlocks = (bytes: Uint8Array, caps: ReadCaps): MarkdownPages => {
  const source = decodeWords(bytes).text.replace(/^\ufeff/, '');
  if (!source.trim()) throw new ReadRefusal('empty');
  if (source.length > caps.textCharacters) throw new ReadRefusal('too-large');
  let aside: WebPicture[] = [];
  const pages = readHtml(new TextEncoder().encode(markdownPage(source)), caps, (text) => {
    const root = htmlTree(text, caps);
    aside = setAside(root);
    return root;
  });
  const web = new Map<string, WebPicture>();
  for (const [key, { bytes: own }] of Object.entries(pages.pictures)) {
    const picture = aside[numberIn(own)];
    if (picture) web.set(key, picture);
  }
  return { pages, web, source };
};
