// "Agents" in the sidebar: every open space's agents in one list, by name;
// where each lives shows when it's pointed at. It folds away as a space does,
// and "+" makes a new agent, in the space chosen. An agent's row starts a
// chat with it. Each agent's skills (pages that name it) are listed under
// it, and the pages under a skill under that, as pages are in Library's
// tree; they open in the page view. "+" beside an agent makes a new skill,
// and beside a skill or a page under one a page under it.
import { type ReactNode, useState } from "react";
import { Bot, ChevronDown, ChevronRight, Plus, SquarePen } from "lucide-react";
import type { AgentSummary, PageSummary, WorkspaceInfo } from "./api.ts";
import { WorkspaceAvatar } from "./Graphics.tsx";
import { AgentIcon } from "./IconPicker.tsx";
import { Popover } from "./Popover.tsx";
import { TreeIcon } from "./PageTree.tsx";
import { agentsOpen } from "./preferences.ts";

interface AgentListProps {
  /** The open spaces, in the sidebar's order. */
  spaces: WorkspaceInfo[];
  /** Each open space's agents, by its folder. */
  agents: Record<string, AgentSummary[]>;
  /** Each open space's pages, by its folder: the skills are among them. */
  pages: Record<string, PageSummary[]>;
  /** The agent whose page is open. */
  open: { space: string; agent: string } | null;
  /** The page open in the main pane: a skill, or a page under one. */
  selected: { space: string; page: string } | null;
  /** Open an agent's page. */
  onSelect: (space: string, id: string) => void;
  /** Open a skill, or a page under one. */
  onOpenPage: (space: string, id: string) => void;
  /** Make a skill of `agent`, or with `parent` a page under that one. */
  onNewSkill: (space: string, agent: string, parent?: string) => void;
  /** Make a new agent that lives in `space`. */
  onNew: (space: string) => void;
  /** A new chat with an agent. */
  onChat: (space: string, id: string) => void;
}

/** Where a skill's icon is, under its agent, as a page's under a page (PageTree.tsx). */
const SKILL_INDENT = 40;
/** Each level further in: a page under a skill, and under that. */
const LEVEL = 14;
/** The room a row's fold button takes before its icon. */
const DISCLOSURE = 18;

export function AgentList({ spaces, agents, pages, open, selected, onSelect, onOpenPage, onNewSkill, onNew, onChat }: AgentListProps) {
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
            const shown = open?.space === space.path && open.agent === agent.id;
            const unfolded = !closed.has(key);
            const list = pages[space.path] ?? [];
            const skills = list.filter((p) => p.kind === "skill" && p.agent === agent.id);
            return (
              <li key={key}>
                <div className={"tree-row" + (shown ? " selected" : "")}>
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
                    aria-current={shown ? "page" : undefined}
                    onClick={() => {
                      // As with a page: clicking the open one again shows or hides its skills.
                      fold(key, shown && unfolded);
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
                      onNewSkill(space.path, agent.id);
                    }}
                  >
                    <Plus size={14} />
                  </button>
                </div>
                {unfolded && skills.length > 0 && (
                  <PagesUnder
                    pages={skills}
                    all={list}
                    depth={0}
                    label={`${agent.name}'s skills`}
                    selected={selected?.space === space.path ? selected.page : null}
                    folded={(id) => closed.has(`${key}\n${id}`)}
                    onFold={(id, shut) => fold(`${key}\n${id}`, shut)}
                    onOpen={(id) => onOpenPage(space.path, id)}
                    onNew={(parent) => onNewSkill(space.path, agent.id, parent)}
                  />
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

/**
 * An agent's skills, or the pages under one of them, as Library's tree
 * shows pages (PageTree.tsx), with the pages under each below it.
 */
function PagesUnder({
  pages,
  all,
  depth,
  label,
  selected,
  folded,
  onFold,
  onOpen,
  onNew,
}: {
  pages: PageSummary[];
  /** Every page of the space, to find the pages under these. */
  all: PageSummary[];
  /** 0 for the skills, 1 for the pages under one, and so on. */
  depth: number;
  label: string;
  /** The page open in the main pane. */
  selected: string | null;
  folded: (id: string) => boolean;
  onFold: (id: string, shut: boolean) => void;
  onOpen: (id: string) => void;
  /** A new page under `parent`. */
  onNew: (parent: string) => void;
}) {
  return (
    <ul className="tree-level" aria-label={label}>
      {pages.map((page) => {
        const under = all.filter((p) => p.parent === page.id && p.kind !== "row");
        const on = selected === page.id;
        const shown = !folded(page.id);
        const title = page.title || "Untitled";
        return (
          <li key={page.id}>
            <div className={"tree-row" + (on ? " selected" : "")} style={{ paddingLeft: SKILL_INDENT + depth * LEVEL - DISCLOSURE }}>
              <button
                className="disclosure"
                aria-label={shown ? "Hide pages" : "Show pages"}
                aria-expanded={under.length ? shown : undefined}
                style={{ visibility: under.length ? "visible" : "hidden" }}
                onClick={() => onFold(page.id, shown)}
              >
                {shown ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </button>
              <button
                className="row-button"
                aria-current={on ? "page" : undefined}
                onClick={() => {
                  // As with a page: clicking the open one again shows or hides what's under it.
                  onFold(page.id, on && shown);
                  onOpen(page.id);
                }}
              >
                <TreeIcon page={page} hasPages={under.length > 0} />
                <span className={"tree-title" + (page.title ? "" : " untitled")}>{title}</span>
              </button>
              <button
                className="icon-button row-action"
                title="New page"
                aria-label={`New page in ${title}`}
                onClick={() => {
                  onFold(page.id, false);
                  onNew(page.id);
                }}
              >
                <Plus size={14} />
              </button>
            </div>
            {shown && under.length > 0 && (
              <PagesUnder
                pages={under}
                all={all}
                depth={depth + 1}
                label={`Pages in ${title}`}
                selected={selected}
                folded={folded}
                onFold={onFold}
                onOpen={onOpen}
                onNew={onNew}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}
