// Links between the texts of a space (pages, an agent's notes and its
// skills), and what clicking a link in one does: open a page or an agent
// here, or the address in the browser (or mail app).
import type { AgentSummary, PageSummary } from "./api.ts";

/**
 * A text of the space that links and is linked to: a page, an agent's
 * notes, one of its skills, or with `file` a page beside a skill (its path
 * in the skill's folder).
 */
export type Place = { page: string } | { agent: string; skill?: string; file?: string };

/** The folders of its file, from the space's top. */
function folderOf(place: Place): string[] {
  if ("page" in place) return ["pages", place.page];
  if (!place.skill) return ["agents", place.agent];
  const skill = ["agents", place.agent, "skills", place.skill];
  return place.file ? [...skill, ...place.file.split("/").slice(0, -1)] : skill;
}

function fileOf(place: Place): string[] {
  if ("page" in place) return [...folderOf(place), "page.md"];
  if (place.skill && place.file) return [...folderOf(place), place.file.split("/").pop()!];
  return [...folderOf(place), place.skill ? "SKILL.md" : "notes.md"];
}

/**
 * The address that the text of `from` links to `to` by: the way from its
 * file to the other's, so the link also works on GitHub, in other editors
 * and for agents. From a page to a page, `../<id>/page.md`; otherwise up to
 * the space's top and down, so the address always names the agent.
 */
export function hrefTo(to: Place, from: Place): string {
  if ("page" in to && "page" in from) return `../${to.page}/page.md`;
  return "../".repeat(folderOf(from).length) + fileOf(to).join("/");
}

type LinkTarget =
  | { kind: "page"; id: string }
  | { kind: "agent"; agent: string; skill?: string }
  | { kind: "external"; url: string }
  | { kind: "none" };

/**
 * Where a link goes. A link to another page is a relative path containing
 * its id (as `../<id>/page.md` from page.md, which is what other Markdown
 * tools and AI agents write); one to an agent goes through `agents/<id>`,
 * and on to `skills/<id>` for one of its skills. An address without a
 * scheme, such as "example.com", gets https://.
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
  if (agent) {
    const skill = segments[at + 2] === "skills" ? agent.skills.find((s) => s.id === segments[at + 3]) : undefined;
    return skill ? { kind: "agent", agent: agent.id, skill: skill.id } : { kind: "agent", agent: agent.id };
  }
  const ids = new Set(pages.map((p) => p.id));
  const id = segments.find((s) => ids.has(s));
  return id ? { kind: "page", id } : { kind: "none" };
}

/**
 * The page beside a skill that a link in its text leads to, by its path in
 * the skill's folder, if it's one of `pages`. The link is a path from the
 * text's own folder, as other tools and agents write it
 * ("reference/tone.md"); `from` is the page it's in, or null for the
 * skill's own SKILL.md.
 */
export function pathBeside(href: string, from: string | null, pages: string[]): string | null {
  let link: string;
  try {
    link = decodeURI(href.trim().split(/[?#]/)[0]);
  } catch {
    return null;
  }
  if (!link || link.startsWith("/") || /^[a-z][a-z\d+.-]*:/i.test(link)) return null;
  const path = from ? from.split("/").slice(0, -1) : [];
  for (const part of link.split("/")) {
    if (part === "..") {
      if (!path.length) return null;
      path.pop();
    } else if (part && part !== ".") path.push(part);
  }
  const page = path.join("/");
  return pages.includes(page) ? page : null;
}
