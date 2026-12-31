// open_toolbox: brings a tool that is not on the turn's short menu into the same reply.
//
// What may be opened is decided by the turn itself (routes/chat.ts turnCapability): the resolver it is given returns
// nothing for a tool this turn may not use, so asking by name opens nothing extra. It runs no model, reaches no
// network and costs nothing by itself; it is not a tool a person or a recipe can list.

import { PLATFORM_ROLLOUT_TOOL_NAMES, ROUTABLE_TOOL_NAMES, getToolMeta, scoreTools } from '../../../../toolCatalog.js';
import type { ChatTool, ToolExecResult } from '../tools/types.js';
import { ACCOUNTS, askedTools, officialPageAsked, personalReads, wantsPicture, wantsReminder, type AccountId } from './intents.js';
import { abilitiesAsked, toolsForAbility, type CapabilityState } from './abilities.js';
import { ACCOUNT_OF_TOOL, toolRunnable } from './toolset.js';
import { connectStep } from './nextRoutes.js';
import { TOOLBOX_NAME } from './capabilityMap.js';

/** Tools opened in one go, and the most a turn carries in all. */
export const TOOLBOX_OPENS = 4;
export const MAX_TURN_TOOLS = 18;

export interface TurnCapability {
  state: CapabilityState;
  /** The person's own words this turn answers (followUp.ts `asked`). */
  asked: string;
  /** Build a tool by name for this turn, or null when this turn may not use it. */
  resolve: (name: string) => ChatTool | null;
}

/** The tools that fit a need said in words, best first. */
export const toolsForNeed = (need: string, state: CapabilityState): string[] => {
  const known = [...ROUTABLE_TOOL_NAMES, ...(state.drafts ? PLATFORM_ROLLOUT_TOOL_NAMES : [])];
  const words = need.toLowerCase();
  const named = known.filter((n) => words.includes(n));
  const abilities = abilitiesAsked(need);
  return Array.from(
    new Set([
      ...named,
      ...askedTools(need),
      ...personalReads(need).flatMap((p) => p.tools),
      ...(wantsReminder(need) ? ['calendar_create_events'] : []),
      ...(officialPageAsked(need) ? ['official_page'] : []),
      ...(wantsPicture(need) ? [state.picture === 'draw' ? 'generate_image' : 'offer_picture'] : []),
      ...scoreTools(need, known).filter((s) => s.score >= 3).map((s) => s.name),
      ...abilities.flatMap((a) => toolsForAbility(a, state).slice(0, 1)),
      ...scoreTools(need, known).map((s) => s.name)
    ])
  );
};

/** Why a tool asked for by name is not opened, in words the model can pass on. */
const blockedReason = (name: string, state: CapabilityState): { why: string; account?: AccountId } => {
  const account = ACCOUNT_OF_TOOL[name];
  if (account || name === 'connected_data_search') {
    if (state.withheld) return { why: "the person's connected accounts are kept out of this reply" };
    if (account && Object.hasOwn(ACCOUNTS, account) && state.connectable.includes(account as AccountId)) {
      return { why: `${ACCOUNTS[account as AccountId].name} is not linked yet; a Connect card is shown under your answer`, account: account as AccountId };
    }
    return { why: 'that account is not linked' };
  }
  if (!getToolMeta(name)) return { why: 'there is no tool with that name' };
  if (!toolRunnable(name)) return { why: 'it is not set up here' };
  return { why: 'it is not open to this reply' };
};

const signature = (tool: ChatTool): string => {
  const about = tool.description.split(/(?<=[.!?])\s/)[0].slice(0, 220);
  return `- ${tool.name}: ${about}\n  arguments: ${JSON.stringify(tool.parameters?.properties ? tool.parameters : { type: 'object', properties: {} })}`;
};

/** New tools as words, for a model that reads its tools as text (the JSON protocol). */
export const toolsAsText = (tools: readonly ChatTool[]): string => tools.map(signature).join('\n');

export interface ToolboxDeps {
  capability: TurnCapability;
  /** Names on the table now. */
  offered: () => ReadonlySet<string>;
  /** Put these on the table for the rest of the turn. */
  add: (tools: ChatTool[]) => void;
  /** The model reads new tools as text (the JSON protocol), so the result carries their arguments. */
  asText: boolean;
}

export const TOOLBOX_SPEC: Pick<ChatTool, 'name' | 'description' | 'parameters'> = {
  name: TOOLBOX_NAME,
  description:
    'Bring any other tool of this app into this reply. Use it whenever none of your tools fits, and before saying something cannot be done. The tools it opens can be called right after.',
  parameters: {
    type: 'object',
    properties: {
      need: { type: 'string', description: 'What has to be done, in plain English: "flight status", "rent or buy a home".' },
      names: { type: 'array', items: { type: 'string' }, description: 'Exact tool names.' }
    }
  }
};

export const makeToolbox = ({ capability, offered, add, asText }: ToolboxDeps): ChatTool => ({
  ...TOOLBOX_SPEC,
  execute: async (args): Promise<ToolExecResult> => {
    const { state, resolve } = capability;
    const need = typeof args?.need === 'string' ? args.need.trim().slice(0, 500) : '';
    const names = (Array.isArray(args?.names) ? args.names : typeof args?.names === 'string' ? [args.names] : [])
      .filter((n): n is string => typeof n === 'string')
      .map((n) => n.trim())
      .filter((n) => n && n !== TOOLBOX_NAME)
      .slice(0, 8);
    if (!need && !names.length) return { content: 'Say what is needed, or name a tool.', failure: 'input' };

    const wanted = Array.from(new Set([...names, ...(need ? toolsForNeed(need, state) : [])]));
    const already = wanted.filter((n) => offered().has(n));
    const opened: ChatTool[] = [];
    const blocked = new Map<string, string>();
    const toConnect = new Set<AccountId>();
    for (const name of wanted) {
      if (opened.length >= TOOLBOX_OPENS) break;
      if (offered().has(name)) continue;
      const tool = resolve(name);
      if (tool) {
        opened.push(tool);
        continue;
      }
      // Only what was asked for outright is explained; a weak word match that is closed is simply passed over.
      const reason = blockedReason(name, state);
      if (names.includes(name) || reason.account) blocked.set(name, reason.why);
      if (reason.account) toConnect.add(reason.account);
    }
    if (opened.length) add(opened);

    const connect = connectStep([...toConnect], { reads: state.readsAccounts });
    const lines = [
      opened.length ? (asText ? `Opened. Call them now:\n${toolsAsText(opened)}` : `Opened: ${opened.map((t) => t.name).join(', ')}. Call them now.`) : '',
      already.length ? `Already on the table: ${already.slice(0, 6).join(', ')}.` : '',
      blocked.size ? [...blocked].map(([name, why]) => `${name} was not opened: ${why}.`).join(' ') : ''
    ].filter(Boolean);
    if (lines.length) return { content: lines.join('\n'), ...(connect && !opened.length ? { failure: 'not_connected' as const, nextStep: connect } : {}) };
    return {
      content:
        'No tool matched. web_search finds facts, run_python computes and makes files, render_ui draws a custom card. If none of them does it, say so in one line and give the closest thing that can be done.',
      failure: 'empty'
    };
  }
});

/**
 * The tools to keep when more were opened than a turn carries: those already used, those the turn cannot do without,
 * and the newest; what was matched by words alone and never used goes first.
 */
export const withinTurnLimit = (tools: ChatTool[], keep: ReadonlySet<string>, max = MAX_TURN_TOOLS): ChatTool[] => {
  let over = tools.length - max;
  if (over <= 0) return tools;
  const drop = new Set<string>();
  for (let i = tools.length - 1; i >= 0 && over > 0; i -= 1) {
    if (keep.has(tools[i].name)) continue;
    drop.add(tools[i].name);
    over -= 1;
  }
  return tools.filter((t) => !drop.has(t.name));
};
