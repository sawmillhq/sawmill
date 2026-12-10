// Moving the agent or skill open in the main pane to the Trash, from the
// title bar's Trash button and ⌘⇧⌫. What shows in its place shows first,
// so nothing tries to read what's gone.

import { type AgentSummary, failed, spaceApi } from "./api.ts";
import type { AgentDoc } from "./AgentDocView.tsx";
import { ask } from "./Dialogs.tsx";
import { agentInstead } from "./navigation.ts";

export interface AgentRemovalDeps {
  agents: Record<string, AgentSummary[]>;
  /** Every open space's path. */
  spaces: string[];
  selectAgent: (space: string, id: string, doc?: AgentDoc) => Promise<void>;
  openInbox: () => Promise<void>;
  /** An agent changed: read it again. */
  agentChanged: () => void;
  reload: (space: string) => Promise<unknown>;
  setError: (message: string | null) => void;
}

/**
 * What moves `shown` (an agent's page, or one of its skills, in the
 * current space) to the Trash; undefined for anything else.
 */
export function agentRemoval(
  shown: { space: string; agent: string; doc?: AgentDoc } | null,
  { agents, spaces, selectAgent, openInbox, agentChanged, reload, setError }: AgentRemovalDeps,
): (() => void) | undefined {
  if (!shown) return undefined;
  const { space, agent, doc } = shown;
  // The skill, to the Trash; its agent's page shows in its place.
  if (doc?.kind === "skill")
    return () =>
      void (async () => {
        await selectAgent(space, agent);
        try {
          await spaceApi(space).agents.deleteSkill(agent, doc.id);
          agentChanged();
        } catch (e) {
          void selectAgent(space, agent, doc);
          setError(failed("move the skill to the Trash", e));
        }
      })();
  if (doc) return undefined;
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
      const instead = agentInstead(agents, [space, ...spaces], space, agent);
      if (instead) await selectAgent(instead.space, instead.agent);
      else await openInbox();
      try {
        await spaceApi(space).agents.remove(agent);
        // Its space may not be the one shown now.
        void reload(space);
      } catch (e) {
        void selectAgent(space, agent);
        setError(failed("move the agent to the Trash", e));
      }
    })();
}
