// An agent's page, opened from the sidebar or the chat's picker: who it
// is, with a button to talk to it, over two tabs. "Skills and notes" says
// how it works: what it can do (its skills, each with its schedule,
// AgentSkills.tsx) and what people told it about its work (its notes,
// edited right here as a page is). "Settings" has the rest: how long its
// finished work is kept, what it may use on this device besides the pages
// (DeviceSettings.tsx) and the credentials its scripts need
// (SecretSettings.tsx). Its name and icon are changed here by hand; the
// line on what it does is the AI's, never edited by hand
// (agents-design.md). In developer mode its files open beside it
// (FilesPane.tsx).
import { type KeyboardEvent, type Ref, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { ChevronDown, FolderTree, MessageSquare } from "lucide-react";
import type { PageEditor } from "@sawmill/editor";
import { type AgentDetails, type AgentSummary, type DeviceAccess, type PageSummary, type WorkspaceInfo, failed } from "./api.ts";
import type { Keep } from "./agentApi.ts";
import { AgentSkills } from "./AgentSkills.tsx";
import { Backlinks } from "./Backlinks.tsx";
import { log } from "./devlog.ts";
import { PageBody } from "./PageBody.tsx";
import type { Linkable } from "./pageLinks.tsx";
import type { PageMove } from "./pageMoves.ts";
import { PageSaver } from "./pageSaver.ts";
import { developerMode } from "./preferences.ts";
import { SecretSettings } from "./SecretSettings.tsx";
import { DeviceSettings } from "./DeviceSettings.tsx";
import { AgentIcon, IconControl } from "./IconPicker.tsx";
import { useKeptPlace } from "./pageScroll.ts";
import { useWorkspace } from "./workspace.ts";
import { Waiting } from "./Waiting.tsx";

/** The page's tabs, the first the one it opens on. */
const TABS = [
  ["work", "Skills and notes"],
  ["settings", "Settings"],
] as const;
type Tab = (typeof TABS)[number][0];

/** What the title bar's menu does to the open agent's page. */
export interface AgentPageHandle {
  /** Put the keyboard in its name, all of it selected. */
  rename(): void;
}

interface AgentPageProps {
  id: string;
  /** The workspace it lives in. */
  workspace: WorkspaceInfo;
  /** Goes up when files change on disk: the agent may have changed itself. */
  diskVersion: number;
  /** It as the workspace lists it, with its schedules; undefined until it's listed. */
  summary: AgentSummary | undefined;
  /** Its skills: open one's page, make one, start one, and put one where it was dragged. */
  skills: { open: (skill: string) => void; add: () => void; run: (skill: PageSummary) => void; move: (skill: string, move: PageMove) => void };
  /** Start a new chat with it. */
  onChat: () => void;
  /** In developer mode: its files in the side pane, open or not; toggles them. */
  files: { open: boolean; toggle: () => void };
  /** Its name or icon changed here: the sidebar shows them too. */
  onChanged: () => void;
  onOpenLink: (href: string) => void;
  onError: (message: string) => void;
  /** What "[[" in the notes links to. */
  linkable: Linkable;
}

export function AgentPage({ id, workspace, diskVersion, summary, skills, onChat, files, onChanged, onOpenLink, onError, linkable, ref }: AgentPageProps & { ref?: Ref<AgentPageHandle> }) {
  const nameField = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({
    rename: () => {
      nameField.current?.focus();
      nameField.current?.select();
    },
  }));
  const agents = useWorkspace().agents;
  const [agent, setAgent] = useState<AgentDetails | null>(null);
  useEffect(() => {
    agents.read(id).then(setAgent, (e) => onError(failed("read the agent", e)));
  }, [agents, id, diskVersion, onError]);
  // The notes as first read: the editor loads them once, and takes later versions as they come.
  const [initialNotes, setInitialNotes] = useState<string | null>(null);
  useEffect(() => {
    if (agent && initialNotes === null) setInitialNotes(agent.notes);
  }, [agent]);
  const [gone, setGone] = useState(false);
  // Stable, as the settings read again when they change.
  const loadDevice = useCallback(() => agents.device(id), [agents, id]);
  const saveDevice = useCallback((access: DeviceAccess) => agents.setDevice(id, access), [agents, id]);
  const developer = developerMode.use() === "on";
  // The tab shown, of the agent it was chosen for: another agent's page opens on the first.
  const [chosen, setChosen] = useState<{ agent: string; tab: Tab }>({ agent: id, tab: "work" });
  const tab = chosen.agent === id ? chosen.tab : "work";
  const loaded = !!agent && agent.id === id && initialNotes !== null;
  useKeptPlace(`agent\n${workspace.path}\n${id}`, loaded);

  if (!loaded)
    return (
      <div className="page">
        <Waiting />
      </div>
    );

  const change = async (field: "name" | "icon" | "keep", value: string | null) => {
    const before = agent;
    setAgent({ ...agent, [field]: value });
    try {
      await agents.set(id, field, value);
      onChanged();
    } catch (e) {
      setAgent(before);
      onError(failed(field === "name" ? "rename the agent" : field === "icon" ? "change the agent's picture" : "change how long the agent keeps things", e));
    }
  };

  return (
    <article className="page agent-page">
      <IconControl
        hasIcon={!!agent.icon}
        picture={<AgentIcon icon={agent.icon} agent={id} workspace={workspace.path} size={56} />}
        onChange={(icon) => change("icon", icon)}
        onSaveImage={(file) => agents.addAsset(id, file)}
      />
      <header className="page-header">
        <TextField inputRef={nameField} className="page-title" label="Name" value={agent.name} onSave={(name) => void change("name", name)} />
      </header>
      {agent.description && <p className="agent-page-about">{agent.description}</p>}
      <div className="row agent-page-actions">
        <button className="button primary" onClick={onChat}>
          <MessageSquare size={15} aria-hidden /> Chat with {agent.name}
        </button>
        {developer && (
          <button className="button" aria-pressed={files.open} onClick={files.toggle}>
            <FolderTree size={15} aria-hidden /> {files.open ? "Hide files" : "Files"}
          </button>
        )}
      </div>

      <div className="agent-tabs" role="tablist" aria-label={agent.name}>
        {TABS.map(([name, label]) => (
          <button
            key={name}
            id={`agent-tab-${name}`}
            role="tab"
            aria-selected={tab === name}
            aria-controls={`agent-panel-${name}`}
            tabIndex={tab === name ? 0 : -1}
            className={"view-tab" + (tab === name ? " selected" : "")}
            onClick={() => setChosen({ agent: id, tab: name })}
            onKeyDown={(e) => {
              // The arrows go to the other tab, as in any row of tabs.
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              const other = TABS[(TABS.findIndex(([t]) => t === name) + 1) % TABS.length][0];
              setChosen({ agent: id, tab: other });
              document.getElementById(`agent-tab-${other}`)?.focus();
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Both stay: the notes keep what's typed, and the settings what they read, while the other shows. */}
      <div className="agent-tab-panel" id="agent-panel-work" role="tabpanel" aria-labelledby="agent-tab-work" hidden={tab !== "work"}>
        {summary && (
          <AgentSkills
            workspace={workspace}
            agent={summary}
            pages={linkable.pages}
            onOpen={skills.open}
            onNew={skills.add}
            onRun={skills.run}
            onMove={skills.move}
            onChanged={onChanged}
            onError={onError}
          />
        )}

        <h2>Notes</h2>
        <p className="agent-page-about">What {agent.name} reads before everything it does: how you like things done.</p>
        {gone && <div className="banner banner-warn">This agent was removed meanwhile. Your latest edits weren't saved.</div>}
        <NotesEditor
          agent={id}
          initial={initialNotes}
          latest={agent.notes}
          onChanged={onChanged}
          onGone={() => setGone(true)}
          onOpenLink={onOpenLink}
          onError={onError}
          linkable={linkable}
        />
        <Backlinks to={{ agent: id }} diskVersion={diskVersion} linkable={linkable} onOpenLink={onOpenLink} />
      </div>

      <div className="agent-tab-panel" id="agent-panel-settings" role="tabpanel" aria-labelledby="agent-tab-settings" hidden={tab !== "settings"}>
        <h2>Finished work</h2>
        <p className="agent-page-about">Its runs, closed Inbox items, finished rows of its tables and the tasks its schedules made are cleared after this time.</p>
        <label className="agent-page-keep">
          <span className="muted">Keep finished work</span>
          <span className="select-picker">
            <select className="input" value={agent.keep} onChange={(e) => void change("keep", e.target.value)}>
              {KEEP.map(([keep, label]) => (
                <option key={keep} value={keep}>
                  {label}
                </option>
              ))}
            </select>
            <ChevronDown size={14} aria-hidden />
          </span>
        </label>

        <h2>On this device</h2>
        <p className="agent-page-about">What {agent.name} may use here besides the pages. Each device has its own.</p>
        <DeviceSettings name={agent.name} load={loadDevice} save={saveDevice} onError={onError} />

        <h2>Secrets</h2>
        <p className="agent-page-about">The keys and passwords {agent.name}'s scripts need. Each stays in this device's keychain: it isn't shown again, and every device has its own.</p>
        <SecretSettings agent={id} name={agent.name} diskVersion={diskVersion} onError={onError} />
      </div>
    </article>
  );
}

/** The choices for how long an agent keeps what it finished, as the agent's Keep field has them. */
const KEEP: [Keep, string][] = [
  ["7d", "For 7 days"],
  ["30d", "For 30 days"],
  ["90d", "For 90 days"],
  ["1y", "For a year"],
  ["always", "Always"],
];

/**
 * The agent's notes, edited as a page is (PageBody.tsx): saved as they're
 * typed, and merged with a newer version on disk (`latest`).
 */
function NotesEditor({
  agent,
  initial,
  latest,
  onChanged,
  onGone,
  onOpenLink,
  onError,
  linkable,
}: {
  agent: string;
  /** The notes as first read: the editor loads them once. */
  initial: string;
  /** The notes on disk now. */
  latest: string | null;
  /** Saved, once they're left. */
  onChanged: () => void;
  /** The agent was removed meanwhile: the latest edits weren't saved. */
  onGone: () => void;
  onOpenLink: (href: string) => void;
  onError: (message: string) => void;
  linkable: Linkable;
}) {
  const agents = useWorkspace().agents;
  const changed = useRef(false);
  const [saver] = useState(
    () =>
      new PageSaver({
        base: initial,
        write: async (base, body) => {
          const result = await agents.writeNotes(agent, base, body);
          if (result.status !== "gone") changed.current = true;
          return result;
        },
        log: (message) => log("debug", "save", `Agent ${agent}, notes: ${message}`),
        onEvent: (event) => {
          if (event.kind === "gone") onGone();
        },
      }),
  );
  // A newer version on disk: shown, or merged with what's being typed.
  useEffect(() => {
    if (latest !== null) void saver.refresh({ body: latest, conflicts: [] });
  }, [latest, saver]);
  // Leaving: save, and the sidebar reads the agent again.
  useEffect(() => () => void saver.flush().then(() => changed.current && onChanged()), [saver]);
  return (
    <PageBody
      place={{ agent }}
      linkable={linkable}
      onError={onError}
      markdown={initial}
      onReady={(editor: PageEditor) => saver.attach(editor)}
      onChange={() => saver.changed()}
      onOpenLink={onOpenLink}
    />
  );
}

/**
 * A name edited in place, as a page's title is: saved when it loses focus or
 * with Enter, and put back with Escape or when emptied.
 */
function TextField({
  inputRef,
  className,
  label,
  value,
  onSave,
}: {
  inputRef?: Ref<HTMLInputElement>;
  className: string;
  label: string;
  value: string;
  onSave: (value: string) => void;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const save = () => {
    const next = text.trim();
    if (!next) setText(value);
    else if (next !== value) onSave(next);
  };
  return (
    <input
      ref={inputRef}
      className={className}
      aria-label={label}
      placeholder={label}
      value={text}
      spellCheck={false}
      onChange={(e) => setText(e.target.value)}
      onBlur={save}
      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
        if (e.nativeEvent.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
        e.preventDefault();
        if (e.key === "Escape") setText(value);
        // Saves as it loses focus; after the render, so after Escape there's nothing to save.
        const field = e.currentTarget;
        setTimeout(() => field.blur());
      }}
    />
  );
}
