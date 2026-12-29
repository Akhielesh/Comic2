import { readAttachmentBatch } from '../../services/attachmentBatch';
import { readLegacyReference } from '../../services/legacyReferenceImages';
import { MAX_IMAGE_ATTACHMENTS } from '../../shared/attachmentLimits';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Users, Wand2, Check, UploadCloud, Download, Image as ImageIcon, ImageOff, CheckSquare, Square, Zap, Box, MapPin, AlertCircle, RefreshCw, Maximize2, X } from 'lucide-react';
import { extractWorldDetails, checkConsistency } from '../../services/geminiService';
import { generateImage } from '../../services/imageService';
import { Scene, Character, Item, Location, ComicState, ContinuityState, ComicAgentSettings } from '../../types';
import { getImageUrl, saveImage } from '../../services/db';
import { Button } from '../ds/Button';
import { IconButton } from '../ds/IconButton';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ds/Tooltip';
import { toast, type ToastHandle } from '../ds/Toast';
import { cn } from '../../lib/utils';
import {
  DENSITY,
  FIELD,
  FOCUS_RING,
  HAIRLINE,
  INK_TILE,
  OVERLAY,
  OVERLINE,
  RADIUS_CONTROL,
  RADIUS_PANEL,
  SHADOW_SOFT,
  TONE_TEXT,
  TRANSITION,
  WRAP_TEXT,
  Z
} from '../chat/studioDesign';
import { ImagePreviewModal } from '../modals/ImagePreviewModal';
import { buildImagePrompt } from '../../services/imagePrompt';
import { buildContinuityFromWorld } from '../../services/continuity';
import { saveCharacterToLibrary } from '../../services/characterLibrary';
import { ExtractWorldResponse } from '../../apiTypes';
import { syncCharacterDescription, syncItemDescription, syncLocationDescription } from '../../services/worldSchema';
import { AgentStageShell, STAGE_BOARD_HEADER, STAGE_BOARD_TITLE, STAGE_BODY, STAGE_CARD, STAGE_FRAME, UPLOAD_TILE, LIGHT_CAPTURE } from '../AgentStageShell';
import { shouldAutoRunComicAgent } from '../../services/comicAgentSettings';
import { legacyPdfErrorMessage, loadHtml2Canvas, loadJsPdf, loadLegacyPdf } from '../../services/legacyPdfLoader';
import { keepProjectModel } from '../../services/projectImageModel';
import { STATUS_INK, STATUS_SURFACE } from '../ds/recipes';

const CharacterLibraryModal = React.lazy(() => import('../modals/CharacterLibraryModal').then(module => ({ default: module.CharacterLibraryModal })));

const LoaderIcon = () => (
  <svg className="h-8 w-8 animate-spin text-[var(--ds-ink)] motion-reduce:animate-none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
  </svg>
);

/** The removals map without this card's entry (the same object when it has none). */
const forgetRemoval = <T,>(removed: Record<string, T>, entityId: string): Record<string, T> => {
  if (!(entityId in removed)) return removed;
  const { [entityId]: _gone, ...rest } = removed;
  return rest;
};

/**
 * A reference control's tooltip opens on keyboard focus only. Radix opens it on any focus that no press on that same
 * control started, so the focus this board moves in code (to the next X after a removal, to the photo after Undo, back
 * to the thumbnail when the preview closes) popped a tooltip after a tap or a click, and on touch nothing closed it
 * (ds/Tooltip: a plain tap shows nothing). `:focus-visible` is the browser's own word on whether that focus came from
 * the keyboard; a prevented focus event makes Radix skip its open. An engine without `:focus-visible` keeps Radix's way.
 */
const tipOnKeyboardFocus = (event: React.FocusEvent<HTMLElement>) => {
  let keyboard = true;
  try {
    keyboard = event.currentTarget.matches(':focus-visible');
  } catch {
    /* no :focus-visible: as before */
  }
  if (!keyboard) event.preventDefault();
};

interface ReferenceBuilderProps {
  scenes: Scene[];
  script?: string; // Add script prop
  creativeDirection?: string;
  currentStyle: ComicState['stylePrompt'];
  styleImageId?: string;
  projectId: string;
  /** The project's panels: once some are drawn, new sheets are drawn with the same model. */
  panels?: ComicState['panels'];
  initialCharacters: Character[];
  initialItems: Item[];
  initialLocations: Location[];
  initialContinuity?: ContinuityState;
  onDataUpdate: (data: { characters: Character[], items: Item[], locations: Location[], continuity?: ContinuityState }) => void;
  onConfirm: () => void;
  agentSettings?: ComicAgentSettings;
}

type Tab = 'characters' | 'items' | 'locations';

const STRUCTURED_FIELDS: Record<Tab, Array<{ key: string; label: string; placeholder: string }>> = {
  characters: [
    { key: 'role', label: 'Role', placeholder: 'Captain, scout, rival...' },
    { key: 'genderPresentation', label: 'Gender / Presentation', placeholder: 'Script-stated gender, pronouns, presentation...' },
    { key: 'ageBand', label: 'Age Band', placeholder: 'Child, teen, adult, elder...' },
    { key: 'physicalTraits', label: 'Physical Traits', placeholder: 'Build, fur, face marks, silhouette...' },
    { key: 'distinguishingFeatures', label: 'Distinguishing Features', placeholder: 'Hair, face, posture, scars, signature marks...' },
    { key: 'outfit', label: 'Outfit/Gear', placeholder: 'Clothing, armor, accessories...' },
    { key: 'colorPalette', label: 'Palette', placeholder: 'Dominant colors and accents...' },
    { key: 'personality', label: 'Personality Cues', placeholder: 'Body language and expression vibe...' },
    { key: 'constraints', label: 'Constraints', placeholder: 'Avoid changes and identity bleed...' },
    { key: 'mustKeep', label: 'Must Keep', placeholder: 'Traits that must survive every panel...' },
    { key: 'evidence', label: 'Script Evidence', placeholder: 'Short source clue or quote...' }
  ],
  items: [
    { key: 'itemType', label: 'Item Type', placeholder: 'Artifact, weapon, device...' },
    { key: 'material', label: 'Material', placeholder: 'Steel, wood, neon polymer...' },
    { key: 'condition', label: 'Condition', placeholder: 'Pristine, rusty, cracked...' },
    { key: 'scale', label: 'Scale', placeholder: 'Handheld, two-handed, massive...' },
    { key: 'visualMotif', label: 'Visual Motif', placeholder: 'Runes, stars, hazard stripes...' },
    { key: 'constraints', label: 'Constraints', placeholder: 'Must remain lime-green, no glow...' }
  ],
  locations: [
    { key: 'environmentType', label: 'Environment Type', placeholder: 'Alley, temple, sewer junction...' },
    { key: 'eraMood', label: 'Era/Mood', placeholder: 'Victorian industrial, retro-future...' },
    { key: 'lighting', label: 'Lighting', placeholder: 'Dusk, flickering neon, moonlit...' },
    { key: 'landmarks', label: 'Landmarks', placeholder: 'Broken gate, vent fan, rusted valves...' },
    { key: 'palette', label: 'Palette', placeholder: 'Soot black, moss green, amber...' },
    { key: 'constraints', label: 'Constraints', placeholder: 'Keep bent bars and whirlpool visible...' }
  ]
};

export const ReferenceBuilder: React.FC<ReferenceBuilderProps> = ({
  scenes, script, creativeDirection, currentStyle, styleImageId, projectId, panels, initialCharacters, initialItems, initialLocations, initialContinuity, onDataUpdate, onConfirm, agentSettings
}) => {
  const hasInitialWorldData = initialCharacters.length > 0 || initialItems.length > 0 || initialLocations.length > 0;
  const autoRunAgent = shouldAutoRunComicAgent(agentSettings);
  const [activeTab, setActiveTab] = useState<Tab>('characters');
  const [isLoading, setIsLoading] = useState(!hasInitialWorldData);
  const [generatingIds, setGeneratingIds] = useState<Set<string>>(new Set());
  const [isBatchGenerating, setIsBatchGenerating] = useState(false);
  const [isCheckingConsistency, setIsCheckingConsistency] = useState(false);
  const [consistencyWarnings, setConsistencyWarnings] = useState<Record<string, string[]>>({});
  const [previewImage, setPreviewImage] = useState<{ url: string, title: string } | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const hasFetched = useRef(hasInitialWorldData);
  const [refNotice, setRefNotice] = useState<Record<string, string>>({});
  const activeUploads = useRef(new Set<string>());
  const [referenceUrlMap, setReferenceUrlMap] = useState<Record<string, string>>({});
  // A photo that cannot be shown says so on its thumbnail instead of offering to enlarge nothing: ids whose load gave no
  // URL (a private path of another account, a session that did not resolve), and URLs whose picture failed to load. A
  // URL signed afresh later gets its own chance.
  const [referenceUnavailable, setReferenceUnavailable] = useState<Record<string, true>>({});
  const [brokenReferenceUrls, setBrokenReferenceUrls] = useState<Record<string, true>>({});
  const [characters, setCharacters] = useState<Character[]>(initialCharacters);
  const [items, setItems] = useState<Item[]>(initialItems);
  const [locations, setLocations] = useState<Location[]>(initialLocations);
  const [showLibraryModal, setShowLibraryModal] = useState(false);
  const [worldDiagnostics, setWorldDiagnostics] = useState<ExtractWorldResponse['diagnostics']>();
  const [worldDiagnosticsAcknowledged, setWorldDiagnosticsAcknowledged] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  // Card downloads load the PDF tools on first use (services/legacyPdfLoader.ts). One export at a time;
  // a load or capture that fails says so calmly above the board instead of failing silently.
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const entitiesRef = useRef({ characters: initialCharacters, items: initialItems, locations: initialLocations });
  const autoConfirmedWorldRef = useRef(false);
  // A removed reference photo can come back (code-recent-ref-thumb-removes). The toast is a heads-up with an Undo, but
  // it is the app's one slot (ds/Toast): a newer toast replaces it, and it is the last stop in the tab order. So the
  // card keeps its own Undo under its photos (refRemoved, its latest removal) until that photo comes back or the card
  // changes. Focus follows the change: see refFocus below.
  const removalToast = useRef<{ handle: ToastHandle; entityId: string; refId: string } | null>(null);
  const [refRemoved, setRefRemoved] = useState<Record<string, { refId: string; index: number }>>({});
  const [refFocus, setRefFocus] = useState<{ entityId: string; kind: 'remove' | 'preview' | 'upload'; refId?: string } | null>(null);

  const makeContinuity = useCallback(
    (nextCharacters: Character[], nextItems: Item[], nextLocations: Location[]) =>
      buildContinuityFromWorld(scenes, nextCharacters, nextItems, nextLocations, initialContinuity),
    [scenes, initialContinuity]
  );

  const commitWorldState = useCallback(
    (nextCharacters: Character[], nextItems: Item[], nextLocations: Location[]) => {
      const normalizedCharacters = nextCharacters.map(syncCharacterDescription);
      const normalizedItems = nextItems.map(syncItemDescription);
      const normalizedLocations = nextLocations.map(syncLocationDescription);
      entitiesRef.current = {
        characters: normalizedCharacters,
        items: normalizedItems,
        locations: normalizedLocations
      };
      setCharacters(normalizedCharacters);
      setItems(normalizedItems);
      setLocations(normalizedLocations);
      onDataUpdate({
        characters: normalizedCharacters,
        items: normalizedItems,
        locations: normalizedLocations,
        continuity: makeContinuity(normalizedCharacters, normalizedItems, normalizedLocations)
      });
    },
    [makeContinuity, onDataUpdate]
  );

  const runExtraction = useCallback(async () => {
    setExtractError(null);
    setIsLoading(true);
    try {
      const data = await extractWorldDetails(scenes, projectId, script, creativeDirection);
      commitWorldState(data.characters, data.items, data.locations);
      setWorldDiagnostics(data.diagnostics);
      setWorldDiagnosticsAcknowledged(false);
    } catch (e: any) {
      console.error(e);
      setExtractError(
        e?.message ||
        'World extraction failed — the model may have timed out. Retry, or add your cast manually.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [commitWorldState, scenes, projectId, script, creativeDirection]);

  useEffect(() => {
    if (hasFetched.current) return;
    hasFetched.current = true;
    runExtraction();
  }, [runExtraction]);

  useEffect(() => {
    autoConfirmedWorldRef.current = false;
  }, [projectId]);

  useEffect(() => {
    setCharacters(initialCharacters);
  }, [initialCharacters]);

  useEffect(() => {
    setItems(initialItems);
  }, [initialItems]);

  useEffect(() => {
    setLocations(initialLocations);
  }, [initialLocations]);

  useEffect(() => {
    if (initialCharacters.length > 0 || initialItems.length > 0 || initialLocations.length > 0) {
      setIsLoading(false);
    }
  }, [initialCharacters.length, initialItems.length, initialLocations.length]);

  useEffect(() => {
    entitiesRef.current = { characters, items, locations };
  }, [characters, items, locations]);

  useEffect(() => {
    const loadReferenceUrls = async () => {
      const map: Record<string, string> = {};
      const missing = new Set<string>();
      const allEntities = [...characters, ...items, ...locations];
      for (const entity of allEntities) {
        for (const id of entity.referenceImageIds || []) {
          if (!map[id] && !missing.has(id)) {
            let url: string | undefined;
            try { url = await getImageUrl(id); } catch { url = undefined; }
            if (url) map[id] = url;
            else missing.add(id);
          }
        }
      }
      // Merged, not replaced: a removed photo keeps its preview URL, so Undo shows it again at once.
      setReferenceUrlMap(prev => ({ ...prev, ...map }));
      setReferenceUnavailable(prev => {
        const next = { ...prev };
        for (const id of Object.keys(map)) delete next[id];
        for (const id of missing) next[id] = true;
        return next;
      });
    };
    loadReferenceUrls();
  }, [characters, items, locations, projectId]);

  // The toast's Undo writes through this card's state; once the board is gone there is nothing to put it back into.
  useEffect(() => () => removalToast.current?.handle.dismiss(), []);

  // After a removal the pressed X is gone: focus the photo that took its place (else the one before it, else the card's
  // upload control). After Undo, the restored photo's preview. Only from the page body, this card's photos and Undo or
  // the toast whose Undo was pressed (it is leaving): never from a field the person moved to. The focus is for the
  // keyboard and screen readers; after a tap or a click it opens no tooltip (tipOnKeyboardFocus).
  useEffect(() => {
    if (!refFocus) return;
    setRefFocus(null);
    const card = document.getElementById(`card-${refFocus.entityId}`);
    if (!card) return;
    const current = document.activeElement;
    const movable = !current || current === document.body || !!card.querySelector('[data-ref-area]')?.contains(current) || !!current.closest('[data-slot="toast"]');
    if (!movable) return;
    const target = refFocus.kind === 'upload'
      ? card.querySelector<HTMLElement>('input[type="file"]')
      : Array.from(card.querySelectorAll<HTMLElement>(refFocus.kind === 'remove' ? '[data-ref-remove]' : '[data-ref-preview]'))
        .find(el => (refFocus.kind === 'remove' ? el.dataset.refRemove : el.dataset.refPreview) === refFocus.refId);
    target?.focus();
  }, [refFocus]);

  // Generic handlers for updating any entity list
  const updateEntity = (type: Tab, id: string, updates: any) => {
    const {
      characters: currentCharacters,
      items: currentItems,
      locations: currentLocations
    } = entitiesRef.current;

    if (type === 'characters') {
      const nextCharacters = currentCharacters.map((entry) => (
        entry.id === id
          ? (Object.prototype.hasOwnProperty.call(updates, 'structured')
            ? syncCharacterDescription({ ...entry, ...updates })
            : { ...entry, ...updates })
          : entry
      ));
      commitWorldState(nextCharacters, currentItems, currentLocations);
    } else if (type === 'items') {
      const nextItems = currentItems.map((entry) => (
        entry.id === id
          ? (Object.prototype.hasOwnProperty.call(updates, 'structured')
            ? syncItemDescription({ ...entry, ...updates })
            : { ...entry, ...updates })
          : entry
      ));
      commitWorldState(currentCharacters, nextItems, currentLocations);
    } else {
      const nextLocations = currentLocations.map((entry) => (
        entry.id === id
          ? (Object.prototype.hasOwnProperty.call(updates, 'structured')
            ? syncLocationDescription({ ...entry, ...updates })
            : { ...entry, ...updates })
          : entry
      ));
      commitWorldState(currentCharacters, currentItems, nextLocations);
    }
  };

  const addEntity = (type: Tab) => {
    const id = `${type.slice(0, 4)}-${Date.now()}`;
    const name = "New " + (type === 'characters' ? "Character" : type === 'items' ? "Item" : "Location");
    const desc = "Description...";
    const {
      characters: currentCharacters,
      items: currentItems,
      locations: currentLocations
    } = entitiesRef.current;

    if (type === 'characters') {
      commitWorldState(
        [...currentCharacters, { id, name, description: desc, bio: desc, structured: {}, referenceImageIds: [] }],
        currentItems,
        currentLocations
      );
    } else if (type === 'items') {
      commitWorldState(
        currentCharacters,
        [...currentItems, { id, name, description: desc, structured: {}, referenceImageIds: [] }],
        currentLocations
      );
    } else {
      commitWorldState(
        currentCharacters,
        currentItems,
        [...currentLocations, { id, name, description: desc, structured: {}, referenceImageIds: [] }]
      );
    }
  };

  const handleRefUpload = async (type: Tab, id: string, files: FileList | null) => {
    const selected = Array.from(files || []);
    const entity = entitiesRef.current[type].find(item => item.id === id);
    if (!entity || !selected.length || activeUploads.current.has(id)) return;
    activeUploads.current.add(id);
    try {
      const { added, notice } = await readAttachmentBatch(selected, entity.referenceImageIds?.length || 0, 0,
        async file => {
          const data = await readLegacyReference(file);
          const imageId = await saveImage(data);
          return { imageId, data };
        }, item => item.data, Number.POSITIVE_INFINITY);
      const current = entitiesRef.current[type].find(item => item.id === id);
      if (current && added.length) {
        updateEntity(type, id, { referenceImageIds: [...(current.referenceImageIds || []), ...added.map(item => item.imageId)] });
        setReferenceUrlMap(prev => ({ ...prev, ...Object.fromEntries(added.map(item => [item.imageId, item.data])) }));
        // New photos are the card's next change: its "removed" line and Undo give way to them.
        setRefRemoved(prev => forgetRemoval(prev, id));
      }
      setRefNotice(prev => ({ ...prev, [id]: notice }));
    } finally { activeUploads.current.delete(id); }
  };

  const cardName = (type: Tab, entity: { name?: string }) =>
    entity.name?.trim() || (type === 'characters' ? 'this character' : type === 'items' ? 'this item' : 'this location');

  /**
   * Puts a removed photo back where it was (its old index, clamped), unless it is back already or the card is full
   * (then the card's status line says so). Either way this removal's line and Undo on the card are done.
   */
  const restoreReference = (type: Tab, entityId: string, refId: string, index: number) => {
    setRefRemoved(prev => (prev[entityId]?.refId === refId ? forgetRemoval(prev, entityId) : prev));
    const entity = entitiesRef.current[type].find(item => item.id === entityId);
    if (!entity) return;
    const ids: string[] = entity.referenceImageIds || [];
    if (ids.includes(refId)) return;
    if (ids.length >= MAX_IMAGE_ATTACHMENTS) {
      setRefNotice(prev => ({ ...prev, [entityId]: `Couldn't bring the photo back: ${cardName(type, entity)} already has ${MAX_IMAGE_ATTACHMENTS} references.` }));
      return;
    }
    const next = [...ids];
    next.splice(Math.min(Math.max(0, index), next.length), 0, refId);
    updateEntity(type, entityId, { referenceImageIds: next });
    setRefNotice(prev => ({ ...prev, [entityId]: '' }));
    setRefFocus({ entityId, kind: 'preview', refId });
  };
  // The toast outlives this render: its Undo calls the newest restore (the newest props and state).
  const restoreReferenceRef = useRef(restoreReference);
  restoreReferenceRef.current = restoreReference;

  /** The card's own Undo, for its latest removal; the toast for that same removal has nothing left to do. */
  const undoCardRemoval = (type: Tab, entityId: string) => {
    const removed = refRemoved[entityId];
    if (!removed) return;
    const shown = removalToast.current;
    if (shown && shown.entityId === entityId && shown.refId === removed.refId) shown.handle.dismiss();
    restoreReference(type, entityId, removed.refId, removed.index);
  };

  /** Removes one reference photo (the image itself stays saved), with an Undo on the card and in a toast. */
  const removeReference = (type: Tab, entityId: string, refId: string) => {
    const entity = entitiesRef.current[type].find(item => item.id === entityId);
    const ids: string[] = entity?.referenceImageIds || [];
    const index = ids.indexOf(refId);
    if (!entity || index < 0) return;
    const next = ids.filter(ref => ref !== refId);
    updateEntity(type, entityId, { referenceImageIds: next });
    // An older line ("couldn't bring the photo back", an upload's notice) no longer describes the card.
    setRefNotice(prev => ({ ...prev, [entityId]: '' }));
    setRefRemoved(prev => ({ ...prev, [entityId]: { refId, index } }));
    const neighbour = next[index] ?? next[index - 1];
    setRefFocus(neighbour ? { entityId, kind: 'remove', refId: neighbour } : { entityId, kind: 'upload' });
    removalToast.current = {
      entityId,
      refId,
      handle: toast({
        title: `Reference ${index + 1} removed from ${cardName(type, entity)}`,
        tone: 'active',
        action: { label: 'Undo', onClick: () => restoreReferenceRef.current(type, entityId, refId, index) }
      })
    };
  };

  const markGenerating = (id: string, active: boolean) => {
    setGeneratingIds(prev => {
      const next = new Set(prev);
      if (active) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const generateEntityImage = async (type: Tab, entityId: string) => {
    const list = type === 'characters' ? characters : type === 'items' ? items : locations;
    const entity = list.find(e => e.id === entityId);
    if (!entity) return;

    markGenerating(entity.id, true);
    try {
      const isCharacter = type === 'characters';
      const subjectDescription = isCharacter
        ? (((entity as Character).description || (entity as Character).bio || ''))
        : (entity.description || '');
      const prompt = buildImagePrompt({
        stage: isCharacter ? "character_sheet" : "world",
        stylePrompt: currentStyle,
        subjectName: entity.name,
        subjectDescription,
        extraNotes: !isCharacter ? `Concept art for ${type === 'items' ? 'Item' : 'Location'}` : undefined,
      });
      // COST OPTIMIZATION: Smart Deduplication
      // If the entity already has a generated style-consistent image (imageId),
      // use ONLY that image as the reference. Do not send the user's uploaded photos (referenceImageIds)
      // because the generated image effectively "bakes in" those details into the correct style.
      // This saves tokens and strengthens style consistency.
      const refIds: string[] = [];

      if (styleImageId) refIds.push(styleImageId);

      if (entity.imageId) {
        refIds.push(entity.imageId);
      } else {
        refIds.push(...(entity.referenceImageIds || []));
      }
      const generated = await generateImage(prompt, "1:1", "1K", refIds, projectId, {
        stage: "world",
        ...(await keepProjectModel('world', { id: projectId, panels })),
        meta: {
          source: { type: type === 'characters' ? 'character' : type === 'items' ? 'item' : 'location', id: entity.id, label: entity.name },
          entityType: type
        }
      });
      if (generated?.imageUrl) {
        updateEntity(type, entity.id, { imageId: generated.imageId, imageUrl: generated.imageUrl });
      }
    } catch (e) { console.error(e); }
    finally { markGenerating(entity.id, false); }
  };

  const handleCheckConsistency = async () => {
    if (!script) return;
    setIsCheckingConsistency(true);
    setConsistencyWarnings({});
    try {
      const warnings = await checkConsistency(script, {
        characters,
        items,
        locations
      });
      setConsistencyWarnings(warnings);
    } catch (e) {
      console.error("Consistency check failed", e);
    } finally {
      setIsCheckingConsistency(false);
    }
  };

  const handleGenerateAll = async () => {
    // Gather all entities that need images from ALL categories
    const allTasks: { type: Tab, id: string }[] = [];

    const missingChars = characters.filter(c => !c.imageUrl).map(c => ({ type: 'characters' as Tab, id: c.id }));
    const missingItems = items.filter(i => !i.imageUrl).map(i => ({ type: 'items' as Tab, id: i.id }));
    const missingLocs = locations.filter(l => !l.imageUrl).map(l => ({ type: 'locations' as Tab, id: l.id }));

    allTasks.push(...missingChars, ...missingItems, ...missingLocs);

    if (allTasks.length === 0) return;

    const runWithLimit = async <T,>(tasks: T[], limit: number, handler: (item: T) => Promise<void>) => {
      const queue = [...tasks];
      const workers = new Array(Math.min(limit, queue.length)).fill(null).map(async () => {
        while (queue.length > 0) {
          const item = queue.shift();
          if (!item) break;
          await handler(item);
        }
      });
      await Promise.all(workers);
    };

    setIsBatchGenerating(true);
    await runWithLimit(allTasks, 4, async (task) => {
      await generateEntityImage(task.type, task.id);
    });
    setIsBatchGenerating(false);
  };

  const downloadCardAs = async (elementId: string, name: string, format: 'pdf' | 'image') => {
    const element = document.getElementById(elementId);
    if (!element || exportingKey) return;
    setExportNotice(null);
    setExportingKey(`${elementId}:${format}`);

    try {
      const [html2canvas, jsPDF] = await Promise.all([loadHtml2Canvas(), format === 'pdf' ? loadJsPdf() : Promise.resolve(null)]);
      const canvas = await html2canvas(element, {
        scale: 2,
        backgroundColor: '#ffffff',
        ...LIGHT_CAPTURE,
        ignoreElements: (el: HTMLElement) => el.dataset.exportIgnore === 'true'
      });
      if (!jsPDF) {
        const imgData = canvas.toDataURL('image/png');
        const link = document.createElement('a');
        link.download = `${name.replace(/\s+/g, '_')}_card.png`;
        link.href = imgData;
        link.click();
      } else {
        const pdf = new jsPDF('p', 'mm', 'a5');
        const imgData = canvas.toDataURL('image/png');
        const pdfWidth = pdf.internal.pageSize.getWidth();
        const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
        pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
        pdf.save(`${name.replace(/\s+/g, '_')}_card.pdf`);
      }
    } catch (e) {
      console.warn('Card download did not finish.', e);
      setExportNotice(legacyPdfErrorMessage(e));
    } finally {
      setExportingKey(null);
    }
  };

  const handleSaveToLibrary = async (character: Character) => {
    try {
      if (!confirm(`Save "${character.name}" to your Character Library? This will make it available in all your projects.`)) return;
      await saveCharacterToLibrary(character);
      alert("Saved to Library!");
    } catch (e: any) {
      alert("Failed to save: " + (e.message || "Unknown error"));
    }
  };

  const handleLibrarySelect = (libraryItem: Character) => {
    // Clone library item to new character with new ID to link to project
    const newChar: Character = {
      ...libraryItem,
      id: `char-lib-${Date.now()}`,
      referenceImageIds: libraryItem.referenceImageIds || []
    };
    const { items: currentItems, locations: currentLocations } = entitiesRef.current;
    commitWorldState([...entitiesRef.current.characters, newChar], currentItems, currentLocations);
    setShowLibraryModal(false);
  };

  const downloadSelectedAsPDF = async () => {
    if (selectedIds.size === 0 || exportingKey) return;
    setExportNotice(null);
    setExportingKey('selected');

    try {
      const { jsPDF, html2canvas } = await loadLegacyPdf();
      const pdf = new jsPDF('p', 'mm', 'a5');
      let isFirstPage = true;

      for (const id of selectedIds) {
        const element = document.getElementById(`card-${id}`);
        if (element) {
          if (!isFirstPage) {
            pdf.addPage();
          }
          const canvas = await html2canvas(element, {
            scale: 2,
            backgroundColor: '#ffffff',
            ...LIGHT_CAPTURE,
            ignoreElements: (el: HTMLElement) => el.dataset.exportIgnore === 'true'
          });
          const imgData = canvas.toDataURL('image/png');
          const pdfWidth = pdf.internal.pageSize.getWidth();
          const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
          pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
          isFirstPage = false;
        }
      }
      pdf.save(`DreamStream_Collection.pdf`);
    } catch (e) {
      console.warn('Collection download did not finish.', e);
      setExportNotice(legacyPdfErrorMessage(e));
    } finally {
      setExportingKey(null);
    }
  };

  const toggleSelection = (id: string) => {
    const newSelection = new Set(selectedIds);
    if (newSelection.has(id)) {
      newSelection.delete(id);
    } else {
      newSelection.add(id);
    }
    setSelectedIds(newSelection);
  };

  const activeList = activeTab === 'characters' ? characters : activeTab === 'items' ? items : locations;
  const contaminationDrops = (worldDiagnostics?.dropped_entities || []).filter((entry) => entry.reason === 'NOT_IN_SCRIPT');
  const requiresContaminationAck = contaminationDrops.length > 0;
  const canConfirmWorld = !requiresContaminationAck || worldDiagnosticsAcknowledged;
  const hasAnyWorld = characters.length > 0 || items.length > 0 || locations.length > 0;

  useEffect(() => {
    if (!autoRunAgent || autoConfirmedWorldRef.current) return;
    if (isLoading || extractError || isBatchGenerating || isCheckingConsistency) return;
    if (!hasAnyWorld || !canConfirmWorld) return;

    autoConfirmedWorldRef.current = true;
    onConfirm();
  }, [
    autoRunAgent,
    canConfirmWorld,
    extractError,
    hasAnyWorld,
    isBatchGenerating,
    isCheckingConsistency,
    isLoading,
    onConfirm
  ]);

  const renderEntityCard = (entity: any, type: Tab) => {
    const isSelected = selectedIds.has(entity.id);
    const editableDescription = type === 'characters'
      ? (entity.description || entity.bio || '')
      : (entity.description || '');
    return (
      <div id={`card-${entity.id}`} key={entity.id} className={cn('group relative isolate flex min-w-0 flex-col overflow-hidden bg-[var(--ds-surface)]', RADIUS_PANEL, HAIRLINE, SHADOW_SOFT)}>
        {/* Selection Checkbox */}
        <button
          type="button"
          aria-pressed={isSelected}
          aria-label={`Select ${entity.name || 'card'}`}
          className={cn('absolute left-2 top-2 flex items-center justify-center', DENSITY.coarseSquare, RADIUS_CONTROL, Z.chrome, FOCUS_RING)}
          onClick={() => toggleSelection(entity.id)}
          data-export-ignore="true"
        >
          {isSelected
            ? <CheckSquare aria-hidden="true" className={cn('h-7 w-7 p-0.5', RADIUS_CONTROL, INK_TILE)} />
            : <Square aria-hidden="true" className={cn('h-7 w-7 border border-[var(--ds-control-border)] bg-[var(--ds-raised)] p-0.5 text-[var(--ds-muted)] opacity-70 group-hover:opacity-100', RADIUS_CONTROL)} />}
        </button>

        {/* Image Area */}
        <div className="relative aspect-square cursor-pointer border-b border-[var(--ds-hairline)] bg-[var(--ds-well)]" onClick={() => entity.imageUrl && setPreviewImage({ url: entity.imageUrl, title: entity.name })}>
          {entity.imageUrl ? (
            <img src={entity.imageUrl} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(var(--ds-grid-dot)_1px,transparent_1px)] text-[var(--ds-muted)] [background-size:10px_10px]">
              {type === 'characters' ? <Users size={40} aria-hidden="true" /> : type === 'items' ? <Box size={40} aria-hidden="true" /> : <MapPin size={40} aria-hidden="true" />}
            </div>
          )}
          {generatingIds.has(entity.id) && <div className="absolute inset-0 flex items-center justify-center bg-ds-canvas/70"><LoaderIcon /></div>}
        </div>

        {/* Content Area */}
        <div className="flex flex-1 flex-col gap-4 p-5">
          <div>
            <div className="flex items-start justify-between gap-2">
              <input
                value={entity.name}
                onChange={(e) => updateEntity(type, entity.id, { name: e.target.value })}
                className={cn('w-full min-w-0 border-b border-transparent bg-transparent text-[length:var(--ds-text-lg)] font-semibold text-[var(--ds-ink)] outline-none hover:border-[var(--ds-control-border)] focus-visible:border-[var(--ds-focus)]', 'rounded-[var(--ds-radius-sm)]', FOCUS_RING)}
              />
              {consistencyWarnings[entity.id] && consistencyWarnings[entity.id].length > 0 && (
                <div className="group/warn relative">
                  <AlertCircle className={cn('h-5 w-5 cursor-help', TONE_TEXT.warning)} aria-hidden="true" />
                  <div className={cn('absolute right-0 top-6 hidden w-48 p-2 text-[11px] leading-4 group-hover/warn:block', Z.popover, OVERLAY)}>
                    <strong>AI Insight:</strong>
                    <ul className="mt-1 list-disc space-y-1 pl-3">
                      {consistencyWarnings[entity.id].map((w, i) => <li key={i}>{w}</li>)}
                    </ul>
                  </div>
                </div>
              )}
            </div>
            <textarea
              value={editableDescription}
              onChange={(e) => {
                const value = e.target.value;
                if (type === 'characters') {
                  updateEntity(type, entity.id, { bio: value, description: value });
                } else {
                  updateEntity(type, entity.id, { description: value });
                }
              }}
              className={cn('mt-2 w-full resize-none border border-transparent bg-transparent p-1 text-sm leading-5 text-[var(--ds-muted)] outline-none placeholder:text-[var(--ds-muted)] hover:border-[var(--ds-control-border)] focus-visible:border-[var(--ds-focus)] focus-visible:text-[var(--ds-ink)]', 'rounded-[var(--ds-radius-sm)]', FOCUS_RING)}
              rows={3}
              placeholder="Enter description..."
            />
          </div>

          <div className="space-y-2">
            <div className={OVERLINE}>Structured fields</div>
            <div className="grid grid-cols-1 gap-2">
              {STRUCTURED_FIELDS[type].map((field) => (
                <div key={field.key} className="space-y-1">
                  <label className="text-xs font-medium text-[var(--ds-muted)]">{field.label}</label>
                  <input
                    value={entity.structured?.[field.key] || ''}
                    onChange={(e) => {
                      const structured = {
                        ...(entity.structured || {}),
                        [field.key]: e.target.value
                      };
                      updateEntity(type, entity.id, { structured });
                    }}
                    className={cn(FIELD, 'w-full px-2 py-1.5 text-xs', DENSITY.coarse)}
                    placeholder={field.placeholder}
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Reference photos: the thumbnail is a preview (it enlarges the photo); removing is its own labelled X beside
              it, and the card's Undo under the photos (or the toast's) brings it back. Each tooltip says exactly what the
              control's name says, and shows on keyboard focus, a mouse's rest or a long press, never after a tap. */}
          <div data-ref-area className="flex flex-col gap-2">
            <TooltipProvider>
              <ul data-ref-list className="m-0 flex list-none flex-wrap items-center gap-2 p-0" aria-label={`Reference photos for ${cardName(type, entity)}`}>
                {(entity.referenceImageIds || []).map((id: string, i: number) => {
                  const who = cardName(type, entity);
                  const remove = `Remove reference ${i + 1} for ${who}`;
                  const loaded = referenceUrlMap[id];
                  const url = loaded && !brokenReferenceUrls[loaded] ? loaded : undefined;
                  // Without a picture the thumbnail enlarges nothing, so its name (and tooltip) says what is going on.
                  const unavailable = !url && (!!loaded || !!referenceUnavailable[id]);
                  const thumbName = url ? `Enlarge reference ${i + 1} for ${who}`
                    : unavailable ? `Reference ${i + 1} for ${who} could not be loaded` : `Loading reference ${i + 1} for ${who}`;
                  return (
                    <li key={id} className="flex items-center gap-0.5">
                      <Tooltip>
                        <TooltipTrigger asChild onFocus={tipOnKeyboardFocus}>
                          <button
                            type="button"
                            aria-label={thumbName}
                            aria-disabled={url ? undefined : true}
                            data-ref-preview={id}
                            onClick={() => { if (url) setPreviewImage({ url, title: `${who} · reference ${i + 1}` }); }}
                            className={cn('group/ref relative grid h-10 w-10 shrink-0 place-items-center overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-well)] text-[var(--ds-muted)]', url ? 'cursor-zoom-in' : 'cursor-default', 'rounded-[var(--ds-radius-sm)]', DENSITY.coarseSquare, FOCUS_RING)}
                          >
                            {url ? <img alt="" src={url} onError={() => setBrokenReferenceUrls(prev => prev[url] ? prev : { ...prev, [url]: true })} className="h-full w-full object-cover" />
                              : unavailable ? <ImageOff size={16} aria-hidden="true" /> : <ImageIcon size={16} aria-hidden="true" />}
                            {url && (
                              <span aria-hidden="true" className={cn('pointer-events-none absolute bottom-0.5 right-0.5 grid size-4 place-items-center bg-[var(--ds-raised)] text-[var(--ds-ink)] opacity-0 group-hover/ref:opacity-100 group-focus-visible/ref:opacity-100', 'rounded-[var(--ds-radius-sm)]', TRANSITION)}>
                                <Maximize2 className="size-3" />
                              </span>
                            )}
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>{thumbName}</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild onFocus={tipOnKeyboardFocus}>
                          <IconButton label={remove} title={null} size="sm" data-ref-remove={id} data-export-ignore="true" className="text-[var(--ds-muted)] hover:text-[var(--ds-ink)]" onClick={() => removeReference(type, entity.id, id)}>
                            <X />
                          </IconButton>
                        </TooltipTrigger>
                        <TooltipContent>{remove}</TooltipContent>
                      </Tooltip>
                    </li>
                  );
                })}
                <li className="flex">
                  <label className={cn(UPLOAD_TILE, 'h-10 min-h-10 w-10 justify-center p-0', DENSITY.coarseSquare)}>
                    <UploadCloud size={16} aria-hidden="true" />
                    <input type="file" multiple accept="image/*" className="sr-only" aria-label={`Upload references for ${cardName(type, entity)}`} disabled={(entity.referenceImageIds?.length || 0) >= MAX_IMAGE_ATTACHMENTS} onChange={e => { void handleRefUpload(type, entity.id, e.target.files); e.target.value = ''; }} />
                  </label>
                </li>
              </ul>
            </TooltipProvider>
            {refRemoved[entity.id] && (
              <p data-export-ignore="true" className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--ds-muted)]">
                <span>Reference {refRemoved[entity.id].index + 1} removed.</span>
                <Button size="sm" variant="outline" onClick={() => undoCardRemoval(type, entity.id)}>Undo</Button>
              </p>
            )}
          </div>

          {/* Kept mounted (out of the layout while empty), so a notice that appears is announced. */}
          <p role="status" className={refNotice[entity.id] ? 'text-xs' : 'sr-only'}>{refNotice[entity.id]}</p>
          {(entity.referenceImageIds?.length || 0) > 3 && <p className="text-xs">Your photos are saved. The classic Flash image model uses the first three references, including the active style.</p>}

          {/* Img/PDF show busy with aria-busy + disabled, not the Button spinner: its icon would widen
              these ~75 px cells at 320 px while the PDF tools load. */}
          <div className="mt-auto grid grid-cols-3 gap-2">
            <Button size="sm" variant="outline" onClick={() => generateEntityImage(type, entity.id)} className="min-w-0 px-2 has-[>svg]:px-2"><Wand2 size={14} />Gen</Button>
            <Button size="sm" variant="outline" onClick={() => downloadCardAs(`card-${entity.id}`, entity.name, 'image')} disabled={exportingKey !== null} aria-busy={exportingKey === `card-${entity.id}:image`} className="min-w-0 px-2 has-[>svg]:px-2"><ImageIcon size={14} />Img</Button>
            <Button size="sm" variant="outline" onClick={() => downloadCardAs(`card-${entity.id}`, entity.name, 'pdf')} disabled={exportingKey !== null} aria-busy={exportingKey === `card-${entity.id}:pdf`} className="min-w-0 px-2 has-[>svg]:px-2"><Download size={14} />PDF</Button>

            {type === 'characters' && (
              <Button size="sm" variant="outline" onClick={() => handleSaveToLibrary(entity)} className="min-w-0 px-2 has-[>svg]:px-2"><UploadCloud size={14} />Save</Button>
            )}
          </div>
        </div>
      </div>
    )
  };

  if (isLoading) {
    return (
      <div className={cn('mx-auto flex max-w-2xl flex-col items-center justify-center space-y-6 px-6 py-20 text-center text-[var(--ds-ink)]', STAGE_FRAME)}>
        <div aria-hidden="true" className="h-12 w-12 animate-spin rounded-[var(--ds-radius-pill)] border-2 border-[var(--ds-hairline)] border-t-[var(--ds-ink)] motion-reduce:animate-none"></div>
        <p className="text-[length:var(--ds-text-lg)] font-semibold">Scouting locations and casting characters...</p>
      </div>
    )
  }

  // Auto-extraction failed (e.g. the text model timed out / 500'd). Don't strand the user on a
  // dead screen — let them retry or skip straight to building the cast by hand.
  if (extractError && !hasAnyWorld) {
    return (
      <div className={cn('mx-auto flex max-w-2xl flex-col items-center justify-center space-y-5 px-6 py-16 text-center text-[var(--ds-ink)]', STAGE_FRAME)}>
        <div className={cn('flex h-14 w-14 items-center justify-center border', RADIUS_CONTROL, STATUS_SURFACE.error, STATUS_INK.error)}>
          <AlertCircle className="h-7 w-7" aria-hidden="true" />
        </div>
        <p className="text-[length:var(--ds-text-lg)] font-semibold">Couldn't auto-build your world</p>
        <p className={cn('max-w-md', STAGE_BODY)}>{extractError}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button onClick={runExtraction}><RefreshCw className="h-4 w-4" />Retry extraction</Button>
          <Button variant="outline" onClick={() => setExtractError(null)}>
            <Wand2 className="h-4 w-4" />
            Add cast manually
          </Button>
        </div>
      </div>
    )
  }

  // Add Button Card
  const AddButtonCard = ({ type }: { type: Tab }) => {
    const handleActivate = () => addEntity(type);
    const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        handleActivate();
      }
    };

    return (
      <div
        role="button"
        tabIndex={0}
        onClick={handleActivate}
        onKeyDown={handleKeyDown}
        className={cn('group flex min-h-[300px] cursor-pointer flex-col items-center justify-center gap-4 border border-dashed border-[var(--ds-control-border)] bg-[var(--ds-well)] text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]', RADIUS_PANEL, TRANSITION, FOCUS_RING)}
      >
        <div className={cn('flex h-14 w-14 items-center justify-center bg-[var(--ds-raised)]', RADIUS_CONTROL, HAIRLINE)}>
          <Users className="h-8 w-8" aria-hidden="true" />
        </div>
        <div className="text-sm font-semibold">Add {type === 'characters' ? 'character' : type === 'items' ? 'prop' : 'location'}</div>
        {type === 'characters' && (
          <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); setShowLibraryModal(true); }}>
            Load from Library
          </Button>
        )}
      </div>
    );
  };

  return (
    <AgentStageShell
      eyebrow="Cast agent"
      title="Lock cast and world"
      description={autoRunAgent ? 'Autopilot will lock grounded world data and continue unless contamination needs review.' : 'Review extracted characters, locations, and props before the agent spends on reference art.'}
      icon={<Users className="h-5 w-5" />}
      actions={(
        <Button
          onClick={onConfirm}
          disabled={!canConfirmWorld}
        >
          <Check className="h-4 w-4" />
          {autoRunAgent && canConfirmWorld ? 'Autopilot locking' : 'Use world'}
        </Button>
      )}
      sidebar={(
        <div className="space-y-5">
          <div>
            <h3 className={STAGE_BOARD_TITLE}>Extracted</h3>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {[
                { key: 'characters', label: 'Cast', count: characters.length },
                { key: 'items', label: 'Props', count: items.length },
                { key: 'locations', label: 'Places', count: locations.length }
              ].map((item) => (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={activeTab === item.key}
                  onClick={() => { setActiveTab(item.key as Tab); setSelectedIds(new Set()); }}
                  className={cn(
                    'min-w-0 border px-3 py-2 text-left',
                    RADIUS_CONTROL,
                    TRANSITION,
                    FOCUS_RING,
                    activeTab === item.key
                      ? 'border-[var(--ds-ink)] bg-[var(--ds-accent-soft)] text-[var(--ds-ink)]'
                      : 'border-[var(--ds-hairline)] bg-[var(--ds-raised)] text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]'
                  )}
                >
                  <span className="block text-[length:var(--ds-text-lg)] font-semibold tabular-nums">{item.count}</span>
                  <span className="text-xs font-medium">{item.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className={cn('p-4', STAGE_CARD)}>
            <h3 className={STAGE_BOARD_TITLE}>Continuity</h3>
            <div className={cn('mt-2', STAGE_BODY)}>
              {requiresContaminationAck
                ? `${contaminationDrops.length} dropped item${contaminationDrops.length === 1 ? '' : 's'} need review.`
                : 'World data is grounded and ready to lock.'}
            </div>
          </div>

          {script && (
            <Button
              onClick={handleCheckConsistency}
              loading={isCheckingConsistency}
              disabled={isCheckingConsistency}
              variant="outline"
              className="w-full"
            >
              {isCheckingConsistency ? null : <Zap className="h-4 w-4" />}
              Check continuity
            </Button>
          )}
          {selectedIds.size > 0 ? (
            <Button variant="outline" onClick={downloadSelectedAsPDF} disabled={exportingKey !== null} loading={exportingKey === 'selected'} className="w-full">{exportingKey === 'selected' ? null : <Download />}Download {selectedIds.size}</Button>
          ) : (
            <Button variant="outline" onClick={handleGenerateAll} loading={isBatchGenerating} disabled={isBatchGenerating} className="w-full">{isBatchGenerating ? null : <Wand2 />}Generate refs</Button>
          )}

        </div>
      )}
    >
      <div className="flex min-h-[680px] flex-col">
        <div className={STAGE_BOARD_HEADER}>
          <div className="min-w-0">
            <h3 className={STAGE_BOARD_TITLE}>
              {activeTab === 'characters' ? 'Cast board' : activeTab === 'items' ? 'Props board' : 'Places board'}
            </h3>
            <div className="mt-1 text-xs tabular-nums text-[var(--ds-muted)]">
              {activeList.length} {activeTab === 'characters' ? 'character' : activeTab === 'items' ? 'prop' : 'place'}{activeList.length === 1 ? '' : 's'}
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => addEntity(activeTab)}
          >
            Add
          </Button>
        </div>

        {exportNotice && (
          <p role="status" className={`mx-5 mt-4 rounded-[var(--ds-radius-control)] border px-3 py-2 text-xs leading-5 ${STATUS_SURFACE.attention} ${STATUS_INK.attention}`}>
            {exportNotice}
          </p>
        )}

        <div className="flex-1 overflow-y-auto p-5">
          {requiresContaminationAck && (
            <div className={cn('mb-5 border p-4', RADIUS_CONTROL, STATUS_SURFACE.error)}>
              <div className={cn('flex items-start gap-2', STATUS_INK.error)}>
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold">Script contamination block</div>
                  <div className={cn('mt-1 text-sm leading-6', WRAP_TEXT)}>
                    Proposed entities not found in the source were dropped. Review before continuing.
                  </div>
                </div>
              </div>
              <div className={cn('mt-3 max-h-40 overflow-auto bg-[var(--ds-canvas)] p-3 font-mono text-xs text-[var(--ds-ink)]', RADIUS_CONTROL, HAIRLINE, WRAP_TEXT)}>
                {contaminationDrops.map((entry, index) => (
                  <div key={`${entry.kind}-${entry.name}-${index}`}>
                    [{entry.kind}] {entry.name} - {entry.reason}
                  </div>
                ))}
              </div>
              <div className={cn('mt-3 flex items-center gap-2', DENSITY.coarse)}>
                <input
                  id="world-contamination-ack"
                  type="checkbox"
                  checked={worldDiagnosticsAcknowledged}
                  onChange={(event) => setWorldDiagnosticsAcknowledged(event.target.checked)}
                  className={cn('h-4 w-4 shrink-0 accent-[var(--ds-ink)]', FOCUS_RING)}
                />
                <label htmlFor="world-contamination-ack" className={cn('text-sm font-semibold', STATUS_INK.error)}>
                  I reviewed dropped entities.
                </label>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-2">
            {activeList.map(entity => renderEntityCard(entity, activeTab))}
            <AddButtonCard type={activeTab} />
          </div>
        </div>
      </div>

      {previewImage && <ImagePreviewModal imageUrl={previewImage.url} title={previewImage.title} onClose={() => setPreviewImage(null)} />}
      {showLibraryModal && (
        <React.Suspense fallback={null}>
          <CharacterLibraryModal onClose={() => setShowLibraryModal(false)} onSelect={handleLibrarySelect} />
        </React.Suspense>
      )}
    </AgentStageShell>
  );
};
