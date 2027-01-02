// The page and agent menus (PageMenu.tsx, ProjectMenu.tsx) as the window
// shows them: in the title bar, and on the rows of a list (Library's tree,
// the agents, a skill on its agent's page, Favorites), where "…" at the row's end or a
// right-click anywhere on it opens one, with "Open in new tab" first, and
// "Rename" turns the row's title into a field. One list opens
// one menu at a time. The window says, through `PageRowsContext`, what the
// menu acts on.
import { type ComponentProps, createContext, type MouseEvent, useContext, useState } from "react";
import { ProjectMenu } from "./ProjectMenu.tsx";
import type { ProjectSummary, FolderInfo, PageSummary, WorkspaceInfo } from "./api.ts";
import { PageMenu } from "./PageMenu.tsx";
import type { PageMove } from "./pageMoves.ts";
import type { Point } from "./Popover.tsx";
import { NameInput } from "./WorkspaceName.tsx";

/** What the menus do, to page `id` of the workspace. */
export interface PageActions {
  rename: (id: string, title: string) => void;
  duplicate: (id: string) => void;
  setFavorite: (id: string, favorite: boolean) => void;
  move: (id: string, move: PageMove) => void;
  remove: (id: string) => void;
}

/** What the agent menus do, to agent `id` of the workspace. */
export interface ProjectActions {
  rename: (id: string, name: string) => void;
  chat: (id: string) => void;
  newSkill: (id: string) => void;
  remove: (id: string) => void;
}

export interface PageRows {
  actions: PageActions;
  projectActions: ProjectActions;
  /** The workspace the window shows, and its pages, agents and folders of pages. */
  workspace: WorkspaceInfo;
  pages: PageSummary[];
  projects: ProjectSummary[];
  folders: FolderInfo[];
  /** A row's page or agent, opened in a new tab (tabs.ts). */
  openInNewTab: (open: { page: string } | { agent: string }) => void;
  /** A new page under `page`, a page of `agent`'s: made untitled, and opened to be titled. */
  newPageIn: (agent: string, page: string) => void;
}

export const PageRowsContext = createContext<PageRows | null>(null);

/** A row's menu or field, by a key unique in the list. */
export function useRowMenus() {
  const [menu, setMenu] = useState<{ key: string; at: Point | null } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  return {
    menu,
    setMenu,
    renaming,
    setRenaming,
    /** For the row's `onContextMenu`: its menu, at the pointer. */
    onContextMenu: (key: string) => (e: MouseEvent) => {
      // A right-click in the open menu, or in the title being edited, is theirs.
      if ((e.target as HTMLElement).closest(".menu, input")) return;
      e.preventDefault();
      setMenu({ key, at: { left: e.clientX, top: e.clientY } });
    },
  };
}

export type RowMenus = ReturnType<typeof useRowMenus>;

/** Whether a press on a row started in its menu or its title field, which take it themselves. */
export const inRowControl = (target: EventTarget) => !!(target as HTMLElement).closest(".menu, input");

/**
 * Page `page`'s menu, acting through `PageRowsContext`: in the title bar,
 * and on a row. `rename` is where its title is edited.
 */
export function WorkspacePageMenu({
  page,
  rename,
  inNewTab = false,
  lock,
  ...rest
}: {
  page: PageSummary;
  rename: () => void;
  inNewTab?: boolean;
  /** In the title bar: whether the open page is locked, and locking or unlocking it. */
  lock?: { locked: boolean; set: (locked: boolean) => void };
} & Pick<
  ComponentProps<typeof PageMenu>,
  "open" | "onOpenChange" | "at" | "triggerClass"
>) {
  const shared = useContext(PageRowsContext);
  if (!shared) return null;
  const { actions, workspace } = shared;
  return (
    <PageMenu
      page={page}
      pages={shared.pages}
      projects={shared.projects}
      folders={shared.folders}
      workspace={workspace}
      favorite={workspace.favorites.includes(page.id)}
      locked={lock?.locked}
      actions={{
        rename,
        duplicate: () => actions.duplicate(page.id),
        setFavorite: (on) => actions.setFavorite(page.id, on),
        move: (move) => actions.move(page.id, move),
        remove: () => actions.remove(page.id),
        openInNewTab: inNewTab ? () => shared.openInNewTab({ page: page.id }) : undefined,
        setLocked: lock?.set,
        newInside: page.project ? () => shared.newPageIn(page.project!, page.id) : undefined,
      }}
      {...rest}
    />
  );
}

/** The "…" at the end of page `page`'s row, with its menu. */
export function RowPageMenu({ rows, rowKey, page }: { rows: RowMenus; rowKey: string; page: PageSummary }) {
  const open = rows.menu?.key === rowKey;
  return (
    <WorkspacePageMenu
      page={page}
      rename={() => rows.setRenaming(rowKey)}
      inNewTab
      open={open}
      at={open ? rows.menu!.at : null}
      onOpenChange={(on) => rows.setMenu(on ? { key: rowKey, at: null } : null)}
      triggerClass="icon-button row-action"
    />
  );
}

/** Agent `agent`'s menu, acting through `PageRowsContext`. `rename` is where its name is edited. */
export function WorkspaceProjectMenu({
  agent,
  rename,
  inNewTab = false,
  ...rest
}: { agent: ProjectSummary; rename: () => void; inNewTab?: boolean } & Pick<
  ComponentProps<typeof ProjectMenu>,
  "open" | "onOpenChange" | "at" | "triggerClass"
>) {
  const shared = useContext(PageRowsContext);
  if (!shared) return null;
  const { projectActions: actions } = shared;
  return (
    <ProjectMenu
      agent={agent}
      actions={{
        rename,
        chat: () => actions.chat(agent.id),
        newSkill: () => actions.newSkill(agent.id),
        remove: () => actions.remove(agent.id),
        openInNewTab: inNewTab ? () => shared.openInNewTab({ agent: agent.id }) : undefined,
      }}
      {...rest}
    />
  );
}

/** The "…" at the end of an agent's row, with its menu. */
export function RowProjectMenu({ rows, rowKey, agent }: { rows: RowMenus; rowKey: string; agent: ProjectSummary }) {
  const open = rows.menu?.key === rowKey;
  return (
    <WorkspaceProjectMenu
      agent={agent}
      rename={() => rows.setRenaming(rowKey)}
      inNewTab
      open={open}
      at={open ? rows.menu!.at : null}
      onOpenChange={(on) => rows.setMenu(on ? { key: rowKey, at: null } : null)}
      triggerClass="icon-button row-action"
    />
  );
}

/** A row's title as a field, while it's renamed: a page's, or with `agent` an agent's name. */
export function RowTitleInput({ rows, page, agent }: { rows: RowMenus } & (
  | { page: PageSummary; agent?: undefined }
  | { agent: ProjectSummary; page?: undefined }
)) {
  const shared = useContext(PageRowsContext);
  return (
    <NameInput
      name={page ? page.title : agent.name}
      label={page ? "Page title" : "Project name"}
      className="tree-rename"
      onDone={(name) => {
        rows.setRenaming(null);
        if (name === null || !shared) return;
        if (page) shared.actions.rename(page.id, name);
        else shared.projectActions.rename(agent.id, name);
      }}
    />
  );
}
