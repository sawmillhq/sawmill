// What an agent's menu (AgentMenu.tsx) does, and moving an agent to the
// Trash, from there and, for the one open in the main pane, ⌘⇧⌫. What shows
// in place of the open one shows first, so nothing tries to read what's
// gone. Its skills are pages: one goes as a page does
// (PageView.tsx).

import { type AgentSummary, failed, workspaceApi } from "./api.ts";
import { ask } from "./Dialogs.tsx";
import type { AgentActions } from "./pageRows.tsx";
import { agentInstead } from "./navigation.ts";

export interface AgentRemovalDeps {
  /** The workspace's folder, and its agents. */
  workspace: string;
  agents: AgentSummary[];
  selectAgent: (id: string) => Promise<void>;
  openInbox: () => Promise<void>;
  /** Read the workspace's lists again. */
  reload: () => Promise<unknown>;
  setError: (message: string | null) => void;
}

/**
 * What moves agent `shown` to the Trash; undefined with none. `open`: it's
 * the agent whose page is open in the main pane.
 */
export function agentRemoval(
  shown: string | null,
  { workspace, agents, selectAgent, openInbox, reload, setError }: AgentRemovalDeps,
  open = true,
): (() => void) | undefined {
  if (!shown) return undefined;
  const agent = shown;
  // The agent, with its skills and its own databases: asked first. Another
  // agent shows in its place (the Inbox when there's none).
  return () =>
    void (async () => {
      const name = agents.find((a) => a.id === agent)?.name || "Untitled project";
      const confirmed = await ask(
        `Move “${name}” to the Trash, with its skills, notes and its own databases? It can be restored from there.`,
        { title: "Delete project", okLabel: "Move to Trash", danger: true },
      );
      if (!confirmed) return;
      if (open) {
        const instead = agentInstead(agents, agent);
        if (instead) await selectAgent(instead);
        else await openInbox();
      }
      try {
        await workspaceApi(workspace).agents.remove(agent);
        void reload();
      } catch (e) {
        if (open) void selectAgent(agent);
        setError(failed("move the project to the Trash", e));
      }
    })();
}

/** What the agent menus do; `open` is the agent whose page is open in the main pane. */
export function agentActions(
  deps: AgentRemovalDeps & {
    open: string | null;
    chat: (agent: string) => void;
    newSkill: (agent: string) => Promise<unknown>;
    /** An agent changed: the lists, and its page if it's open, read it again. */
    agentChanged: () => void;
  },
): AgentActions {
  const { workspace, open, chat, newSkill, agentChanged, reload, setError } = deps;
  return {
    rename: (id, name) =>
      void workspaceApi(workspace)
        .agents.set(id, "name", name)
        .catch((e) => setError(failed("rename the project", e)))
        // An agent's page, if one is open, shows the new name too.
        .then(() => (open ? agentChanged() : void reload())),
    chat,
    newSkill: (id) => void newSkill(id),
    remove: (id) => agentRemoval(id, deps, open === id)?.(),
  };
}
