// QA scene `source-links`: what a source looks like everywhere it appears, on invented data (no network, no spend):
// links and numbers in an answer, the marks after a fact in a card, the sources row under an answer, one source, and a
// link nobody vouches for. Every panel opens on hover, on focus or on a tap.
//
//   ?surface=app&scene=source-links

import React from 'react';
import type { ChatCitation } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { ChatMarkdown } from '../../../components/chat/ChatMarkdown';
import { ChatMessageView } from '../../../components/chat/ChatMessageView';
import { CHAT_COLUMN } from '../../../components/chat/chatColumn';
import { SourceLink, SourceMarks, type LinkSource } from '../../../components/chat/SourceLink';
import { CANVAS_BG, INK, OVERLINE, WIDGET_BODY, WIDGET_LABEL, WIDGET_VALUE } from '../../../components/chat/studioDesign';
import type { ChatTurn } from '../../../services/chatStorage';
import type { QaAppScene } from '../index';

const READ_AT = new Date().toISOString();

const CITATIONS: ChatCitation[] = [
  {
    url: 'https://www.valleyrail.example/trains/the-voyager', title: 'The Voyager: trains between Ollanta and the hot springs', n: 1, readAt: READ_AT, publishedAt: '2026-11-03',
    snippet: 'Trains run all year. The journey from Ollanta takes 1 hour 30 minutes and the first train leaves at 05:05. In the wet season a bus covers the first part of the line, which adds two hours. Book at least three weeks ahead for July and August.'
  },
  {
    url: 'https://ruins.example/entradas', title: 'Opening hours and entrance fees', n: 2, readAt: READ_AT,
    snippet: 'The site opens daily from 6 am to 5:30 pm. Tickets for circuit 2 cost 152 soles for foreign adults and are sold for a fixed hour of entry. Bring the passport used for the booking.'
  },
  {
    url: 'https://en.wikipedia.org/wiki/Machu_Picchu', title: 'Machu Picchu', n: 3, readAt: READ_AT, credit: 'Wikipedia, CC BY-SA 4.0',
    snippet: 'Machu Picchu is a 15th-century Inca citadel located in the Eastern Cordillera of southern Peru on a mountain ridge at 2,430 meters.'
  },
  { url: 'https://news.example/redirect/abc', site: 'The Valley Post', title: 'Lower trail reopens after repairs', publishedAt: '2026-12-28', readAt: READ_AT, snippet: 'The lower trail reopened on Monday after three weeks of repairs, the park said.' },
  { url: 'https://travelnotes.example/peru/when-to-go', title: 'When to go: a month by month guide with a very long title that has to take a second line and then stop', readAt: READ_AT, snippet: 'May and September have dry days and fewer people than July.' },
  { url: 'https://forum.example/t/99281', title: 'Is the bus worth it?' }
];

const ANSWER = [
  'Go in **May or September**: dry days, and [fewer people than July](https://travelnotes.example/peru/when-to-go).',
  '',
  'The train from Ollanta takes 1 hour 30 minutes, and the first one leaves at 05:05 [1]. Circuit 2 costs 152 soles for an adult [2]. The citadel is from the 15th century and stands at 2,430 meters [2][3].',
  '',
  '- The [lower trail is open again](https://news.example/redirect/abc) since Monday.',
  '- Timetable: https://www.valleyrail.example/trains/the-voyager?utm_source=chat&session=8842199',
  '- A map somebody made: https://maps.example/share/the-valley-on-foot?key=9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f'
].join('\n');

const turn = (id: string, extra: Partial<ChatTurn>): ChatTurn => ({ id, role: 'assistant', content: '', createdAt: 1, timestamp: 1, model: 'fixture/fixture-mid', durationMs: 4_200, ...extra } as unknown as ChatTurn);

type Keyed = LinkSource & { key: string };
const BOARD: Keyed[] = CITATIONS.map((c, i) => ({ ...c, key: `s${i + 1}` }));

const Block: React.FC<{ name: string; children: React.ReactNode }> = ({ name, children }) => (
  <section data-qa-block={name} className="flex flex-col gap-3">
    <h2 className={cn('m-0', OVERLINE)}>{name}</h2>
    {children}
  </section>
);

function SourceLinksScene() {
  return (
    <main data-qa-scene="source-links" className={cn('min-h-screen px-4 py-8', CANVAS_BG, INK)}>
      <div className={cn(CHAT_COLUMN, 'flex flex-col gap-12')}>
        <Block name="An answer with sources">
          <ChatMessageView turn={turn('qa-links-1', { content: ANSWER, citations: CITATIONS, toolEvents: [{ tool: 'web_search', ok: true, query: 'machu picchu train and tickets', summary: '6 results' }] as ChatTurn['toolEvents'] })} isLast />
        </Block>
        <Block name="Marks after a fact">
          <dl className="m-0 grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-x-6 gap-y-3 coarse:gap-y-7">
            <dt className={WIDGET_LABEL}>Entrance</dt>
            <dd className={cn('m-0', WIDGET_VALUE)}>152 soles, circuit 2 <SourceMarks src={['s2']} sources={BOARD} /></dd>
            <dt className={WIDGET_LABEL}>Train</dt>
            <dd className={cn('m-0', WIDGET_VALUE)}>1 h 30 from Ollanta <SourceMarks src={['s1', 's2', 's3', 's5']} sources={BOARD} /></dd>
            <dt className={WIDGET_LABEL}>Trail</dt>
            <dd className={cn('m-0', WIDGET_BODY)}>The lower trail reopened on Monday. <SourceMarks src={['s4', 's1']} sources={BOARD} /></dd>
          </dl>
        </Block>
        <Block name="One source">
          <ChatMessageView turn={turn('qa-links-2', { content: 'It opens at 6 in the morning.', citations: [CITATIONS[1]].map(({ n: _n, ...c }) => c) })} isLast />
        </Block>
        <Block name="An older answer, without words">
          <ChatMessageView turn={turn('qa-links-3', { content: 'Two pages were found.', citations: CITATIONS.slice(0, 2).map(({ url, title }) => ({ url, title })) })} isLast />
        </Block>
        <Block name="A link nobody vouches for">
          <ChatMarkdown text="Somebody wrote [a guide to the valley](https://guides.example/valley)." className="text-[length:var(--ds-text-md)]" />
        </Block>
        <Block name="At the edge">
          <p className={cn('m-0 text-right', WIDGET_BODY)}>Tickets cost 152 soles. <SourceLink source={CITATIONS[1]}>the fee table</SourceLink></p>
        </Block>
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'source-links', title: 'Source links: the words behind a link', Scene: SourceLinksScene };
export default scene;
