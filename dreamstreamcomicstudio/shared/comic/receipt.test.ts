import { describe, expect, it } from 'vitest';
import { makeSampleDoc } from '../../components/comicstudio/board/__fixtures__/sampleDoc';
import { getRender, normalizeDoc, type ComicDoc, type Msg, type Page } from './doc';
import { applyOps, type DocOp } from './ops';
import {
  buildReceipt,
  drawWords,
  normalizeReceipt,
  receiptHeadline,
  receiptItemState,
  receiptShows,
  receiptUndoLabel,
  restoreOp,
  RECEIPT_LIMITS,
  type ReceiptCommit,
  type ReceiptItem
} from './receipt';

// A Director turn over the synthetic sample comic: director() records a commit the way the server's watcher does,
// user() is the creator editing meanwhile (applied, never recorded).
const turnOn = (start: ComicDoc) => {
  let doc = start;
  const commits: ReceiptCommit[] = [];
  return {
    director(ops: DocOp[], exact = true) {
      commits.push({ before: doc, ops, ...(exact ? {} : { exact: false }) });
      doc = applyOps(doc, ops, 1);
    },
    user(ops: DocOp[]) {
      doc = applyOps(doc, ops, 1);
    },
    get doc() {
      return doc;
    },
    commits
  };
};

const sample = (): ComicDoc => normalizeDoc(makeSampleDoc());
const only = (start: ComicDoc, ops: DocOp[]): { item: ReceiptItem; doc: ComicDoc } => {
  const t = turnOn(start);
  t.director(ops);
  const receipt = buildReceipt({ commits: t.commits, doc: t.doc });
  expect(receipt?.items).toHaveLength(1);
  return { item: receipt!.items[0], doc: t.doc };
};
const apply = (doc: ComicDoc, ops: DocOp[] | undefined): ComicDoc => applyOps(doc, ops || [], 2);

describe('buildReceipt — one golden item per tool kind', () => {
  it('update_brief: one short field reads its new value; undo and check are the two values', () => {
    const { item } = only(sample(), [{ op: 'brief', patch: { title: 'The Spice Run' } }]);
    expect(item).toEqual({
      id: 'brief',
      kind: 'story',
      target: 'Story',
      label: 'Title is now “The Spice Run”',
      undoable: true,
      undo: [{ op: 'brief', patch: { title: 'The Saffron Thief' } }],
      check: [{ op: 'brief', patch: { title: 'The Spice Run' } }]
    });
  });

  it('update_brief: several fields read as a list', () => {
    const { item } = only(sample(), [{ op: 'brief', patch: { genre: 'Heist', tone: 'Playful' } }]);
    expect(item.label).toBe('Updated the genre and tone');
    expect(item.undo).toEqual([{ op: 'brief', patch: { genre: 'Crime drama', tone: 'Warm, tense' } }]);
  });

  it('add_notes: one note is quoted, several are counted; undo restores the list', () => {
    expect(only(sample(), [{ op: 'note_add', text: 'No talking animals' }]).item).toMatchObject({ id: 'notes', kind: 'notes', target: 'Notes', label: 'Noted “No talking animals”', undoable: true });
    const { item } = only(sample(), [
      { op: 'note_add', text: 'Night scenes in blue' },
      { op: 'note_add', text: 'Maya never cries' }
    ]);
    expect(item.label).toBe('Added 2 notes');
    expect(item.undo).toEqual([{ op: 'brief', patch: { notes: ['No gore', 'Ends on a cliffhanger'] } }]);
  });

  it('set_format: a page count reads as the new count', () => {
    expect(only(sample(), [{ op: 'format', patch: { pageCount: 8 } }]).item).toMatchObject({ kind: 'format', target: 'Format', label: 'Now 8 pages', undoable: true });
    expect(only(sample(), [{ op: 'format', patch: { kind: 'manga' } }]).item.label).toBe('Now a manga');
  });

  it('set_settings: names what changed, never an amount', () => {
    const { item } = only(sample(), [{ op: 'settings', patch: { budgetUsd: 12.5, confirm: 'always' } }]);
    expect(item.label).toBe('Updated when to ask before spending and the budget');
    expect(item.label).not.toMatch(/\$|\d/);
  });

  it('upsert_character (new): "Added Leo", undone by removing him', () => {
    const { item } = only(sample(), [{ op: 'character', id: 'ch_leo', patch: { name: 'Leo', tier: 'support', look: { summary: 'A boy with a kite' } } }]);
    expect(item).toMatchObject({ id: 'character:ch_leo', kind: 'cast', target: 'Cast', label: 'Added Leo', undoable: true });
    expect(item.undo).toEqual([{ op: 'character_remove', id: 'ch_leo' }]);
    expect(item.check?.[0]).toMatchObject({ op: 'character', id: 'ch_leo', patch: { name: 'Leo' } });
  });

  it('upsert_character (edit): one look detail reads its new value', () => {
    const d = sample();
    const maya = d.cast[0];
    const { item } = only(d, [{ op: 'character', id: 'ch_maya', patch: { look: { ...maya.look, outfit: 'red jacket' } } }]);
    expect(item).toMatchObject({ kind: 'cast', target: 'Cast', label: 'Maya’s outfit is now “red jacket”', undoable: true });
  });

  it('upsert_character (rename) and photos', () => {
    expect(only(sample(), [{ op: 'character', id: 'ch_arjun', patch: { name: 'Arun' } }]).item.label).toBe('Arjun is now called Arun');
    const { item } = only(sample(), [{ op: 'ref_add', owner: { kind: 'character', id: 'ch_arjun' }, ref: { path: 'u/proj/refs/arjun.jpg', source: 'upload', at: 5 } }]);
    expect(item).toMatchObject({ id: 'character:ch_arjun', label: 'Added 1 photo of Arjun', undoable: true });
    expect(item.undo).toEqual([{ op: 'ref_remove', owner: { kind: 'character', id: 'ch_arjun' }, path: 'u/proj/refs/arjun.jpg' }]);
  });

  it('remove_character: "Removed Arjun", undone with his panels', () => {
    const { item } = only(sample(), [{ op: 'character_remove', id: 'ch_arjun' }]);
    expect(item).toMatchObject({ id: 'character:ch_arjun', label: 'Removed Arjun', undoable: true });
    expect(item.undo?.[0]).toMatchObject({ op: 'character', id: 'ch_arjun', patch: { name: 'Arjun' }, index: 1 });
    expect(item.undo?.some((op) => op.op === 'panel')).toBe(true);
  });

  it('upsert_place and remove_place', () => {
    expect(only(sample(), [{ op: 'place', id: 'pl_docks', patch: { name: 'Docks', look: 'Wet planks' } }]).item).toMatchObject({ kind: 'place', target: 'Places', label: 'Added Docks', undoable: true });
    expect(only(sample(), [{ op: 'place_remove', id: 'pl_market' }]).item.label).toBe('Removed Spice market');
  });

  it('set_style: the new style by name; the colour mode it brings is its own item', () => {
    const t = turnOn(sample());
    t.director([
      { op: 'style', patch: { name: 'Noir', spec: 'Ink and shadow', presetId: undefined } },
      { op: 'format', patch: { colorMode: 'bw' } }
    ]);
    const r = buildReceipt({ commits: t.commits, doc: t.doc })!;
    expect(r.items.map((i) => [i.target, i.label])).toEqual([
      ['Style', 'Style is now “Noir”'],
      ['Format', 'Updated the colour']
    ]);
  });

  it('edit_panel_text / set_line: who now says what, on the page', () => {
    const { item } = only(sample(), [{ op: 'line', pageId: 'pg_2', panelId: 'pg_2_p2', id: 'pg_2_l2', patch: { text: 'Not this time.' } }]);
    expect(item).toMatchObject({ id: 'page:pg_2', kind: 'page', target: 'Page 2', label: 'Maya now whispers “Not this time.”', undoable: true });
    expect(item.undo).toEqual([{ op: 'line', pageId: 'pg_2', panelId: 'pg_2_p2', id: 'pg_2_l2', patch: { text: 'Just one more…' } }]);
  });

  it('several lines in one panel are counted; a caption reads as a caption', () => {
    const { item } = only(sample(), [
      { op: 'line', pageId: 'pg_2', panelId: 'pg_2_p3', id: 'pg_2_l3', patch: { text: 'Stop her!' } },
      { op: 'line', pageId: 'pg_2', panelId: 'pg_2_p3', id: 'pg_2_l4', patch: { text: 'Maya, wait.' } }
    ]);
    expect(item.label).toBe('2 lines changed in panel 3');
    expect(only(sample(), [{ op: 'line', pageId: 'pg_2', panelId: 'pg_2_p1', id: 'pg_2_l1', patch: { text: 'Dawn.' } }]).item.label).toBe('The caption now reads “Dawn.”');
  });

  it('balloons and balloon styles', () => {
    expect(only(sample(), [{ op: 'balloon', pageId: 'pg_1', lineId: 'pg_1_l1', patch: { x: 0.5 } }]).item).toMatchObject({ target: 'Page 1', label: 'Balloons moved', undoable: true });
    expect(only(sample(), [{ op: 'line_style', pageId: 'pg_1', lineIds: ['pg_1_l2'], patch: { shape: 'cloud' } }]).item.label).toBe('Balloon style changed');
  });

  it('an added page is taken out again by its Undo, and Do it again adds it back', () => {
    const { item, doc } = only(sample(), [{ op: 'page_insert', id: 'pg_new', after: 6, patch: { summary: 'The quiet dock' } }]);
    expect(item).toMatchObject({ id: 'page:pg_new', target: 'Page 7', label: 'Added page 7', undoable: true });
    expect(receiptItemState(doc, item)).toBe('live');
    const undone = apply(doc, item.undo);
    expect(undone.pages.map((p) => p.id)).toEqual(sample().pages.map((p) => p.id));
    // Taken out, not thrown away: there was nothing on it, so nothing goes to Trash.
    expect(undone.trash ?? []).toEqual(sample().trash ?? []);
    expect(receiptItemState(undone, item)).toBe('undone');
    const again = apply(undone, item.check);
    expect(again.pages[6]).toEqual(doc.pages[6]);
    expect(receiptItemState(again, item)).toBe('live');
  });

  it('an added page that was drawn or written on since is never taken out', () => {
    const { item, doc } = only(sample(), [{ op: 'page_insert', id: 'pg_new', after: 6 }]);
    const drawnSince = { ...doc, pages: doc.pages.map((p) => (p.id === 'pg_new' ? { ...p, render: { status: 'ready', history: [], asset: { path: 'u/proj/pages/new.webp', source: 'generated', at: 3 } } } : p)) } as ComicDoc;
    expect(receiptItemState(drawnSince, item)).toBe('changed');
    expect(receiptItemState(apply(doc, [{ op: 'page', id: 'pg_new', patch: { summary: 'Mine' } }]), item)).toBe('changed');
  });

  it('a page put back in Trash by Do it again can be undone again, whenever the server says it was deleted', () => {
    const { item, doc } = only(sample(), [{ op: 'page_delete', id: 'pg_2', deletedAt: 9 }]);
    const later = applyOps(apply(doc, item.undo), item.check!.map((op) => (op.op === 'page_delete' ? { ...op, deletedAt: 5000 } : op)), 3);
    expect(receiptItemState(later, item)).toBe('live');
    // Another page deleted after it changes nothing about this one.
    expect(receiptItemState(apply(later, [{ op: 'page_delete', id: 'pg_3', deletedAt: 6000 }]), item)).toBe('live');
  });

  it('delete_page moves it to the trash and is undone by restoring it', () => {
    const { item, doc } = only(sample(), [{ op: 'page_delete', id: 'pg_2', deletedAt: 9 }]);
    expect(item).toMatchObject({ id: 'page:pg_2', target: 'Page 2', label: 'Moved page 2 to the trash', undoable: true });
    const undone = apply(doc, item.undo);
    expect(undone.pages.find((p) => p.id === 'pg_2')?.n).toBe(2);
  });

  it('reorder, lettering and the plan status', () => {
    const order = sample().pages.map((p) => p.id);
    expect(only(sample(), [{ op: 'pages_reorder', order: [order[1], order[0], ...order.slice(2)] }]).item).toMatchObject({ target: 'Pages', label: 'Put the pages in a new order', undoable: true });
    expect(only(sample(), [{ op: 'letter_style', patch: { presetId: 'storybook' } }]).item).toMatchObject({ target: 'Lettering', label: 'Changed the lettering style', undoable: true });
  });

  it('plan_pages: "Planned 3 pages", never undoable from the receipt (a written plan is server work)', () => {
    const start = normalizeDoc({ ...makeSampleDoc(), pages: [] });
    const pages = sample().pages.slice(0, 3);
    const { item } = only(start, [
      { op: 'pages', pages },
      { op: 'plan_status', status: 'draft' }
    ]);
    expect(item).toMatchObject({ id: 'plan', kind: 'plan', target: 'Plan', label: 'Planned 3 pages', undoable: false });
  });

  it('revise_pages: "Rewrote page 2"', () => {
    const d = sample();
    const pages: Page[] = d.pages.map((p) => (p.id === 'pg_2' ? { ...p, summary: 'A chase over the rooftops' } : p));
    expect(only(d, [{ op: 'pages', pages }]).item.label).toBe('Rewrote page 2');
  });

  it('drawings: first drawings group into one item; a redraw offers its previous version', () => {
    const d = sample();
    const r = buildReceipt({
      commits: [],
      doc: d,
      draws: [
        { target: { kind: 'page', id: 'pg_2' } },
        { target: { kind: 'cover' } },
        { target: { kind: 'sheet', id: 'ch_arjun' } },
        { target: { kind: 'page', id: 'pg_1' }, prev: 'u/proj/pages/p1.png' },
        { target: { kind: 'style_option', id: 'so_b' } }
      ]
    })!;
    expect(r.items).toEqual([
      { id: 'draw:new', kind: 'drawing', target: 'Drawing', label: 'Page 2, the cover and Arjun’s character sheet', undoable: false, draw: { targets: [{ kind: 'page', id: 'pg_2' }, { kind: 'cover' }, { kind: 'sheet', id: 'ch_arjun' }] } },
      { id: 'draw:page:pg_1', kind: 'drawing', target: 'Drawing', label: 'New version of page 1', undoable: false, draw: { targets: [{ kind: 'page', id: 'pg_1' }], prev: 'u/proj/pages/p1.png' } }
    ]);
  });

  it('drawWords compresses page runs', () => {
    const d = sample();
    expect(drawWords(d, ['pg_1', 'pg_2', 'pg_3', 'pg_4', 'pg_6'].map((id) => ({ kind: 'page' as const, id })))).toBe('Pages 1–4, 6');
    expect(drawWords(d, [{ kind: 'sheet', id: 'ch_maya' }, { kind: 'sheet', id: 'ch_arjun' }])).toBe('2 character sheets');
  });

  it('steps: repeats merge (a failure among them is kept); a receipt with only steps that finished is none', () => {
    const r = buildReceipt({
      commits: [],
      doc: sample(),
      steps: [
        { label: 'Updating the cast', ok: true },
        { label: 'Updating the cast', ok: false },
        { label: 'Preparing pages', ok: true }
      ]
    })!;
    expect(r).toEqual({ items: [], steps: [{ label: 'Updating the cast', ok: false }, { label: 'Preparing pages', ok: true }] });
    expect(receiptHeadline(r)).toEqual({ changed: '', failed: 'One step couldn’t finish' });
    expect(buildReceipt({ commits: [], doc: sample(), steps: [{ label: 'Reading the plan', ok: true }] })).toBeUndefined();
  });

  it('two commits on one thing are one item; an op that changed nothing is no item', () => {
    const t = turnOn(sample());
    t.director([{ op: 'character', id: 'ch_leo', patch: { name: 'Leo', tier: 'support', look: { summary: 'A boy' } } }]);
    t.director([{ op: 'character', id: 'ch_leo', patch: { role: 'Kite flyer' } }]);
    t.director([{ op: 'brief', patch: { title: 'The Saffron Thief' } }]);
    const r = buildReceipt({ commits: t.commits, doc: t.doc })!;
    expect(r.items.map((i) => i.label)).toEqual(['Added Leo']);
    expect(r.items[0].undo).toEqual([{ op: 'character_remove', id: 'ch_leo' }]);
    expect(receiptHeadline(r)).toEqual({ changed: 'Changed 1 thing', failed: '' });
  });

  it('young voice: the person’s own words (quoted values and names) are never rewritten, only the studio’s words', () => {
    const t = turnOn(sample());
    t.director([{ op: 'brief', patch: { title: 'The Model Panel Show' } }]);
    t.director([{ op: 'line', pageId: 'pg_2', panelId: 'pg_2_p2', id: 'pg_2_l2', patch: { text: 'Hold the panel!' } }]);
    t.director([{ op: 'character', id: 'ch_model', patch: { name: 'Panel', tier: 'extra', look: { summary: 'A robot' } } }]);
    t.director([{ op: 'line', pageId: 'pg_1', panelId: 'pg_1_p1', id: 'pg_1_l1', patch: { text: 'Check the control panel, it renders the model!' } }]);
    const r = buildReceipt({ commits: t.commits, doc: t.doc, voice: 'young' })!;
    expect(r.items.map((i) => [i.target, i.label])).toEqual([
      ['Story', 'Title is now “The Model Panel Show”'],
      ['Page 2', 'Maya now whispers “Hold the panel!”'],
      ['Cast', 'Added Panel'],
      ['Page 1', 'The caption now reads “Check the control panel, it renders the model!”']
    ]);
    // The studio's own words around them still read plain: a panel edit is a "picture" change.
    const p = turnOn(sample());
    p.director([{ op: 'panel', pageId: 'pg_2', id: 'pg_2_p2', patch: { action: 'The model panel glows.' } }]);
    expect(buildReceipt({ commits: p.commits, doc: p.doc, voice: 'young' })!.items[0].label).toBe('Picture 2 changed');
    // Never a mark left in the stored words.
    expect(JSON.stringify(r)).not.toMatch(/[\uE000\uE001]/);
  });

  it('the audience reads as one word ("Audience is now …")', () => {
    expect(only(sample(), [{ op: 'brief', patch: { audience: 'Teens' } }]).item.label).toBe('Audience is now “Teens”');
  });

  it('young voice: labels go through plainCopy', () => {
    const t = turnOn(sample());
    t.director([{ op: 'panel', pageId: 'pg_2', id: 'pg_2_p2', patch: { action: 'Maya hides the tin.' } }]);
    t.director([{ op: 'render', target: { kind: 'sheet', id: 'ch_arjun' }, patch: { status: 'queued' } }]);
    const r = buildReceipt({ commits: t.commits, doc: t.doc, voice: 'young', draws: [{ target: { kind: 'sheet', id: 'ch_arjun' } }] })!;
    expect(r.items.map((i) => i.label)).toEqual(['Picture 2 changed', 'Arjun’s character picture']);
    // Balanced keeps the studio's words.
    expect(buildReceipt({ commits: t.commits, doc: t.doc })!.items[0].label).toBe('Panel 2 changed');
  });

  it('the words pass runs last (the server governs amounts there)', () => {
    const t = turnOn(sample());
    t.director([{ op: 'brief', patch: { title: '$5 Hero' } }]);
    const r = buildReceipt({ commits: t.commits, doc: t.doc, words: (s) => s.replace(/\$\d+/g, 'a little') })!;
    expect(r.items[0].label).toBe('Title is now “a little Hero”');
  });

  it('is deterministic', () => {
    const t = turnOn(sample());
    t.director([{ op: 'brief', patch: { title: 'A' } }, { op: 'note_add', text: 'B' }]);
    t.director([{ op: 'character_remove', id: 'ch_vendor' }]);
    expect(JSON.stringify(buildReceipt({ commits: t.commits, doc: t.doc }))).toBe(JSON.stringify(buildReceipt({ commits: t.commits, doc: t.doc })));
  });

  it('caps: past 12 items the rest are counted; an item too big to carry keeps its words without Undo', () => {
    const t = turnOn(sample());
    for (let i = 0; i < 14; i += 1) t.director([{ op: 'character', id: `ch_x${i}`, patch: { name: `Kid ${i}`, tier: 'extra', look: { summary: 'A kid' } } }]);
    const r = buildReceipt({ commits: t.commits, doc: t.doc })!;
    expect(r.items).toHaveLength(RECEIPT_LIMITS.items);
    expect(r.more).toBe(2);
    expect(receiptHeadline(r)).toEqual({ changed: 'Changed 14 things', failed: '' });

    const big = 'x'.repeat(RECEIPT_LIMITS.itemBytes);
    const huge = only(sample(), [{ op: 'brief', patch: { premise: big } }]).item;
    expect(huge).toMatchObject({ label: 'Updated the premise', undoable: false });
    expect(huge.undo).toBeUndefined();
  });
});

describe('per-item undo against the live doc', () => {
  const twoChanges = () => {
    const t = turnOn(sample());
    t.director([{ op: 'brief', patch: { title: 'The Spice Run' } }]);
    t.director([{ op: 'character', id: 'ch_maya', patch: { look: { ...sample().cast[0].look, outfit: 'red jacket' } } }]);
    const r = buildReceipt({ commits: t.commits, doc: t.doc })!;
    return { doc: t.doc, story: r.items[0], cast: r.items[1] };
  };

  it('Undo restores its own target only; the other item stays live; Redo brings it back', () => {
    const { doc, story, cast } = twoChanges();
    expect(receiptItemState(doc, story)).toBe('live');
    expect(receiptItemState(doc, cast)).toBe('live');
    const undone = apply(doc, cast.undo);
    expect(undone.cast[0].look.outfit).toBeUndefined();
    expect(undone.brief.title).toBe('The Spice Run');
    expect(receiptItemState(undone, cast)).toBe('undone');
    expect(receiptItemState(undone, story)).toBe('live');
    const redone = apply(undone, cast.check);
    expect(redone.cast[0].look.outfit).toBe('red jacket');
    expect(receiptItemState(redone, cast)).toBe('live');
  });

  it('a target changed since is "changed": never a partial undo', () => {
    const { doc, story } = twoChanges();
    const edited = apply(doc, [{ op: 'brief', patch: { title: 'My own title' } }]);
    expect(receiptItemState(edited, story)).toBe('changed');
  });

  it('a target deleted since is "changed" (its undo would not put back what was there)', () => {
    const { doc, cast } = twoChanges();
    const gone = apply(doc, [{ op: 'character_remove', id: 'ch_maya' }]);
    expect(receiptItemState(gone, cast)).toBe('changed');
  });

  it('several lines of one item undo together or not at all', () => {
    const t = turnOn(sample());
    t.director([
      { op: 'line', pageId: 'pg_2', panelId: 'pg_2_p3', id: 'pg_2_l3', patch: { text: 'Stop her!' } },
      { op: 'line', pageId: 'pg_2', panelId: 'pg_2_p3', id: 'pg_2_l4', patch: { text: 'Maya, wait.' } }
    ]);
    const item = buildReceipt({ commits: t.commits, doc: t.doc })!.items[0];
    // The creator rewrites one of the two lines: the item no longer undoes (neither line is touched).
    const edited = apply(t.doc, [{ op: 'line', pageId: 'pg_2', panelId: 'pg_2_p3', id: 'pg_2_l4', patch: { text: 'Mine.' } }]);
    expect(receiptItemState(edited, item)).toBe('changed');
    const undone = apply(t.doc, item.undo);
    expect(undone.pages[1].panels[2].lines.map((l) => l.text)).toEqual(['Thief!', 'You owe me an explanation, Maya.', 'GRAB']);
  });

  it('a change the same turn overwrote later has no Undo', () => {
    const t = turnOn(sample());
    t.director([{ op: 'brief', patch: { title: 'The Spice Run' } }]);
    t.user([{ op: 'brief', patch: { title: 'Mine' } }]);
    const item = buildReceipt({ commits: t.commits, doc: t.doc })!.items[0];
    expect(item).toMatchObject({ label: 'Title is now “The Spice Run”', undoable: false });
    expect(receiptItemState(t.doc, item)).toBe('fixed');
  });

  it('a commit whose before is a guess keeps its words, not its Undo', () => {
    const t = turnOn(sample());
    t.director([{ op: 'brief', patch: { title: 'The Spice Run' } }], false);
    expect(buildReceipt({ commits: t.commits, doc: t.doc })!.items[0].undoable).toBe(false);
  });

  it('an undo that touches a picture being drawn waits', () => {
    const t = turnOn(sample());
    t.director([{ op: 'render_use', target: { kind: 'page', id: 'pg_1' }, path: 'u/proj/pages/p1.png.old', at: 3 }]);
    const item = buildReceipt({ commits: t.commits, doc: t.doc })!.items[0];
    expect(item).toMatchObject({ target: 'Page 1', label: 'Switched to another version', undoable: true });
    expect(receiptItemState(t.doc, item)).toBe('live');
    const drawing = apply(t.doc, [{ op: 'render', target: { kind: 'page', id: 'pg_1' }, patch: { status: 'rendering' } }]);
    expect(receiptItemState(drawing, item)).toBe('waiting');
  });
});

describe('an Undo never reaches past its own item', () => {
  const bo = { op: 'character' as const, id: 'ch_bo', patch: { name: 'Bo', tier: 'support' as const, look: { summary: 'A small owl' } } };
  const inPanel = (doc: ComicDoc): DocOp => ({ op: 'panel', pageId: 'pg_1', id: 'pg_1_p2', patch: { castIds: [...doc.pages[0].panels[1].castIds, 'ch_bo'] } });

  it('a character added and put in a panel in the same turn: the add has no Undo, the panel change keeps its own', () => {
    const t = turnOn(sample());
    t.director([bo]);
    t.director([inPanel(t.doc)]);
    const r = buildReceipt({ commits: t.commits, doc: t.doc })!;
    const [cast, page] = r.items;
    expect([cast.label, page.label]).toEqual(['Added Bo', 'Panel 2 changed']);
    // Removing Bo would also take him out of the panel, and its Redo would not put him back.
    expect(cast.undoable).toBe(false);
    expect(receiptItemState(t.doc, cast)).toBe('fixed');
    expect(receiptItemState(t.doc, page)).toBe('live');
    // The panel's own Undo leaves Bo in the cast.
    const undone = apply(t.doc, page.undo);
    expect(undone.cast.some((c) => c.id === 'ch_bo')).toBe(true);
    expect(undone.pages[0].panels[1].castIds).toEqual(['ch_maya']);
  });

  it('a character added by the turn and put in a panel later: the add reads "changed", never a partial Undo', () => {
    const t = turnOn(sample());
    t.director([bo]);
    const item = buildReceipt({ commits: t.commits, doc: t.doc })!.items[0];
    expect(item).toMatchObject({ label: 'Added Bo', undoable: true });
    expect(receiptItemState(t.doc, item)).toBe('live');
    // The creator puts Bo on page 1 afterwards.
    const later = apply(t.doc, [inPanel(t.doc)]);
    expect(receiptItemState(later, item)).toBe('changed');
    // Taken out of the panel again: the item's Undo is exact once more.
    expect(receiptItemState(apply(later, [{ op: 'panel', pageId: 'pg_1', id: 'pg_1_p2', patch: { castIds: ['ch_maya'] } }]), item)).toBe('live');
  });

  it('the same holds for a place someone has since set on a panel', () => {
    const t = turnOn(sample());
    t.director([{ op: 'place', id: 'pl_docks', patch: { name: 'Docks', look: 'Wet planks' } }]);
    const item = buildReceipt({ commits: t.commits, doc: t.doc })!.items[0];
    expect(receiptItemState(t.doc, item)).toBe('live');
    const later = apply(t.doc, [{ op: 'panel', pageId: 'pg_2', id: 'pg_2_p1', patch: { placeId: 'pl_docks' } }]);
    expect(receiptItemState(later, item)).toBe('changed');
  });

  it('an undone add whose Redo would not give the doc back is "changed" too', () => {
    const t = turnOn(sample());
    t.director([{ op: 'character_remove', id: 'ch_vendor' }]);
    const item = buildReceipt({ commits: t.commits, doc: t.doc })!.items[0];
    const undone = apply(t.doc, item.undo);
    expect(receiptItemState(undone, item)).toBe('undone');
    // The vendor comes back into a panel he was never in before the turn: Redo (removing him) would strip that too.
    const moved = apply(undone, [{ op: 'panel', pageId: 'pg_1', id: 'pg_1_p2', patch: { castIds: ['ch_maya', 'ch_vendor'] } }]);
    expect(receiptItemState(moved, item)).toBe('changed');
  });
});

describe('receiptUndoLabel', () => {
  it('names the press for the studio undo stack ("Undid: take back the cast change.")', () => {
    const item = (target: string): ReceiptItem => ({ id: 'x', kind: 'cast', target, label: 'x', undoable: false });
    expect(receiptUndoLabel(item('Cast'))).toBe('take back the cast change');
    expect(receiptUndoLabel(item('Page 3'), true)).toBe('bring back the page 3 change');
    expect(receiptUndoLabel(item(''))).toBe('take back the last change');
  });
});

describe('drawing items against the live doc', () => {
  const redraw = (): { doc: ComicDoc; item: ReceiptItem } => {
    const start = sample();
    const prev = getRender(start, { kind: 'page', id: 'pg_1' })!.asset!.path;
    const doc = apply(start, [{ op: 'render', target: { kind: 'page', id: 'pg_1' }, patch: { status: 'queued' } }]);
    const item = buildReceipt({ commits: [], doc, draws: [{ target: { kind: 'page', id: 'pg_1' }, prev }] })!.items[0];
    return { doc, item };
  };

  it('drawing → drawn (Keep the previous version) → previous', () => {
    const { doc, item } = redraw();
    expect(receiptItemState(doc, item)).toBe('drawing');
    const landed = apply(doc, [{ op: 'render', target: { kind: 'page', id: 'pg_1' }, patch: { status: 'ready', asset: { path: 'u/proj/pages/p1-v2.png', source: 'generated', at: 9 } } }]);
    expect(receiptItemState(landed, item)).toBe('drawn');
    const kept = apply(landed, [restoreOp(item, 10)!]);
    expect(getRender(kept, { kind: 'page', id: 'pg_1' })?.asset?.path).toBe('u/proj/pages/p1.png');
    expect(receiptItemState(kept, item)).toBe('previous');
  });

  it('a redraw drawn again since (or switched away from) no longer offers its previous version', () => {
    const { doc, item } = redraw();
    const v2 = apply(doc, [{ op: 'render', target: { kind: 'page', id: 'pg_1' }, patch: { status: 'ready', asset: { path: 'u/proj/pages/p1-v2.png', source: 'generated', at: 9 } } }]);
    expect(receiptItemState(v2, item)).toBe('drawn');
    // A later turn redraws page 1 again: "Keep the previous version" would skip past v2.
    const v3 = apply(v2, [{ op: 'render', target: { kind: 'page', id: 'pg_1' }, patch: { status: 'ready', asset: { path: 'u/proj/pages/p1-v3.png', source: 'generated', at: 12 } } }]);
    expect(receiptItemState(v3, item)).toBe('changed');
    // The studio's own Undo of the item's restore puts the order back, and the button with it.
    const kept = apply(v2, [restoreOp(item, 10)!]);
    expect(receiptItemState(kept, item)).toBe('previous');
    expect(receiptItemState(apply(kept, [{ op: 'render_use', target: { kind: 'page', id: 'pg_1' }, path: 'u/proj/pages/p1-v2.png', at: 11 }]), item)).toBe('drawn');
  });

  it('a failed drawing says so; a group reads done, partial or failed', () => {
    const { doc, item } = redraw();
    expect(receiptItemState(apply(doc, [{ op: 'render', target: { kind: 'page', id: 'pg_1' }, patch: { status: 'failed', error: 'x' } }]), item)).toBe('failed');
    const d = sample();
    const group = buildReceipt({ commits: [], doc: d, draws: [{ target: { kind: 'page', id: 'pg_1' } }, { target: { kind: 'page', id: 'pg_6' } }] })!.items[0];
    expect(receiptItemState(d, group)).toBe('partial');
    expect(receiptItemState(d, { ...group, draw: { targets: [{ kind: 'page', id: 'pg_6' }] } })).toBe('failed');
    expect(receiptItemState(d, { ...group, draw: { targets: [{ kind: 'page', id: 'pg_1' }] } })).toBe('done');
    expect(receiptItemState(d, { ...group, draw: { targets: [{ kind: 'page', id: 'pg_gone' }] } })).toBe('gone');
  });
});

describe('normalizeReceipt', () => {
  it('absent or junk is none', () => {
    expect(normalizeReceipt(undefined)).toBeUndefined();
    expect(normalizeReceipt('x')).toBeUndefined();
    expect(normalizeReceipt({ items: [{ id: 1 }, null, 'x'] })).toBeUndefined();
  });

  it('round-trips a built receipt unchanged', () => {
    const t = turnOn(sample());
    t.director([{ op: 'brief', patch: { title: 'The Spice Run' } }, { op: 'note_add', text: 'Blue nights' }]);
    t.director([{ op: 'character_remove', id: 'ch_vendor' }]);
    const r = buildReceipt({ commits: t.commits, doc: t.doc, draws: [{ target: { kind: 'page', id: 'pg_1' }, prev: 'u/proj/pages/p1.png' }], steps: [{ label: 'Updating the story', ok: true }] })!;
    expect(normalizeReceipt(JSON.parse(JSON.stringify(r)))).toEqual(r);
  });

  it('an Undo without its check, or on a drawing, is dropped; caps hold', () => {
    const r = normalizeReceipt({
      items: [
        { id: 'brief', kind: 'story', target: 'Story', label: 'Title', undoable: true, undo: [{ op: 'brief', patch: { title: 'A' } }] },
        { id: 'draw:new', kind: 'drawing', target: 'Drawing', label: 'Page 1', undoable: true, undo: [{ op: 'brief', patch: {} }], check: [{ op: 'brief', patch: {} }], draw: { targets: [{ kind: 'page', id: 'pg_1' }, { kind: 'nope' }], prev: 'p.png' } },
        { id: 'x', kind: 'weird', target: 'T', label: 'L', undoable: false }
      ],
      steps: Array.from({ length: 20 }, (_, i) => ({ label: `Step ${i}`, ok: i !== 3 })),
      more: 2.7
    })!;
    expect(r.items[0]).toEqual({ id: 'brief', kind: 'story', target: 'Story', label: 'Title', undoable: false });
    // One target left, so its prev stays; the drawing never carries undo ops.
    expect(r.items[1]).toEqual({ id: 'draw:new', kind: 'drawing', target: 'Drawing', label: 'Page 1', undoable: false, draw: { targets: [{ kind: 'page', id: 'pg_1' }], prev: 'p.png' } });
    expect(r.items[2].kind).toBe('other');
    expect(r.steps).toHaveLength(RECEIPT_LIMITS.steps);
    expect(r.steps?.[3].ok).toBe(false);
    expect(r.more).toBe(2);
    expect(receiptShows(r)).toBe(true);
  });

  it('a stored message keeps a valid receipt and drops a broken one (normalizeDoc)', () => {
    const t = turnOn(sample());
    t.director([{ op: 'brief', patch: { title: 'The Spice Run' } }]);
    const receipt = buildReceipt({ commits: t.commits, doc: t.doc })!;
    const msgs: Msg[] = [
      { id: 'm1', role: 'assistant', text: 'Done.', at: 1, receipt },
      { id: 'm2', role: 'assistant', text: 'Done.', at: 2, receipt: { junk: true } as never }
    ];
    const doc = normalizeDoc({ ...makeSampleDoc(), conversation: msgs });
    expect(doc.conversation[0].receipt).toEqual(receipt);
    expect('receipt' in doc.conversation[1]).toBe(false);
  });
});
