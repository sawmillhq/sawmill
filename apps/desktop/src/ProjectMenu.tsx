// "…" for a project: on its row in Work's sidebar (also on a right-click)
// and in the title bar of its page. Headed "Project", as a page's menu is by
// what kind of page it is (PageMenu.tsx): rename, a new chat with it, a new
// skill, and the Trash, which asks first.
import { useState } from "react";
import { AppWindow, Ellipsis, Pencil, SquarePen, Trash2, Zap } from "lucide-react";
import type { ProjectSummary } from "./api.ts";
import { MenuItem } from "./PageMenu.tsx";
import { type Point, Popover } from "./Popover.tsx";

/** What the menu does to its project. */
export interface ProjectMenuActions {
  /** Its name, edited in place: on its page, or in its row. */
  rename: () => void;
  chat: () => void;
  newSkill: () => void;
  remove: () => void;
  /** On its row in the sidebar: its page in a new tab (tabs.ts). */
  openInNewTab?: () => void;
}

export function ProjectMenu({
  project,
  actions,
  open: controlled,
  onOpenChange,
  at,
  triggerClass = "icon-button",
}: {
  project: ProjectSummary;
  actions: ProjectMenuActions;
  /** Set by a row, which also opens it on a right-click, `at` the pointer. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  at?: Point | null;
  triggerClass?: string;
}) {
  const [own, setOwn] = useState(false);
  const open = controlled ?? own;
  const setOpen = onOpenChange ?? setOwn;
  const name = project.name || "Untitled project";
  const act = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <Popover
      label={name}
      open={open}
      at={at}
      onOpenChange={setOpen}
      trigger={(toggle, expanded) => (
        <button
          className={triggerClass}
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
          <div className="db-menu-title">Project</div>
          {actions.openInNewTab && <MenuItem icon={<AppWindow size={14} />} label="Open in new tab" first onClick={act(actions.openInNewTab)} />}
          <MenuItem icon={<Pencil size={14} />} label="Rename" first={!actions.openInNewTab} onClick={act(actions.rename)} />
          <MenuItem icon={<SquarePen size={14} />} label={`New chat with ${name}`} onClick={act(actions.chat)} />
          <MenuItem icon={<Zap size={14} />} label="New skill" onClick={act(actions.newSkill)} />
          <div className="menu-separator" role="separator" />
          <MenuItem icon={<Trash2 size={14} />} label="Move to Trash…" danger onClick={act(actions.remove)} />
        </>
      )}
    </Popover>
  );
}
