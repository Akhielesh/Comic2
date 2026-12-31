import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRoutesArtifact } from '../../../apiTypes';
import type { ChatArtifactState } from '../../../services/chatStorage';
import { tellAccountsLinked, useChatSettingsRequests, type ChatSettingsRequest } from '../chatSettingsLink';
import type { ArtifactTurn } from './ChatArtifacts';
import { DensityProvider } from './kit';
import { NextRoutesCard, usableRoutes } from './NextRoutesCard';

const api = vi.hoisted(() => ({ refreshArtifact: vi.fn() }));
vi.mock('../../../services/chatApi', () => api);
const nav = vi.hoisted(() => ({ requestAccountSettings: vi.fn() }));
vi.mock('../../account/accountNav', async (original) => ({ ...(await original<typeof import('../../account/accountNav')>()), ...nav }));
const images = vi.hoisted(() => ({ loadStandaloneRoute: vi.fn(), renderStandalone: vi.fn(), reopenStandalone: vi.fn(), downloadStandalone: vi.fn() }));
vi.mock('../../../services/standaloneImages', () => images);
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'person-1' } }) }));
vi.mock('../../images/ImagePrice', () => ({ useImagePrice: ({ route }: { route: unknown }) => (route ? { text: '≈0.4% of your usage an image', spoken: 'Each image costs about 0.4% of your usage.' } : null) }));

const price: NextRoutesArtifact = {
  title: 'Get the live price for AAPL',
  reason: 'The market data source did not answer just now.',
  routes: [
    { kind: 'retry_tool', label: 'Try again now', hint: 'Reads the same source again, here.', tool: 'get_stock', args: { symbol: 'AAPL' } },
    { kind: 'monitor', label: 'Keep a live card here', tool: 'get_stock', args: { symbol: 'AAPL' } },
    { kind: 'open_link', label: 'Open the exchange page', url: 'https://www.nasdaq.com/market-activity/stocks/aapl', host: 'www.nasdaq.com' },
    { kind: 'send', label: 'Look at the news instead', text: 'What is the latest news on AAPL?' }
  ]
};
const calendar: NextRoutesArtifact = {
  title: 'Connect Google Calendar',
  ask: 'What is on my calendar tomorrow?',
  routes: [{ kind: 'connect', label: 'Connect Google Calendar', connectorId: 'google_calendar' }]
};
const picture: NextRoutesArtifact = { title: 'Draw this picture', routes: [{ kind: 'draw_picture', label: 'Draw it', prompt: 'A lighthouse at dusk', aspect: '16:9' }] };

const sent: string[] = [];
const onSend = (e: Event) => sent.push((e as CustomEvent<{ text: string }>).detail.text);

/** A turn as the chat keeps it: what the card records comes back to it. */
const Live: React.FC<{ data: NextRoutesArtifact; passed?: boolean; state?: ChatArtifactState; onState?: (s: ChatArtifactState | null) => void }> = ({ data, passed = false, state: first, onState }) => {
  const [state, setState] = React.useState<ChatArtifactState | undefined>(first);
  const turn: ArtifactTurn = {
    passed,
    busy: false,
    writing: false,
    writeKey: 'w',
    state,
    settle: (next) => {
      onState?.(next);
      setState(next ?? undefined);
    }
  };
  return <NextRoutesCard data={data} turn={turn} renderEmbedded={(a) => <div data-testid="embedded">{a.type}</div>} />;
};

const ChatWithSettings: React.FC<{ asked: ChatSettingsRequest[]; children: React.ReactNode }> = ({ asked, children }) => {
  useChatSettingsRequests((r) => asked.push(r));
  return <>{children}</>;
};

beforeEach(() => {
  sent.length = 0;
  window.addEventListener('dreamstream:send', onSend);
  vi.clearAllMocks();
});
afterEach(() => {
  window.removeEventListener('dreamstream:send', onSend);
  cleanup();
});

describe('the ways it offers', () => {
  it('leaves out a link that is not on the shared list, whoever wrote the card, and a kind it does not know', () => {
    const routes = usableRoutes({
      title: 'x',
      routes: [
        { kind: 'open_link', label: 'Go', url: 'https://nasdaq.com.example.org/x', host: 'www.nasdaq.com' },
        { kind: 'open_link', label: 'Go', url: 'javascript:alert(1)', host: 'www.nasdaq.com' },
        { kind: 'later' as never, label: 'Later' } as never,
        price.routes[2]
      ]
    });
    expect(routes).toEqual([price.routes[2]]);
    const { container } = render(<Live data={{ title: 'Nothing left', routes: [{ kind: 'open_link', label: 'Go', url: 'http://www.nasdaq.com/', host: 'www.nasdaq.com' }] }} />);
    expect(container.textContent).toBe('');
  });

  it('opens an official page in a new tab that cannot reach back', () => {
    render(<Live data={price} />);
    const link = screen.getByRole('link', { name: /Open the exchange page/ });
    expect(link.getAttribute('href')).toBe('https://www.nasdaq.com/market-activity/stocks/aapl');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('reads the source again in place, and the answer takes the card’s place', async () => {
    api.refreshArtifact.mockResolvedValue({ artifacts: [{ type: 'stock_quote', data: {} }] });
    render(<Live data={price} />);
    fireEvent.click(screen.getByRole('button', { name: /Try again now/ }));
    expect((await screen.findByTestId('embedded')).textContent).toBe('stock_quote');
    // Pressed for, so a source the server leaves alone for a while is asked all the same.
    expect(api.refreshArtifact).toHaveBeenCalledWith('get_stock', { symbol: 'AAPL' }, { asked: true });
    expect(screen.queryByText('Get the live price for AAPL')).toBeNull();
  });

  it('says in its own words that it failed again, never the words of the failure', async () => {
    api.refreshArtifact.mockRejectedValue(new Error('upstream 502 SOME_KEY missing'));
    render(<Live data={price} />);
    fireEvent.click(screen.getByRole('button', { name: /Try again now/ }));
    expect(await screen.findByText(/Still no answer/)).toBeTruthy();
    expect(document.body.textContent).not.toContain('502');
    expect(screen.getByRole('button', { name: /Try again now/ })).toBeTruthy();
  });

  it('keeps a live card on the turn, and a reload shows it and not the offer', async () => {
    api.refreshArtifact.mockResolvedValue({ artifacts: [] });
    const kept: (ChatArtifactState | null)[] = [];
    const first = render(<Live data={price} onState={(s) => kept.push(s)} />);
    fireEvent.click(screen.getByRole('button', { name: /Keep a live card here/ }));
    expect(kept.at(-1)?.result?.next).toEqual({ did: 'watching', route: 1 });
    expect(screen.getByText('The live price for AAPL')).toBeTruthy();
    first.unmount();
    render(<Live data={price} passed state={kept.at(-1)!} />);
    expect(screen.getByText('The live price for AAPL')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Try again now/ })).toBeNull();
  });

  it('sends the offered message once, and then says so', () => {
    render(<Live data={price} />);
    fireEvent.click(screen.getByRole('button', { name: /Look at the news instead/ }));
    expect(sent).toEqual(['What is the latest news on AAPL?']);
    expect(screen.getByText('Sent to the chat')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('puts an unfinished message in the box and does not send it', () => {
    const drafts: string[] = [];
    const onCompose = (e: Event) => drafts.push((e as CustomEvent<{ text: string }>).detail.text);
    window.addEventListener('dreamstream:compose', onCompose);
    render(<Live data={{ title: 'Which repository?', routes: [{ kind: 'compose', label: 'Name the repository', text: 'Open a codespace for ' }] }} />);
    fireEvent.click(screen.getByRole('button', { name: /Name the repository/ }));
    window.removeEventListener('dreamstream:compose', onCompose);
    expect(drafts).toEqual(['Open a codespace for ']);
    expect(sent).toEqual([]);
  });

  it('opens the keys page for a missing key', () => {
    render(<Live data={{ title: 'Add an image key', routes: [{ kind: 'open_settings', tab: 'general', label: 'Open settings' }] }} />);
    fireEvent.click(screen.getByRole('button', { name: /Open settings/ }));
    expect(nav.requestAccountSettings).toHaveBeenCalledWith('settings');
  });

  it('is one line with its first way once the chat has moved on, and at a glance', () => {
    const { container, rerender } = render(<Live data={price} passed />);
    expect(container.querySelector('[data-next-routes="line"]')).toBeTruthy();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    rerender(
      <DensityProvider value="compact">
        <Live data={price} />
      </DensityProvider>
    );
    expect(container.querySelector('[data-next-routes="line"]')).toBeTruthy();
  });

  it('does nothing for real outside a chat', () => {
    render(<NextRoutesCard data={price} renderEmbedded={() => null} />);
    for (const button of screen.getAllByRole('button')) fireEvent.click(button);
    expect(api.refreshArtifact).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
    expect(screen.getAllByText('This works in your own chat.').length).toBeGreaterThan(0);
  });
});

describe('linking an account', () => {
  it('asks the chat for its Connectors page with the account named, and sends the question again once when it is linked', () => {
    const asked: ChatSettingsRequest[] = [];
    render(<ChatWithSettings asked={asked}><Live data={calendar} /></ChatWithSettings>);
    fireEvent.click(screen.getByRole('button', { name: /Connect Google Calendar/ }));
    expect(asked).toEqual([{ tab: 'connectors', accounts: ['google_calendar'] }]);
    act(() => tellAccountsLinked(['gmail']));
    expect(sent).toEqual([]);
    act(() => tellAccountsLinked(['gmail', 'google_calendar']));
    act(() => tellAccountsLinked(['google_calendar']));
    expect(sent).toEqual(['What is on my calendar tomorrow?']);
    expect(screen.getByText(/Google Calendar is connected. Your question was sent again./)).toBeTruthy();
  });

  it('sends nothing for an account linked without this card: a reload, or another card’s button', () => {
    render(<ChatWithSettings asked={[]}><Live data={calendar} /></ChatWithSettings>);
    act(() => tellAccountsLinked(['google_calendar']));
    expect(sent).toEqual([]);
  });

  it('waits for a press when the chat has moved on', () => {
    render(<ChatWithSettings asked={[]}><Live data={calendar} passed /></ChatWithSettings>);
    fireEvent.click(screen.getByRole('button', { name: /Connect Google Calendar/ }));
    act(() => tellAccountsLinked(['google_calendar']));
    expect(sent).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: /Ask again/ }));
    expect(sent).toEqual(['What is on my calendar tomorrow?']);
  });

  it('says where to go when no chat is there to open its settings', () => {
    render(<Live data={calendar} />);
    fireEvent.click(screen.getByRole('button', { name: /Connect Google Calendar/ }));
    expect(screen.getByText('Open Settings, then Connectors, to link it.')).toBeTruthy();
  });
});

describe('drawing a picture', () => {
  // The card loads this part when it is needed; here it is loaded once, so no test waits on a slow import.
  beforeAll(async () => { await import('./DrawPicture'); }, 60_000);
  const route = { provider: 'gemini', payer: 'platform', model: 'google/gemini-2.5-flash-image' };

  it('says the price first and draws nothing before the press', async () => {
    images.loadStandaloneRoute.mockResolvedValue(route);
    images.renderStandalone.mockResolvedValue({ imageId: 'person-1/a.png', imageUrl: 'https://img.example/a.png?token=1', createdAt: '2026-01-01T00:00:00Z' });
    const kept: (ChatArtifactState | null)[] = [];
    render(<Live data={picture} onState={(s) => kept.push(s)} />);
    expect(await screen.findByText('≈0.4% of your usage an image')).toBeTruthy();
    expect(images.renderStandalone).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('What will be drawn'), { target: { value: 'A lighthouse at dawn' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Draw it' })); });
    expect(images.renderStandalone).toHaveBeenCalledTimes(1);
    const [owner, words, aspect, refs, id, , options] = images.renderStandalone.mock.calls[0];
    expect([owner, words, aspect, refs]).toEqual(['person-1', 'A lighthouse at dawn', '16:9', []]);
    expect(id).toBeTruthy();
    expect(options.allowPaidImage).toBe(false);
    expect((await screen.findByRole('img')).getAttribute('src')).toContain('a.png');
    // The address runs out, so only the picture's own name is kept.
    expect(kept.at(-1)?.result?.next).toEqual({ did: 'drawn', route: 0, imageId: 'person-1/a.png', at: '2026-01-01T00:00:00Z' });
    expect(JSON.stringify(kept)).not.toContain('token');
  });

  it('opens a drawn picture again by its name after a reload, and asks no price', async () => {
    images.reopenStandalone.mockResolvedValue({ imageId: 'person-1/a.png', imageUrl: 'https://img.example/a.png?token=2', createdAt: '' });
    render(<Live data={picture} passed state={{ status: 'done', at: 1, result: { next: { did: 'drawn', route: 0, imageId: 'person-1/a.png' } } }} />);
    await waitFor(() => expect(screen.getByRole('img').getAttribute('src')).toContain('token=2'));
    expect(images.loadStandaloneRoute).not.toHaveBeenCalled();
  });

  it('with free models only, a paid picture is a press of its own', async () => {
    images.loadStandaloneRoute.mockRejectedValue(Object.assign(new Error('no free model'), { code: 'NO_FREE_MODEL_AVAILABLE', details: { provider: 'openrouter', payer: 'platform', model: 'google/gemini-2.5-flash-image' } }));
    images.renderStandalone.mockRejectedValue(Object.assign(new Error('raw words'), { code: 'IMAGE_KEY_EXHAUSTED' }));
    render(<Live data={picture} />);
    const button = await screen.findByRole('button', { name: 'Draw this paid picture' });
    await act(async () => { fireEvent.click(button); });
    expect(images.renderStandalone.mock.calls[0][6]).toMatchObject({ allowPaidImage: true, expectedRoute: { provider: 'openrouter', payer: 'platform' } });
    expect(await screen.findByText(/Your OpenRouter key has reached its limit/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open API keys' })).toBeTruthy();
    expect(document.body.textContent).not.toContain('raw words');
  });

  it('an old offer reads no price until it is pressed', () => {
    render(<Live data={picture} passed />);
    expect(images.loadStandaloneRoute).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Draw it/ })).toBeTruthy();
  });
});
