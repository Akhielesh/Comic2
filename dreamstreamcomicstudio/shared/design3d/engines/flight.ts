import type { DesignEngineModule, EngineCheck } from '../engines.js';
import { massWords, tidyNumber } from '../solve.js';
import { USABLE_ENERGY, powerPicture, timeWords } from './power.js';
import { liftingSurfaces } from './aero.js';
import { lifters } from './thrust.js';

// Whether it lifts off, how it handles, and how long it stays up, for a craft held up by thrust alone. Thrust
// against weight decides the first two. Hover power follows from the rule that a propeller's power grows with
// its thrust to the power 1.5, so a craft with twice the thrust it needs hovers on about a third of full power.
// A craft with a lifting wing does not hover: the aerodynamics engine reports its thrust. Nor does one whose
// thrust all points along the ground (a boat, a car).

/** Real propellers and motors lose more at part throttle than the ideal rule says. */
const PART_THROTTLE_LOSS = 1.35;

export const flightEngine: DesignEngineModule = {
  id: 'flight',
  label: 'Flight',
  about: 'for a craft held up by thrust alone: whether it lifts off, how it handles and how long it hovers',
  inputs: 'on each motor or thruster, its axis pointing the way it pushes: specs {thrustG (most thrust in grams-force), powerW at full throttle}; plus a battery with the Electricity specs for hover time.',
  applies: ({ solved }) => lifters(solved).length > 0 && liftingSurfaces(solved).length === 0,
  run: ({ solved }) => {
    const lifting = lifters(solved);
    let thrust = 0;
    let tx = 0;
    let ty = 0;
    const points: [number, number][] = [];
    for (const l of lifting) {
      thrust += l.thrust;
      tx += l.thrust * l.x;
      ty += l.thrust * l.y;
      points.push([l.x, l.y]);
    }
    const ratio = solved.mass > 0 ? thrust / solved.mass : 0;
    const checks: EngineCheck[] = [];
    const metrics = [
      { label: 'Thrust', value: massWords(thrust) },
      { label: 'Weight', value: massWords(solved.mass) },
      { label: 'Thrust to weight', value: `${tidyNumber(ratio)} to 1` }
    ];
    let headline: string;
    if (ratio < 1) {
      headline = 'It cannot take off as drawn.';
      checks.push({ level: 'fail', text: `Its ${massWords(thrust)} of thrust is less than its ${massWords(solved.mass)} of weight. It needs stronger motors, bigger propellers or less weight.` });
    } else if (ratio < 2) {
      headline = 'It lifts off but handles heavily.';
      checks.push({ level: 'warn', text: `Thrust is only ${tidyNumber(ratio)} times its weight. Aim for 2 or more so it can climb and hold in wind.` });
    } else {
      headline = ratio >= 5 ? 'It has thrust to spare and will be very quick.' : 'It has the thrust for steady, controlled flight.';
      checks.push({ level: 'ok', text: `Thrust is ${tidyNumber(ratio)} times its weight.` });
    }

    if (solved.balance && thrust > 0 && points.length > 1) {
      let spread = 0;
      for (const a of points) for (const b of points) spread = Math.max(spread, Math.hypot(a[0] - b[0], a[1] - b[1]));
      const off = Math.hypot(solved.balance[0] - tx / thrust, solved.balance[1] - ty / thrust);
      metrics.push({ label: 'Balance off centre of lift', value: `${tidyNumber(off)} mm` });
      if (off > spread * 0.05) checks.push({ level: 'warn', text: `Its balance point is ${tidyNumber(off)} mm from the centre of lift, so some motors work harder to keep it level. Move the battery to centre it.` });
    }

    // Hover power is the power of the thrusters that hold it up; one that pushes it along is off in a hover.
    const pic = powerPicture(solved);
    const up = new Set(lifting.map((l) => l.part.part.id));
    const liftW = pic.loads.filter((l) => l.thrust && up.has(l.id)).reduce((sum, l) => sum + l.watts * l.count, 0);
    const otherW = pic.loads.filter((l) => !l.thrust).reduce((sum, l) => sum + l.typical * l.count, 0);
    if (ratio >= 1 && liftW > 0) {
      const hoverW = liftW * (1 / ratio) ** 1.5 * PART_THROTTLE_LOSS + otherW;
      metrics.push({ label: 'Hover power', value: `${tidyNumber(hoverW)} W` });
      if (pic.energyWh > 0) {
        const hours = (pic.energyWh * USABLE_ENERGY) / hoverW;
        metrics.push({ label: 'Hover time', value: `about ${timeWords(hours)}` });
        headline = `${headline.replace(/\.$/, '')}, hovering for about ${timeWords(hours)}.`;
      }
    } else if (ratio >= 1) {
      checks.push({ level: 'note', text: 'Give each motor specs.powerW at full throttle, and the battery its voltage and capacity, to get a hover time.' });
    }
    return {
      id: 'flight',
      label: 'Flight',
      headline,
      metrics,
      checks,
      assumptions: [
        'Only thrust that points up holds it up: each motor pushes along its own axis, and one leaning more than 60° from upright is left out.',
        ...(solved.parts.some((p) => p.part.kind === 'wing') ? ['Its wing-shaped parts are taken as blades, fins or fairings: they do not carry it.'] : []),
        'Hover power is full-throttle power × (weight ÷ thrust) to the power 1.5, raised by 35% for part-throttle losses, plus the other loads.',
        `Hover time uses ${Math.round(USABLE_ENERGY * 100)}% of the battery, in still air with no manoeuvres.`
      ]
    };
  }
};
