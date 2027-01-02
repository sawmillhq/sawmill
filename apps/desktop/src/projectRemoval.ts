// What a project's menu (ProjectMenu.tsx) does, and moving a project to the
// Trash, from there and, for the one open in the main pane, ⌘⇧⌫. What shows
// in place of the open one shows first, so nothing tries to read what's
// gone. Its skills are pages: one goes as a page does
// (PageView.tsx).

import { type ProjectSummary, failed, workspaceApi } from "./api.ts";
import { ask } from "./Dialogs.tsx";
import type { ProjectActions } from "./pageRows.tsx";
import { projectInstead } from "./navigation.ts";

export interface ProjectRemovalDeps {
  /** The workspace's folder, and its projects. */
  workspace: string;
  projects: ProjectSummary[];
  selectProject: (id: string) => Promise<void>;
  openInbox: () => Promise<void>;
  /** Read the workspace's lists again. */
  reload: () => Promise<unknown>;
  setError: (message: string | null) => void;
}

/**
 * What moves project `shown` to the Trash; undefined with none. `open`: it's
 * the project whose page is open in the main pane.
 */
export function projectRemoval(
  shown: string | null,
  { workspace, projects, selectProject, openInbox, reload, setError }: ProjectRemovalDeps,
  open = true,
): (() => void) | undefined {
  if (!shown) return undefined;
  const project = shown;
  // The project, with its skills and its own databases: asked first. Another
  // project shows in its place (the Inbox when there's none).
  return () =>
    void (async () => {
      const name = projects.find((a) => a.id === project)?.name || "Untitled project";
      const confirmed = await ask(
        `Move “${name}” to the Trash, with its skills, notes and its own databases? It can be restored from there.`,
        { title: "Delete project", okLabel: "Move to Trash", danger: true },
      );
      if (!confirmed) return;
      if (open) {
        const instead = projectInstead(projects, project);
        if (instead) await selectProject(instead);
        else await openInbox();
      }
      try {
        await workspaceApi(workspace).projects.remove(project);
        void reload();
      } catch (e) {
        if (open) void selectProject(project);
        setError(failed("move the project to the Trash", e));
      }
    })();
}

/** What the project menus do; `open` is the project whose page is open in the main pane. */
export function projectActions(
  deps: ProjectRemovalDeps & {
    open: string | null;
    chat: (project: string) => void;
    newSkill: (project: string) => Promise<unknown>;
    /** A project changed: the lists, and its page if it's open, read it again. */
    projectChanged: () => void;
  },
): ProjectActions {
  const { workspace, open, chat, newSkill, projectChanged, reload, setError } = deps;
  return {
    rename: (id, name) =>
      void workspaceApi(workspace)
        .projects.set(id, "name", name)
        .catch((e) => setError(failed("rename the project", e)))
        // A project's page, if one is open, shows the new name too.
        .then(() => (open ? projectChanged() : void reload())),
    chat,
    newSkill: (id) => void newSkill(id),
    remove: (id) => projectRemoval(id, deps, open === id)?.(),
  };
}
