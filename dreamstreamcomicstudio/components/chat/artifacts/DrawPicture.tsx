import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Download, Image as ImageIcon, Pencil } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import type { ApiError } from '../../../services/apiClient';
import { userFacingErrorMessage } from '../../../services/apiErrors';
import { API_KEYS_CHANGED } from '../../../services/apiKeys';
import { isFreeOnly } from '../../../services/freeOnlyMode';
import { downloadStandalone, loadStandaloneRoute, renderStandalone, reopenStandalone } from '../../../services/standaloneImages';
import { defaultImageModelId, getImageModel } from '../../../shared/comic/models';
import { DEFAULT_WORKSPACE_SIZE, IMAGE_PROMPT_LIMIT, IMAGE_RATIOS, standaloneModelId, type ImageFormatChoice, type SavedStandaloneImage, type StandaloneRoute } from '../../../shared/standaloneImage';
import { cn } from '../../../lib/utils';
import { openApiKeysLink } from '../../account/accountNav';
import { Button } from '../../ds/Button';
import { Field } from '../../ds/Field';
import { Textarea } from '../../ds/Input';
import { useImagePrice } from '../../images/ImagePrice';
import { API_KEYS_HREF } from '../../usage/links';
import { FOCUS_RING, INK, RADIUS_PANEL, TONE_TEXT, WIDGET_LABEL } from '../studioDesign';

// A new picture asked for in the chat: the words that will be sent, what it costs, and one press that draws it. It is
// the Images page's own path (the same model, price, keys and saved pictures); nothing is drawn or spent before the press.

/** What stands in the way, in words, with whether the keys page is where it is put right. */
interface Issue {
  words: string;
  keys?: boolean;
}

const KEYS_ISSUES: Record<string, string> = {
  IMAGE_KEY_MISSING: 'Pictures here use your own image key. Add a Gemini or OpenRouter key and come back.',
  IMAGE_KEY_INVALID: 'Your image key was refused. Check it or add another one.',
  IMAGE_KEY_EXHAUSTED: 'Your OpenRouter key has reached its limit. Raise it or add credit there.',
  IMAGE_MODEL_ACCESS_DENIED: 'Your image key cannot use this picture model yet. Check what the key may use.',
  MODEL_NOT_ALLOWED_FOR_PLAN: 'This picture model is not part of your included usage. Your own key can draw it.'
};

const issueOf = (err: unknown, fallback: string): Issue => {
  const code = (err as ApiError)?.code || '';
  if (KEYS_ISSUES[code]) return { words: KEYS_ISSUES[code], keys: true };
  if (code === 'IMAGE_ROUTE_CHANGED') return { words: 'Who draws it changed a moment ago. Check the price again, then draw it.' };
  return { words: userFacingErrorMessage(err, fallback) };
};

const newRequestId = (): string => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');

export interface DrawPictureProps {
  prompt: string;
  aspect?: string;
  /** A picture this card already drew, by its id in the person's saved pictures. */
  saved?: { imageId: string; createdAt: string };
  onSaved: (image: { imageId: string; createdAt: string }) => void;
}

const DrawPicture: React.FC<DrawPictureProps> = ({ prompt, aspect, saved, onSaved }) => {
  const userId = useAuth()?.user?.id;
  const [words, setWords] = useState(prompt);
  const [route, setRoute] = useState<StandaloneRoute | null>(null);
  /** Free only is on and no free model draws: the press then says it is a paid one. */
  const [paidRequired, setPaidRequired] = useState(false);
  const [issue, setIssue] = useState<Issue | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [image, setImage] = useState<SavedStandaloneImage | null>(null);
  const [again, setAgain] = useState(false);
  const priceId = useId();
  const requestId = useRef<string | undefined>(undefined);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const spec = getImageModel(defaultImageModelId())!;
  const model = standaloneModelId(spec);
  const format: ImageFormatChoice = (IMAGE_RATIOS as readonly string[]).includes(aspect || '') ? (aspect as ImageFormatChoice) : 'auto';
  const price = useImagePrice({ userId: userId || '', route, size: DEFAULT_WORKSPACE_SIZE, refs: 0 });
  const showing = image && !again;
  const wanted = saved?.imageId;

  // A saved picture is opened by its id: the address it had when it was drawn has run out by now.
  const reopen = useCallback(async () => {
    if (!wanted) return;
    try {
      const fresh = await reopenStandalone({ imageId: wanted, imageUrl: '', createdAt: '' });
      if (mounted.current) setImage(fresh);
    } catch (err) {
      if (mounted.current) setIssue(issueOf(err, 'This picture could not be opened. It is on your Images page.'));
    }
  }, [wanted]);
  useEffect(() => {
    if (wanted && image?.imageId !== wanted) void reopen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, reopen]);

  // Who draws it and what it costs, asked once, and again when the keys change.
  const needsRoute = Boolean(userId) && (!wanted || again);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    const changed = () => setAsked((n) => n + 1);
    window.addEventListener(API_KEYS_CHANGED, changed);
    window.addEventListener('dreamstream:freeOnly:changed', changed);
    return () => {
      window.removeEventListener(API_KEYS_CHANGED, changed);
      window.removeEventListener('dreamstream:freeOnly:changed', changed);
    };
  }, []);
  useEffect(() => {
    if (!needsRoute || !userId) return;
    const controller = new AbortController();
    loadStandaloneRoute(userId, model, controller.signal).then(
      (value) => {
        if (controller.signal.aborted) return;
        setRoute(value);
        setPaidRequired(false);
        setIssue(null);
      },
      (err: ApiError) => {
        if (controller.signal.aborted) return;
        const detail = err?.details as Partial<StandaloneRoute> | undefined;
        if (err?.code === 'NO_FREE_MODEL_AVAILABLE' && detail?.provider === 'openrouter' && detail.model && (detail.payer === 'personal' || detail.payer === 'platform')) {
          setRoute(detail as StandaloneRoute);
          setPaidRequired(true);
          setIssue(null);
          return;
        }
        setRoute(null);
        setIssue(issueOf(err, 'The picture service did not answer. Try again in a moment.'));
      }
    );
    return () => controller.abort();
  }, [needsRoute, userId, model, asked]);

  const draw = async () => {
    if (!userId || drawing || !route || !words.trim()) return;
    setDrawing(true);
    setIssue(null);
    requestId.current ??= newRequestId();
    try {
      // Pinned to the payer the price was said for (the server pins OpenRouter; Gemini never turns into it unasked). A
      // picture that is being drawn is finished and saved even when this card goes away, so leaving does not stop it.
      const made = await renderStandalone(userId, words, format, [], requestId.current, { model, size: DEFAULT_WORKSPACE_SIZE }, { allowPaidImage: paidRequired, ...(route.provider === 'openrouter' ? { expectedRoute: route } : {}) });
      requestId.current = undefined;
      onSaved({ imageId: made.imageId, createdAt: made.createdAt });
      if (!mounted.current) return;
      setImage(made);
      setAgain(false);
    } catch (err) {
      if (!mounted.current) return;
      const code = (err as ApiError)?.code || '';
      if (code === 'IMAGE_RESULT_UNCONFIRMED' || code === 'MODEL_TIMEOUT') {
        setIssue({ words: 'It is not certain that the picture was finished. Look at your saved pictures before drawing it again.' });
        return;
      }
      const other = (err as ApiError)?.details as Partial<StandaloneRoute> | undefined;
      if (code === 'IMAGE_ROUTE_RESELECT' && other?.provider === 'openrouter' && other.model && (other.payer === 'personal' || other.payer === 'platform')) {
        // Nothing was drawn or paid. The other way has its own price, so it is said before the next press.
        setRoute(other as StandaloneRoute);
        setPaidRequired(isFreeOnly());
        setIssue({ words: 'Your Gemini key did not take it. OpenRouter can draw it: check the price, then press again.' });
      } else {
        if (code === 'IMAGE_ROUTE_CHANGED') setAsked((n) => n + 1);
        setIssue(issueOf(err, 'The picture was not drawn. Try again in a moment.'));
      }
    } finally {
      if (mounted.current) setDrawing(false);
    }
  };

  if (showing) {
    return (
      <figure className="m-0">
        <img src={image.imageUrl} alt={words.slice(0, 200)} onError={() => void reopen()} className={cn('block max-h-[32rem] w-auto max-w-full overflow-hidden', RADIUS_PANEL)} />
        <figcaption className="mt-2 flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => void downloadStandalone(image).catch((err) => setIssue(issueOf(err, 'The download did not go through. Try again.')))}>
            <Download aria-hidden="true" />
            Save picture
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setAgain(true)}>
            <Pencil aria-hidden="true" />
            Change it
          </Button>
          {issue ? <span role="status" className={cn('text-[length:var(--ds-text-sm)]', TONE_TEXT.warning)}>{issue.words}</span> : null}
        </figcaption>
      </figure>
    );
  }
  if (wanted && !again) return <p className={cn('m-0', WIDGET_LABEL)} role="status">{issue?.words ?? 'Opening your picture'}</p>;
  if (!userId) return <p className={cn('m-0', WIDGET_LABEL)}>Sign in to draw pictures here.</p>;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Field label="What will be drawn">
        <Textarea
          rows={3}
          maxLength={IMAGE_PROMPT_LIMIT}
          value={words}
          disabled={drawing}
          onChange={(e) => {
            setWords(e.target.value);
            // Other words are another picture.
            requestId.current = undefined;
          }}
        />
      </Field>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <Button loading={drawing} disabled={!route || !words.trim()} aria-describedby={price ? priceId : undefined} onClick={() => void draw()}>
          {drawing ? null : <ImageIcon aria-hidden="true" />}
          {drawing ? 'Drawing it' : paidRequired ? 'Draw this paid picture' : 'Draw it'}
        </Button>
        {price ? (
          <p id={priceId} className={cn('m-0', WIDGET_LABEL)}>
            <span aria-hidden="true" className="tabular-nums">{price.text}</span>
            <span className="sr-only">{price.spoken}</span>
          </p>
        ) : issue ? null : (
          <p className={cn('m-0', WIDGET_LABEL)}>{route ? 'It is saved with your pictures.' : 'Getting the price'}</p>
        )}
      </div>
      {issue ? (
        <p role="status" className={cn('m-0 text-[length:var(--ds-text-sm)]', TONE_TEXT.warning)}>
          {issue.words}{' '}
          {issue.keys ? (
            <a href={API_KEYS_HREF} onClick={openApiKeysLink} className={cn('font-medium underline underline-offset-4', INK, FOCUS_RING)}>
              Open API keys
            </a>
          ) : !route ? (
            <button type="button" onClick={() => setAsked((n) => n + 1)} className={cn('font-medium underline underline-offset-4', INK, FOCUS_RING)}>
              Check again
            </button>
          ) : null}
        </p>
      ) : null}
    </div>
  );
};

export default DrawPicture;
