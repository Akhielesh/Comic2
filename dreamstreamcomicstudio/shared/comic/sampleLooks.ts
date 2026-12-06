// The looks the app ships real sample pages for (public/assets/comic-sample): a picture of the look itself, free and
// on hand on every surface. Shared so the server's one preset ranker (stylePresets.rankPresets withSampleArt) and the
// client's sample art (components/comicstudio/library/sampleArt.ts) read the same list.

export const SAMPLE_LOOKS = ['ligne-claire', 'manga-screentone', 'noir-ink', 'watercolor-storybook', 'indie-risograph', 'retro-pop'] as const;
export type SampleLook = (typeof SAMPLE_LOOKS)[number];

export const isSampleLook = (id: string): id is SampleLook => (SAMPLE_LOOKS as readonly string[]).includes(id);
