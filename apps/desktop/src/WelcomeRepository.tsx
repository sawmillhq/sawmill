// The welcome screen's places in a repository: on GitHub, or at any Git URL.

import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { type GitHubAccess, type GitHubUser, type RemoteWorkspace, api, workspaceApi, errorText } from "./api.ts";
import { message } from "./Dialogs.tsx";
import { GitHubSignIn, useGitHubAccount } from "./GitHubSignIn.tsx";
import { type Intent, type StepProps, joinable, repoName, workspacesOn } from "./welcome.ts";

/**
 * GitHub: sign in, install the app if needed, then create a private repo
 * on the user's account or in an organization (new, change), or pick a
 * workspace that's there (join).
 */
export function GitHubPanel({ name, known, busy, run, intent, change }: StepProps & { intent: Intent }) {
  const [user, setUser] = useGitHubAccount();
  const [signingIn, setSigningIn] = useState(false);
  const [remote, setRemote] = useState<RemoteWorkspace[] | null>(null);
  const [access, setAccess] = useState<GitHubAccess | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /**
   * The account chosen: an organization's login, or null for the user's
   * own. Undefined until they choose; then a default is picked.
   */
  const [owner, setOwner] = useState<string | null | undefined>(undefined);
  /** The repository's name as typed; null follows the workspace's name. */
  const [repo, setRepo] = useState<string | null>(null);
  const repoTyped = repo ?? repoName(name);

  useEffect(() => {
    setRemote(null);
    setAccess(null);
    setProblem(null);
    if (!user) return;
    const load = () => {
      void api.githubAccess().then(setAccess, () => setAccess(null));
      if (intent === "join")
        void api.githubWorkspaces().then(setRemote, (e) => {
          setRemote([]);
          setProblem(errorText(e));
        });
    };
    load();
    // Back from installing the app or changing its repositories on GitHub.
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [user, intent]);

  if (user === undefined) return <p className="muted">Checking your GitHub account…</p>;

  if (!user) {
    return (
      <>
        <p className="muted">
          {intent === "join"
            ? "Sign in to see your workspaces on GitHub."
            : "Sign in first. Sawmill only gets the repositories you choose."}
        </p>
        <div className="row end">
          <button className="button primary" disabled={busy} onClick={() => setSigningIn(true)}>
            Continue with GitHub
          </button>
        </div>
        {signingIn && (
          <GitHubSignIn
            onDone={(u: GitHubUser) => {
              setSigningIn(false);
              setUser(u);
            }}
            onClose={() => {
              setSigningIn(false);
              // Cancelling while installing still leaves them signed in.
              void api.githubAccount().then(setUser, () => undefined);
            }}
          />
        )}
      </>
    );
  }

  // A row of `.fields`.
  const account = (
    <>
      <span className="muted">Account</span>
      <div className="github-account">
        <img className="avatar" src={user.avatarUrl} alt="" width={20} height={20} />
        <span className="github-name">
          {user.name?.trim() || user.login} <span className="muted">@{user.login}</span>
        </span>
        <button type="button" className="link" onClick={() => void api.githubSignOut().then(() => setUser(null))}>
          Sign out
        </button>
      </div>
    </>
  );

  if (access && !access.installed && access.organizations.length === 0) {
    return (
      <>
        <div className="fields">{account}</div>
        <p className="muted">
          Next, install Sawmill on your GitHub account or on an organization you own, and choose which repositories it
          may use. Come back here when you're done.
        </p>
        <div className="row end">
          <button className="button primary" onClick={() => void openUrl(access.manageUrl)}>
            Install on GitHub…
          </button>
        </div>
      </>
    );
  }

  // Only places the app is installed on; the user's own account first.
  const orgLogins = (access?.organizations ?? []).map((o) => o.login);
  const owners = [...(access?.installed ? [null] : []), ...orgLogins];
  const toJoin = intent === "join" && remote ? joinable(remote, known) : null;
  // Joining starts on the first place with something to join.
  const firstChoice = toJoin
    ? (owners.find((o) => workspacesOn(toJoin, o, orgLogins).length > 0) ?? owners[0])
    : owners[0];
  const chosen = owner !== undefined && owners.includes(owner) ? owner : (firstChoice ?? null);
  const ownerField = access && (
    <>
      <span className="muted field-top">Owner</span>
      <OwnerChoice user={user} access={access} owner={chosen} setOwner={setOwner} />
    </>
  );

  if (intent === "join") {
    // Before Sawmill knows where it's installed, everything it found.
    const shown = toJoin && (access ? workspacesOn(toJoin, chosen, orgLogins) : toJoin);
    const org = access?.organizations.find((o) => o.login === chosen);
    const place = org ?? (access && { allRepositories: access.allRepositories, manageUrl: access.manageUrl });
    return (
      <>
        <div className="fields">
          {account}
          {ownerField}
        </div>
        {shown === null ? (
          <p className="muted">Looking for your workspaces on GitHub…</p>
        ) : shown.length === 0 ? (
          <p className="muted">
            No workspaces {org ? `in ${org.login}` : access ? "on your account" : "on GitHub"} that aren't on this
            device already.
          </p>
        ) : (
          <ul className="recent">
            {shown.map((w) => (
              <li key={w.fullName} className="recent-row">
                <button
                  className="recent-open"
                  disabled={busy}
                  title={`Join ${w.fullName} on this device`}
                  onClick={() => void run(() => api.joinWorkspace(w.cloneUrl), `Downloading “${w.name}” from GitHub…`)}
                >
                  <span className="recent-name">{w.name}</span>
                  <span className="recent-path muted small">{w.fullName}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {place && !place.allRepositories && (
          <p className="muted small">
            Don't see a workspace? Sawmill only sees the repositories{" "}
            {org ? `chosen in ${org.login}` : "you chose"}.{" "}
            <button type="button" className="link" onClick={() => void openUrl(place.manageUrl)}>
              Choose repositories…
            </button>
          </p>
        )}
        {problem && <p className="error small">{problem}</p>}
      </>
    );
  }

  const create = () =>
    run(async () => {
      if (intent === "new") {
        const created = await api.createGitHubWorkspace(name, repoTyped, chosen);
        if (created.problem) {
          await message(`“${created.workspace.name}” is only on this device for now: ${created.problem}`, {
            title: "Couldn't create the GitHub repository",
          });
        } else if (!created.reachable && created.manageUrl) {
          await oneMoreStep(created.fullName ?? name, created.manageUrl);
        }
        return created.workspace;
      }
      const created = await workspaceApi(change!.path).githubCreateRepo(repoTyped, chosen);
      if (!created.reachable) await oneMoreStep(created.fullName, created.manageUrl);
      return created.workspace;
    }, intent === "new" ? `Making “${name}” on GitHub…` : `Moving “${name}” to GitHub…`);

  const safe = repoName(repoTyped);
  return (
    <>
      <div className="fields">
        {account}
        {ownerField}
        <label className="muted" htmlFor="repo-name">
          Repository
        </label>
        <input
          id="repo-name"
          className="input"
          value={repoTyped}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => setRepo(e.target.value)}
        />
        {repoTyped.trim() && safe !== repoTyped && (
          <p className="muted small field-note">
            GitHub only takes letters, digits, “.”, “_” and “-”: it will be “{safe}”.
          </p>
        )}
      </div>
      <div className="row end">
        <button className="button primary" disabled={busy || !repoTyped.trim()} onClick={() => void create()}>
          {intent === "new" ? "Create on GitHub" : "Move to GitHub"}
        </button>
      </div>
    </>
  );
}

/**
 * Where a new repository goes: the user's own account or an organization
 * the app is installed on, and installing it on another organization.
 */
function OwnerChoice({
  user,
  access,
  owner,
  setOwner,
}: {
  user: GitHubUser;
  access: GitHubAccess;
  owner: string | null;
  setOwner: (owner: string | null) => void;
}) {
  const row = (login: string | null, label: string, kind: string, avatarUrl: string) => (
    <button
      key={login ?? ""}
      type="button"
      role="radio"
      aria-checked={owner === login}
      className={"owner-choice" + (owner === login ? " selected" : "")}
      onClick={() => setOwner(login)}
    >
      <span className="radio" aria-hidden />
      <img className="avatar" src={avatarUrl} alt="" width={20} height={20} />
      <span className="github-name">
        {label} <span className="muted">{kind}</span>
      </span>
    </button>
  );
  return (
    <div>
      <div className="owner-choices" role="radiogroup" aria-label="Owner">
        {access.installed && row(null, user.login, "your account", user.avatarUrl)}
        {access.organizations.map((o) => row(o.login, o.login, "organization", o.avatarUrl))}
      </div>
      <InstallInOrganization access={access} lead="Another organization?" />
    </div>
  );
}

/** Installing the app on another organization, through GitHub's install page. */
function InstallInOrganization({ access, lead }: { access: GitHubAccess; lead: string }) {
  return (
    <p className="muted small">
      {lead}{" "}
      <button type="button" className="link" onClick={() => void openUrl(access.installUrl)}>
        Install Sawmill there…
      </button>
    </p>
  );
}

async function oneMoreStep(fullName: string, manageUrl: string) {
  await message(
    `Created ${fullName}. Sawmill can only reach the repositories you chose: add this one on GitHub and it starts syncing.`,
    { title: "One more step on GitHub" },
  );
  await openUrl(manageUrl);
}

/** Any Git URL: an empty repository for a new workspace, or one to join. */
export function UrlForm({ name, busy, run, intent, change }: StepProps & { intent: Intent }) {
  const [url, setUrl] = useState("");
  const submit = () =>
    run(async () => {
      const target = url.trim();
      if (intent === "join") return api.joinWorkspace(target);
      if (intent === "change") return workspaceApi(change!.path).setRemote(target);
      const workspace = await api.createWorkspace(name);
      try {
        return await workspaceApi(workspace.path).setRemote(target);
      } catch (e) {
        await message(`“${workspace.name}” is only on this device for now: ${errorText(e)}`, {
          title: "Couldn't use that repository",
        });
        return workspace;
      }
    }, intent === "join" ? "Downloading it…" : intent === "change" ? `Moving “${name}”…` : `Making “${name}”…`);
  return (
    <form
      className="kept-in-form"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="fields">
        <label className="muted" htmlFor="git-url">
          URL
        </label>
        <input
          id="git-url"
          className="input"
          placeholder="https://gitlab.com/you/notes.git"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
        />
        <p className="muted small field-note">HTTPS or SSH.</p>
      </div>
      <div className="row end">
        <button className="button primary" disabled={busy || !url.trim()}>
          {intent === "join" ? "Join" : intent === "new" ? "Create" : "Move here"}
        </button>
      </div>
    </form>
  );
}
