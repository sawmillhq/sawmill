// One of an agent's skills open in the page editor, from the sidebar: saved
// as it's typed, and merged with a change made meanwhile (the agent's own, or
// a sync), as a page is (pageSaver.ts). Its notes are edited the same way, on
// its page (AgentPage.tsx). A skill's title is changed here too; its line, and
// the agent's, are the AI's: they're written again when the skill is left
// changed (src-tauri/src/agents/summary.rs). The pages beside a skill (its
// folder's other Markdown files, which its steps link to) are under it in the
// sidebar and open here too, edited the same way; a link to one in the text
// opens it. Its other files are listed under it, to read. A new skill ("+"
// beside its agent in the sidebar) is given its title first, as its id comes
// from that; so is a new page beside a skill ("+" beside the skill), as its
// file's name does.
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import type { PageEditor, Writer } from "@sawmill/editor";
import { PageEditorView } from "@sawmill/editor/react";
import { ChevronLeft, FileText } from "lucide-react";
import { type AgentDetails, aiApi, errorText, failed } from "./api.ts";
import { Backlinks } from "./Backlinks.tsx";
import { TextField } from "./AgentPage.tsx";
import { answerHtml } from "./chat.ts";
import { log } from "./devlog.ts";
import { type Place, pathBeside } from "./links.ts";
import { type Linkable, usePageLinks } from "./pageLinks.tsx";
import { useLinkPreview } from "./LinkPreview.tsx";
import { PageSaver } from "./pageSaver.ts";
import { renderCalloutIconPicker } from "./IconPicker.tsx";
import { iconPicture, useFindEmoji } from "./icons.ts";
import { useKeptPlace } from "./pageScroll.ts";
import { SpaceContext, useSpace } from "./space.ts";
import { Waiting } from "./Waiting.tsx";

/**
 * Which skill of an agent, or page beside one, is open in the editor; "new" is a skill still to be titled, and
 * "newPage" a page beside `skill`.
 */
export type AgentDoc = SkillDoc | PageDoc | { kind: "new" } | NewPageDoc;

type NewPageDoc = { kind: "newPage"; skill: string };

type SkillDoc = { kind: "skill"; id: string };

/** A page beside a skill, by its path in the skill's folder. */
type PageDoc = { kind: "page"; skill: string; path: string };

/** What the editor holds: a skill's instructions, a page beside it, or the notes (on the agent's page). */
type TextDoc = SkillDoc | PageDoc | { kind: "notes" };

interface AgentDocViewProps {
  agent: string;
  doc: AgentDoc;
  /** Goes up when files change on disk: the agent may have changed it. */
  diskVersion: number;
  /** Back to the agent's page. */
  onBack: () => void;
  /** Saved, retitled or summarized: the agent's page and the sidebar show it too. */
  onChanged: () => void;
  /** Open another of its skills: the one just made. */
  onOpen: (doc: AgentDoc) => void;
  onOpenLink: (href: string) => void;
  onError: (message: string) => void;
  /** What "[[" links to. */
  linkable: Linkable;
}

/** The text the editor holds: a skill's instructions or the notes. */
function textOf(agent: AgentDetails, doc: TextDoc): string | null {
  if (doc.kind === "notes") return agent.notes;
  if (doc.kind === "page") {
    return agent.skills.find((s) => s.id === doc.skill)?.pages.find((p) => p.path === doc.path)?.text ?? null;
  }
  return agent.skills.find((s) => s.id === doc.id)?.instructions ?? null;
}

/** Where the text of `doc` is, for its links. */
function placeOf(agent: string, doc: TextDoc): Place {
  if (doc.kind === "skill") return { agent, skill: doc.id };
  if (doc.kind === "page") return { agent, skill: doc.skill, file: doc.path };
  return { agent };
}

/** The page beside the skill that a link in `doc` leads to, if it's one. */
function pageBeside(href: string, doc: SkillDoc | PageDoc, details: AgentDetails): PageDoc | null {
  const skill = doc.kind === "skill" ? doc.id : doc.skill;
  const pages = details.skills.find((s) => s.id === skill)?.pages.map((p) => p.path) ?? [];
  const path = pathBeside(href, doc.kind === "page" ? doc.path : null, pages);
  return path ? { kind: "page", skill, path } : null;
}

export function AgentDocView(props: AgentDocViewProps) {
  const space = useContext(SpaceContext);
  const agents = useSpace().agents;
  const [agent, setAgent] = useState<AgentDetails | null>(null);
  useEffect(() => {
    agents.read(props.agent).then(setAgent, (e) => props.onError(failed("read the agent", e)));
  }, [agents, props.agent, props.diskVersion]);
  // The text as first read: the editor loads it once, and the saver takes later versions.
  const [initial, setInitial] = useState<string | null>(null);
  useEffect(() => {
    if (agent && initial === null && props.doc.kind !== "new" && props.doc.kind !== "newPage")
      setInitial(textOf(agent, props.doc));
  }, [agent]);
  const making = props.doc.kind === "new" || props.doc.kind === "newPage";
  useKeptPlace(`agent\n${space}\n${props.agent}\n${JSON.stringify(props.doc)}`, !!agent && (making || initial !== null));

  if (agent && props.doc.kind === "new") return <NewSkill {...props} name={agent.name} />;
  if (agent && props.doc.kind === "newPage") {
    const skill = agent.skills.find((s) => s.id === (props.doc as NewPageDoc).skill);
    if (skill) return <NewSkillPage {...props} skill={skill.id} skillTitle={skill.title} />;
  }
  if (!agent || initial === null || props.doc.kind === "new" || props.doc.kind === "newPage")
    return (
      <div className="page">
        <Waiting />
      </div>
    );
  return <LoadedDoc {...props} doc={props.doc} details={agent} initial={initial} />;
}

function LoadedDoc({
  agent,
  doc,
  details,
  initial,
  diskVersion,
  onBack,
  onChanged,
  onOpen,
  onOpenLink,
  onError,
  linkable,
}: AgentDocViewProps & { doc: SkillDoc | PageDoc; details: AgentDetails; initial: string }) {
  const agents = useSpace().agents;
  const skill = details.skills.find((s) => s.id === (doc.kind === "skill" ? doc.id : doc.skill));
  const [gone, setGone] = useState(false);
  // A link to a page beside the skill opens it here; any other goes on.
  const openLink = (href: string) => {
    const page = pageBeside(href, doc, details);
    if (page) onOpen(page);
    else onOpenLink(href);
  };
  const editor = (
    <AgentTextEditor
      agent={agent}
      doc={doc}
      initial={initial}
      latest={textOf(details, doc)}
      onChanged={onChanged}
      onGone={() => setGone(true)}
      onOpenLink={openLink}
      onError={onError}
      linkable={linkable}
    />
  );

  if (doc.kind === "page") {
    const page = skill?.pages.find((p) => p.path === doc.path);
    return (
      <article className="page agent-doc">
        <button className="link agent-doc-back" onClick={() => onOpen({ kind: "skill", id: doc.skill })}>
          <ChevronLeft size={14} aria-hidden /> {skill?.title ?? details.name}
        </button>
        {gone && <div className="banner banner-warn">This page was removed meanwhile. Your latest edits weren't saved.</div>}
        <header className="page-header">
          <h1 className="page-title">{page?.title ?? doc.path}</h1>
        </header>
        <p className="agent-page-about">
          A page beside “{skill?.title}”, for what its steps point to. {details.name} reads it when they need it.
        </p>
        {editor}
      </article>
    );
  }

  const retitle = async (title: string) => {
    try {
      await agents.setSkillTitle(agent, doc.id, title);
      onChanged();
    } catch (e) {
      onError(failed("rename the skill", e));
    }
  };

  return (
    <article className="page agent-doc">
      <button className="link agent-doc-back" onClick={onBack}>
        <ChevronLeft size={14} aria-hidden /> {details.name}
      </button>
      {gone && <div className="banner banner-warn">This skill was removed meanwhile. Your latest edits weren't saved.</div>}
      <header className="page-header">
        <TextField className="page-title" label="Title" value={skill?.title ?? ""} onSave={(t) => void retitle(t)} />
      </header>
      <p className="agent-page-about" title="Written by the AI from the instructions">
        {skill?.description || "What it does is written by the AI once you leave it."}
      </p>
      {editor}
      {skill && skill.files.length > 0 && (
        <section className="agent-skill-files">
          <h2>Files it uses</h2>
          {skill.files.map((file) => (
            <SkillFile key={file.path} path={file.path} text={file.text} />
          ))}
        </section>
      )}
      <Backlinks to={{ agent, skill: doc.id }} diskVersion={diskVersion} linkable={linkable} onOpenLink={onOpenLink} />
    </article>
  );
}

/**
 * A skill's instructions or the agent's notes in the page editor: saved as
 * it's typed, and merged with a newer version on disk (`latest`).
 */
export function AgentTextEditor({
  agent,
  doc,
  initial,
  latest,
  onChanged,
  onGone,
  onOpenLink,
  onError,
  linkable,
}: {
  agent: string;
  doc: TextDoc;
  /** The text as first read: the editor loads it once. */
  initial: string;
  /** The text on disk now. */
  latest: string | null;
  /** Saved (or summarized), once it's left. */
  onChanged: () => void;
  /** The skill or agent was removed meanwhile: the latest edits weren't saved. */
  onGone: () => void;
  onOpenLink: (href: string) => void;
} & Pick<AgentDocViewProps, "onError" | "linkable">) {
  const api = useSpace();
  const agents = api.agents;
  // Whether anything was written: a skill left changed gets its lines written again.
  const changed = useRef(false);
  const writer = useMemo<Writer>(() => ({ rewrite: api.ai.write, stop: () => void aiApi.stop() }), [api]);
  const findEmoji = useFindEmoji();
  const pageLinks = usePageLinks(placeOf(agent, doc), linkable, onError);
  const linkPreview = useLinkPreview(linkable);

  const [saver] = useState(
    () =>
      new PageSaver({
        base: initial,
        write: async (base, body) => {
          const result =
            doc.kind === "skill"
              ? await agents.writeSkill(agent, doc.id, base, body)
              : doc.kind === "page"
                ? await agents.writeSkillPage(agent, doc.skill, doc.path, base, body)
                : await agents.writeNotes(agent, base, body);
          if (result.status !== "gone") changed.current = true;
          return result;
        },
        log: (message) => log("debug", "save", `Agent ${agent}, ${doc.kind}: ${message}`),
        onEvent: (event) => {
          if (event.kind === "gone") onGone();
        },
      }),
  );

  // A newer version on disk: shown, or merged with what's being typed.
  useEffect(() => {
    if (latest !== null) void saver.refresh({ body: latest, conflicts: [] });
  }, [latest, saver]);

  // Leaving: save, then have the AI write the skill's line and the agent's again.
  useEffect(
    () => () => {
      void saver.flush().then(() => {
        if (!changed.current) return;
        onChanged();
        if (doc.kind === "skill") {
          agents.summarize(agent, doc.id).then(onChanged, (e) => log("warn", "ai", `No new lines for skill ${doc.id}: ${errorText(e)}`));
        }
      });
    },
    [saver],
  );

  return (
    <PageEditorView
      markdown={initial}
      onReady={(editor: PageEditor) => saver.attach(editor)}
      onChange={() => saver.changed()}
      onOpenLink={onOpenLink}
      writer={writer}
      findEmoji={findEmoji}
      pageLinks={pageLinks}
      renderLinkPreview={linkPreview}
      renderIconPicker={renderCalloutIconPicker}
      iconPicture={iconPicture}
    />
  );
}

/** A skill still to be made: its title first, then it opens to be written. */
function NewSkill({ agent, name, onBack, onChanged, onOpen, onError }: AgentDocViewProps & { name: string }) {
  const agents = useSpace().agents;
  const make = async (title: string) => {
    try {
      const id = await agents.newSkill(agent, title);
      onChanged();
      onOpen({ kind: "skill", id });
    } catch (e) {
      onError(failed("make the skill", e));
    }
  };
  return (
    <article className="page agent-doc">
      <button className="link agent-doc-back" onClick={onBack}>
        <ChevronLeft size={14} aria-hidden /> {name}
      </button>
      <header className="page-header">
        <TextField className="page-title" label="Title" value="" autoFocus onSave={(t) => void make(t)} />
      </header>
      <p className="agent-page-about">
        A job {name} does, such as “Check the hook”. Give it a title, then write the steps it follows.
      </p>
    </article>
  );
}

/** A page beside a skill, still to be made: its title first, which names its file, then it opens to be written. */
function NewSkillPage({
  agent,
  skill,
  skillTitle,
  onChanged,
  onOpen,
  onError,
}: AgentDocViewProps & { skill: string; skillTitle: string }) {
  const agents = useSpace().agents;
  const make = async (title: string) => {
    try {
      const path = await agents.newSkillPage(agent, skill, title);
      onChanged();
      onOpen({ kind: "page", skill, path });
    } catch (e) {
      onError(failed("make the page", e));
    }
  };
  return (
    <article className="page agent-doc">
      <button className="link agent-doc-back" onClick={() => onOpen({ kind: "skill", id: skill })}>
        <ChevronLeft size={14} aria-hidden /> {skillTitle}
      </button>
      <header className="page-header">
        <TextField className="page-title" label="Title" value="" autoFocus onSave={(t) => void make(t)} />
      </header>
      <p className="agent-page-about">
        More for “{skillTitle}” to follow when its steps need it, such as a checklist, examples or a template. Give
        it a title, then write it. Link to it from the skill's steps to say when it's needed.
      </p>
    </article>
  );
}

/** A file beside a skill's instructions: Markdown shown as it reads, other text as it is. */
function SkillFile({ path, text }: { path: string; text: string | null }) {
  const [open, setOpen] = useState(false);
  const markdown = /\.(md|markdown)$/i.test(path);
  const html = useMemo(() => (open && markdown && text ? answerHtml(text) : ""), [open, markdown, text]);
  return (
    <div className="agent-skill-file">
      <button
        className="agent-skill-file-toggle"
        aria-expanded={text === null ? undefined : open}
        disabled={text === null}
        title={text === null ? "Not text, or too long to show here" : undefined}
        onClick={() => setOpen(!open)}
      >
        <FileText size={14} aria-hidden />
        <span>{path}</span>
      </button>
      {open &&
        text !== null &&
        (markdown ? (
          <div className="chat-answer agent-skill-file-text" dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <pre className="agent-skill-file-text">{text}</pre>
        ))}
    </div>
  );
}
