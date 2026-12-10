// The Table read's voice provider (TR-1; docs/features/table-read.md): one line, acted, in one prebuilt voice. One small
// module so another provider can take its place later; there is no second one now.
//
// Gemini text-to-speech through its REST generateContent (responseModalities AUDIO, a prebuilt voice), on the comic's
// Gemini key (keys.ts: the platform's for DreamStream's allowance, the person's own for an own-key account). The
// direction goes in front of the words ("Whisper, quietly and close: …"), the way the provider's guide directs a
// single speaker; the provider detects the language from the words. The answer is base64 PCM (or a WAV) and its usage.
//
// Errors are sorted for the run: transient (429, 5xx, a dropped connection, a time-out) are retried with back-off;
// anything else (a refused line, a bad key) is not.

import { GEMINI_BASE_URL } from '../../config.js';
import { ttsModelFromEnv } from '../../../../shared/comic/capabilities.js';
import { TTS_MODEL_DEFAULT } from '../../../../shared/comic/priceBook.js';
import { StudioError } from '../types.js';

/** The voice model (COMIC_TTS_MODEL overrides; read per call, never at import). The same rule sets caps.tableReadModel,
 *  so the sheet quotes the model the server records with. */
export const ttsModel = (env: Record<string, string | undefined> = process.env): string => ttsModelFromEnv(env) ?? TTS_MODEL_DEFAULT;

/** One line to voice. */
export interface VoiceRequest {
  text: string;
  direction: string;
  voice: string;
  model: string;
  key: string;
  signal?: AbortSignal;
}

/** One voiced line: its audio bytes and mime type, and the tokens it used (when the provider says). */
export interface VoiceResult {
  audio: Buffer;
  mime: string;
  promptTokens?: number;
  audioTokens?: number;
}

/** A failed call: `transient` when trying again may work. */
export class VoiceError extends Error {
  constructor(
    message: string,
    readonly transient: boolean,
    readonly status?: number
  ) {
    super(message);
    this.name = 'VoiceError';
  }
}

/** How long one line may take before it is given up on (a long caption still comes back well inside this). */
export const VOICE_TIMEOUT_MS = 60_000;

/** The words the provider reads: the direction, then the line itself. */
export const voicePrompt = (direction: string, text: string): string => `${direction.trim().replace(/[.:;]+$/, '')}: ${text.trim()}`;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Pull the audio and usage out of a generateContent answer (exported for tests). */
export const parseVoiceAnswer = (json: unknown): VoiceResult => {
  const candidates = isObject(json) && Array.isArray(json.candidates) ? json.candidates : [];
  const first = isObject(candidates[0]) ? candidates[0] : {};
  const parts = isObject(first.content) && Array.isArray(first.content.parts) ? first.content.parts : [];
  const inline = parts.map((p) => (isObject(p) ? (p.inlineData ?? p.inline_data) : undefined)).find((d) => isObject(d) && typeof d.data === 'string') as
    | { data: string; mimeType?: string; mime_type?: string }
    | undefined;
  if (!inline) {
    const reason = typeof first.finishReason === 'string' ? first.finishReason : isObject(json) && isObject(json.promptFeedback) ? String(json.promptFeedback.blockReason || '') : '';
    throw new VoiceError(reason ? `The voice model declined this line (${reason.toLowerCase()}).` : 'The voice model sent no audio.', false);
  }
  const usage = isObject(json) && isObject(json.usageMetadata) ? json.usageMetadata : {};
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);
  const audio = Buffer.from(inline.data, 'base64');
  if (!audio.length) throw new VoiceError('The voice model sent no audio.', false);
  return {
    audio,
    mime: String(inline.mimeType ?? inline.mime_type ?? 'audio/L16;codec=pcm;rate=24000'),
    ...(num(usage.promptTokenCount) !== undefined ? { promptTokens: num(usage.promptTokenCount) } : {}),
    ...(num(usage.candidatesTokenCount) !== undefined ? { audioTokens: num(usage.candidatesTokenCount) } : {})
  };
};

/** Voice one line. `fetchImpl` is the test seam (never a real call in tests). */
export async function voiceLine(req: VoiceRequest, fetchImpl: typeof fetch = fetch): Promise<VoiceResult> {
  if (req.signal?.aborted) throw new StudioError('CANCELLED', 'Stopped.', { status: 499 });
  const timeout = AbortSignal.timeout(VOICE_TIMEOUT_MS);
  const signal = req.signal ? AbortSignal.any([req.signal, timeout]) : timeout;
  const url = `${GEMINI_BASE_URL}/v1beta/models/${encodeURIComponent(req.model)}:generateContent`;
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': req.key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: voicePrompt(req.direction, req.text) }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: req.voice } } } }
      }),
      signal
    });
  } catch (err) {
    if (req.signal?.aborted) throw new StudioError('CANCELLED', 'Stopped.', { status: 499 });
    throw new VoiceError(timeout.aborted ? 'The voice model took too long.' : 'The voice model could not be reached.', true);
  }
  if (!res.ok) {
    const transient = res.status === 429 || res.status >= 500;
    throw new VoiceError(res.status === 401 || res.status === 403 ? 'The Gemini key was refused.' : `The voice model answered ${res.status}.`, transient, res.status);
  }
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new VoiceError('The voice model sent an answer that could not be read.', true);
  }
  return parseVoiceAnswer(json);
}
