// What a person can choose for how the Director talks (docs/features/simple-creation.md § Preferences). Kept apart
// from voice.ts, which re-exports it: the account's preference store (services/comicVoicePrefs.ts) is synced on every
// page's first load (services/cloudSync.ts), and validating a stored choice must not bring the whole voice module (the
// profiles, the fold, the age reading) into that first load.

/** What a person can choose (Settings, ⋯ menu, "talk simpler"). Young is never a choice: it is who the creator is. */
export type VoiceChoice = 'simple' | 'balanced' | 'detailed';
export const VOICE_CHOICES: readonly VoiceChoice[] = ['simple', 'balanced', 'detailed'];

export const isVoiceChoice = (v: unknown): v is VoiceChoice => typeof v === 'string' && (VOICE_CHOICES as readonly string[]).includes(v);
