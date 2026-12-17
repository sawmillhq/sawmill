// A folder's row in a workspace's page tree, above its pages: clicking it shows
// or hides them, "+" asks what to add at its top, and "…" or a right-click
// has the rest (renaming, its icon, deleting it with its pages; not the
// last folder, as a workspace always has one).
import { type ReactNode, useCallback, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Ellipsis, Folder, Pencil, Plus, SmilePlus, Trash2 } from "lucide-react";
import { type FolderInfo, failed, workspaceApi } from "./api.ts";
import { ask } from "./Dialogs.tsx";
import { IconPicker, PlainIcon } from "./IconPicker.tsx";
import { useDismiss } from "./menu.ts";
import { MenuItem } from "./PageMenu.tsx";
import { type Point, Popover } from "./Popover.tsx";
import { NameInput } from "./WorkspaceName.tsx";

/** What a folder's row does, besides showing and hiding its pages. */
export interface FolderActions {
  /** Add a page or database at the folder's top. */
  add: (folder: string) => void;
  /** A folder changed: list the workspace's folders and pages again. */
  changed: () => void;
  /** Put the workspace's folders in this order, by id. */
  reorder: (order: string[]) => void;
  onError: (message: string) => void;
}

/** A folder's icon: its own, or a folder. */
export function FolderIcon({ icon, size }: { icon: string | null; size: number }) {
  return icon ? <PlainIcon icon={icon} size={size} /> : <Folder size={size - 1} aria-hidden />;
}

export function FolderHeader({
  workspace,
  folder,
  open,
  only,
  dropTarget,
  onToggle,
  actions,
}: {
  workspace: string;
  folder: FolderInfo;
  /** Its pages show. */
  open: boolean;
  /** It's the workspace's last folder, which can't be deleted. */
  only: boolean;
  /** A page dragged onto it would go in it. */
  dropTarget: boolean;
  onToggle: () => void;
  actions: FolderActions;
}) {
  const [menu, setMenu] = useState<{ at: Point | null } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [pickingIcon, setPickingIcon] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const closePicker = useCallback(() => setPickingIcon(false), []);
  useDismiss(root, pickingIcon, closePicker);
  const at = workspaceApi(workspace).folders;
  const name = folder.name || "Untitled";

  const change = async (what: string, change: () => Promise<unknown>) => {
    try {
      await change();
    } catch (e) {
      actions.onError(failed(what, e));
    }
    actions.changed();
  };

  const rename = (next: string | null) => {
    setRenaming(false);
    if (next) void change("rename the folder", () => at.rename(folder.id, next));
  };

  const setIcon = (icon: string | null) => {
    setPickingIcon(false);
    void change("change the folder's icon", () => at.setIcon(folder.id, icon));
  };

  const remove = async () => {
    const sure = await ask(`Move “${name}” to the Trash, with every page in it? It can be restored from the Trash.`, {
      title: "Delete folder",
      okLabel: "Move to Trash",
      danger: true,
    });
    if (sure) await change("move the folder to the Trash", () => at.remove(folder.id));
  };

  const item = (icon: ReactNode, label: string, act: () => void, options: { danger?: boolean; first?: boolean } = {}) => (
    <MenuItem icon={icon} label={label} {...options} onClick={() => (setMenu(null), act())} />
  );

  if (renaming) {
    return (
      <div className="folder-header">
        <NameInput name={folder.name} label="Folder name" className="folder-name-input" onDone={rename} />
      </div>
    );
  }

  return (
    <div
      className={"folder-header" + (dropTarget ? " drop-target" : "")}
      ref={root}
      onContextMenu={(e) => {
        if ((e.target as HTMLElement).closest(".menu")) return;
        e.preventDefault();
        setMenu({ at: { left: e.clientX, top: e.clientY } });
      }}
    >
      <button className="folder-toggle" aria-expanded={open} title={name} onClick={onToggle}>
        <span className="section-chevron" aria-hidden>
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </span>
        <span className="tree-icon" aria-hidden>
          <FolderIcon icon={folder.icon} size={16} />
        </span>
        <span className="section-name">{name}</span>
      </button>
      <Popover
        label={name}
        open={!!menu}
        at={menu?.at}
        onOpenChange={(open) => setMenu(open ? { at: null } : null)}
        trigger={(toggle, expanded) => (
          <button
            className="icon-button section-action"
            title="More"
            aria-label={`More for “${name}”`}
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
            <div className="db-menu-title">Folder</div>
            {item(<Pencil size={14} />, "Rename", () => setRenaming(true), { first: true })}
            {item(<SmilePlus size={14} />, folder.icon ? "Change icon…" : "Add icon…", () => setPickingIcon(true))}
            {!only && (
              <>
                <div className="menu-separator" role="separator" />
                {item(<Trash2 size={14} />, "Move to Trash…", () => void remove(), { danger: true })}
              </>
            )}
          </>
        )}
      </Popover>
      <button
        className="icon-button section-action"
        title="Add a page or database"
        aria-label={`Add to “${name}”`}
        onClick={() => actions.add(folder.id)}
      >
        <Plus size={15} />
      </button>
      {pickingIcon && <IconPicker anchor={root} hasIcon={!!folder.icon} onPick={setIcon} />}
    </div>
  );
}

/** The field a new folder's name is typed in, where its row will be. */
export function NewFolderInput({ onDone }: { onDone: (name: string | null) => void }) {
  return (
    <div className="folder-header">
      <NameInput
        name=""
        label="New folder's name"
        placeholder="New folder"
        className="folder-name-input"
        onDone={onDone}
      />
    </div>
  );
}
