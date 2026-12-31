// Skies for the gallery. The places are real and so is every position in them: skySamples.json is what the tool answers
// for those nights, and skyDemos.test.ts works the same nights out again. Only the cloud, the storm figures and the orbit
// of the station are made up.
import React from 'react';
import type { SkyTonightArtifact } from '../../../apiTypes';
import { SkyTonightCard } from '../artifacts/SkyTonightCard';
import samples from './skySamples.json';

export const SKY_SAMPLES = samples as unknown as Readonly<Record<'full' | 'asked' | 'north' | 'down' | 'bright', SkyTonightArtifact>>;

/** The minute each sample was taken, so that "tonight" stays the night it was asked on. */
const takenAt = (d: SkyTonightArtifact): number => Date.parse(d.checkedAt);

export const SKY_DEMOS: { title: string; type: string; category: 'World & media'; state?: true; node: React.ReactNode }[] = [
  { title: 'Sky tonight (what is up and where to look · drag the hour and turn the sky · dates ahead)', type: 'sky_tonight', category: 'World & media', node: <SkyTonightCard data={SKY_SAMPLES.full} now={takenAt(SKY_SAMPLES.full)} /> },
  { title: 'Sky tonight · what is that light in the west', type: 'sky_tonight', category: 'World & media', state: true, node: <SkyTonightCard data={SKY_SAMPLES.asked} now={takenAt(SKY_SAMPLES.asked)} /> },
  { title: 'Sky tonight · polar night with northern lights', type: 'sky_tonight', category: 'World & media', state: true, node: <SkyTonightCard data={SKY_SAMPLES.north} now={takenAt(SKY_SAMPLES.north)} /> },
  { title: 'Sky tonight · a night that never gets dark', type: 'sky_tonight', category: 'World & media', state: true, node: <SkyTonightCard data={SKY_SAMPLES.bright} now={takenAt(SKY_SAMPLES.bright)} /> },
  { title: 'Sky tonight · no source answered', type: 'sky_tonight', category: 'World & media', state: true, node: <SkyTonightCard data={SKY_SAMPLES.down} now={takenAt(SKY_SAMPLES.down)} /> }
];
