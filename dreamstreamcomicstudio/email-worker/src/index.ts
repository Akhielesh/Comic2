// DreamStream Email Worker — the single egress point for transactional email.
//
// Sends branded mail through Cloudflare's Email Sending service (public beta, 2026):
// `env.EMAIL.send({ from, to, subject, html, text })`. Two entry points, both authenticated
// so the sender can never be abused from the open internet:
//
//   POST /send       — HMAC-signed (x-email-signature) calls from the backend.
//                      Body: { template, to, params?, replyTo?, brand? }.
//                      A signed backend request may select the Stream Studio or Comic Studio brand.
//                      Each template builds its own subject from its params. Every link param
//                      (ctaUrl, actionUrl, inviteUrl, …) must open one of our own origins
//                      (shared/email/links.ts); any other link is left out and the message
//                      renders as it does without it, so the send still goes out. Marketing
//                      mail without an unsubscribe link on our origins is refused (422).
//   POST /auth-hook   — Supabase "Send Email Hook" (Standard Webhooks signature). Turns every
//                      GoTrue email (signup, magic link/OTP, recovery, invite, email change,
//                      reauthentication, security notifications) into branded mail. The
//                      pure verify + payload→email logic lives in ./authHook.ts (unit-tested).
//   POST /security    — new-sign-in alerts from Supabase's access-token hook (pg_net),
//                      HMAC-signed with SECURITY_HOOK_SECRET (x-ds-signature, ±5 min).
//                      "New sign-in to your account" + what to do if it wasn't you ("Not
//                      you? Secure my account" once SECURE_ACCOUNT_PAGE=on; until then,
//                      Settings → Security). The pure verify/parse/render lives in
//                      ./securityAlert.ts.
//   GET  /health      — liveness probe.
//
// Templates live in ../../shared/email (shared with the app + preview script) so the inbox
// matches the product's comic UI. Deploy: see README.md.

import {
  renderEmail,
  resolveBrand,
  isEmailTemplateName,
  isMarketing,
  linkOrigins,
  parseOrigins,
  pinLinkParams,
  senderRoleFor,
  type BrandConfig,
  type EmailParams,
  type EmailTemplateName,
  type RenderedEmail
} from '../../shared/email';
import { parseSignInAlert, renderSignInAlert, verifySecuritySignature } from './securityAlert';
import {
  brandForSend,
  maskEmail,
  planAuthEmails,
  timingSafeEqual,
  verifyStandardWebhook,
  webhookHeaders,
  type AuthHookPayload
} from './authHook';

interface EmailAddress {
  email: string;
  name?: string;
}

/** The new Cloudflare Email Sending binding (object API). Declared locally so this builds
 *  regardless of which `SendEmail` shape ships in @cloudflare/workers-types. */
interface EmailSender {
  send(message: {
    from: string | EmailAddress;
    to: string | EmailAddress | (string | EmailAddress)[];
    subject: string;
    html?: string;
    text?: string;
    cc?: string | EmailAddress | (string | EmailAddress)[];
    bcc?: string | EmailAddress | (string | EmailAddress)[];
    replyTo?: string | EmailAddress;
    headers?: Record<string, string>;
  }): Promise<{ messageId: string }>;
}

export interface Env {
  /** Cloudflare Email Sending binding (wrangler `send_email` → name "EMAIL"). */
  EMAIL: EmailSender;

  // ── Secrets (set with `wrangler secret put`) ──
  /** Shared HMAC secret with the backend. Rejects any unsigned /send call. */
  EMAIL_HMAC_SECRET: string;
  /** Supabase auth-hook signing secret (`v1,whsec_…`). Empty ⇒ /auth-hook is disabled. */
  SUPABASE_AUTH_HOOK_SECRET?: string;
  /** Shared with the database (Vault `SECURITY_HOOK_SECRET`). Empty ⇒ /security is disabled. */
  SECURITY_HOOK_SECRET?: string;
  /**
   * "on" once the live app's "Not you?" page (#/secure, ADR 0006 WS-5) has shipped: sign-in
   * alerts then carry the one-time "Not you? Secure my account" button. Anything else (the
   * default): they send people to Settings → Security instead, never to a page that isn't there.
   */
  SECURE_ACCOUNT_PAGE?: string;

  // ── Vars (wrangler.jsonc `vars`) ──
  /** Verified sender, e.g. notifications@dreamstreamstudio.ai. */
  EMAIL_FROM: string;
  EMAIL_FROM_NAME?: string;
  EMAIL_REPLY_TO?: string;
  /** Base URL Supabase verify links hang off (the project URL or custom auth domain). */
  SUPABASE_VERIFY_URL?: string;
  // Brand overrides → shared/email BrandConfig.
  PRODUCT_NAME?: string;
  APP_URL?: string;
  /** Optional when the backend receipt origin differs from the public app. */
  EMAIL_RECEIPT_ORIGIN?: string;
  /**
   * Extra exact origins (comma-separated) links in /send mail may open, besides APP_URL's, the
   * receipt origin and the product's own hosts. For a local backend whose AUTH_LINK_ORIGINS
   * names one, e.g. `http://localhost:3000`. Blank (the default) adds none.
   */
  EMAIL_LINK_ORIGINS?: string;
  SUPPORT_EMAIL?: string;
  COMPANY_NAME?: string;
  COMPANY_ADDRESS?: string;
  LOGO_URL?: string;
}

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

const brandFromEnv = (env: Env): Partial<BrandConfig> => ({
  productName: env.PRODUCT_NAME,
  appUrl: env.APP_URL,
  supportEmail: env.SUPPORT_EMAIL,
  companyName: env.COMPANY_NAME,
  companyAddress: env.COMPANY_ADDRESS,
  logoUrl: env.LOGO_URL
});

// ── Crypto helpers (Web Crypto, edge-native) ──────────────────────────────────
const enc = new TextEncoder();
const bytesToHex = (buf: ArrayBuffer): string =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Verify the backend's `x-email-signature: sha256=<hex>` over the raw body. */
async function verifyHmac(secret: string, signature: string | null, body: string): Promise<boolean> {
  if (!secret || !signature) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode(body));
  return timingSafeEqual(signature, 'sha256=' + bytesToHex(mac));
}

// Pick the FROM mailbox for a template's sender role (no-reply@ / hello@ / notifications@),
// all on the verified sending domain. Any address on that domain is allowed once the domain
// is onboarded — no per-address verification needed.
// `fromName` overrides the display name for one send (Stream Studio auth mail).
function senderFrom(env: Env, template: EmailTemplateName, fromName?: string): EmailAddress {
  const [defaultLocal, domain] = env.EMAIL_FROM.split('@');
  const zone = (domain || 'dreamstreamstudio.ai').trim();
  const role = senderRoleFor(template);
  const email =
    role === 'no-reply' ? `no-reply@${zone}` : role === 'hello' ? `hello@${zone}` : `${defaultLocal || 'notifications'}@${zone}`;
  const name = fromName || env.EMAIL_FROM_NAME;
  return name ? { email, name } : { email };
}

// ── Sending ───────────────────────────────────────────────────────────────────
async function dispatch(
  env: Env,
  to: string | EmailAddress,
  rendered: RenderedEmail,
  opts: { replyTo?: string; unsubscribeUrl?: string; from?: EmailAddress } = {}
) {
  // RFC 8058 one-click unsubscribe — only set for marketing mail, so Gmail/Apple show a
  // native "Unsubscribe" affordance that POSTs to our backend.
  const headers: Record<string, string> = {};
  if (opts.unsubscribeUrl && /^https?:\/\//i.test(opts.unsubscribeUrl)) {
    headers['List-Unsubscribe'] = `<${opts.unsubscribeUrl}>`;
    headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
  }
  const result = await env.EMAIL.send({
    from: opts.from || (env.EMAIL_FROM_NAME ? { email: env.EMAIL_FROM, name: env.EMAIL_FROM_NAME } : env.EMAIL_FROM),
    to,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    // Replies always route to the support mailbox, even for no-reply senders (the body tells
    // recipients not to reply, but if they do, it lands somewhere a human can see).
    replyTo: opts.replyTo || env.EMAIL_REPLY_TO,
    headers: Object.keys(headers).length ? headers : undefined
  });
  return result.messageId;
}

// ── Supabase auth hook ─────────────────────────────────────────────────────────
// Status codes follow Supabase's HTTP-hook contract: 200 = handled (GoTrue reads an `error`
// key in a 200 body as a failure, so success bodies never carry one); any 4xx/5xx fails the
// user's auth action. Every response is application/json, which GoTrue requires.
const hookError = (status: number, message: string): Response => json({ error: { http_code: status, message } }, status);

async function handleAuthHook(req: Request, env: Env): Promise<Response> {
  // No secret ⇒ refuse rather than accept unsigned calls. Never enable the hook in Supabase
  // before this secret is set: while it's missing, every auth email fails.
  if (!env.SUPABASE_AUTH_HOOK_SECRET) return hookError(503, 'auth hook disabled');
  const body = await req.text();
  const verdict = await verifyStandardWebhook(env.SUPABASE_AUTH_HOOK_SECRET, webhookHeaders(req.headers), body);
  if (!verdict.ok) {
    console.warn(`[auth-hook] rejected request: ${verdict.reason}`);
    return hookError(401, 'invalid signature');
  }

  let payload: AuthHookPayload;
  try {
    payload = JSON.parse(body) as AuthHookPayload;
  } catch {
    return hookError(400, 'invalid json');
  }

  const plan = planAuthEmails(payload, { verifyBaseUrl: env.SUPABASE_VERIFY_URL, appUrl: env.APP_URL });
  if (plan.kind === 'skip') {
    // e.g. an email_action_type Supabase added after this deploy — log it, don't break the user's flow.
    console.warn(`[auth-hook] skipped ${plan.action || '(none)'}: ${plan.reason}`);
    return json({ ok: true, skipped: true, reason: plan.reason });
  }
  if (plan.kind === 'invalid') {
    console.error(`[auth-hook] invalid ${plan.action || '(none)'} payload: ${plan.reason}`);
    return hookError(400, plan.reason);
  }

  const brand = { ...brandFromEnv(env), ...plan.brand };
  // Send in parallel (Supabase gives the whole hook ~5s). An email change needs BOTH mails —
  // if either fails, report failure so the user retries instead of waiting on a dead link.
  const results = await Promise.allSettled(
    plan.emails.map(async (email) =>
      dispatch(env, email.to, renderEmail(email.template, email.params, brand), {
        from: senderFrom(env, email.template, plan.brand.productName)
      })
    )
  );
  const failed = results.flatMap((r, i) => (r.status === 'rejected' ? [{ email: plan.emails[i], error: r.reason }] : []));
  results.forEach((r, i) => {
    const { label, to } = plan.emails[i];
    if (r.status === 'fulfilled') console.log(`[auth-hook] sent ${label} → ${maskEmail(to)} (${r.value})`);
  });
  if (failed.length) {
    for (const f of failed) {
      console.error(`[auth-hook] send failed ${f.email.label} → ${maskEmail(f.email.to)}: ${(f.error as Error)?.message || f.error}`);
    }
    // Returning 200 would tell Supabase the mail went out. Surface it so the user sees an error.
    return hookError(502, (failed[0].error as Error)?.message || 'send failed');
  }
  return json({ ok: true, sent: results.length });
}

// ── Supabase access-token hook → new-sign-in alert ─────────────────────────────
async function handleSecurity(req: Request, env: Env): Promise<Response> {
  if (!env.SECURITY_HOOK_SECRET) return json({ error: 'security alerts disabled' }, 503);
  const raw = await req.text();
  if (raw.length > 32 * 1024) return json({ error: 'too large' }, 413);
  let p: unknown;
  try {
    p = (JSON.parse(raw) as { p?: unknown }).p;
  } catch {
    return json({ error: 'invalid json' }, 400);
  }
  if (typeof p !== 'string') return json({ error: 'invalid body' }, 400);
  const verdict = await verifySecuritySignature(env.SECURITY_HOOK_SECRET, req.headers.get('x-ds-signature'), p);
  if (!verdict.ok) {
    console.warn(`[security] rejected request: ${verdict.reason}`);
    return json({ error: 'invalid signature' }, 401);
  }
  const alert = parseSignInAlert(p);
  if (!alert) return json({ error: 'invalid payload' }, 400);
  const brand = resolveBrand(brandFromEnv(env));
  const rendered = renderSignInAlert(alert, brand, { securePage: env.SECURE_ACCOUNT_PAGE === 'on' });
  const [, domain] = env.EMAIL_FROM.split('@');
  const from: EmailAddress = { email: `no-reply@${(domain || 'dreamstreamstudio.ai').trim()}`, name: env.EMAIL_FROM_NAME || brand.productName };
  try {
    const messageId = await dispatch(env, alert.email, rendered, { from });
    // Never the token or the whole address in logs.
    console.log(`[security] ${alert.kind === 'sign_in' ? 'sign-in' : alert.kind} alert → ${maskEmail(alert.email)} (${messageId})`);
    return json({ ok: true, messageId });
  } catch (err) {
    console.error(`[security] send failed → ${maskEmail(alert.email)}: ${(err as Error)?.message || err}`);
    return json({ error: 'send failed' }, 502);
  }
}

/** Where the backend's receipt and unsubscribe routes live. */
const receiptOrigin = (env: Env): string => env.EMAIL_RECEIPT_ORIGIN || env.APP_URL || 'https://dreamstreamstudio.ai';

/** The origins a link in /send mail may open: the receipt origin, APP_URL's, the product's hosts and any extras. */
const sendLinkOrigins = (env: Env): string[] =>
  linkOrigins([receiptOrigin(env), env.APP_URL, ...parseOrigins(env.EMAIL_LINK_ORIGINS)]);

/** Accept only first-party receipt routes. Client-supplied trackers cannot survive a signed relay. */
const receiptParams = (input: EmailParams | undefined, env: Env): EmailParams => {
  const params = { ...input };
  const origin = receiptOrigin(env);
  for (const [key, path] of [
    ['ackUrl', /^\/api\/email\/ack\/[A-Za-z0-9_-]{43}$/],
    ['pixelUrl', /^\/api\/email\/o\/[A-Za-z0-9_-]{43}\.gif$/]
  ] as const) {
    const proposed = params[key];
    if (!proposed) continue;
    delete params[key];
    try {
      const url = new URL(proposed);
      if (url.protocol === 'https:' && url.origin === new URL(origin).origin && path.test(url.pathname) &&
          !url.username && !url.password && !url.search && !url.hash) params[key] = url.href;
    } catch { /* malformed optional receipts are omitted */ }
  }
  return params;
};

// ── Backend /send ──────────────────────────────────────────────────────────────
async function handleSend(req: Request, env: Env): Promise<Response> {
  const body = await req.text();
  if (!(await verifyHmac(env.EMAIL_HMAC_SECRET, req.headers.get('x-email-signature'), body))) {
    return json({ error: 'invalid signature' }, 401);
  }

  // A `subject` in the body is ignored: each template builds its own from its params.
  let parsed: { template?: string; to?: string; params?: EmailParams; replyTo?: string; brand?: unknown };
  try {
    parsed = JSON.parse(body);
  } catch {
    return json({ error: 'invalid json' }, 400);
  }

  if (!parsed.to || !isEmailTemplateName(parsed.template)) {
    return json({ error: 'template and to are required' }, 400);
  }

  if (parsed.template === 'product-update') {
    return json({ error: 'Product updates require the broadcast transport' }, 422);
  }

  // Links stay on our own origins; one that doesn't is left out and the template renders without it.
  const { params, dropped } = pinLinkParams(receiptParams(parsed.params, env), sendLinkOrigins(env));
  if (dropped.length) console.warn(`[send] ${parsed.template}: left out ${dropped.join(', ')} (not on our origins)`);
  // Marketing mail always carries a working unsubscribe link (footer and header). Without one on
  // our origins it is not sent at all, as the backend's mailer never sends it without one.
  if (isMarketing(parsed.template) && !params.unsubscribeUrl) {
    return json({ error: 'Marketing mail needs an unsubscribe link on our origins', ...(dropped.length ? { dropped } : {}) }, 422);
  }

  try {
    // Same merge as /auth-hook: a sub-brand overrides the env brand (name, home link, From name).
    const override = brandForSend(parsed.brand, env.APP_URL);
    const rendered = renderEmail(parsed.template, params, { ...brandFromEnv(env), ...override });
    // Only marketing mail gets a one-click unsubscribe header.
    const unsubscribeUrl = isMarketing(parsed.template) ? params.unsubscribeUrl : undefined;
    const messageId = await dispatch(env, parsed.to, rendered, {
      replyTo: parsed.replyTo,
      unsubscribeUrl,
      from: senderFrom(env, parsed.template, override.productName)
    });
    return json({ ok: true, messageId, ...(dropped.length ? { dropped } : {}) });
  } catch (err) {
    return json({ error: (err as Error)?.message || 'send failed' }, 502);
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);

    if (req.method === 'GET' && url.pathname === '/health') {
      return json({ ok: true, service: 'dreamstream-email-worker' });
    }
    if (req.method === 'POST' && url.pathname === '/send') {
      return handleSend(req, env);
    }
    if (req.method === 'POST' && url.pathname === '/auth-hook') {
      return handleAuthHook(req, env);
    }
    if (req.method === 'POST' && url.pathname === '/security') {
      return handleSecurity(req, env);
    }
    return json({ error: 'not found' }, 404);
  }
};
