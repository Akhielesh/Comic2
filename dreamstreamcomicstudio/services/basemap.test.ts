import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Leaflet from 'leaflet';
import { TILE_FAILURES, addBasemap, basemapFor } from './basemap';

const root = join(__dirname, '..');

describe('the map background', () => {
  it('needs no key, credits its source, and darkens only the tiles', () => {
    const light = basemapFor(false, {});
    expect(light.url).toContain('tile.openstreetmap.org');
    expect(light.attribution).toContain('openstreetmap.org/copyright');
    expect(light.className).toBeUndefined();
    expect(basemapFor(true, {}).className).toBe('ds-map-dark');
  });

  it('takes the provider from the settings when there is one', () => {
    const own = basemapFor(false, { VITE_MAP_TILES_URL: 'https://tiles.example/{z}/{x}/{y}.png', VITE_MAP_TILES_ATTRIBUTION: '© Example' });
    expect(own).toMatchObject({ url: 'https://tiles.example/{z}/{x}/{y}.png', attribution: '© Example' });
  });

  it('is the only file that names a tile host', () => {
    const named: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== 'node_modules' && entry.name !== 'dist') walk(path);
        } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
          // A tile template: three slashes of zoom, column and row. Rain radar is a layer over the map, not the map.
          if (/https:\/\/[^'"`\s]*\{z\}\/\{x\}\/\{y\}/.test(readFileSync(path, 'utf8').replace(/https:\/\/tilecache\.rainviewer\.com[^`]*/g, ''))) named.push(relative(root, path));
        }
      }
    };
    ['components', 'services', 'lib', 'hooks'].forEach((dir) => {
      try {
        walk(join(root, dir));
      } catch {
        // A folder this checkout does not have.
      }
    });
    expect(named).toEqual(['services/basemap.ts']);
  });
});

describe('tiles that do not load', () => {
  afterEach(() => document.documentElement.classList.remove('dark'));

  const fakeLeaflet = () => {
    const layers: { url: string; fire: (event: string) => void; removed: boolean }[] = [];
    const L = {
      tileLayer: (url: string) => {
        const on = new Map<string, () => void>();
        const layer = {
          url,
          removed: false,
          on: (e: string, f: () => void) => on.set(e, f),
          fire: (e: string) => on.get(e)?.(),
          addTo: () => layer,
          remove: () => {
            layer.removed = true;
          }
        };
        layers.push(layer);
        return layer;
      }
    };
    return { L: L as unknown as typeof Leaflet, layers };
  };

  it('says so after a few failures and takes it back when one loads', () => {
    const { L, layers } = fakeLeaflet();
    const onMissing = vi.fn();
    addBasemap(L, {} as Leaflet.Map, { onMissing });
    for (let i = 1; i < TILE_FAILURES; i += 1) layers[0].fire('tileerror');
    expect(onMissing).not.toHaveBeenCalled();
    layers[0].fire('tileerror');
    expect(onMissing).toHaveBeenLastCalledWith(true);
    layers[0].fire('tileload');
    expect(onMissing).toHaveBeenLastCalledWith(false);
  });

  it('follows the theme and stops when the map goes', async () => {
    const { L, layers } = fakeLeaflet();
    const stop = addBasemap(L, {} as Leaflet.Map);
    document.documentElement.classList.add('dark');
    await Promise.resolve();
    expect(layers).toHaveLength(2);
    expect(layers[0].removed).toBe(true);
    stop();
    document.documentElement.classList.remove('dark');
    await Promise.resolve();
    expect(layers).toHaveLength(2);
  });
});
