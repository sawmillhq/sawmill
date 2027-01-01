// Work's sidebar below the Inbox (product-design.md, "The sidebar";
// tasks-design.md, "Work is listed by agent"): Sawyer and the workspace's
// agents, by name, each with its work that isn't done under it, one row
// for a task or a chat of none, and "New agent" after the last. An agent's
// row opens its page, where its skills and their schedules are
// (AgentSkills.tsx); its button starts a chat with it, and a clock says
// when a skill of its starts by itself next. Its work folds away, and then
// its row has the signs of it. "…" or a right-click opens an agent's menu
// (pageRows.tsx) or a row of work's, which marks it done. What's done is
// under "Done" (DoneView.tsx). The logic is in agentWork.ts.
import { useState } from "react";
import { AppWindow, ChevronDown, ChevronRight, CircleCheck, Clock, Ellipsis, Plus, Sparkles, SquarePen, Trash2 } from "lucide-react";
import { StateSign, StateSigns, stateLabel } from "./Activity.tsx";
import type { ActivityRow } from "./activity.ts";
import { entryState, listedWork, workByAgent } from "./agentWork.ts";
import { type WorkEntry, workTitle } from "./allWork.ts";
import type { AgentSummary, PageSummary, WorkspaceInfo } from "./api.ts";
import { ASSISTANT, chatWhen } from "./chat.ts";
import { AgentIcon } from "./IconPicker.tsx";
import { MenuItem } from "./PageMenu.tsx";
import { type RowMenus, RowAgentMenu, RowTitleInput, useRowMenus } from "./pageRows.tsx";
import { Popover } from "./Popover.tsx";
import { allSchedules, startsNext } from "./schedules.ts";
import { useFoldedAgents } from "./windowPlace.ts";

/** What a row of work does, from a click or its menu. */
export interface WorkActions {
  open: (entry: WorkEntry) => void;
  openInNewTab: (entry: WorkEntry) => void;
  /** Say it's done: it moves to "Done". A task asks first when that ends something open. */
  markDone: (entry: WorkEntry) => void;
  /** Move a chat of no task to the Trash. */
  remove: (chat: ActivityRow) => void;
}

interface AgentWorkProps {
  /** The workspace the window shows, whose agent icons are files in it. */
  workspace: WorkspaceInfo;
  /** Its agents. */
  agents: AgentSummary[];
  /** Its pages: the skills that start by themselves are among them. */
  pages: PageSummary[];
  /** All of its work (allWork.ts): what isn't done is listed here. */
  work: WorkEntry[];
  /** The agent whose page is open. */
  openAgent: string | null;
  /** The work in the main pane: a task's id, or a chat's. */
  openWork: string | null;
  /** Open an agent's page. */
  onSelect: (id: string) => void;
  /** Make a new agent. */
  onNew: () => void;
  /** A new chat with an agent, or with Sawyer (null). */
  onChat: (agent: string | null) => void;
  actions: WorkActions;
}

/** Its answer ended: it can be marked done or deleted. */
const ended = (state: ActivityRow["state"]) => state === "idle" || state === "finished";

/** "…" on a row of work, with its menu; `at`: where a right-click opened it. */
function WorkMenu({ rows, rowKey, entry, actions }: { rows: RowMenus; rowKey: string; entry: WorkEntry; actions: WorkActions }) {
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

export function AgentWork({ workspace, agents, pages, work, openAgent, openWork, onSelect, onNew, onChat, actions }: AgentWorkProps) {
  const rows = useRowMenus();
  const folded = useFoldedAgents();
  // Whose list shows all of its work, until the window closes.
  const [whole, setWhole] = useState<Set<string>>(new Set());
  const byAgent = workByAgent(work, agents);
  const named = [...agents].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  const now = Date.now();

  /** The rows of work under Sawyer (`agent` null) or an agent, and whether they show. */
  const under = (agent: AgentSummary | null) => {
    const id = agent?.id ?? "";
    const entries = byAgent.get(agent?.id ?? null) ?? [];
    const { listed, more } = listedWork(entries);
    const all = whole.has(id);
    return { id, entries, open: !folded.collapsed.has(id), shown: all ? entries : listed, more, all };
  };

  const workRow = (entry: WorkEntry) => {
    const id = entry.task?.id ?? entry.chat!.id;
    const rowKey = `work\n${id}`;
    const on = openWork === id;
    const title = workTitle(entry);
    const state = entryState(entry);
    const label = entry.row ? stateLabel(entry.row) : entry.chat ? stateLabel(entry.chat) : "";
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
            <span className={"tree-title" + (state === "finished" ? " activity-new-answer" : "")}>{title}</span>
            <StateSign state={state} />
          </button>
          <WorkMenu rows={rows} rowKey={rowKey} entry={entry} actions={actions} />
        </div>
      </li>
    );
  };

  /** What's under an agent's row: its work, and "Show more" when there's more of it that doesn't move. */
  const workList = (name: string, { id, shown, more, all }: ReturnType<typeof under>) => (
    <ul className="tree-level" aria-label={`${name}'s work`}>
      {shown.map(workRow)}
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
            <span className="tree-title">{all ? "Show less" : `Show ${more.length} more`}</span>
            {!all && <StateSigns states={more.map(entryState)} />}
          </button>
        </li>
      )}
    </ul>
  );

  /** The chevron that folds an agent's work away, over its icon, when there is any. */
  const fold = (name: string, { id, entries, open }: ReturnType<typeof under>) =>
    entries.length > 0 && (
      <button className="disclosure" aria-expanded={open} aria-label={open ? `Hide ${name}'s work` : `Show ${name}'s work`} onClick={() => folded.toggle(id)}>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
      </button>
    );

  const chatButton = (name: string, agent: string | null) => (
    <button className="icon-button row-action" title={`New chat with ${name}`} aria-label={`New chat with ${name}`} onClick={() => onChat(agent)}>
      <SquarePen size={14} />
    </button>
  );

  const sawyers = under(null);
  return (
    <section className="agents" aria-label="Agents and their work">
      <ul className="tree-level">
        <li>
          {/* Sawyer has no page: its row starts a chat with it. */}
          <div className="tree-row">
            {fold(ASSISTANT, sawyers)}
            <button className="row-button" title="The general assistant, works with any page" onClick={() => onChat(null)}>
              <span className="tree-icon" aria-hidden>
                <Sparkles className="who-sawyer" size={16} />
              </span>
              <span className="tree-title">{ASSISTANT}</span>
            </button>
            {!sawyers.open && <StateSigns states={sawyers.entries.map(entryState)} />}
            {chatButton(ASSISTANT, null)}
          </div>
          {sawyers.open && sawyers.entries.length > 0 && workList(ASSISTANT, sawyers)}
        </li>
        {named.map((agent) => {
          const its = under(agent);
          const shown = openAgent === agent.id;
          const rowKey = `agent\n${agent.id}`;
          // The skill of its that starts by itself next.
          const next = allSchedules([agent], pages, now).find((row) => row.next !== null);
          const starts = next && `“${next.skill.title || "Untitled"}” starts next: ${startsNext(next, workspace.deviceId, now)}`;
          const icon = (
            <span className="tree-icon" aria-hidden>
              <AgentIcon icon={agent.icon} agent={agent.id} workspace={workspace.path} size={16} />
            </span>
          );
          return (
            <li key={agent.id}>
              <div className={"tree-row" + (shown ? " selected" : "")} onContextMenu={rows.onContextMenu(rowKey)}>
                {fold(agent.name, its)}
                {rows.renaming === rowKey ? (
                  <>
                    {icon}
                    <RowTitleInput rows={rows} agent={agent} />
                  </>
                ) : (
                  <button className="row-button" title={agent.description || undefined} aria-current={shown ? "page" : undefined} onClick={() => onSelect(agent.id)}>
                    {icon}
                    <span className="tree-title">{agent.name}</span>
                  </button>
                )}
                {!its.open && <StateSigns states={its.entries.map(entryState)} />}
                <RowAgentMenu rows={rows} rowKey={rowKey} agent={agent} />
                {chatButton(agent.name, agent.id)}
                {starts && (
                  <span className="tree-scheduled" role="img" title={starts} aria-label={starts}>
                    <Clock size={12} aria-hidden />
                  </span>
                )}
              </div>
              {its.open && its.entries.length > 0 && workList(agent.name, its)}
            </li>
          );
        })}
      </ul>
      <button className="tree-new" title="New agent" onClick={onNew}>
        <Plus size={14} aria-hidden />
        <span>New agent</span>
      </button>
    </section>
  );
}
