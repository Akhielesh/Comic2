import { describe, expect, it } from 'vitest';
import React from 'react';
import { ARTIFACT_TYPES } from '../artifacts/ChatArtifacts';
import { GALLERY_DEMOS, type GalleryDemo } from '../ComponentGallery';
import { WIDGET_CATALOG } from '../widgetCatalog';
import { boardTileFor, boardWidgetFor, startValues } from './boardTile';
import { relDate, relDay, relHours, relLabel, relMonthYear, relWorkday } from './demoDates';
import { dayOut } from './roadDemo';
import { buildWallItems, itemsForNeed, searchWall, wallSections } from './wallItems';
import { DEVELOPER_ONLY, NEEDS, WIDGET_COPY } from './widgetCopy';

const items = buildWallItems(GALLERY_DEMOS);
const labels = (query: string) => searchWall(items, query).map((i) => i.label);

describe('the wall', () => {
  it('gives every widget a plain name, one line, an example to ask for and a need', () => {
    for (const i of items) {
      expect(i.label, i.id).toBeTruthy();
      expect(i.line, i.id).toBeTruthy();
      expect(i.prompt, i.id).toBeTruthy();
      expect(i.needs.length, i.id).toBeGreaterThan(0);
      // No jargon separators, exclamation marks or em dashes in what people read.
      expect(`${i.label} ${i.line} ${i.prompt}`, i.id).not.toMatch(/[·!—_]/);
    }
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    expect(new Set(items.map((i) => i.label)).size).toBe(items.length);
  });

  it('shows every widget type people can get, and none of the developer ones or the settled states', () => {
    const shown = new Set(items.map((i) => i.type));
    expect(ARTIFACT_TYPES.filter((t) => !DEVELOPER_ONLY.has(t) && !shown.has(t))).toEqual([]);
    for (const t of DEVELOPER_ONLY) expect(shown.has(t)).toBe(false);
    expect(GALLERY_DEMOS.filter((d) => d.state).length).toBeGreaterThan(0);
    expect(items.some((i) => GALLERY_DEMOS.find((d) => d.node === i.node)?.state)).toBe(false);
  });

  it('describes only real widget types', () => {
    expect(Object.keys(WIDGET_COPY).filter((t) => !ARTIFACT_TYPES.includes(t))).toEqual([]);
  });

  it('places a widget nobody has described yet by its category, and names it from its title', () => {
    const demo: GalleryDemo = { title: 'Fare finder (cheapest · fastest)', type: 'brand_new', category: 'Travel & life', node: React.createElement('i') };
    const [item] = buildWallItems([demo]);
    expect(item).toMatchObject({ label: 'Fare finder', needs: ['travel'], prompt: undefined });
    expect(searchWall([item], 'fare')).toHaveLength(1);
  });

  it('gives a second sample of a widget its own tile only when it has its own name', () => {
    const quiz = (over: Partial<GalleryDemo>): GalleryDemo => ({ title: 'Quiz again', type: 'quiz', node: React.createElement('i'), ...over });
    expect(buildWallItems([quiz({}), quiz({})]).map((i) => i.label)).toEqual(['Quiz']);
    expect(buildWallItems([quiz({}), quiz({ label: 'True or false' })]).map((i) => [i.id, i.label])).toEqual([['quiz', 'Quiz'], ['quiz-2', 'True or false']]);
  });

  it('fills all eight needs, showing each widget once in the All view unless a need is short of its own', () => {
    const sections = wallSections(items);
    expect(sections.map((s) => s.need)).toEqual(NEEDS.map((n) => n.id));
    for (const s of sections) expect(s.items.length, s.need).toBeGreaterThanOrEqual(3);
    const money = sections.find((s) => s.need === 'money')!.items;
    expect(money.every((i) => i.needs[0] === 'money')).toBe(true);
    expect(sections.find((s) => s.need === 'cook')!.items[0].label).toBe('Recipe');
  });

  it('finds widgets by name, by example and by need, names first', () => {
    expect(labels('budget')[0]).toBe('Trip budget');
    expect(labels('photosynthesis')).toContain('Quiz');
    expect(labels('dinner')).toEqual(expect.arrayContaining(['Recipe', 'Places nearby']));
    expect(labels('CALENDAR event')).toContain('New calendar event');
    expect(labels('zzz')).toEqual([]);
    expect(labels('  ')).toHaveLength(items.length);
  });

  it('puts a need’s own widgets before the ones that only help with it', () => {
    const work = itemsForNeed(items, 'work').map((i) => i.needs[0]);
    expect(work.indexOf('study')).toBeGreaterThan(work.lastIndexOf('work'));
  });
});

describe('sample dates', () => {
  const today = relDay(0);
  /** Every value under a key that names something still to come. */
  const upcoming = (value: unknown, key = '', path = ''): [string, string][] => {
    if (typeof value === 'string') return /^(due|targetDate|endDate|nextRelease|nextMeeting|departureDate|expiry|departTime|arriveTime|target)$/.test(key) ? [[path, value]] : [];
    if (!value || typeof value !== 'object' || React.isValidElement(value)) return [];
    // A step that is done keeps the day it was due.
    if ('doneOn' in value) return [];
    return Object.entries(value).flatMap(([k, v]) => upcoming(v, Array.isArray(value) ? key : k, `${path}.${k}`));
  };

  it('keeps everything a sample looks forward to in the future', () => {
    // The goal's hard state shows a step that is late on purpose.
    const dated = GALLERY_DEMOS.filter((d) => !(d.type === 'goal_tracker' && d.state)).flatMap((d) => (React.isValidElement(d.node) ? upcoming((d.node.props as { data?: unknown }).data, '', d.title) : []));
    expect(dated.length).toBeGreaterThan(20);
    expect(dated.filter(([, v]) => v.slice(0, 10) < today)).toEqual([]);
  });

  it('keeps the day out on one day, in order, at every hour', () => {
    for (let hour = 0; hour < 24; hour++) {
      const now = new Date(2026, 11, 31, hour, 40);
      const day = dayOut(now);
      expect([day.startDate, day.days![0].date], String(hour)).toEqual(['2026-12-31', '2026-12-31']);
      const times = day.days![0].stops!.map((s) => s.time!);
      expect(times, String(hour)).toEqual([...times].sort());
    }
  });

  it('works out dates from the day it is given, across a month and a year end', () => {
    const now = new Date(2026, 11, 28, 23, 58); // a Monday, two minutes before midnight
    expect(relDay(4, now)).toBe('2027-01-01');
    expect(relDate(4, '09:15', now)).toBe('2027-01-01T09:15:00');
    expect(relLabel(-28, now)).toBe('Nov 30');
    expect(relMonthYear(-12, now)).toBe('Dec 2025');
    expect(relHours(0.1, now)).toBe('2026-12-29T00:05:00');
    expect(relWorkday(0, new Date(2026, 11, 26))).toBe('2026-12-28');
    expect(relWorkday(-1, now)).toBe('2026-12-25');
    expect(relWorkday(5, now)).toBe('2027-01-04');
  });
});

describe('what a dashboard gets', () => {
  it('offers a board only for widgets a board can run, with a live tile ready to add', () => {
    const live = items.filter((i) => boardWidgetFor(i.type));
    expect(live.length).toBeGreaterThan(15);
    for (const i of live) {
      const def = boardWidgetFor(i.type)!;
      const tile = boardTileFor(def, startValues(i, def));
      expect(tile, i.label).not.toBeNull();
      expect(WIDGET_CATALOG.some((w) => w.tool === tile!.tool), i.label).toBe(true);
    }
    expect(boardWidgetFor('quiz')).toBeUndefined();
    expect(boardWidgetFor(undefined)).toBeUndefined();
  });

  it('carries over which game and which mailbox the tile showed', () => {
    const tile = (label: string) => {
      const i = items.find((x) => x.label === label)!;
      const def = boardWidgetFor(i.type)!;
      return boardTileFor(def, startValues(i, def));
    };
    expect(tile('2048')).toMatchObject({ tool: 'play_game', args: { game: '2048' } });
    expect(tile('Unread mail')).toMatchObject({ tool: 'email_inbox', args: { box: 'unread' } });
    expect(tile('Economy at a glance')).toMatchObject({ tool: 'show_macro_tiles' });
  });

  it('asks for what is missing instead of adding a blank tile', () => {
    const def = boardWidgetFor('weather')!;
    expect(boardTileFor(def, { location: ' ' })).toBeNull();
  });
});
