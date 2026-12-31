// The gallery's sample of an answer with sources, on invented pages: links and numbers that show the words behind them,
// marks after a fact, and the list under the answer.
import React from 'react';
import type { ChatCitation } from '../../apiTypes';
import { cn } from '../../lib/utils';
import { ChatMarkdown } from './ChatMarkdown';
import { SourceMarks } from './SourceLink';
import { SourcesProvider } from './sourcesContext';
import { SourcesRow } from './SourcesRow';
import { WIDGET_VALUE } from './studioDesign';

const SOURCES: ChatCitation[] = [
  { url: 'https://valleyrail.example/voyager', title: 'Trains to the ruins', n: 1, publishedAt: '2026-11-03', snippet: 'Trains run all year. The journey takes 1 hour 30 minutes and the first train leaves at 05:05. Book three weeks ahead for July.' },
  { url: 'https://ruins.example/fees', title: 'Opening hours and entrance fees', n: 2, snippet: 'The site opens daily from 6 am to 5:30 pm. Tickets for circuit 2 cost 152 soles for adults.' },
  { url: 'https://travelnotes.example/when-to-go', title: 'When to go, month by month', snippet: 'May and September have dry days and fewer people than July.' }
];
const ANSWER = 'Go in May or September: [fewer people than July](https://travelnotes.example/when-to-go). The train takes 1 hour 30 minutes [1], and a ticket for circuit 2 costs 152 soles [2].';
const KEYED = SOURCES.map((s, i) => ({ ...s, key: String(i) }));

export const SourcesDemo: React.FC = () => (
  <div className="min-w-0">
    <SourcesProvider citations={SOURCES} answer={ANSWER} preview="ask">
      <ChatMarkdown text={ANSWER} />
    </SourcesProvider>
    <p className={cn('m-0 mt-3', WIDGET_VALUE)}>152 soles, circuit 2 <SourceMarks src={['1', '0']} sources={KEYED} fact="152 soles, circuit 2" /></p>
    <SourcesRow citations={SOURCES} answer={ANSWER} />
  </div>
);
