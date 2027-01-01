// "Agents" in the sidebar: the workspace's agents, by name. It folds away
// as a folder does, and "+" makes a new agent. An agent's row opens its
// page, where its skills and their schedules are (AgentSkills.tsx), and
// its button starts a chat with it. An agent with a skill that starts by
// itself has a clock, which says when it starts next. "…" or a right-click
// on an agent opens its menu (pageRows.tsx).
import type { ReactNode } from "react";
import { Bot, ChevronDown, ChevronRight, Clock, Plus, SquarePen } from "lucide-react";
import type { AgentSummary, PageSummary, WorkspaceInfo } from "./api.ts";
import { AgentIcon } from "./IconPicker.tsx";
import { RowAgentMenu, RowTitleInput, useRowMenus } from "./pageRows.tsx";
import { agentsOpen } from "./preferences.ts";
import { allSchedules, startsNext } from "./schedules.ts";

interface AgentListProps {
  /** The workspace the window shows, whose agent icons are files in it. */
  workspace: WorkspaceInfo;
  /** Its agents. */
  agents: AgentSummary[];
  /** Its pages: the skills that start by themselves are among them. */
  pages: PageSummary[];
  /** The agent whose page is open. */
  open: string | null;
  /** Open an agent's page. */
  onSelect: (id: string) => void;
  /** Make a new agent. */
  onNew: () => void;
  /** A new chat with an agent. */
  onChat: (id: string) => void;
}

export function AgentList({ workspace, agents, pages, open, onSelect, onNew, onChat }: AgentListProps) {
  const expanded = agentsOpen.use() === "on";
  const rows = useRowMenus();
  const all = [...agents].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  const now = Date.now();
  const newAgent = (className: string, content: ReactNode) => (
    <button className={className} title="New agent" aria-label="New agent" onClick={onNew}>
      {content}
    </button>
  );

  return (
    <section className="agents" aria-label="Agents">
      <div className="section-header">
        <button
          className="section-toggle"
          aria-expanded={expanded}
          onClick={() => agentsOpen.set(expanded ? "off" : "on")}
        >
          <span className="section-chevron" aria-hidden>
            {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </span>
          <Bot className="section-icon" size={16} aria-hidden />
          <span className="section-name">Agents</span>
        </button>
        {newAgent("icon-button section-action", <Plus size={15} />)}
      </div>
      {expanded && (
        <ul className="tree-level">
          {all.map((agent) => {
            const shown = open === agent.id;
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
                  {rows.renaming === rowKey ? (
                    <>
                      {icon}
                      <RowTitleInput rows={rows} agent={agent} />
                    </>
                  ) : (
                    <button
                      className="row-button"
                      title={agent.description || undefined}
                      aria-current={shown ? "page" : undefined}
                      onClick={() => onSelect(agent.id)}
                    >
                      {icon}
                      <span className="tree-title">{agent.name}</span>
                    </button>
                  )}
                  <RowAgentMenu rows={rows} rowKey={rowKey} agent={agent} />
                  <button
                    className="icon-button row-action"
                    title={`New chat with ${agent.name}`}
                    aria-label={`New chat with ${agent.name}`}
                    onClick={() => onChat(agent.id)}
                  >
                    <SquarePen size={14} />
                  </button>
                  {starts && (
                    <span className="tree-scheduled" role="img" title={starts} aria-label={starts}>
                      <Clock size={12} aria-hidden />
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {expanded &&
        all.length === 0 &&
        newAgent(
          "tree-new",
          <>
            <Plus size={14} aria-hidden />
            <span>New agent</span>
          </>,
        )}
    </section>
  );
}
