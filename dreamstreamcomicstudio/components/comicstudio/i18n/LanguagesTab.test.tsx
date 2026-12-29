import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { lineSourceHash, textSourceHash } from '../../../shared/comic/i18n';
import { estimateJobs } from '../../../shared/comic/models';
import { applyOps } from '../../../shared/comic/ops';
import { AUTO_CORRECTED_NOTE } from '../../../shared/comic/translationPlan';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices, showUsagePrices } from '../conversation/testing/fixtures';
import { registeredCard, registeredTabs } from '../features';
import { feature, languagesTabVisible } from './index';
import { LanguagesTab } from './LanguagesTab';
import { TranslationCard } from './TranslationCard';
import { clearAllKeys, setAccountKeyMeta } from '../../../services/apiKeys';
import { post } from '../../../services/apiClient';

vi.mock('../studioApi', async (orig) => {
  const real = await orig<typeof import('../studioApi')>();
  return { ...real, getTranslationQuote: vi.fn() };
});
vi.mock('../../../services/apiClient', async (orig) => ({ ...await orig<typeof import('../../../services/apiClient')>(), post: vi.fn() }));
const api = await import('../studioApi');
const quoteMock = vi.mocked(api.getTranslationQuote);

const allLines = (doc: ComicDoc) => doc.pages.flatMap((p) => p.panels.flatMap((pn) => pn.lines));

function withTelugu(doc = makeSampleDoc(), status: 'reviewed' | 'machine' = 'reviewed'): ComicDoc {
  let d = applyOps(doc, [{ op: 'edition', lang: 'te', patch: {} }]);
  const lines = Object.fromEntries(allLines(d).map((l) => [l.id, { text: `తెలుగు ${l.id}`, status, sourceHash: lineSourceHash(l), at: 1, gloss: `Means: ${l.text}` }]));
  d = applyOps(d, [{ op: 'translations', lang: 'te', lines }]);
  for (const field of ['brief.title', 'brief.logline'] as const) {
    const src = field === 'brief.title' ? d.brief.title : d.brief.logline || '';
    if (src) d = applyOps(d, [{ op: 'edition_text', lang: 'te', field, value: { text: `తెలుగు ${field}`, status: 'reviewed', sourceHash: textSourceHash(src), at: 1 } }]);
  }
  return d;
}

beforeEach(() => {
  // Admin / own-key wording (dollars); governed users have their own test.
  showDollarPrices();
  quoteMock.mockReset();
  quoteMock.mockImplementation(async (_id, langs) => ({
    perLanguage: langs.map((lang) => ({ lang, lines: 3, free: 1, upToDate: false, usd: 0.05, seconds: 12 })),
    usd: Math.round(0.05 * langs.length * 100) / 100,
    byok: false
  }));
});
afterEach(() => {
  vi.useRealTimers();
  resetUsageStatus();
  clearAllKeys();
});

describe('feature registration', () => {
  it('registers the translation card and the Languages tab (visible once there is dialogue)', () => {
    expect(feature.cards?.[0]).toMatchObject({ type: 'translation', Component: TranslationCard });
    expect(registeredCard('translation')?.Component).toBe(TranslationCard);
    const tab = registeredTabs().find((t) => t.id === 'languages');
    expect(tab).toMatchObject({ label: 'Languages', Component: LanguagesTab });
    expect(languagesTabVisible(makeSampleDoc())).toBe(true);
    expect(languagesTabVisible(makeSampleDoc({ pages: [] }))).toBe(false);
  });
});

/** A language's line in the table. */
const rowOf = (name: string) => within(screen.getByRole('table', { name: 'Translations' })).getByRole('row', { name: new RegExp(`^${name}`) });

describe('LanguagesTab', () => {
  it('empty state → pick Telugu → live quote → "Translate · ≈ $0.05" runs the quoted spend', async () => {
    const studio = makeFakeStudio();
    render(<LanguagesTab studio={studio} />);
    expect(screen.getByText(/Make this comic readable in Hindi, Telugu, Tamil and 16 more languages/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add a language' }));
    expect(screen.getByText('Popular in India')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search languages' }), { target: { value: 'తెలు' } });
    fireEvent.click(screen.getByRole('button', { name: /తెలుగు/ }));
    await waitFor(() => expect(quoteMock).toHaveBeenCalledWith('proj_1', ['te'], expect.anything()));
    const go = await screen.findByRole('button', { name: 'Translate · ≈ $0.05' });
    fireEvent.click(go);
    expect(studio.act).toHaveBeenCalledWith({ type: 'translate', languages: ['te'], quotedUsd: 0.05 });
  });

  it('governed users read every quote as a share of their usage — never dollars', async () => {
    showUsagePrices(1);
    const studio = makeFakeStudio({ doc: withTelugu(makeSampleDoc(), 'machine') });
    const { container } = render(<LanguagesTab studio={studio} />);
    const btn = await screen.findByRole('button', { name: /^(Translate missing|Finish the review) · (≈[\d.]+%|<0\.1%) of your usage$/ });
    expect(btn).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\$/);
  });

  it('governed users: the empty-state estimate has no dollar figure either (and admins keep it)', () => {
    showUsagePrices(1);
    const { container, unmount } = render(<LanguagesTab studio={makeFakeStudio()} />);
    expect(screen.getByText(/Make this comic readable in Hindi, Telugu, Tamil/).textContent).toMatch(/small share of your usage/);
    expect(container.textContent).not.toMatch(/\$/);
    unmount();
    showDollarPrices();
    render(<LanguagesTab studio={makeFakeStudio()} />);
    expect(screen.getByText(/Make this comic readable in Hindi, Telugu, Tamil/).textContent).toMatch(/about \$0\.05 per language/);
  });

  it('fails closed with readable sentences: before the usage status loads, the in-art notice has no dollars and no broken phrase', () => {
    resetUsageStatus();
    const doc = withTelugu(makeSampleDoc());
    doc.format = { ...doc.format, lettering: 'in_art' };
    const { container } = render(<LanguagesTab studio={makeFakeStudio({ doc })} />);
    const text = container.textContent || '';
    expect(text).not.toMatch(/\$/);
    expect(text).toMatch(/without text costs a little of your usage once/);
    expect(text).not.toMatch(/costs uses a little/);
  });

  it('a reviewed edition reads "Ready to publish"; a draft offers "Translate missing" with its price', async () => {
    let doc = withTelugu();
    const studio = makeFakeStudio({ doc });
    const { unmount } = render(<LanguagesTab studio={studio} />);
    expect(rowOf('Telugu')).toHaveTextContent('Ready to publish');
    expect(quoteMock).not.toHaveBeenCalled(); // nothing to price → no request
    unmount();
    const first = allLines(doc)[0];
    doc = applyOps(doc, [{ op: 'translation', lang: 'te', lineId: first.id, patch: null }]);
    const studio2 = makeFakeStudio({ doc });
    render(<LanguagesTab studio={studio2} />);
    expect(rowOf('Telugu')).toHaveTextContent('1 missing');
    // Beside the table: what it is, and the very line that is missing.
    expect(screen.getByText('Draft')).toBeTruthy();
    const list = screen.getByRole('list', { name: 'Lines that need a look' });
    expect(within(list).getAllByRole('button')).toHaveLength(1);
    expect(list).toHaveTextContent(first.text);
    expect(list).toHaveTextContent('Page 1 · Not translated');
    const btn = await screen.findByRole('button', { name: 'Translate missing · ≈ $0.05' });
    fireEvent.click(btn);
    expect(studio2.act).toHaveBeenCalledWith({ type: 'translate', languages: ['te'], quotedUsd: 0.05 });
  });

  it('in-art lettering: the quoted overlay conversion switches lettering, then redraws the drawn pages', async () => {
    const doc = withTelugu(makeSampleDoc());
    doc.format = { ...doc.format, lettering: 'in_art' };
    const studio = makeFakeStudio({ doc });
    render(<LanguagesTab studio={studio} />);
    expect(screen.getByText(/Translated editions need overlay lettering\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Convert to overlay lettering…' }));
    const confirm = screen.getByRole('button', { name: /^Redraw .* · ≈ \$/ });
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'format', patch: { lettering: 'overlay' } }], expect.anything());
    const call = studio.act.mock.calls.find((c) => c[0].type === 'render_pages')![0];
    const drawn = doc.pages.filter((p) => p.render.asset && p.panels.some((pn) => pn.lines.length)).map((p) => p.id);
    expect(call).toMatchObject({ type: 'render_pages', pageIds: drawn });
    expect(call.quotedUsd).toBeGreaterThan(0);
  });

  it('a lettering switch that fails to save starts no paid redraw and says so; the next try that saves redraws', async () => {
    const doc = withTelugu(makeSampleDoc());
    doc.format = { ...doc.format, lettering: 'in_art' };
    const studio = makeFakeStudio({ doc });
    studio.patch.mockImplementationOnce(async (_ops, opts) => { opts?.onFailed?.(true); });
    render(<LanguagesTab studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'Convert to overlay lettering…' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Redraw .* · ≈ \$/ }));
    });
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'format', patch: { lettering: 'overlay' } }], expect.objectContaining({ onFailed: expect.any(Function) }));
    expect(studio.act).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('Lettering wasn’t saved, so nothing was redrawn.');
    // Trying again clears the notice; a save that lands starts the quoted redraw.
    fireEvent.click(screen.getByRole('button', { name: 'Convert to overlay lettering…' }));
    expect(screen.queryByText(/wasn’t saved/)).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Redraw .* · ≈ \$/ }));
    });
    expect(studio.act).toHaveBeenCalledTimes(1);
    expect(studio.act.mock.calls[0][0]).toMatchObject({ type: 'render_pages', quotedUsd: expect.any(Number) });
  });

  it('the overlay conversion is quoted on the comic’s locked model, as the server re-quotes it (A7 note 1)', async () => {
    const doc = withTelugu(makeSampleDoc());
    doc.format = { ...doc.format, lettering: 'in_art' };
    doc.imageModel = { modelId: 'nano-banana-pro', lockedAt: 1, origin: 'user_change' };
    doc.settings = { ...doc.settings, imageModelOverride: undefined };
    const studio = makeFakeStudio({ doc });
    render(<LanguagesTab studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'Convert to overlay lettering…' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Redraw .* · ≈ \$/ }));
    });
    const call = studio.act.mock.calls.find((c) => c[0].type === 'render_pages')![0] as { pageIds: string[]; quotedUsd: number };
    const count = call.pageIds.length;
    const byok = !!studio.caps?.byok;
    const onPro = estimateJobs([{ kind: 'page', count }], doc.settings.quality, { lock: doc.imageModel, byok }).usd;
    expect(call.quotedUsd).toBe(onPro);
    expect(onPro).toBeGreaterThan(estimateJobs([{ kind: 'page', count }], doc.settings.quality, { byok }).usd);
  });

  it('change the comic language: relabel is free; making a complete translation the original runs the swap', () => {
    const studio = makeFakeStudio({ doc: withTelugu() });
    render(<LanguagesTab studio={studio} />);
    // The comic's own language leads the table; choosing it shows what can be done to it.
    fireEvent.click(within(rowOf('English')).getByRole('button'));
    fireEvent.change(screen.getByRole('combobox', { name: 'New comic language' }), { target: { value: 'te' } });
    expect((screen.getByRole('button', { name: /just relabel/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Make the Telugu translation the original/ }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'swap_source_language', lang: 'te' });
  });

  it('relabel is offered only when it is honest: same-script languages yes, English lines → Hindi no (translate instead)', () => {
    const studio = makeFakeStudio({ doc: makeSampleDoc() });
    render(<LanguagesTab studio={studio} />);
    const select = screen.getByRole('combobox', { name: 'New comic language' });
    fireEvent.change(select, { target: { value: 'hi' } });
    expect((screen.getByRole('button', { name: /just relabel/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/relabelling would only mislabel them/)).toBeTruthy();
    fireEvent.change(select, { target: { value: 'es' } });
    const relabel = screen.getByRole('button', { name: /just relabel/ }) as HTMLButtonElement;
    expect(relabel.disabled).toBe(false);
    fireEvent.click(relabel);
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'format', patch: { language: 'es' } }], expect.anything());
  });

  it('remove asks first, then patches the edition away', () => {
    const studio = makeFakeStudio({ doc: withTelugu() });
    render(<LanguagesTab studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove the Telugu translation' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'edition', lang: 'te', patch: null }], expect.anything());
  });

  it('one table, a line per language: how much is translated, what needs a look, and Review for the translations', () => {
    let doc = withTelugu();
    doc = applyOps(doc, [{ op: 'edition', lang: 'hi', patch: {} }]);
    render(<LanguagesTab studio={makeFakeStudio({ doc })} />);
    const names = within(screen.getByRole('table', { name: 'Translations' })).getAllByRole('rowheader').map((h) => h.textContent);
    expect(names[0]).toMatch(/^English/);
    expect(names).toHaveLength(3);
    expect(within(rowOf('Telugu')).getByRole('progressbar', { name: 'Telugu: 100% translated' })).toBeInTheDocument();
    expect(within(rowOf('Hindi')).getByRole('progressbar', { name: 'Hindi: 0% translated' })).toBeInTheDocument();
    expect(within(rowOf('English')).queryByRole('button', { name: /^Review/ })).toBeNull();
    // The one that still needs something is the one shown beside the table; another is a click away.
    expect(within(rowOf('Hindi')).getByRole('button', { pressed: true })).toBeInTheDocument();
    fireEvent.click(within(rowOf('Telugu')).getByRole('button', { pressed: false }));
    expect(screen.getByRole('button', { name: 'Remove the Telugu translation' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove the Hindi translation' })).toBeNull();
  });
});

describe('TranslationReview', () => {
  it('drafts a missing line on Sarvam BYOK and waits for the author to save', async () => {
    setAccountKeyMeta([{ provider: 'sarvam', suffix: 'test' }]);
    const complete = withTelugu();
    const first = allLines(complete)[0];
    const doc = applyOps(complete, [{ op: 'translation', lang: 'te', lineId: first.id, patch: null }]);
    const studio = makeFakeStudio({ doc });
    vi.mocked(post).mockResolvedValueOnce({ text: 'నమస్తే' });
    render(<LanguagesTab studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'Review Telugu' }));
    const field = screen.getByRole('textbox', { name: `Telugu translation of: ${first.text} (page 1, panel 2)` });
    fireEvent.click(within(field.closest('li')!).getByRole('button', { name: 'Draft with Sarvam' }));
    await waitFor(() => expect(field).toHaveValue('నమస్తే'));
    expect(post).toHaveBeenCalledWith('/api/comic/projects/proj_1/sarvam-line', { lang: 'te', lineId: first.id }, expect.objectContaining({ useSarvamKey: true }));
    fireEvent.change(field, { target: { value: 'నమస్కారం' } });
    fireEvent.blur(field);
    expect(studio.patch).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'translation', lang: 'te', lineId: first.id, patch: { text: 'నమస్కారం' } }], { label: 'Edit translation' });
  });

  it('source, editable translation in its own language, gloss, fit; Enter saves an edit', () => {
    const doc = withTelugu();
    const studio = makeFakeStudio({ doc });
    render(<LanguagesTab studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'Review Telugu' }));
    const first = allLines(doc)[0];
    const field = screen.getByRole('textbox', { name: `Telugu translation of: ${first.text} (page 1, panel 2)` }) as HTMLTextAreaElement;
    expect(field.getAttribute('lang')).toBe('te');
    expect(field.style.fontFamily).toContain('Noto Sans Telugu');
    expect(screen.getAllByText(`Means: ${first.text}`.slice(7)).length).toBeGreaterThan(0);
    fireEvent.change(field, { target: { value: 'కొత్త అనువాదం' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'translation', lang: 'te', lineId: first.id, patch: { text: 'కొత్త అనువాదం' } }], { label: 'Edit translation' });
    // The fit meter follows the DRAFT while typing (not the saved text).
    const row = field.closest('li') as HTMLElement;
    expect(within(row).getByText('Fits')).toBeTruthy();
    fireEvent.change(field, { target: { value: 'చాలా '.repeat(60).trim() } });
    expect(within(row).getByText(/too long$/)).toBeTruthy();
    // Esc reverts without saving
    studio.patch.mockClear();
    fireEvent.change(field, { target: { value: 'పొరపాటు' } });
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(field.value).toBe(`తెలుగు ${first.id}`);
    expect(studio.patch).not.toHaveBeenCalled();
  });

  it('issues: Use suggestion / Looks right / Use the original (auto-corrected) call the review action', async () => {
    let doc = withTelugu();
    const [a, b] = allLines(doc);
    doc = applyOps(doc, [
      { op: 'translation', lang: 'te', lineId: a.id, patch: { issue: { severity: 'minor', note: 'Stiff.', suggestion: 'సహజంగా' } } },
      { op: 'translation', lang: 'te', lineId: b.id, patch: { issue: { severity: 'minor', note: `${AUTO_CORRECTED_NOTE}: wrong meaning`, suggestion: 'అసలు' } } }
    ]);
    const studio = makeFakeStudio({ doc });
    render(<LanguagesTab studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'Review Telugu' }));
    // A row is busy (disabled) while its action is in flight; flush it before the next tap.
    const tap = async (el: HTMLElement) => {
      await act(async () => {
        fireEvent.click(el);
      });
    };
    await tap(screen.getByRole('button', { name: 'Use suggestion' }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'accept_translation_issue', lang: 'te', lineId: a.id, useSuggestion: true });
    await tap(screen.getByRole('button', { name: 'Use the original' }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'accept_translation_issue', lang: 'te', lineId: b.id, useSuggestion: true });
    await tap(screen.getAllByRole('button', { name: 'Looks right' })[0]);
    expect(studio.act).toHaveBeenCalledWith({ type: 'accept_translation_issue', lang: 'te', lineId: a.id, useSuggestion: false });
  });

  it('"Needs a look" filters to missing / unreviewed / flagged lines', () => {
    const doc = withTelugu(makeSampleDoc(), 'machine');
    render(<LanguagesTab studio={makeFakeStudio({ doc })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Review Telugu' }));
    const total = allLines(doc).filter((l) => l.text.trim()).length;
    fireEvent.click(screen.getByRole('radio', { name: `Needs a look (${total})` }));
    expect(screen.getAllByText('Waiting for review').length).toBe(total);
    expect(screen.getAllByRole('button', { name: 'Mark reviewed' }).length).toBe(total);
  });
});

describe('an edition whose only open work is lines the review flagged', () => {
  it('offers "Review 1 flagged" (the author decides), never a "Finish the review" run that would change nothing', async () => {
    let doc = withTelugu();
    const first = allLines(doc)[0];
    doc = applyOps(doc, [{ op: 'translation', lang: 'te', lineId: first.id, patch: { status: 'machine', issue: { severity: 'major', note: 'Wrong meaning.' } } }]);
    const studio = makeFakeStudio({ doc });
    render(<LanguagesTab studio={studio} />);
    expect(screen.getByText('Draft')).toBeTruthy();
    expect(rowOf('Telugu')).toHaveTextContent('1 flagged');
    expect(rowOf('Telugu')).not.toHaveTextContent('unreviewed');
    expect(screen.getByText('1 line flagged by the review.')).toBeTruthy();
    // Without the fix: "Finish the review · free" is rendered, and tapping it runs a translate that says
    // "already up to date" — the row keeps offering it forever.
    expect(screen.queryByRole('button', { name: /^(Translate missing|Finish the review)/ })).toBeNull();
    expect(quoteMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Review 1 flagged' }));
    expect(screen.getByText('Wrong meaning.')).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Looks right' }));
    });
    expect(studio.act).toHaveBeenCalledWith({ type: 'accept_translation_issue', lang: 'te', lineId: first.id, useSuggestion: false });
  });
});

describe("the row's review button counts only what blocks publishing", () => {
  function noted() {
    let doc = withTelugu();
    const [first, second, third] = allLines(doc);
    // A minor note (never blocks publishing) on the first line…
    doc = applyOps(doc, [{ op: 'translation', lang: 'te', lineId: first.id, patch: { issue: { severity: 'minor', note: 'Could read more naturally.', suggestion: 'తెలుగు సూచన' } } }]);
    // …while the edition is held by something else: the original of the second line changed.
    const page = doc.pages.find((pg) => pg.panels.some((pn) => pn.lines.some((l) => l.id === second.id)))!;
    const panel = page.panels.find((pn) => pn.lines.some((l) => l.id === second.id))!;
    doc = applyOps(doc, [{ op: 'line', pageId: page.id, panelId: panel.id, id: second.id, patch: { text: `${second.text} Again.` } }]);
    return { doc, third };
  }

  it('a minor note is counted in the table, not a "Review N flagged" button that points away from the blocker', () => {
    const { doc } = noted();
    render(<LanguagesTab studio={makeFakeStudio({ doc })} />);
    expect(rowOf('Telugu')).toHaveTextContent('1 flagged'); // the table still counts every note
    expect(screen.getByText('1 line changed since translating.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Translate missing/ })).toBeTruthy();
    // Without the fix: "Review 1 flagged" is offered for a note that blocks nothing.
    expect(screen.queryByRole('button', { name: /^Review \d+ flagged/ })).toBeNull();
  });

  it('with a MAJOR flag as well, the button counts the major only', () => {
    const { doc: noted1, third } = noted();
    const doc = applyOps(noted1, [{ op: 'translation', lang: 'te', lineId: third.id, patch: { status: 'machine', issue: { severity: 'major', note: 'Wrong meaning.' } } }]);
    render(<LanguagesTab studio={makeFakeStudio({ doc })} />);
    expect(rowOf('Telugu')).toHaveTextContent('2 flagged');
    expect(screen.getByText(/1 line flagged by the review\./)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Review 1 flagged' })).toBeTruthy();
  });
});

describe('a stale_edited line (the author edited it, then the original changed)', () => {
  function staleEdited() {
    let doc = withTelugu();
    const first = allLines(doc)[0];
    doc = applyOps(doc, [{ op: 'translation', lang: 'te', lineId: first.id, patch: { text: 'నా అనువాదం', status: 'edited' } }]);
    const page = doc.pages.find((p) => p.panels.some((pn) => pn.lines.some((l) => l.id === first.id)))!;
    const panel = page.panels.find((pn) => pn.lines.some((l) => l.id === first.id))!;
    doc = applyOps(doc, [{ op: 'line', pageId: page.id, panelId: panel.id, id: first.id, patch: { text: `${first.text} Really.` } }]);
    return { doc, first };
  }

  it('the row points to the review (no translation to price); the Review tab offers "Keep my wording" and Enter on the unchanged wording means the same', async () => {
    const { doc, first } = staleEdited();
    const studio = makeFakeStudio({ doc });
    render(<LanguagesTab studio={studio} />);
    expect(rowOf('Telugu')).toHaveTextContent('1 changed');
    expect(screen.getByText('1 line changed since translating.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^(Translate missing|Finish the review)/ })).toBeNull();
    expect(quoteMock).not.toHaveBeenCalled(); // nothing for the translator or the reviewer → no price request
    // Without the fix there is no button at all: a dead end for an Easy user.
    fireEvent.click(screen.getByRole('button', { name: 'Review 1 changed' }));
    expect(screen.getByText('Original changed (your edit kept)')).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Keep my wording' }));
    });
    expect(studio.act).toHaveBeenCalledWith({ type: 'accept_translation_issue', lang: 'te', lineId: first.id, useSuggestion: false });
    studio.act.mockClear();
    const field = screen.getByRole('textbox', { name: (n) => n.startsWith(`Telugu translation of: ${first.text} Really.`) });
    expect((field as HTMLTextAreaElement).value).toBe('నా అనువాదం');
    await act(async () => {
      fireEvent.keyDown(field, { key: 'Enter' });
    });
    expect(studio.act).toHaveBeenCalledWith({ type: 'accept_translation_issue', lang: 'te', lineId: first.id, useSuggestion: false });
    expect(studio.patch).not.toHaveBeenCalled(); // the wording did not change, so nothing is re-saved
    // Merely leaving the field is not a decision: only Enter or the button keeps the wording.
    studio.act.mockClear();
    fireEvent.blur(field);
    expect(studio.act).not.toHaveBeenCalled();
  });
});

describe('TranslationCard', () => {
  const cardFor = (languages: string[], doc: ComicDoc, over: Record<string, unknown> = {}) => {
    const studio = makeFakeStudio({ doc, ...over });
    const view = render(<TranslationCard card={{ type: 'translation', id: 'c1', languages }} message={{ id: 'm', role: 'assistant', text: '', at: 1 }} studio={studio} />);
    return { studio, ...view };
  };
  const states = () => screen.getAllByRole('listitem').map((li) => li.textContent);

  it('one short line per language with its state, the ones that need something first, and the counts under Details', () => {
    cardFor(['te', 'hi'], withTelugu());
    expect(screen.getByRole('region', { name: 'Translated into 1 of 2 languages' })).toBeInTheDocument();
    expect(states()).toEqual([expect.stringMatching(/^Hindi.*Not started$/), expect.stringMatching(/^Telugu.*Ready$/)]);
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText(/all \d+ lines/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Publish…' })).toBeNull(); // Hindi isn't ready
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    const total = allLines(withTelugu()).length;
    // Only a language with something to tell gets a line; the whole ones share a sentence.
    expect(screen.getByText(`Telugu has all ${total} lines.`)).toBeInTheDocument();
    expect(screen.getByText('Not added yet.')).toBeInTheDocument();
  });

  it('every language ready: the one action is Publish', () => {
    const { studio } = cardFor(['te'], withTelugu());
    expect(screen.getByRole('region', { name: 'Translated into Telugu' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Publish…' }));
    expect(studio.runClientAction).toHaveBeenCalledWith({ type: 'open_share' });
  });

  it('a line to look at: the one action opens it', () => {
    const doc = withTelugu();
    const line = allLines(doc)[1];
    const { studio } = cardFor(['te'], applyOps(doc, [{ op: 'translation', lang: 'te', lineId: line.id, patch: { issue: { severity: 'major', note: 'Reads too formal.' } } }]));
    expect(states()).toEqual([expect.stringMatching(/1 line to review$/)]);
    expect(screen.queryByRole('button', { name: 'Publish…' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Review 1 line' }));
    expect(studio.runClientAction).toHaveBeenCalledWith({ type: 'open_tab', tab: 'languages', review: { lang: 'te', lineId: line.id } });
  });

  it('while the Director is still at it, the card counts lines and offers nothing to finish early', () => {
    const doc = withTelugu();
    const line = allLines(doc)[0];
    const half = applyOps(doc, [{ op: 'translation', lang: 'te', lineId: line.id, patch: null }]);
    cardFor(['te'], half, { busy: true });
    expect(screen.getByRole('region', { name: 'Translating into Telugu' })).toBeInTheDocument();
    expect(states()).toEqual([expect.stringMatching(/\d+ of \d+ lines$/)]);
    expect(screen.queryByRole('button', { name: /^Review|^Publish/ })).toBeNull();
  });
});

describe('GlossaryDrawer', () => {
  it('renaming a form propagates through the translated lines (patch with translation ops)', async () => {
    let doc = withTelugu();
    const first = allLines(doc)[0];
    doc = applyOps(doc, [
      { op: 'translation', lang: 'te', lineId: first.id, patch: { text: 'మాయా, ఆగు!' } },
      { op: 'glossary_term', id: 'gl_c_c_maya', patch: { term: 'Maya', kind: 'character', forms: { te: 'మాయా' } } }
    ]);
    const studio = makeFakeStudio({ doc });
    render(<LanguagesTab studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'Glossary' }));
    const input = await screen.findByRole('textbox', { name: 'Maya in Telugu' });
    fireEvent.change(input, { target: { value: 'మాయ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    const [ops] = studio.patch.mock.calls[0];
    expect(ops).toEqual(
      expect.arrayContaining([
        { op: 'glossary_term', id: 'gl_c_c_maya', patch: { forms: { te: 'మాయ' } } },
        { op: 'translation', lang: 'te', lineId: first.id, patch: { text: 'మాయ, ఆగు!' } }
      ])
    );
    expect(await screen.findByText(/Renamed మాయా → మాయ in 1 Telugu line \(free\)/)).toBeTruthy();
  });
});
