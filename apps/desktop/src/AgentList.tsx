// "Agents" in the sidebar: the workspace's agents, by name. It folds away
// as a folder does, and "+" makes a new agent. An agent's row starts a
// chat with it. Each agent's skills (pages that name it) are listed under
// it, and the pages under a skill under that, as pages are in Library's
// tree; they open in the page view. "+" beside an agent makes a new skill,
// and beside a skill or a page under one a page under it; a skill's ▷ runs
// it, as "Run" on its page does. They're dragged
// as Library's pages are: put in order, under another skill, onto another
// agent, or between skills to become one. A folded agent
// or page held over opens. "…" or a right-click on an agent, a skill or a
// page opens its menu (pageRows.tsx).
import { type PointerEvent as ReactPointerEvent, type ReactNode, useRef, useState } from "react";
import { Bot, ChevronDown, ChevronRight, Play, Plus, SquarePen, Zap } from "lucide-react";
import type { AgentSummary, PageSummary, WorkspaceInfo } from "./api.ts";
import { AgentIcon } from "./IconPicker.tsx";
import { TreeIcon } from "./PageTree.tsx";
import { type PageMove, planSkillMove, type SkillDrop, skillsOf } from "./pageMoves.ts";
import { inRowControl, RowAgentMenu, type RowMenus, RowPageMenu, RowTitleInput, useRowMenus } from "./pageRows.tsx";
import { agentsOpen } from "./preferences.ts";
import { type DropLine, type TreeDrag, useTreeDrag } from "./treeDrag.tsx";
import { gapLevel, indexAfter, sideways } from "./treeGaps.ts";

interface AgentListProps {
  /** The workspace the window shows, whose agent icons are files in it. */
  workspace: WorkspaceInfo;
  /** Its agents. */
  agents: AgentSummary[];
  /** Its pages: the skills are among them. */
  pages: PageSummary[];
  /** The agent whose page is open. */
  open: string | null;
  /** The page open in the main pane: a skill, or a page under one. */
  selected: string | null;
  /** Open an agent's page. */
  onSelect: (id: string) => void;
  /** Open a skill, or a page under one. */
  onOpenPage: (id: string) => void;
  /** Make a skill of `agent`, or with `parent` a page under that one. */
  onNewSkill: (agent: string, parent?: string) => void;
  /** Start a skill of `agent`. */
  onRun: (agent: string, skill: PageSummary) => void;
  /** Make a new agent. */
  onNew: () => void;
  /** A new chat with an agent. */
  onChat: (id: string) => void;
  /** Move a skill, or a page under one, as dragged. */
  onMove: (id: string, move: PageMove) => void;
}

/** Where a skill's row starts, one level in from its agent's, as a page's under a page (PageTree.tsx). */
const SKILL_INDENT = 36;
/** Each level further in: a page under a skill, and under that. */
const LEVEL = 14;

/** Where a row of a skill, or of a page under one, starts. */
const rowStart = (depth: number) => SKILL_INDENT + depth * LEVEL;

type Drag = TreeDrag<SkillDrop, PageMove>;

export function AgentList({ workspace, agents, pages, open, selected, onSelect, onOpenPage, onNewSkill, onRun, onNew, onChat, onMove }: AgentListProps) {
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
  const section = useRef<HTMLElement>(null);
  const rows = useRowMenus();

  /** The drop at (x, y) for page `id`, dragged from `startX`, and where its line goes. */
  const dropAt = (id: string, x: number, y: number, startX: number): { drop: SkillDrop | null; line: DropLine | null } => {
    const nowhere = { drop: null, line: null };
    const list = section.current;
    const nav = list?.closest<HTMLElement>(".tree");
    const box = nav?.getBoundingClientRect();
    const area = list?.getBoundingClientRect();
    if (!list || !nav || !box || !area || x < box.left || x > box.right || y > Math.min(box.bottom, area.bottom)) return nowhere;
    const origin = box.top - nav.scrollTop;
    const all = pages.filter((p) => p.kind !== "row");
    // Every agent's row, and its skills' and their pages' rows (with a page).
    const rows = [...list.querySelectorAll<HTMLElement>("[data-row]")].map((el) => ({
      id: el.dataset.page ?? "",
      page: !!el.dataset.page,
      agent: el.dataset.agent!,
      parent: el.dataset.parent || null,
      depth: Number(el.dataset.depth ?? -1),
      rect: el.getBoundingClientRect(),
    }));
    const side = sideways(x, startX);
    const dragged = rows.find((r) => r.page && r.id === id) ?? null;
    // The gap above row `at` (rows.length: below the last), among the pages of the agent above it;
    // `lower`: the pointer is in its lower part.
    const gap = (at: number, lower: boolean) => {
      let first = at;
      while (first > 0 && rows[first - 1].page) first--;
      const agent = rows[first - 1];
      if (!agent) return nowhere;
      const below = rows[at]?.page ? rows[at] : null;
      const level = gapLevel(rows.slice(first, at), below, dragged, lower, side);
      const siblings = level.parent === null ? skillsOf(all, agent.agent) : all.filter((p) => p.parent === level.parent);
      const index = indexAfter(siblings, level.after, id);
      const edge = at > first ? rows[at - 1].rect.bottom : rows[at].rect.top;
      const line = { top: edge - origin, left: rowStart(level.depth) };
      if (level.inside) return { drop: { inside: level.inside }, line };
      return { drop: level.parent === null ? { agent: agent.agent, index } : { parent: level.parent, index }, line };
    };
    const at = rows.findIndex((r) => y < r.rect.bottom);
    if (at < 0) return rows.length ? gap(rows.length, true) : nowhere;
    const row = rows[at];
    const part = (y - row.rect.top) / row.rect.height;
    if (!row.page) {
      // An agent: one of its skills. Just above it, below the pages of the
      // agent before; just below it, first among its own skills.
      if (part < 0.25 && rows[at - 1]?.page) return gap(at, true);
      if (part > 0.75 && rows[at + 1]?.page) return gap(at + 1, false);
      return { drop: { agent: row.agent }, line: null };
    }
    if (part < 0.25) return gap(at, true);
    // Its own row's middle: where it is.
    if (row.id === id && part <= 0.75) return nowhere;
    if (part <= 0.75) return { drop: { inside: row.id }, line: null };
    return gap(at + 1, false);
  };

  const { drag, start, overlay } = useTreeDrag<SkillDrop, PageMove>({
    scroller: () => section.current?.closest<HTMLElement>(".tree") ?? null,
    dropAt,
    plan: (id, drop) => planSkillMove(pages, id, drop),
    folded: (drop) => {
      if ("agent" in drop && !("index" in drop)) {
        const key = drop.agent;
        return closed.has(key) && skillsOf(pages, drop.agent).length ? { key, open: () => fold(key, false) } : null;
      }
      if (!("inside" in drop)) return null;
      const owner = pages.find((p) => p.id === drop.inside)?.agent;
      const key = `${owner}\n${drop.inside}`;
      return closed.has(key) && pages.some((p) => p.parent === drop.inside && p.kind !== "row")
        ? { key, open: () => fold(key, false) }
        : null;
    },
    onDrop: (id, drop, move) => {
      // Open what it went into, so it can be seen there.
      if ("agent" in drop) fold(drop.agent, false);
      const into = "inside" in drop ? drop.inside : "parent" in drop ? drop.parent : null;
      const owner = into && pages.find((p) => p.id === into)?.agent;
      if (into && owner) {
        fold(owner, false);
        fold(`${owner}\n${into}`, false);
      }
      onMove(id, move);
    },
  });

  const press = (e: ReactPointerEvent<HTMLElement>, page: PageSummary) => {
    // The row's other buttons do their own thing, and so do its menu and its title being edited;
    // its main one opens it on a click.
    const button = (e.target as HTMLElement).closest("button");
    if ((button && !button.classList.contains("row-button")) || inRowControl(e.target)) return;
    start(e, page.id, page.title || "Untitled");
  };

  const all = [...agents].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  const newAgent = (className: string, content: ReactNode) => (
    <button className={className} title="New agent" aria-label="New agent" onClick={onNew}>
      {content}
    </button>
  );

  return (
    <section className="agents" aria-label="Agents" ref={section}>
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
            const key = agent.id;
            const shown = open === agent.id;
            const unfolded = !closed.has(key);
            const skills = pages.filter((p) => p.kind === "skill" && p.agent === agent.id);
            const rowKey = `agent\n${key}`;
            const icon = (
              <span className="tree-icon" aria-hidden>
                <AgentIcon icon={agent.icon} agent={agent.id} workspace={workspace.path} size={16} />
              </span>
            );
            return (
              <li key={key}>
                <div
                  className={"tree-row" + (shown ? " selected" : "") + (target(drag, { agent: agent.id }) ? " drop-target" : "")}
                  data-row
                  data-agent={agent.id}
                  onContextMenu={rows.onContextMenu(rowKey)}
                >
                  {skills.length > 0 && (
                    <button
                      className="disclosure"
                      aria-label={unfolded ? "Hide skills" : "Show skills"}
                      aria-expanded={unfolded}
                      onClick={() => fold(key, unfolded)}
                    >
                      {unfolded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </button>
                  )}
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
                      onClick={() => {
                        // As with a page: clicking the open one again shows or hides its skills.
                        fold(key, shown && unfolded);
                        onSelect(agent.id);
                      }}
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
                  <button
                    className="icon-button row-action"
                    title="New skill"
                    aria-label={`New skill for ${agent.name}`}
                    onClick={() => {
                      fold(key, false);
                      onNewSkill(agent.id);
                    }}
                  >
                    <Plus size={14} />
                  </button>
                </div>
                {unfolded && skills.length > 0 && (
                  <PagesUnder
                    pages={skills}
                    all={pages}
                    depth={0}
                    agent={agent.id}
                    drag={drag}
                    onPress={press}
                    rows={rows}
                    label={`${agent.name}'s skills`}
                    selected={selected}
                    folded={(id) => closed.has(`${key}\n${id}`)}
                    onFold={(id, shut) => fold(`${key}\n${id}`, shut)}
                    onOpen={onOpenPage}
                    onNew={(parent) => onNewSkill(agent.id, parent)}
                    onRun={(skill) => onRun(agent.id, skill)}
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
      {overlay}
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
  agent,
  drag,
  onPress,
  rows,
  label,
  selected,
  folded,
  onFold,
  onOpen,
  onNew,
  onRun,
}: {
  pages: PageSummary[];
  /** Every page of the workspace, to find the pages under these. */
  all: PageSummary[];
  /** 0 for the skills, 1 for the pages under one, and so on. */
  depth: number;
  /** Whose skills they are, or are under. */
  agent: string;
  /** A page being dragged. */
  drag: Drag | null;
  /** A press on a row, which may become a drag. */
  onPress: (e: ReactPointerEvent<HTMLElement>, page: PageSummary) => void;
  /** Its rows' menus, and the one being renamed, keyed by page. */
  rows: RowMenus;
  label: string;
  /** The page open in the main pane. */
  selected: string | null;
  folded: (id: string) => boolean;
  onFold: (id: string, shut: boolean) => void;
  onOpen: (id: string) => void;
  /** A new page under `parent`. */
  onNew: (parent: string) => void;
  /** For the skills (not the pages under them): start one. */
  onRun?: (skill: PageSummary) => void;
}) {
  return (
    <ul className="tree-level" aria-label={label}>
      {pages.map((page) => {
        const under = all.filter((p) => p.parent === page.id && p.kind !== "row");
        const on = selected === page.id;
        const shown = !folded(page.id);
        const title = page.title || "Untitled";
        const key = page.id;
        return (
          <li key={page.id}>
            <div
              className={
                "tree-row" +
                (on ? " selected" : "") +
                (drag?.id === page.id ? " dragging" : "") +
                (target(drag, { inside: page.id }) ? " drop-target" : "")
              }
              style={{ paddingLeft: rowStart(depth) }}
              data-row
              data-agent={agent}
              data-page={page.id}
              data-parent={page.parent ?? ""}
              data-depth={depth}
              onPointerDown={(e) => onPress(e, page)}
              onContextMenu={rows.onContextMenu(key)}
            >
              {under.length > 0 && (
                <button
                  className="disclosure"
                  aria-label={shown ? "Hide pages" : "Show pages"}
                  aria-expanded={shown}
                  onClick={() => onFold(page.id, shown)}
                >
                  {shown ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
              )}
              {rows.renaming === key ? (
                <>
                  <TreeIcon page={page} hasPages={under.length > 0} />
                  <RowTitleInput rows={rows} page={page} />
                </>
              ) : (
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
                  {/* A skill with its own icon still shows it's one, after its title: the pages under it don't. */}
                  {page.kind === "skill" && page.icon && <Zap className="tree-skill" size={12} aria-label="Skill" />}
                </button>
              )}
              {onRun && (
                <button className="icon-button row-action" title="Run" aria-label={`Run ${title}`} onClick={() => onRun(page)}>
                  <Play size={14} />
                </button>
              )}
              <RowPageMenu rows={rows} rowKey={key} page={page} />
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
                agent={agent}
                drag={drag}
                onPress={onPress}
                rows={rows}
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

/** Whether a drag would drop onto this agent or page (not between rows). */
function target(drag: Drag | null, onto: { agent: string } | { inside: string }): boolean {
  const drop = drag?.drop;
  if (!drop || "index" in drop) return false;
  if ("agent" in onto) return "agent" in drop && drop.agent === onto.agent;
  return "inside" in drop && drop.inside === onto.inside;
}
