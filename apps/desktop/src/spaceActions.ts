// What the sidebar and the keyboard do to the spaces and their pages:
// making, moving and importing pages, and changing, reordering and
// favouriting spaces. Each saves the open page first where that matters,
// and says in the window's banner what couldn't be done.

import { type WorkspaceEntry, type WorkspaceInfo, type PageSummary, api, failed, spaceApi } from "./api.ts";
import { message } from "./Dialogs.tsx";
import { importNotice } from "./importing.ts";
import type { PageMove } from "./pageMoves.ts";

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
}

export function spaceActions({ flush, reload, refresh, setSpaces, updateInfo, setError, show, expand }: SpaceActionsDeps) {
  const create = async (space: string, parent: string | null, title = "", kind: "page" | "database" = "page") => {
    try {
      await flush();
      const at = spaceApi(space);
      const id = kind === "database" ? await at.createDatabasePage(title, parent) : await at.createPage(title, parent);
      await reload(space);
      show(space, id);
      expand(space);
    } catch (e) {
      setError(failed(kind === "database" ? "make the database" : "make the page", e));
    }
  };

  const movePage = async (space: string, id: string, move: PageMove) => {
    try {
      await spaceApi(space).movePage(id, move.parent, move.positions, move.agent, move.library);
    } catch (e) {
      setError(failed("move the page", e));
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

  return { create, movePage, importPages, changeSpaces, reorderSpaces, setFavorite };
}
