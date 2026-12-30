import type { DesignEngineModule, EngineCheck } from '../engines.js';
import { tidyNumber } from '../solve.js';

// How hot the parts that give off heat run, as a first check. Each such part is taken to shed its heat by
// itself, from the surface of its own box, into still air.

/** W per m² per kelvin: a surface cooling by natural convection and radiation in still air. */
const STILL_AIR = 8;

export const heatEngine: DesignEngineModule = {
  id: 'heat',
  label: 'Heat',
  about: 'how hot the parts that give off heat run',
  inputs: 'on each part that warms up: specs {heatW (watts of heat: nearly all the power electronics use, about a fifth of a motor\'s), maxTempC}; environment {ambientC} for the air around it.',
  applies: ({ solved }) => solved.parts.some((p) => p.part.specs?.heatW),
  run: ({ solved, environment }) => {
    const air = environment.ambientC ?? 25;
    const checks: EngineCheck[] = [];
    let total = 0;
    const hot = solved.parts
      .filter((p) => p.part.specs?.heatW)
      .map((p) => {
        const s = p.part.specs ?? {};
        const watts = (s.heatW ?? 0) * (s.duty ?? 1);
        const [x, y, z] = p.size;
        const area = (2 * (x * y + y * z + z * x)) / 1e6;
        const rise = area > 0 ? watts / (STILL_AIR * area) : Infinity;
        total += watts * p.instances.length;
        return { id: p.part.id, name: p.part.name, temp: air + rise, rise, limit: s.maxTempC };
      })
      .sort((a, b) => b.temp - a.temp);
    for (const h of hot) {
      const temp = Number.isFinite(h.temp) ? `about ${Math.round(h.temp)} °C` : 'far too hot';
      if (h.limit !== undefined && h.temp > h.limit) {
        checks.push({ level: 'fail', text: `${h.name} would reach ${temp}, over its limit of ${tidyNumber(h.limit)} °C. It needs a heat sink, moving air or a bigger surface.`, parts: [h.id] });
      } else if (h.rise > 60) {
        checks.push({ level: 'warn', text: `${h.name} would reach ${temp} in still air. Plan a heat sink or airflow over it.`, parts: [h.id] });
      } else {
        checks.push({ level: 'ok', text: `${h.name} settles at ${temp}.`, parts: [h.id] });
      }
    }
    const worst = hot[0];
    return {
      id: 'heat',
      label: 'Heat',
      headline: worst ? `${worst.name} runs hottest, ${Number.isFinite(worst.temp) ? `about ${Math.round(worst.temp)} °C` : 'far too hot'} in still air.` : 'Nothing in the design gives off heat.',
      metrics: [
        { label: 'Heat to shed', value: `${tidyNumber(total)} W` },
        { label: 'Air around it', value: `${tidyNumber(air)} °C` }
      ],
      checks,
      assumptions: [
        'Each part cools by itself from the surface of its own box in still air (8 W per m² per degree).',
        'A first check, not a thermal simulation: parts packed together run hotter, and airflow cools them.'
      ]
    };
  }
};
