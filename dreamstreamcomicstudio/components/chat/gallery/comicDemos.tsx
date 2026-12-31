// A made-up story for the gallery, and made-up comics with where each of them stands. No comic of anybody's.
import React from 'react';
import type { ComicIdeaArtifact, ComicStatusArtifact } from '../../../apiTypes';
import type { Project } from '../../../types';
import { ChatComicsContext } from '../artifacts/chatComicsContext';
import { ComicIdeaCard } from '../artifacts/ComicIdeaCard';
import { ComicStatusCard } from '../artifacts/ComicStatusCard';
import { DensityProvider } from '../artifacts/kit';
import type { GalleryDemo } from '../ComponentGallery';

const idea: ComicIdeaArtifact = {
  title: 'The Lantern Fox',
  logline: 'A shy fox carries the last lantern across a frozen lake to bring the morning back to her village.',
  format: 'Storybook', pages: 8, look: 'Ink wash, moonlit blues', feel: 'Quiet',
  cast: [{ name: 'Wren', role: 'the fox who carries the lantern' }, { name: 'Old Moss', role: 'a heron who knows the ice' }],
  beats: [
    'The sun has not come up for nine days, and every lamp in the village is out but one.',
    'Wren, who never speaks up, says she will take it over the lake.',
    'Halfway across the ice begins to sing. Old Moss tells her to sing back.',
    'The wind takes the flame. In the dark she sees that the snow itself glows.',
    'On the far shore she lifts the empty lantern, and the morning climbs in.'
  ]
};
const older: ComicIdeaArtifact = { title: 'Moon Fox', logline: 'A fox chases the moon.' };
const long: ComicIdeaArtifact = {
  title: 'Der Leuchtturmwärter und die Wolkenkratzerkletterergewerkschaft', format: 'Manga', pages: 40,
  logline: 'حارس منارة يكتشف أن الضوء الذي يرعاه منذ ثلاثين عاما لا يصل إلى أي سفينة، فيخرج ليبحث عن السبب.',
  cast: Array.from({ length: 8 }, (_, i) => ({ name: ['Nadir', 'Frau Oberhuber-Schreckenbach', '小林', 'Ines'][i % 4], role: i % 2 ? 'climbs' : undefined })),
  beats: ['لم تأت سفينة منذ سنوات.', 'Er zählt die Umdrehungen der Lampe.', '灯りは雲に届いていた。', 'They climb.', 'Nobody is there.', 'Then a horn, very far away.']
};

const at = (over: Record<string, unknown>) => ({ v: 1 as const, stage: { v: 1, stage: 'draw', done: ['story', 'style', 'plan'], pages: 8, planned: 8, drawn: 5, current: 4, outOfDate: 1, drawing: 1, withheld: 0, failed: 0, looks: 0, paused: false, next: 'review_estimate', ...over }, needs: null as string | null });
const status: ComicStatusArtifact = {
  projectId: 'demo-comic', title: 'The Lantern Fox', logline: 'A shy fox carries the last lantern across a frozen lake.',
  status: { ...at({}), needs: 'approval' }, others: 3
};
/** A cover drawn here from plain shapes: a lake, a moon and a small light. */
const cover = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><rect width="200" height="300" fill="#1c2733"/><circle cx="142" cy="74" r="26" fill="#e9e4d4"/><path d="M0 170l46-34 34 22 40-30 80 44v128H0z" fill="#2c3b4a"/><path d="M0 214h200v86H0z" fill="#8fa3b0"/><path d="M0 232c60-10 120 12 200-2v70H0z" fill="#a9bac4"/><circle cx="84" cy="222" r="20" fill="#f3d9a0" opacity=".55"/><circle cx="84" cy="222" r="7" fill="#fbeecb"/><path d="M58 236l16-16 12 4 10 14z" fill="#20262c"/></svg>')}`;
const project = (id: string, name: string, days: number, state: Record<string, unknown>): Project => ({ id, name, createdAt: 0, updatedAt: Date.now() - days * 86_400_000, state } as unknown as Project);
const mine: Project[] = [
  project('demo-comic', 'The Lantern Fox', 0, { studioStatus: status.status, coverImageUrl: cover, overview: status.logline }),
  project('demo-2', 'Nine Days of Rain', 2, { studioStatus: { ...at({ stage: 'style', done: ['story'], pages: 0, planned: 0, drawn: 0, current: 0, outOfDate: 0, drawing: 0, looks: 4, next: 'pick_look' }), needs: 'style' } }),
  project('demo-3', 'The Bakery on the Hill', 6, { studioStatus: at({ stage: 'plan', done: ['story', 'style'], pages: 12, planned: 7, drawn: 0, current: 0, outOfDate: 0, drawing: 0, next: 'plan_pages' }) }),
  project('demo-4', 'Two Left Shoes', 11, { studioStatus: at({ drawn: 6, current: 6, outOfDate: 0, drawing: 0, next: 'draw_rest' }) })
];
const big: ComicStatusArtifact = { projectId: 'demo-big', title: 'A Very Long Night', updatedAt: Date.now() - 3 * 86_400_000, status: at({ pages: 64, planned: 64, drawn: 41, current: 38, outOfDate: 2, redrawFailed: 1, drawing: 3, failed: 2, withheld: 1, next: 'draw_rest' }) };

export const COMIC_DEMOS: GalleryDemo[] = [
  { title: 'Comic idea from a chat (the story in panels · who is in it · way of telling, pages and feel · opens as a new comic)', type: 'comic_idea', category: 'World & media', node: <ComicIdeaCard data={idea} /> },
  { title: 'Comic idea, at a glance', type: 'comic_idea', category: 'World & media', node: <DensityProvider value="compact"><ComicIdeaCard data={idea} /></DensityProvider> },
  { title: 'Comic idea with only a line, as older answers have it', type: 'comic_idea', category: 'World & media', state: true, node: <ComicIdeaCard data={older} /> },
  { title: 'Comic idea in other languages, right to left, with a large cast', type: 'comic_idea', category: 'World & media', state: true, node: <ComicIdeaCard data={long} /> },
  { title: 'How a comic is going (cover · five steps · its pages · what it waits on · your other comics)', type: 'comic_status', category: 'World & media', node: <ChatComicsContext.Provider value={mine}><ComicStatusCard data={status} /></ChatComicsContext.Provider> },
  { title: 'How a comic is going, at a glance', type: 'comic_status', category: 'World & media', node: <DensityProvider value="compact"><ChatComicsContext.Provider value={mine}><ComicStatusCard data={status} /></ChatComicsContext.Provider></DensityProvider> },
  { title: 'A long comic with pages in trouble, as it was three days ago', type: 'comic_status', category: 'World & media', state: true, node: <ComicStatusCard data={big} /> },
  { title: 'A published comic', type: 'comic_status', category: 'World & media', state: true, node: <ComicStatusCard data={{ projectId: 'demo-p', title: 'Sea Song', published: true }} /> },
  { title: 'An older comic without a status', type: 'comic_status', category: 'World & media', state: true, node: <ComicStatusCard data={{ projectId: 'demo-o', title: 'Old One' }} /> }
];
