// What resting the pointer on a link to a page (a project's skill too) or a
// project shows in the editor, in place of its address: what it goes to, as a card that opens
// it (the editor's `renderLinkPreview`).
import type { RenderLinkPreview } from "@sawmill/editor/react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import type { ProjectSummary, PageSummary } from "./api.ts";
import { answerHtml } from "./chat.ts";
import { ProjectIcon } from "./IconPicker.tsx";
import { linkTarget } from "./links.ts";
import type { Linkable } from "./pageLinks.tsx";
import { ancestry } from "./pageTree.ts";
import { PageSummaryIcon } from "./PageTree.tsx";
import { useWorkspace } from "./workspace.ts";

/** How much of a page's text the card shows, at most. */
const EXCERPT = 200;

/** Previews of the links to what `linkable` has; other links show their address. */
export function useLinkPreview(linkable: Linkable): RenderLinkPreview {
  const { pages, projects } = linkable;
  return useCallback(
    (href) => {
      const target = linkTarget(href, pages, projects);
      if (target.kind === "page") return <PagePreview page={pages.find((p) => p.id === target.id)!} linkable={linkable} />;
      if (target.kind !== "project") return null;
      return <ProjectCard project={projects.find((p) => p.id === target.project)!} />;
    },
    [linkable],
  );
}

function PagePreview({ page, linkable }: { page: PageSummary; linkable: Linkable }) {
  const api = useWorkspace();
  const [excerpt, setExcerpt] = useState<string | null>(null);
  const database = page.kind === "database";
  useEffect(() => {
    if (database) return;
    let cancelled = false;
    api.readPage(page.id).then(
      (read) => !cancelled && setExcerpt(plainText(read.body)),
      () => !cancelled && setExcerpt(""),
    );
    return () => {
      cancelled = true;
    };
  }, [api, page.id, database]);
  // A skill says whose it is; a page under one starts at its project.
  const project = page.kind === "skill" && linkable.projects.find((a) => a.id === page.project);
  const where = project ? `Skill of ${project.name}` : ancestry(linkable.pages, page.id, linkable.projects).join(" / ");
  return (
    <Card icon={<PageSummaryIcon page={page} size={18} />} title={page.title || "Untitled"} where={where || undefined}>
      {database ? (
        <span className="link-preview-text">A database</span>
      ) : (
        excerpt !== "" && <span className="link-preview-text">{excerpt ?? " "}</span>
      )}
    </Card>
  );
}

function ProjectCard({ project }: { project: ProjectSummary }) {
  const api = useWorkspace();
  return (
    <Card icon={<ProjectIcon icon={project.icon} project={project.id} workspace={api.workspace} size={18} />} title={project.name} where="Project">
      {project.description && <span className="link-preview-text">{project.description}</span>}
    </Card>
  );
}

function Card({ icon, title, where, children }: { icon: ReactNode; title: string; where?: string; children?: ReactNode }) {
  return (
    <span className="link-preview">
      <span className="link-preview-head">
        <span className="link-preview-icon">{icon}</span>
        <span className="link-preview-title">{title}</span>
      </span>
      {where && <span className="link-preview-where">{where}</span>}
      {children}
    </span>
  );
}

/** Where one block's text ends, in `plainText`. */
const BLOCK_END = "\u2029";

/**
 * The start of a page's Markdown as plain text, for the card: its blocks
 * as sentences ("Goals. Ship the beta…"). Parsed without loading its images.
 */
export function plainText(markdown: string): string {
  const html = answerHtml(markdown.slice(0, EXCERPT * 8));
  const body = new DOMParser().parseFromString(html, "text/html").body;
  for (const block of body.querySelectorAll("p, h1, h2, h3, h4, h5, h6, li, td, th, pre")) block.append(BLOCK_END);
  const plain = (body.textContent ?? "")
    .replace(/\[![^\]\s]*\]/g, "") // a callout's marker
    .split(BLOCK_END)
    .map((text) => text.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .map((text) => (/[.!?:…]$/.test(text) ? text : `${text}.`))
    .join(" ");
  return plain.length > EXCERPT ? `${plain.slice(0, EXCERPT).trimEnd()}…` : plain;
}
