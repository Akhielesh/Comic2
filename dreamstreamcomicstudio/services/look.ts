// The look, shared by every DreamStream address (docs/features/one-look.md). localStorage is per host, so the choice is
// also kept in one first-party cookie on the parent domain that holds nothing but the choice and when it was made:
//   ds_look=1.<light|dark|paper|system>.<when, epoch ms in base 36>
// public/theme-boot.js reads it before first paint by the same rule. The later choice wins. Two choices saved before this
// existed have no time: the address opened first shares its own and the others take it, so they agree from then on. Written only on dreamstreamstudio.ai and its
// subdomains; localhost, previews and blocked cookies keep the choice in this address's localStorage alone.

export type Look = 'light' | 'dark' | 'paper' | 'system';
/** `at` 0: chosen before looks were shared. */
export interface StampedLook {
  look: Look;
  at: number;
}

export const LOOK_COOKIE = 'ds_look';
/**
 * The look this address last saved or took, with its time: "<look>.<epoch ms, base 36>". Absent: chosen before looks were
 * shared. Naming a look other than the one saved: an older copy of the app (a tab left open, a rolled-back release) wrote
 * the choice after this was stamped, so that choice is the newer one.
 */
export const LOOK_AT_KEY = 'ds.look.at.v1';
const LOOK_DOMAIN = 'dreamstreamstudio.ai';
const LOOK_MAX_AGE = 60 * 60 * 24 * 365;
const LOOK_RE = /(?:^|;\s*)ds_look=1\.(light|dark|paper|system)\.([0-9a-z]{1,9})(?=;|$)/;
const STAMP_RE = /^(light|dark|paper|system)\.([0-9a-z]{1,9})$/;

/** Whether this address shares the look (the product's own domain, over https). */
export const sharesLook = (hostname: string = window.location.hostname): boolean => {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return host === LOOK_DOMAIN || host.endsWith(`.${LOOK_DOMAIN}`);
};

export const parseLook = (cookies: string | null | undefined): StampedLook | null => {
  const m = LOOK_RE.exec(String(cookies || ''));
  return m ? { look: m[1] as Look, at: parseInt(m[2], 36) } : null;
};

export const lookCookie = ({ look, at }: StampedLook): string =>
  `${LOOK_COOKIE}=1.${look}.${at.toString(36)}; Domain=${LOOK_DOMAIN}; Path=/; Max-Age=${LOOK_MAX_AGE}; Secure; SameSite=Lax`;

export const parseStamp = (saved: string | null): StampedLook | null => {
  const m = STAMP_RE.exec(saved || '');
  return m ? { look: m[1] as Look, at: parseInt(m[2], 36) } : null;
};

export const lookStamp = ({ look, at }: StampedLook): string => `${look}.${at.toString(36)}`;

export const readSharedLook = (): StampedLook | null => {
  try {
    return sharesLook() ? parseLook(document.cookie) : null;
  } catch {
    return null; // a sandboxed frame, or cookies blocked
  }
};

export const writeSharedLook = (look: StampedLook): void => {
  try {
    if (sharesLook()) document.cookie = lookCookie(look);
  } catch {
    /* cookies blocked: this address keeps the choice on its own */
  }
};

/** Whether the shared look is the person's look now: unless the one saved here was chosen later. */
export const sharedLookWins = (here: StampedLook | null, shared: StampedLook | null): shared is StampedLook =>
  shared !== null && (here === null || shared.at >= here.at);
