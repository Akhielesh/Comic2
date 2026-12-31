import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CapabilityNotice, ChatToolEvent } from '../../apiTypes';
import { stripOf, turnNotesOf } from './turnNotes';
import { receiptStepsOf } from './turnStage';

const warn = (tool: string, message: string, more: Partial<CapabilityNotice> = {}): CapabilityNotice => ({ tool, level: 'warn', message, ...more });
const step = (tool: string, ok = true, summary = ''): ChatToolEvent => ({ tool, ok, summary });
/** The server's own words, so a sentence changed there is noticed here. */
const server = (file: string) => readFileSync(`server/src/ai/${file}`, 'utf8');

describe('where a notice belongs', () => {
  it('a try the model got past is said by its step alone', () => {
    const notes = turnNotesOf({
      notices: [warn('run_python', 'Python error', { level: 'error' }), warn('read_url', "Couldn't read example.com"), warn('render_react', 'Too long for one step', { level: 'error' })],
      toolEvents: [step('run_python', false), step('run_python'), step('read_url', false), step('read_url')]
    });
    expect(notes).toEqual({ first: [], unfinished: null });
  });

  it('a calculation that never ran is something to know first, in plain words', () => {
    const { first } = turnNotesOf({ notices: [warn('run_python', 'Python error', { level: 'error' })], toolEvents: [step('run_python', false)] });
    expect(first.map((n) => n.message)).toEqual(['The calculation did not run, so its numbers are not checked.']);
  });

  it('a try that failed after one that worked is not got past', () => {
    const { first } = turnNotesOf({ notices: [warn('run_python', 'Python error', { level: 'error' })], toolEvents: [step('run_python'), step('run_python', false)] });
    expect(first.map((n) => n.message)).toEqual(['The calculation did not run, so its numbers are not checked.']);
  });

  it('one page does not stand in for another the person named, a page found by searching does', () => {
    const notices = [warn('read_url', "Couldn't read b.example")];
    const ok = step('read_url', true, '# A\nSource: https://a.example/post');
    const failed = step('read_url', false, 'Could not extract readable content from https://b.example/post (the page may be paywalled');
    for (const toolEvents of [[ok, failed], [failed, ok]]) {
      expect(turnNotesOf({ notices, toolEvents }).first.map((n) => n.message)).toEqual(["Couldn't read b.example"]);
    }
    expect(turnNotesOf({ notices, toolEvents: [step('web_search'), failed, ok] }).first).toEqual([]);
    expect(turnNotesOf({ notices, toolEvents: [failed, step('read_url', true, '# B\nSource: https://b.example/post')] }).first).toEqual([]);
  });

  it('a page that could not be read stays said when the search for another came after it', () => {
    const notices = [warn('read_url', "Couldn't read paper.example")];
    const failed = step('read_url', false, 'Could not extract readable content from https://www.paper.example/story (the page may be paywalled');
    const other = step('read_url', true, '# Another paper\nSource: https://other.example/story');
    const said = ["Couldn't read paper.example"];
    expect(turnNotesOf({ notices, toolEvents: [failed, step('web_search'), other] }).first.map((n) => n.message)).toEqual(said);
    // A search that brought nothing found no page either.
    expect(turnNotesOf({ notices, toolEvents: [step('web_search', false), failed, other] }).first.map((n) => n.message)).toEqual(said);
    // A long title pushes the address out of the summary: that says nothing about which page it was.
    const long = step('read_url', true, `# ${'A very long headline '.repeat(8)}`.slice(0, 160));
    expect(turnNotesOf({ notices, toolEvents: [failed, long] }).first.map((n) => n.message)).toEqual(said);
  });

  it('a tool that broke is named, without the reason', () => {
    const { first } = turnNotesOf({ notices: [warn('get_weather', 'Stopped on an error', { level: 'error' })], toolEvents: [step('get_weather', false)] });
    expect(first.map((n) => n.message)).toEqual(['Weather stopped on an error.']);
    expect(server('chat.ts')).toContain("'Stopped on an error'");
  });

  it('a page that did not answer in time stays said too, although nothing says which one it was', () => {
    const notices = [warn('read_url', 'Did not answer in time', { level: 'error' })];
    const slow = step('read_url', false, 'Did not answer in time');
    const other = step('read_url', true, '# Another paper\nSource: https://other.example/story');
    for (const toolEvents of [[slow, other], [slow, step('web_search'), other]]) {
      expect(turnNotesOf({ notices, toolEvents }).first.map((n) => n.message)).toEqual(['Page did not answer in time.']);
    }
    expect(turnNotesOf({ notices, toolEvents: [step('web_search'), slow, other] }).first).toEqual([]);
  });

  it('a script that stopped halfway is said, although it had made something, until a later one works', () => {
    const halfway = 'The script stopped on an error before it was done, so what it made may not be complete.';
    expect(server('tools/runPython.ts')).toContain(halfway);
    const notices = [warn('run_python', halfway, { level: 'error' })];
    const stopped = step('run_python', true, "Python error:\nTraceback (most recent call last):\nKeyError: 'Feb'");
    expect(turnNotesOf({ notices, toolEvents: [stopped] }).first.map((n) => n.message)).toEqual([halfway]);
    expect(turnNotesOf({ notices, toolEvents: [stopped, step('run_python', true, 'Given to the person')] }).first).toEqual([]);
  });

  it('a step whose request arrived in pieces is said, unless it was sent again and worked', () => {
    const notices = [warn('calendar_create_event', 'Unreadable tool arguments', { level: 'error' })];
    expect(turnNotesOf({ notices, toolEvents: [step('calendar_create_event', false)] }).first.map((n) => n.message)).toEqual([
      'One step did not run: Event draft. Ask for it again if you need it.'
    ]);
    expect(turnNotesOf({ notices, toolEvents: [step('calendar_create_event', false), step('calendar_create_event')] }).first).toEqual([]);
    const page = step('read_url', true, '# A\nSource: https://a.example/post');
    expect(turnNotesOf({ notices: [warn('read_url', 'Unreadable tool arguments')], toolEvents: [step('read_url', false, 'Unreadable tool arguments'), page] }).first).toEqual([]);
  });

  it('missing data is always said, whatever else the same tool brought', () => {
    const { first } = turnNotesOf({ notices: [warn('get_stock', 'No live price for Fabrikam.')], toolEvents: [step('get_stock', false), step('get_stock')] });
    expect(first).toHaveLength(1);
  });

  it('a lookup that failed is one note before the answer and one broken step in its run', () => {
    const weather = 'The weather could not be looked up right now.';
    const toolEvents = [step('web_search'), step('get_weather', false, 'Weather lookup failed: 503.')];
    expect(turnNotesOf({ notices: [warn('get_weather', weather)], toolEvents })).toEqual({ first: [{ level: 'warn', message: weather, count: 1 }], unfinished: null });
    expect(stripOf(receiptStepsOf(toolEvents))).toEqual(['done', 'failed']);
  });

  it('says a thing once with how often, the worst first', () => {
    const { first } = turnNotesOf({
      notices: [warn('a', 'Nothing found', { level: 'info' }), warn('b', 'No price', {}), warn('b', 'No price', {}), warn('c', 'The map is unavailable right now.', { level: 'error' })],
      toolEvents: []
    });
    expect(first.map((n) => [n.message, n.count])).toEqual([['The map is unavailable right now.', 1], ['No price', 2], ['Nothing found', 1]]);
  });

  it('an amount without a source is one thing to know, whichever checks found it', () => {
    const agent = 'The answer states a monetary figure that no tool or source confirmed — treat that number as unverified, not a current/live value.';
    const said = 'The answer states monetary/market figures but no live tool ran this turn — treat these as from memory and possibly outdated, not verified.';
    const guard = [warn('guardrail:unverified_figures', `${said} ($5.20)`)];
    expect(server('chat.ts')).toContain(agent);
    expect(server('guardrails.ts')).toContain(said);
    expect(server('guardrails.ts')).toContain('tool: `guardrail:${f.type}`');
    const one = [{ level: 'warn', message: 'An amount in this answer has no source behind it. Check it before you use it.', count: 1 }];
    expect(turnNotesOf({ notices: [warn('agent', agent), ...guard], toolEvents: [] }).first).toEqual(one);
    expect(turnNotesOf({ notices: guard, toolEvents: [] }).first).toEqual(one);
  });

  it('names what did not answer, and keeps two of them apart', () => {
    const slow = 'Did not answer in time';
    expect(server('chat.ts')).toContain(`'${slow}'`);
    const { first } = turnNotesOf({ notices: [warn('get_weather', slow, { level: 'error' }), warn('get_news', slow, { level: 'error' })], toolEvents: [] });
    expect(first.map((n) => n.message)).toEqual(['Weather did not answer in time.', 'News did not answer in time.']);
  });

  it('says in plain words what is missing from a chart', () => {
    for (const words of ['`render_chart ${issues', '`left out ${badY}', '`left out ${noLabel}']) expect(server('tools/verifyToolOutput.ts')).toContain(words);
    const left = 'render_chart left out 1 point whose y was not a number and left out 1 point with an empty x-label — the chart may be misleading; re-check the data you charted before relying on it.';
    expect(turnNotesOf({ notices: [warn('render_chart', left)], toolEvents: [] }).first.map((n) => n.message)).toEqual([
      'Some points are missing from the chart, because their values or labels could not be read.'
    ]);
  });

  it('leaves out what is for the operator, and a tool name the model made up', () => {
    expect(server('guardrails.ts')).toContain("type: 'pii_email'");
    const email = warn('guardrail:pii_email', "Output contains an email address. Make sure it is the user's own data, not someone else's. (hello@example.com)", { level: 'info' });
    const notices = [email, warn('look_up_everything', 'Unknown tool', { level: 'error' })];
    expect(turnNotesOf({ notices, toolEvents: [step('look_up_everything', false)] })).toEqual({ first: [], unfinished: null });
  });

  it.each([
    warn('step_limit', 'This answer used all 9 of its steps, so it may not be finished. Ask it to continue for the rest.'),
    warn('agent', 'Reached the 9-step tool limit — the answer uses what was gathered so far and may be incomplete.')
  ])('running out of steps belongs to the end of the answer: $tool', (n) => {
    expect(turnNotesOf({ notices: [n], toolEvents: [] })).toEqual({ first: [], unfinished: 'This answer ran out of steps.' });
  });

  it('only the stop of live lookups leaves an answer unfinished; all else about usage is said first, in its own words', () => {
    const stop = 'This reply stopped its live lookups to stay within your usage for one turn, so it is based on what was gathered so far. Ask a follow-up to keep going.';
    expect(server('chat.ts')).toContain('stopped its live lookups');
    expect(turnNotesOf({ notices: [warn('usage_budget', stop, { level: 'info' })], toolEvents: [] })).toEqual({
      first: [], unfinished: 'This answer stopped looking things up to stay within your usage.'
    });
    for (const said of [
      "You've used all of your DreamStream usage, so this reply came from a free model. Add your own API key in Settings → API keys to use every model again.",
      "You've used 90% of your DreamStream usage — about 10% left. Ask us for a top-up or add your own API key in Settings → API keys when you need more.",
      "You've used 30% of your DreamStream usage — about 70% left."
    ]) {
      const notes = turnNotesOf({ notices: [warn('usage_budget', said, { level: 'info' })], toolEvents: [] });
      expect(notes.unfinished).toBeNull();
      expect(notes.first.map((n) => n.message)).toEqual([said]);
    }
  });

  it('keeps a fix a person can act on, and leaves out one only the operator can', () => {
    const { first } = turnNotesOf({
      notices: [warn('gmail_search', "Gmail isn't connected", { fix: 'Open Connectors → connect Gmail.' }), warn('geo', 'Location unknown', { fix: 'Set IPINFO_TOKEN (a free IPinfo Lite token)' }),
        warn('get_econ_calendar', 'No live dates.', { fix: 'Verify your Finnhub tier includes /calendar/economic (see docs/features/data-connectors.md §4-B)' })],
      toolEvents: []
    });
    expect(first.map((n) => n.fix)).toEqual(['Open Connectors → connect Gmail.', undefined, undefined]);
  });
});

it('an older script that stopped on an error is a step that did not work', () => {
  expect(receiptStepsOf([step('run_python', true, 'Output:\n1\nPython error:\nNameError'), step('run_python', true, '42')]).map((s) => s.state)).toEqual(['failed', 'done']);
});
