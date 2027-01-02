// "Linked from …" at the bottom of a page (a skill too) or a project's page:
// the pages, projects' skills and notes that link to it, each with the
// sentence around its link. Clicking one goes there.
import { type ReactNode, useEffect, useState } from "react";
import { type Backlink, errorText } from "./api.ts";
import { log } from "./devlog.ts";
import { ProjectIcon } from "./IconPicker.tsx";
import { type LinkedText, hrefTo } from "./links.ts";
import type { Linkable } from "./pageLinks.tsx";
import { PageSection } from "./PageSection.tsx";
import { PageSummaryIcon } from "./PageTree.tsx";
import { useWorkspace } from "./workspace.ts";

interface BacklinksProps {
  to: LinkedText;
  /** Changes whenever files changed on disk: read them again. */
  diskVersion: number;
  /** The workspace's pages and projects, for the names and icons of what links here. */
  linkable: Linkable;
  onOpenLink: (href: string) => void;
}

/** What links here, shown: its kind (a project: its notes), name, icon and, for a project's page, its project. */
interface Shown extends Backlink {
  kind: "page" | "project" | "skill";
  title: string;
  /** Has no name of its own: `title` says "Untitled". */
  untitled: boolean;
  detail?: string;
  icon: ReactNode;
}

export function Backlinks({ to, diskVersion, linkable, onOpenLink }: BacklinksProps) {
  const api = useWorkspace();
  const [links, setLinks] = useState<Backlink[]>([]);
  const key = JSON.stringify(to);
  useEffect(() => {
    let cancelled = false;
    api
      .backlinks(to)
      .then((found) => !cancelled && setLinks(found))
      .catch((e) => log("warn", "ui", `Couldn't find the links to ${key}: ${errorText(e)}`));
    return () => {
      cancelled = true;
    };
  }, [api, key, diskVersion]);

  const shown = links.flatMap((link): Shown[] => {
    const { from } = link;
    if ("page" in from) {
      const page = linkable.pages.find((p) => p.id === from.page);
      if (!page) return [];
      const kind = page.kind === "skill" ? "skill" : "page";
      const detail = linkable.projects.find((a) => a.id === page.project)?.name;
      return [{ ...link, kind, title: page.title || "Untitled", untitled: !page.title, detail, icon: <PageSummaryIcon page={page} size={15} /> }];
    }
    const project = linkable.projects.find((p) => p.id === from.project);
    if (!project) return [];
    const icon = <ProjectIcon icon={project.icon} project={project.id} workspace={api.workspace} size={15} />;
    return [{ ...link, kind: "project", title: project.name || "Untitled project", untitled: !project.name, detail: "Notes", icon }];
  });
  if (shown.length === 0) return null;
  return (
    <PageSection kind="links" className="linked-from" label="Linked from" heading={linkedFrom(shown.map((s) => s.kind))}>
      <ul>
        {shown.map(({ from, title, untitled, detail, icon, before, linked, after }) => (
          <li key={JSON.stringify(from)}>
            <button type="button" className="backlink" onClick={() => onOpenLink(hrefTo(from, to))}>
              <span className="backlink-title">
                {icon}
                <span className={untitled ? "untitled" : ""}>{title}</span>
                {detail && <span className="backlink-detail">{detail}</span>}
              </span>
              <span className="backlink-sentence">
                {before}
                <mark>{linked}</mark>
                {after}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </PageSection>
  );
}

/** "Linked from 2 pages and 1 skill". */
export function linkedFrom(kinds: ("page" | "project" | "skill")[]): string {
  const parts = (["page", "project", "skill"] as const).flatMap((kind) => {
    const n = kinds.filter((k) => k === kind).length;
    return n ? [`${n} ${kind}${n === 1 ? "" : "s"}`] : [];
  });
  const last = parts.pop();
  return `Linked from ${parts.length ? `${parts.join(", ")} and ${last}` : last}`;
}
