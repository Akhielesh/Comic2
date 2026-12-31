// Guided tours + help center.
//  - Tours spotlight real UI ([data-tour] targets) step by step; steps whose
//    target isn't on screen are skipped. The welcome and baby-monitor tours
//    start automatically the first time; every tour is replayable from Help.
//  - Help is a searchable slide-over covering every feature, with a
//    "Take the tour" shortcut for the current screen.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../ui/icons';
import { Btn, cx } from '../ui/primitives';
import { SUPPORT_EMAIL } from '@/components/legal/contacts';
import { STREAM_HOST_ON, STREAM_HOSTNAME } from '@/shared/streamHost';

export interface TourStep {
  target?: string;
  title: string;
  body: string;
}

export type TourId = 'welcome' | 'create' | 'studio' | 'monitor' | 'nursery' | 'watch' | 'camera' | 'calls';

export const TOURS: Record<TourId, TourStep[]> = {
  welcome: [
    { title: 'Welcome to Stream Studio 👋', body: 'Go live from your browser — viewers join with just a name — and run a private baby monitor from any of your devices. This 30-second tour shows you around.' },
    { target: 'nav-create', title: 'Meet or go live', body: 'One tap starts an instant meeting (people you invite join on camera) or a live stream; schedule one with an invite page under Advanced. The people you invite join from your link with just a name — no account.' },
    { target: 'nav-monitor', title: 'Baby monitor', body: 'Turn a spare phone into a baby camera and watch from your other devices. Live only — never recorded — with two-way talk, video calls and alerts for crying, coughing and smoke alarms.' },
    { target: 'nav-calls', title: 'Calls', body: 'FaceTime-style video and voice calls with your family — or anyone on Stream Studio, found by name. One person or up to four at once.' },
    { target: 'nav-settings', title: 'Make it yours', body: 'Quality, recording time limits, where recordings save (including Google Drive), alerts and hotkeys — and Usage: what was free this month, and what went through our servers.' },
    { target: 'account', title: 'Your account', body: 'Your DreamStream account — the same one as Comic Studio and Chat Studio. Account & sync, Security and signing out are here.' },
    { target: 'help', title: 'Help is always here', body: 'Open Help anytime to search answers or replay a tour for the screen you’re on.' },
  ],
  create: [
    { target: 'host-signin', title: 'Sign in to host', body: 'Hosting is for account holders. Your viewers will never need an account.' },
    { target: 'create-meeting', title: 'Instant meeting', body: 'People you invite join on camera — nothing is broadcast until you go live. The invite link is ready the moment the studio opens.' },
    { target: 'create-golive', title: 'Go live now', body: 'One tap: a quick camera and mic check, a 3-second countdown, and you’re on air. Then share the watch link.' },
    { target: 'create-title', title: 'Name it — or don’t', body: 'We name it for you (“Your meeting · today”). Change it if you like; it shows on the watch page and the invite.' },
    { target: 'create-advanced', title: 'Advanced', body: 'Schedule, invite page, quality, who can watch, viewer cap and recording live here. Quick starts use whatever you set.' },
  ],
  studio: [
    { target: 'studio-preview', title: 'Your program', body: 'Exactly what viewers see. Scene cuts, camera flips and screen shares never interrupt the stream.' },
    { target: 'studio-ready', title: 'Ready check', body: 'Camera, mic and room check out, then a 3-second countdown takes you live. Cancel any time.' },
    { target: 'studio-invite', title: 'Invite people', body: 'Share a link and up to 4 people join on camera — no account. They see and hear each other too. Make a new link to cut off old ones. (Shortcut: I)' },
    { target: 'studio-golive', title: 'Go live', body: 'Press G or this button. A quick ready check says first that your viewers watch through our servers (free for you), then counts 3-2-1 — Cancel any time. In a meeting, “Go live with this meeting” broadcasts it. On phones the screen stays awake while you’re live.' },
    { target: 'studio-record', title: 'Record (optional)', body: 'Records to this device’s disk as you go — even hour-long sessions don’t eat memory. When it stops, you choose where it’s saved. Set a time limit in Customize to get 5-min and 1-min heads-ups.' },
    { target: 'studio-scenes', title: 'Scenes', body: 'Number keys 1–6 cut between layouts. Be-right-back pauses uploads.' },
    { target: 'studio-health', title: 'Health', body: 'Upload speed, auto-quality and any skipped segments. If it says “Degraded”, close other uploads or pick a lower quality.' },
  ],
  monitor: [
    { title: 'Your private baby monitor', body: 'One phone in the nursery is the camera; any device you sign in on can watch. Nothing is ever recorded. Video and sound go over a direct, encrypted connection between your devices wherever the network allows. For a moment while a connection starts, when a network blocks direct video, or when the camera is full, they pass through our server instead: in memory only, never stored, not end-to-end encrypted.' },
    { target: 'monitor-create', title: 'Create a nursery', body: 'One per baby or room. Add the baby’s name to get personal alerts like “Aria is crying”.' },
    { target: 'monitor-new', title: 'More nurseries', body: 'Grandparents’ house? Daycare? Add up to five.' },
  ],
  nursery: [
    { target: 'hub-checklist', title: 'Your setup checklist', body: 'Five steps from zero to a fully covered nursery. Each has a button that takes you straight there, and they tick off as you go.' },
    { target: 'hub-actions', title: 'Camera or viewer', body: 'On the phone that stays in the nursery tap “Be the camera”. On your own phone or laptop tap “Watch”.' },
    { target: 'device-name', title: 'Name this device', body: 'So everyone knows which camera is which (“Crib iPhone”, “Playroom tablet”).' },
    { target: 'hub-invite', title: 'Invite family', body: 'Add someone with an account by name in two taps (people from your other nurseries come first), or share a link + passcode — with a QR code to scan — for anyone without one. People & roles below lists everyone; removing someone cuts them off immediately.' },
  ],
  watch: [
    { target: 'mv-views', title: 'Pick a layout', body: 'Monitor shows the picture and what needs you. Tracker logs feeds, diapers, sleep and growth for the whole family. All adds sleep, sound level, logs and settings. Bedside is a dark nightstand view with a big clock that dims itself and lights up for alerts. Turn your phone sideways for a full-screen picture.' },
    { target: 'mv-stage', title: 'Live nursery view', body: 'Tap Listen (or “Tap to hear”) to unmute. The frame glows in the alert’s colour when something needs you. Night view (moon) brightens dark rooms; Pop out keeps the picture floating while you use other apps.' },
    { target: 'mv-talk', title: 'Talk — like FaceTime', body: 'Tap to open your mic and tap again to stop, or press and hold to talk only while holding. Your voice plays on the nursery phone; it won’t trigger a cry alert.' },
    { target: 'mv-call', title: 'Video call the nursery', body: 'Shows your face full-screen on the nursery phone (best when it uses its front camera). Your mic turns on with it.' },
    { target: 'mv-status', title: 'What’s happening now', body: 'Mood, what the smart ears are hearing right now, what smart vision sees (lying down, holding a toy, something within reach) and the last 2 minutes of sound — all analysed on the camera phone.' },
    { target: 'mv-activity', title: 'Activity log', body: 'Every cry (and how long it lasted), cough, wake-up, feed and note. Filter by Baby sounds, Alerts, Care or Camera.' },
    { target: 'mv-alerts', title: 'Alerts your way', body: 'Pick Essentials, Recommended or Everything — or tap Choose to switch topics one by one (each tile’s ▶ plays its sound). Sound, Speak, Vibrate and Repeat apply while this screen is open.' },
    { target: 'mv-safety', title: 'Safety at a glance', body: 'Anything that needs someone shows here with “I’m on it”, plus every guard the camera runs and how to fix one that isn’t working. Take duty and routine alerts come to you first.' },
    { target: 'mv-week', title: 'This week', body: 'Six numbers from what the monitor measured — sleep, wakings, the longest stretch, crying, how fast alerts were answered and the room’s sound while asleep — against last week.' },
    { target: 'mv-sound', title: 'Sound level', body: 'The room in decibels, live and over the last hours — and a nudge if a sound machine runs louder than the 50 dB sleep guideline.' },
    { target: 'mv-timeline', title: 'The last 24 hours', body: 'Calm, awake, fussing and crying at a glance, with today’s totals and your quick logs.' },
    { target: 'mv-invite', title: 'Invite family', body: 'Add someone with an account in two taps, or share a link + passcode (with a QR code to scan) for anyone without one. The number is how many are watching right now; Who has access lists everyone, and a parent can remove anyone in one tap.' },
  ],
  calls: [
    { title: 'Calls', body: 'Video or voice-call the people in your nurseries — Grandma, the sitter, the other parent — or anyone else on Stream Studio. Calls go straight between devices, encrypted, and are never recorded.' },
    { target: 'calls-search', title: 'Call anyone', body: 'Search by name to call anyone on Stream Studio. Your family is marked “In Aria’s family”; anyone else shows as a Stream Studio member. Star someone to keep them one tap away at the top.' },
    { target: 'calls-ring', title: 'Ring this device', body: 'Turn this on so calls ring even when Stream Studio is closed (on iPhone, from the Home Screen app).' },
    { target: 'calls-family', title: 'Call someone', body: 'The phone button is a voice call, the camera button a video call. “Call everyone” rings up to three people at once.' },
    { target: 'calls-recents', title: 'Recent calls', body: 'Who called, how long you talked, and any you missed. Tap one to call back.' },
    { target: 'calls-privacy', title: 'Who can call you', body: 'Everyone on Stream Studio, or only the people in your nurseries. Someone outside your family can be declined and blocked right from their call — they can’t tell.' },
  ],
  camera: [
    { title: 'Make this the nursery camera', body: 'Frame the crib, let the checks turn green, then start. It works like a private FaceTime call: live to your family, never recorded.' },
    { target: 'cam-lens', title: 'Pick the lens', body: 'Back camera is the sharpest. Ultra wide fits the whole crib. Front lets your baby see you during a video call.' },
    { target: 'cam-checks', title: 'Automatic checks', body: 'Microphone, smart sound detection, light, power and network. Clap once to test the mic. Only checks that need attention are shown.' },
    { target: 'cam-scene', title: 'Smart vision (beta)', body: 'Optional: this phone also looks for posture (lying, sitting, standing), rolling over, what your baby holds, risky things within reach and soft toys near a sleeping baby. It all runs on this phone — frames never leave it. Add the baby’s birthday in the Tracker so it knows a young baby can only be lying down.' },
    { target: 'cam-start', title: 'Start monitoring', body: 'Prop it 1–2 m from the crib, plugged in. The screen dims itself after 90 s — keep this page open; everyone is alerted if it stops.' },
  ],
};

const doneKey = (id: TourId) => `ds-live-tour-${id}-done`;
export const tourSeen = (id: TourId): boolean => {
  try {
    return localStorage.getItem(doneKey(id)) === '1';
  } catch {
    return true;
  }
};
const markSeen = (id: TourId) => {
  try {
    localStorage.setItem(doneKey(id), '1');
  } catch { /* storage unavailable */ }
};

/* ------------------------------------------------------------ controller */

type Listener = (cmd: { tour?: TourId; help?: boolean; guide?: string }) => void;
let listener: Listener | null = null;
export const startTour = (tour: TourId) => listener?.({ tour });
export const openHelp = () => listener?.({ help: true });
/** Open Help straight on a how-to guide (e.g. 'setup'). */
export const openGuide = (guide: string) => listener?.({ help: true, guide });

/** Auto-start a tour once per device, after the screen has painted. */
export function useFirstVisitTour(id: TourId, ready = true): void {
  useEffect(() => {
    if (!ready || tourSeen(id)) return;
    const t = window.setTimeout(() => startTour(id), 900);
    return () => window.clearTimeout(t);
  }, [id, ready]);
}

export function GuideHost({ screenTour }: { screenTour: TourId | null }) {
  const [tour, setTour] = useState<TourId | null>(null);
  const [help, setHelp] = useState(false);
  const [guide, setGuide] = useState<string | null>(null);

  useEffect(() => {
    listener = (cmd) => {
      if (cmd.help) {
        setGuide(cmd.guide ?? null);
        setHelp(true);
      }
      if (cmd.tour) {
        setHelp(false);
        setTour(cmd.tour);
      }
    };
    return () => {
      listener = null;
    };
  }, []);

  return (
    <>
      {tour && <TourOverlay id={tour} onDone={() => { markSeen(tour); setTour(null); }} />}
      {help && <HelpPanel screenTour={screenTour} initialGuide={guide} onClose={() => setHelp(false)} />}
    </>
  );
}

/* --------------------------------------------------------------- tours */

function visibleTarget(sel?: string): HTMLElement | null {
  if (!sel) return null;
  const all = Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${sel}"]`));
  return all.find((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }) ?? null;
}

function TourOverlay({ id, onDone }: { id: TourId; onDone: () => void }) {
  // Keep only steps that are centered or whose target is on screen now.
  const steps = useMemo(() => TOURS[id].filter((s) => !s.target || visibleTarget(s.target)), [id]);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const [cardH, setCardH] = useState(190);
  const step = steps[i];

  const measure = useCallback(() => {
    const el = visibleTarget(step?.target);
    setRect(el ? el.getBoundingClientRect() : null);
    if (card.current?.offsetHeight) setCardH(card.current.offsetHeight);
  }, [step]);

  useLayoutEffect(() => {
    const el = visibleTarget(step?.target);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const t = window.setTimeout(measure, 320);
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [measure, step]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDone();
      if (e.key === 'ArrowRight') setI((n) => Math.min(steps.length - 1, n + 1));
      if (e.key === 'ArrowLeft') setI((n) => Math.max(0, n - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDone, steps.length]);

  useEffect(() => {
    if (!step) onDone();
  }, [step, onDone]);
  if (!step) return null;

  const pad = 8;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const cardW = Math.min(340, vw - 24);
  let cardStyle: React.CSSProperties;
  if (rect) {
    const below = rect.bottom + pad + 12;
    const above = rect.top - pad - 12 - cardH;
    const beside = rect.right + pad + 12;
    // Below what it points at, else above it, else beside it (a phone on its side); always whole on the screen.
    const fits = below + cardH < vh || above >= 12;
    const top = Math.max(12, Math.min(below + cardH < vh ? below : above, vh - cardH - 12));
    const left = !fits && beside + cardW + 12 <= vw ? beside : Math.min(Math.max(12, rect.left + rect.width / 2 - cardW / 2), vw - cardW - 12);
    cardStyle = { top, left, width: cardW };
  } else {
    cardStyle = { top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: cardW };
  }
  const last = i === steps.length - 1;

  return (
    <div className="tour-root" role="dialog" aria-modal="true" aria-label={`Tour: ${step.title}`}>
      {rect ? (
        <div className="tour-hole" style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }} />
      ) : (
        <div className="tour-scrim" />
      )}
      <div ref={card} className="tour-card fade-in" style={cardStyle}>
        <div className="tour-step mono">{i + 1} / {steps.length}</div>
        <h3 className="heading">{step.title}</h3>
        <p>{step.body}</p>
        <div className="tour-foot">
          <button className="linkish" onClick={onDone}>Skip tour</button>
          <span className="spacer" />
          {i > 0 && <Btn variant="ghost" size="sm" onClick={() => setI(i - 1)}>Back</Btn>}
          <Btn variant="solid" size="sm" onClick={() => (last ? onDone() : setI(i + 1))}>{last ? 'Done' : 'Next'}</Btn>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- guides */

interface GuideStep {
  title: string;
  body: string;
}

interface HowTo {
  id: string;
  title: string;
  icon: string;
  mins: number;
  intro: string;
  steps: GuideStep[];
  /** Deep links shown under the steps. */
  actions?: { label: string; hash: string }[];
  /** Screens where this guide is most useful (listed first there). */
  screens: TourId[];
}

export const GUIDES: HowTo[] = [
  {
    id: 'setup', title: 'Set up the baby monitor', icon: 'baby', mins: 3, screens: ['monitor', 'nursery'],
    intro: 'Two devices: a spare phone that stays in the nursery, and the phone you keep with you.',
    steps: [
      { title: 'Create a nursery', body: 'Baby monitor → New nursery. Add your baby’s name so alerts say “Aria is crying”.' },
      { title: 'Turn the spare phone into the camera', body: 'Sign in on it, open the nursery and tap Be the camera → Allow camera & microphone.' },
      { title: 'Frame the crib and let the checks go green', body: 'Pick the back camera, point it down at the crib from 1–2 m, clap once for the mic check. Keep it plugged in.' },
      { title: 'Start monitoring', body: 'Leave the page open — the screen dims itself. If the phone stops, everyone gets an alert.' },
      { title: 'Watch from your phone', body: 'Open the nursery → Watch → Tap to hear. Talk and video call right from there.' },
      { title: 'Turn on alerts', body: 'On the watch screen: Alerts on this device. iPhone: add Stream Studio to your Home Screen first (see “Get alerts on iPhone”).' },
    ],
    actions: [{ label: 'Open baby monitor', hash: '#/monitor' }],
  },
  {
    id: 'camera', title: 'Use a phone as the nursery camera', icon: 'video', mins: 2, screens: ['camera', 'nursery'],
    intro: 'Any phone, tablet or laptop with a camera works — an old phone is perfect.',
    steps: [
      { title: 'Use the real browser', body: 'Safari on iPhone, Chrome on Android. Links opened inside Instagram, Facebook or Gmail can’t use the camera — tap ⋯ → Open in browser.' },
      { title: 'Allow camera & microphone', body: 'If you tapped “Don’t allow”: iPhone → aA in the address bar → Website Settings → Allow both. Chrome → icon left of the address → Permissions.' },
      { title: 'Pick the lens', body: 'Back camera: sharpest. Ultra wide: the whole crib. Front: your baby sees you during video calls. Use the zoom slider where your phone supports it.' },
      { title: 'Placement', body: '1–2 m (3–6 ft) away, higher than the mattress, pointing down. Phone and cable at least 1 m out of the baby’s reach — never in the crib.' },
      { title: 'Leave it running', body: 'Don’t switch apps — phones pause cameras in the background. The screen goes dark after 90 s (tap to wake). Turn off Low Power Mode and Do Not Disturb.' },
      { title: 'Privacy & stopping', body: 'Privacy pauses the video but keeps listening and alerting. Stop ends monitoring — nothing was ever recorded.' },
    ],
  },
  {
    id: 'talk', title: 'Talk, listen & video call (like FaceTime)', icon: 'phone', mins: 1, screens: ['watch'],
    intro: 'Video goes device-to-device, encrypted, wherever the network allows. Nothing is recorded.',
    steps: [
      { title: 'Listen', body: 'Tap Listen (or “Tap to hear the nursery”). Browsers start muted until you tap.' },
      { title: 'Talk', body: 'Tap Talk to open your mic; tap again to stop. Or press and hold to talk only while holding, like a walkie-talkie.' },
      { title: 'Video call', body: 'Tap Video: your face fills the nursery phone’s screen, with the nursery in a small window. Tap End video to stop.' },
      { title: 'Soothe', body: 'Play shush, white noise, rain, ocean or a heartbeat on the nursery phone for 15–60 minutes.' },
      { title: 'No false alarms from you', body: 'Sound detection ignores the speaker while you talk, so your voice never sets off a cry alert.' },
    ],
  },
  {
    id: 'alerts', title: 'Understand sound alerts', icon: 'bell', mins: 2, screens: ['watch'],
    intro: 'The camera phone listens with an on-device AI sound model plus a cry analyser. Audio never leaves the phone.',
    steps: [
      { title: 'What it recognizes', body: 'Crying, fussing, coughing, smoke/CO alarms, bangs and crashes, babbling and laughing, voices, music/TV and dogs barking.' },
      { title: 'Colours', body: 'Red: act now (crying, alarm, camera offline). Amber: check in (fussing, coughing, a bang). Blue/green: good news (babbling, laughing).' },
      { title: 'Sounds', body: 'Each alert has its own sound — preview them under Alerts on this device. Smoke/CO alarms sound like a siren, take over the screen and are always on.' },
      { title: '“I’m on it”', body: 'Tells everyone you’re handling it and silences the repeating alert on every device.' },
      { title: 'Snooze & sensitivity', body: 'Snooze 5m quiets one kind of alert on this device. Parents can set sensitivity (Low / Medium / High) for the whole nursery.' },
      { title: 'Honest limits', body: 'It’s an attentive ear, not a medical device: it doesn’t monitor breathing, temperature or safe sleep.' },
    ],
  },
  {
    id: 'iphone-alerts', title: 'Get alerts on iPhone', icon: 'bell', mins: 1, screens: ['watch'],
    intro: 'Apple only allows web notifications for apps added to the Home Screen.',
    steps: [
      { title: 'Add to Home Screen', body: 'In Safari, tap Share (square with an arrow) → Add to Home Screen → Add.' },
      { title: 'Open it from the Home Screen', body: 'Tap the new Stream Studio icon and sign in there.' },
      { title: 'Turn alerts on', body: 'Open the nursery → Watch → Alerts on this device → Allow.' },
      { title: 'Test it', body: 'Tap “Send a test notification”. If nothing arrives, check Settings → Focus and Settings → Notifications → Stream Studio.' },
    ],
  },
  {
    id: 'android-alerts', title: 'Get alerts on Android & computers', icon: 'bell', mins: 1, screens: ['watch'],
    intro: 'Chrome, Edge and Firefox deliver alerts even when the page is closed.',
    steps: [
      { title: 'Turn alerts on', body: 'Watch → Alerts on this device → Allow notifications.' },
      { title: 'Choose what wakes you', body: 'Crying, alarms and an offline camera are on by default; add coughing, bangs or fussing if you like.' },
      { title: 'Test it', body: 'Tap “Send a test notification”. On Android, set Chrome’s battery usage to “Unrestricted” for the fastest alerts.' },
    ],
  },
  {
    id: 'family', title: 'Invite family & set roles', icon: 'users', mins: 1, screens: ['nursery', 'watch'],
    intro: 'Tap Invite — on the nursery page or the watch screen. People with an account are added by name; anyone else gets a link + passcode.',
    steps: [
      { title: 'Add someone with an account', body: 'Invite → Add by name. People from your other nurseries are listed first — tap one; or search their name. They start as a Viewer (watch, listen, alerts) — pick Caregiver or Parent if they need more, and how they appear (Grandma, Nanny…). Then “Let them know” sends them the link to sign in with.' },
      { title: 'Roles', body: 'Parent: everything, including people and settings. Caregiver: watch, talk, video call, soothe, run a camera, log. Viewer: watch, listen and get alerts.' },
      { title: 'No account? Share a link', body: 'Invite → Share a link → Create link (a passcode is already filled in). Send the link or let them scan the QR code, then tell them the passcode by phone or in a different app.' },
      { title: 'Make a guest a member', body: 'If someone who joined with the link has an account, Who has access says so — tap Make member and they watch with their own account, no passcode.' },
      { title: 'Removing someone', body: 'Invite → Who has access (or People & roles) → Remove — any open session is cut off immediately.' },
    ],
  },
  {
    id: 'tracker', title: 'Track feeds, diapers, sleep & growth', icon: 'bottle', mins: 2, screens: ['watch'],
    intro: 'Watch → Tracker. Everything you log shows on every family member’s phone at once — even logged offline.',
    steps: [
      { title: 'Log in one tap', body: 'Tap Bottle, Diaper, Breastfeed, Sleep… Timers (breastfeeding, sleep, pumping, tummy time) keep running on every phone, and anyone can stop them. Forgot? Use “Log a past one”.' },
      { title: 'Breastfeeding', body: 'Start on the side “Up next” suggests, tap the other side to switch — each side’s minutes are kept.' },
      { title: 'What’s next', body: 'Add the birthday (Edit) for age-based guidance: the nap sweet spot, the next feed and which side, and when a medicine is due again by the interval you entered.' },
      { title: 'Trends & growth', body: 'Trends compare this week with last; Growth places weight, length and head on the WHO charts. Download a CSV for the pediatrician.' },
      { title: 'Good to know', body: 'Checks for wet diapers, stool colour and fevers follow AAP guidance and say when to call your pediatrician — they’re not a diagnosis, and the tracker never calculates doses.' },
    ],
  },
  {
    id: 'share', title: 'Share with a guest link & passcode', icon: 'link', mins: 1, screens: ['watch', 'nursery'],
    intro: 'For grandparents, a sitter or a friend without an account. They need both the link and the passcode you choose.',
    steps: [
      { title: 'Create it', body: 'Tap Invite → Share a link → Create link. A memorable passcode is already filled in (“Another one” swaps it); guests can “Watch & listen” or “Also talk, soothe & answer alerts”, for 1, 7 or 30 days or until you turn it off.' },
      { title: 'Send it safely', body: 'Send the link (it never includes the passcode), or let them scan the QR code from your screen. Say the passcode out loud or send it in a different app — it’s shown once; we only keep a scrambled version of it.' },
      { title: 'Forgot the passcode?', body: 'Set a new passcode — the link stays the same and guests stay signed in (tick the box to sign them out too). +7 days keeps the link working longer.' },
      { title: 'Stay in control', body: 'You’re told when a guest joins. Who has access shows every guest with when they last watched — Remove ends their pass at once; New link or Turn off signs every guest out. Guests with an account can be made members.' },
      { title: 'If someone guesses', body: '5 wrong passcodes lock the link for 15 minutes and 20 turn it off — the parents get a notification either way.' },
    ],
  },
  {
    id: 'usage', title: 'See what’s free — and what uses our servers', icon: 'gauge', mins: 1, screens: ['watch', 'calls', 'nursery'],
    intro: 'Most of Stream Studio runs on your own devices and costs nobody anything. Each screen says which way it goes, and Usage adds up your month. You’re never charged.',
    steps: [
      { title: 'Read the pill', body: '“Home Wi-Fi · free” and “Direct · free”: straight between your devices. “Through our relay · encrypted”: your network blocks direct links, so an encrypted relay forwards it and it uses relay data. “Through our server”: the baby monitor’s picture passed along by our server — in memory only, never stored, not end-to-end encrypted.' },
      { title: 'Open Usage', body: 'Customize → Usage shows this month: what was free — and what went through our servers, with your relay data and 7-day copies against their fair-use allowance. It loads when you open it — come back for newer numbers.' },
      { title: 'Your nursery’s month', body: 'Parents: Nursery settings → Usage shows last night (“Last night: 10 h · all direct · free”) and the nursery’s month for everyone who watches it.' },
      { title: 'Stay free', body: 'Keep the camera phone on the same Wi-Fi as yours (Home Wi-Fi uses no internet at all), save recordings to Google Drive or this device instead of a 7-day copy, and choose Audio only when you just want to listen.' },
      { title: 'Fair use', body: 'Relay data: 10 GB a month for the calls you place and 10 GB for each nursery’s viewers — Direct and Home Wi-Fi never count. 7-day copies: 10 GB at a time. You’re told in the app at 80% and 100%; the baby monitor’s sound and alerts are never limited.' },
    ],
    actions: [{ label: 'Open Usage', hash: '#/settings?s=usage' }],
  },
  {
    id: 'fix-camera', title: 'Fix: the camera won’t start', icon: 'alert', mins: 1, screens: ['camera'],
    intro: 'Almost always permissions, an in-app browser, or another app holding the camera.',
    steps: [
      { title: 'Open in Safari or Chrome', body: 'Not inside Instagram, Facebook, Gmail or other apps.' },
      { title: 'Allow camera & microphone', body: 'See “Use a phone as the nursery camera” → step 2.' },
      { title: 'Close other camera apps', body: 'FaceTime, Zoom, WhatsApp calls or the Camera app block other apps from the camera.' },
      { title: 'Still stuck?', body: 'Fully close and reopen the browser. On iPhone also check Settings → Screen Time → Content & Privacy → Camera.' },
    ],
  },
  {
    id: 'fix-sound', title: 'Fix: no sound, or they can’t hear me', icon: 'volume', mins: 1, screens: ['watch', 'camera'],
    intro: 'Both phones need their volume up — browsers never change it for you.',
    steps: [
      { title: 'Can’t hear the nursery', body: 'Tap Listen, then turn your volume up. On a computer, check the tab isn’t muted.' },
      { title: 'They can’t hear you', body: 'Talk must say “Talking”. Turn the nursery phone’s volume up (it plays through its speaker).' },
      { title: 'Echo', body: 'Lower your volume or use headphones while you talk.' },
    ],
  },
  {
    id: 'fix-alerts', title: 'Fix: alerts aren’t arriving', icon: 'bell', mins: 1, screens: ['watch'],
    intro: 'Notifications need permission, the right app (iPhone), and a running camera.',
    steps: [
      { title: 'Turned on for this device?', body: 'Watch → Alerts on this device must be on. iPhone: only from the Home Screen app.' },
      { title: 'Send a test', body: 'If the test doesn’t arrive, check Focus / Do Not Disturb and your browser’s notification settings.' },
      { title: 'Is the camera running?', body: 'Alerts come from the nursery phone. If it stops, everyone gets “camera offline” within two minutes.' },
    ],
  },
];

/* ---------------------------------------------------------------- help */

interface HelpItem {
  q: string;
  a: string;
  tags?: string;
}

const HELP: { section: string; icon: string; items: HelpItem[] }[] = [
  {
    section: 'Getting started',
    icon: 'sparkles',
    items: [
      { q: 'Do viewers need an account?', a: 'No. Viewers open the link you sent and type a name — that’s it (a nursery share link also needs its passcode). Everything else in Stream Studio — hosting, the baby monitor, calls — needs your DreamStream account.', tags: 'sign in guest watch link' },
      { q: 'How do I create an account?', a: 'Stream Studio uses your DreamStream account — the same one as Comic Studio and Chat Studio. On the sign-in screen tap Create account, and enter your name, email, password, date of birth and the welcome code you were given. Then confirm your email if asked.', tags: 'sign up register' },
      { q: 'What is the welcome code?', a: 'While Stream Studio is in private beta, an account needs a welcome code once to use it. It’s case-sensitive and checked only on our server — it never ships in the app, and repeated wrong guesses are locked out for 15 minutes.', tags: 'invite code security' },
      { q: 'I already had a DreamStream account', a: 'Just sign in with it — it’s the same account as Comic Studio and Chat Studio. Accounts created before Stream Studio accounts launched are unlocked automatically; anyone else enters their welcome code once.' },
      ...(STREAM_HOST_ON
        ? [{
            q: `Stream Studio’s address: ${STREAM_HOSTNAME}`,
            a: `Stream Studio has its own address — ${STREAM_HOSTNAME} — and old dreamstreamstudio.ai/live links (viewer, guest and studio links included) bring you here. It has its own sign-in: tap “Continue with DreamStream” to bring yours over in one tap. If you added Stream Studio to your Home Screen before, add it again from this address, then turn “Alerts on this device” back on there.`,
            tags: 'address url domain moved subdomain home screen alerts sign in',
          }]
        : []),
      { q: 'Finding people', a: 'Tap Invite → Add by name. People from your other nurseries come first; or search by name. Only Stream Studio members appear, and only by name — emails are never shown.', tags: 'search users directory invite add' },
      { q: 'What happens if our internet goes down?', a: 'Phones on the same Wi-Fi as the camera keep the live picture, sound and alerts — they talk to each other directly (the picture shows “Home Wi-Fi”). Phones away from home, and notifications, come back when the internet does.', tags: 'offline wifi lan outage local network' },
      { q: 'Can someone watch the baby monitor without an account?', a: 'Yes — a parent taps Invite → Share a link → Create link, then sends the link (or shows the QR code) and tells them the passcode separately. Guests need both, parents see everyone who joins, and wrong guesses lock the link.', tags: 'guest share link passcode sitter grandparents qr code invite' },
    ],
  },
  {
    section: 'Going live',
    icon: 'broadcast',
    items: [
      { q: 'Start an instant meeting', a: 'Go live tab (or the Dashboard) → Instant meeting. The studio opens with the Invite sheet: share the link and up to 4 people join on camera with no account — they see and hear each other. Nothing is broadcast until you press “Go live with this meeting”. End meeting closes it for everyone.', tags: 'meeting call video conference invite' },
      { q: 'Go live in one tap', a: 'Go live tab (or the Dashboard) → Go live now. Allow camera and mic once; a ready check confirms camera, mic and room, then a 3-second countdown takes you live (Cancel stops it). Then tap Share watch link.', tags: 'quick start countdown' },
      { q: 'Start a stream', a: 'One tap: Go live now. To schedule one with an invite page, or change quality, access, viewer cap or recording first, open Advanced on the same page and press Create or Schedule.' },
      { q: 'Keep the private studio link secret', a: 'It contains the host key: anyone with it can control your stream. Share the viewer link instead.' },
      { q: 'Guests on air', a: 'Studio → Invite (or press I) → Share invite. Up to 4 guests join with cam, mic and screen share and hear each other; Grid / Spotlight / Sidebar mix them in. New link cuts off old ones.' },
      { q: 'A guest can’t connect', a: 'Most often a strict network (mobile data, office Wi-Fi) blocking direct video — the studio retries by itself, and switching to Wi-Fi usually fixes it. If the camera is blocked, allow it from the address bar (🔒) and tap Try again.', tags: 'guest connecting stuck linking camera blocked' },
      { q: 'Hotkeys', a: 'G go live (End stream is a button, never a key) · I invite · Space mic · V camera · R record · B be-right-back · 1–6 scenes · M metrics · / chat.' },
    ],
  },
  {
    section: 'Smooth streaming',
    icon: 'signal',
    items: [
      { q: 'Why did my stream lag or freeze?', a: 'Usually the upload couldn’t keep up, the tab went to the background, or the device was overloaded. Stream Studio now lowers the bitrate automatically, retries failed uploads, skips ahead instead of falling behind, and viewers’ players self-heal from gaps.', tags: 'lag buffering pause stutter' },
      { q: 'Phone tips', a: 'Keep Stream Studio in the foreground — phones pause the camera in the background. The screen stays awake while live. Use Wi-Fi when you can.' },
      { q: 'Recording makes streaming slower?', a: 'Recording runs a second encoder. On weaker devices that can strain things — the studio warns you and offers a one-tap stop. Auto-record is off by default.' },
      { q: 'How much delay do viewers have?', a: 'About 8–15 seconds by design — the buffer is what keeps playback smooth. Guests on air talk to you in real time.' },
      { q: 'Check health', a: 'Studio → Health tab (or press M) shows upload speed, auto-quality, queue and any skipped segments.' },
    ],
  },
  {
    section: 'Recording & saving',
    icon: 'record',
    items: [
      { q: 'Where do recordings go?', a: 'When a recording stops you choose: your Google Drive, a folder on your computer, Share (Photos/Files on phones), or Downloads. All of these are free and the file is yours to keep — nothing is kept on our servers unless you also choose a 7-day copy. Tick “Remember my choice” to skip the question next time.', tags: 'download save free drive device' },
      { q: 'Save to Google Drive without signing in to Google here', a: 'On a computer with Google Drive for desktop, pick your “My Drive” folder once — every recording then saves straight into it and Drive syncs it. On phones, choose Drive in the share menu. We never ask for your Google password or permissions.', tags: 'drive oauth' },
      { q: 'Time limits & alerts', a: 'Customize → Recording: set a stream or recording length limit. You’ll get alerts at 5 minutes, 1 minute and 10 seconds (with a one-tap +15 min for streams), then it stops and asks where to save.', tags: 'duration limit timer' },
      { q: 'I closed the tab before saving', a: 'Recordings are written to this device’s disk as they record. Reopen the studio (or the dashboard) and choose “Save it now”.', tags: 'recover lost' },
      { q: '7-day cloud copy', a: 'Off unless you choose it. In the save sheet, “Keep a 7-day copy” puts a copy on our servers so you can download it from the recap on any device; it’s deleted after 7 days. The sheet shows its size and how much of your 10 GB of 7-day copies is in use before anything uploads. It uses your upload and our storage, so Google Drive or this device (both free, and yours for good) come first. To copy every recording automatically, turn on “Also keep a 7-day cloud copy” in Customize → Recording.', tags: 'cloud copy server storage quota 10 GB link' },
    ],
  },
  {
    section: 'Baby monitor',
    icon: 'baby',
    items: [
      { q: 'Set it up', a: 'Baby monitor → create a nursery. On the phone in the nursery: sign in, open the nursery, tap “Be the camera”. On your phone/laptop: tap “Watch”.' },
      { q: 'Is anything recorded?', a: 'Never. Video and sound go directly between the camera phone and your devices, encrypted (WebRTC), whenever your networks allow it. Our server passes small connection messages and status numbers — and, only for a device the direct connection can’t reach (or for a moment while it starts), the picture and sound themselves, passed along in memory and never stored, but not end-to-end encrypted. Privacy pause stops that too. There is no record button.', tags: 'privacy security relay server' },
      { q: 'How does sound detection work?', a: 'The camera phone runs an AI sound model (Google’s YAMNet, on the phone itself) plus a pitch-and-rhythm cry analyser and a smoke/CO alarm pattern detector. It recognizes crying, fussing, coughing, alarms, bangs, babbling, laughing, voices, music/TV and dogs — the audio never leaves the phone. Parents can set sensitivity while watching.', tags: 'cry detection ai model cough alarm' },
      { q: 'Talk and video call like FaceTime', a: 'While watching: tap Talk to open your mic (or press and hold to talk while holding). Tap Video to show your face on the nursery phone. Echo cancellation keeps it clear both ways.', tags: 'two-way audio facetime call' },
      { q: 'Alerts when my phone is locked', a: 'Turn on “Alerts on this device” while watching. Android and computers work right away. iPhone: Share → Add to Home Screen, open it from the Home Screen, then turn alerts on.', tags: 'notifications push iphone' },
      { q: 'Camera offline alert', a: 'If the camera phone loses Wi-Fi, runs out of battery or the page is closed, everyone with alerts gets “camera offline”: about 20 seconds after the page closes, and within two minutes when the phone just goes silent.' },
      { q: 'Roles', a: 'Parent: everything incl. managing people. Caregiver: watch, talk, soothe, run a camera, log. Viewer: watch and get alerts. Each person can also have a name like Grandma or Nanny.' },
      { q: 'Soothing sounds', a: 'Soothe plays shush, white noise, rain, ocean or a heartbeat on the camera phone for 15–60 minutes. Sound detection ignores it.' },
      { q: 'Privacy pause', a: 'On the camera phone, Privacy pauses the video for everyone (for example while you change the baby) — sound monitoring and alerts keep running.' },
      { q: 'No video on my network', a: 'Some networks (often mobile data) block direct device-to-device video. The monitor then shows the picture through our server instead — smooth video (10–15 frames a second) with sound, or still pictures on older browsers — and keeps retrying the direct connection in the background. The same happens when the camera already sends directly to four people over the internet, and while a direct connection takes longer than a second to start, so the picture appears straight away. Through our server, video and sound are passed along in memory and never stored, but they are not end-to-end encrypted. Privacy pause stops it completely. Alerts are unaffected.', tags: 'relay server encrypted mobile data guest slow choppy sound' },
      { q: 'What can smart vision see?', a: 'With Smart vision on (camera setup → Make it smarter), the camera phone runs two Google MediaPipe models on its own video about once a second: whether your baby is lying, sitting or standing (and standing in the crib), rolling over, what they’re holding, risky things within reach (scissors, knives, cups, phones, remotes, plants, pets), soft toys near a sleeping baby, and which play area they’re in. Frames never leave the phone. It’s a beta: it can miss things, it can’t see blankets or pillows, and it does not watch breathing or sleep position. Adding the baby’s birthday in the Tracker helps — a baby too young to sit is always reported lying.', tags: 'posture rolling sitting standing objects toys safe sleep vision ai camera' },
      { q: 'Family video calls', a: 'Calls → tap the camera (video) or phone (voice) button next to anyone in your nurseries, or “Call everyone” for a group call of up to four. Calls ring wherever Stream Studio is open; turn on “Ring this device” to be rung with the app closed. During a call: mute, camera off, flip, add someone, or minimize to keep talking while you use the app. Device to device, encrypted, never recorded.', tags: 'facetime video call voice call family grandma group ring' },
      { q: 'Call someone who isn’t in my nursery', a: 'Calls → search their name to call anyone on Stream Studio (they need an account). The first time you call someone outside your nurseries, Calls checks it’s the right person — they’ll see your name. Their phone says “Stream Studio member · not in your family” and answers with the camera off unless they choose video. Star people to keep them in Favourites.', tags: 'search call anyone friend member stranger favourites star direct' },
      { q: 'Block someone or choose who can call me', a: 'When someone outside your family calls, tap “Decline & block” — their calls never reach you again, and they can’t tell. Calls → Who can call you: everyone on Stream Studio, or only people in your nurseries; unblock anyone from the Blocked list there.', tags: 'block unblock privacy who can call me family only spam' },
      { q: 'A call won’t connect', a: 'After a few seconds the call says “Still connecting…”, and if it can’t connect it tells you why: your network or theirs is blocking calls, or your two networks can’t reach each other directly. Switching one of you between Wi-Fi and mobile data usually fixes it — the call retries on its own when the network changes, or tap Try again (Audio only needs less of the connection). A call carries on through short network blips, and on iPhone it plays on the loudspeaker.', tags: 'call not connecting connecting stuck spinner no audio no video failed lag frozen speaker earpiece' },
      { q: 'Is it a medical device?', a: 'No. It watches and listens; it does not monitor breathing, temperature or safe sleep. Always follow safe-sleep guidance.' },
    ],
  },
  {
    section: 'Usage & what’s free',
    icon: 'gauge',
    items: [
      { q: 'What’s free, and what goes through your servers?', a: 'Free: anything straight between your devices — the baby monitor on Home Wi-Fi or Direct, calls and meetings that connect directly — and recordings saved to Google Drive or this device. Through our servers: a broadcast’s viewers (free for you), a 7-day copy, an encrypted relay when a network blocks direct links, and the baby monitor’s picture through our server (in memory only, never stored, not end-to-end encrypted). The pill on each screen says which way it’s going right now.', tags: 'cost free relay server turn direct home wifi usage data' },
      { q: 'Where do I see my usage?', a: 'Customize → Usage: this month, what was free — next to what went through our servers, with your relay data and 7-day copies against their allowance. Parents also see each nursery’s month — and last night — in Nursery settings → Usage. It loads when you open it; nothing is checked in the background.', tags: 'usage meter month allowance settings nursery last night' },
      { q: 'Fair use: the allowances', a: 'Relay data: 10 GB a month for the calls you place, and 10 GB a month for each nursery’s viewers — Direct and Home Wi-Fi never count. The baby monitor’s picture through our server (in memory only, never stored, not end-to-end encrypted): up to 16 hours a day per nursery. 7-day copies: 10 GB at a time (space frees up as copies expire). You’re told in the app at 80% and 100% — never by email. The baby monitor’s sound and alerts are never limited.', tags: 'fair use limit allowance relay data 10 GB cloud copy quota 80% 100%' },
      { q: 'Am I charged?', a: 'No. Stream Studio doesn’t charge for any of this. “What this costs DreamStream (est.)” in Usage and in a recap shows our own cost at list price, for transparency — an estimate, never a bill.', tags: 'price charge bill pay cost money dollars' },
      { q: 'Use less of our servers', a: 'Put the camera phone on the same Wi-Fi as your phone — Home Wi-Fi uses no internet at all and keeps working if it drops. Save recordings to Google Drive or this device instead of a 7-day copy. Just listening? Audio only sends no picture. Calls between phones on the same Wi-Fi go straight between them.', tags: 'save data tips frugal mobile data cellular' },
    ],
  },
  {
    section: 'Troubleshooting',
    icon: 'alert',
    items: [
      { q: 'Black video or “can’t decode”', a: 'Ask the host to stream from Chrome/Edge/Safari (MP4). iPhones can’t play WebM streams.' },
      { q: 'No sound', a: 'Browsers start muted — tap the speaker / “Tap to hear”.' },
      { q: 'Camera or mic blocked', a: 'Allow camera & microphone for this site in your browser’s site settings, then reload.' },
      { q: 'Contact support', a: `Email ${SUPPORT_EMAIL} with what you were doing and the device/browser.` },
    ],
  },
];

function HelpPanel({ screenTour, initialGuide, onClose }: { screenTour: TourId | null; initialGuide: string | null; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [guideId, setGuideId] = useState<string | null>(initialGuide);
  const needle = q.trim().toLowerCase();
  const guide = GUIDES.find((g) => g.id === guideId) ?? null;
  const guides = useMemo(() => {
    const matches = GUIDES.filter((g) => !needle || `${g.title} ${g.intro} ${g.steps.map((st) => `${st.title} ${st.body}`).join(' ')}`.toLowerCase().includes(needle));
    return screenTour ? [...matches.filter((g) => g.screens.includes(screenTour)), ...matches.filter((g) => !g.screens.includes(screenTour))] : matches;
  }, [needle, screenTour]);
  const results = HELP.map((s) => ({
    ...s,
    items: s.items.filter((it) => !needle || `${it.q} ${it.a} ${it.tags ?? ''} ${s.section}`.toLowerCase().includes(needle)),
  })).filter((s) => s.items.length > 0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="help-scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="help-panel" role="dialog" aria-modal="true" aria-label="Help">
        <div className="help-head">
          <Icon name="help" size={18} />
          <h2 className="heading">Help</h2>
          <span className="spacer" />
          <button className="iconbtn" onClick={onClose} aria-label="Close help"><Icon name="x" size={17} /></button>
        </div>
        <div className="search-box" style={{ margin: '0 16px 12px' }}>
          <Icon name="search" size={15} className="faint" />
          <input className="input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search help (e.g. Google Drive, lag, alerts)" aria-label="Search help" />
        </div>
        <div className="help-tours">
          {screenTour && <Btn variant="solid" size="sm" icon="compass" onClick={() => startTour(screenTour)}>Tour this screen</Btn>}
          <Btn variant="soft" size="sm" icon="sparkles" onClick={() => startTour('welcome')}>Welcome tour</Btn>
          <Btn variant="soft" size="sm" icon="baby" onClick={() => { onClose(); location.hash = '#/monitor'; window.setTimeout(() => startTour('monitor'), 700); }}>Baby monitor tour</Btn>
        </div>
        <div className="help-body">
          {guide ? (
            <GuideView guide={guide} onBack={() => setGuideId(null)} onAction={(hash) => { onClose(); location.hash = hash; }} />
          ) : (
            <>
          {guides.length > 0 && (
            <section className="help-sect">
              <h3><Icon name="book" size={15} />How-to guides</h3>
              <div className="guide-grid">
                {guides.slice(0, needle ? 10 : 6).map((g) => (
                  <button key={g.id} className={cx('guide-card', screenTour && g.screens.includes(screenTour) && 'rel')} onClick={() => setGuideId(g.id)}>
                    <Icon name={g.icon} size={16} />
                    <span><b>{g.title}</b><small>{g.steps.length} steps · {g.mins} min</small></span>
                  </button>
                ))}
              </div>
              {!needle && GUIDES.length > 6 && (
                <div className="guide-more">
                  {GUIDES.slice(6).filter((g) => !guides.slice(0, 6).includes(g)).map((g) => <button key={g.id} className="linkish" onClick={() => setGuideId(g.id)}>{g.title}</button>)}
                </div>
              )}
            </section>
          )}
          {results.length === 0 && guides.length === 0 && <div className="faint" style={{ padding: 16 }}>No answers for “{q}”. Try other words, or email {SUPPORT_EMAIL}.</div>}
          {results.map((s) => (
            <section key={s.section} className="help-sect">
              <h3><Icon name={s.icon} size={15} />{s.section}</h3>
              {s.items.map((it) => {
                const k = `${s.section}:${it.q}`;
                const isOpen = open === k || !!needle;
                return (
                  <div key={k} className={cx('help-item', isOpen && 'open')}>
                    <button className="help-q" onClick={() => setOpen(open === k ? null : k)} aria-expanded={isOpen}>
                      <span>{it.q}</span>
                      <Icon name="chevronDown" size={15} />
                    </button>
                    {isOpen && <p className="help-a">{it.a}</p>}
                  </div>
                );
              })}
            </section>
          ))}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

function GuideView({ guide, onBack, onAction }: { guide: HowTo; onBack: () => void; onAction: (hash: string) => void }) {
  return (
    <div className="guide-view fade-in">
      <button className="back-link" onClick={onBack}><Icon name="arrowLeft" size={15} />All help</button>
      <div className="guide-title">
        <span className="guide-ic"><Icon name={guide.icon} size={18} /></span>
        <div>
          <h3 className="heading">{guide.title}</h3>
          <small className="faint">{guide.steps.length} steps · about {guide.mins} min</small>
        </div>
      </div>
      <p className="guide-intro">{guide.intro}</p>
      <ol className="guide-steps">
        {guide.steps.map((st, i) => (
          <li key={st.title}>
            <span className="guide-num">{i + 1}</span>
            <div><b>{st.title}</b><p>{st.body}</p></div>
          </li>
        ))}
      </ol>
      {guide.actions && (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
          {guide.actions.map((a) => <Btn key={a.hash} variant="solid" size="sm" icon="arrowRight" onClick={() => onAction(a.hash)}>{a.label}</Btn>)}
        </div>
      )}
    </div>
  );
}

/** The "?" button used in top bars of full-screen surfaces. */
export function HelpButton({ className }: { className?: string }) {
  return (
    <button className={cx('iconbtn help-btn', className)} onClick={openHelp} aria-label="Help & tours" title="Help & tours" data-tour="help">
      <Icon name="help" size={18} />
    </button>
  );
}
