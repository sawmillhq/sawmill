// An agent's skills are pages (docs/agents-design.md, "Skills"): what the
// window does for them beyond what it does for any page. A new one is made
// untitled and opened to be titled, and after one is left changed the AI
// writes its agent's line again. They open in Work's main pane (App.tsx).
import { useMemo } from "react";
import { type PageSummary, errorText, failed, spaceApi } from "./api.ts";
import { log } from "./devlog.ts";
import { skillOf } from "./pageTree.ts";

interface SkillPagesDeps {
  /** Each open space's pages, by its folder. */
  pages: Record<string, PageSummary[]>;
  /** The page open in the main pane. */
  selected: { space: string; page: string } | null;
  /** Read a space's lists again; resolves to its pages. */
  reload: (space: string) => Promise<PageSummary[]>;
  /** Open a page in the main pane. */
  select: (space: string, id: string) => Promise<void>;
  /** An agent changed: the sidebar and the open view read it again. */
  agentChanged: () => void;
  setError: (message: string | null) => void;
}

export function useSkillPages({ pages, selected, reload, select, agentChanged, setError }: SkillPagesDeps) {
  // The skill the open page is or is under, which has its agent.
  const openSkill = selected ? skillOf(pages[selected.space] ?? [], selected.page) : undefined;
  const space = selected?.space;
  const [skill, agent] = [openSkill?.id, openSkill?.agent];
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
