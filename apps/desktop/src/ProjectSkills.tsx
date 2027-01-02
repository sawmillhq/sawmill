// "Skills" on a project's page (ProjectPage.tsx): what its agent can do, each
// a page that opens in the page view, with when it starts by itself and
// "Run" beside it. Skills are a project's definition, changed now and then,
// so they are here and not in the sidebar (product-design.md, "The
// sidebar"). "New skill" makes one, a row dragged up or down puts them in
// order, and "…" or a right-click opens a skill's menu (pageRows.tsx),
// which also moves it to another project.
import { type PointerEvent as ReactPointerEvent, useRef } from "react";
import { Play, Plus } from "lucide-react";
import type { ProjectSummary, PageSummary, WorkspaceInfo } from "./api.ts";
import { type PageMove, planSkillOrder, skillsOf } from "./pageMoves.ts";
import { inRowControl, RowPageMenu, RowTitleInput, useRowMenus } from "./pageRows.tsx";
import { PageSummaryIcon } from "./PageTree.tsx";
import { ScheduleMenu } from "./SkillSchedule.tsx";
import { type DropLine, useTreeDrag } from "./treeDrag.tsx";

/** Where a dragged skill would land: before the one at `index` of the others. */
type Gap = { index: number };

export function ProjectSkills({
  workspace,
  project,
  pages,
  onOpen,
  onNew,
  onRun,
  onMove,
  onChanged,
  onError,
}: {
  workspace: WorkspaceInfo;
  project: ProjectSummary;
  /** The workspace's pages: the skills are among them. */
  pages: PageSummary[];
  /** Open a skill's page. */
  onOpen: (skill: string) => void;
  onNew: () => void;
  onRun: (skill: PageSummary) => void;
  /** Put a skill where it was dragged. */
  onMove: (skill: string, move: PageMove) => void;
  /** A schedule changed: the projects are to be read again. */
  onChanged: () => void;
  onError: (message: string) => void;
}) {
  const skills = skillsOf(pages, project.id);
  const list = useRef<HTMLDivElement>(null);
  const rows = useRowMenus();

  /** The gap nearest (x, y) for skill `id`, and where its line goes. */
  const dropAt = (id: string, x: number, y: number): { drop: Gap | null; line: DropLine | null } => {
    const box = list.current?.getBoundingClientRect();
    if (!box || x < box.left || x > box.right || y < box.top - 16 || y > box.bottom + 16) return { drop: null, line: null };
    const shown = [...list.current!.querySelectorAll<HTMLElement>("[data-skill]")].map((el) => ({ id: el.dataset.skill, rect: el.getBoundingClientRect() }));
    // Above the first row whose middle is below the pointer; below the last otherwise.
    const below = shown.findIndex((row) => y < row.rect.top + row.rect.height / 2);
    const gap = below < 0 ? shown.length : below;
    const edge = gap < shown.length ? shown[gap].rect.top : (shown.at(-1)?.rect.bottom ?? box.top);
    return { drop: { index: shown.slice(0, gap).filter((row) => row.id !== id).length }, line: { top: edge - box.top, left: 0 } };
  };

  const { drag, start, overlay } = useTreeDrag<Gap, PageMove>({
    scroller: () => list.current?.closest<HTMLElement>(".main-scroll") ?? null,
    dropAt,
    plan: (id, drop) => planSkillOrder(pages, id, drop.index),
    onDrop: (id, _, move) => onMove(id, move),
    folded: () => null,
  });

  const press = (e: ReactPointerEvent<HTMLElement>, skill: PageSummary) => {
    // The row's other buttons do their own thing, and so do its menus and its title being edited;
    // its title opens it on a click.
    const button = (e.target as HTMLElement).closest("button");
    if ((button && !button.classList.contains("project-skill-open")) || inRowControl(e.target)) return;
    start(e, skill.id, skill.title || "Untitled");
  };

  return (
    <section className="project-skills" aria-label="Skills">
      <div className="project-skills-header">
        <h2>Skills</h2>
        <button className="button" onClick={onNew}>
          <Plus size={14} aria-hidden /> New skill
        </button>
      </div>
      <p className="project-page-about">
        {skills.length
          ? `What ${project.name} can do. Each is a page: open one to change it.`
          : `${project.name} has no skills yet. A skill is a page that says how to do one job.`}
      </p>
      <div className="project-skills-list" ref={list}>
        <ul className="chat-list">
          {skills.map((skill) => {
            const title = skill.title || "Untitled";
            return (
              <li
                key={skill.id}
                className={"chat-list-item project-skill" + (drag?.id === skill.id ? " dragging" : "")}
                data-skill={skill.id}
                onPointerDown={(e) => press(e, skill)}
                onContextMenu={rows.onContextMenu(skill.id)}
              >
                <span className="chat-list-icon" aria-hidden>
                  <PageSummaryIcon page={skill} size={16} />
                </span>
                <span className="project-skill-text">
                  {rows.renaming === skill.id ? (
                    <RowTitleInput rows={rows} page={skill} />
                  ) : (
                    <button className={"project-skill-open" + (skill.title ? "" : " untitled")} onClick={() => onOpen(skill.id)}>
                      {title}
                    </button>
                  )}
                  <ScheduleMenu workspace={workspace.path} here={workspace.deviceId} project={project} skill={skill.id} onChanged={onChanged} onError={onError} />
                </span>
                <RowPageMenu rows={rows} rowKey={skill.id} page={skill} />
                <button className="button project-skill-run" title={`Ask ${project.name} to do this now`} aria-label={`Run ${title}`} onClick={() => onRun(skill)}>
                  <Play size={14} aria-hidden /> Run
                </button>
              </li>
            );
          })}
        </ul>
        {overlay}
      </div>
    </section>
  );
}
