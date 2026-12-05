// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The headline privacy statements a parent reads before trusting a baby
 * monitor must say what really happens (as the FAQ does): the picture and
 * sound pass through our server not only when a network blocks the direct
 * connection, but also for a moment while a connection starts and when the
 * camera is full — and that path is not end-to-end encrypted. The direct path
 * is "a direct, encrypted connection between your devices", never called
 * end-to-end.
 */
const source = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const statements = {
  'camera setup (MonitorCamera)': source('../views/MonitorCamera.tsx'),
  'guide, monitor step (Guide)': source('../components/Guide.tsx'),
  'how it works (MonitorHome)': source('../views/MonitorHome.tsx'),
};

/**
 * Everywhere the monitor describes the picture's path: the three statements above, the
 * viewer's relay pill and tooltip, and the safety card's link line. `relay` marks the files
 * that name the relay as not end-to-end encrypted, so the check below must find those sentences.
 */
const pathCopy: Record<string, { text: string; relay: boolean }> = {
  ...Object.fromEntries(Object.entries(statements).map(([where, text]) => [where, { text, relay: true }])),
  'relay pill and tooltip (MonitorViewer)': { text: source('../views/MonitorViewer.tsx'), relay: true },
  'safety card (SafetyCard)': { text: source('../views/monitor/SafetyCard.tsx'), relay: false },
};

describe('privacy copy: the in-app statements match the FAQ', () => {
  for (const [where, text] of Object.entries(statements)) {
    it(`${where}: names every time the server carries the picture, and that it isn't end-to-end encrypted then`, () => {
      // The old wording: "only when a network blocks that", inside "encrypted (…)".
      expect(text).not.toMatch(/only when a network blocks/);
      expect(text).not.toMatch(/encrypted \(through our server/);
      expect(text).toMatch(/a direct, encrypted connection between your devices wherever the network allows/);
      expect(text).toMatch(/For a moment while a connection starts, when a network blocks direct video, or when the camera is full/);
      expect(text).toMatch(/in memory only, never stored, not end-to-end encrypted/);
    });
  }
});

describe('privacy copy: the direct picture is never called end-to-end encrypted', () => {
  for (const [where, { text, relay }] of Object.entries(pathCopy)) {
    it(`${where}: every "end-to-end" says "not", or is the relay sealed with the family's key`, () => {
      // Every user-facing sentence that says "end-to-end" says it is not, or is the relay sealed
      // with the family's key (shown only while sealed pictures open). Code comments are skipped.
      const ui = text.split('\n').filter((line) => !/^\s*(?:\/\/|\*|\/\*|\{\/\*)/.test(line)).join('\n');
      const claims = ui.split(/(?<=[.!?])\s+|['`]/).filter((sentence) => /end-to-end/i.test(sentence));
      if (relay) expect(claims.length).toBeGreaterThan(0);
      expect(claims.filter((sentence) => !/\bnot end-to-end\b|with your family’s key/.test(sentence))).toEqual([]);
      expect(text).not.toMatch(/device-to-device, end-to-end|end-to-end\s+encrypted device-to-device|like a direct connection|the way the direct connection is/);
    });
  }

  it('the viewer tooltip says the relay is not end-to-end encrypted without comparing it to the direct picture', () => {
    const viewer = pathCopy['relay pill and tooltip (MonitorViewer)'].text;
    expect(viewer).toMatch(/passed along in memory, never stored, but not end-to-end encrypted\./);
  });
});
