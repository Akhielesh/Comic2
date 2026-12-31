import type { DesignEngineModule, EngineCheck } from '../engines.js';
import { surfacePoints } from '../measure.js';
import { massWords, tidyNumber, transformPoint } from '../solve.js';

// How it stands: mass, where it balances, and whether it tips. The base is the outline around everything that
// touches the ground; the design is steady while its balance point is over that base.

type P2 = [number, number];

const cross = (o: P2, a: P2, b: P2): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** The outline around a set of points, anticlockwise. */
export const convexHull = (points: P2[]): P2[] => {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const lower: P2[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: P2[] = [];
  for (let i = pts.length - 1; i >= 0; i -= 1) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
};

/** How far inside the outline a point is (negative: outside). */
export const insideMargin = (hull: P2[], p: P2): number => {
  let margin = Infinity;
  for (let i = 0; i < hull.length; i += 1) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    margin = Math.min(margin, cross(a, b, p) / len);
  }
  return margin;
};

export const mechanicsEngine: DesignEngineModule = {
  id: 'mechanics',
  label: 'Mechanics',
  about: 'mass, balance, and whether it stands or tips',
  inputs: 'every part\'s material, and specs.massG for a bought part whose real mass you know (a motor, a battery).',
  applies: ({ solved }) => solved.instanceCount > 0,
  run: ({ scene, solved }) => {
    const checks: EngineCheck[] = [];
    const heavy = solved.parts
      .map((p) => ({ name: p.part.name, total: p.mass * p.instances.length }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 3)
      .filter((p) => p.total > 0);
    const metrics = [{ label: 'Mass', value: massWords(solved.mass) }];
    if (heavy.length) metrics.push({ label: 'Heaviest', value: heavy.map((p) => `${p.name} ${massWords(p.total)}`).join(', ') });

    // What really meets the ground: the lowest points of the true shapes, not the boxes around them. A tyre touches
    // on a patch, not on its whole width.
    let floor = Infinity;
    const low: { part: string; at: [number, number, number] }[] = [];
    const reach = solved.bounds.min[2] + Math.max(2, solved.size[2] * 0.03);
    for (const p of solved.parts) {
      if (!p.instances.some((i) => i.bounds.min[2] <= reach)) continue;
      const own = surfacePoints(p.part);
      for (const i of p.instances) {
        if (i.bounds.min[2] > reach) continue;
        for (const q of own) {
          const at = transformPoint(i.matrix, q);
          if (at[2] < floor) floor = at[2];
          low.push({ part: p.part.id, at });
        }
      }
    }
    const tol = Math.max(0.5, solved.size[2] * 0.008);
    const down = low.filter((q) => q.at[2] <= floor + tol);
    const feet: P2[] = down.map((q) => [q.at[0], q.at[1]]);
    const hull = convexHull(feet);
    let headline = `It weighs about ${massWords(solved.mass)}.`;
    if (solved.balance && hull.length >= 3) {
      const xs = hull.map((p) => p[0]);
      const ys = hull.map((p) => p[1]);
      const baseW = Math.max(...xs) - Math.min(...xs);
      const baseD = Math.max(...ys) - Math.min(...ys);
      const height = solved.balance[2] - floor;
      const margin = insideMargin(hull, [solved.balance[0], solved.balance[1]]);
      metrics.push({ label: 'Base', value: `${tidyNumber(baseW)} × ${tidyNumber(baseD)} mm` });
      metrics.push({ label: 'Balance point', value: `${tidyNumber(height)} mm above the ground` });
      const named = (what: RegExp): boolean => solved.parts.some((p) => what.test(p.part.name) || what.test(p.of ?? ''));
      const inLine = scene.object === 'motorcycle' || scene.object === 'bicycle';
      const flies = scene.object === 'fixed_wing' || solved.parts.some((p) => p.part.kind === 'wing' && (p.part.span ?? 0) > solved.size[0] * 0.5);
      if (inLine) {
        // Two wheels in line balance only while they roll; standing still, it leans on its stand.
        const stand = named(/stand/i);
        headline = `About ${massWords(solved.mass)}. It balances while it moves${stand ? ', and leans on its stand when parked' : ''}.`;
        checks.push(stand ? { level: 'ok', text: 'Two wheels in line balance only while moving, as every motorcycle does; the stand holds it when it is parked.' } : { level: 'warn', text: 'It has two wheels in line and no stand, so nothing holds it up when it is parked. Add a side stand that reaches the ground.' });
      } else if (flies && margin < Math.max(...solved.size) * 0.02 && !named(/landing ?gear|undercarriage|main gear|landing leg|landing wheel/i)) {
        headline = `About ${massWords(solved.mass)}. It rests on its belly on the ground.`;
        checks.push({ level: 'note', text: 'It has no landing gear, so it is launched by hand or catapult and lands on its belly.' });
      } else if (margin < 0) {
        checks.push({ level: 'fail', text: `The balance point is ${tidyNumber(-margin)} mm outside the base, so it tips over as drawn. Widen the base or move weight back over it.` });
        headline = `About ${massWords(solved.mass)}, and it tips over as drawn.`;
      } else {
        const tip = (Math.atan2(margin, Math.max(height, 1e-6)) * 180) / Math.PI;
        metrics.push({ label: 'Tips past', value: `${tidyNumber(tip)}°` });
        if (tip < 10) checks.push({ level: 'warn', text: `It tips easily: a lean of ${tidyNumber(tip)}° is enough. A wider base or a lower balance point makes it steadier.` });
        else checks.push({ level: 'ok', text: `It stands steady and tips only past ${tidyNumber(tip)}°.` });
        headline = `About ${massWords(solved.mass)}, ${tip < 10 ? 'and it tips easily' : 'and it stands steady'}.`;
      }
    }
    if (solved.assumedMaterial) checks.push({ level: 'note', text: 'Some parts have no material, so their mass is a guess.' });
    return {
      id: 'mechanics',
      label: 'Mechanics',
      headline,
      metrics,
      checks,
      assumptions: ['Mass comes from each shape\'s volume and its material, or the real mass where one is given. Big closed bodies of metal, plastic or composite are taken as hollow shells unless their fill is given.', 'The base is the outline around the points that really touch the ground.']
    };
  }
};
