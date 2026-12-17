import { type ReactNode, useCallback, useEffect, useState } from "react";
import { ArrowLeft, ChevronRight, FolderSearch, FolderSync, GitBranch, LogIn, Plus, Server, X } from "lucide-react";
import {
  type CloudFolder,
  type CloudFolders,
  type FolderPlace,
  type FoundWorkspace,
  type WorkspaceEntry,
  type WorkspaceInfo,
  api,
  workspaceApi,
  errorText,
} from "./api.ts";
import { ask } from "./Dialogs.tsx";
import { SawSpinner, Wordmark } from "./Graphics.tsx";
import { pickFolder } from "./menu.ts";
import { folderOfRemote, isFolderRemote, isGitHubRemote } from "./remotes.ts";
import { locateFolder, openFolder } from "./trust.ts";
import { useLongWait } from "./Waiting.tsx";
import { type Intent, type Run, type StepProps, cloudNames, joinableInCloud, otherWorkspaces } from "./welcome.ts";
import { GitHubPanel, UrlForm } from "./WelcomeRepository.tsx";

type Step = { k: "start" } | { k: "new" } | { k: "join" } | { k: "change" };

/** The kinds of place a workspace is kept in. */
type Kind = "folder" | "github" | "git";

/**
 * "Add a workspace": shown when no workspace is open, over the open one for
 * "Add workspace…" (with `onCancel`), and with `change` to choose where the
 * open workspace is kept.
 *
 * A workspace is kept in one of these kinds of place:
 * - **A folder.** "On this device" by default. A folder the user picks
 *   gets a `<name>.docsync` folder that this device syncs through; in
 *   Dropbox, OneDrive or iCloud Drive that puts it on every device. By
 *   default there's no such folder at all, just this device's copy, which
 *   users don't need to know.
 * - **A repository on GitHub.**
 * - **A repository on another Git server,** by its URL.
 *
 * The pages themselves always live in the app's data folder, with their
 * whole history.
 */
export function Welcome({
  onOpened,
  onCancel,
  change,
}: {
  onOpened: (w: WorkspaceInfo) => void;
  onCancel?: () => void;
  /** The open workspace, to change where it's kept. */
  change?: WorkspaceInfo;
}) {
  const [path, setPath] = useState<Step[]>(() => [change ? { k: "change" } : { k: "start" }]);
  const step = path[path.length - 1]!;
  const go = (next: Step) => {
    setError(null);
    setPath((p) => [...p, next]);
  };
  const back = () => {
    setError(null);
    setPath((p) => (p.length > 1 ? p.slice(0, -1) : p));
  };

  const [name, setName] = useState(change?.name ?? "My Notes");
  // What it's doing, said only once that takes a while: a new workspace is made in a moment.
  const [doing, setDoing] = useState<string | null>(null);
  const busy = doing !== null;
  const longWait = useLongWait(busy);
  const [error, setError] = useState<string | null>(null);
  const [known, setKnown] = useState<WorkspaceEntry[]>([]);
  const [cloud, setCloud] = useState<CloudFolders | null>(null);

  const loadKnown = useCallback(
    () =>
      api
        .listWorkspaces()
        .then(setKnown)
        .catch(() => setKnown([])),
    [],
  );
  useEffect(() => void loadKnown(), [loadKnown]);
  useEffect(() => {
    void api.cloudFolders().then(setCloud, () => setCloud({ folders: [], workspaces: [] }));
  }, []);

  useEffect(() => {
    if (!onCancel) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const run: Run = async (task, doing) => {
    setDoing(doing);
    setError(null);
    try {
      const workspace = await task();
      if (workspace) onOpened(workspace);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setDoing(null);
    }
  };

  const display = name.trim() || "My Notes";
  const folders = cloud?.folders ?? [];
  const ctx: StepProps = { name: display, known, cloud, folders, busy, run, setError, change: change ?? null };

  let body: ReactNode;
  switch (step.k) {
    case "start":
      body = (
        <StartStep
          title={onCancel ? "Add a workspace" : "Welcome to Sawmill"}
          // Adding is only about adding: the sidebar lists the others.
          showKnown={!onCancel}
          known={known}
          busy={busy}
          run={run}
          loadKnown={loadKnown}
          onNew={() => go({ k: "new" })}
          onJoin={() => go({ k: "join" })}
        />
      );
      break;
    case "new":
      body = <NewStep {...ctx} rawName={name} setName={setName} />;
      break;
    case "join":
      body = <JoinStep {...ctx} />;
      break;
    case "change":
      body = change && <ChangeStep {...ctx} workspace={change} />;
      break;
  }

  return (
    <div className={"welcome-screen" + (onCancel ? " over-workspace" : "")}>
      <div className="welcome">
        {/* No title bar here: the top of the window still moves it. */}
        <div className="window-drag" data-window-drag />
        <div className="wizard-nav">
          {path.length > 1 ? (
            <button type="button" className="link wizard-back" onClick={back} disabled={busy}>
              <ArrowLeft size={14} /> Back
            </button>
          ) : (
            <span />
          )}
          {onCancel ? (
            <button className="icon-button" aria-label="Close" title="Close (Esc)" onClick={onCancel}>
              <X size={16} />
            </button>
          ) : (
            <span />
          )}
        </div>
        {body}
        {longWait && (
          <p className="muted">
            <SawSpinner /> {doing}
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}


function Choices({ children }: { children: ReactNode }) {
  return <div className="choices">{children}</div>;
}

function Choice({
  icon,
  tint = "accent",
  title,
  text,
  disabled,
  onClick,
}: {
  icon: ReactNode;
  /** The colour of the icon's badge. */
  tint?: "accent" | "warm";
  title: string;
  text: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="choice" disabled={disabled} onClick={onClick}>
      <span className={`choice-icon tint-${tint}`} aria-hidden>
        {icon}
      </span>
      <span className="choice-text">
        <span className="choice-title">{title}</span>
        <span className="muted small">{text}</span>
      </span>
      <ChevronRight size={16} className="muted" aria-hidden />
    </button>
  );
}

/** The first screen: new or join, and on the welcome screen the workspaces this device knows. */
function StartStep({
  title,
  showKnown,
  known,
  busy,
  run,
  loadKnown,
  onNew,
  onJoin,
}: {
  title: string;
  /** List the workspaces this device knows, to open one. */
  showKnown: boolean;
  known: WorkspaceEntry[];
  busy: boolean;
  run: Run;
  loadKnown: () => void;
  onNew: () => void;
  onJoin: () => void;
}) {
  const recent = showKnown ? otherWorkspaces(known) : [];
  return (
    <>
      {showKnown && <Wordmark />}
      <h1>{title}</h1>
      <p className="muted">Your pages are Markdown files in a workspace, with their whole history.</p>
      <Choices>
        <Choice
          icon={<Plus size={18} />}
          title="Start a new workspace"
          text="Name it, and choose where it's kept."
          onClick={onNew}
        />
        <Choice
          icon={<LogIn size={18} />}
          tint="warm"
          title="Join a workspace"
          text="One you already use on another device."
          onClick={onJoin}
        />
      </Choices>

      {recent.length > 0 && (
        <section className="card">
          <h2>Recent workspaces</h2>
          <ul className="recent">
            {recent.map((entry) => (
              <li key={entry.path} className={"recent-row" + (entry.missing ? " missing" : "")}>
                <button
                  className="recent-open"
                  disabled={busy}
                  title={entry.missing ? `Not found at ${entry.path}` : entry.path}
                  onClick={() =>
                    void run(async () => {
                      if (!entry.missing) return api.openWorkspace(entry.path);
                      const path = await pickFolder(`Where is “${entry.name}” now?`);
                      return path ? locateFolder(entry.path, path) : null;
                    }, `Opening “${entry.name}”…`)
                  }
                >
                  <span className="recent-name">{entry.name}</span>
                  <span className="recent-path muted small">
                    {entry.missing ? "Not found: click to locate it" : entry.path}
                  </span>
                </button>
                {entry.missing && (
                  <>
                    <FolderSearch size={14} className="muted" aria-hidden />
                    <button
                      className="icon-button"
                      title="Remove from this list (doesn't delete anything)"
                      aria-label={`Remove “${entry.name}” from the list`}
                      onClick={() => void api.forgetWorkspace(entry.path).then(loadKnown)}
                    >
                      <X size={14} />
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="muted small wizard-foot">
        Have a workspace folder already?{" "}
        <button
          type="button"
          className="link"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const path = await pickFolder("Open a workspace");
              return path ? openFolder(path) : null;
            }, "Opening it…")
          }
        >
          Open it…
        </button>
      </p>
    </>
  );
}

/**
 * "Folder  On this device  Change…": where a workspace is kept, as a
 * folder. `folder` null is this device only.
 */
function KeptIn({
  name,
  folder,
  setFolder,
  folders,
  busy,
  setError,
}: {
  name: string;
  folder: string | null;
  setFolder: (folder: string | null) => void;
  folders: CloudFolder[];
  busy: boolean;
  setError: (e: string | null) => void;
}) {
  const [place, setPlace] = useState<FolderPlace | null>(null);
  useEffect(() => {
    setPlace(null);
    if (!folder) return;
    void api.folderPlace(folder).then(setPlace, (e) => setError(errorText(e)));
  }, [folder, setError]);

  const choose = async (start?: string) => {
    const picked = await pickFolder(`Where should “${name}” be kept?`, start);
    if (picked) {
      setError(null);
      setFolder(picked);
    }
  };

  return (
    <div className="fields">
      <span className="muted">Folder</span>
      <div className="kept-in-row">
        <span className="kept-in-place" title={folder ?? undefined}>
          {folder ? (place?.label ?? "…") : "On this device"}
        </span>
        <button type="button" className="button" disabled={busy} onClick={() => void choose()}>
          Change…
        </button>
      </div>
      {folder ? (
        <p className="field-note muted small">
          Sawmill adds a “{name}.docsync” folder there.{" "}
          {place && !place.cloud && "That only reaches devices that can open this folder too, like a network drive. "}
          <button type="button" className="link" disabled={busy} onClick={() => setFolder(null)}>
            Keep it on this device instead
          </button>
        </p>
      ) : (
        <p className="field-note tip small">
          Tip: to have it on all your devices, choose a folder in{" "}
          {folders.length > 0
            ? folders.map((f, i) => (
                <span key={f.path}>
                  {i > 0 && (i === folders.length - 1 ? " or " : ", ")}
                  <button type="button" className="link" disabled={busy} onClick={() => void choose(f.path)}>
                    {f.name}
                  </button>
                </span>
              ))
            : "Dropbox, OneDrive or iCloud Drive"}
          .
        </p>
      )}
    </div>
  );
}

/**
 * Where a workspace is kept, as one form: the rows in `children` (a new
 * workspace's name), a switch between the kinds of place, then what to
 * fill in for the chosen one.
 */
function Places({
  kind,
  setKind,
  intent,
  folderText,
  folder,
  github,
  git,
  children,
}: {
  kind: Kind;
  setKind: (kind: Kind) => void;
  intent: Intent;
  folderText: string;
  folder: ReactNode;
  github: ReactNode;
  git: ReactNode;
  children?: ReactNode;
}) {
  const join = intent === "join";
  const places: { k: Kind; icon: ReactNode; label: string; text: string; body: ReactNode }[] = [
    { k: "folder", icon: <FolderSync size={14} />, label: "Folder", text: folderText, body: folder },
    {
      k: "github",
      icon: <GitBranch size={14} />,
      label: "GitHub",
      text: join ? "A workspace in a repository on GitHub." : "A private repository on your account or in an organization.",
      body: github,
    },
    {
      k: "git",
      icon: <Server size={14} />,
      label: "Other Git server",
      text: join
        ? "By its repository's URL, on GitLab or any other Git server."
        : "An empty repository on GitLab or any other Git server.",
      body: git,
    },
  ];
  const chosen = places.find((p) => p.k === kind)!;
  return (
    <div className="place-form">
      <div className="fields">
        {children}
        <span className="muted">Where</span>
        <div className="segmented words places" role="radiogroup" aria-label="Where it's kept">
          {places.map((p) => (
            <button
              key={p.k}
              type="button"
              role="radio"
              aria-checked={kind === p.k}
              className={"segment" + (kind === p.k ? " selected" : "")}
              onClick={() => setKind(p.k)}
            >
              {p.icon}
              {p.label}
            </button>
          ))}
        </div>
        <p className="muted small field-note">{chosen.text}</p>
      </div>
      {chosen.body}
    </div>
  );
}

/** A new workspace: its name and where it's kept, on one screen. */
function NewStep(props: StepProps & { rawName: string; setName: (name: string) => void }) {
  const { name, rawName, setName, folders, busy, run, setError } = props;
  const [kind, setKind] = useState<Kind>("folder");
  const [folder, setFolder] = useState<string | null>(null);
  return (
    <>
      <h1>Start a new workspace</h1>
      <Places
        kind={kind}
        setKind={setKind}
        intent="new"
        folderText="On this device, or in a folder you choose."
        folder={
          <form
            className="kept-in-form"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => (folder ? api.createFolderWorkspace(name, folder) : api.createWorkspace(name)), `Making “${name}”…`);
            }}
          >
            <KeptIn name={name} folder={folder} setFolder={setFolder} folders={folders} busy={busy} setError={setError} />
            <div className="row end">
              <button className="button primary" disabled={busy || !rawName.trim()}>
                Create
              </button>
            </div>
          </form>
        }
        github={<GitHubPanel {...props} intent="new" />}
        git={<UrlForm {...props} intent="new" />}
      >
        <label className="muted" htmlFor="workspace-name">
          Name
        </label>
        <input
          id="workspace-name"
          className="input"
          value={rawName}
          autoFocus
          onChange={(e) => setName(e.target.value)}
        />
      </Places>
    </>
  );
}

/** Joining a workspace from another device: from its folder or its repository. */
function JoinStep(props: StepProps) {
  const [kind, setKind] = useState<Kind>("folder");
  return (
    <>
      <h1>Join a workspace</h1>
      <p className="muted">
        One you already use on another device. Its pages are copied to this device, and it keeps syncing with the
        place it's kept.
      </p>
      <Places
        kind={kind}
        setKind={setKind}
        intent="join"
        folderText={`Its “.docsync” folder, for example in ${cloudNames(props.folders.map((f) => f.name)) || "Dropbox, OneDrive or iCloud Drive"}.`}
        folder={<JoinFolder {...props} />}
        github={<GitHubPanel {...props} intent="join" />}
        git={<UrlForm {...props} intent="join" />}
      />
    </>
  );
}

/** Changing where the open workspace is kept. */
function ChangeStep(props: StepProps & { workspace: WorkspaceInfo }) {
  const { name, folders, busy, run, setError, workspace } = props;
  const current = isFolderRemote(workspace.remote) ? folderOfRemote(workspace.remote!) : null;
  const [kind, setKind] = useState<Kind>(
    !workspace.remote || current ? "folder" : isGitHubRemote(workspace.remote) ? "github" : "git",
  );
  const [folder, setFolder] = useState<string | null>(current);
  const unchanged = folder === current && (folder !== null || !workspace.remote);
  const save = () =>
    run(async () => {
      const at = workspaceApi(workspace.path);
      if (folder) return at.syncThroughFolder(folder);
      const sure = await ask(
        `Changes on this device won't reach your other devices anymore. What's in ${workspace.keptIn ?? "the old place"} stays there.`,
        { title: `Keep “${name}” only on this device?`, okLabel: "Keep it here only" },
      );
      return sure ? at.setRemote(null) : null;
    }, `Moving “${name}”…`);
  return (
    <>
      <h1>Where should “{name}” be kept?</h1>
      <p className="muted">
        {workspace.keptIn
          ? `It's kept in ${workspace.keptIn} now. The whole history goes along to the new place. Your other devices keep using ${workspace.keptIn} until you change it there too.`
          : "It's only on this device now. The whole history goes along to the new place."}
      </p>
      <Places
        kind={kind}
        setKind={setKind}
        intent="change"
        folderText="On this device, or in a folder you choose."
        folder={
          <>
            <KeptIn name={name} folder={folder} setFolder={setFolder} folders={folders} busy={busy} setError={setError} />
            <div className="row end">
              <button className="button primary" disabled={busy || unchanged} onClick={() => void save()}>
                Save
              </button>
            </div>
          </>
        }
        github={<GitHubPanel {...props} intent="change" />}
        git={<UrlForm {...props} intent="change" />}
      />
    </>
  );
}

/** Joining a workspace kept in a folder: its `.docsync` folder. */
function JoinFolder({ known, cloud, folders, busy, run, setError }: StepProps) {
  const [picked, setPicked] = useState<FoundWorkspace[] | null>(null);
  const choose = async (start?: string) => {
    const path = await pickFolder("Choose the workspace's “.docsync” folder", start);
    if (!path) return;
    setError(null);
    try {
      const found = await api.workspacesInFolder(path);
      if (found.length === 1) await run(() => api.joinWorkspace(found[0]!.path), `Joining “${found[0]!.name}”…`);
      // A workspace's own folder (copied here, or closed before) rather than
      // where it syncs: open it as it is, once they trust it.
      else if (found.length === 0 && (await api.workspaceAsksTrust(path))) await run(() => openFolder(path), "Opening it…");
      else if (found.length === 0) setError("There's no workspace there: look for a folder ending in “.docsync”.");
      else setPicked(found);
    } catch (e) {
      setError(errorText(e));
    }
  };
  const found = picked ?? joinableInCloud(cloud?.workspaces ?? [], known);
  return (
    <>
      {cloud === null ? (
        <p className="muted small">Looking in your cloud folders…</p>
      ) : (
        found.length > 0 && (
          <>
            <h3>{picked ? "Workspaces in that folder" : "Found in your cloud folders"}</h3>
            <ul className="recent">
              {found.map((w) => (
                <li key={w.path} className="recent-row">
                  <button
                    className="recent-open"
                    disabled={busy}
                    title={`Join ${w.path} on this device`}
                    onClick={() => void run(() => api.joinWorkspace(w.path), `Joining “${w.name}”…`)}
                  >
                    <span className="recent-name">{w.name}</span>
                    <span className="recent-path muted small">In {w.cloud}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )
      )}
      <div className="fields">
        <span className="muted">Folder</span>
        <div className="row">
          <button className="button" disabled={busy} onClick={() => void choose()}>
            Choose folder…
          </button>
        </div>
        {folders.length > 0 && (
          <p className="muted small field-note">
            Or look in{" "}
            {folders.map((f, i) => (
              <span key={f.path}>
                {i > 0 && (i === folders.length - 1 ? " or " : ", ")}
                <button type="button" className="link" disabled={busy} onClick={() => void choose(f.path)}>
                  {f.name}
                </button>
              </span>
            ))}
          </p>
        )}
      </div>
    </>
  );
}
