// Engines: the knowledge the 3D design language can be asked.
//
// An engine is one topic (how it stands, whether the battery lasts, whether it hovers, how it flies on a wing,
// whether it is strong enough, whether it floats, how hot it runs). Each reads the same solved design, uses
// what the parts say about themselves (DesignPartSpecs), and returns the same kind of report: a headline, a few
// numbers, checks in plain words, and what it had to assume. The chat model gets the reports back after every
// change, so it can reason and fix; the card shows them to the person. Engines are pure functions with no
// network and no state.
//
// To add a topic: write a module that exports a DesignEngineModule and register it in engines/index.ts.
// Nothing else changes: the tool's guide, the model's feedback and the card's analysis all read the registry.

import type { DesignEnvironment, DesignScene } from './spec.js';
import type { SolvedDesign } from './solve.js';

export type CheckLevel = 'ok' | 'note' | 'warn' | 'fail';

export interface EngineMetric {
  label: string;
  /** With its unit, ready to read: "486 g". */
  value: string;
}

export interface EngineCheck {
  level: CheckLevel;
  text: string;
  /** The parts the check is about, for the viewer to point at. */
  parts?: string[];
}

export interface EngineReport {
  id: string;
  label: string;
  /** The answer in one sentence. */
  headline: string;
  metrics: EngineMetric[];
  checks: EngineCheck[];
  /** What it took as given. Always shown: an estimate without its assumptions misleads. */
  assumptions: string[];
}

export interface EngineContext {
  scene: DesignScene;
  solved: SolvedDesign;
  environment: DesignEnvironment;
}

export interface DesignEngineModule {
  id: string;
  label: string;
  /** What it answers, in a few words. */
  about: string;
  /** What a model should say about parts (or the environment) for it to work. */
  inputs: string;
  /** True when the design has what this engine needs. */
  applies: (ctx: EngineContext) => boolean;
  run: (ctx: EngineContext) => EngineReport;
}

const REGISTRY = new Map<string, DesignEngineModule>();

export const registerDesignEngine = (engine: DesignEngineModule): void => {
  REGISTRY.set(engine.id, engine);
};

export const designEngines = (): DesignEngineModule[] => [...REGISTRY.values()];

/** Every engine the design has inputs for, run. An engine that throws reports that it could not run, and the rest go on. */
export const runDesignEngines = (scene: DesignScene, solved: SolvedDesign): EngineReport[] => {
  const ctx: EngineContext = { scene, solved, environment: scene.environment ?? {} };
  const reports: EngineReport[] = [];
  for (const engine of REGISTRY.values()) {
    try {
      if (engine.applies(ctx)) reports.push(engine.run(ctx));
    } catch {
      reports.push({ id: engine.id, label: engine.label, headline: 'This check could not run on this design.', metrics: [], checks: [], assumptions: [] });
    }
  }
  return reports;
};

const LEVEL_WORD: Record<CheckLevel, string> = { ok: 'fine', note: 'note', warn: 'warning', fail: 'problem' };

/** The reports as the model reads them. */
export const describeReports = (reports: EngineReport[]): string =>
  reports
    .map((r) => {
      const numbers = r.metrics.map((m) => `${m.label} ${m.value}`).join('; ');
      const checks = r.checks.filter((c) => c.level !== 'ok').map((c) => `[${LEVEL_WORD[c.level]}] ${c.text}`).join(' ');
      return `- ${r.label}: ${r.headline}${numbers ? ` ${numbers}.` : ''}${checks ? ` ${checks}` : ''}`;
    })
    .join('\n');

/** The engines as the model's guide lists them. */
export const describeEngines = (): string => designEngines().map((e) => `- ${e.label} (${e.about}): ${e.inputs}`).join('\n');

/** The worst level among a report's checks. */
export const reportLevel = (report: EngineReport): CheckLevel =>
  report.checks.some((c) => c.level === 'fail') ? 'fail' : report.checks.some((c) => c.level === 'warn') ? 'warn' : report.checks.some((c) => c.level === 'note') ? 'note' : 'ok';
