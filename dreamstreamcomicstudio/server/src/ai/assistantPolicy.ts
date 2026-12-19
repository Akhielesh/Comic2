import type {
  AssistantMessage,
  AssistantMap,
  AssistantProjectSummary,
  UniversalAssistantContext
} from '../../../apiTypes.js';

const MAX_HISTORY_MESSAGES = 24;
const MAX_MESSAGE_LENGTH = 2000;
const MAX_TEXT_VALUE = 800;
const MAX_ARRAY_ITEMS = 24;
const MAX_OBJECT_KEYS = 48;
const MAX_DEPTH = 3;
/**
 * A Comic Studio row's logline: one line of pitch. Thirty rows at this length still fit the context budget below; the
 * active comic's full logline travels in its snapshot.
 */
const ROW_LOGLINE_MAX = 160;
/** dr-chatlink: a Comic Studio row's status line ("Drawing · 6 of 12 pages drawn · Next: draw the rest") and its keys. */
const ROW_STATUS_MAX = 160;
const ROW_STAGES = ['story', 'style', 'plan', 'draw', 'publish'] as const;
const ROW_NEEDS = ['approval', 'question', 'credit', 'plan', 'style'] as const;
/** The characters of context JSON either prompt carries (the assistant, Chat's DreamStream connector). */
export const ASSISTANT_CONTEXT_MAX_CHARS = 12_000;

const SENSITIVE_KEY_PATTERN = /(token|secret|password|passcode|authorization|cookie|api[_-]?key|refresh[_-]?token|access[_-]?token|session[_-]?token|encrypted|private_profile|dob|phone|contact_message|billing|payment|card|credit|ssn|pixazo[_-]?key|gemini[_-]?key|flux[_-]?key|email_pref)/i;

/**
 * Money-named keys in a loose map (a project snapshot, an app snapshot): a cost, a price, a currency, a wallet or a CT
 * figure (`availableCt`). Dropped unless the account may see money, the same rule as `reportSummary.cost`.
 */
const MONEY_KEY_PATTERN = /(cost|price|pricing|usd|currency|spend|spent|wallet|balance|^ct$|_ct$)/i;
const CT_SUFFIX = /[a-z]Ct$/;
const isMoneyKey = (key: string): boolean => MONEY_KEY_PATTERN.test(key) || CT_SUFFIX.test(key);

const sanitizeText = (value: unknown, maxLength = MAX_TEXT_VALUE): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const normalized = value.replace(/\u0000/g, '').trim();
  if (!normalized) return undefined;
  return normalized.slice(0, maxLength);
};

/** Text cut to `max` characters with an ellipsis, so the model can tell a shortened line from a whole one. */
const clipText = (value: unknown, max: number): string | undefined => {
  const text = sanitizeText(value, Number.MAX_SAFE_INTEGER);
  return text && text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};

const sanitizeNumber = (value: unknown): number | undefined => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return value;
};

const sanitizeBoolean = (value: unknown): boolean | undefined =>
  typeof value === 'boolean' ? value : undefined;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const sanitizeStringRecord = (value: unknown): Record<string, number> | undefined => {
  if (!isRecord(value)) return undefined;
  const entries = Object.entries(value)
    .slice(0, MAX_OBJECT_KEYS)
    .filter(([key, val]) => !SENSITIVE_KEY_PATTERN.test(key) && typeof val === 'number' && Number.isFinite(val));
  if (!entries.length) return undefined;
  return Object.fromEntries(entries) as Record<string, number>;
};

const sanitizeCount = (value: unknown): number | undefined => {
  const n = sanitizeNumber(value);
  return n !== undefined && n >= 0 ? Math.floor(n) : undefined;
};

/**
 * One project row of `allProjectsSummary`. A Comic Studio (v4) comic (`kind: 'comic_studio'`) is described from its
 * listing mirror: title, logline, pages planned and drawn, style category. It never keeps the classic step, panel or
 * generated counts: the mirror writes 0 for each, which would read as an empty comic. Nor a cover flag: the mirror's
 * coverImageId falls back to the first drawn page, so it cannot tell a cover from a page thumbnail. Exported for tests.
 */
export const sanitizeProjectSummary = (value: unknown): AssistantProjectSummary | undefined => {
  if (!isRecord(value)) return undefined;
  const summary: AssistantProjectSummary = {};
  const id = sanitizeText(value.id, 120);
  const updatedAt = sanitizeNumber(value.updatedAt);
  if (id) summary.id = id;
  if (value.kind === 'comic_studio') {
    summary.kind = 'comic_studio';
    const title = sanitizeText(value.title, 120) || sanitizeText(value.name, 120);
    const logline = clipText(value.logline, ROW_LOGLINE_MAX);
    const pagesPlanned = sanitizeCount(value.pagesPlanned);
    const pagesDrawn = sanitizeCount(value.pagesDrawn);
    const styleCategory = sanitizeText(value.styleCategory, 120);
    // dr-chatlink: the status mirror's stage key, its line of words and what waits (enums and one short line only).
    const stage = typeof value.stage === 'string' && (ROW_STAGES as readonly string[]).includes(value.stage) ? (value.stage as AssistantProjectSummary['stage']) : undefined;
    const status = clipText(value.status, ROW_STATUS_MAX);
    const needs = typeof value.needs === 'string' && (ROW_NEEDS as readonly string[]).includes(value.needs) ? (value.needs as AssistantProjectSummary['needs']) : undefined;
    if (title) summary.title = title;
    if (logline) summary.logline = logline;
    if (pagesPlanned !== undefined) summary.pagesPlanned = pagesPlanned;
    if (pagesDrawn !== undefined) summary.pagesDrawn = pagesPlanned !== undefined ? Math.min(pagesDrawn, pagesPlanned) : pagesDrawn;
    if (styleCategory) summary.styleCategory = styleCategory;
    if (stage) summary.stage = stage;
    if (status) summary.status = status;
    if (needs) summary.needs = needs;
  } else {
    const name = sanitizeText(value.name, 120);
    const step = sanitizeNumber(value.step);
    const panelCount = sanitizeNumber(value.panelCount);
    const generatedPanels = sanitizeNumber(value.generatedPanels);
    const hasCover = sanitizeBoolean(value.hasCover);
    if (name) summary.name = name;
    if (step !== undefined) summary.step = step;
    if (panelCount !== undefined) summary.panelCount = panelCount;
    if (generatedPanels !== undefined) summary.generatedPanels = generatedPanels;
    if (hasCover !== undefined) summary.hasCover = hasCover;
  }
  if (updatedAt !== undefined) summary.updatedAt = updatedAt;
  return Object.keys(summary).length ? summary : undefined;
};

const sanitizeLooseValue = (value: unknown, depth = 0, dropMoney = true): unknown => {
  if (depth > MAX_DEPTH) return undefined;
  if (typeof value === 'string') return sanitizeText(value, MAX_TEXT_VALUE);
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    const sanitized = value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((item) => sanitizeLooseValue(item, depth + 1, dropMoney))
      .filter((item) => item !== undefined);
    return sanitized.length ? sanitized : undefined;
  }
  if (!isRecord(value)) return undefined;

  const next: AssistantMap = Object.create(null);
  const entries = Object.entries(value).slice(0, MAX_OBJECT_KEYS);
  for (const [key, nested] of entries) {
    if (SENSITIVE_KEY_PATTERN.test(key)) continue;
    if (dropMoney && isMoneyKey(key)) continue;
    const cleaned = sanitizeLooseValue(nested, depth + 1, dropMoney);
    if (cleaned !== undefined) {
      next[key] = cleaned;
    }
  }
  return Object.keys(next).length ? next : undefined;
};

export const sanitizeAssistantHistory = (history: unknown): AssistantMessage[] => {
  if (!Array.isArray(history)) return [];
  const sanitized: AssistantMessage[] = [];
  for (const item of history.slice(-MAX_HISTORY_MESSAGES)) {
    if (!isRecord(item)) continue;
    const role = item.role === 'user' || item.role === 'model' ? item.role : undefined;
    const text = sanitizeText(item.text, MAX_MESSAGE_LENGTH);
    if (!role || !text) continue;
    sanitized.push({ role, text });
  }
  return sanitized;
};

const sanitizePublicHints = (value: unknown): string[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const hints = value
    .map((item) => sanitizeText(item, 180))
    .filter((item): item is string => !!item)
    .slice(0, 8);
  return hints.length ? hints : undefined;
};

/**
 * The browser context the assistant may see. `showMoney` (the server read that no usage limit applies to this
 * account: routes/assistant.ts) is the only way a money field survives: `reportSummary.cost` (a project's cost in
 * its currency) and money-named keys in the loose snapshots are dropped for everyone else, so a governed person can
 * never be told what a comic cost.
 */
export const sanitizeAssistantContext = (
  rawContext: unknown,
  options: { isAuthenticated: boolean; showMoney?: boolean }
): UniversalAssistantContext => {
  const source = isRecord(rawContext) ? rawContext : {};
  const view = sanitizeText(source.view, 48) || 'unknown';
  const publicHints = sanitizePublicHints(source.publicHints);

  if (!options.isAuthenticated) {
    return {
      view,
      ...(publicHints ? { publicHints } : {})
    };
  }

  const next: UniversalAssistantContext = { view };
  const dropMoney = options.showMoney !== true;

  if (publicHints) next.publicHints = publicHints;

  // Identity, grants, billing and roles are never accepted from browser context.
  // The assistant route supplies the account summary from its authenticated request.

  if (isRecord(source.systemStatus)) {
    next.systemStatus = {
      status: sanitizeText(source.systemStatus.status, 32),
      geminiKeyPresent: sanitizeBoolean(source.systemStatus.geminiKeyPresent),
      pixazoKeyPresent: sanitizeBoolean(source.systemStatus.pixazoKeyPresent),
      message: sanitizeText(source.systemStatus.message, 220)
    };
  }

  if (isRecord(source.reportSummary)) {
    const report: UniversalAssistantContext['reportSummary'] = {};
    if (!dropMoney && isRecord(source.reportSummary.cost)) {
      report.cost = {
        currency: sanitizeText(source.reportSummary.cost.currency, 12),
        totalCost: sanitizeNumber(source.reportSummary.cost.totalCost),
        estimatedArtifacts: sanitizeNumber(source.reportSummary.cost.estimatedArtifacts)
      };
    }
    if (isRecord(source.reportSummary.storage)) {
      report.storage = {
        imageCount: sanitizeNumber(source.reportSummary.storage.imageCount),
        imageBytes: sanitizeNumber(source.reportSummary.storage.imageBytes),
        panelsCount: sanitizeNumber(source.reportSummary.storage.panelsCount),
        artifactsCount: sanitizeNumber(source.reportSummary.storage.artifactsCount),
        indexedDb: sanitizeLooseValue(source.reportSummary.storage.indexedDb, 0, dropMoney) as AssistantMap | undefined
      };
    }
    if (isRecord(source.reportSummary.aiUsage)) {
      report.aiUsage = {
        totalTokens: sanitizeNumber(source.reportSummary.aiUsage.totalTokens),
        totalArtifacts: sanitizeNumber(source.reportSummary.aiUsage.totalArtifacts)
      };
    }
    if (Object.keys(report).length) next.reportSummary = report;
  }

  if (isRecord(source.artifactSummary)) {
    next.artifactSummary = {
      total: sanitizeNumber(source.artifactSummary.total),
      byStage: sanitizeStringRecord(source.artifactSummary.byStage),
      byType: sanitizeStringRecord(source.artifactSummary.byType),
      lastPrompts: Array.isArray(source.artifactSummary.lastPrompts)
        ? source.artifactSummary.lastPrompts
          .slice(0, 8)
          .filter(isRecord)
          .map((item) => ({
            stage: sanitizeText(item.stage, 64),
            model: sanitizeText(item.model, 64)
          }))
        : undefined
    };
  }

  if (isRecord(source.panelPlanSummary)) {
    next.panelPlanSummary = {
      plannedPanels: sanitizeNumber(source.panelPlanSummary.plannedPanels),
      generatedPanels: sanitizeNumber(source.panelPlanSummary.generatedPanels),
      textLayout: sanitizeText(source.panelPlanSummary.textLayout, 64)
    };
  }

  if (Array.isArray(source.allProjectsSummary)) {
    const projects = source.allProjectsSummary
      .map((item) => sanitizeProjectSummary(item))
      .filter((item): item is AssistantProjectSummary => !!item)
      .slice(0, 30);
    if (projects.length) next.allProjectsSummary = projects;
  }

  const projectSnapshot = sanitizeLooseValue(source.projectSnapshot, 0, dropMoney) as AssistantMap | undefined;
  if (projectSnapshot) next.projectSnapshot = projectSnapshot;

  const appSnapshot = sanitizeLooseValue(source.appSnapshot, 0, dropMoney) as AssistantMap | undefined;
  if (appSnapshot) next.appSnapshot = appSnapshot;

  return next;
};

/**
 * The context as the model reads it: JSON within `maxChars`. The small facts go first (the view, the account with the
 * percent left, the app snapshot with how many comics there are and which was last updated) and the project rows
 * last; when the whole does not fit, rows are dropped from the end of the list, whole, rather than cutting the JSON
 * mid-row and losing everything after it. Only a context that is still too long with no rows (a very large snapshot)
 * is cut, as before. `replacer` is JSON.stringify's (the assistant redacts pasted keys with it).
 */
export const assistantContextJson = (
  context: UniversalAssistantContext,
  replacer?: (key: string, value: unknown) => unknown,
  maxChars = ASSISTANT_CONTEXT_MAX_CHARS
): string => {
  const { view, account, appSnapshot, allProjectsSummary, ...rest } = context || {};
  const rows = Array.isArray(allProjectsSummary) ? [...allProjectsSummary] : [];
  const serialize = () => JSON.stringify({
    ...(view !== undefined ? { view } : {}),
    ...(account !== undefined ? { account } : {}),
    ...(appSnapshot !== undefined ? { appSnapshot } : {}),
    ...rest,
    ...(rows.length ? { allProjectsSummary: rows } : {})
  }, replacer);
  let raw = serialize();
  while (raw.length > maxChars && rows.length) {
    rows.pop();
    raw = serialize();
  }
  return raw.length > maxChars ? `${raw.slice(0, maxChars)}…` : raw;
};

export const ASSISTANT_POLICY_SCOPE = 'conversation' as const;
