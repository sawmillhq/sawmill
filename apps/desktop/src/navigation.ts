// Where the window goes when what it shows goes away. For now only one
// rule: after an agent is deleted (see "Navigation rules" in the roadmap).
import type { ProjectSummary } from "./api.ts";

/**
 * The agent to show once agent `id` is gone: the one after it in the
 * list, else the one before it. Null when there's no other agent: then
 * the Inbox.
 */
export function projectInstead(projects: ProjectSummary[], id: string): string | null {
  const at = projects.findIndex((a) => a.id === id);
  const neighbour = at < 0 ? undefined : (projects[at + 1] ?? projects[at - 1]);
  return neighbour?.id ?? null;
}
