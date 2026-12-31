import { describe, expect, it } from 'vitest';
import { createDesignSession } from './session';

// The designs the Component Gallery shows are what the library makes, kept as files because the library itself stays
// on the server. After a change to the library that is meant to change them: npx vitest run shared/design3d/demos -u

const DIR = '../../components/chat/artifacts/design3d/';

const CASES: [string, Record<string, unknown>][] = [
  ['demoMotorcycle.json', { title: 'Futuristic electric motorcycle', summary: 'A light electric motorcycle with a structural battery case and hub-lit wheels.', base: { use: 'motorcycle', params: { style: 'futuristic' } } }],
  ['demoDelta.json', { title: 'Delta-wing survey drone', summary: 'A twin-fan delta, 60 cm across, laid out to survey from 2,000 metres.', base: { use: 'aircraft', params: { span: 600, length: 560, altitude: 2000, lights: true } } }]
];

describe('the Gallery designs', () => {
  it.each(CASES)('%s is what the library makes today', async (file, input) => {
    const { data } = createDesignSession(null).apply(input);
    await expect(JSON.stringify(data)).toMatchFileSnapshot(DIR + file);
  });
});
