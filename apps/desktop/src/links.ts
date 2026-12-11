// Links between the texts of a space (pages, an agent's notes and its
// skills), and what clicking a link in one does: open a page or an agent
// here, or the address in the browser (or mail app).
import type { AgentSummary, PageSummary } from "./api.ts";

/**
 * A text of the space that links and is linked to: a page, an agent's
 * notes, one of its skills, or with `under` a page under a skill (by its
 * id). A skill and the pages under it are pages too, kept with their agent.
 */
export type Place = { page: string } | { agent: string; skill?: string; under?: string };

/** The page a place is, if it's one: a skill or a page under one is. */
function pageOf(place: Place): string | null {
  if ("page" in place) return place.page;
  return place.under ?? place.skill ?? null;
}

/**
 * The address that the text of `from` links to `to` by: the way from its
 * file to the other's, so the link also works on GitHub, in other editors
 * and for agents. From a page to a page, `../<id>/page.md`; otherwise up to
 * the space's top and down, so the address always names the agent.
 */
export function hrefTo(to: Place, from: Place): string {
  const [toPage, fromPage] = [pageOf(to), pageOf(from)];
  if (toPage && fromPage) return `../${toPage}/page.md`;
  const folder = fromPage ? ["pages", fromPage] : ["agents", (from as { agent: string }).agent];
  const file = toPage ? ["pages", toPage, "page.md"] : ["agents", (to as { agent: string }).agent, "notes.md"];
  return "../".repeat(folder.length) + file.join("/");
}

type LinkTarget =
  | { kind: "page"; id: string }
  | { kind: "agent"; agent: string; skill?: string; under?: string }
  | { kind: "external"; url: string }
  | { kind: "none" };

/**
 * Where a link goes. A link to another page is a relative path containing
 * its id (as `../<id>/page.md` from page.md, which is what other Markdown
 * tools and AI agents write); one to an agent goes through `agents/<id>`.
 * A page that is an agent's skill, or under one, opens with its agent. An
 * address without a scheme, such as "example.com", gets https://.
 */
export function linkTarget(href: string, pages: PageSummary[], agents: AgentSummary[] = []): LinkTarget {
  const link = href.trim();
  if (!link || link.startsWith("#")) return { kind: "none" };
  if (/^(https?|mailto):/i.test(link)) return { kind: "external", url: link };
  if (/^[a-z][a-z\d+.-]*:/i.test(link)) return { kind: "none" }; // file:, javascript:, …: not ours to open
  if (!link.startsWith("/") && !link.startsWith(".")) {
    if (/^[\w-]+(\.[\w-]+)+(:\d+)?([/?#]|$)/.test(link) && !/\.md([?#]|$)/i.test(link)) {
      return { kind: "external", url: `https://${link}` };
    }
  }
  const segments = link.split(/[?#]/)[0].split("/");
  const at = segments.indexOf("agents");
  const agent = at >= 0 ? agents.find((a) => a.id === segments[at + 1]) : undefined;
  if (agent) return { kind: "agent", agent: agent.id };
  const ids = new Set(pages.map((p) => p.id));
  const id = segments.find((s) => ids.has(s));
  if (id) return { kind: "page", id };
  for (const agent of agents)
    for (const skill of agent.skills) {
      if (segments.includes(skill.id)) return { kind: "agent", agent: agent.id, skill: skill.id };
      const under = skill.pages.find((p) => segments.includes(p.id));
      if (under) return { kind: "agent", agent: agent.id, skill: skill.id, under: under.id };
    }
  return { kind: "none" };
}
