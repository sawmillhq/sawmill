// What the sidebar, the page menus and the keyboard do to the workspace and
// its pages: making, renaming, duplicating, moving, deleting and importing
// pages, favourites, and changing workspaces. Each saves the open page
// first where that matters, and says in the window's banner what couldn't
// be done.

import { type WorkspaceEntry, type WorkspaceInfo, type PageSummary, api, failed, workspaceApi } from "./api.ts";
import { message } from "./Dialogs.tsx";
import { importNotice } from "./importing.ts";
import type { PageMove } from "./pageMoves.ts";
import type { PageActions } from "./pageRows.tsx";

export interface WorkspaceActionsDeps {
  /** Save the open page. */
  flush: () => Promise<void> | undefined;
  /** Read the workspace's lists again. */
  reload: () => Promise<PageSummary[]>;
  /** List the workspaces again. */
  refresh: () => Promise<WorkspaceEntry[]>;
  updateInfo: (w: WorkspaceInfo) => void;
  setError: (message: string | null) => void;
  /** Open a page that was just made or imported, in the main pane. */
  show: (id: string) => void;
  /** A page changed here: the open one reads it again. */
  reread: () => void;
  /** Move page `id` to the Trash if it's the open one, and say whether it was. */
  removeOpen: (id: string) => boolean;
}

/** What's done in `workspace` (its folder). */
export function workspaceActions(workspace: string, deps: WorkspaceActionsDeps) {
  const { flush, reload, refresh, updateInfo, setError, show, reread, removeOpen } = deps;
  const at = workspaceApi(workspace);
  /** A page, or a page showing a database: a new one, or `database` when given; at the top of `folder` when given. */
  const create = async (
    parent: string | null,
    title = "",
    kind: "page" | "database" = "page",
    database: string | null = null,
    folder: string | null = null,
  ) => {
    try {
      await flush();
      const id =
        kind === "database"
          ? await at.createDatabasePage(title, parent, database, folder)
          : await at.createPage(title, parent, folder);
      await reload();
      show(id);
    } catch (e) {
      setError(failed(kind === "database" ? "make the database" : "make the page", e));
    }
  };

  const movePage = async (id: string, move: PageMove) => {
    try {
      await at.movePage(id, move.parent, move.positions, move.project, move.library, move.folder);
    } catch (e) {
      setError(failed("move the page", e));
    }
    await reload();
  };

  // From a row's menu: the open page, if it's that one, shows the new title too.
  const renamePage = async (id: string, title: string) => {
    try {
      await flush();
      await at.renamePage(id, title);
      reread();
    } catch (e) {
      setError(failed("rename the page", e));
    }
    await reload();
  };

  // With what was typed last; the copy opens.
  const duplicatePage = async (id: string) => {
    try {
      await flush();
      const copy = await at.duplicatePage(id);
      await reload();
      show(copy);
    } catch (e) {
      setError(failed("duplicate the page", e));
    }
  };

  // Saved first: the open page may be inside it.
  const removePage = async (id: string) => {
    try {
      await flush();
      await at.deletePage(id);
    } catch (e) {
      setError(failed("move the page to the Trash", e));
    }
    await reload();
  };

  const importPages = async (sources: string[]) => {
    try {
      await flush();
      const result = await at.importMarkdown(sources, null);
      await reload();
      if (result.pages.length) show(result.pages[0]);
      const notice = importNotice(result);
      if (notice) await message(notice, { title: "Import" });
    } catch (e) {
      setError(failed("import the files", e));
    }
  };

  // Closing, moving, deleting or locating a workspace: save the open page
  // first, so its last edits land where they belong, then list the
  // workspaces again (with none open, the welcome screen shows).
  const changeWorkspaces = async (change: () => Promise<unknown>) => {
    try {
      await flush();
      await change();
    } catch (e) {
      setError(failed("make that change", e));
    }
    await refresh().catch((e) => setError(failed("read the workspaces", e)));
  };

  const setFavorite = (id: string, favorite: boolean) =>
    void api
      .setFavorite(workspace, id, favorite)
      .then(updateInfo, (e) => setError(failed(favorite ? "add it to Favorites" : "take it out of Favorites", e)));

  // What a page's menu does, in the title bar and on its row (PageMenu.tsx).
  const pageActions: PageActions = {
    rename: (id, title) => void renamePage(id, title),
    duplicate: (id) => void duplicatePage(id),
    setFavorite,
    // Saved first: the open page may be the one that moves to the other mode.
    move: (id, move) => void Promise.resolve(flush()).then(() => movePage(id, move)),
    remove: (id) => void (removeOpen(id) || removePage(id)),
  };

  return { create, movePage, importPages, changeWorkspaces, setFavorite, pageActions };
}
