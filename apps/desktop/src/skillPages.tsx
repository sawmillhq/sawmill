// A project's skills are pages (docs/agents-design.md, "Skills"): what the
// window does for them beyond what it does for any page. A new one is made
// untitled and opened to be titled, and after one is left changed the AI
// writes its project's line again. They open in Work's main pane (WorkspaceView.tsx),
// with "Run", their project's line and their schedule under the title. They
// start by themselves on this device when their schedule says so
// (schedules.ts, `useSchedules`).
import { useMemo } from "react";
import { Play } from "lucide-react";
import { type ProjectSummary, type PageSummary, type WorkspaceInfo, errorText, failed, workspaceApi } from "./api.ts";
import { log } from "./devlog.ts";
import { skillOf } from "./pageTree.ts";
import { SkillSchedule } from "./SkillSchedule.tsx";

interface SkillPagesDeps {
  /** The workspace the window shows. */
  workspace: WorkspaceInfo;
  /** Its pages and projects. */
  pages: PageSummary[];
  projects: ProjectSummary[];
  /** The page open in the main pane. */
  selected: string | null;
  /** Read the workspace's lists again; resolves to its pages. */
  reload: () => Promise<PageSummary[]>;
  /** Open a page in the main pane. */
  select: (id: string) => Promise<void>;
  /** A project changed: the sidebar and the open view read it again. */
  projectChanged: () => void;
  setError: (message: string | null) => void;
  /** Start a skill: a new chat with its agent, asked to do it. */
  run: (project: string, skill: PageSummary) => void;
}

export function useSkillPages({ workspace, pages, projects, selected, reload, select, projectChanged, setError, run }: SkillPagesDeps) {
  // The skill the open page is or is under, which has its project.
  const openSkill = selected ? skillOf(pages, selected) : undefined;
  const path = workspace.path;
  const [skill, project] = [openSkill?.id, openSkill?.project];
  // On the skill's own page: its project's line, and its schedule.
  const skillProject = skill === selected ? projects.find((a) => a.id === project) : undefined;
  /** For the open page: after it's left changed, the project's line is written again. */
  const skillLeft = useMemo(
    () =>
      skill && project
        ? () =>
            void workspaceApi(path)
              .projects.summarize(project, skill)
              .then(projectChanged, (e) => log("warn", "ai", `No new line for project ${project} after skill ${skill}: ${errorText(e)}`))
        : undefined,
    [path, skill, project, projectChanged],
  );
  return {
    openSkill,
    skillLeft,
    /** For the open page's view, when it's a skill: what shows under its title. */
    skillHeading: {
      about: skillProject?.description,
      top: skillProject && openSkill && (
        <>
          <div className="skill-run">
            <button className="button" title={`Ask ${skillProject.name} to do this now`} onClick={() => run(skillProject.id, openSkill)}>
              <Play size={14} aria-hidden /> Run
            </button>
          </div>
          <SkillSchedule workspace={path} here={workspace.deviceId} project={skillProject} skill={openSkill.id} onChanged={projectChanged} onError={setError} />
        </>
      ),
    },
    /** A new skill of `project`, or with `parent` a page under one: made untitled, and opened to be titled. */
    newSkill: async (project: string, parent?: string) => {
      try {
        const id = await (parent ? workspaceApi(path).createPage("", parent) : workspaceApi(path).projects.newSkill(project));
        await reload();
        await select(id);
      } catch (e) {
        setError(failed(parent ? "make the page" : "make the skill", e));
      }
    },
  };
}
