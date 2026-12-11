// What an agent's menu (AgentMenu.tsx) does, and moving an agent to the
// Trash, from there and, for the one open in the main pane, ⌘⇧⌫. What shows
// in place of the open one shows first, so nothing tries to read what's
// gone. Its skills are pages: one goes as a page does
// (PageView.tsx).

import { type AgentSummary, failed, spaceApi } from "./api.ts";
import { ask } from "./Dialogs.tsx";
import type { AgentActions } from "./pageRows.tsx";
import { agentInstead } from "./navigation.ts";

export interface AgentRemovalDeps {
  agents: Record<string, AgentSummary[]>;
  /** Every open space's path. */
  spaces: string[];
  selectAgent: (space: string, id: string) => Promise<void>;
  openInbox: () => Promise<void>;
  reload: (space: string) => Promise<unknown>;
  setError: (message: string | null) => void;
}

/**
 * What moves `shown` to the Trash; undefined with none. `open`: it's the
 * agent whose page is open in the main pane (in the current space).
 */
export function agentRemoval(
  shown: { space: string; agent: string } | null,
  { agents, spaces, selectAgent, openInbox, reload, setError }: AgentRemovalDeps,
  open = true,
): (() => void) | undefined {
  if (!shown) return undefined;
  const { space, agent } = shown;
  // The agent, with its skills and its own databases: asked first. Another
  // agent shows in its place (the Inbox when there's none).
  return () =>
    void (async () => {
      const name = agents[space]?.find((a) => a.id === agent)?.name || "Untitled agent";
      const confirmed = await ask(
        `Move “${name}” to the Trash, with its skills, notes and its own databases? It can be restored from there.`,
        { title: "Delete agent", okLabel: "Move to Trash", danger: true },
      );
      if (!confirmed) return;
      if (open) {
        const instead = agentInstead(agents, [space, ...spaces], space, agent);
        if (instead) await selectAgent(instead.space, instead.agent);
        else await openInbox();
      }
      try {
        await spaceApi(space).agents.remove(agent);
        // Its space may not be the one shown now.
        void reload(space);
      } catch (e) {
        if (open) void selectAgent(space, agent);
        setError(failed("move the agent to the Trash", e));
      }
    })();
}

/** What the agent menus do; `open` is the agent whose page is open in the main pane. */
export function agentActions(
  deps: AgentRemovalDeps & {
    open: { space: string; agent: string } | null;
    chat: (space: string, agent: string) => void;
    newSkill: (space: string, agent: string) => Promise<unknown>;
    /** An agent of the current space changed: the lists, and its page if it's open, read it again. */
    agentChanged: () => void;
  },
): AgentActions {
  const { open, chat, newSkill, agentChanged, reload, setError } = deps;
  return {
    rename: (space, id, name) =>
      void spaceApi(space)
        .agents.set(id, "name", name)
        .catch((e) => setError(failed("rename the agent", e)))
        // Its page, if it's open, shows the new name too.
        .then(() => (open?.space === space ? agentChanged() : void reload(space))),
    chat,
    newSkill: (space, id) => void newSkill(space, id),
    remove: (space, id) => agentRemoval({ space, agent: id }, deps, open?.space === space && open.agent === id)?.(),
  };
}
