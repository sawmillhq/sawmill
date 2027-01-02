// Work's sidebar below the Inbox (product-design.md, "The sidebar";
// tasks-design.md, "Work is listed by project"): the chats with Sawyer that
// aren't done, which are of no project and so have no row over them, then
// the workspace's projects, by name, each with its work that isn't done
// under it, one row for a task or a chat of none, and "New project" after
// the last. A project's row opens its page, where its skills and their
// schedules are (ProjectSkills.tsx); its button starts a chat with it, and a
// clock says when a skill of its starts by itself next. Its work folds
// away, and then its row has the signs of it. "…" or a right-click opens
// a project's menu (pageRows.tsx) or a row of work's, which marks it done
// or puts it away until a time: then it's under "Snoozed", after the
// projects, until it's back (snooze.ts). What's done is under "Done"
// (DoneView.tsx). The logic is in projectWork.ts.
import { useState } from "react";
import { AlarmClock, AlarmClockOff, AppWindow, ChevronDown, ChevronRight, CircleCheck, Clock, Ellipsis, Plus, Sparkles, SquarePen, Trash2 } from "lucide-react";
import { StateSign, StateSigns, stateLabel } from "./Activity.tsx";
import type { ActivityRow } from "./activity.ts";
import { entryState, listedWork, workByProject } from "./projectWork.ts";
import { type WorkEntry, workTitle } from "./allWork.ts";
import type { ProjectSummary, PageSummary, WorkspaceInfo } from "./api.ts";
import { ASSISTANT, chatWhen } from "./chat.ts";
import { ProjectIcon } from "./IconPicker.tsx";
import { MenuItem } from "./PageMenu.tsx";
import { type RowMenus, RowProjectMenu, RowTitleInput, useRowMenus } from "./pageRows.tsx";
import { Popover } from "./Popover.tsx";
import { allSchedules, startsNext } from "./schedules.ts";
import { canSnooze, snoozeChoices, snoozedUntil, useSnoozed } from "./snooze.ts";
import { useFoldedProjects } from "./windowPlace.ts";

/** What a row of work does, from a click or its menu. */
export interface WorkActions {
  open: (entry: WorkEntry) => void;
  openInNewTab: (entry: WorkEntry) => void;
  /** Say it's done: it moves to "Done". A task asks first when that ends something open. */
  markDone: (entry: WorkEntry) => void;
  /** Move a chat of no task to the Trash. */
  remove: (chat: ActivityRow) => void;
}

interface ProjectWorkProps {
  /** The workspace the window shows, whose project icons are files in it. */
  workspace: WorkspaceInfo;
  /** Its projects. */
  projects: ProjectSummary[];
  /** Its pages: the skills that start by themselves are among them. */
  pages: PageSummary[];
  /** All of its work (allWork.ts): what isn't done is listed here. */
  work: WorkEntry[];
  /** The project whose page is open. */
  openProject: string | null;
  /** The work in the main pane: a task's id, or a chat's. */
  openWork: string | null;
  /** Open a project's page. */
  onSelect: (id: string) => void;
  /** Make a new project. */
  onNew: () => void;
  /** A new chat with a project's agent. */
  onChat: (project: string) => void;
  actions: WorkActions;
}

/** Sawyer's sign, on a chat with it: the sparkles, as in the chat's picker. */
const sawyer = (
  <span className="tree-icon" aria-hidden>
    <Sparkles className="who-sawyer" size={16} />
  </span>
);

/** Its answer ended: it can be marked done or deleted. */
const ended = (state: ActivityRow["state"]) => state === "idle" || state === "finished";

/** Putting a row of work away and bringing it back (snooze.ts). */
interface Snoozing {
  /** Set on a row that's away: bring it back now. */
  wake?: () => void;
  snooze: (until: number) => void;
}

/** "…" on a row of work, with its menu; `at`: where a right-click opened it. */
function WorkMenu({ rows, rowKey, entry, actions, snoozing }: { rows: RowMenus; rowKey: string; entry: WorkEntry; actions: WorkActions; snoozing: Snoozing }) {
  const open = rows.menu?.key === rowKey;
  const title = workTitle(entry);
  const setOpen = (on: boolean) => rows.setMenu(on ? { key: rowKey, at: null } : null);
  const act = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  const chat = entry.task ? undefined : entry.chat;
  // A task is marked done whatever goes on in it, which asks first; a chat once its answer ended.
  const canEnd = !!entry.task || ended(entryState(entry));
  return (
    <Popover
      label={title}
      open={open}
      at={open ? rows.menu!.at : null}
      onOpenChange={setOpen}
      trigger={(toggle, expanded) => (
        <button className="icon-button row-action" title="More" aria-label={`More for “${title}”`} aria-haspopup="menu" aria-expanded={expanded} onClick={toggle}>
          <Ellipsis size={15} />
        </button>
      )}
    >
      {() => (
        <>
          <div className="db-menu-title">{entry.task ? "Task" : "Chat"}</div>
          <MenuItem icon={<AppWindow size={14} />} label="Open in new tab" first onClick={act(() => actions.openInNewTab(entry))} />
          {canEnd && <MenuItem icon={<CircleCheck size={14} />} label="Mark as done" onClick={act(() => actions.markDone(entry))} />}
          {snoozing.wake ? (
            <MenuItem icon={<AlarmClockOff size={14} />} label="Unsnooze" onClick={act(snoozing.wake)} />
          ) : (
            canSnooze(entry) && (
              <>
                <div className="menu-separator" role="separator" />
                {snoozeChoices(Date.now()).map(({ label, until }) => (
                  <MenuItem key={label} icon={<AlarmClock size={14} />} label={label} onClick={act(() => snoozing.snooze(until))} />
                ))}
              </>
            )
          )}
          {chat && ended(chat.state) && (
            <>
              <div className="menu-separator" role="separator" />
              <MenuItem icon={<Trash2 size={14} />} label="Move to Trash" danger onClick={act(() => actions.remove(chat))} />
            </>
          )}
        </>
      )}
    </Popover>
  );
}

export function ProjectWork({ workspace, projects, pages, work, openProject, openWork, onSelect, onNew, onChat, actions }: ProjectWorkProps) {
  const rows = useRowMenus();
  const folded = useFoldedProjects();
  // Whose list shows all of its work, until the window closes.
  const [whole, setWhole] = useState<Set<string>>(new Set());
  const snoozed = useSnoozed(workspace.path, work);
  // "Snoozed" shows what's away; folded again when the window opens.
  const [showAway, setShowAway] = useState(false);
  const away = new Map(snoozed.away.map(({ entry, until }) => [entry, until]));
  const byProject = workByProject(
    work.filter((entry) => !away.has(entry)),
    projects,
  );
  const named = [...projects].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  const now = Date.now();

  /** The rows of work with Sawyer (`project` null) or under a project, and whether they show. */
  const under = (project: ProjectSummary | null) => {
    const id = project?.id ?? "";
    const entries = byProject.get(project?.id ?? null) ?? [];
    const { listed, more } = listedWork(entries);
    const all = whole.has(id);
    return { id, entries, open: !folded.collapsed.has(id), shown: all ? entries : listed, more, all };
  };

  /**
   * A row of work; `loose`: with Sawyer, so with Sawyer's sign, where a
   * project's row has its icon. One that's away says when it's back.
   */
  const workRow = (entry: WorkEntry, loose: boolean) => {
    const id = entry.task?.id ?? entry.chat!.id;
    const rowKey = `work\n${id}`;
    const on = openWork === id;
    const title = workTitle(entry);
    const state = entryState(entry);
    const until = away.get(entry);
    const back = until === undefined ? "" : `snoozed until ${snoozedUntil(until, snoozed.now)}`;
    const label = back || (entry.row ? stateLabel(entry.row) : entry.chat ? stateLabel(entry.chat) : "");
    const snoozing = { snooze: (to: number) => snoozed.snooze(entry, to), wake: until === undefined ? undefined : () => snoozed.wake(entry) };
    return (
      <li key={id}>
        <div className={"tree-row work-row" + (on ? " selected" : "")} onContextMenu={rows.onContextMenu(rowKey)}>
          <button
            className="row-button"
            title={`${title}\n${label || chatWhen(entry.at)}`}
            aria-label={[title, label].filter(Boolean).join(", ")}
            aria-current={on ? "page" : undefined}
            onClick={() => actions.open(entry)}
          >
            {loose && sawyer}
            <span className={"tree-title" + (state === "finished" ? " activity-new-answer" : "")}>{title}</span>
            {until !== undefined && <span className="work-until">{snoozedUntil(until, snoozed.now)}</span>}
            <StateSign state={state} />
          </button>
          <WorkMenu rows={rows} rowKey={rowKey} entry={entry} actions={actions} snoozing={snoozing} />
        </div>
      </li>
    );
  };

  /** A list of work, named `label`: its rows, and "Show more" when there's more of it that doesn't move. */
  const workList = (label: string, { id, shown, more, all }: ReturnType<typeof under>, loose = false) => (
    <ul className={"tree-level" + (loose ? " loose-work" : "")} aria-label={label}>
      {shown.map((entry) => workRow(entry, loose))}
      {more.length > 0 && (
        <li>
          <button
            className="tree-row row-button work-more"
            aria-expanded={all}
            onClick={() =>
              setWhole((now) => {
                const next = new Set(now);
                if (!next.delete(id)) next.add(id);
                return next;
              })
            }
          >
            {loose && <span className="tree-icon" aria-hidden />}
            <span className="tree-title">{all ? "Show less" : `Show ${more.length} more`}</span>
            {!all && <StateSigns states={more.map(entryState)} />}
          </button>
        </li>
      )}
    </ul>
  );

  /** The chevron that folds a project's work away, over its icon, when there is any. */
  const fold = (name: string, { id, entries, open }: ReturnType<typeof under>) =>
    entries.length > 0 && (
      <button className="disclosure" aria-expanded={open} aria-label={open ? `Hide ${name}'s work` : `Show ${name}'s work`} onClick={() => folded.toggle(id)}>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
      </button>
    );

  const sawyers = under(null);
  return (
    <section className="projects" aria-label={`Chats with ${ASSISTANT}, and the projects with their work`}>
      {/* Of no project: no row over them, and "New chat" above the Inbox starts one. */}
      {sawyers.entries.length > 0 && workList(`Chats with ${ASSISTANT}`, sawyers, true)}
      <ul className="tree-level">
        {named.map((project) => {
          const its = under(project);
          const shown = openProject === project.id;
          const rowKey = `project\n${project.id}`;
          // The skill of its that starts by itself next.
          const next = allSchedules([project], pages, now).find((row) => row.next !== null);
          const starts = next && `“${next.skill.title || "Untitled"}” starts next: ${startsNext(next, workspace.deviceId, now)}`;
          const icon = (
            <span className="tree-icon" aria-hidden>
              <ProjectIcon icon={project.icon} project={project.id} workspace={workspace.path} size={16} />
            </span>
          );
          return (
            <li key={project.id}>
              <div className={"tree-row" + (shown ? " selected" : "")} onContextMenu={rows.onContextMenu(rowKey)}>
                {fold(project.name, its)}
                {rows.renaming === rowKey ? (
                  <>
                    {icon}
                    <RowTitleInput rows={rows} project={project} />
                  </>
                ) : (
                  <button className="row-button" title={project.description || undefined} aria-current={shown ? "page" : undefined} onClick={() => onSelect(project.id)}>
                    {icon}
                    <span className="tree-title">{project.name}</span>
                  </button>
                )}
                {!its.open && <StateSigns states={its.entries.map(entryState)} />}
                <RowProjectMenu rows={rows} rowKey={rowKey} project={project} />
                <button className="icon-button row-action" title={`New chat with ${project.name}`} aria-label={`New chat with ${project.name}`} onClick={() => onChat(project.id)}>
                  <SquarePen size={14} />
                </button>
                {starts && (
                  <span className="tree-scheduled" role="img" title={starts} aria-label={starts}>
                    <Clock size={12} aria-hidden />
                  </span>
                )}
              </div>
              {its.open && its.entries.length > 0 && workList(`${project.name}'s work`, its)}
            </li>
          );
        })}
      </ul>
      <button className="tree-new" title="New project" onClick={onNew}>
        <Plus size={14} aria-hidden />
        <span>New project</span>
      </button>
      {/* What was put away until a time, whoever it's with: only while there is some. */}
      {away.size > 0 && (
        <div className="snoozed-work">
          <button className="tree-row row-button" title="Work you put away until a time" aria-expanded={showAway} onClick={() => setShowAway(!showAway)}>
            <span className="tree-icon" aria-hidden>
              <AlarmClock size={16} />
            </span>
            <span className="tree-title">Snoozed</span>
            <span className="sidebar-count" aria-label={`${away.size} snoozed`}>
              {away.size}
            </span>
          </button>
          {showAway && (
            <ul className="tree-level" aria-label="Snoozed work">
              {[...away.keys()].map((entry) => workRow(entry, false))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
