// Feature registries (contract §13.2): registered cards, tabs and header slots render through
// the hotspot files, in order, and built-ins can never be displaced.
//
// Six feature modules are mocked to exercise the folding rules; the others (lettering, refs, safety,
// immersive, usage) are the REAL wave-1 modules, so their registrations appear in the merged lists.

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { Card } from '../../shared/comic/doc';

vi.mock('./breakdown/index', async () => {
  const { createElement } = await import('react');
  return {
    feature: {
      cards: [
        {
          type: 'breakdown',
          Component: ({ card, message }: { card: Card; message: { id: string } }) =>
            createElement('div', { 'data-testid': 'breakdown-card' }, `breakdown ${card.id} in ${message.id}`)
        },
        // A feature may never replace a built-in card.
        { type: 'notice', Component: () => createElement('div', null, 'HIJACKED notice') }
      ]
    }
  };
});

vi.mock('./timeline/index', async () => {
  const { createElement } = await import('react');
  return {
    feature: {
      cards: [{ type: 'breakdown', Component: () => createElement('div', null, 'second breakdown (ignored)') }],
      tabs: [
        {
          id: 'media',
          label: 'Media',
          icon: null,
          order: 500,
          Component: () => createElement('div', { 'data-testid': 'media-tab' }, 'Media bin'),
          visible: () => true
        },
        // Built-in tab ids are reserved.
        { id: 'pages', label: 'Pages (fake)', icon: null, order: 1, Component: () => null }
      ]
    }
  };
});

vi.mock('./i18n/index', async () => {
  const { createElement } = await import('react');
  return {
    feature: {
      tabs: [
        {
          id: 'languages',
          label: 'Languages',
          icon: null,
          order: 450,
          Component: () => createElement('div', null, 'Languages'),
          visible: (doc: { i18n?: { editions?: Record<string, unknown> } }) => Object.keys(doc.i18n?.editions || {}).length > 0
        }
      ]
    }
  };
});

vi.mock('./share/index', async () => {
  const { createElement } = await import('react');
  return {
    feature: {
      headerSlots: [
        { id: 'share', order: 250, Component: ({ compact }: { compact: boolean }) => createElement('button', { type: 'button' }, compact ? 'Share·c' : 'Share') }
      ]
    }
  };
});

vi.mock('./mobile/index', async () => {
  const { createElement } = await import('react');
  return {
    feature: {
      headerSlots: [
        { id: 'mode', order: 50, Component: () => createElement('button', { type: 'button' }, 'Easy') },
        {
          id: 'broken',
          order: 60,
          Component: () => {
            throw new Error('boom');
          }
        }
      ]
    }
  };
});

vi.mock('./library/index', async () => {
  const { createElement } = await import('react');
  return { feature: { adminSections: [{ id: 'library', label: 'Library', icon: null, Component: () => createElement('div', null, 'Library console') }] } };
});

import {
  BUILTIN_CARD_TYPES,
  featureModules,
  registeredAdminSections,
  registeredCard,
  registeredCardTypes,
  registeredHeaderSlots,
  registeredTabs
} from './features';
import { feature as modelsFeature } from './models/index';
import { feature as insightsFeature } from './insights/index';
import { feature as reliabilityFeature } from './reliability/index';
import { feature as historyFeature } from './history/index';
import { feature as handmadeFeature } from './handmade/index';
import { feature as styleFeature } from './style/index';
import { feature as layoutFeature } from './layout/index';
import { feature as setsFeature } from './sets/index';
import { feature as structureFeature } from './conversation/cards/structure/index';
import { feature as reviewFeature } from './conversation/cards/review/index';
import { CARD_TYPES, CardRenderer } from './conversation/cards/CardRenderer';
import { BoardPane } from './board/BoardPane';
import { makeFakeStudio, makeSampleDoc } from './conversation/testing/fixtures';

describe('features registry', () => {
  it('folds feature modules: built-ins win, first registration wins, sorted by order', () => {
    // breakdown (mock) wins over timeline's duplicate; refs is the real P1-REFS card.
    // credit is the real usage feature's money card (credit-safety.md); model_outage is the real W-M reliability card;
    // handmade_plan is Handmade Books' storyboard card; look is the Look card, source_note the "Can't use that one" note
    // and style_check the Style check (Your drawings lead); layout_change the layout card (page layouts, LAY-1) and change
    // the chat's Change card for a directed take (the same module, VIS-5); next_issue the series card (PUB-2); structure_change, variations
    // and ideas are structure by conversation's; review is Review my comic in the chat; history is
    // Comic History's (registered last, lowest precedence).
    expect(registeredCardTypes()).toEqual(['breakdown', 'refs', 'credit', 'model_outage', 'handmade_plan', 'look', 'source_note', 'style_check', 'layout_change', 'change', 'next_issue', 'collection', 'structure_change', 'variations', 'ideas', 'review', 'history']);
    expect(registeredCard('notice')).toBeUndefined();
    expect(BUILTIN_CARD_TYPES.has('recap')).toBe(true);
    // history (real, 510) sits right after the mocked media tab (500).
    expect(registeredTabs().map((t) => t.id)).toEqual(['languages', 'media', 'history']);
    // usage (real, P1-LIMITS) sits at 220 and the own key's balance (real, credit-safety.md) right after it at 221:
    // after the mocked mode/broken slots, before the mocked share (250); Comic History's button (240) right after them.
    // …then M1-RELIABILITY's model-status banner (1000) and M1-PICKER-UI's picker host (1010) after every header control.
    // Handmade Books' "Handmade book" button (260) follows the mocked share.
    expect(registeredHeaderSlots().map((s) => s.id)).toEqual(['mode', 'broken', 'usage', 'key-balance', 'history', 'share', 'handmade', 'model-status', 'model-picker']);
    expect(registeredHeaderSlots().find((s) => s.id === 'history')?.order).toBe(240);
    expect(registeredHeaderSlots().find((s) => s.id === 'usage')?.order).toBe(220);
    expect(registeredHeaderSlots().find((s) => s.id === 'key-balance')?.order).toBe(221);
    // Admin sections keep feature order: safety (real) before library (mock).
    expect(registeredAdminSections().map((s) => s.id)).toEqual(['comic-safety', 'library', 'model-lab', 'provider-status']);
  });

  it("the built-in card types are exactly the ones CardRenderer draws itself (A3's conflict card included)", () => {
    expect([...BUILTIN_CARD_TYPES].sort()).toEqual([...CARD_TYPES].sort());
    expect(BUILTIN_CARD_TYPES.has('conflict')).toBe(true);
    expect(BUILTIN_CARD_TYPES.has('research')).toBe(true);
  });

  it('W-M seams: models, insights and reliability are registered last (lowest precedence) with their real registrations', () => {
    const mods = featureModules();
    // …followed only by Handmade Books, Your drawings lead, page layouts, series, structure by conversation, the review in the chat (the newest folders) and Comic History
    // (versions plan §8), the very last module.
    expect(mods.slice(-10, -7)).toEqual([modelsFeature, insightsFeature, reliabilityFeature]);
    expect(mods[mods.length - 7]).toBe(handmadeFeature);
    expect(mods[mods.length - 6]).toBe(styleFeature);
    expect(mods[mods.length - 5]).toBe(layoutFeature);
    expect(mods[mods.length - 4]).toBe(setsFeature);
    expect(mods[mods.length - 3]).toBe(structureFeature);
    expect(mods[mods.length - 2]).toBe(reviewFeature);
    expect(mods[mods.length - 1]).toBe(historyFeature);
    expect(layoutFeature.cards?.map((c) => c.type)).toEqual(['layout_change', 'change']);
    expect(setsFeature.cards?.map((c) => c.type)).toEqual(['next_issue', 'collection']);
    // M1-PICKER-UI: the picker host under the header; M1-MODEL-LAB: the admin Model Lab. Insights lives inside the
    // Cost card and the Spending sheet, so it registers nothing.
    expect(modelsFeature.headerSlots?.map((h) => h.id)).toEqual(['model-picker']);
    expect(modelsFeature.adminSections?.map((a) => a.id)).toEqual(['model-lab']);
    expect(insightsFeature).toEqual({});
    // M1-RELIABILITY: the outage card, the status banner under the header and the admin Provider status section.
    expect(reliabilityFeature.cards?.map((c) => c.type)).toEqual(['model_outage']);
    expect(reliabilityFeature.headerSlots?.map((h) => h.id)).toEqual(['model-status']);
    expect(reliabilityFeature.adminSections?.map((a) => a.id)).toEqual(['provider-status']);
    // `model_outage` is not a built-in, so the reliability feature's card is not ignored.
    expect(BUILTIN_CARD_TYPES.has('model_outage')).toBe(false);
    expect(registeredCard('model_outage')?.Component).toBe(reliabilityFeature.cards?.[0]?.Component);
  });

  it('Comic History is the last module: its card, tab and header slot are the real ones, and its tab hides while history is off', () => {
    expect(historyFeature.cards?.map((c) => c.type)).toEqual(['history']);
    expect(historyFeature.tabs?.map((t) => [t.id, t.order])).toEqual([['history', 510]]);
    expect(historyFeature.headerSlots?.map((h) => [h.id, h.order])).toEqual([['history', 240]]);
    expect(historyFeature.adminSections).toBeUndefined();
    expect(BUILTIN_CARD_TYPES.has('history')).toBe(false);
    expect(registeredCard('history')?.Component).toBe(historyFeature.cards?.[0]?.Component);
    const tab = registeredTabs().find((t) => t.id === 'history');
    expect(tab).toBe(historyFeature.tabs?.[0]);
    const doc = makeSampleDoc();
    expect(tab?.visible?.(doc, makeFakeStudio().caps)).toBe(false);
    expect(tab?.visible?.(doc, { ...makeFakeStudio().caps, history: true })).toBe(true);
  });
});

describe('CardRenderer + card registry', () => {
  it('renders a registered card with its message; built-ins are never replaced; unknown types render nothing', () => {
    const card = { type: 'breakdown', id: 'card_bd' } as Card;
    const doc = makeSampleDoc({
      conversation: [{ id: 'msg_7', role: 'assistant', text: 'Here is the plan', at: 1, cards: [card] }]
    });
    const studio = makeFakeStudio({ doc });
    render(<CardRenderer card={card} studio={studio} />);
    expect(screen.getByTestId('breakdown-card')).toHaveTextContent('breakdown card_bd in msg_7');

    render(<CardRenderer card={{ type: 'notice', id: 'n1', tone: 'info', text: 'Saved.' }} studio={studio} />);
    expect(screen.getByText('Saved.')).toBeInTheDocument();
    expect(screen.queryByText('HIJACKED notice')).not.toBeInTheDocument();

    const { container } = render(<CardRenderer card={{ type: 'translation', id: 't1', languages: ['te'] }} studio={studio} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('prefers the message passed by the caller', () => {
    const card = { type: 'breakdown', id: 'card_x' } as Card;
    render(<CardRenderer card={card} studio={makeFakeStudio()} message={{ id: 'given', role: 'assistant', text: '', at: 1 }} />);
    expect(screen.getByTestId('breakdown-card')).toHaveTextContent('in given');
  });
});

describe('BoardPane + tab registry', () => {
  it('merges visible registered tabs with the built-ins by order and renders the active one', () => {
    const studio = makeFakeStudio({ tab: 'story' });
    const { rerender } = render(<BoardPane studio={studio} />);
    const tabs = within(screen.getByRole('tablist', { name: 'Board' }))
      .getAllByRole('tab')
      .map((t) => t.textContent?.replace(/\d.*$/, '').trim());
    // languages is hidden (no edition); media sits between Pages (400) and Read (900).
    expect(tabs).toEqual(['Story', 'Cast', 'Look', 'Pages', 'Media', 'Read']);

    fireEvent.click(screen.getByRole('tab', { name: 'Media' }));
    expect(studio.setTab).toHaveBeenCalledWith('media');

    rerender(<BoardPane studio={{ ...studio, tab: 'media' }} />);
    expect(screen.getByTestId('media-tab')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Media' })).toHaveAttribute('aria-selected', 'true');
  });

  it('shows a tab once its visibility check passes', () => {
    const doc = makeSampleDoc();
    doc.i18n = { editions: { te: {} as never }, glossary: [] };
    render(<BoardPane studio={makeFakeStudio({ doc, tab: 'story' })} />);
    const names = within(screen.getByRole('tablist', { name: 'Board' }))
      .getAllByRole('tab')
      .map((t) => t.textContent?.replace(/\d.*$/, '').trim());
    expect(names).toEqual(['Story', 'Cast', 'Look', 'Pages', 'Languages', 'Media', 'Read']);
  });
});
