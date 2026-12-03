// The assistant's allowlisted project rows (server/src/ai/assistantPolicy.ts sanitizeProjectSummary), built with no
// reads so Chat's DreamStream connector can send them for every comic without loading the classic report code.
// code-chat-v4-context-blank: a Comic Studio (v4) comic's listing mirror (server/src/comic/store.ts
// buildLegacyProjectState) has an empty step, scenes, panels and cast; it is described from what the mirror does
// carry — studioPages, studioRendered, overview (the logline), styleCategory — instead. Not a cover: the mirror's
// coverImageId is the cover or else the first drawn page, so it cannot say whether a cover exists.
import type { Project } from "../types";
import type { AssistantProjectSummary, UniversalAssistantContext } from "../apiTypes";
import { studioPageProgress } from "./studioDeepLink";

/** The fields the server's allProjectsSummary allowlist reads (server/src/ai/assistantPolicy.ts sanitizeProjectSummary). */
export type AssistantRowFields = Pick<
  AssistantProjectSummary,
  "kind" | "title" | "logline" | "pagesPlanned" | "pagesDrawn" | "styleCategory" | "panelCount" | "generatedPanels" | "hasCover"
>;

/**
 * A Comic Studio (v4) comic described from its listing mirror (server/src/comic/store.ts buildLegacyProjectState):
 * the mirror's step, scenes, panels and cast are always empty, so a summary built from them read every v4 comic as
 * having nothing in it. Classic projects keep their panel counts. Pure: reads nothing.
 */
export const assistantRowFields = (project: Project): AssistantRowFields => {
  const state = project.state ?? ({} as Project["state"]);
  const progress = studioPageProgress(project);
  if (progress) {
    const logline = typeof state.overview === "string" ? state.overview.trim() : "";
    const style = typeof state.styleCategory === "string" ? state.styleCategory.trim() : "";
    return {
      kind: "comic_studio",
      title: project.name,
      ...(logline ? { logline } : {}),
      pagesPlanned: progress.pages,
      pagesDrawn: progress.rendered,
      ...(style ? { styleCategory: style } : {})
    };
  }
  const panels = state.panels ?? [];
  return {
    panelCount: panels.length,
    generatedPanels: panels.filter((panel) => !!panel.imageId || !!panel.imageUrl).length,
    hasCover: !!state.coverImageId || !!state.coverImageUrl
  };
};

/**
 * One project as the assistant's allowlisted row (`allProjectsSummary`), with no reads: Chat's DreamStream connector
 * sends these for up to 30 comics per message. A v4 comic: title, logline, pages planned and drawn, style; a classic
 * project: name, step and panel counts.
 */
export const toAssistantProjectSummary = (project: Project): AssistantProjectSummary => {
  const fields = assistantRowFields(project);
  if (fields.kind === "comic_studio") return { id: project.id, updatedAt: project.updatedAt, ...fields };
  return { id: project.id, name: project.name, step: project.state?.step, updatedAt: project.updatedAt, ...fields };
};

/** The active v4 comic's snapshot: the mirror's facts, never the classic editor's empty scenes and panels. */
export const studioComicSnapshot = (project: Project) => {
  const fields = assistantRowFields(project);
  return {
    id: project.id,
    kind: "comic_studio" as const,
    title: project.name,
    updatedAt: project.updatedAt,
    logline: fields.logline ?? "",
    pages: { planned: fields.pagesPlanned ?? 0, drawn: fields.pagesDrawn ?? 0 },
    style: { category: fields.styleCategory }
  };
};

/**
 * Chat's DreamStream connector context (components/chat/AIChatPlatform.tsx): read-only, sent only while the connector
 * is on, and re-sanitized by the server through the assistant allowlist (server/src/routes/chat.ts, no money passes).
 * Up to 30 comics as their allowlisted rows: a Comic Studio comic by its mirror facts, never the classic step and
 * panels the mirror leaves empty.
 */
export const buildDreamStreamContext = (projects: Project[]): UniversalAssistantContext => ({
  view: "chat",
  allProjectsSummary: projects.slice(0, 30).map(toAssistantProjectSummary),
  appSnapshot: {
    view: "chat",
    totalProjects: projects.length,
    lastUpdatedProject: projects[0]
      ? { id: projects[0].id, name: projects[0].name, updatedAt: projects[0].updatedAt }
      : undefined
  } as UniversalAssistantContext["appSnapshot"]
});
