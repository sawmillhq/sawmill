import { type ReactNode, useCallback, useRef, useState } from "react";
import {
  AppWindow,
  Check,
  ChevronsUpDown,
  CloudAlert,
  Ellipsis,
  FileText,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  Pencil,
  Plus,
  RotateCw,
  Settings,
  SmilePlus,
  SquareTerminal,
  Trash2,
  X,
} from "lucide-react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { type WorkspaceEntry, type WorkspaceInfo, api, failed, spaceApi } from "./api.ts";
import { pickFolder, useDismiss } from "./menu.ts";
import { MenuItem } from "./PageMenu.tsx";
import { type Point, Popover } from "./Popover.tsx";
import { DeleteWorkspace } from "./DeleteWorkspace.tsx";
import { showInFolderLabel } from "./fileManager.ts";
import { WorkspaceAvatar } from "./Graphics.tsx";
import { IconPicker } from "./IconPicker.tsx";
import { locateFolder } from "./trust.ts";
import { NameInput } from "./WorkspaceName.tsx";

/** Markdown files, or a whole folder (an Obsidian vault, a Notion export, a docs folder), to import. */
async function pickMarkdown(folder: boolean): Promise<string[]> {
  const picked = folder
    ? await openDialog({ directory: true, title: "Import a folder of Markdown files" })
    : await openDialog({
        multiple: true,
        title: "Import Markdown files",
        filters: [{ name: "Markdown", extensions: ["md", "markdown"] }],
      });
  return picked === null ? [] : Array.isArray(picked) ? picked : [picked];
}

/**
 * The workspace the window shows, at the top of the sidebar, and the switch
 * to another (product-design.md, "One workspace in a window"). Its name
 * opens the list of every workspace on the device, each with its Inbox's
 * count and "Open in new window", and "Add workspace…"; the count on the
 * name is the other workspaces'. A workspace that isn't open says why there,
 * with "Locate…" for one whose folder has gone, "Try again" for one that
 * didn't open, and "Remove". "…" or a right-click has what's done to the
 * workspace itself (renaming, its icon, a new folder, importing, its folder in
 * the file manager or a terminal, its settings, deleting), headed
 * "Workspace" as a page's menu is by its kind.
 */
export function WorkspaceSwitch({
  info,
  spaces,
  inboxCounts,
  trouble,
  onSwitch,
  onAddWorkspace,
  onNewFolder,
  onImport,
  onRenamed,
  onOpenSettings,
  onSpacesChange,
  onError,
}: {
  /** The workspace the window shows. */
  info: WorkspaceInfo;
  /** Every workspace on this device, in order; open ones have `info`. */
  spaces: WorkspaceEntry[];
  /** How many Inbox items each open workspace has for the person, by its folder. */
  inboxCounts: Record<string, number>;
  /** How its sync stands, when its changes aren't reaching other devices. */
  trouble: string | null;
  /** Show another workspace in this window. */
  onSwitch: (path: string) => void;
  onAddWorkspace: () => void;
  /** Name a new folder of pages, below the others. */
  onNewFolder: () => void;
  onImport: (sources: string[]) => void;
  onRenamed: (w: WorkspaceInfo) => void;
  onOpenSettings: () => void;
  /** Saves the open page, makes the change, then lists the workspaces again. */
  onSpacesChange: (change: () => Promise<unknown>) => Promise<void>;
  onError: (message: string) => void;
}) {
  const [switching, setSwitching] = useState(false);
  // Open, and where: under "…", or at the pointer after a right-click.
  const [menu, setMenu] = useState<{ at: Point | null } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [pickingIcon, setPickingIcon] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  // The other workspaces' Inbox items, which this window doesn't list.
  const elsewhere = Object.entries(inboxCounts).reduce((sum, [path, n]) => (path === info.path ? sum : sum + n), 0);

  const closePicker = useCallback(() => setPickingIcon(false), []);
  useDismiss(root, pickingIcon, closePicker);

  const rename = async (name: string | null) => {
    setRenaming(false);
    if (!name) return;
    try {
      onRenamed(await spaceApi(info.path).renameWorkspace(name));
    } catch (e) {
      onError(failed("rename the workspace", e));
    }
  };

  const setIcon = async (icon: string | null) => {
    setPickingIcon(false);
    try {
      onRenamed(await spaceApi(info.path).setWorkspaceIcon(icon));
    } catch (e) {
      onError(failed("change the workspace's icon", e));
    }
  };

  const locate = async (entry: WorkspaceEntry) => {
    const path = await pickFolder(`Where is “${entry.name}” now?`);
    if (path) await onSpacesChange(() => locateFolder(entry.path, path));
  };

  const openWindow = (path: string) => void api.windowOpen(path).catch((e) => onError(failed("open the workspace in a new window", e)));

  const openFolder = (how: "show" | "terminal") => {
    const at = spaceApi(info.path);
    (how === "show" ? at.showWorkspaceFolder() : at.openWorkspaceTerminal()).catch((e) =>
      onError(failed(how === "show" ? "show the workspace's folder" : "open a terminal in the workspace's folder", e)),
    );
  };

  const item = (icon: ReactNode, label: string, act: () => void, options: { danger?: boolean; first?: boolean } = {}) => (
    <MenuItem icon={icon} label={label} {...options} onClick={() => (setMenu(null), act())} />
  );

  /** A workspace in the switch's list: open ones switch, closed ones say why. */
  const row = (entry: WorkspaceEntry, close: () => void) => {
    const shown = entry.path === info.path;
    const count = inboxCounts[entry.path] ?? 0;
    if (!entry.info) {
      return (
        <div key={entry.path} className="switch-row closed" title={entry.missing ? `Not found at ${entry.path}` : entry.path}>
          <button
            role="menuitem"
            className="menu-item"
            aria-label={entry.missing ? `Locate “${entry.name}”` : `Open “${entry.name}” again`}
            onClick={() => (close(), entry.missing ? void locate(entry) : void onSpacesChange(() => api.openWorkspace(entry.path)))}
          >
            <WorkspaceAvatar name={entry.name} size={18} />
            <span className="menu-label">{entry.name}</span>
            <span className="space-note">{entry.missing ? "Not found" : "Didn't open"}</span>
            {entry.missing ? <FolderSearch size={14} aria-hidden /> : <RotateCw size={14} aria-hidden />}
          </button>
          <button
            role="menuitem"
            className="icon-button"
            title="Remove from this device's list (doesn't delete anything)"
            aria-label={`Remove “${entry.name}”`}
            onClick={() => (close(), void onSpacesChange(() => api.forgetWorkspace(entry.path)))}
          >
            <X size={14} />
          </button>
        </div>
      );
    }
    const w = entry.info;
    return (
      <div key={entry.path} className="switch-row">
        <button
          role="menuitem"
          className="menu-item"
          aria-current={shown || undefined}
          aria-label={count ? `${w.name}, ${count} in the Inbox` : w.name}
          onClick={() => (close(), shown || onSwitch(w.path))}
        >
          <WorkspaceAvatar name={w.name} icon={w.icon} workspace={w.path} size={18} />
          <span className="menu-label">{w.name}</span>
          {count > 0 && <span className="sidebar-count">{count}</span>}
          <span className="switch-check" aria-hidden>
            {shown && <Check size={14} />}
          </span>
        </button>
        {!shown && (
          <button
            role="menuitem"
            className="icon-button"
            title="Open in new window"
            aria-label={`Open “${w.name}” in a new window`}
            onClick={() => (close(), openWindow(w.path))}
          >
            <AppWindow size={14} />
          </button>
        )}
      </div>
    );
  };

  if (renaming) {
    return (
      <div className="space-header workspace-switch">
        <NameInput name={info.name} label="Workspace name" className="workspace-name" onDone={(name) => void rename(name)} />
      </div>
    );
  }

  return (
    <div
      className="space-header workspace-switch"
      ref={root}
      onContextMenu={(e) => {
        if ((e.target as HTMLElement).closest(".menu")) return;
        e.preventDefault();
        setMenu({ at: { left: e.clientX, top: e.clientY } });
      }}
    >
      <Popover
        label="Workspaces"
        className="switch-menu"
        open={switching}
        onOpenChange={setSwitching}
        trigger={(toggle, expanded) => (
          <button
            className="space-toggle"
            title="Switch workspace"
            aria-label={elsewhere ? `${info.name}: switch workspace, ${elsewhere} in other workspaces' Inbox` : `${info.name}: switch workspace`}
            aria-haspopup="menu"
            aria-expanded={expanded}
            onClick={toggle}
          >
            <WorkspaceAvatar name={info.name} icon={info.icon} workspace={info.path} size={18} />
            <span className="space-name">{info.name}</span>
            {trouble && <CloudAlert size={13} className="space-mark" aria-label={trouble} />}
            {elsewhere > 0 && <span className="sidebar-count" aria-hidden>{elsewhere}</span>}
            <ChevronsUpDown size={13} className="switch-chevron" aria-hidden />
          </button>
        )}
      >
        {(close) => (
          <>
            <div className="db-menu-title">Workspaces</div>
            {spaces.map((entry) => row(entry, close))}
            <div className="menu-separator" role="separator" />
            {item(<Plus size={14} />, "Add workspace…", () => (close(), onAddWorkspace()))}
          </>
        )}
      </Popover>
      <Popover
        label={info.name}
        open={!!menu}
        at={menu?.at}
        onOpenChange={(open) => setMenu(open ? { at: null } : null)}
        trigger={(toggle, expanded) => (
          <button
            className="icon-button space-action"
            title="More"
            aria-label={`More for “${info.name}”`}
            aria-haspopup="menu"
            aria-expanded={expanded}
            onClick={toggle}
          >
            <Ellipsis size={15} />
          </button>
        )}
      >
        {() => (
          <>
            <div className="db-menu-title">Workspace</div>
            {item(<Pencil size={14} />, "Rename", () => setRenaming(true), { first: true })}
            {item(<SmilePlus size={14} />, info.icon ? "Change icon…" : "Add icon…", () => setPickingIcon(true))}
            {item(<FolderPlus size={14} />, "New folder", onNewFolder)}
            {item(<FileText size={14} />, "Import Markdown files…", () => void pickMarkdown(false).then((s) => s.length && onImport(s)))}
            {item(<FolderOpen size={14} />, "Import a folder…", () => void pickMarkdown(true).then((s) => s.length && onImport(s)))}
            <div className="menu-separator" role="separator" />
            {item(<FolderOpen size={14} />, showInFolderLabel(), () => openFolder("show"))}
            {item(<SquareTerminal size={14} />, "Open in terminal", () => openFolder("terminal"))}
            <div className="menu-separator" role="separator" />
            {item(<Settings size={14} />, "Settings…", onOpenSettings)}
            <div className="menu-separator" role="separator" />
            {item(<Trash2 size={14} />, "Delete workspace…", () => setDeleting(true), { danger: true })}
          </>
        )}
      </Popover>
      {pickingIcon && (
        <IconPicker
          anchor={root}
          hasIcon={!!info.icon}
          onPick={(icon) => void setIcon(icon)}
          onSaveImage={spaceApi(info.path).addWorkspaceAsset}
        />
      )}
      {deleting && <DeleteWorkspace workspace={info.path} onDelete={onSpacesChange} onClose={() => setDeleting(false)} />}
    </div>
  );
}
