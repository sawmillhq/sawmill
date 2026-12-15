// An agent's skills are pages (docs/agents-design.md, "Skills"): what the
// window does for them beyond what it does for any page. A new one is made
// untitled and opened to be titled, and after one is left changed the AI
// writes its agent's line again. They open in Work's main pane (WorkspaceView.tsx),
// with "Run", their agent's line and their schedule under the title, and
// start by themselves on this device when their schedule says so
// (schedules.ts).
import { useMemo } from "react";
import { Play } from "lucide-react";
import { type AgentSummary, type PageSummary, type WorkspaceInfo, errorText, failed, spaceApi } from "./api.ts";
import { log } from "./devlog.ts";
import { skillOf } from "./pageTree.ts";
import { useSchedules } from "./schedules.ts";
import { SkillSchedule } from "./SkillSchedule.tsx";

interface SkillPagesDeps {
  /** The open spaces. */
  open: WorkspaceInfo[];
  /** The spaces whose scheduled skills this window starts (windows.ts). */
  scheduled: WorkspaceInfo[];
  /** Each open space's pages and agents, by its folder. */
  pages: Record<string, PageSummary[]>;
  agents: Record<string, AgentSummary[]>;
  /** The page open in the main pane. */
  selected: { space: string; page: string } | null;
  /** Read a space's lists again; resolves to its pages. */
  reload: (space: string) => Promise<PageSummary[]>;
  /** Open a page in the main pane. */
  select: (space: string, id: string) => Promise<void>;
  /** An agent changed: the sidebar and the open view read it again. */
  agentChanged: () => void;
  setError: (message: string | null) => void;
  /** Start a skill: a new chat with its agent, asked to do it. */
  run: (space: string, agent: string, skill: PageSummary) => void;
}

export function useSkillPages({ open, scheduled, pages, agents, selected, reload, select, agentChanged, setError, run }: SkillPagesDeps) {
  useSchedules(scheduled, agents, pages, setError);
  // The skill the open page is or is under, which has its agent.
  const openSkill = selected ? skillOf(pages[selected.space] ?? [], selected.page) : undefined;
  const space = selected?.space;
  const [skill, agent] = [openSkill?.id, openSkill?.agent];
  // On the skill's own page: its agent's line, and its schedule.
  const info = open.find((w) => w.path === space);
  const skillAgent = space && skill === selected?.page ? agents[space]?.find((a) => a.id === agent) : undefined;
  /** For the open page: after it's left changed, the agent's line is written again. */
  const skillLeft = useMemo(
    () =>
      space && skill && agent
        ? () =>
            void spaceApi(space)
              .agents.summarize(agent, skill)
              .then(agentChanged, (e) => log("warn", "ai", `No new line for agent ${agent} after skill ${skill}: ${errorText(e)}`))
        : undefined,
    [space, skill, agent, agentChanged],
  );
  return {
    openSkill,
    skillLeft,
    /** For the open page's view, when it's a skill: what shows under its title. */
    skillHeading: {
      about: skillAgent?.description,
      top: skillAgent && info && openSkill && (
        <>
          <div className="skill-run">
            <button className="button" title={`Ask ${skillAgent.name} to do this now`} onClick={() => run(info.path, skillAgent.id, openSkill)}>
              <Play size={14} aria-hidden /> Run
            </button>
          </div>
          <SkillSchedule space={info.path} here={info.deviceId} agent={skillAgent} skill={openSkill.id} onChanged={agentChanged} onError={setError} />
        </>
      ),
    },
    /** A new skill of `agent`, or with `parent` a page under one: made untitled, and opened to be titled. */
    newSkill: async (space: string, agent: string, parent?: string) => {
      try {
        const id = await (parent ? spaceApi(space).createPage("", parent) : spaceApi(space).agents.newSkill(agent));
        await reload(space);
        await select(space, id);
      } catch (e) {
        setError(failed(parent ? "make the page" : "make the skill", e));
      }
    },
  };
}
