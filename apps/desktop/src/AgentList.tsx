// "Agents" in the sidebar: every open space's agents in one list, by name;
// where each lives shows when it's pointed at. It folds away as a space does,
// and "+" makes a new agent, in the space chosen. An agent's row starts a
// chat with it. Each agent's skills are
// listed under it, like pages under a page, and open in the page editor;
// "+" beside an agent makes a new skill. The pages beside a skill are listed
// under the skill in the same way, and "+" beside a skill makes one.
import { type ReactNode, useState } from "react";
import { Bot, ChevronDown, ChevronRight, FileText, Plus, SquarePen, Zap } from "lucide-react";
import type { AgentDoc } from "./AgentDocView.tsx";
import type { AgentSummary, WorkspaceInfo } from "./api.ts";
import { WorkspaceAvatar } from "./Graphics.tsx";
import { AgentIcon } from "./IconPicker.tsx";
import { Popover } from "./Popover.tsx";
import { agentsOpen } from "./preferences.ts";

interface AgentListProps {
  /** The open spaces, in the sidebar's order. */
  spaces: WorkspaceInfo[];
  /** Each open space's agents, by its folder. */
  agents: Record<string, AgentSummary[]>;
  /** The agent whose page is open, or with `doc` one of its skills. */
  open: { space: string; agent: string; doc?: AgentDoc } | null;
  /** Open an agent's page, or with `doc` a skill of it or a new one. */
  onSelect: (space: string, id: string, doc?: AgentDoc) => void;
  /** Make a new agent that lives in `space`. */
  onNew: (space: string) => void;
  /** A new chat with an agent. */
  onChat: (space: string, id: string) => void;
}

/** Where a skill's icon is, under its agent, as a page's under a page (PageTree.tsx). */
const SKILL_INDENT = 40;
/** One level further in: a page beside a skill. */
const PAGE_INDENT = SKILL_INDENT + 14;
/** The room a row's fold button takes before its icon. */
const DISCLOSURE = 18;

export function AgentList({ spaces, agents, open, onSelect, onNew, onChat }: AgentListProps) {
  const expanded = agentsOpen.use() === "on";
  // Agents whose skills, and skills whose pages, are folded away; every one shows them at first, as pages do.
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const fold = (key: string, shut: boolean) =>
    setClosed((now) => {
      if (now.has(key) === shut) return now;
      const next = new Set(now);
      if (shut) next.add(key);
      else next.delete(key);
      return next;
    });
  const several = spaces.length > 1;
  const all = spaces
    .flatMap((space) => (agents[space.path] ?? []).map((agent) => ({ agent, space })))
    .sort((a, b) => a.agent.name.localeCompare(b.agent.name, undefined, { sensitivity: "base" }));
  // With one space there's nothing to choose.
  const newAgent = (className: string, content: ReactNode) =>
    several ? (
      <Popover
        label="New agent in"
        trigger={(toggle, expanded) => (
          <button
            className={className}
            title="New agent"
            aria-label="New agent"
            aria-haspopup="menu"
            aria-expanded={expanded}
            onClick={toggle}
          >
            {content}
          </button>
        )}
      >
        {(close) => (
          <>
            <div className="db-menu-title">Lives in</div>
            {spaces.map((space) => (
              <button
                key={space.path}
                role="menuitem"
                className="menu-item"
                onClick={() => {
                  close();
                  onNew(space.path);
                }}
              >
                <span className="menu-check" aria-hidden>
                  <WorkspaceAvatar name={space.name} icon={space.icon} workspace={space.path} size={16} />
                </span>
                <span className="menu-label">{space.name}</span>
              </button>
            ))}
          </>
        )}
      </Popover>
    ) : (
      <button className={className} title="New agent" aria-label="New agent" onClick={() => onNew(spaces[0].path)}>
        {content}
      </button>
    );

  return (
    <section className="agents" aria-label="Agents">
      <div className="space-header">
        <button
          className="space-toggle"
          aria-expanded={expanded}
          onClick={() => agentsOpen.set(expanded ? "off" : "on")}
        >
          <span className="space-chevron" aria-hidden>
            {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </span>
          <Bot className="section-icon" size={18} aria-hidden />
          <span className="space-name">Agents</span>
        </button>
        {newAgent("icon-button space-action", <Plus size={15} />)}
      </div>
      {expanded && (
        <ul className="tree-level">
          {all.map(({ agent, space }) => {
            const key = `${space.path}\n${agent.id}`;
            const mine = open?.space === space.path && open.agent === agent.id;
            const selected = mine && !open.doc;
            const unfolded = !closed.has(key);
            const skills = agent.skills;
            return (
              <li key={key}>
                <div className={"tree-row" + (selected ? " selected" : "")}>
                  <button
                    className="disclosure"
                    aria-label={unfolded ? "Hide skills" : "Show skills"}
                    aria-expanded={skills.length ? unfolded : undefined}
                    style={{ visibility: skills.length ? "visible" : "hidden" }}
                    onClick={() => fold(key, unfolded)}
                  >
                    {unfolded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </button>
                  <button
                    className="row-button"
                    title={[`Lives in “${space.name}”`, agent.description].filter(Boolean).join("\n")}
                    aria-current={selected ? "page" : undefined}
                    onClick={() => {
                      // As with a page: clicking the open one again shows or hides its skills.
                      fold(key, selected && unfolded);
                      onSelect(space.path, agent.id);
                    }}
                  >
                    <span className="tree-icon" aria-hidden>
                      <AgentIcon icon={agent.icon} agent={agent.id} workspace={space.path} size={16} />
                    </span>
                    <span className="tree-title">{agent.name}</span>
                  </button>
                  <button
                    className="icon-button row-action"
                    title={`New chat with ${agent.name}`}
                    aria-label={`New chat with ${agent.name}`}
                    onClick={() => onChat(space.path, agent.id)}
                  >
                    <SquarePen size={14} />
                  </button>
                  <button
                    className="icon-button row-action"
                    title="New skill"
                    aria-label={`New skill for ${agent.name}`}
                    onClick={() => {
                      fold(key, false);
                      onSelect(space.path, agent.id, { kind: "new" });
                    }}
                  >
                    <Plus size={14} />
                  </button>
                </div>
                {unfolded && skills.length > 0 && (
                  <ul className="tree-level" aria-label={`${agent.name}'s skills`}>
                    {skills.map((skill) => {
                      const doc = mine ? open.doc : undefined;
                      const on = doc?.kind === "skill" && doc.id === skill.id;
                      const skillKey = `${key}\n${skill.id}`;
                      const pagesShown = !closed.has(skillKey);
                      return (
                        <li key={skill.id}>
                          <div className={"tree-row" + (on ? " selected" : "")} style={{ paddingLeft: SKILL_INDENT - DISCLOSURE }}>
                            <button
                              className="disclosure"
                              aria-label={pagesShown ? "Hide pages" : "Show pages"}
                              aria-expanded={skill.pages.length ? pagesShown : undefined}
                              style={{ visibility: skill.pages.length ? "visible" : "hidden" }}
                              onClick={() => fold(skillKey, pagesShown)}
                            >
                              {pagesShown ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            </button>
                            <button
                              className="row-button"
                              aria-current={on ? "page" : undefined}
                              onClick={() => {
                                fold(skillKey, on && pagesShown);
                                onSelect(space.path, agent.id, { kind: "skill", id: skill.id });
                              }}
                            >
                              <span className="tree-icon" aria-hidden>
                                <Zap size={15} />
                              </span>
                              <span className="tree-title">{skill.title}</span>
                            </button>
                            <button
                              className="icon-button row-action"
                              title="New page"
                              aria-label={`New page for ${skill.title}`}
                              onClick={() => {
                                fold(skillKey, false);
                                onSelect(space.path, agent.id, { kind: "newPage", skill: skill.id });
                              }}
                            >
                              <Plus size={14} />
                            </button>
                          </div>
                          {pagesShown && skill.pages.length > 0 && (
                            <ul className="tree-level" aria-label={`Pages beside ${skill.title}`}>
                              {skill.pages.map((page) => {
                                const here = doc?.kind === "page" && doc.skill === skill.id && doc.path === page.path;
                                return (
                                  <li key={page.path}>
                                    <button
                                      className={"tree-row row-button" + (here ? " selected" : "")}
                                      style={{ paddingLeft: PAGE_INDENT }}
                                      aria-current={here ? "page" : undefined}
                                      onClick={() =>
                                        onSelect(space.path, agent.id, { kind: "page", skill: skill.id, path: page.path })
                                      }
                                    >
                                      <span className="tree-icon" aria-hidden>
                                        <FileText size={15} />
                                      </span>
                                      <span className="tree-title">{page.title}</span>
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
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
