// Baby Monitor — WATCH mode (a parent's phone / laptop).
//
// Live P2P picture + sound (never recorded) with FaceTime-style controls:
// listen, talk (tap or hold), video call, soothe. The camera phone's
// on-device sound detection drives alerts you can see (colour-coded banners,
// a glowing stage, a full-screen alarm takeover) and hear (distinct sounds
// per category, spoken alerts, vibration) with an "I'm on it" hand-off
// across the family, plus a live "what's happening" card, a 24 h timeline
// and a filterable activity log.
import React, { useSyncExternalStore, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCues, ALERT_META, alertInfo, type AlertCat, type CuePrefs } from '../monitor/alerts';
import { CLOSE_TEXT, getDevice, openMonitorSocket, stepUp, type MonSocketStatus, type MonitorSocket } from '../monitor/client';
import { openInvite, registerShareChannel, ShareChannel, shareSummary } from '../monitor/invite';
import { useGuestPass } from './monitor/useGuestPass';
import { focusLayout } from '../monitor/viewFocus';
import { STATE_INFO, ROLE_INFO, type CamPresence, type CamStatus, type Duty, type FairState, type Incident, type MinuteRow, type MonLog, type MonRole, type MonServerMsg, type MonSettings, type ShareInfo, type SleepStatus, type TimelineBucket, type ViewerPresence, type BabyState, type Zone } from '../monitor/protocol';
import { MonQuery } from '../monitor/query';
import { currentSubscription, localNotify, needsHomeScreen, pushSupported, subscribe } from '../monitor/push';
import { directAlert, FirstArrival, ViewerLink, type DirectMsg, type LinkState, type NetPath, type Quality } from '../monitor/rtc';
import { deviceKeys, E2ePeers, keysGate, KEYS_GATE_MS, keyStore, NurseryKeys } from '../monitor/keys';
import { RelayOpener } from '../monitor/relayCrypto';
import { initialFallback, RENDER_WAIT_MS, stepFallback, type FallbackInput } from '../monitor/linkFallback';
import { pageShown, ViewGate } from '../monitor/viewGate';
import { RelayMeter } from '../monitor/videoBudget';
import { probeDecoders, RelayDecoder, soundControls } from '../monitor/relay';
import type { RelayCodec } from '../monitor/relayWire';
import { SOUND_INFO, SOUND_CATS, soundHeadline, type SoundCat } from '../monitor/soundClasses';
import { SOOTHE_OPTIONS, type SootheKind } from '../monitor/soothe';
import { markSetup } from '../monitor/setupProgress';
import type { Nav } from '../nav';
import { Icon } from '../ui/icons';
import { Btn, Meter, Pill, Segmented, Toggle, cx, useMediaQuery, type PushToast } from '../ui/primitives';
import { ScreenWakeLock, type WakeState } from '../wakeLock';
import { BedsideView } from './monitor/BedsideView';
import { AlertsCard } from './monitor/AlertsCard';
import { MoodGlyph, type Mood } from './monitor/MoodGlyph';
import { TrackerPanel } from './tracker/TrackerPanel';
import { stopTimer } from './tracker/TimerCard';
import { TrackerSync } from '../monitor/trackerSync';
import type { TrackKind } from '../monitor/trackTypes';
import { FOCUS_KEY, MonitorGate } from './MonitorHome';
import { clearGuest, type GuestPass } from '../monitor/guest';
import { PeopleCard, type RotatedLink } from './monitor/PeopleCard';
import { HelpButton, useFirstVisitTour } from '../components/Guide';
import { NurserySettings } from './monitor/NurserySettings';
import { SafetyCard } from './monitor/SafetyCard';
import { WeekCard } from './monitor/WeekCard';
import { ReportSheet, SleepCard } from './monitor/SleepCard';
import { SoundLevelCard } from './monitor/SoundLevelCard';
import { ZoneEditor } from './monitor/ZoneEditor';
import { PATH_PILL } from '../costCopy';
import { createViewerMeter, pathTip, viewerPath, type ViewerMeter } from '../usage/monitorUsage';
import { streamPathOf } from '../usage/sessionMeter';
import { checkNurseryAllowance } from '../usage/usageClient';
import '../styles/monitor.css';

const BUCKET_MS = 5 * 60_000;
const SOUND_SET = new Set<string>(SOUND_CATS);
const CARE = new Set(['feed', 'diaper', 'sleep', 'wake', 'note']);
const ROOM_KINDS = new Set([
  'offline', 'online', 'battery', 'camera', 'privacy', 'call', 'people', 'soothe', 'motion', 'moved', 'paused', 'dark', 'lights_on', 'lights_off',
  'visit_start', 'visit_end', 'very_loud', 'loud_db', 'machine', 'noise', 'duty', 'resolved', 'escalated',
]);
const BABY_KINDS = new Set(['cry', 'fuss', 'cough', 'sneeze', 'snore', 'hiccup', 'babble', 'laugh', 'cry_end', 'fuss_end', 'asleep', 'woke', 'resettled', 'sleep_report', 'zone', 'crib_out']);
/** Log kinds that raise an in-app alert (besides the sound categories). */
const ROOM_ALERTS = new Set<string>(Object.keys(ALERT_META));
const DEFAULT_PUSH: Record<string, boolean> = {
  cry: true, alarm: true, zone: true, glass: true, crash: true, cough: true, noise: true, camera: true, cat: true,
  offline: true, battery: true, report: true, insight: true, fuss: false, loud: false, guest: true,
};

const fmtTime = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const readFlag = (k: string) => {
  try {
    return localStorage.getItem(k) === '1';
  } catch {
    return false;
  }
};
const writeFlag = (k: string, on: boolean) => {
  try {
    if (on) localStorage.setItem(k, '1');
    else localStorage.removeItem(k);
  } catch { /* storage unavailable */ }
};
const fmtAgo = (ms: number) => {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${m % 60} min`;
};
const fmtDur = (secs: number) => (secs >= 60 ? `${Math.round(secs / 60)} min` : `${secs}s`);
const dayLabel = (t: number) => {
  const d = new Date(t);
  const today = new Date();
  const y = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
};

const LOG_META: Record<string, { icon: string; tone: string }> = {
  cry_end: { icon: 'check', tone: 'green' }, fuss_end: { icon: 'check', tone: 'green' }, noise: { icon: 'volume', tone: 'amber' },
  zone: { icon: 'target', tone: 'red' }, crib_out: { icon: 'target', tone: 'red' }, moved: { icon: 'video', tone: 'amber' }, paused: { icon: 'videoOff', tone: 'amber' }, dark: { icon: 'eyeOff', tone: 'amber' },
  lights_on: { icon: 'sun', tone: 'neutral' }, lights_off: { icon: 'moon', tone: 'neutral' }, visit_start: { icon: 'users', tone: 'violet' }, visit_end: { icon: 'users', tone: 'neutral' },
  very_loud: { icon: 'volume', tone: 'amber' }, loud_db: { icon: 'volume', tone: 'amber' }, machine: { icon: 'gauge', tone: 'amber' },
  asleep: { icon: 'moon', tone: 'blue' }, woke: { icon: 'sun', tone: 'blue' }, resettled: { icon: 'moon', tone: 'blue' }, sleep_report: { icon: 'moon', tone: 'violet' },
  duty: { icon: 'heart', tone: 'accent' }, resolved: { icon: 'check', tone: 'green' }, escalated: { icon: 'bell', tone: 'red' },
  motion: { icon: 'activity', tone: 'neutral' }, offline: { icon: 'wifi', tone: 'red' }, online: { icon: 'wifi', tone: 'green' },
  battery: { icon: 'battery', tone: 'amber' }, privacy: { icon: 'eyeOff', tone: 'neutral' }, call: { icon: 'phone', tone: 'violet' },
  feed: { icon: 'bottle', tone: 'blue' }, diaper: { icon: 'sparkles', tone: 'blue' }, sleep: { icon: 'moon', tone: 'blue' },
  wake: { icon: 'sun', tone: 'blue' }, note: { icon: 'edit', tone: 'blue' }, ack: { icon: 'heart', tone: 'accent' },
  soothe: { icon: 'music', tone: 'violet' }, camera: { icon: 'video', tone: 'neutral' }, people: { icon: 'users', tone: 'neutral' },
};
const logMeta = (kind: string) => (SOUND_SET.has(kind) ? { icon: SOUND_INFO[kind as SoundCat].icon, tone: SOUND_INFO[kind as SoundCat].tone } : LOG_META[kind] ?? { icon: 'info', tone: 'neutral' });

const pushKey = (nid: string) => `ds-monitor-push-${nid}`;
/** This tab, so two tabs on one device are two viewers to the camera. */
const TAB_ID = Math.random().toString(36).slice(2, 8);
/** In-app cue settings, most important first. */
const camKey = (nid: string) => `ds-monitor-cam-${nid}`;
/**
 * A camera that seals and a device without the key yet: the direct call waits this long for the
 * key, then is set up without it (`nk`, which the camera takes) — never no picture — and is sealed
 * again from the next call once the key is here.
 */
const KEY_WAIT_MS = 6000;
/** Said on the direct pill when its call was set up without the family's key. */
const DIRECT_UNSEALED = 'This connection was set up without your family’s key (this device didn’t have it yet, or the camera couldn’t use it). The picture is still encrypted between the two phones; it uses the key again from the next reconnect.';

interface ActiveAlert {
  key: string;
  cat: AlertCat;
  title: string;
  at: number;
  entryId: string | null;
  acked: string | null;
  ended: number | null;
  secs?: number;
  /** The camera it came from, and its zone — a repeat is only folded in quietly when both match. */
  dev?: string | null;
  zone?: string | null;
}

type LogFilter = 'all' | 'baby' | 'alerts' | 'care' | 'room';
/** monitor: the picture and what needs you · all: every card · bedside: the nightstand view. */
type ViewMode = 'monitor' | 'track' | 'all' | 'bedside';
const VIEW_KEY = 'ds-monitor-view';
/** Log lines worth showing on the nightstand ("Cried 3 min · 2:14"). */
const BEDSIDE_KINDS = new Set(['cry', 'cry_end', 'fuss', 'fuss_end', 'cough', 'asleep', 'woke', 'resettled', 'zone', 'crib_out', 'alarm', 'glass', 'crash', 'very_loud', 'feed', 'diaper', 'sleep', 'wake', 'note', 'ack', 'resolved']);
const canPip = () =>
  typeof document !== 'undefined' &&
  ((document as Document & { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled === true ||
    typeof (HTMLVideoElement.prototype as unknown as { webkitSetPresentationMode?: unknown }).webkitSetPresentationMode === 'function');

export function MonitorViewer({ id, nav, push }: { id: string; nav: Nav; push: PushToast }) {
  // Guests (share link + passcode) watch without an account — unless this
  // account is a member, whose own access wins over a pass left on the device.
  const [guest, setGuest] = useGuestPass(id);
  if (guest) {
    return (
      <ViewerInner
        id={id}
        nav={nav}
        push={push}
        guest={guest}
        onLeave={() => { clearGuest(id); setGuest(null); nav.monitor(); }}
        onPromoted={() => {
          clearGuest(id);
          setGuest(null);
          push(`You’re now a member of ${guest.nursery.name} — watching with your account`, { icon: 'heart', duration: 5000 });
        }}
      />
    );
  }
  return (
    <MonitorGate>
      <ViewerInner id={id} nav={nav} push={push} />
    </MonitorGate>
  );
}

function ViewerInner({ id, nav, push, guest, onLeave, onPromoted }: { id: string; nav: Nav; push: PushToast; guest?: GuestPass | null; onLeave?: () => void; onPromoted?: () => void }) {
  const sockRef = useRef<MonitorSocket | null>(null);
  const linkRef = useRef<ViewerLink | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const selfRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const relayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const relayMeterRef = useRef(new RelayMeter());
  const relayDecRef = useRef<RelayDecoder | null>(null);
  /** What this browser decodes for the relay (null until probed; [] = JPEG only). */
  const relayCodecsRef = useRef<RelayCodec[] | null>(null);
  /** The relay picture (canvas capture) + its sound, for the <video> element. */
  const relayStreamRef = useRef<MediaStream | null>(null);
  /** The direct call's stream (shown once the call is connected). */
  const p2pStreamRef = useRef<MediaStream | null>(null);
  const fallbackRef = useRef(initialFallback());
  const camSidRef = useRef<string | null>(null);
  /**
   * Sound only while nobody looks (feature doc §7 C5; viewGate.ts): whether this screen is shown
   * (picture-in-picture counts), told to the room and the camera on change. `capsRef`: what the
   * room takes; `nearRef`: cameras on this device's network (their direct picture comes first);
   * `shownAtRef`: when the screen was last shown (a status from before then isn't "offline" yet).
   */
  const gateRef = useRef(new ViewGate(typeof document === 'undefined' || pageShown(document)));
  const capsRef = useRef<string[]>([]);
  const nearRef = useRef<string[]>([]);
  const shownAtRef = useRef(Date.now());
  const camDevRef = useRef<string | null>(null);
  /** The camera was told we're talking / on video (re-asserted after the room reconnects). */
  const toldRef = useRef({ talk: false, video: false });
  const wakeRef = useRef(new ScreenWakeLock());
  const cuesRef = useRef(new AlertCues());
  const retryRef = useRef<number | undefined>(undefined);
  /** The instant (relay) picture's timer: the direct one gets a head start. */
  const instantRef = useRef<number | undefined>(undefined);
  /** The camera turned our direct picture away (its slots are full). */
  const fullRef = useRef(false);
  const vapidRef = useRef<string | null>(null);
  const micMeterRef = useRef<{ ctx: AudioContext; timer: number } | null>(null);
  /** Minutes per path + relay bytes → `{t:'use'}` and this device's ledger (usage/monitorUsage.ts). */
  const usageRef = useRef<ViewerMeter | null>(null);
  const pressRef = useRef<number | null>(null);
  /**
   * End to end (ADR 0006 D6.3): this device's keys for the nursery, the cameras that seal
   * (remembered: sticky), and the relay opener. A camera that seals is only taken sealed.
   */
  const keysRef = useRef<NurseryKeys | null>(null);
  const keysReadyRef = useRef<Promise<NurseryKeys | null>>(Promise.resolve(null));
  /** The same, for signaling: it never waits on a hung storage for more than a moment. */
  const keysGateRef = useRef<Promise<NurseryKeys | null>>(Promise.resolve(null));
  const e2ePeers = useMemo(() => new E2ePeers(id), [id]);
  const openerRef = useRef<RelayOpener | null>(null);
  /** The device key id of the camera we watch, when it seals. */
  const camKeyRef = useRef<string | null>(null);
  const camsRef = useRef<CamPresence[]>([]);
  /** Alerts on first arrival: the camera's data channel or the room's log line, whichever is first (eid). */
  const arrivalRef = useRef(new FirstArrival());
  /** The nursery key changed: the direct call may go now, and the relay pill re-reads it. */
  const [keyTick, setKeyTick] = useState(0);
  const keyWaitRef = useRef<{ sid: string; since: number } | null>(null);
  /** This device's keys finished loading (or there are none to load). */
  const keysSettledRef = useRef(false);

  const [reconnectKey, setReconnectKey] = useState(0);
  const [sock, setSock] = useState<MonSocketStatus>('connecting');
  /** Why the room connection is waiting (the second sign-in step), while it reconnects. */
  const [sockNote, setSockNote] = useState<string | null>(null);
  /** Parents: the share link changed after a guest was removed (shown once, with the new passcode). */
  const [rotated, setRotated] = useState<RotatedLink | null>(null);
  const [closedMsg, setClosedMsg] = useState<string | null>(null);
  const [share, setShare] = useState<ShareInfo | null>(null);
  const [me, setMe] = useState<{ sid: string; uid: string; role: MonRole; name: string; label: string | null } | null>(null);
  const [nursery, setNursery] = useState<{ name: string; baby: string | null }>({ name: 'Nursery', baby: null });
  const [cams, setCams] = useState<CamPresence[]>([]);
  const [viewers, setViewers] = useState<ViewerPresence[]>([]);
  const [status, setStatus] = useState<Record<string, { st: CamStatus; at: number; since: number }>>({});
  const statusRef = useRef<Record<string, { st: CamStatus; at: number; since: number }>>({});
  const [levels, setLevels] = useState<Record<string, number[]>>({});
  const [log, setLog] = useState<MonLog[]>([]);
  const [tl, setTl] = useState<TimelineBucket[]>([]);
  const [settings, setSettings] = useState<MonSettings>({ sensitivity: 'medium', cryRepeatMin: 3 });
  const [camSid, setCamSid] = useState<string | null>(null);
  const [linkState, setLinkState] = useState<LinkState>('idle');
  const [netPath, setNetPath] = useState<NetPath | null>(null);
  const [relayOn, setRelayOn] = useState(false);
  /** The relay is only bridging while the direct picture connects (the "instant picture"). */
  const [relayEarly, setRelayEarly] = useState(false);
  /** The camera's direct slots were full, so this viewer watches the relay. */
  const [relayFull, setRelayFull] = useState(false);
  /** The relay picture as it really is: frames a second, stopped, or not started — and video or still pictures, with sound or not. */
  // `blocked`: relay sound is arriving but the phone hasn't started it (it needs a tap).
  const [relayView, setRelayView] = useState<{ has: boolean; fps: number; stale: boolean; jpeg?: boolean; sound?: boolean; blocked?: boolean }>({ has: false, fps: 0, stale: false });
  /** The <video> element plays the relay's stream (canvas capture + sound): PiP and Listen work on it. */
  const [relaySrc, setRelaySrc] = useState<{ video: boolean; sound: boolean } | null>(null);
  const [hasVideo, setHasVideo] = useState(false);
  const [muted, setMuted] = useState(true);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const [night, setNight] = useState(false);
  const [quality, setQuality] = useState<Quality>('hd');
  const [talk, setTalk] = useState<'off' | 'starting' | 'on'>('off');
  const [micLevel, setMicLevel] = useState(0);
  const [call, setCall] = useState<{ stream: MediaStream; facing: 'user' | 'environment' } | null>(null);
  const [sootheOpen, setSootheOpen] = useState(false);
  const [sootheKind, setSootheKind] = useState<SootheKind>('shush');
  const [sootheMin, setSootheMin] = useState(30);
  const [alerts, setAlerts] = useState<ActiveAlert[]>([]);
  const [cues, setCues] = useState<CuePrefs>(() => cuesRef.current.prefs);
  const [pushOn, setPushOn] = useState(false);
  const [pushPrefs, setPushPrefs] = useState<Record<string, boolean>>(DEFAULT_PUSH);
  const [keepAwake, setKeepAwake] = useState(false);
  const [wake, setWake] = useState<WakeState>('none');
  const [view, setViewState] = useState<ViewMode>(() => {
    try {
      const v = localStorage.getItem(VIEW_KEY);
      if (v === 'monitor' || v === 'all' || v === 'track') return v;
    } catch { /* storage unavailable */ }
    return typeof window !== 'undefined' && window.matchMedia?.('(min-width: 980px)').matches ? 'all' : 'monitor';
  });
  const [pip, setPip] = useState(false);
  const tracker = useMemo(() => new TrackerSync(id), [id]);
  const trackSnap = useSyncExternalStore(tracker.subscribe, tracker.snapshot);
  /** Open a tracker sheet from elsewhere (the Monitor view's quick log). */
  const [trackOpen, setTrackOpen] = useState<{ kind: TrackKind; n: number } | null>(null);
  const [logFilter, setLogFilter] = useState<LogFilter>('all');
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [duty, setDuty] = useState<Duty | null>(null);
  const [sleep, setSleep] = useState<SleepStatus | null>(null);
  const [liveMinutes, setLiveMinutes] = useState<MinuteRow[]>([]);
  const [query, setQuery] = useState<MonQuery | null>(null);
  const queryRef = useRef<MonQuery | null>(null);
  const [report, setReport] = useState<{ session?: string } | null>(null);
  const [zoneEdit, setZoneEdit] = useState(false);
  const [stalled, setStalled] = useState(false);
  /** The nursery's relay data this month: at 'out', a picture that needs a relay is sound only. */
  const [fair, setFair] = useState<FairState | null>(null);
  const fairOutRef = useRef(false);
  fairOutRef.current = fair?.level === 'out';
  // Two-way audio etiquette: walkie-talkie by default, silent alerts near the nursery.
  const [hearWhileTalking, setHearWhileTalking] = useState(() => readFlag('ds-monitor-hear-while-talking'));
  const [silentHere, setSilentHere] = useState(() => readFlag(`ds-monitor-silent-${id}`));
  const [near, setNear] = useState(false);
  const loudToldRef = useRef(false);
  const lastFrameRef = useRef(Date.now());
  const [, setClock] = useState(0);
  const wide = useMediaQuery('(min-width: 980px)');

  // The Invite sheet borrows this screen's socket for the share link and who's watching.
  const shareCh = useMemo(
    () =>
      new ShareChannel(
        (msg) => sockRef.current?.send(msg),
        guest
          ? () => {
              sockRef.current?.send({ t: 'bye' });
              onLeave?.();
            }
          : undefined,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id],
  );
  useEffect(() => registerShareChannel(id, shareCh), [id, shareCh]);

  const canAct = me?.role === 'parent' || me?.role === 'caregiver';
  useFirstVisitTour('watch', sock === 'connected');
  // The room may lose the camera (its internet dropped) while our call with it
  // still runs over the home Wi-Fi — keep showing it until the call ends.
  const lastCamRef = useRef<CamPresence | null>(null);
  const roomCam = cams.find((c) => c.sid === camSid) ?? null;
  if (roomCam) lastCamRef.current = roomCam;
  const cam = roomCam ?? (linkState === 'connected' ? lastCamRef.current : null);
  const camStatus = cam ? status[cam.dev] : undefined;
  camsRef.current = cams;
  // The camera seals when the room says so — or it did before on this device (sticky).
  camKeyRef.current = cam ? e2ePeers.devIdOf(cam.dev, cam.devId) : null;
  /** The camera is up and not paused: a relay picture that stops now is stuck, not resting. */
  const camLiveRef = useRef(false);
  camLiveRef.current = !!camStatus && Date.now() - camStatus.at < 30_000 && !camStatus.st.paused;
  camSidRef.current = camSid;
  const qualityRef = useRef(quality);
  qualityRef.current = quality;

  /**
   * The P2P → relay fallback (monitor/linkFallback.ts) and its effects.
   * Uses refs and state setters only, so any render's copy is safe to call.
   */
  const runFallback = (input: FallbackInput) => {
    const { s, fx } = stepFallback(fallbackRef.current, input);
    fallbackRef.current = s;
    setRelayOn(s.relay);
    setRelayEarly(s.early);
    // "Camera full" holds through background retries until a direct picture gets
    // through (not merely 'connected': a full camera connects, then turns us away).
    if (input.t === 'link' && input.state === 'failed' && linkRef.current?.full) fullRef.current = true;
    else if (!s.relay) fullRef.current = false;
    setRelayFull(s.relay && !s.early && fullRef.current);
    for (const e of fx) {
      if (e.t === 'relay_on') sendRelay(e.dev, e.instant);
      else if (e.t === 'relay_off') sockRef.current?.send({ t: 'relay', on: false });
      else if (e.t === 'retry_clear') window.clearTimeout(retryRef.current);
      else if (e.t === 'instant_clear') window.clearTimeout(instantRef.current);
      else if (e.t === 'instant_in') {
        window.clearTimeout(instantRef.current);
        instantRef.current = window.setTimeout(() => runFallback({ t: 'instant_due' }), e.ms);
      } else if (e.t === 'retry_in') {
        window.clearTimeout(retryRef.current);
        retryRef.current = window.setTimeout(() => runFallback({ t: 'retry' }), e.ms);
      } else if (e.t === 'connect') {
        const sid = camSidRef.current;
        if (sid) void linkRef.current?.connect(sid);
      }
    }
    if (!s.relay) clearRelayPicture();
    syncVideo();
  };

  /** Subscribe to a camera's relay, saying what this browser decodes (the room routes by it). */
  const sendRelay = (dev: string, instant: boolean) => {
    sockRef.current?.send({ t: 'relay', on: true, dev, codecs: relayCodecsRef.current ?? [], ...(instant ? { instant: true } : {}) });
  };

  /** Forget the relay picture (a different camera, or the direct picture is back). */
  const clearRelayPicture = () => {
    relayMeterRef.current.reset();
    relayDecRef.current?.reset();
    openerRef.current?.reset();
    const c = relayCanvasRef.current;
    if (c) c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
    setRelayView((v) => (v.has || v.fps || v.stale ? { has: false, fps: 0, stale: false } : v));
  };

  /**
   * What the <video> element plays: the direct call once it's connected (or
   * when there's no relay picture), otherwise the relay's stream — so
   * picture-in-picture, the Listen button and the bedside view work on either.
   * (While the direct picture loads, the relay canvas stays on top of it.)
   */
  const syncVideo = () => {
    const v = videoRef.current;
    // Only once the relay has drawn something: a frozen direct frame beats a blank one.
    const relayStream = fallbackRef.current.relay && relayMeterRef.current.last != null ? relayStreamRef.current : null;
    const p2p = p2pStreamRef.current;
    const useRelay = !!relayStream && (!p2p || linkRef.current?.state !== 'connected');
    const want = useRelay ? relayStream : p2p;
    if (v && v.srcObject !== want) {
      v.srcObject = want;
      if (want) void v.play().catch(() => undefined);
    }
    const next = useRelay && relayStream ? { video: relayStream.getVideoTracks().length > 0, sound: relayStream.getAudioTracks().length > 0 } : null;
    setRelaySrc((cur) => (cur?.video === next?.video && cur?.sound === next?.sound ? cur : next));
  };
  const baby = nursery.baby || 'Baby';

  /* ------------------------------------------------------------ socket */
  useEffect(() => {
    setClosedMsg(null);
    const link = new ViewerLink((to, d) => sockRef.current?.send({ t: 'rtc', to, d }), [], `${getDevice().id}.${TAB_ID}`);
    link.quality = qualityRef.current;
    link.setShown(gateRef.current.isShown);
    link.onState = (s) => {
      setLinkState(s);
      runFallback({ t: 'link', state: s });
    };
    link.onPath = setNetPath;
    const usage = createViewerMeter(id, (m) => sockRef.current?.send(m));
    usageRef.current = usage;
    link.onStats = (r, pc) => usage.meter.observe(r, pc);
    // Relay credentials last a few hours: the room is asked for fresh ones before they lapse.
    link.onIceStale = () => sockRef.current?.send({ t: 'ice' });
    link.onDirect = (dm) => onDirectRef.current(dm);
    link.onStream = (s) => {
      p2pStreamRef.current = s;
      syncVideo();
      setHasVideo(!!s && s.getVideoTracks().length > 0);
    };
    // Sealed signaling with a camera that seals, once this device holds the nursery key.
    link.camKey = () => camKeyRef.current;
    linkRef.current = link;
    let alive = true;
    keysSettledRef.current = false;
    const keysReady = (async () => {
      const dev = await deviceKeys();
      if (!dev || !alive) return null;
      const k = new NurseryKeys({ nid: id, device: dev, store: keyStore(), name: getDevice().name, send: (m) => sockRef.current?.send(m), onChange: () => setKeyTick((n) => n + 1) });
      await k.load();
      if (!alive) return null;
      keysRef.current = k;
      link.seal = k;
      return k;
    })()
      .catch(() => null);
    // The direct call to a camera that seals waits for this (sealed, rather than plain and refused) —
    // never longer than KEYS_GATE_MS, should a browser's storage hang.
    const settle = () => {
      window.clearTimeout(settleTimer);
      if (!alive || keysSettledRef.current) return;
      keysSettledRef.current = true;
      setKeyTick((n) => n + 1);
    };
    const settleTimer = window.setTimeout(settle, KEYS_GATE_MS);
    void keysReady.then(settle);
    keysReadyRef.current = keysReady;
    keysGateRef.current = keysGate(keysReady);
    // The relay picture from a camera that seals: opened here (or dropped — never played as plain).
    const opener = new RelayOpener({
      nid: id,
      camDevId: () => {
        const dev = fallbackRef.current.dev;
        return e2ePeers.devIdOf(dev, camsRef.current.find((c) => c.dev === dev)?.devId);
      },
      nmk: (e) => keysRef.current?.nmkFor(e) ?? null,
    });
    openerRef.current = opener;

    // The relay picture (relay.ts): video decoded (or JPEGs drawn) straight onto
    // a canvas — no re-render of this screen per frame — and its sound.
    const dec = new RelayDecoder({
      canvas: () => relayCanvasRef.current,
      onPicture: (now) => {
        const first = relayMeterRef.current.last == null;
        relayMeterRef.current.frame(now);
        if (first) {
          setRelayView({ has: true, fps: 0, stale: false, jpeg: dec.codec === 'jpeg', sound: dec.hasSound, blocked: dec.soundBlocked });
          syncVideo();
        }
      },
      // Relay sound arrived, or started / stopped playing: the sound controls follow it at once.
      onSound: () => setRelayView((v) => (v.sound === dec.hasSound && v.blocked === dec.soundBlocked ? v : { ...v, sound: dec.hasSound, blocked: dec.soundBlocked })),
      onAck: (a) => sockRef.current?.send({ t: 'rx', ...a }),
      onStream: (s) => {
        relayStreamRef.current = s;
        syncVideo();
      },
      onFallback: () => {
        // Video keeps failing in this browser: still pictures from now on.
        relayCodecsRef.current = [];
        const f = fallbackRef.current;
        if (f.relay && f.dev) sendRelay(f.dev, f.early);
      },
    });
    relayDecRef.current = dec;
    if (import.meta.env?.DEV) (globalThis as unknown as { __dsRelay?: unknown }).__dsRelay = dec;
    const onBinary = (data: Blob) => {
      if (!fallbackRef.current.relay) return;
      void opener.open(data).then((ab) => {
        if (ab && fallbackRef.current.relay && relayDecRef.current === dec) dec.push(ab);
      });
    };

    const sockNow = openMonitorSocket(id, 'viewer', (m) => onMsgRef.current(m), onBinary, (s, detail) => {
      setSock(s);
      setSockNote(s === 'reconnecting' ? detail ?? null : null);
      shareCh.set({ connected: s === 'connected' });
      if (s !== 'connected') tracker.detach();
      if (s !== 'connected') usage.meter.disconnected();
      if (s === 'closed') setClosedMsg(detail || 'Disconnected from the nursery.');
    }, {
      // Removed from the nursery, or this device signed out: the direct call ends here too (the
      // camera ends it as well once the room tells it why — this side doesn't wait for that).
      onFinal: (kind) => {
        if (kind === 'removed' || kind === 'revoked') link.close();
      },
    });
    sockRef.current = sockNow;
    const tick = window.setInterval(() => {
      setClock((c) => c + 1);
      usage.meter.tick();
    }, 5000);
    const cues = cuesRef.current;
    // Any tap also (re)starts the relay's sound where a phone stopped it — and,
    // once Listen is on, makes it ready inside the tap (iPhones need one).
    const unlock = () => {
      cues.unlock();
      if (mutedRef.current) dec.resumeSound();
      else dec.prepareSound();
    };
    window.addEventListener('pointerdown', unlock);
    // A touch only counts as a tap (user activation) on its way up — iPhones go by that.
    window.addEventListener('pointerup', unlock);
    return () => {
      alive = false;
      void keysReady.then((k) => k?.close());
      keysRef.current = null;
      if (openerRef.current === opener) openerRef.current = null;
      window.clearInterval(tick);
      window.clearTimeout(retryRef.current);
      window.clearTimeout(instantRef.current);
      fallbackRef.current = { ...fallbackRef.current, pending: false };
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('pointerup', unlock);
      usage.dispose();
      if (usageRef.current === usage) usageRef.current = null;
      link.close();
      dec.close();
      if (relayDecRef.current === dec) relayDecRef.current = null;
      relayStreamRef.current = null;
      sockNow.close();
      queryRef.current?.cancelAll();
      stopMicMeter();
      cues.stopAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, reconnectKey]);

  useEffect(() => () => cuesRef.current.close(), []);
  useEffect(() => {
    cuesRef.current.quiet = silentHere || near;
  }, [silentHere, near]);
  // Which path the picture takes now, for this device's usage (display only).
  const relayDrawing = relayView.has && !relayView.stale;
  useEffect(() => {
    usageRef.current?.meter.setPath(viewerPath({ linkState, netPath, relayOn, relayDrawing }));
  }, [linkState, netPath, relayOn, relayDrawing, id, reconnectKey]);

  // Attach the self-view (video call) whenever it mounts.
  useEffect(() => {
    const v = selfRef.current;
    if (v && call && v.srcObject !== call.stream) {
      v.srcObject = call.stream;
      void v.play().catch(() => undefined);
    }
  });

  // Notice a frozen picture (e.g. the camera phone locked its screen) even when
  // the camera can't tell us — it may already be suspended.
  useEffect(() => {
    const v = videoRef.current as (HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number; cancelVideoFrameCallback?: (h: number) => void }) | null;
    if (!v || !hasVideo) {
      setStalled(false);
      return;
    }
    let alive = true;
    let handle = 0;
    let lastTime = -1;
    const onFrame = () => {
      lastFrameRef.current = Date.now();
      if (alive && v.requestVideoFrameCallback) handle = v.requestVideoFrameCallback(onFrame);
    };
    lastFrameRef.current = Date.now();
    if (v.requestVideoFrameCallback) handle = v.requestVideoFrameCallback(onFrame);
    const onVis = () => {
      if (document.visibilityState === 'visible') lastFrameRef.current = Date.now();
    };
    document.addEventListener('visibilitychange', onVis);
    const t = window.setInterval(() => {
      if (!v.requestVideoFrameCallback && v.currentTime !== lastTime) {
        lastTime = v.currentTime;
        lastFrameRef.current = Date.now();
      }
      setStalled(document.visibilityState === 'visible' && Date.now() - lastFrameRef.current > 6000);
    }, 2000);
    return () => {
      alive = false;
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
      if (handle && v.cancelVideoFrameCallback) v.cancelVideoFrameCallback(handle);
    };
  }, [hasVideo]);

  const pickCam = (list: CamPresence[], current: string | null): string | null => {
    if (current && list.some((c) => c.sid === current)) return current;
    // Camera gone from the room but the call is still up: hold on to it.
    if (current && !list.length && linkRef.current?.state === 'connected') return current;
    let preferred: string | null = null;
    try {
      preferred = localStorage.getItem(camKey(id));
    } catch { /* storage unavailable */ }
    return (list.find((c) => c.dev === preferred) ?? list[0])?.sid ?? null;
  };

  /* ------------------------------------------------------------ alerts */
  const raise = (cat: AlertCat, title: string, entryId: string | null, silent = false, meta?: { dev?: string | null; zone?: string | null }) => {
    const now = Date.now();
    const key = entryId || `${cat}-${now}`;
    setAlerts((list) => {
      // Fold a repeat of a still-active category into the existing banner.
      const open = list.find((a) => a.cat === cat && !a.ended && now - a.at < 10 * 60_000);
      if (open) return list.map((a) => (a === open ? { ...a, entryId: entryId ?? a.entryId } : a));
      return [{ key, cat, title, at: now, entryId, acked: null, ended: null, dev: meta?.dev ?? null, zone: meta?.zone ?? null }, ...list].slice(0, 6);
    });
    if (silent) return;
    cuesRef.current.raise(key, cat, title);
    if (document.visibilityState !== 'visible' && !pushOnRef.current && cuesRef.current.enabled(cat)) {
      void localNotify(title, `${nursery.name} — tap to check in`, `${id}-${cat}`, location.href);
    }
  };

  const resolve = (cat: AlertCat, secs?: number) => {
    cuesRef.current.stopCat(cat);
    setAlerts((list) => list.map((a) => (a.cat === cat && !a.ended ? { ...a, ended: Date.now(), secs } : a)));
  };

  const dismiss = (key: string) => {
    cuesRef.current.stop(key);
    setAlerts((list) => list.filter((a) => a.key !== key));
  };

  const onMsg = (m: MonServerMsg) => {
    if (m.t === 'track' || m.t === 'track_del' || m.t === 'track_err') {
      tracker.handle(m);
      return;
    }
    switch (m.t) {
      case 'hello': {
        setMe({ sid: m.you.sid, uid: m.you.uid, role: m.you.role, name: m.you.name, label: m.you.label });
        setIncidents((m.incidents ?? []).filter((i) => i.status !== 'resolved'));
        setDuty(m.duty ?? null);
        setSleep(m.sleep ?? null);
        // A fresh query channel per connection: cards reload their history.
        queryRef.current?.cancelAll();
        queryRef.current = new MonQuery((q) => sockRef.current?.send(q));
        setQuery(queryRef.current);
        tracker.attach((msg) => sockRef.current?.send(msg), queryRef.current, m.track);
        // A new socket: usage reports count from here (the room keeps them per socket).
        usageRef.current?.meter.connected();
        // Parents: relay data at 80% / 100% is said in the app (one look, at most twice a day).
        if (m.you.role === 'parent' && !m.you.guest) void checkNurseryAllowance(queryRef.current, id, (text) => push(text, { icon: 'info', duration: 9000 }));
        setNursery(m.nursery);
        setCams(m.cams);
        setViewers(m.viewers);
        shareCh.set({ connected: true, me: { role: m.you.role, name: m.you.name, guest: !!m.you.guest }, nursery: m.nursery, viewers: m.viewers });
        setLog(m.log);
        setTl(m.tl);
        setSettings(m.settings);
        vapidRef.current = m.vapid;
        linkRef.current?.setIce(m.ice, m.iceMs);
        const st: Record<string, { st: CamStatus; at: number; since: number }> = {};
        for (const c of m.cams) if (c.status && c.statusAt) st[c.dev] = { st: c.status, at: c.statusAt, since: c.statusAt };
        statusRef.current = st;
        setStatus(st);
        setCamSid((cur) => pickCam(m.cams, cur));
        if (!guest) markSetup(id, 'watch');
        try {
          const focus = sessionStorage.getItem(FOCUS_KEY);
          if (focus) {
            sessionStorage.removeItem(FOCUS_KEY);
            // Alerts, settings and people live in All: show it for this visit (the saved layout stays).
            const need = focusLayout(focus);
            if (need) setViewState(need);
            window.setTimeout(() => document.querySelector(`[data-tour="mv-${focus}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 600);
          }
        } catch { /* storage unavailable */ }
        if (m.cams.length) markSetup(id, 'camera');
        // A new socket: the room has forgotten our relay subscription — and the
        // camera may have missed that we stopped (or are still) talking.
        capsRef.current = m.caps ?? [];
        nearRef.current = m.near ?? [];
        setFair(m.fair ?? null);
        gateRef.current.reset();
        sendView();
        runFallback({ t: 'near', on: !!camDevRef.current && nearRef.current.includes(camDevRef.current) });
        runFallback({ t: 'hello' });
        {
          const target = m.cams.find((c) => c.sid === pickCam(m.cams, camSidRef.current));
          const vid = linkRef.current?.vid;
          if (target && linkRef.current?.state === 'connected') {
            if (talk === 'on' || toldRef.current.talk) sockRef.current?.send({ t: 'cmd', to: target.sid, c: 'talk', v: { on: talk === 'on', vid } });
            if (call || toldRef.current.video) sockRef.current?.send({ t: 'cmd', to: target.sid, c: 'video', v: { on: !!call, vid } });
            toldRef.current = { talk: talk === 'on', video: !!call };
          }
        }
        // An episode still in progress when we join: show it (no sound).
        const recent = [...m.log].reverse().find((e) => ['cry', 'alarm', 'zone', 'crib_out', 'glass'].includes(e.kind) && Date.now() - e.at < 3 * 60_000);
        if (recent && !m.log.some((e) => e.at > recent.at && (e.kind === 'cry_end' || e.kind === 'ack' || e.kind === 'resolved'))) {
          raise(recent.kind as AlertCat, recent.msg.split(' · ')[0], recent.id, true);
        }
        void restorePush();
        // Rooms that hand out the nursery key: this device's keys, then its wrap.
        void keysReadyRef.current.then((k) => k?.onHello(m, m.you.guest ? 'viewer' : m.you.role));
        break;
      }
      case 'key_req':
      case 'key_wrap':
      case 'key_rotate':
      case 'key_conflict':
        void keysReadyRef.current.then((k) => k?.onMessage(m as unknown as { t: string } & Record<string, unknown>));
        break;
      case 'share':
        setShare(m.share);
        shareCh.set({ share: m.share, err: null });
        // Family who joined with the link count for the checklist's "Invite family".
        if (m.share.guests.length) markSetup(id, 'family');
        break;
      case 'share_err':
        shareCh.set({ err: m.msg });
        break;
      case 'share_rotated':
        // Removing a guest changed the link (and its passcode): show the new one to pass on.
        if (m.link && typeof m.link.code === 'string') {
          setRotated({ code: m.link.code, pass: typeof m.link.pass === 'string' ? m.link.pass : null, removed: m.removed ?? null });
          // The notice lives with People (the full view) — shown now, without changing the saved layout.
          setViewState((v) => (v === 'monitor' ? 'all' : v));
          push('The share link changed — the new one is under People, ready to pass on', { icon: 'link' });
        }
        break;
      case 'presence':
        if (m.cams.length) markSetup(id, 'camera');
        setCams(m.cams);
        setViewers(m.viewers);
        shareCh.set({ viewers: m.viewers });
        setCamSid((cur) => pickCam(m.cams, cur));
        break;
      case 'rtc':
        void keysGateRef.current.then(() => linkRef.current?.onSignal(m.from, m.d));
        break;
      case 'status': {
        const old = statusRef.current[m.dev];
        const since = old && old.st.state === m.st.state ? old.since : m.at;
        // Fallback trigger in case the cry's log line was rate-limited away.
        if (m.st.state === 'crying' && old?.st.state !== 'crying') raise('cry', soundHeadline('cry', nursery.baby), null);
        const next = { ...statusRef.current, [m.dev]: { st: m.st, at: m.at, since } };
        statusRef.current = next;
        setStatus(next);
        setLevels((prev) => ({ ...prev, [m.dev]: [...(prev[m.dev] ?? []).slice(-59), m.st.level] }));
        setTl((prev) => {
          const t = Math.floor(m.at / BUCKET_MS) * BUCKET_MS;
          const rank = { calm: 1, stirring: 2, awake: 2, noisy: 3, fussing: 4, crying: 5 }[m.st.state as BabyState] ?? 1;
          const last = prev[prev.length - 1];
          if (last && last[0] === t) {
            if (rank <= last[1]) return prev;
            return [...prev.slice(0, -1), [t, rank, last[2]]];
          }
          return [...prev.filter((b) => b[0] > Date.now() - 24 * 3600_000), [t, rank, 0]];
        });
        break;
      }
      case 'log': {
        const e = m.entry;
        setLog((l) => [...l.slice(-399), e]);
        // The camera's own copy (data channel) may have alerted already: then this one folds in quietly.
        const quiet = arrivalRef.current.room(e.eid) === 'quiet';
        // Which camera it came from: a direct copy from the same camera can then be told a repeat.
        const from = { dev: e.dev ?? null };
        if (SOUND_SET.has(e.kind)) raise(e.kind as SoundCat, e.msg.split(' · ')[0], e.id, quiet, from);
        else if (ROOM_ALERTS.has(e.kind)) raise(e.kind as AlertCat, e.msg.split(' · ')[0], e.id, quiet, from);
        else if (e.kind === 'escalated') {
          // Nobody answered: sound the alert again, louder in everyone's ears.
          const inc = incidentsRef.current.find((i) => i.id === e.incident);
          const cat = inc && (SOUND_SET.has(inc.kind) || ROOM_ALERTS.has(inc.kind)) ? (inc.kind as AlertCat) : null;
          if (cat) cuesRef.current.raise(`${e.id}`, cat, e.msg);
        } else if (e.kind === 'cry_end') resolve('cry', e.secs);
        else if (e.kind === 'fuss_end') resolve('fuss', e.secs);
        else if (e.kind === 'offline') raise('offline', e.msg, e.id);
        else if (e.kind === 'online') resolve('offline');
        else if (e.kind === 'battery') raise('battery', e.msg, e.id, quiet);
        break;
      }
      case 'ack': {
        const who = m.by === me?.name ? 'You' : m.label || m.by;
        cuesRef.current.acked();
        setAlerts((list) => list.map((a) => (!a.ended && !a.acked ? { ...a, acked: who } : a)));
        if (who !== 'You') push(`${who} is checking on ${baby}`, { icon: 'heart', duration: 4000 });
        break;
      }
      case 'settings':
        setSettings(m.settings);
        break;
      case 'incident': {
        const inc = m.inc;
        setIncidents((list) => [inc, ...list.filter((i) => i.id !== inc.id)].filter((i) => i.status !== 'resolved'));
        if (inc.status === 'resolved' && (SOUND_SET.has(inc.kind) || ROOM_ALERTS.has(inc.kind))) resolve(inc.kind as AlertCat);
        break;
      }
      case 'duty':
        setDuty(m.duty);
        break;
      case 'sleep':
        setSleep(m.sleep);
        break;
      case 'minutes':
        setLiveMinutes((prev) => [...prev, ...m.rows].slice(-240));
        break;
      case 'r':
        queryRef.current?.handle(m);
        break;
      case 'tell':
        if (m.c === 'talk_gain') {
          linkRef.current?.scaleTalk(m.v.factor ?? 1);
          if (!loudToldRef.current) {
            loudToldRef.current = true;
            push(`Turned your voice down — it was ${m.v.db ? `about ${m.v.db} dB ` : ''}loud at the crib`, { icon: 'volume', duration: 4500 });
          }
        } else if (m.c === 'feedback') {
          // We're close enough to the camera to howl: break the loop.
          setNear(true);
          if (videoRef.current) videoRef.current.muted = true;
          linkRef.current?.scaleTalk(0.7);
        }
        break;
      case 'cam_gone':
        // The room lost the camera's socket. A call that's still up (home Wi-Fi,
        // or the camera reconnecting) carries on; a camera that stops says bye itself.
        if (linkRef.current?.target === m.sid && linkRef.current.state !== 'connected') linkRef.current.close();
        break;
      case 'roles_changed':
        setReconnectKey((k) => k + 1);
        break;
      case 'promoted':
        // A parent made this guest a member: watch with the account from now on.
        sockRef.current?.close();
        onPromoted?.();
        break;
      case 'push_ok':
        setPushOn(true);
        markSetup(id, 'alerts');
        break;
      case 'notice':
        push(m.text, { icon: 'info', duration: 4000 });
        break;
      case 'ice':
        linkRef.current?.setIce(m.servers, m.iceMs);
        break;
      case 'near':
        nearRef.current = m.near;
        runFallback({ t: 'near', on: !!camDevRef.current && m.near.includes(camDevRef.current) });
        break;
      case 'fair':
        setFair(m.relay);
        break;
      case 'error':
        if (['removed', 'ended', 'forbidden', 'auth'].includes(m.code)) setClosedMsg(m.msg);
        else push(m.msg, { icon: 'alert' });
        break;
    }
  };

  const pushOnRef = useRef(pushOn);
  pushOnRef.current = pushOn;
  const alertsRef = useRef(alerts);
  alertsRef.current = alerts;
  const incidentsRef = useRef(incidents);
  incidentsRef.current = incidents;
  const onMsgRef = useRef(onMsg);
  onMsgRef.current = onMsg;

  /**
   * Straight from the camera over the call's data channel. While the room is
   * reachable it's only a fresher status; when it isn't (the internet is down
   * but the call runs over the home Wi-Fi), it's how this screen still hears
   * about crying, danger zones and very loud noise.
   */
  const sockStateRef = useRef(sock);
  sockStateRef.current = sock;
  const onDirect = (dm: DirectMsg) => {
    gateRef.current.dcMessage(Date.now());
    const roomUp = sockStateRef.current === 'connected';
    if (dm.t === 'st') {
      const old = statusRef.current[dm.dev];
      if (roomUp && old && Date.now() - old.at < 6000) return;
      onMsg({ t: 'status', dev: dm.dev, sid: camSid ?? '', st: dm.st as unknown as CamStatus, at: Date.now() });
      return;
    }
    // An episode that ended, straight from the camera (the room's line, if it comes, ends it too).
    if (!roomUp && dm.kind === 'sound' && dm.cat && SOUND_SET.has(dm.cat) && dm.phase !== 'start') {
      resolve(dm.cat as SoundCat, dm.secs);
      return;
    }
    // With the room up, its log line raises it — unless both carry the event's id (a room that
    // lists `eid`): then whichever copy arrives first alerts, once (ADR 0006 D5.1). A repeat of an
    // alert still sounding is folded in quietly; a new hazard always sounds (rtc.ts directAlert).
    const a = directAlert(dm, { sounds: SOUND_SET, arrival: arrivalRef.current, roomUp, eidRoom: capsRef.current.includes('eid'), open: alertsRef.current, now: Date.now() });
    if (!a) {
      if (dm.kind === 'sound' && dm.cat && SOUND_SET.has(dm.cat) && dm.phase !== 'start' && dm.eid && capsRef.current.includes('eid')) resolve(dm.cat as SoundCat, dm.secs);
      return;
    }
    const meta = { dev: dm.dev, zone: dm.kind === 'vision' && dm.type === 'zone' ? (dm.zone ?? dm.name ?? null) : null };
    const zoneName = dm.kind === 'vision' && dm.type === 'zone' && dm.name ? dm.name : null;
    if (a.cat === 'object' && dm.label) raise('object', `${dm.label[0].toUpperCase()}${dm.label.slice(1)} within ${baby}’s reach`, null, a.quiet, meta);
    else if (a.cat === 'very_loud') raise('very_loud', `Very loud noise in the nursery${dm.db ? ` (${Math.round(dm.db)} dB)` : ''}`, null, a.quiet, meta);
    else if (dm.kind === 'vision') raise(a.cat as AlertCat, a.cat === 'zone' ? (zoneName ? `Movement in ${zoneName}` : 'Movement in a danger zone') : a.cat === 'crib_out' ? `Movement outside the crib — ${baby} may be climbing out` : 'The camera was moved', null, a.quiet, meta);
    else raise(a.cat as SoundCat, soundHeadline(a.cat as SoundCat, nursery.baby), null, a.quiet, meta);
  };
  const onDirectRef = useRef(onDirect);
  onDirectRef.current = onDirect;

  // Episodes without an "end" (coughs, bangs…) fade out of the banner area.
  useEffect(() => {
    const t = window.setInterval(() => {
      const now = Date.now();
      setAlerts((list) =>
        list.filter((a) => {
          if (a.ended) return now - a.ended < 90_000;
          const sev = alertInfo(a.cat).severity;
          if (a.cat === 'cry' || a.cat === 'fuss' || a.cat === 'offline') return true;
          if (a.cat === 'alarm') return !a.acked || now - a.at < 120_000;
          return now - a.at < (sev === 'info' ? 60_000 : 150_000);
        }),
      );
    }, 5000);
    return () => window.clearInterval(t);
  }, []);

  /* ---------------------------------------------------------- P2P link */
  useEffect(() => {
    const link = linkRef.current;
    if (!link || sock !== 'connected') return;
    if (!camSid) {
      if (link.state === 'connected') return;
      link.close();
      return;
    }
    // A camera that seals, and this device's keys are still loading (a moment): wait for them.
    if (camKeyRef.current && !keysSettledRef.current) return;
    // A camera that seals refuses a plain offer: a device that doesn't hold the nursery key yet
    // (just admitted — the camera wraps it within a moment) waits for it, up to KEY_WAIT_MS.
    const keys = keysRef.current;
    const waitKey = !!camKeyRef.current && !!keys?.active && !keys.sealing() && link.state !== 'connected';
    if (waitKey) {
      if (keyWaitRef.current?.sid !== camSid) keyWaitRef.current = { sid: camSid, since: Date.now() };
      const left = KEY_WAIT_MS - (Date.now() - keyWaitRef.current.since);
      if (left > 0) {
        const t = window.setTimeout(() => setKeyTick((n) => n + 1), left);
        return () => window.clearTimeout(t);
      }
    }
    // The key arrived after an attempt without it (which a camera holding the key turns away):
    // call again now, sealed — instead of waiting out the give-up and the back-off.
    const plainTry = keyWaitRef.current?.sid === camSid && link.target === camSid;
    if (plainTry && keys?.sealing() && !link.full && (link.state === 'connecting' || link.state === 'failed')) {
      keyWaitRef.current = null;
      if (link.state === 'failed') runFallback({ t: 'retry' });
      else void link.connect(camSid);
      return;
    }
    if (link.target !== camSid || link.state === 'closed' || link.state === 'idle') {
      // Same camera back under a new session id, call never dropped: keep it.
      const prevDev = (() => {
        try {
          return localStorage.getItem(camKey(id));
        } catch {
          return null;
        }
      })();
      const c0 = cams.find((x) => x.sid === camSid);
      if (link.target && c0 && prevDev === c0.dev && link.retarget(camSid)) return;
      void link.connect(camSid);
      // Calling a camera that seals without the key: remember it, to call again sealed once it comes.
      if (camKeyRef.current && !keys?.sealing()) keyWaitRef.current ??= { sid: camSid, since: Date.now() };
      else if (keyWaitRef.current?.sid === camSid) keyWaitRef.current = null;
      const c = cams.find((x) => x.sid === camSid);
      if (c) {
        try {
          localStorage.setItem(camKey(id), c.dev);
        } catch { /* storage unavailable */ }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camSid, sock, keyTick]);

  // Watching a different camera (or none): its own relay subscription, a clean picture.
  const camDev = cam?.dev ?? null;
  camDevRef.current = camDev;
  useEffect(() => {
    clearRelayPicture();
    runFallback({ t: 'near', on: !!camDev && nearRef.current.includes(camDev) });
    runFallback({ t: 'cam', dev: camDev });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camDev]);

  // What this browser can decode decides what the room sends it (video, or still pictures).
  useEffect(() => {
    let alive = true;
    void probeDecoders().then((codecs) => {
      if (!alive || relayCodecsRef.current) return;
      relayCodecsRef.current = codecs;
      const f = fallbackRef.current;
      if (f.relay && f.dev && codecs.length) sendRelay(f.dev, f.early);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Tell the room, once per change, whether this screen is shown and the camera's data channel delivers. */
  const sendView = () => {
    if (!capsRef.current.includes('view')) return;
    const d = gateRef.current.due(Date.now());
    if (d) sockRef.current?.send({ t: 'view', ...d, ...(d.dc && camDevRef.current ? { dev: camDevRef.current } : {}) });
  };
  // Hidden (locked, another app or tab in front, no picture-in-picture): said at once to the room and
  // the camera, who take the picture away after the grace and keep the sound. Shown: back at once.
  // A browser that can't tell us about its own picture-in-picture (Firefox) always counts as shown.
  useEffect(() => {
    const apply = () => {
      const shown = pageShown(document, videoRef.current as (HTMLVideoElement & { webkitPresentationMode?: string }) | null);
      if (shown && !gateRef.current.isShown) shownAtRef.current = Date.now();
      gateRef.current.setShown(shown);
      linkRef.current?.setShown(shown);
      sendView();
    };
    apply();
    document.addEventListener('visibilitychange', apply);
    // The data channel going quiet (or delivering again) needs no event of its own.
    const t = window.setInterval(sendView, 2000);
    return () => {
      document.removeEventListener('visibilitychange', apply);
      window.clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pip]);

  // Audio-only viewers need no instant picture.
  useEffect(() => {
    runFallback({ t: 'instant', on: quality !== 'audio' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quality]);

  // The direct call is up: keep the relay picture on top until the direct one
  // has really drawn a frame (a seamless swap), then drop the relay. Never
  // longer than RENDER_WAIT_MS (audio-only, a paused camera).
  useEffect(() => {
    if (linkState !== 'connected' || !relayOn) return;
    const v = videoRef.current as (HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number; cancelVideoFrameCallback?: (h: number) => void }) | null;
    let done = false;
    let handle = 0;
    const finish = () => {
      if (done) return;
      done = true;
      runFallback({ t: 'rendered' });
    };
    const direct = () => !!v && !!p2pStreamRef.current && v.srcObject === p2pStreamRef.current && v.videoWidth > 0;
    const onFrame = () => {
      if (direct()) finish();
      else if (!done && v?.requestVideoFrameCallback) handle = v.requestVideoFrameCallback(onFrame);
    };
    if (v?.requestVideoFrameCallback) handle = v.requestVideoFrameCallback(onFrame);
    const t0 = v?.currentTime ?? 0;
    const poll = window.setInterval(() => {
      if (!v?.requestVideoFrameCallback && direct() && v!.currentTime !== t0) finish();
    }, 200);
    const cap = window.setTimeout(finish, RENDER_WAIT_MS);
    return () => {
      done = true;
      window.clearInterval(poll);
      window.clearTimeout(cap);
      if (handle && v?.cancelVideoFrameCallback) v.cancelVideoFrameCallback(handle);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkState, relayOn]);

  // The relay picture as it really is — frames a second, or stopped.
  useEffect(() => {
    if (!relayOn) return;
    let askedAt = Date.now();
    const t = window.setInterval(() => {
      const m = relayMeterRef.current;
      const dec = relayDecRef.current;
      const now = Date.now();
      const next = { has: m.last != null, fps: m.fps(now), stale: m.stale(now), jpeg: dec?.codec === 'jpeg', sound: !!dec?.hasSound, blocked: !!dec?.soundBlocked };
      setRelayView((v) => (v.has === next.has && v.fps === next.fps && v.stale === next.stale && v.jpeg === next.jpeg && v.sound === next.sound && v.blocked === next.blocked ? v : next));
      // Stopped while the camera is up and not paused: subscribe again — the room then
      // starts this viewer's window over (besides its own probes and our trailing ack),
      // so "it picks up again by itself" stays true.
      const f = fallbackRef.current;
      // Not while hidden or with relay data used up: then no pictures come on purpose (sound only).
      if (next.stale && camLiveRef.current && f.relay && f.dev && gateRef.current.isShown && !fairOutRef.current && now - askedAt >= 8000) {
        askedAt = now;
        sendRelay(f.dev, f.early);
      }
    }, 1000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [relayOn]);

  useEffect(() => {
    wakeRef.current.onChange = setWake;
    if (keepAwake || view === 'bedside') void wakeRef.current.enable();
    else void wakeRef.current.disable();
    return () => void wakeRef.current.disable();
  }, [keepAwake, view]);

  const setView = (v: ViewMode) => {
    setViewState(v);
    if (v !== 'bedside') {
      try {
        localStorage.setItem(VIEW_KEY, v);
      } catch { /* storage unavailable */ }
    }
  };

  /** Pop the picture out (system picture-in-picture) to keep watching in other apps. */
  const togglePip = async () => {
    const v = videoRef.current as (HTMLVideoElement & { webkitSetPresentationMode?: (m: string) => void; webkitPresentationMode?: string }) | null;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if (v.requestPictureInPicture) await v.requestPictureInPicture();
      else v.webkitSetPresentationMode?.(v.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture');
    } catch {
      push('This browser can’t pop the video out right now', { icon: 'info' });
    }
  };
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const on = () => setPip(true);
    const off = () => setPip(false);
    // Safari's own pop-out (presentation mode) says so with an event of its own.
    const mode = () => setPip((v as HTMLVideoElement & { webkitPresentationMode?: string }).webkitPresentationMode === 'picture-in-picture');
    v.addEventListener('enterpictureinpicture', on);
    v.addEventListener('leavepictureinpicture', off);
    v.addEventListener('webkitpresentationmodechanged', mode);
    return () => {
      v.removeEventListener('enterpictureinpicture', on);
      v.removeEventListener('leavepictureinpicture', off);
      v.removeEventListener('webkitpresentationmodechanged', mode);
    };
  }, [hasVideo]);

  /* ----------------------------------------------------------- actions */
  const listen = (on = true) => {
    setMuted(!on);
    const v = videoRef.current;
    if (v) {
      v.muted = !on;
      if (on) void v.play().catch(() => undefined);
    }
    // The relay's sound plays through an AudioContext: phones start it only from a
    // tap — so it's made and started now, even before the relay is in use.
    if (on) relayDecRef.current?.prepareSound();
    cuesRef.current.unlock();
  };

  const stopMicMeter = () => {
    const mm = micMeterRef.current;
    if (!mm) return;
    window.clearInterval(mm.timer);
    void mm.ctx.close().catch(() => undefined);
    micMeterRef.current = null;
    setMicLevel(0);
  };

  const startMicMeter = (track: MediaStreamTrack) => {
    stopMicMeter();
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      ctx.createMediaStreamSource(new MediaStream([track])).connect(an);
      const buf = new Float32Array(an.fftSize);
      const timer = window.setInterval(() => {
        an.getFloatTimeDomainData(buf);
        let s = 0;
        for (const v of buf) s += v * v;
        setMicLevel(Math.min(1, Math.sqrt(s / buf.length) * 6));
      }, 90);
      micMeterRef.current = { ctx, timer };
    } catch { /* no meter */ }
  };

  /** duplex: a video call stays two-way (unless the phones are howling). */
  const startTalk = async (opts: { duplex?: boolean } = {}): Promise<boolean> => {
    const link = linkRef.current;
    if (!link || !cam || talk !== 'off') return talk === 'on';
    setTalk('starting');
    if (muted) listen(true); // two-way: hear the nursery while you talk
    sockRef.current?.send({ t: 'cmd', to: cam.sid, c: 'talk', v: { on: true, vid: link.vid } });
    toldRef.current.talk = true;
    const track = await link.startTalk();
    if (!track) {
      sockRef.current?.send({ t: 'cmd', to: cam.sid, c: 'talk', v: { on: false, vid: link.vid } });
      toldRef.current.talk = false;
      setTalk('off');
      push('Microphone unavailable — allow it for this site to talk to the nursery', { icon: 'alert' });
      return false;
    }
    startMicMeter(track);
    setTalk('on');
    markSetup(id, 'talk');
    // Walkie-talkie: the nursery's sound pauses on this phone while you talk,
    // so the two phones can't feed back into each other.
    if ((near || (!opts.duplex && !hearWhileTalking)) && videoRef.current) videoRef.current.muted = true;
    return true;
  };

  const stopTalk = async () => {
    stopMicMeter();
    await linkRef.current?.stopTalk();
    if (cam) sockRef.current?.send({ t: 'cmd', to: cam.sid, c: 'talk', v: { on: false, vid: linkRef.current?.vid } });
    if (sockRef.current?.open) toldRef.current.talk = false;
    setTalk('off');
    if (videoRef.current) videoRef.current.muted = muted;
  };

  // Tap = toggle the mic; press and hold = talk only while holding.
  const onTalkDown = () => {
    pressRef.current = Date.now();
    if (talk === 'off') void startTalk();
  };
  const onTalkUp = () => {
    const held = pressRef.current != null && Date.now() - pressRef.current > 450;
    const wasOn = talk === 'on';
    pressRef.current = null;
    if (held) void stopTalk();
    else if (wasOn) void stopTalk();
  };

  const toggleCall = async (facing: 'user' | 'environment' = 'user') => {
    const link = linkRef.current;
    if (!link || !cam) return;
    if (call && facing === call.facing) {
      await link.stopVideo();
      call.stream.getTracks().forEach((t) => t.stop());
      setCall(null);
      sockRef.current?.send({ t: 'cmd', to: cam.sid, c: 'video', v: { on: false, vid: link.vid } });
      if (sockRef.current?.open) toldRef.current.video = false;
      return;
    }
    const s = await link.startVideo(facing);
    if (!s) {
      push('Camera unavailable — allow it for this site to video call the nursery', { icon: 'alert' });
      return;
    }
    call?.stream.getTracks().forEach((t) => t.stop());
    setCall({ stream: s, facing });
    sockRef.current?.send({ t: 'cmd', to: cam.sid, c: 'video', v: { on: true, vid: link.vid } });
    toldRef.current.video = true;
    if (talk === 'off') void startTalk({ duplex: true }); // a video call is a call: mic on too
  };

  const setQ = (q: Quality) => {
    // (Audio-only also stops the instant relay picture — see the [quality] effect.)
    setQuality(q);
    // Also sent with every new call's offer, so a reconnect starts at this quality.
    if (linkRef.current) linkRef.current.quality = q;
    // Straight to the camera on the data channel when it takes it there (nothing through our server).
    if (cam && !linkRef.current?.sendQuality(q)) sockRef.current?.send({ t: 'cmd', to: cam.sid, c: 'quality', v: { q, vid: linkRef.current?.vid } });
  };

  const soothe = (on: boolean) => {
    if (!cam) return;
    sockRef.current?.send({ t: 'cmd', to: cam.sid, c: on ? 'soothe' : 'soothe_stop', v: { kind: sootheKind, minutes: sootheMin } });
    setSootheOpen(false);
    push(on ? 'Soothing sounds starting in the nursery' : 'Stopping soothing sounds', { icon: 'music' });
  };

  const ack = (a?: ActiveAlert) => {
    sockRef.current?.send({ t: 'ack', id: a?.entryId ?? '' });
    cuesRef.current.acked();
    setAlerts((list) => list.map((x) => (!x.ended && !x.acked ? { ...x, acked: 'You' } : x)));
  };

  const ackIncident = (inc: Incident) => {
    sockRef.current?.send({ t: 'ack', inc: inc.id });
    cuesRef.current.acked();
    setAlerts((list) => list.map((x) => (!x.ended && !x.acked ? { ...x, acked: 'You' } : x)));
  };

  const resolveIncident = (inc: Incident) => {
    sockRef.current?.send({ t: 'resolve', inc: inc.id });
    if (SOUND_SET.has(inc.kind) || ROOM_ALERTS.has(inc.kind)) resolve(inc.kind as AlertCat);
  };

  const camZones: Zone[] = cam ? settings.zones?.[cam.dev] ?? [] : [];
  const saveZones = (list: Zone[]) => {
    if (!cam) return;
    sockRef.current?.send({ t: 'settings', zones: { dev: cam.dev, list } });
    setZoneEdit(false);
    push(list.length ? `Zones saved — ${cam.dn} watches them now` : 'Zones cleared', { icon: 'check' });
  };


  const updateCues = (patch: Partial<CuePrefs>) => {
    const next = { ...cues, ...patch, cats: { ...cues.cats, ...(patch.cats ?? {}) } };
    setCues(next);
    cuesRef.current.setPrefs(next);
  };

  const restorePush = async () => {
    let enabled = false;
    let prefs = pushPrefs;
    try {
      enabled = localStorage.getItem(pushKey(id)) === '1';
      const saved = JSON.parse(localStorage.getItem(`${pushKey(id)}-prefs`) || 'null') as Record<string, boolean> | null;
      if (saved) {
        prefs = { ...DEFAULT_PUSH, ...saved, ...(saved.noise !== undefined && saved.loud === undefined ? { loud: saved.noise } : {}), alarm: true };
        setPushPrefs(prefs);
      }
    } catch { /* storage unavailable */ }
    if (!enabled) return;
    const sub = await currentSubscription();
    if (sub) sockRef.current?.send({ t: 'push_sub', sub: sub.toJSON(), prefs });
  };

  const enablePush = async (prefs = pushPrefs) => {
    const vapid = vapidRef.current;
    if (!vapid) {
      push('Alerts aren’t available yet — try again in a moment', { icon: 'alert' });
      return;
    }
    const r = await subscribe(vapid);
    if ('error' in r) {
      push(r.error, { icon: 'alert', duration: 7000 });
      return;
    }
    sockRef.current?.send({ t: 'push_sub', sub: r, prefs });
    try {
      localStorage.setItem(pushKey(id), '1');
      localStorage.setItem(`${pushKey(id)}-prefs`, JSON.stringify(prefs));
    } catch { /* storage unavailable */ }
  };

  const disablePush = async () => {
    const sub = await currentSubscription();
    if (sub) sockRef.current?.send({ t: 'push_unsub', endpoint: sub.endpoint });
    setPushOn(false);
    try {
      localStorage.removeItem(pushKey(id));
    } catch { /* storage unavailable */ }
  };

  const setAllPushPrefs = (prefs: Record<string, boolean>) => {
    const next = { ...prefs, alarm: true };
    setPushPrefs(next);
    try {
      localStorage.setItem(`${pushKey(id)}-prefs`, JSON.stringify(next));
    } catch { /* storage unavailable */ }
    if (pushOn) void enablePush(next);
  };

  const fullscreen = () => {
    const el = stageRef.current;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void el?.requestFullscreen?.().catch(() => undefined);
  };

  /* ------------------------------------------------------------ derived */
  const now = Date.now();
  // A screen just shown again gets a moment for fresh status (the camera sends it within 2 s) before an old one reads "offline".
  const statusFresh = !!camStatus && (now - camStatus.at < 30_000 || now - shownAtRef.current < 8000);
  const state: BabyState | 'offline' | 'unknown' = !cam ? 'unknown' : !camStatus ? 'unknown' : statusFresh ? camStatus.st.state : 'offline';
  const info = STATE_INFO[state];
  const today = useMemo(() => summarize(log, tl), [log, tl]);
  const soothingNow = camStatus?.st.soothing ?? null;
  const live = alerts.filter((a) => !a.ended);
  const top = live[0] ?? alerts[0] ?? null;
  const glow = live.length ? alertInfo(live[0].cat).tone : null;
  const alarmTakeover = live.find((a) => a.cat === 'alarm' && !a.acked);
  const others = (camStatus?.st.talk || camStatus?.st.call) ?? null;
  const hearing = camStatus && state !== 'offline' && state !== 'unknown' ? camStatus.st.top ?? [] : [];
  const levelHist = cam ? levels[cam.dev] ?? [] : [];
  const visibleLog = useMemo(() => filterLog(log, logFilter), [log, logFilter]);

  if (closedMsg && sock === 'closed') {
    return (
      <div className="page page-narrow">
        <div className="banner warn"><Icon name="lock" size={15} />{closedMsg}</div>
        <div className="row" style={{ marginTop: 14 }}>
          {guest ? (
            <Btn variant="ghost" icon="logout" onClick={() => onLeave?.()}>Close</Btn>
          ) : (
            <>
              <Btn variant="ghost" icon="arrowLeft" onClick={() => nav.monitor()}>All nurseries</Btn>
              <Btn variant="solid" icon="refresh" onClick={() => setReconnectKey((k) => k + 1)}>Try again</Btn>
            </>
          )}
        </div>
      </div>
    );
  }

  /* ---------------------------------------------------------- the stage */
  // The relay picture covers the direct one until the direct one has drawn a frame.
  const showRelay = relayOn && !!cam && relayView.has;
  // The camera stepped every picture down because its processor is maxed out.
  const enc = camStatus && state !== 'offline' && state !== 'unknown' ? camStatus.st.enc : null;
  const busyCam = !!enc && linkState === 'connected' && quality !== 'audio' && (enc.p > 0 || enc.lim === 'cpu');
  // What the relay pill says (honest: through our server, not end-to-end encrypted, never stored).
  const relayFps = relayView.has && !relayView.stale && relayView.fps ? ` · ${relayView.fps} fps` : '';
  const relayNoSound = relayView.has && !relayView.sound;
  // Relay data used up (fair use): wherever this picture needs a relay, it is sound only (honest, not "stalled").
  const relayDataOut = fair?.level === 'out' && !!cam && ((linkState === 'connected' && netPath === 'relay') || (relayOn && !relayEarly));
  // What the sound controls say — never "Sound on" while relay sound waits for a tap.
  const soundUi = soundControls({
    muted,
    hearable: !!cam && ((hasVideo && !showRelay) || (showRelay && !!relaySrc?.sound)),
    relaySound: !!relaySrc?.sound,
    blocked: !!relayView.blocked,
  });
  // End to end through our server (ADR 0006 D6.3): only while sealed pictures from this camera
  // actually open here — never claimed for a camera or a room that doesn't seal.
  const relayE2e = !!openerRef.current?.endToEnd();
  // A camera that seals, and this device has no key for what it sends yet.
  const relayWaitKey = relayOn && !relayE2e && !!camKeyRef.current && openerRef.current?.lastDrop === 'epoch';
  // A camera that seals but has had no key for a while sends without it (never nothing): said so.
  const relayFellBack = relayOn && !relayE2e && !!openerRef.current?.fellBack();
  const relayHow = relayE2e
    ? 'end-to-end encrypted with your family’s key: our server passes it along without being able to see or hear it, and never stores it.'
    : relayFellBack
      ? 'not end-to-end encrypted right now: the camera phone hasn’t been able to get your family’s key, so it sends without it rather than not at all — passed along in memory, never stored. It switches back as soon as the key arrives.'
      : relayWaitKey
        ? 'the camera seals it with your family’s key, and this device is still getting that key — the picture appears as soon as it has it. Alerts still arrive.'
        : null;
  // The direct call is up with a camera that seals, but was set up without the family's key.
  const directUnsealed = linkState === 'connected' && !!linkRef.current?.unsealed;
  const relayTitle = relayEarly
    ? relayHow
      ? `A quick preview through our server while the direct connection starts — ${relayHow}`
      : 'A quick preview through our server while the encrypted direct connection starts — passed along in memory, never stored, not end-to-end encrypted.'
    : `${relayFull
        ? 'The camera phone already sends its picture directly to four people over the internet, so you’re watching through our server instead'
        : 'Your network blocks a direct connection, so the picture and sound come through our server instead'} — ${relayHow ?? 'passed along in memory, never stored, but not end-to-end encrypted.'}${relayNoSound ? ' This browser gets still pictures without live sound; alerts still arrive.' : ''} Direct video is retried in the background.`;
  const stage = (
    <div className={cx('mv-stage', night && 'night', glow && `glow-${glow}`)} ref={stageRef} data-tour="mv-stage">
      <video ref={videoRef} autoPlay playsInline muted={muted} className={cx(!hasVideo && !relaySrc?.video && 'hidden')} />
      {/* Relay frames draw straight into this canvas; shown only while on the relay (the <video> carries a copy for PiP and its sound). */}
      <canvas ref={relayCanvasRef} className={cx('mv-relay', !showRelay && 'hidden')} role="img" aria-label="Nursery picture, through our server" />
      {call && <video ref={selfRef} className={cx('mv-self', call.facing === 'user' && 'mirror')} autoPlay playsInline muted />}
      {!cam && (
        <div className="mv-empty">
          <Icon name="video" size={30} />
          <b>No camera is on</b>
          <span>On the phone in the nursery, open this nursery and tap “Be the camera”.</span>
        </div>
      )}
      {cam && !hasVideo && !showRelay && !relayDataOut && (
        <div className="mv-empty">
          <div className="knock-dots" aria-hidden><span /><span /><span /></div>
          <span>
            {relayOn && !relayEarly
              ? relayFull
                ? 'The camera is already sending its picture directly to four people — getting yours through our server…'
                : 'Your network blocks a direct connection — getting the picture through our server…'
              : quality === 'audio'
                ? 'Audio-only mode'
                : 'Connecting securely to the camera…'}
          </span>
        </div>
      )}
      {camStatus?.st.paused && state !== 'offline' ? (
        <div className="mv-paused">
          <Icon name={camStatus.st.paused === 'privacy' ? 'eyeOff' : 'videoOff'} size={20} />
          {camStatus.st.paused === 'privacy'
            ? 'Video paused for privacy — sound monitoring and alerts continue'
            : camStatus.st.paused === 'hidden'
              ? 'The camera phone locked its screen or left the app, so its video stopped. Open Stream Studio on that phone.'
              : 'The camera phone paused the video (a call or another app). Sound monitoring continues.'}
        </div>
      ) : relayDataOut && state !== 'offline' ? (
        <div className="mv-paused" role="status">
          <Icon name="volume" size={20} />
          Relay data is used up, so the picture pauses on networks that block direct video. Sound and alerts are unchanged. On the same Wi-Fi as the camera, the picture stays.
        </div>
      ) : stalled && hasVideo && !showRelay && state !== 'offline' ? (
        <div className="mv-paused">
          <Icon name="videoOff" size={20} />
          The picture stopped updating — the camera phone may have locked its screen. Sound and alerts continue; check the camera phone.
        </div>
      ) : showRelay && relayView.stale && state !== 'offline' ? (
        <div className="mv-paused" role="status">
          <Icon name="pause" size={20} />
          Picture paused — no new frames from the camera for a few seconds. Alerts still arrive; it picks up again by itself.
        </div>
      ) : null}
      <div className="mv-ov-tl">
        <span className={cx('state-chip', `tone-${info.tone}`)}><span className="state-dot" />{info.label}</span>
        {camStatus?.st.spl && state !== 'offline' && state !== 'unknown' && (
          <span className={cx('ov-pill db', camStatus.st.spl.db >= 80 ? 'hot' : camStatus.st.spl.db >= 60 && 'warm')} title="Sound level in the nursery (A-weighted)">
            <Icon name="gauge" size={11} />{camStatus.st.spl.cal ? '' : '≈'}{Math.round(camStatus.st.spl.db)} dB
          </span>
        )}
        {relayOn && cam && (relayView.has || !relayEarly) && (
          <span className={cx('ov-pill mv-relay-pill', relayEarly && 'early')} title={relayTitle} aria-label={relayTitle}>
            <Icon name={relayE2e ? 'lock' : relayEarly ? 'zap' : 'cloud'} size={11} />
            <span>{relayEarly ? 'Quick preview' : `${relayFull ? `Camera full · ${PATH_PILL.server.toLowerCase()}` : PATH_PILL.server}${relayFps}`}</span>
            {!relayEarly && relayNoSound && <span className="extra"> · no sound</span>}
          </span>
        )}
        {busyCam && (
          <span className="ov-pill mv-busy-pill" role="status" title="The camera phone’s processor is maxed out (many viewers, or Smart vision), so it sends everyone a smaller picture to keep it smooth.">
            <Icon name="gauge" size={11} />
            <span className="full">Camera phone is busy — showing a smaller picture</span>
            <span className="short" aria-hidden>Camera busy · smaller picture</span>
          </span>
        )}
        {linkState === 'connected' && (
          <span
            className={cx('ov-pill p2p', netPath === 'lan' && 'lan')}
            title={`${pathTip(streamPathOf(netPath), id, me?.role === 'parent' && !guest)}${directUnsealed ? ` ${DIRECT_UNSEALED}` : ''}`}
          >
            <Icon name={netPath === 'lan' ? 'wifi' : 'lock'} size={11} /><span>{PATH_PILL[streamPathOf(netPath) ?? 'direct']}</span>
            {directUnsealed && <span className="extra"> · without family key</span>}
          </span>
        )}
      </div>
      <div className="mv-ov-tr">
        <button className="mv-mini" onClick={() => setNight((v) => !v)} aria-pressed={night} aria-label="Night view" title="Night view"><Icon name="moon" size={16} /></button>
        {(hasVideo || relaySrc?.video) && canPip() && (
          <button className="mv-mini" onClick={() => void togglePip()} aria-pressed={pip} aria-label="Pop out the video" title="Pop out — keep watching in other apps"><Icon name="layers" size={16} /></button>
        )}
        <button className="mv-mini" onClick={fullscreen} aria-label="Fullscreen" title="Fullscreen"><Icon name="maximize" size={16} /></button>
      </div>
      {soundUi.tap && (
        <button className="mv-listen" onClick={() => listen(true)}><Icon name="volume" size={18} />Tap to hear the nursery</button>
      )}
      {(talk === 'on' || others) && (
        <div className="mv-talking" aria-live="polite">
          <span className="talk-wave" aria-hidden><i /><i /><i /><i /></span>
          {talk === 'on' ? (call ? 'You’re on video with the nursery' : 'The nursery can hear you') : `${others} ${camStatus?.st.call ? 'is on video' : 'is talking'}`}
        </div>
      )}
      <div className="mv-controls">
        <button className={cx('mv-round', soundUi.on && 'on')} onClick={() => listen(!soundUi.on)} aria-label={soundUi.on ? 'Mute nursery sound' : 'Listen'} aria-pressed={soundUi.on}>
          <Icon name={soundUi.on ? 'volume' : 'volumeOff'} size={20} /><span>{soundUi.on ? 'Sound on' : 'Listen'}</span>
        </button>
        {canAct && cam && (
          <button
            className={cx('mv-round talk', talk !== 'off' && 'on')}
            style={{ '--lvl': String(micLevel) } as React.CSSProperties}
            onPointerDown={onTalkDown}
            onPointerUp={onTalkUp}
            onPointerLeave={() => pressRef.current != null && Date.now() - pressRef.current > 450 && void stopTalk()}
            onContextMenu={(e) => e.preventDefault()}
            aria-label={talk === 'on' ? 'Stop talking' : 'Talk (tap) or hold to talk'}
            aria-pressed={talk === 'on'}
            data-tour="mv-talk"
          >
            <Icon name={talk === 'on' ? 'mic' : 'micOff'} size={22} /><span>{talk === 'on' ? 'Talking' : 'Talk'}</span>
          </button>
        )}
        {canAct && cam && (
          <button className={cx('mv-round', call && 'on')} onClick={() => void toggleCall(call?.facing ?? 'user')} aria-label={call ? 'End video' : 'Video call the nursery'} aria-pressed={!!call} data-tour="mv-call">
            <Icon name={call ? 'video' : 'videoOff'} size={20} /><span>{call ? 'End video' : 'Video'}</span>
          </button>
        )}
        {canAct && cam && (
          <button className={cx('mv-round', (sootheOpen || soothingNow) && 'on')} onClick={() => setSootheOpen((v) => !v)} aria-label="Soothing sounds">
            <Icon name="music" size={20} /><span>Soothe</span>
          </button>
        )}
      </div>
      {sootheOpen && cam && (
        <div className="mv-soothe">
          {soothingNow ? (
            <div className="row">
              <span style={{ flex: 1 }}>Playing: <b>{SOOTHE_OPTIONS.find((o) => o.id === soothingNow)?.label}</b></span>
              <Btn variant="danger" size="sm" onClick={() => soothe(false)}>Stop</Btn>
            </div>
          ) : (
            <>
              <div className="soothe-grid">
                {SOOTHE_OPTIONS.map((o) => (
                  <button key={o.id} className={cx('soothe-opt', sootheKind === o.id && 'sel')} onClick={() => setSootheKind(o.id)}>
                    <b>{o.label}</b><small>{o.sub}</small>
                  </button>
                ))}
              </div>
              <div className="row" style={{ marginTop: 10 }}>
                <Segmented label="Duration" options={[{ value: '15', label: '15m' }, { value: '30', label: '30m' }, { value: '60', label: '1h' }]} value={String(sootheMin)} onChange={(v) => setSootheMin(Number(v))} />
                <span className="spacer" />
                <Btn variant="solid" size="sm" icon="play" onClick={() => soothe(true)}>Play in nursery</Btn>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );

  /* ---------------------------------------------------------- now card */
  const nowCard = (
    <div className={cx('card mv-status', `tone-${info.tone}`)} data-tour="mv-status">
      <div className="mvs-head">
        <MoodGlyph mood={state as Mood} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="mvs-state">{nursery.baby ? `${nursery.baby} · ` : ''}{info.label}</div>
          <div className="faint" style={{ fontSize: 12.5 }}>
            {camStatus && state !== 'unknown' && state !== 'offline' ? `${info.sub} · for ${fmtAgo(now - camStatus.since)}` : info.sub}
          </div>
        </div>
        {camStatus && state !== 'offline' && (
          <span className={cx('ai-badge', camStatus.st.model === 'ready' && 'on')} title={camStatus.st.model === 'ready' ? 'Smart sound detection is on' : 'Basic cry detection'}>
            <Icon name="ear" size={12} />{camStatus.st.model === 'ready' ? 'Smart ears' : camStatus.st.model === 'loading' ? 'Ears loading' : 'Basic ears'}
          </span>
        )}
      </div>
      {camStatus && state !== 'unknown' && state !== 'offline' && (
        <>
          <div className="mv-hearing" data-tour="mv-hearing">
            <div className="mv-sect-title" style={{ marginBottom: 6 }}>Hearing now</div>
            {hearing.length === 0 ? (
              <div className="faint" style={{ fontSize: 13 }}>{camStatus.st.model === 'ready' ? 'Quiet — nothing in particular' : 'Listening for crying and loud sounds'}</div>
            ) : (
              hearing.map(([c, v]) => (
                <div key={c} className={cx('hear-row', `t-${SOUND_INFO[c].tone}`)}>
                  <Icon name={SOUND_INFO[c].icon} size={14} />
                  <span>{SOUND_INFO[c].label}</span>
                  <i style={{ width: `${Math.max(4, v)}%` }} />
                  <b className="mono">{v}%</b>
                </div>
              ))
            )}
          </div>
          {camStatus.st.scene?.baby && (
            <div className="mv-scene" data-tour="mv-scene">
              <Icon name="sparkles" size={14} />
              <span>
                {[
                  camStatus.st.scene.posture ? { lying: 'Lying down', sitting: 'Sitting up', standing: 'Standing' }[camStatus.st.scene.posture] : 'In view',
                  camStatus.st.scene.where && (camStatus.st.scene.where === 'Crib' ? 'in the crib' : `in the ${camStatus.st.scene.where}`),
                  camStatus.st.scene.holding && `holding ${/^[aeiou]/i.test(camStatus.st.scene.holding) ? 'an' : 'a'} ${camStatus.st.scene.holding}`,
                  camStatus.st.scene.adult && 'someone is with them',
                ].filter(Boolean).join(' · ')}
              </span>
              <small className="faint">smart vision · beta</small>
            </div>
          )}
          {camStatus.st.scene?.near?.length ? (
            <div className="banner warn" style={{ marginTop: 8 }}>
              <Icon name="alert" size={15} />
              <span>Within reach: {camStatus.st.scene.near.join(', ')}</span>
            </div>
          ) : null}
          <div className="mvs-meters">
            <label><span>Sound · last 2 min</span><Sparkline values={levelHist} max={45} /></label>
            <label><span>Motion</span><Meter value={camStatus.st.motion} max={100} tone={camStatus.st.motion > 35 ? 'amber' : 'green'} /></label>
          </div>
          <div className="mvs-chips">
            {camStatus.st.light < 35 && <Pill tone="info" icon="moon">Dark room — try Night view</Pill>}
            {camStatus.st.battery != null && (
              <Pill tone={camStatus.st.battery <= 20 && !camStatus.st.charging ? 'live' : 'neutral'} icon="battery">
                {camStatus.st.battery}%{camStatus.st.charging ? ' · charging' : ''}
              </Pill>
            )}
            {soothingNow && <Pill tone="accent" icon="music">{SOOTHE_OPTIONS.find((o) => o.id === soothingNow)?.label}</Pill>}
          </div>
        </>
      )}
      {cams.length > 1 && (
        <div className="mvs-cams">
          {cams.map((c) => (
            <button key={c.sid} className={cx('cam-chip', c.sid === camSid && 'sel')} onClick={() => setCamSid(c.sid)}>
              <Icon name="video" size={13} />{c.dn}
            </button>
          ))}
        </div>
      )}
      {cam && (
        <div className="row" style={{ marginTop: 10, gap: 8, flexWrap: 'wrap' }}>
          <Segmented label="Quality" options={[{ value: 'hd', label: 'HD' }, { value: 'sd', label: 'Data saver' }, { value: 'audio', label: 'Audio only' }]} value={quality} onChange={(v) => setQ(v as Quality)} />
          {canAct && <Btn variant="subtle" size="sm" icon="flip" onClick={() => sockRef.current?.send({ t: 'cmd', to: cam.sid, c: 'flip' })}>Flip nursery camera</Btn>}
          <span className="faint" style={{ fontSize: 12 }}>{cam.dn} · started by {cam.by}</span>
        </div>
      )}
    </div>
  );

  /* -------------------------------------------------------- alert stack */
  const alertStack = top && (
    <div className="mv-alerts" role="alert" aria-live="assertive">
      {[top, ...alerts.filter((a) => a !== top && !a.ended).slice(0, 1)].map((a) => {
        const ai = alertInfo(a.cat);
        return (
          <div key={a.key} className={cx('mv-alert', `t-${ai.tone}`, !a.ended && !a.acked && 'ringing', a.ended && 'ended')}>
            <span className="mv-alert-icon"><Icon name={ai.icon} size={20} /></span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <b>{a.ended ? a.title.replace(' is crying', ' settled').replace(' is fussing', ' settled') : a.title}</b>
              <div style={{ fontSize: 12.5 }}>
                {a.ended
                  ? `${a.secs ? `After ${fmtDur(a.secs)} · ` : ''}${fmtTime(a.ended)}`
                  : a.acked
                    ? `${a.acked === 'You' ? 'You are' : `${a.acked} is`} checking on it · ${fmtAgo(now - a.at)} ago`
                    : `${fmtAgo(now - a.at)} ago · no one has responded yet`}
              </div>
            </div>
            {!a.ended && !a.acked && canAct && <Btn variant="solid" size="sm" icon="heart" onClick={() => ack(a)}>I’m on it</Btn>}
            {!a.ended && canAct && cam && talk === 'off' && (a.cat === 'cry' || a.cat === 'fuss') && <Btn variant="soft" size="sm" icon="mic" onClick={() => void startTalk()}>Talk</Btn>}
            {!a.ended && canAct && cam && !soothingNow && (a.cat === 'cry' || a.cat === 'fuss') && <Btn variant="soft" size="sm" icon="music" onClick={() => setSootheOpen(true)}>Soothe</Btn>}
            {!a.ended && a.cat !== 'alarm' && <Btn variant="subtle" size="sm" onClick={() => { cuesRef.current.snooze(a.cat, 5); dismiss(a.key); push(`${alertInfo(a.cat).label} alerts snoozed for 5 min on this device`, { icon: 'bell' }); }}>Snooze 5m</Btn>}
            {(a.ended || !canAct) && <button className="iconbtn" onClick={() => dismiss(a.key)} aria-label="Dismiss"><Icon name="x" size={15} /></button>}
          </div>
        );
      })}
    </div>
  );

  const takeover = alarmTakeover && (
    <div className="mv-takeover" role="alertdialog" aria-label="Alarm in the nursery">
      <Icon name="siren" size={44} />
      <h2>Alarm sounding in the nursery</h2>
      <p>The camera hears a smoke or carbon-monoxide alarm pattern. Check on {baby} now.</p>
      <div className="row" style={{ gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
        {canAct ? <Btn variant="solid" size="lg" icon="heart" onClick={() => ack(alarmTakeover)}>I’m on it</Btn> : null}
        <Btn variant="soft" size="lg" onClick={() => dismiss(alarmTakeover.key)}>Dismiss on this device</Btn>
      </div>
    </div>
  );

  /* ------------------------------------------------------------- care */
  const runningSleep = trackSnap.running.find((r) => r.kind === 'sleep');
  const openTrack = (kind: TrackKind) => {
    setView('track');
    setTrackOpen({ kind, n: Date.now() });
  };
  const quickLogs = canAct && (
    <div className="card card-pad mv-quick" data-tour="mv-log">
      <div className="row" style={{ alignItems: 'center' }}>
        <div className="mv-sect-title" style={{ margin: 0, flex: 1 }}>Quick log</div>
        <button className="linkish" onClick={() => setView('track')}>Open the tracker</button>
      </div>
      <div className="quick-grid">
        <button onClick={() => openTrack('bottle')}><Icon name="bottle" size={17} />Bottle</button>
        <button onClick={() => openTrack('breast')}><Icon name="breast" size={17} />Breast</button>
        <button onClick={() => openTrack('diaper')}><Icon name="diaper" size={17} />Diaper</button>
        <button onClick={() => {
          if (!runningSleep) return openTrack('sleep');
          tracker.put(stopTimer(runningSleep, Date.now()));
          push(`${baby} woke up — sleep logged`, { icon: 'sun', duration: 2000 });
        }}><Icon name={runningSleep ? 'sun' : 'moon'} size={17} />{runningSleep ? 'Woke up' : 'Sleep'}</button>
      </div>
    </div>
  );

  const timeline = (
    <div className="card card-pad" data-tour="mv-timeline">
      <div className="mv-sect-title">Last 24 hours</div>
      <TimelineStrip tl={tl} />
      <div className="today-grid">
        <div><b>{today.cries}</b><span>cry episodes{today.cryMin ? ` · ${today.cryMin} min` : ''}</span></div>
        <div><b>{today.calmH}</b><span>calm (camera on)</span></div>
        <div><b>{today.coughs}</b><span>coughing spells</span></div>
        <div><b>{today.lastFeed ?? '—'}</b><span>last fed</span></div>
        <div><b>{today.lastDiaper ?? '—'}</b><span>last diaper</span></div>
        <div><b>{today.awake}</b><span>happy wake-ups</span></div>
      </div>
      {today.sleeping && <div className="banner info" style={{ marginTop: 10 }}><Icon name="moon" size={15} />Logged asleep since {today.sleeping}</div>}
    </div>
  );

  const activity = (
    <div className="card mv-activity" data-tour="mv-activity">
      <div className="card-head"><Icon name="activity" size={15} /><h3>Activity log</h3></div>
      <div className="log-filters" role="tablist" aria-label="Filter the log">
        {([['all', 'All'], ['baby', 'Baby'], ['alerts', 'Alerts'], ['care', 'Care'], ['room', 'Room & camera']] as [LogFilter, string][]).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={logFilter === k} className={cx('log-filter', logFilter === k && 'sel')} onClick={() => setLogFilter(k)}>{l}</button>
        ))}
      </div>
      <div className="mv-log-list">
        {visibleLog.length === 0 && <div className="faint" style={{ padding: 16, fontSize: 13 }}>Nothing here yet — cries, coughs, wake-ups, feeds and notes show up as they happen.</div>}
        {visibleLog.map((row) =>
          'day' in row ? (
            <div key={`d-${row.day}`} className="mv-log-day">{row.day}</div>
          ) : (
            <div key={row.e.id} className={cx('mv-log', `k-${row.e.kind}`)}>
              <span className={cx('log-ic', `t-${logMeta(row.e.kind).tone}`)}><Icon name={logMeta(row.e.kind).icon} size={13} /></span>
              <span className="mv-log-msg">
                {row.e.msg}
                {row.e.by && CARE.has(row.e.kind) ? <span className="faint"> · {row.e.by}</span> : null}
                {row.e.conf ? <span className="faint"> · {row.e.conf}% sure</span> : null}
              </span>
              <span className="mono faint">{fmtTime(row.e.at)}</span>
            </div>
          ),
        )}
      </div>
    </div>
  );

  /* --------------------------------------------------------- settings */
  const alertsCard = (
    <AlertsCard
      pushOn={pushOn}
      pushNote={
        !pushSupported()
          ? 'This browser can’t alert in the background — keep this page open.'
          : needsHomeScreen()
            ? 'iPhone: Share → Add to Home Screen, open it from there, then turn this on.'
            : 'Even when Stream Studio is closed or the phone is locked.'
      }
      pushPrefs={pushPrefs}
      cues={cues}
      onPushOn={(v) => void (v ? enablePush() : disablePush())}
      onPushPrefs={setAllPushPrefs}
      onCues={updateCues}
      onTest={() => sockRef.current?.send({ t: 'push_test' })}
      onPreview={(c) => cuesRef.current.preview(c, ROOM_ALERTS.has(c) ? alertInfo(c).label : soundHeadline(c as SoundCat, nursery.baby))}
      more={
        <>
          <label className="al-row">
            <Toggle size="sm" on={keepAwake} onChange={setKeepAwake} label="Keep screen on" />
            <span><b>Keep this screen on</b><small>Bedside view does this for you.</small></span>
          </label>
          <label className="al-row">
            <Toggle size="sm" on={silentHere} onChange={(v) => { setSilentHere(v); writeFlag(`ds-monitor-silent-${id}`, v); }} label="Silent alerts on this device" />
            <span><b>Silent here</b><small>Vibrate and screen only — for a phone kept in the nursery.</small></span>
          </label>
          <label className="al-row">
            <Toggle size="sm" on={hearWhileTalking} onChange={(v) => { setHearWhileTalking(v); writeFlag('ds-monitor-hear-while-talking', v); }} label="Hear the nursery while talking" />
            <span><b>Hear the nursery while I talk</b><small>Headphones only — otherwise the phones can howl.</small></span>
          </label>
        </>
      }
    />
  );

  const lastLine = [...log].reverse().find((e) => BEDSIDE_KINDS.has(e.kind)) ?? null;
  const bedside = view === 'bedside' && (
    <BedsideView
      stream={(videoRef.current?.srcObject as MediaStream | null) ?? null}
      baby={baby}
      state={{ label: info.label, tone: info.tone, sub: info.sub }}
      db={camStatus?.st.spl && state !== 'offline' && state !== 'unknown' ? camStatus.st.spl.db : null}
      approx={!camStatus?.st.spl?.cal}
      last={lastLine ? { text: lastLine.msg.split(' · ')[0], at: lastLine.at } : null}
      alert={
        top && !top.ended
          ? {
              title: top.title,
              icon: alertInfo(top.cat).icon,
              tone: alertInfo(top.cat).tone,
              ringing: !top.acked,
              sub: top.acked ? `${top.acked === 'You' ? 'You are' : `${top.acked} is`} checking on it` : 'No one has responded yet',
            }
          : null
      }
      muted={!soundUi.on}
      canAct={canAct}
      talking={talk === 'on'}
      wake={wake}
      onListen={(on) => listen(on)}
      onTalkDown={onTalkDown}
      onTalkUp={onTalkUp}
      onAck={() => top && ack(top)}
      onExit={() => setView('monitor')}
    />
  );

  return (
    <div className={cx('mv-page fade-in', `mode-${view}`)}>
      {bedside}
      {takeover}
      <div className="mv-top">
        {!guest && <button className="iconbtn" onClick={() => nav.nursery(id)} aria-label="Back"><Icon name="arrowLeft" size={17} /></button>}
        <div className="mv-top-id" style={{ flex: 1, minWidth: 0 }}>
          <div className="mv-title">{nursery.name}{guest && <span className="pill-guest sm">Guest</span>}</div>
          <div className="faint" style={{ fontSize: 12 }}>
            {sock === 'connected' ? `${getDevice().name} · ${me ? ROLE_INFO[me.role].label : ''}` : sock === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'}
          </div>
        </div>
        <div className="mv-views" role="radiogroup" aria-label="Layout" data-tour="mv-views">
          <button role="radio" aria-checked={view === 'monitor'} className={cx(view === 'monitor' && 'sel')} onClick={() => setView('monitor')} title="Monitor — the picture and what needs you">
            <Icon name="video" size={15} /><span>Monitor</span>
          </button>
          <button role="radio" aria-checked={view === 'track'} className={cx(view === 'track' && 'sel')} onClick={() => setView('track')} title="Tracker — feeds, diapers, sleep, growth and what’s next">
            <Icon name="bottle" size={15} /><span>Tracker</span>
          </button>
          <button role="radio" aria-checked={view === 'all'} className={cx(view === 'all' && 'sel')} onClick={() => setView('all')} title="Everything — sleep, sound level, logs and settings">
            <Icon name="grid" size={15} /><span>All</span>
          </button>
          <button role="radio" aria-checked={false} onClick={() => setView('bedside')} title="Bedside — a dark nightstand view that dims itself">
            <Icon name="moon" size={15} /><span>Bedside</span>
          </button>
        </div>
        <button
          type="button"
          className="iconbtn mv-invite"
          onClick={() => openInvite(id)}
          data-tour="mv-invite"
          aria-label={`${me?.role === 'parent' && !guest ? 'Invite and people' : 'People'} (${viewers.length} watching)`}
          title={me?.role === 'parent' && !guest ? 'Invite family — add someone or share a link' : 'Who’s watching'}
        >
          <Icon name={me?.role === 'parent' && !guest ? 'userPlus' : 'users'} size={17} />
          {viewers.length > 0 && <span className="mv-invite-badge" aria-hidden>{viewers.length}</span>}
        </button>
        <HelpButton />
      </div>
      {alertStack}
      {sock === 'reconnecting' && sockNote === CLOSE_TEXT.mfa_required && (
        <div className="banner warn" role="alert">
          <Icon name="lock" size={15} />
          <span style={{ flex: 1 }}>Your nursery asks for the code from your authenticator app before this device reconnects — until then, the room’s alerts can’t reach it.</span>
          <Btn variant="soft" size="sm" onClick={() => void stepUp().then((ok) => ok && sockRef.current?.reconnect())}>Enter code</Btn>
        </div>
      )}
      {sock !== 'connected' && sock !== 'closed' && linkState === 'connected' && (
        <div className={cx('banner mv-offline', netPath === 'lan' ? 'info' : 'warn')}>
          <Icon name="wifi" size={15} />
          <span>
            {netPath === 'lan'
              ? 'No internet — still connected to the camera over your home Wi-Fi. The picture, sound and alerts on this screen keep working; phones away from home get alerts again when the internet is back.'
              : 'Reconnecting to the nursery — the live picture is still coming through.'}
          </span>
        </div>
      )}
      {near && (
        <div className="banner info mv-near">
          <Icon name="volume" size={15} />
          <span style={{ flex: 1 }}>
            This phone is close enough to the camera to cause feedback. The nursery’s sound pauses here while you talk, and alert sounds on this phone are silent (vibrate and screen only) so they don’t reach the baby.
          </span>
          <Btn variant="subtle" size="sm" onClick={() => setNear(false)}>I moved away</Btn>
        </div>
      )}
      <div className={cx('mv-grid', wide && 'wide')}>
        <div className="mv-col">
          {(view !== 'track' || cam) && stage}
          {view !== 'track' && nowCard}
          {view !== 'track' && quickLogs}
        </div>
        <div className="mv-col">
          {view === 'track' ? (
            <TrackerPanel
              nid={id}
              sync={tracker}
              baby={settings.baby ?? null}
              babyName={baby}
              tz={settings.tz}
              me={me ? (me.label ? `${me.name} (${me.label})` : me.name) : 'Me'}
              canLog={canAct}
              isParent={me?.role === 'parent' && !guest}
              guest={!!guest}
              open={trackOpen}
              onSaveBaby={(b) => sockRef.current?.send({ t: 'settings', baby: b })}
              push={push}
            />
          ) : (
          <>
          <SafetyCard
            incidents={incidents}
            duty={duty}
            me={me}
            status={camStatus && state !== 'offline' ? camStatus.st : null}
            online={!!cam && state !== 'offline' && state !== 'unknown'}
            zones={camZones}
            log={log}
            linkState={linkState}
            relayOn={relayOn}
            baby={baby}
            tz={settings.tz}
            onAck={ackIncident}
            onResolve={resolveIncident}
            onDuty={(on) => sockRef.current?.send({ t: 'duty', on, hours: 12 })}
            onZones={() => (hasVideo || relaySrc?.video ? setZoneEdit(true) : push('Wait for the live picture, then mark the zones', { icon: 'info' }))}
            compact={view === 'monitor'}
          />
          {view === 'monitor' ? (
            <button className="mv-more" onClick={() => setView('all')}>
              <Icon name="grid" size={15} />
              <span>Sleep, sound level, activity log, alerts &amp; people</span>
              <Icon name="chevronRight" size={15} />
            </button>
          ) : (
          <>
          <WeekCard query={query} baby={baby} />
          <SleepCard query={query} sleep={sleep} tz={settings.tz} baby={baby} hasCrib={camZones.some((z) => z.kind === 'crib')} tracking={settings.sleepTracking !== false} onOpenReport={(session) => setReport({ session })} />
          <SoundLevelCard query={query} dev={cam?.dev ?? null} spl={camStatus?.st.spl} online={!!cam && state !== 'offline' && state !== 'unknown'} liveMinutes={liveMinutes} tz={settings.tz} machineCheck={settings.machineCheck !== false} />
          {timeline}
          {activity}
          {alertsCard}
          {!guest && (
            <NurserySettings
              nid={id}
              nurseryName={nursery.name}
              role={me?.role ?? null}
              settings={settings}
              send={(msg) => sockRef.current?.send(msg)}
              push={push}
              people={{ summary: shareSummary(share), onInvite: () => openInvite(id) }}
              query={query}
            />
          )}
          <PeopleCard
            me={me}
            guest={!!guest}
            viewers={viewers}
            share={share}
            send={(msg) => sockRef.current?.send(msg)}
            onInvite={(tab) => openInvite(id, tab)}
            nid={id}
            nursery={{ name: nursery.name, baby }}
            rotated={rotated}
            onRotatedDone={() => setRotated(null)}
            say={(text) => push(text, { icon: 'check' })}
            onLeave={() => {
              sockRef.current?.send({ t: 'bye' });
              onLeave?.();
            }}
          />
          </>
          )}
          </>
          )}
        </div>
      </div>
      {report && (
        <ReportSheet
          query={query}
          session={report.session}
          tz={settings.tz}
          baby={baby}
          canDelete={me?.role === 'parent'}
          onDelete={(session) => sockRef.current?.send({ t: 'sleep_delete', session })}
          onClose={() => setReport(null)}
          push={push}
        />
      )}
      {zoneEdit && cam && (
        <ZoneEditor stream={(videoRef.current?.srcObject as MediaStream | null) ?? null} zones={camZones} onSave={saveZones} onClose={() => setZoneEdit(false)} babyName={nursery.baby} />
      )}
      <p className="mv-disclaimer">
        Live only — nothing is recorded or stored. Sound detection runs on the camera phone. Not a medical device: it doesn’t monitor breathing or safe sleep.
      </p>
    </div>
  );
}

/* ---------------------------------------------------------------- bits */

function Sparkline({ values, max }: { values: number[]; max: number }) {
  const w = 160;
  const h = 28;
  if (values.length < 2) return <div className="spark spark-empty" />;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - (Math.min(max, v) / max) * (h - 2) - 1}`).join(' ');
  const last = values[values.length - 1];
  return (
    <svg className={cx('spark', last > 24 ? 'hi' : last > 12 ? 'mid' : 'lo')} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-label={`Sound level now ${last} dB above the room`}>
      <polyline points={pts} fill="none" />
    </svg>
  );
}

function TimelineStrip({ tl }: { tl: TimelineBucket[] }) {
  const end = Math.floor(Date.now() / BUCKET_MS) * BUCKET_MS;
  const start = end - 24 * 3600_000 + BUCKET_MS;
  const map = new Map(tl.map((b) => [b[0], b[1]]));
  const cells: number[] = [];
  for (let t = start; t <= end; t += BUCKET_MS) cells.push(map.get(t) ?? 0);
  const marks = [0, 6, 12, 18].map((h) => {
    const t = start + h * 3600_000;
    return { left: `${(h / 24) * 100}%`, label: new Date(t).toLocaleTimeString([], { hour: 'numeric' }) };
  });
  return (
    <div className="tl-wrap" aria-label="Calm, awake, fussing and crying over the last 24 hours">
      <div className="tl-strip">
        {cells.map((r, i) => <i key={i} className={`r${r}`} />)}
      </div>
      <div className="tl-marks">
        {marks.map((m) => <span key={m.left} style={{ left: m.left }}>{m.label}</span>)}
        <span style={{ right: 0 }}>now</span>
      </div>
      <div className="tl-legend">
        <span><i className="r1" />Calm</span><span><i className="r2" />Awake / stirring</span><span><i className="r3" />Noisy</span><span><i className="r4" />Fussing</span><span><i className="r5" />Crying</span><span><i className="r0" />Camera off</span>
      </div>
    </div>
  );
}

type LogRow = { day: string } | { e: MonLog };

function filterLog(log: MonLog[], f: LogFilter): LogRow[] {
  const keep = (e: MonLog) =>
    f === 'all' ||
    (f === 'baby' && BABY_KINDS.has(e.kind)) ||
    (f === 'alerts' && (e.sev ? e.sev === 'urgent' || e.sev === 'warn' : ['cry', 'fuss', 'cough', 'alarm', 'crash', 'loud', 'offline', 'battery', 'noise'].includes(e.kind))) ||
    (f === 'care' && (e.sev === 'care' || CARE.has(e.kind) || e.kind === 'ack')) ||
    (f === 'room' && (ROOM_KINDS.has(e.kind) || (SOUND_SET.has(e.kind) && !BABY_KINDS.has(e.kind))));
  const rows: LogRow[] = [];
  let lastDay = '';
  for (const e of log.slice().reverse()) {
    if (!keep(e)) continue;
    const d = dayLabel(e.at);
    if (d !== lastDay) {
      rows.push({ day: d });
      lastDay = d;
    }
    rows.push({ e });
    if (rows.length > 160) break;
  }
  return rows;
}

function summarize(log: MonLog[], tl: TimelineBucket[]) {
  const dayAgo = Date.now() - 24 * 3600_000;
  const recent = log.filter((l) => l.at >= dayAgo);
  const last = (k: MonLog['kind']) => {
    const e = [...recent].reverse().find((l) => l.kind === k);
    return e ? fmtTime(e.at) : null;
  };
  const lastSleep = [...recent].reverse().find((l) => l.kind === 'sleep' || l.kind === 'wake');
  const calmMin = tl.filter((b) => b[0] >= dayAgo && b[1] === 1).length * 5;
  const crySecs = recent.filter((l) => l.kind === 'cry_end').reduce((s, l) => s + (l.secs ?? 0), 0);
  return {
    cries: recent.filter((l) => l.kind === 'cry').length,
    cryMin: Math.round(crySecs / 60),
    coughs: recent.filter((l) => l.kind === 'cough').length,
    awake: recent.filter((l) => l.kind === 'babble' || l.kind === 'laugh').length,
    calmH: calmMin >= 60 ? `${Math.floor(calmMin / 60)}h ${calmMin % 60}m` : `${calmMin}m`,
    lastFeed: last('feed'),
    lastDiaper: last('diaper'),
    sleeping: lastSleep?.kind === 'sleep' ? fmtTime(lastSleep.at) : null,
  };
}
