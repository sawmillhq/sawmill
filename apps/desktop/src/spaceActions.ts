// What the sidebar, the page menus and the keyboard do to the spaces and
// their pages: making, renaming, duplicating, moving, deleting and
// importing pages, favourites, and changing and reordering spaces. Each saves the open page first where that matters,
// and says in the window's banner what couldn't be done.

import { type WorkspaceEntry, type WorkspaceInfo, type PageSummary, api, failed, spaceApi } from "./api.ts";
import { message } from "./Dialogs.tsx";
import { importNotice } from "./importing.ts";
import type { PageMove } from "./pageMoves.ts";
import type { PageActions } from "./pageRows.tsx";

export interface SpaceActionsDeps {
  /** Save the open page. */
  flush: () => Promise<void> | undefined;
  /** Read a space's lists again. */
  reload: (space: string) => Promise<PageSummary[]>;
  /** List the spaces again. */
  refresh: () => Promise<WorkspaceEntry[]>;
  setSpaces: (update: (now: WorkspaceEntry[] | null) => WorkspaceEntry[] | null) => void;
  updateInfo: (w: WorkspaceInfo) => void;
  setError: (message: string | null) => void;
  /** Open a page that was just made or imported, in the main pane. */
  show: (space: string, id: string) => void;
  /** Show a space's page tree. */
  expand: (space: string) => void;
  /** A page of the space changed here: the open one reads it again. */
  reread: (space: string) => void;
  /** Move page `id` to the Trash if it's the open one, and say whether it was. */
  removeOpen: (space: string, id: string) => boolean;
}

export function spaceActions(deps: SpaceActionsDeps) {
  const { flush, reload, refresh, setSpaces, updateInfo, setError, show, expand, reread, removeOpen } = deps;
  /** A page, or a page showing a database: a new one, or `database` when given; at the top of `folder` when given. */
  const create = async (
    space: string,
    parent: string | null,
    title = "",
    kind: "page" | "database" = "page",
    database: string | null = null,
    folder: string | null = null,
  ) => {
    try {
      await flush();
      const at = spaceApi(space);
      const id =
        kind === "database"
          ? await at.createDatabasePage(title, parent, database, folder)
          : await at.createPage(title, parent, folder);
      await reload(space);
      show(space, id);
      expand(space);
    } catch (e) {
      setError(failed(kind === "database" ? "make the database" : "make the page", e));
    }
  };

  const movePage = async (space: string, id: string, move: PageMove) => {
    try {
      await spaceApi(space).movePage(id, move.parent, move.positions, move.agent, move.library, move.folder);
    } catch (e) {
      setError(failed("move the page", e));
    }
    await reload(space);
  };

  // From a row's menu: the open page, if it's that one, shows the new title too.
  const renamePage = async (space: string, id: string, title: string) => {
    try {
      await flush();
      await spaceApi(space).renamePage(id, title);
      reread(space);
    } catch (e) {
      setError(failed("rename the page", e));
    }
    await reload(space);
  };

  // With what was typed last; the copy opens.
  const duplicatePage = async (space: string, id: string) => {
    try {
      await flush();
      const copy = await spaceApi(space).duplicatePage(id);
      await reload(space);
      show(space, copy);
    } catch (e) {
      setError(failed("duplicate the page", e));
    }
  };

  // Saved first: the open page may be inside it.
  const removePage = async (space: string, id: string) => {
    try {
      await flush();
      await spaceApi(space).deletePage(id);
    } catch (e) {
      setError(failed("move the page to the Trash", e));
    }
    await reload(space);
  };

  const importPages = async (space: string, sources: string[]) => {
    try {
      await flush();
      const result = await spaceApi(space).importMarkdown(sources, null);
      await reload(space);
      if (result.pages.length) show(space, result.pages[0]);
      const notice = importNotice(result);
      if (notice) await message(notice, { title: "Import" });
    } catch (e) {
      setError(failed("import the files", e));
    }
  };

  // Closing, moving, deleting or locating a space: save the open page
  // first, so its last edits land where they belong, then list the spaces
  // again (with none open, the welcome screen shows).
  const changeSpaces = async (change: () => Promise<unknown>) => {
    try {
      await flush();
      await change();
    } catch (e) {
      setError(failed("make that change", e));
    }
    await refresh().catch((e) => setError(failed("read the workspaces", e)));
  };

  // Shown in the new order at once, then saved.
  const reorderSpaces = (order: string[]) => {
    setSpaces((now) => now && order.flatMap((p) => now.filter((s) => s.path === p)));
    api.reorderWorkspaces(order).catch((e) => setError(failed("keep the workspaces in that order", e)));
  };

  const setFavorite = (space: string, id: string, favorite: boolean) =>
    void api
      .setFavorite(space, id, favorite)
      .then(updateInfo, (e) => setError(failed(favorite ? "add it to Favorites" : "take it out of Favorites", e)));

  // What a page's menu does, in the title bar and on its row (PageMenu.tsx).
  const pageActions: PageActions = {
    rename: (space, id, title) => void renamePage(space, id, title),
    duplicate: (space, id) => void duplicatePage(space, id),
    setFavorite,
    // Saved first: the open page may be the one that moves to the other mode.
    move: (space, id, move) => void Promise.resolve(flush()).then(() => movePage(space, id, move)),
    remove: (space, id) => void (removeOpen(space, id) || removePage(space, id)),
  };

  return { create, movePage, importPages, changeSpaces, reorderSpaces, setFavorite, pageActions };
}
