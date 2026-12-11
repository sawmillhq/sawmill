// "Agents" in the sidebar: every open space's agents in one list, by name;
// where each lives shows when it's pointed at. It folds away as a space does,
// and "+" makes a new agent, in the space chosen. An agent's row starts a
// chat with it. Each agent's skills (pages that name it) are listed under
// it, and the pages under a skill under that, as pages are in Library's
// tree; they open in the page view. "+" beside an agent makes a new skill,
// and beside a skill or a page under one a page under it; a skill's ▷ runs
// it, as "Run" on its page does. They're dragged
// as Library's pages are: put in order, under another skill, onto another
// agent of the same space, or between skills to become one. A folded agent
// or page held over opens. "…" or a right-click on an agent, a skill or a
// page opens its menu (pageRows.tsx).
import { type PointerEvent as ReactPointerEvent, type ReactNode, useRef, useState } from "react";
import { Bot, ChevronDown, ChevronRight, Play, Plus, SquarePen, Zap } from "lucide-react";
import type { AgentSummary, PageSummary, WorkspaceInfo } from "./api.ts";
import { WorkspaceAvatar } from "./Graphics.tsx";
import { AgentIcon } from "./IconPicker.tsx";
import { Popover } from "./Popover.tsx";
import { TreeIcon } from "./PageTree.tsx";
import { type PageMove, planSkillMove, type SkillDrop, skillsOf } from "./pageMoves.ts";
import { inRowControl, RowAgentMenu, type RowMenus, RowPageMenu, RowTitleInput, useRowMenus } from "./pageRows.tsx";
import { agentsOpen } from "./preferences.ts";
import { type DropLine, type TreeDrag, useTreeDrag } from "./treeDrag.tsx";
import { gapLevel, indexAfter, sideways } from "./treeGaps.ts";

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
  /** Start a skill of `agent`. */
  onRun: (space: string, agent: string, skill: PageSummary) => void;
  /** Make a new agent that lives in `space`. */
  onNew: (space: string) => void;
  /** A new chat with an agent. */
  onChat: (space: string, id: string) => void;
  /** Move a skill, or a page under one, as dragged. */
  onMove: (space: string, id: string, move: PageMove) => void;
}

/** Where a skill's row starts, one level in from its agent's, as a page's under a page (PageTree.tsx). */
const SKILL_INDENT = 36;
/** Each level further in: a page under a skill, and under that. */
const LEVEL = 14;

/** Where a row of a skill, or of a page under one, starts. */
const rowStart = (depth: number) => SKILL_INDENT + depth * LEVEL;

type Drag = TreeDrag<SkillDrop, PageMove>;

export function AgentList({ spaces, agents, pages, open, selected, onSelect, onOpenPage, onNewSkill, onRun, onNew, onChat, onMove }: AgentListProps) {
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
  // The space of the page being dragged: it only moves within it.
  const from = useRef("");
  const [dragSpace, setDragSpace] = useState("");

  /** The drop at (x, y) for page `id`, dragged from `startX`, and where its line goes. */
  const dropAt = (id: string, x: number, y: number, startX: number): { drop: SkillDrop | null; line: DropLine | null } => {
    const nowhere = { drop: null, line: null };
    const list = section.current;
    const nav = list?.closest<HTMLElement>(".tree");
    const box = nav?.getBoundingClientRect();
    const area = list?.getBoundingClientRect();
    if (!list || !nav || !box || !area || x < box.left || x > box.right || y > Math.min(box.bottom, area.bottom)) return nowhere;
    const origin = box.top - nav.scrollTop;
    const all = (pages[from.current] ?? []).filter((p) => p.kind !== "row");
    // Every agent's row, and its skills' and their pages' rows (with a page).
    const rows = [...list.querySelectorAll<HTMLElement>("[data-row]")].map((el) => ({
      id: el.dataset.page ?? "",
      page: !!el.dataset.page,
      agent: el.dataset.agent!,
      space: el.dataset.space!,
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
      if (!agent || agent.space !== from.current) return nowhere;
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
    if (row.space !== from.current) return nowhere;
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
    plan: (id, drop) => planSkillMove(pages[from.current] ?? [], id, drop),
    folded: (drop) => {
      const space = from.current;
      const list = pages[space] ?? [];
      if ("agent" in drop && !("index" in drop)) {
        const key = `${space}\n${drop.agent}`;
        return closed.has(key) && skillsOf(list, drop.agent).length ? { key, open: () => fold(key, false) } : null;
      }
      if (!("inside" in drop)) return null;
      const owner = list.find((p) => p.id === drop.inside)?.agent;
      const key = `${space}\n${owner}\n${drop.inside}`;
      return closed.has(key) && list.some((p) => p.parent === drop.inside && p.kind !== "row")
        ? { key, open: () => fold(key, false) }
        : null;
    },
    onDrop: (id, drop, move) => {
      const space = from.current;
      // Open what it went into, so it can be seen there.
      if ("agent" in drop) fold(`${space}\n${drop.agent}`, false);
      const into = "inside" in drop ? drop.inside : "parent" in drop ? drop.parent : null;
      const owner = into && pages[space]?.find((p) => p.id === into)?.agent;
      if (into && owner) {
        fold(`${space}\n${owner}`, false);
        fold(`${space}\n${owner}\n${into}`, false);
      }
      onMove(space, id, move);
    },
  });

  const press = (e: ReactPointerEvent<HTMLElement>, space: string, page: PageSummary) => {
    // The row's other buttons do their own thing, and so do its menu and its title being edited;
    // its main one opens it on a click.
    const button = (e.target as HTMLElement).closest("button");
    if ((button && !button.classList.contains("row-button")) || inRowControl(e.target)) return;
    from.current = space;
    setDragSpace(space);
    start(e, page.id, page.title || "Untitled");
  };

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
    <section className="agents" aria-label="Agents" ref={section}>
      <div className="space-header">
        <button
          className="space-toggle"
          aria-expanded={expanded}
          onClick={() => agentsOpen.set(expanded ? "off" : "on")}
        >
          <span className="space-chevron" aria-hidden>
            {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </span>
          <Bot className="section-icon" size={16} aria-hidden />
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
            const rowKey = `agent\n${key}`;
            const icon = (
              <span className="tree-icon" aria-hidden>
                <AgentIcon icon={agent.icon} agent={agent.id} workspace={space.path} size={16} />
              </span>
            );
            return (
              <li key={key}>
                <div
                  className={"tree-row" + (shown ? " selected" : "") + (target(dragSpace === space.path ? drag : null, { agent: agent.id }) ? " drop-target" : "")}
                  data-row
                  data-space={space.path}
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
                      <RowTitleInput rows={rows} space={space.path} agent={agent} />
                    </>
                  ) : (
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
                      {icon}
                      <span className="tree-title">{agent.name}</span>
                    </button>
                  )}
                  <RowAgentMenu rows={rows} rowKey={rowKey} space={space.path} agent={agent} />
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
                    space={space.path}
                    agent={agent.id}
                    drag={dragSpace === space.path ? drag : null}
                    onPress={(e, page) => press(e, space.path, page)}
                    rows={rows}
                    label={`${agent.name}'s skills`}
                    selected={selected?.space === space.path ? selected.page : null}
                    folded={(id) => closed.has(`${key}\n${id}`)}
                    onFold={(id, shut) => fold(`${key}\n${id}`, shut)}
                    onOpen={(id) => onOpenPage(space.path, id)}
                    onNew={(parent) => onNewSkill(space.path, agent.id, parent)}
                    onRun={(skill) => onRun(space.path, agent.id, skill)}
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
  space,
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
  /** Every page of the space, to find the pages under these. */
  all: PageSummary[];
  /** 0 for the skills, 1 for the pages under one, and so on. */
  depth: number;
  space: string;
  /** Whose skills they are, or are under. */
  agent: string;
  /** A page being dragged in this space. */
  drag: Drag | null;
  /** A press on a row, which may become a drag. */
  onPress: (e: ReactPointerEvent<HTMLElement>, page: PageSummary) => void;
  /** Its rows' menus, and the one being renamed, keyed by space and page. */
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
        const key = `${space}\n${page.id}`;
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
              data-space={space}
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
                  <RowTitleInput rows={rows} space={space} page={page} />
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
              <RowPageMenu rows={rows} rowKey={key} space={space} page={page} />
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
                space={space}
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
