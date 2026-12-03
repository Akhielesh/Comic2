// Where the floating Universal Assistant appears. It is not mounted on the full-screen chat product (two stacked chat
// surfaces), the v4 Comic Studio (itself a conversation with the Comic Director), the shared viewer, the public share
// reader (/c/<slug>: a clean, read-only page) or the auth callback. In the reader it stays mounted but its launcher is hidden: the launcher sat over the art (and over the
// reading mode's notes) on phones.
export interface AssistantChrome {
  mounted: boolean;
  hideLauncher: boolean;
}

const NOT_MOUNTED = new Set(['auth-callback', 'shared', 'chat', 'comicstudio', 'images', 'publiccomic']);

export const assistantChrome = (view: string): AssistantChrome => ({
  mounted: !NOT_MOUNTED.has(view),
  hideLauncher: view === 'reader'
});

/**
 * The views that show one comic (the classic editor and page studio, the reader). App keeps the last comic opened as its
 * active project after the person leaves it (a side panel's New comic or Library, the editor's Back), so the assistant
 * treats a comic as the one being talked about only on these views: a question asked on the dashboard is about no comic,
 * and its reply offers no save into one.
 */
const PROJECT_VIEWS = new Set(['editor', 'pagestudio', 'reader']);

export const assistantSeesProject = (view: string): boolean => PROJECT_VIEWS.has(view);
