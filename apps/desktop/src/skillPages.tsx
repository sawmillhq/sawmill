// An agent's skills are pages (docs/agents-design.md, "Skills"): what the
// window does for them beyond what it does for any page. A new one is made
// untitled and opened to be titled, and after one is left changed the AI
// writes its agent's line again. They open in Work's main pane (WorkspaceView.tsx),
// with "Run", their agent's line and their schedule under the title. They
// start by themselves on this device when their schedule says so
// (schedules.ts, `useSchedules`).
import { useMemo } from "react";
import { Play } from "lucide-react";
import { type AgentSummary, type PageSummary, type WorkspaceInfo, errorText, failed, workspaceApi } from "./api.ts";
import { log } from "./devlog.ts";
import { skillOf } from "./pageTree.ts";
import { SkillSchedule } from "./SkillSchedule.tsx";

interface SkillPagesDeps {
  /** The workspace the window shows. */
  workspace: WorkspaceInfo;
  /** Its pages and agents. */
  pages: PageSummary[];
  agents: AgentSummary[];
  /** The page open in the main pane. */
  selected: string | null;
  /** Read the workspace's lists again; resolves to its pages. */
  reload: () => Promise<PageSummary[]>;
  /** Open a page in the main pane. */
  select: (id: string) => Promise<void>;
  /** An agent changed: the sidebar and the open view read it again. */
  agentChanged: () => void;
  setError: (message: string | null) => void;
  /** Start a skill: a new chat with its agent, asked to do it. */
  run: (agent: string, skill: PageSummary) => void;
}

export function useSkillPages({ workspace, pages, agents, selected, reload, select, agentChanged, setError, run }: SkillPagesDeps) {
  // The skill the open page is or is under, which has its agent.
  const openSkill = selected ? skillOf(pages, selected) : undefined;
  const path = workspace.path;
  const [skill, agent] = [openSkill?.id, openSkill?.agent];
  // On the skill's own page: its agent's line, and its schedule.
  const skillAgent = skill === selected ? agents.find((a) => a.id === agent) : undefined;
  /** For the open page: after it's left changed, the agent's line is written again. */
  const skillLeft = useMemo(
    () =>
      skill && agent
        ? () =>
            void workspaceApi(path)
              .agents.summarize(agent, skill)
              .then(agentChanged, (e) => log("warn", "ai", `No new line for agent ${agent} after skill ${skill}: ${errorText(e)}`))
        : undefined,
    [path, skill, agent, agentChanged],
  );
  return {
    openSkill,
    skillLeft,
    /** For the open page's view, when it's a skill: what shows under its title. */
    skillHeading: {
      about: skillAgent?.description,
      top: skillAgent && openSkill && (
        <>
          <div className="skill-run">
            <button className="button" title={`Ask ${skillAgent.name} to do this now`} onClick={() => run(skillAgent.id, openSkill)}>
              <Play size={14} aria-hidden /> Run
            </button>
          </div>
          <SkillSchedule workspace={path} here={workspace.deviceId} agent={skillAgent} skill={openSkill.id} onChanged={agentChanged} onError={setError} />
        </>
      ),
    },
    /** A new skill of `agent`, or with `parent` a page under one: made untitled, and opened to be titled. */
    newSkill: async (agent: string, parent?: string) => {
      try {
        const id = await (parent ? workspaceApi(path).createPage("", parent) : workspaceApi(path).agents.newSkill(agent));
        await reload();
        await select(id);
      } catch (e) {
        setError(failed(parent ? "make the page" : "make the skill", e));
      }
    },
  };
}
