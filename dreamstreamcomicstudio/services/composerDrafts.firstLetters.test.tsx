// The first letters typed in a message box (services/composerDrafts.ts). React starts a store subscription a moment
// after the box is on screen; on a busy phone a letter can come in between. No act() here: it would close that gap.
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { useComposerDraft } from './composerDrafts';

const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
let before: boolean | undefined;
let host: HTMLElement;
let root: Root;

beforeEach(() => {
  before = env.IS_REACT_ACT_ENVIRONMENT;
  env.IS_REACT_ACT_ENVIRONMENT = false;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  root.unmount();
  await new Promise((r) => setTimeout(r, 0));
  host.remove();
  env.IS_REACT_ACT_ENVIRONMENT = before;
});

const Box: React.FC<{ sent: string[] }> = ({ sent }) => {
  const { draft, setText } = useComposerDraft({ owner: 'acct-a', surface: 'chat', id: 'first-letters' });
  return <textarea value={draft.text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => void (e.key === 'Enter' && draft.text && sent.push(draft.text))} />;
};

/** One key as the browser sends it: the letter goes after what the box shows. */
const type = (box: HTMLTextAreaElement, letter: string) => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, box.value + letter);
  box.dispatchEvent(new Event('input', { bubbles: true }));
};

it('letters typed the moment the box appears are all there, and Enter sends them', async () => {
  const sent: string[] = [];
  const shown = new Promise<HTMLTextAreaElement>((resolve) =>
    new MutationObserver((_, seen) => {
      const box = host.querySelector('textarea');
      if (!box) return;
      seen.disconnect();
      resolve(box);
    }).observe(host, { childList: true, subtree: true })
  );
  root.render(<Box sent={sent} />);
  const box = await shown;
  type(box, 'h');
  type(box, 'i');
  expect(box.value).toBe('hi');
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(sent).toEqual(['hi']);
});
