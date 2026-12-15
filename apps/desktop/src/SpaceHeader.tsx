import { type ReactNode, useCallback, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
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
 * A space's row in the sidebar, above its page tree: clicking the name
 * shows or hides the tree, "+" asks what to add (AddPageDialog.tsx), and
 * "…" or a right-click has the rest (renaming, its icon, a new folder, importing, its
 * folder in the file manager or a terminal, its settings, deleting), headed "Workspace" as a page's menu is by its kind.
 * A space that isn't open shows why, with "Locate…" for one whose folder
 * has gone, "Try again" for one that didn't open, and "Remove".
 */
export function SpaceHeader({
  entry,
  expanded,
  trouble,
  onToggle,
  onCreate,
  onNewFolder,
  onImport,
  onRenamed,
  onOpenSettings,
  onSpacesChange,
  onError,
}: {
  entry: WorkspaceEntry;
  /** Its page tree shows. */
  expanded: boolean;
  /** How its sync stands, when its changes aren't reaching other devices. */
  trouble: string | null;
  onToggle: () => void;
  onCreate: () => void;
  /** Name a new folder of pages, below the others. */
  onNewFolder: () => void;
  onImport: (sources: string[]) => void;
  onRenamed: (w: WorkspaceInfo) => void;
  onOpenSettings: () => void;
  /** Saves the open page, makes the change, then lists the workspaces again. */
  onSpacesChange: (change: () => Promise<unknown>) => Promise<void>;
  onError: (message: string) => void;
}) {
  // Open, and where: under "…", or at the pointer after a right-click.
  const [menu, setMenu] = useState<{ at: Point | null } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [pickingIcon, setPickingIcon] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const info = entry.info;

  const closePicker = useCallback(() => setPickingIcon(false), []);
  useDismiss(root, pickingIcon, closePicker);

  const rename = async (name: string | null) => {
    setRenaming(false);
    if (!name || !info) return;
    try {
      onRenamed(await spaceApi(info.path).renameWorkspace(name));
    } catch (e) {
      onError(failed("rename the workspace", e));
    }
  };

  const setIcon = async (icon: string | null) => {
    setPickingIcon(false);
    if (!info) return;
    try {
      onRenamed(await spaceApi(info.path).setWorkspaceIcon(icon));
    } catch (e) {
      onError(failed("change the workspace's icon", e));
    }
  };

  const locate = async () => {
    const path = await pickFolder(`Where is “${entry.name}” now?`);
    if (path) await onSpacesChange(() => locateFolder(entry.path, path));
  };

  const openFolder = (how: "show" | "terminal") => {
    if (!info) return;
    const at = spaceApi(info.path);
    (how === "show" ? at.showWorkspaceFolder() : at.openWorkspaceTerminal()).catch((e) =>
      onError(failed(how === "show" ? "show the workspace's folder" : "open a terminal in the workspace's folder", e)),
    );
  };

  const item = (icon: ReactNode, label: string, act: () => void, options: { danger?: boolean; first?: boolean } = {}) => (
    <MenuItem icon={icon} label={label} {...options} onClick={() => (setMenu(null), act())} />
  );

  if (!info) {
    return (
      <div className="space-header closed" title={entry.missing ? `Not found at ${entry.path}` : entry.path}>
        <WorkspaceAvatar name={entry.name} size={18} />
        <span className="space-name">{entry.name}</span>
        <span className="space-note">{entry.missing ? "Not found" : "Didn't open"}</span>
        {entry.missing ? (
          <button
            className="icon-button"
            title={`Locate “${entry.name}”…`}
            aria-label={`Locate “${entry.name}”`}
            onClick={() => void locate()}
          >
            <FolderSearch size={14} />
          </button>
        ) : (
          <button
            className="icon-button"
            title="Try again"
            aria-label={`Open “${entry.name}” again`}
            onClick={() => void onSpacesChange(() => api.openWorkspace(entry.path))}
          >
            <RotateCw size={14} />
          </button>
        )}
        <button
          className="icon-button"
          title="Remove from the sidebar (doesn't delete anything)"
          aria-label={`Remove “${entry.name}” from the sidebar`}
          onClick={() => void onSpacesChange(() => api.forgetWorkspace(entry.path))}
        >
          <X size={14} />
        </button>
      </div>
    );
  }

  if (renaming) {
    return (
      <div className="space-header">
        <NameInput name={info.name} label="Workspace name" className="workspace-name" onDone={(name) => void rename(name)} />
      </div>
    );
  }

  return (
    <div
      className="space-header"
      ref={root}
      onContextMenu={(e) => {
        if ((e.target as HTMLElement).closest(".menu")) return;
        e.preventDefault();
        setMenu({ at: { left: e.clientX, top: e.clientY } });
      }}
    >
      <button
        className="space-toggle"
        aria-expanded={expanded}
        title={info.name}
        onClick={onToggle}
      >
        <span className="space-chevron" aria-hidden>
          {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </span>
        <WorkspaceAvatar name={info.name} icon={info.icon} workspace={info.path} size={18} />
        <span className="space-name">{info.name}</span>
        {trouble && <CloudAlert size={13} className="space-mark" aria-label={trouble} />}
      </button>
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
      <button
        className="icon-button space-action"
        title="Add a page or database"
        aria-label={`Add to “${info.name}”`}
        onClick={onCreate}
      >
        <Plus size={15} />
      </button>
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
