// ============================================================================
// Gmail connector (per-user OAuth)
// ============================================================================
//
// Messages, threads, search → normalized `document` items. Full backfill paginates
// via messages.list; incremental sync resumes from a Gmail historyId (users.history)
// so it's idempotent and resumable. Scope is least-privilege gmail.readonly.
//
// On top of the sync pipeline, fetch() also serves the Chat Studio EMAIL WIDGETS
// (the email "terminal"): the resources `inbox` / `unread` / `search` return rich
// EmailMessage rows (sender, flags, labels, link), `message` reads a single message's
// full decoded body, `thread` reads a whole conversation, and `waiting` lists the
// conversations whose newest words are the person's own. All read-only.
//
// mutate() can mark, star and archive, and only on a connection whose person granted
// gmail.modify. The app asks for gmail.readonly, so it answers no until that changes.
// ============================================================================

import { GoogleOAuthConnector } from '../base.js';
import { googleApiFetch } from '../googleClient.js';
import { CONNECTORS_SYNC_PAGE_SIZE } from '../../config.js';
import { ConnectorAuthError } from '../types.js';
import type {
  ConnectorMetadata,
  FetchInput,
  MutateInput,
  NormalizedItem,
  SyncContext,
  SyncResult
} from '../types.js';

const GMAIL_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';
// Cap a decoded body so a giant email can't bloat a response/transport.
const MAX_BODY_CHARS = 20_000;
// HTML can be much larger than the plain-text body (markup + base64 inline css); the
// sandboxed renderer handles big docs, but cap it so one email can't bloat transport.
const MAX_HTML_CHARS = 800_000;
/** Messages read at the same time. Google allows 250 quota units a second for one person; one message costs 5. */
const READ_AT_ONCE = 6;
/** How far back, and how many of the person's own mails, are looked at for one that nobody answered. */
const SENT_QUERY = 'in:sent newer_than:21d';
const SENT_LIST = 40;
const SENT_THREADS = 12;

type EmailCategoryV = 'primary' | 'social' | 'promotions' | 'updates' | 'forums';
const CATEGORY_BY_LABEL: Record<string, EmailCategoryV> = {
  CATEGORY_PERSONAL: 'primary',
  CATEGORY_SOCIAL: 'social',
  CATEGORY_PROMOTIONS: 'promotions',
  CATEGORY_UPDATES: 'updates',
  CATEGORY_FORUMS: 'forums'
};
const categoryOf = (labels: string[]): EmailCategoryV | null => {
  for (const l of labels) if (CATEGORY_BY_LABEL[l]) return CATEGORY_BY_LABEL[l];
  return null;
};

interface GmailMessageRef { id: string; threadId?: string }
interface GmailListResponse { messages?: GmailMessageRef[]; nextPageToken?: string; resultSizeEstimate?: number }
interface GmailHeader { name: string; value: string }
interface GmailPart {
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: { data?: string; size?: number; attachmentId?: string };
  parts?: GmailPart[];
}
interface GmailMessage {
  id: string;
  threadId?: string;
  snippet?: string;
  internalDate?: string;
  labelIds?: string[];
  payload?: { headers?: GmailHeader[] } & GmailPart;
}
interface GmailThreadResponse { id?: string; messages?: GmailMessage[] }
interface GmailProfile { emailAddress?: string; historyId?: string; messagesTotal?: number }
interface GmailHistoryResponse {
  history?: Array<{ messagesAdded?: Array<{ message?: { id: string } }> }>;
  historyId?: string;
  nextPageToken?: string;
}

interface AttachmentView {
  attachmentId: string;
  filename: string;
  mimeType: string;
  size?: number;
  inline?: boolean;
  contentId?: string | null;
}

/** Rich email row consumed by the Chat Studio email widgets (mirrors apiTypes EmailMessage). */
interface EmailMessageView {
  id: string;
  threadId: string | null;
  subject: string;
  from: { name: string; email: string } | null;
  to: string | null;
  snippet: string | null;
  date: string | null;
  unread: boolean;
  starred: boolean;
  important: boolean;
  category: EmailCategoryV | null;
  labels: string[];
  url: string;
  hasAttachments?: boolean;
  /** Sent to a list or by a machine: the mail's own headers say so. */
  bulk?: boolean;
  /** The newest mail in the conversation is the person's own. */
  lastFromMe?: boolean;
  /** Mails in the conversation, when it was read. */
  inThread?: number;
  body?: string;
  text?: string;
  html?: string | null;
  attachments?: AttachmentView[];
}

const header = (msg: GmailMessage, name: string): string | undefined =>
  msg.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value;

const safeIso = (s: string): string | null => {
  const t = Date.parse(s);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

/** Epoch-ms → ISO, guarding the ±8.64e15 Date range so a corrupt internalDate can't throw. */
const msToIso = (ms: number): string | null => {
  if (!Number.isFinite(ms) || Math.abs(ms) > 8.64e15) return null;
  try {
    return new Date(ms).toISOString();
  } catch {
    return null;
  }
};

/** Gmail writes its snippet as HTML text: "Let&#39;s" is "Let's". */
const plainSnippet = (snippet?: string): string | null =>
  snippet
    ? snippet
        .replace(/&#(\d{1,7});/g, (all, n: string) => (Number(n) > 0 && Number(n) <= 0x10ffff ? String.fromCodePoint(Number(n)) : all))
        .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    : null;

/** A list or a machine sent it: RFC 2369 List-Unsubscribe, RFC 3834 Auto-Submitted, or the old Precedence header. */
const isBulkMail = (msg: GmailMessage): boolean =>
  Boolean(header(msg, 'List-Unsubscribe')) ||
  /^auto-/i.test((header(msg, 'Auto-Submitted') ?? '').trim()) ||
  /^(?:bulk|list|junk)$/i.test((header(msg, 'Precedence') ?? '').trim());

/** `each` over `items`, a few at a time, in order. An item that fails is null, unless the sign-in itself is refused. */
const inBatches = async <T, R>(items: readonly T[], each: (item: T) => Promise<R>, signal?: AbortSignal): Promise<(R | null)[]> => {
  const out: (R | null)[] = new Array(items.length).fill(null);
  let next = 0;
  const work = async (): Promise<void> => {
    while (next < items.length && !signal?.aborted) {
      const i = next++;
      try {
        out[i] = await each(items[i]);
      } catch (err) {
        if (err instanceof ConnectorAuthError) throw err;
        // A mail deleted between the list and the read must not empty the page: the rest is shown.
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(READ_AT_ONCE, items.length) }, work));
  return out;
};

/** Parse a `"Name" <email>` header into its parts. Handles display names containing
 *  commas (matches the first `<email>`) and a bare/multi address (takes the first). */
const parseAddress = (raw?: string): { name: string; email: string } | null => {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;
  // First `Name <email>` — the non-anchored match tolerates a trailing address list
  // and a display name with commas ("Doe, Jane" <jane@x.com>).
  const m = s.match(/"?([^"<]*?)"?\s*<([^>]+)>/);
  if (m) return { name: (m[1] || '').trim() || m[2].trim(), email: m[2].trim() };
  // No angle brackets → a bare address (or comma-separated list): use the first.
  const first = s.split(',')[0].trim();
  return first ? { name: first, email: first } : null;
};

const decodeB64Url = (data?: string): string => {
  if (!data) return '';
  try {
    return Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf-8');
  } catch {
    return '';
  }
};

const stripHtml = (html: string): string =>
  html
    // Drop style/script blocks — tolerate UNCLOSED tags (strip to end of string) so a
    // truncated/obfuscated <script> can't leak its source into the "plain text" body.
    .replace(/<style\b[^>]*>[\s\S]*?(?:<\/style>|$)/gi, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?(?:<\/script>|$)/gi, ' ')
    .replace(/<\/(p|div|br|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** Walk a MIME tree collecting body leaves of a mime type, SKIPPING attachment parts
 *  (they carry a filename) — so multi-part bodies aren't truncated to the first segment
 *  and an attachment's text isn't surfaced as the message body. */
const collectParts = (part: GmailPart | undefined, prefer: string, out: string[]): void => {
  if (!part || part.filename) return; // a filename ⇒ attachment, not body
  if (part.mimeType === prefer && part.body?.data) out.push(decodeB64Url(part.body.data));
  for (const p of part.parts || []) collectParts(p, prefer, out);
};

/** The message body as plain text: all text/plain leaves joined, else stripped text/html. */
const extractPlainText = (payload?: GmailPart): string => {
  if (!payload) return '';
  const plain: string[] = [];
  collectParts(payload, 'text/plain', plain);
  let text = plain.join('\n\n').trim();
  if (!text) {
    const html: string[] = [];
    collectParts(payload, 'text/html', html);
    text = stripHtml(html.join('\n')).trim();
  }
  return text.length > MAX_BODY_CHARS ? `${text.slice(0, MAX_BODY_CHARS)}\n…` : text;
};

/** The ORIGINAL HTML body (joined text/html leaves), capped. Rendered client-side in a
 *  sandboxed, script-less iframe — never trusted/executed here. */
const extractHtml = (payload?: GmailPart): string => {
  if (!payload) return '';
  const html: string[] = [];
  collectParts(payload, 'text/html', html);
  const joined = html.join('\n');
  return joined.length > MAX_HTML_CHARS ? joined.slice(0, MAX_HTML_CHARS) : joined;
};

const partHeader = (part: GmailPart, name: string): string | undefined =>
  part.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value;

/** Walk the MIME tree for attachments + inline images (anything with a body.attachmentId
 *  and a filename or Content-ID). Inline parts back `cid:` references in the HTML body. */
const extractAttachments = (payload?: GmailPart): AttachmentView[] => {
  const out: AttachmentView[] = [];
  const walk = (part?: GmailPart): void => {
    if (!part) return;
    const attachmentId = part.body?.attachmentId;
    const cidRaw = partHeader(part, 'Content-ID');
    const contentId = cidRaw ? cidRaw.replace(/^<|>$/g, '').trim() : null;
    const disposition = (partHeader(part, 'Content-Disposition') || '').toLowerCase();
    if (attachmentId && (part.filename || contentId)) {
      out.push({
        attachmentId,
        filename: part.filename || (contentId ? `inline-${contentId}` : 'attachment'),
        mimeType: part.mimeType || 'application/octet-stream',
        size: part.body?.size,
        inline: disposition.includes('inline') || (!!contentId && (part.mimeType || '').startsWith('image/')),
        contentId
      });
    }
    for (const p of part.parts || []) walk(p);
  };
  walk(payload);
  return out;
};

/** What each action does to a mail's labels. */
const LABEL_CHANGES: Record<string, { addLabelIds?: string[]; removeLabelIds?: string[] }> = {
  archive: { removeLabelIds: ['INBOX'] },
  unarchive: { addLabelIds: ['INBOX'] },
  read: { removeLabelIds: ['UNREAD'] },
  unread: { addLabelIds: ['UNREAD'] },
  star: { addLabelIds: ['STARRED'] },
  unstar: { removeLabelIds: ['STARRED'] }
};

const clampMax = (v: unknown, fallback: number, cap: number): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(cap, Math.floor(n)) : fallback;
};

export class GmailConnector extends GoogleOAuthConnector {
  readonly metadata: ConnectorMetadata = {
    id: 'gmail',
    displayName: 'Gmail',
    description: 'Read your Gmail messages, threads and search — surfaced as documents for chat, analysis and dashboards.',
    icon: 'Mail',
    category: 'google_workspace',
    authType: 'user_oauth',
    providerGroup: 'google',
    requiredScopes: [
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/userinfo.profile'
    ],
    capabilities: { searchable: true, syncable: true, realtime: true, apiKeyBased: false },
    docsUrl: 'https://developers.google.com/gmail/api'
  };

  // --- Gmail REST primitives ---

  private listMessages(
    token: string,
    opts: { pageToken?: string; q?: string; maxResults?: number; signal?: AbortSignal }
  ): Promise<GmailListResponse> {
    return googleApiFetch<GmailListResponse>(`${GMAIL_BASE}/messages`, {
      accessToken: token,
      query: { maxResults: opts.maxResults ?? CONNECTORS_SYNC_PAGE_SIZE, pageToken: opts.pageToken, q: opts.q },
      signal: opts.signal
    });
  }

  private getMessage(token: string, id: string, signal?: AbortSignal): Promise<GmailMessage> {
    // metadataHeaders repeats, so pass it via an explicit query string.
    return googleApiFetch<GmailMessage>(
      `${GMAIL_BASE}/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=List-Unsubscribe&metadataHeaders=Auto-Submitted&metadataHeaders=Precedence`,
      { accessToken: token, signal }
    );
  }

  private getFullMessage(token: string, id: string, signal?: AbortSignal): Promise<GmailMessage> {
    return googleApiFetch<GmailMessage>(`${GMAIL_BASE}/messages/${encodeURIComponent(id)}?format=full`, {
      accessToken: token,
      signal
    });
  }

  private getProfile(token: string, signal?: AbortSignal): Promise<GmailProfile> {
    return googleApiFetch<GmailProfile>(`${GMAIL_BASE}/profile`, { accessToken: token, signal });
  }

  private listHistory(
    token: string,
    opts: { startHistoryId: string; pageToken?: string; signal?: AbortSignal }
  ): Promise<GmailHistoryResponse> {
    return googleApiFetch<GmailHistoryResponse>(`${GMAIL_BASE}/history`, {
      accessToken: token,
      query: { startHistoryId: opts.startHistoryId, pageToken: opts.pageToken, historyTypes: 'messageAdded' },
      signal: opts.signal
    });
  }

  /** Fetch full metadata for ids and normalize them into documents (sync pipeline). */
  private async fetchAndNormalize(token: string, ids: string[], signal?: AbortSignal): Promise<NormalizedItem[]> {
    const out: NormalizedItem[] = [];
    for (const id of ids) {
      if (signal?.aborted) break;
      const msg = await googleApiFetch<GmailMessage>(
        `${GMAIL_BASE}/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
        { accessToken: token, signal }
      );
      out.push(...this.normalize(msg));
    }
    return out;
  }

  // --- Email-widget data path (rich rows + bodies) ---

  /** Map a Gmail message to the rich row the email widgets render. `full` adds the
   *  decoded text + original HTML body + attachments (needs format=full). */
  private toEmailView(msg: GmailMessage, full = false): EmailMessageView {
    const labels = msg.labelIds || [];
    const internalMs = msg.internalDate ? Number(msg.internalDate) : NaN;
    const date = msToIso(internalMs) ?? (header(msg, 'Date') ? safeIso(header(msg, 'Date') as string) : null);
    const view: EmailMessageView = {
      id: msg.id,
      threadId: msg.threadId || null,
      subject: header(msg, 'Subject') || '(no subject)',
      from: parseAddress(header(msg, 'From')),
      to: header(msg, 'To') || null,
      snippet: plainSnippet(msg.snippet),
      date,
      unread: labels.includes('UNREAD'),
      starred: labels.includes('STARRED'),
      important: labels.includes('IMPORTANT'),
      category: categoryOf(labels),
      labels,
      url: `https://mail.google.com/mail/u/0/#all/${msg.id}`,
      ...(isBulkMail(msg) ? { bulk: true } : {})
    };
    if (full) {
      const attachments = extractAttachments(msg.payload);
      view.text = extractPlainText(msg.payload);
      view.body = view.text;
      view.html = extractHtml(msg.payload) || null;
      view.attachments = attachments;
      view.hasAttachments = attachments.some((a) => !a.inline);
    }
    return view;
  }

  /** List messages matching `q` and hydrate each into a rich email row. */
  private async listEmails(
    token: string,
    opts: { q?: string; pageToken?: string; max?: number; signal?: AbortSignal }
  ): Promise<{ emails: EmailMessageView[]; nextCursor: string | null }> {
    const list = await this.listMessages(token, {
      q: opts.q,
      pageToken: opts.pageToken,
      maxResults: opts.max ?? 25,
      signal: opts.signal
    });
    const ids = (list.messages || []).map((m) => m.id);
    // Which of them carry files: one more list, because a mail read without its body does not say. The newest mails with
    // files cover the newest mails, so this holds for the first page only.
    const files = ids.length && !opts.pageToken
      ? this.listMessages(token, { q: [opts.q, 'has:attachment'].filter(Boolean).join(' '), maxResults: opts.max ?? 25, signal: opts.signal }).then(
          (l) => new Set((l.messages || []).map((m) => m.id)),
          () => null
        )
      : Promise.resolve(null);
    const read = await inBatches(ids, async (id) => this.toEmailView(await this.getMessage(token, id, opts.signal)), opts.signal);
    const withFiles = await files;
    const emails = read.filter((e): e is EmailMessageView => e !== null);
    if (withFiles) for (const e of emails) e.hasAttachments = withFiles.has(e.id);
    return { emails, nextCursor: list.nextPageToken || null };
  }

  /** The conversations the person wrote in last, newest first: what is still waiting for somebody else. */
  private async waitingThreads(token: string, signal?: AbortSignal): Promise<EmailMessageView[]> {
    const sent = await this.listMessages(token, { q: SENT_QUERY, maxResults: SENT_LIST, signal });
    const ids = [...new Set((sent.messages || []).map((m) => m.threadId).filter((id): id is string => Boolean(id)))].slice(0, SENT_THREADS);
    const threads = await inBatches(
      ids,
      (id) =>
        googleApiFetch<GmailThreadResponse>(
          `${GMAIL_BASE}/threads/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`,
          { accessToken: token, signal }
        ),
      signal
    );
    const out: EmailMessageView[] = [];
    for (const thread of threads) {
      const messages = (thread?.messages || []).filter((m) => !(m.labelIds || []).some((l) => l === 'DRAFT' || l === 'TRASH'));
      const last = messages[messages.length - 1];
      if (last?.labelIds?.includes('SENT')) out.push({ ...this.toEmailView(last), lastFromMe: true, inThread: messages.length });
    }
    return out;
  }

  /** True when the person let the app change labels: marking as read, starring, archiving. */
  static hasWriteScope(grantedScopes: string[]): boolean {
    return (grantedScopes || []).some((s) => s === 'https://www.googleapis.com/auth/gmail.modify' || s === 'https://mail.google.com/');
  }

  /** Marks, stars and archives. Never sends, never deletes. */
  async mutate(input: MutateInput): Promise<unknown> {
    const change = LABEL_CHANGES[input.action];
    if (!change) throw new Error(`Unsupported Gmail action: ${input.action}`);
    const id = String(input.params.id ?? '');
    if (!id) throw new Error('message id is required');
    const res = await googleApiFetch<{ id?: string; labelIds?: string[] }>(`${GMAIL_BASE}/messages/${encodeURIComponent(id)}/modify`, {
      accessToken: await input.getAccessToken(),
      method: 'POST',
      body: change,
      signal: input.signal
    });
    return { action: input.action, id: res.id || id, labels: res.labelIds || [] };
  }

  // --- Data lifecycle (sync) ---

  async syncFull(ctx: SyncContext): Promise<SyncResult> {
    const token = await ctx.getAccessToken();
    const cursor = ctx.cursor || {};
    // Capture the mailbox historyId at the START so incremental never misses backfill-era mail.
    let historyId = typeof cursor.historyId === 'string' ? cursor.historyId : undefined;
    if (!historyId) {
      const profile = await this.getProfile(token, ctx.signal);
      historyId = profile.historyId;
    }
    const pageToken = typeof cursor.pageToken === 'string' ? cursor.pageToken : undefined;
    const list = await this.listMessages(token, {
      pageToken,
      maxResults: ctx.limit ?? CONNECTORS_SYNC_PAGE_SIZE,
      signal: ctx.signal
    });
    const items = await this.fetchAndNormalize(token, (list.messages || []).map((m) => m.id), ctx.signal);

    if (list.nextPageToken) {
      return { items, cursor: { pageToken: list.nextPageToken, historyId }, hasMore: true };
    }
    return { items, cursor: historyId ? { historyId } : {}, hasMore: false };
  }

  async syncIncremental(ctx: SyncContext): Promise<SyncResult> {
    const cursor = ctx.cursor || {};
    const startHistoryId = typeof cursor.historyId === 'string' ? cursor.historyId : undefined;
    // No baseline yet → behave like a (bounded) full sync.
    if (!startHistoryId) return this.syncFull(ctx);

    const token = await ctx.getAccessToken();
    const pageToken = typeof cursor.histPageToken === 'string' ? cursor.histPageToken : undefined;

    let hist: GmailHistoryResponse;
    try {
      hist = await this.listHistory(token, { startHistoryId, pageToken, signal: ctx.signal });
    } catch (err) {
      // A 404 means the historyId is too old (Gmail prunes history) → re-baseline via full sync.
      if (/\b404\b/.test((err as Error)?.message || '')) {
        return this.syncFull({ ...ctx, cursor: {} });
      }
      throw err;
    }

    const ids = new Set<string>();
    for (const h of hist.history || []) {
      for (const added of h.messagesAdded || []) {
        if (added.message?.id) ids.add(added.message.id);
      }
    }
    const items = await this.fetchAndNormalize(token, [...ids], ctx.signal);

    if (hist.nextPageToken) {
      return { items, cursor: { historyId: startHistoryId, histPageToken: hist.nextPageToken }, hasMore: true };
    }
    return { items, cursor: { historyId: hist.historyId || startHistoryId }, hasMore: false };
  }

  async fetch(input: FetchInput): Promise<unknown> {
    const token = await input.getAccessToken();
    const resource = input.resource;
    const p = input.params || {};

    // Email widgets: an inbox / unread / search list of rich rows.
    if (resource === 'inbox' || resource === 'unread' || resource === 'list' || resource === 'search') {
      const extra = String(p.q ?? p.query ?? '').trim();
      const base = resource === 'unread' ? 'is:unread' : resource === 'search' ? '' : 'in:inbox';
      const q = [base, extra].filter(Boolean).join(' ') || undefined;
      const { emails, nextCursor } = await this.listEmails(token, {
        q,
        pageToken: typeof p.cursor === 'string' ? p.cursor : undefined,
        // Honor BOTH `max` (widgets) and `maxResults` (the legacy gmail_search text tool).
        max: clampMax(p.max ?? p.maxResults, 25, 50),
        signal: input.signal
      });
      const box = resource === 'unread' ? 'unread' : 'inbox';
      // Keep `items` for the legacy text tool (gmail_search) that reads NormalizedItem rows.
      const items: NormalizedItem[] = emails.map((e) => ({
        kind: 'document',
        externalId: e.id,
        title: e.subject,
        snippet: e.snippet,
        contentText: e.snippet,
        author: e.from?.name || e.from?.email || null,
        url: e.url,
        occurredAt: e.date,
        payload: { threadId: e.threadId, from: e.from, unread: e.unread }
      }));
      return { box, emails, nextCursor, items };
    }

    // The person's own last words nobody has answered yet.
    if (resource === 'waiting') return { emails: await this.waitingThreads(token, input.signal) };

    // A single message with its full decoded body (the reading pane).
    if (resource === 'message' || resource === 'body') {
      const id = String(p.id || '');
      if (!id) throw new Error('message id is required');
      const msg = await this.getFullMessage(token, id, input.signal);
      return { email: this.toEmailView(msg, true), items: this.normalize(msg) };
    }

    // A whole conversation, each message with its body.
    if (resource === 'thread') {
      const id = String(p.id ?? p.threadId ?? '');
      if (!id) throw new Error('thread id is required');
      const thread = await googleApiFetch<GmailThreadResponse>(
        `${GMAIL_BASE}/threads/${encodeURIComponent(id)}?format=full`,
        { accessToken: token, signal: input.signal }
      );
      const emails = (thread.messages || []).map((m) => this.toEmailView(m, true));
      return { threadId: id, emails, subject: emails[0]?.subject || null };
    }

    // Raw attachment / inline-image bytes (base64url) for download + cid: resolution.
    if (resource === 'attachment') {
      const id = String(p.id ?? p.messageId ?? '');
      const attachmentId = String(p.attachmentId ?? '');
      if (!id || !attachmentId) throw new Error('message id and attachmentId are required');
      const res = await googleApiFetch<{ data?: string; size?: number }>(
        `${GMAIL_BASE}/messages/${encodeURIComponent(id)}/attachments/${encodeURIComponent(attachmentId)}`,
        { accessToken: token, signal: input.signal }
      );
      // Return base64url as-is; the client builds the data URL with the known mimeType.
      return { data: res.data || '', size: res.size ?? null };
    }

    throw new Error(`Unsupported Gmail resource: ${resource}`);
  }

  normalize(raw: unknown): NormalizedItem[] {
    const msg = raw as GmailMessage;
    if (!msg || !msg.id) return [];
    const from = header(msg, 'From');
    const subject = header(msg, 'Subject');
    const dateHeader = header(msg, 'Date');
    const internalMs = msg.internalDate ? Number(msg.internalDate) : NaN;
    const occurredAt = msToIso(internalMs) ?? (dateHeader ? safeIso(dateHeader) : null);
    return [
      {
        kind: 'document',
        externalId: msg.id,
        title: subject || '(no subject)',
        snippet: msg.snippet || null,
        contentText: msg.snippet || null,
        author: from || null,
        url: `https://mail.google.com/mail/u/0/#all/${msg.id}`,
        occurredAt,
        payload: {
          threadId: msg.threadId || null,
          labelIds: msg.labelIds || [],
          from: from || null,
          subject: subject || null
        }
      }
    ];
  }
}
