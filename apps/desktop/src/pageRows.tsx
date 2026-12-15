// The page and agent menus (PageMenu.tsx, AgentMenu.tsx) as the window
// shows them: in the title bar, and on the sidebar's rows (Library's tree,
// the agents and their skills, Favorites), where "…" at the row's end or a
// right-click anywhere on it opens one, with "Open in new tab" first, and
// "Rename" turns the row's title into a field. One list opens
// one menu at a time. The window says, through `PageRowsContext`, what the
// menu acts on.
import { type ComponentProps, createContext, type MouseEvent, useContext, useState } from "react";
import { AgentMenu } from "./AgentMenu.tsx";
import type { AgentSummary, FolderInfo, PageSummary, WorkspaceInfo } from "./api.ts";
import { PageMenu } from "./PageMenu.tsx";
import type { PageMove } from "./pageMoves.ts";
import type { Point } from "./Popover.tsx";
import { NameInput } from "./WorkspaceName.tsx";

/** What the menus do, to page `id` of `space` (its folder). */
export interface PageActions {
  rename: (space: string, id: string, title: string) => void;
  duplicate: (space: string, id: string) => void;
  setFavorite: (space: string, id: string, favorite: boolean) => void;
  move: (space: string, id: string, move: PageMove) => void;
  remove: (space: string, id: string) => void;
}

/** What the agent menus do, to agent `id` of `space`. */
export interface AgentActions {
  rename: (space: string, id: string, name: string) => void;
  chat: (space: string, id: string) => void;
  newSkill: (space: string, id: string) => void;
  remove: (space: string, id: string) => void;
}

export interface PageRows {
  actions: PageActions;
  agentActions: AgentActions;
  /** The workspace the window shows. */
  workspace: WorkspaceInfo;
  /** Each workspace's pages, agents and folders of pages, by its folder. */
  pages: Record<string, PageSummary[]>;
  agents: Record<string, AgentSummary[]>;
  folders: Record<string, FolderInfo[]>;
  /** A row's page or agent, opened in a new tab (tabs.ts). */
  openInNewTab: (space: string, open: { page: string } | { agent: string }) => void;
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
 * Page `page`'s menu in `space`, acting through `PageRowsContext`: in the
 * title bar, and on a row. `rename` is where its title is edited.
 */
export function SpacePageMenu({
  space,
  page,
  rename,
  inNewTab = false,
  lock,
  ...rest
}: {
  space: string;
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
  const info = shared?.workspace.path === space ? shared.workspace : undefined;
  if (!shared || !info) return null;
  const { actions } = shared;
  return (
    <PageMenu
      page={page}
      pages={shared.pages[space] ?? []}
      agents={shared.agents[space] ?? []}
      folders={shared.folders[space] ?? []}
      space={info}
      favorite={info.favorites.includes(page.id)}
      locked={lock?.locked}
      actions={{
        rename,
        duplicate: () => actions.duplicate(space, page.id),
        setFavorite: (on) => actions.setFavorite(space, page.id, on),
        move: (move) => actions.move(space, page.id, move),
        remove: () => actions.remove(space, page.id),
        openInNewTab: inNewTab ? () => shared.openInNewTab(space, { page: page.id }) : undefined,
        setLocked: lock?.set,
      }}
      {...rest}
    />
  );
}

/** The "…" at the end of page `page`'s row in `space`, with its menu. */
export function RowPageMenu({ rows, rowKey, space, page }: { rows: RowMenus; rowKey: string; space: string; page: PageSummary }) {
  const open = rows.menu?.key === rowKey;
  return (
    <SpacePageMenu
      space={space}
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

/** Agent `agent`'s menu in `space`, acting through `PageRowsContext`. `rename` is where its name is edited. */
export function SpaceAgentMenu({
  space,
  agent,
  rename,
  inNewTab = false,
  ...rest
}: { space: string; agent: AgentSummary; rename: () => void; inNewTab?: boolean } & Pick<
  ComponentProps<typeof AgentMenu>,
  "open" | "onOpenChange" | "at" | "triggerClass"
>) {
  const shared = useContext(PageRowsContext);
  if (!shared) return null;
  const { agentActions: actions } = shared;
  return (
    <AgentMenu
      agent={agent}
      actions={{
        rename,
        chat: () => actions.chat(space, agent.id),
        newSkill: () => actions.newSkill(space, agent.id),
        remove: () => actions.remove(space, agent.id),
        openInNewTab: inNewTab ? () => shared.openInNewTab(space, { agent: agent.id }) : undefined,
      }}
      {...rest}
    />
  );
}

/** The "…" at the end of an agent's row, with its menu. */
export function RowAgentMenu({ rows, rowKey, space, agent }: { rows: RowMenus; rowKey: string; space: string; agent: AgentSummary }) {
  const open = rows.menu?.key === rowKey;
  return (
    <SpaceAgentMenu
      space={space}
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
export function RowTitleInput({ rows, space, page, agent }: { rows: RowMenus; space: string } & (
  | { page: PageSummary; agent?: undefined }
  | { agent: AgentSummary; page?: undefined }
)) {
  const shared = useContext(PageRowsContext);
  return (
    <NameInput
      name={page ? page.title : agent.name}
      label={page ? "Page title" : "Agent name"}
      className="tree-rename"
      onDone={(name) => {
        rows.setRenaming(null);
        if (name === null || !shared) return;
        if (page) shared.actions.rename(space, page.id, name);
        else shared.agentActions.rename(space, agent.id, name);
      }}
    />
  );
}
