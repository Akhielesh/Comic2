import React, { useEffect, useId, useRef, useState } from 'react';
import {
  BookOpen, Play, Plus, Trash2, Pencil, Check, X, ArrowLeft, Loader2,
  Network, Bot, Wrench, ChefHat
} from 'lucide-react';
import { RecipeCard } from './artifacts/RecipeCard';
import { ChatMessageView } from './ChatMessageView';
import { HelpNow, UnderHelp } from './HelpNow';
import { BUILTIN_AGENTS, AGENT_TOOLS } from '../../services/chatAgents';
import {
  listRecipes, saveRecipe, deleteRecipe, runRecipe,
  type StoredRecipe, type RecipeLibrary
} from '../../services/recipes';
import type { RecipeCardArtifact, RecipeParameterView } from '../../apiTypes';
import { requestSignIn } from '../../services/signInRequest';
import { requestAccountSettings } from '../account/accountNav';
import type { TurnFailureAction } from './TurnNotice';
import { useOneAnswer } from './useOneAnswer';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
  FIELD_ERROR, IconButton
} from '../ds';
import { announce } from '../ds/announce';

// The Recipe Studio: browse the built-in and saved recipes, fill in what one asks and run it (its answer streams in),
// and write new ones. (Its tab is not listed in ChatSettingsModal while recipes are on hold.)

type View =
  | { kind: 'browse' }
  | { kind: 'run'; recipe: StoredRecipe }
  | { kind: 'edit'; recipe: RecipeCardArtifact };

const blankRecipe = (): RecipeCardArtifact => ({
  title: '',
  description: '',
  instructions: '',
  prompt: '',
  parameters: [],
  tools: [],
  agents: [],
  swarm: false
});

// Calm-studio form controls shared across the run panel + editor.
const INPUT_CLS =
  'w-full rounded-lg border border-[var(--ds-hairline)] bg-[var(--ds-raised)] px-3 py-2 text-sm text-[var(--ds-ink)] outline-none transition-colors duration-200 focus:border-[var(--ds-accent)]';
const BTN_PRIMARY =
  'flex items-center gap-1 rounded-lg bg-[var(--ds-accent)] px-4 py-2 text-sm font-semibold text-white transition-colors duration-200 hover:bg-[var(--ds-accent-hover)] disabled:opacity-40';
const BTN_SECONDARY =
  'flex items-center gap-1 rounded-lg border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] px-4 py-2 text-sm font-semibold text-[var(--ds-ink)] transition-colors duration-200 hover:bg-[var(--ds-hover)]';

/** "travel_dates" as a person reads it: "Travel dates". */
const nameOf = (key: string): string => {
  const words = key.replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** Asks before a saved recipe goes, and stays open to say so when it could not. */
const DeleteRecipe: React.FC<{ recipe: StoredRecipe | null; onDone: (gone: boolean) => void }> = ({ recipe, onDone }) => {
  const [state, setState] = useState<'asking' | 'deleting' | 'failed'>('asking');
  useEffect(() => setState('asking'), [recipe]);
  const remove = async () => {
    if (!recipe?.slug || state === 'deleting') return;
    setState('deleting');
    try {
      await deleteRecipe(recipe.slug);
      onDone(true);
    } catch {
      setState('failed');
    }
  };
  return (
    <AlertDialog open={Boolean(recipe)} onOpenChange={(open) => { if (!open) onDone(false); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{recipe?.title}”?</AlertDialogTitle>
          <AlertDialogDescription>It goes from your recipes for good. Answers it already gave stay in your chats.</AlertDialogDescription>
        </AlertDialogHeader>
        {state === 'failed' && <p role="alert" className={FIELD_ERROR}>It could not be deleted, so it is still here. Try again.</p>}
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction variant="destructive" aria-disabled={state === 'deleting'} onClick={(e) => { e.preventDefault(); void remove(); }}>
            {state === 'deleting' ? 'Deleting…' : 'Delete recipe'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export const RecipeStudio: React.FC<{ userId?: string }> = ({ userId }) => {
  const [lib, setLib] = useState<RecipeLibrary>({ builtins: [], custom: [] });
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [view, setView] = useState<View>({ kind: 'browse' });

  const refresh = () => {
    setLoading(true);
    listRecipes()
      .then((l) => { setLib(l); setLoadFailed(Boolean(l.customFailed)); })
      .catch(() => setLoadFailed(true))
      .finally(() => setLoading(false));
  };
  useEffect(refresh, []);

  const onSave = async (recipe: RecipeCardArtifact) => {
    await saveRecipe(recipe);
    setView({ kind: 'browse' });
    refresh();
  };
  const [deleting, setDeleting] = useState<StoredRecipe | null>(null);
  const newRecipe = useRef<HTMLButtonElement>(null);
  const onDeleted = (gone: boolean) => {
    const slug = deleting?.slug;
    setDeleting(null);
    if (!gone) return;
    setLib((l) => ({ ...l, custom: l.custom.filter((r) => r.slug !== slug) }));
    announce('Recipe deleted');
    // Its row, where the focus was, is gone.
    requestAnimationFrame(() => newRecipe.current?.focus());
  };

  if (view.kind === 'run') {
    return <RunPanel recipe={view.recipe} onBack={() => setView({ kind: 'browse' })} />;
  }
  if (view.kind === 'edit') {
    return <RecipeEditor recipe={view.recipe} onSave={onSave} onCancel={() => setView({ kind: 'browse' })} />;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-[var(--ds-muted)]">
          A <span className="font-semibold text-[var(--ds-ink)]">recipe</span> is a way of doing something, saved so you can do it
          again. Run one, change it, or write your own. In a chat you can also ask for one by name, or ask to save what just worked.
        </p>
        <button
          ref={newRecipe}
          onClick={() => setView({ kind: 'edit', recipe: blankRecipe() })}
          className="flex shrink-0 items-center gap-1 rounded-lg bg-[var(--ds-accent)] px-3 py-1.5 text-[12px] font-semibold text-white transition-colors duration-200 hover:bg-[var(--ds-accent-hover)]"
        >
          <Plus className="h-4 w-4" /> New recipe
        </button>
      </div>

      {loading && (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-[var(--ds-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading recipes…
        </div>
      )}
      {loadFailed && !loading && (
        <div role="status" className="flex flex-wrap items-center gap-2 text-sm text-[var(--ds-muted)]">
          Your recipes could not be loaded. You can still ask for one by name in the chat.
          <button type="button" onClick={refresh} className={BTN_SECONDARY}>Try again</button>
        </div>
      )}

      {!loading && (
        <>
          <Section title={`Built-in recipes (${lib.builtins.length})`}>
            {lib.builtins.map((r) => (
              <RecipeRow key={r.id} recipe={r} onRun={() => setView({ kind: 'run', recipe: r })} />
            ))}
          </Section>

          <Section
            title={loadFailed ? 'Your recipes' : `Your recipes (${lib.custom.length})`}
            empty={lib.custom.length === 0 && !loadFailed ? 'No saved recipes yet. Write one above, or ask in a chat to save what just worked.' : undefined}
          >
            {lib.custom.map((r) => (
              <RecipeRow
                key={r.slug || r.id}
                recipe={r}
                onRun={() => setView({ kind: 'run', recipe: r })}
                onEdit={() => setView({ kind: 'edit', recipe: r })}
                onDelete={() => setDeleting(r)}
              />
            ))}
          </Section>
        </>
      )}
      <DeleteRecipe recipe={deleting} onDone={onDeleted} />
    </div>
  );
};

const Section: React.FC<{ title: string; empty?: string; children: React.ReactNode }> = ({ title, empty, children }) => (
  <div>
    <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--ds-muted)]">{title}</div>
    {empty ? (
      <div className="rounded-xl border border-dashed border-[var(--ds-hairline)] bg-[var(--ds-well)] py-6 text-center text-sm text-[var(--ds-muted)]">{empty}</div>
    ) : (
      <div className="space-y-2">{children}</div>
    )}
  </div>
);

const RecipeRow: React.FC<{
  recipe: StoredRecipe;
  onRun: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}> = ({ recipe, onRun, onEdit, onDelete }) => (
  <div className="overflow-hidden rounded-2xl border border-[var(--ds-hairline)] bg-[var(--ds-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_var(--ds-hairline)]">
    <RecipeCard data={recipe} runnable={false} />
    <div className="flex items-center gap-2 border-t border-[var(--ds-hairline-soft)] bg-[var(--ds-well)] px-3 py-2">
      <button
        onClick={onRun}
        className="flex items-center gap-1 rounded-lg bg-[var(--ds-accent)] px-3 py-1 text-[12px] font-semibold text-white transition-colors duration-200 hover:bg-[var(--ds-accent-hover)]"
      >
        <Play className="h-3.5 w-3.5" /> Run
      </button>
      {onEdit && (
        <button
          onClick={onEdit}
          className="flex items-center gap-1 rounded-lg border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ds-ink)] transition-colors duration-200 hover:bg-[var(--ds-hover)]"
        >
          <Pencil className="h-3.5 w-3.5" /> Edit
        </button>
      )}
      {onDelete && (
        <IconButton label={`Delete ${recipe.title}`} size="sm" onClick={onDelete} className="ml-auto text-[var(--ds-muted)] hover:text-[var(--ds-danger-text)]">
          <Trash2 className="h-4 w-4" />
        </IconButton>
      )}
    </div>
  </div>
);

// ── Run panel: parameter form + live-streamed result ────────────────────────────
/** The ways out of a failed run this panel can carry out itself, besides Retry. */
const RUN_ACTIONS: ReadonlySet<TurnFailureAction> = new Set(['pick-up', 'open-keys', 'sign-in']);

const RunPanel: React.FC<{ recipe: StoredRecipe; onBack: () => void }> = ({ recipe, onBack }) => {
  const params = recipe.parameters || [];
  const [values, setValues] = useState<Record<string, string | boolean>>(() => {
    const init: Record<string, string | boolean> = {};
    for (const p of params) init[p.key] = p.default !== undefined ? (p.input_type === 'boolean' ? Boolean(p.default) : String(p.default)) : (p.input_type === 'boolean' ? false : '');
    return init;
  });
  const { turn, busy: running, ask, stop, pickUp } = useOneAnswer();
  /** What the person had written into the form when this run began. */
  const [said, setSaid] = useState({ text: '', at: 0 });
  const missingId = useId();

  const missing = params.filter((p) => p.requirement === 'required' && !String(values[p.key] ?? '').trim()).map((p) => nameOf(p.key));

  /** A retry sends the same values: they stay in the form. */
  const run = () => {
    if (missing.length || running) return;
    setSaid({ text: Object.values(values).filter((v) => typeof v === 'string').join('\n'), at: Date.now() });
    void ask((runId, handlers) => runRecipe({ recipeId: recipe.slug || recipe.id, values, runId }, handlers, handlers.signal));
  };
  const onAction = (action: TurnFailureAction) => {
    if (action === 'pick-up') void pickUp();
    else if (action === 'open-keys') requestAccountSettings('settings');
    else if (action === 'sign-in') requestSignIn();
  };

  return (
    <div className="space-y-3">
      <button onClick={onBack} className="flex items-center gap-1 text-[12px] font-semibold text-[var(--ds-muted)] transition-colors duration-200 hover:text-[var(--ds-ink)]">
        <ArrowLeft className="h-4 w-4" /> All recipes
      </button>

      <div className="flex items-center gap-2">
        <span className="rounded-lg border border-[var(--ds-hairline)] bg-[var(--ds-well)] p-1.5"><BookOpen className="h-4 w-4 text-[var(--ds-muted)]" /></span>
        <div>
          <div className="text-lg font-semibold leading-tight tracking-tight text-[var(--ds-ink)]">{recipe.title}</div>
          <div className="text-[12px] text-[var(--ds-muted)]">{recipe.description}</div>
        </div>
      </div>

      {params.length > 0 && (
        <div className="space-y-2 rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-raised)] p-3 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ds-muted)]">What it needs to know</div>
          {params.map((p) => (
            <ParamField key={p.key} param={p} value={values[p.key]} onChange={(v) => setValues((s) => ({ ...s, [p.key]: v }))} />
          ))}
        </div>
      )}

      <div className="flex items-center gap-2">
        {!running ? (
          <button
            onClick={run}
            disabled={missing.length > 0}
            aria-describedby={missing.length ? missingId : undefined}
            className={BTN_PRIMARY}
          >
            <Play className="h-4 w-4" /> Run recipe
          </button>
        ) : (
          <button onClick={stop} className={BTN_SECONDARY}>
            <X className="h-4 w-4" /> Stop
          </button>
        )}
        {!running && missing.length > 0 && <p id={missingId} className="text-sm text-[var(--ds-muted)]">Still to fill in: {missing.join(', ')}.</p>}
      </div>

      <HelpNow text={said.text} sentAt={said.at} />
      {turn && (
        <div className="rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-raised)] p-3 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
          <div className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ds-muted)]">
            <ChefHat className="h-3.5 w-3.5" /> Result
          </div>
          <UnderHelp question={said.text}>
            <ChatMessageView turn={turn} generating={running} busy={running} isLast onRegenerate={run} onFailureAction={onAction} failureActions={RUN_ACTIONS} />
          </UnderHelp>
        </div>
      )}
    </div>
  );
};

const ParamField: React.FC<{ param: RecipeParameterView; value: string | boolean | undefined; onChange: (v: string | boolean) => void }> = ({ param, value, onChange }) => {
  const id = useId();
  const name = nameOf(param.key);
  const label = (
    <label htmlFor={id} className="mb-0.5 flex flex-wrap items-baseline gap-x-1.5 text-sm">
      <span className="font-semibold text-[var(--ds-ink)]">{name}</span>
      {param.requirement !== 'required' && param.input_type !== 'select' && <span className="text-[var(--ds-muted)]">(you can leave this empty)</span>}
      {param.description && <span className="text-[var(--ds-muted)]">{param.description}</span>}
    </label>
  );
  if (param.input_type === 'boolean') {
    return (
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-[var(--ds-accent)]" />
        <span className="font-semibold text-[var(--ds-ink)]">{name}</span>
        {param.description && <span className="text-[var(--ds-muted)]">{param.description}</span>}
      </label>
    );
  }
  if (param.input_type === 'select' && param.options?.length) {
    return (
      <div>
        {label}
        <select id={id} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} className={INPUT_CLS}>
          {/* Nothing chosen yet is said, not shown as the first choice. */}
          {param.default === undefined && <option value="">{param.requirement === 'required' ? 'Choose one' : 'No preference'}</option>}
          {param.options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </div>
    );
  }
  const long = param.input_type === 'string' && (param.description || '').length > 40;
  return (
    <div>
      {label}
      {long ? (
        <textarea id={id} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} rows={3} className={`resize-y ${INPUT_CLS}`} />
      ) : (
        <input
          id={id}
          type={param.input_type === 'number' ? 'number' : 'text'}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
          className={INPUT_CLS}
        />
      )}
    </div>
  );
};

// ── Editor: author / edit a recipe ──────────────────────────────────────────────
const REQUIREMENTS: Record<RecipeParameterView['requirement'], string> = {
  required: 'Must be filled in',
  optional: 'Can stay empty',
  user_prompt: 'Asked each time'
};
const PARAM_TYPES: Record<RecipeParameterView['input_type'], string> = { string: 'Words', number: 'A number', boolean: 'Yes or no', select: 'One of a few' };
/** What a question is called inside the instructions; the server makes the same name of it (recipes/validate slugifyKey). */
const keyOf = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

const RecipeEditor: React.FC<{ recipe: RecipeCardArtifact; onSave: (r: RecipeCardArtifact) => Promise<void>; onCancel: () => void }> = ({ recipe, onSave, onCancel }) => {
  const [title, setTitle] = useState(recipe.title);
  const [description, setDescription] = useState(recipe.description);
  const [instructions, setInstructions] = useState(recipe.instructions || '');
  const [prompt, setPrompt] = useState(recipe.prompt || '');
  const [swarm, setSwarm] = useState(Boolean(recipe.swarm));
  const [tools, setTools] = useState<string[]>(recipe.tools || []);
  const [agents, setAgents] = useState<string[]>(recipe.agents || []);
  const [params, setParams] = useState<RecipeParameterView[]>(recipe.parameters || []);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  const valid = title.trim() && (instructions.trim() || prompt.trim());
  const toggle = (arr: string[], v: string, set: (a: string[]) => void) =>
    set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  const updateParam = (i: number, patch: Partial<RecipeParameterView>) =>
    setParams((ps) => ps.map((p, idx) => (idx === i ? { ...p, ...patch } : p)));
  const addParam = () => setParams((ps) => [...ps, { key: '', input_type: 'string', requirement: 'optional' }]);
  const removeParam = (i: number) => setParams((ps) => ps.filter((_, idx) => idx !== i));

  const submit = async () => {
    if (!valid) return;
    setSaving(true);
    setSaveFailed(false);
    const payload: RecipeCardArtifact = {
      ...recipe,
      title: title.trim(),
      description: description.trim(),
      instructions: instructions.trim(),
      prompt: prompt.trim(),
      swarm,
      tools,
      agents,
      parameters: params.filter((p) => p.key.trim())
    };
    try {
      await onSave(payload);
    } catch {
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  };

  // Small editor inputs (param rows) share a tighter control style.
  const smallInput =
    'rounded-md border border-[var(--ds-hairline)] bg-[var(--ds-raised)] px-2 py-1 text-[12px] text-[var(--ds-ink)] outline-none transition-colors duration-200 focus:border-[var(--ds-accent)]';
  const toggleChip = (active: boolean) =>
    `rounded-full border px-2 py-1 text-[11px] font-semibold transition-colors duration-200 ${
      active
        ? 'border-transparent bg-[var(--ds-ink)] text-[var(--ds-canvas)]'
        : 'border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]'
    }`;

  return (
    <div className="space-y-3">
      <button onClick={onCancel} className="flex items-center gap-1 text-[12px] font-semibold text-[var(--ds-muted)] transition-colors duration-200 hover:text-[var(--ds-ink)]">
        <ArrowLeft className="h-4 w-4" /> All recipes
      </button>
      <div className="text-lg font-semibold tracking-tight text-[var(--ds-ink)]">{recipe.title ? 'Edit recipe' : 'New recipe'}</div>

      <input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Name of the recipe" placeholder="Name, for example Weekend planner" className={`font-semibold ${INPUT_CLS}`} />
      <input value={description} onChange={(e) => setDescription(e.target.value)} aria-label="What it does" placeholder="What it does, in one line" className={INPUT_CLS} />

      <div>
        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ds-muted)]">What to do</div>
        <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} rows={5} aria-label="What to do" placeholder="Plan a weekend in {{ place }} for {{ people }}. Keep it easy to follow and say where each fact comes from." className={`resize-y ${INPUT_CLS}`} />
      </div>
      <div>
        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ds-muted)]">First message (you can leave this empty)</div>
        <input value={prompt} onChange={(e) => setPrompt(e.target.value)} aria-label="First message" placeholder="For example: Plan my weekend in {{ place }}." className={INPUT_CLS} />
      </div>

      <label className="flex items-center gap-2 text-sm text-[var(--ds-ink)]">
        <input type="checkbox" checked={swarm} onChange={(e) => setSwarm(e.target.checked)} className="h-4 w-4 accent-[var(--ds-accent)]" />
        <Network className="h-4 w-4 text-[var(--ds-accent)]" /> Let several assistants work on it together
      </label>

      {/* What it asks for before it runs */}
      <div className="rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-raised)] p-3">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ds-muted)]">What to ask before it runs</span>
          <button
            onClick={addParam}
            className="flex items-center gap-1 rounded-full border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ds-ink)] transition-colors duration-200 hover:bg-[var(--ds-hover)]"
          >
            <Plus className="h-3.5 w-3.5" /> Add
          </button>
        </div>
        {params.length === 0 && <div className="py-2 text-center text-sm text-[var(--ds-muted)]">Nothing: it runs as it is.</div>}
        {params.length > 0 && (
          <p className="mb-2 text-sm text-[var(--ds-muted)]">
            Write its name in “What to do” where the answer goes, like this: {`{{ ${keyOf(params.find((p) => p.key.trim())?.key ?? '') || 'place'} }}`}
          </p>
        )}
        <div className="space-y-2">
          {params.map((p, i) => (
            <div key={i} role="group" aria-label={p.key.trim() ? nameOf(p.key) : `Question ${i + 1}`} className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--ds-hairline)] bg-[var(--ds-well)] p-2">
              <input value={p.key} onChange={(e) => updateParam(i, { key: e.target.value })} aria-label="Name" placeholder="Name" className={`w-28 font-semibold ${smallInput}`} />
              <select value={p.input_type} onChange={(e) => updateParam(i, { input_type: e.target.value as RecipeParameterView['input_type'] })} aria-label="Kind of answer" className={smallInput}>
                {Object.entries(PARAM_TYPES).map(([t, words]) => <option key={t} value={t}>{words}</option>)}
              </select>
              <select value={p.requirement} onChange={(e) => updateParam(i, { requirement: e.target.value as RecipeParameterView['requirement'] })} aria-label="Whether it must be filled in" className={smallInput}>
                {Object.entries(REQUIREMENTS).map(([r, words]) => <option key={r} value={r}>{words}</option>)}
              </select>
              <input value={p.description || ''} onChange={(e) => updateParam(i, { description: e.target.value })} aria-label="What to write there" placeholder="What to write there" className={`min-w-[8rem] flex-1 ${smallInput}`} />
              <input value={p.default !== undefined ? String(p.default) : ''} onChange={(e) => updateParam(i, { default: e.target.value })} aria-label="Filled in already" placeholder="Filled in already" className={`w-32 ${smallInput}`} />
              {p.input_type === 'select' && (
                <input
                  defaultValue={(p.options ?? []).join(', ')}
                  onBlur={(e) => updateParam(i, { options: e.target.value.split(',').map((o) => o.trim()).filter(Boolean) })}
                  aria-label="The choices, with commas between them"
                  placeholder="The choices, with commas between them"
                  className={`basis-full ${smallInput}`}
                />
              )}
              <IconButton label={p.key.trim() ? `Remove ${nameOf(p.key)}` : `Remove question ${i + 1}`} size="sm" onClick={() => removeParam(i)} className="text-[var(--ds-muted)] hover:text-[var(--ds-danger-text)]">
                <Trash2 className="h-4 w-4" />
              </IconButton>
            </div>
          ))}
        </div>
      </div>

      {/* Who works on it, when several do */}
      {swarm && (
        <div>
          <div className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ds-muted)]"><Bot className="h-3.5 w-3.5" /> Who works on it</div>
          <div className="flex flex-wrap gap-1.5">
            {BUILTIN_AGENTS.map((a) => (
              <button key={a.id} aria-pressed={agents.includes(a.id)} onClick={() => toggle(agents, a.id, setAgents)} className={toggleChip(agents.includes(a.id))}>{a.name}</button>
            ))}
          </div>
        </div>
      )}

      {/* What it may use, when one does */}
      {!swarm && (
        <div>
          <div className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ds-muted)]"><Wrench className="h-3.5 w-3.5" /> What it may use</div>
          <div className="flex flex-wrap gap-1.5">
            {AGENT_TOOLS.map((t) => (
              <button key={t.name} aria-pressed={tools.includes(t.name)} onClick={() => toggle(tools, t.name, setTools)} className={toggleChip(tools.includes(t.name))}>{t.label}</button>
            ))}
          </div>
        </div>
      )}

      <div className="flex justify-end gap-2 pt-1">
        <button onClick={onCancel} className={BTN_SECONDARY}>Cancel</button>
        <button onClick={submit} disabled={!valid || saving} className={BTN_PRIMARY}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Save recipe
        </button>
      </div>
      {!valid && <p className="text-right text-[11px] text-[var(--ds-muted)]">It needs a name, and what to do or a first message.</p>}
      {saveFailed && <p role="alert" className={FIELD_ERROR}>It could not be saved. Everything you wrote is still here: try again.</p>}
    </div>
  );
};
