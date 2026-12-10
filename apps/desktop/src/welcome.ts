// What the welcome screen ("Add a workspace") works out, and the types its
// steps share. The screen is Welcome.tsx.

import type { CloudFolder, CloudFolders, FoundWorkspace, RemoteWorkspace, WorkspaceEntry, WorkspaceInfo } from "./api.ts";

/** The workspaces to offer on the welcome screen: the known ones that aren't open (missing, or they didn't open). */
export function otherWorkspaces(entries: WorkspaceEntry[]): WorkspaceEntry[] {
  return entries.filter((e) => !e.info);
}

/** "iCloud Drive", "iCloud Drive or Dropbox", "iCloud Drive, Dropbox or OneDrive". */
export function cloudNames(names: string[]): string {
  if (names.length < 2) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
}

/** Workspaces in cloud folders that this device doesn't have yet. */
export function joinableInCloud(found: FoundWorkspace[], known: WorkspaceEntry[]): FoundWorkspace[] {
  const names = new Set(known.filter((k) => !k.missing).map((k) => k.name.toLowerCase()));
  return found.filter((f) => !names.has(f.name.toLowerCase()));
}

/** A repository name GitHub accepts, from a workspace name: as `repo_name` in github/api.rs. */
export function repoName(name: string): string {
  const safe = name
    .trim()
    .replace(/[^A-Za-z0-9._]+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "");
  return safe || "notes";
}

/** Workspaces on GitHub that this device doesn't have yet. */
export function joinable(remote: RemoteWorkspace[], known: WorkspaceEntry[]): RemoteWorkspace[] {
  const names = new Set(known.filter((k) => !k.missing).map((k) => k.name.toLowerCase()));
  return remote.filter((r) => !names.has(r.name.toLowerCase()));
}

/**
 * The workspaces in the organization `owner`, or with null those outside
 * `organizations`: the user's own, and others' shared with them.
 */
export function workspacesOn(
  remote: RemoteWorkspace[],
  owner: string | null,
  organizations: string[],
): RemoteWorkspace[] {
  const orgs = new Set(organizations.map((o) => o.toLowerCase()));
  return remote.filter((r) => {
    const account = r.fullName.split("/")[0]!.toLowerCase();
    return owner === null ? !orgs.has(account) : account === owner.toLowerCase();
  });
}

/**
 * Starting a new workspace, joining one from another device, or changing
 * where the open one is kept.
 */
export type Intent = "new" | "join" | "change";

/** Does `task`, saying what it's doing ("Joining it…") while it takes a while. */
export type Run = (task: () => Promise<WorkspaceInfo | null>, doing: string) => Promise<void>;

export interface StepProps {
  name: string;
  known: WorkspaceEntry[];
  cloud: CloudFolders | null;
  folders: CloudFolder[];
  busy: boolean;
  run: Run;
  setError: (e: string | null) => void;
  /** The workspace whose place is changed, when that's what this is for. */
  change: WorkspaceInfo | null;
}
