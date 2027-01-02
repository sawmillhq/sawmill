// Typed wrappers for the Rust commands (src-tauri/src/commands/ and the feature modules beside it).
import { Channel, invoke } from "@tauri-apps/api/core";
import type { ChatAsking, ChatProgress, ChatReply, ChatSaid, ChatStep, ChatSummary, ChatTurn } from "./chatTypes.ts";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { LinkedText } from "./links.ts";
import { projectApi, inboxApi } from "./projectApi.ts";
import { taskApi } from "./taskApi.ts";
import { type AiChoice, type AiChoosable, askApi } from "./aiApi.ts";
import { type CellValue, type Column, type ColumnChange, type ColumnType, type Related, databaseApi } from "./databaseApi.ts";

// The workspace's databases, projects, Inbox and AI have files of their own; their types come from here too.
export type * from "./projectApi.ts";
export type * from "./taskApi.ts";
export type * from "./aiApi.ts";
export type * from "./databaseApi.ts";
export { aiApi } from "./aiApi.ts";

/** Someone who edits a workspace: a person, by their profile, or an agent (people.rs). */
export interface PersonInfo {
  id: string;
  name: string;
  /** One of the page colours by name (`blue`); none for an agent. */
  color: string | null;
  email: string | null;
  /** Their picture's path in the workspace (`fileUrl`, pageAssets.ts). */
  picture: string | null;
  /** An agent's icon. */
  agentIcon: string | null;
  isAgent: boolean;
  /** The person on this device. */
  you: boolean;
}

/** How long a workspace keeps what its agents finished: run records, closed Inbox items, finished rows of their tables, the tasks their schedules made, and on each device its done chats. */
export type Keep = "7d" | "30d" | "90d" | "1y" | "always";

export interface WorkspaceInfo {
  path: string;
  name: string;
  /** An emoji, `fluent:<name>`, or `assets/<file>` for an image in the workspace's own folder. */
  icon: string | null;
  /** How long what its agents finished is kept before it's cleared (docsync's keep.rs). */
  keep: Keep;
  /** This device's name, as it appears with the person's in conflict blocks. Set in Settings. */
  device: string;
  /** What tells this device apart from others with the same name: the app install's id. */
  deviceId: string;
  /** Who new edits here are by, if anyone yet: set in Settings, filled in from GitHub or Git. */
  person: string | null;
  /** Their id, as conflict blocks record it: whose versions are "You". */
  personId: string | null;
  /** The pages this person marked as favorites here, by id, in the order they were added (favorites.ts). */
  favorites: string[];
  remote: string | null;
  /** Where it's kept besides this device: "Dropbox › Work", "GitHub", ... */
  keptIn: string | null;
  /** The cloud folder the workspace's own folder is in, which damages it. */
  insideCloud: string | null;
  /** Another device moved the workspace somewhere this device can't follow yet. */
  movedTo: MovedTo | null;
}

/** Where another device moved the workspace. */
interface MovedTo {
  /** "Dropbox › Work", "GitHub", ... */
  label: string;
  /** A folder (offer "Locate…") rather than a Git repository. */
  folder: boolean;
}

/** An installed cloud folder: iCloud Drive, Dropbox, OneDrive, ... */
export interface CloudFolder {
  name: string;
  path: string;
}

/** A workspace found in a cloud folder (a `*.docsync` folder), to join. */
export interface FoundWorkspace {
  name: string;
  path: string;
  /** The cloud folder's name. */
  cloud: string;
}

/** Where a folder is: "Dropbox › Work › Notes.docsync". */
export interface FolderPlace {
  /** The cloud folder it's in, if any. */
  cloud: string | null;
  label: string;
}

export interface CloudFolders {
  folders: CloudFolder[];
  workspaces: FoundWorkspace[];
}

/** A workspace this device knows: a workspace in the sidebar. */
/** A window and the workspace it shows: none yet while it starts. */
export interface ShownWindow {
  label: string;
  workspace: string | null;
  /** How far its page is zoomed (zoom.ts); null until it's set. */
  zoom: number | null;
}

export interface WorkspaceEntry {
  /** As the app opened it, when it's open: what names the workspace in every call. */
  path: string;
  /** Read fresh when the folder is there, else the name last seen. */
  name: string;
  /** The folder is gone or no longer holds a workspace: offer "Locate…". */
  missing: boolean;
  /** The workspace as it’s open; null while it's closed (missing, or it didn't open). */
  info: WorkspaceInfo | null;
  /** Milliseconds since the Unix epoch. */
  lastOpened: number;
}

export interface PageSummary {
  id: string;
  title: string;
  /** Never points at a missing page: orphans come back as top-level pages. */
  parent: string | null;
  /**
   * "database": the page shows a database as a table or board instead of
   * text. "row": a database's row, which is a page too; the sidebar leaves
   * them out, and their parent is the page that shows their database.
   */
  kind: "page" | "database" | "row" | "skill" | "task";
  /**
   * The project a skill (a page that names it), or a page under one, belongs
   * to: such pages are in Work, under their project, not in Library's tree.
   */
  project?: string;
  /** The folder a page of Library's tree is in: its own at the top level, else that of the page it's under. */
  folder?: string;
  /** The database a database page shows, once chosen. */
  database: string | null;
  /** Where it was put by hand among the pages next to it; pages without one come after, by name. */
  position: number | null;
  /** An emoji, `fluent:<name>` for an icon, or `assets/<file>` for an image in the page's folder. */
  icon: string | null;
}

/** A folder of pages (src-tauri/src/folders.rs). */
export interface FolderInfo {
  id: string;
  name: string;
  /** An emoji or `fluent:<name>`. */
  icon: string | null;
}

/** Something deleted, in a workspace's Trash (src-tauri/src/trash.rs). */
export interface TrashItem {
  /** What names it, to restore it or delete it forever. */
  key: string;
  /** "database": a page that showed one; "table": a database deleted on its own, with its rows; "project": with its skills and own databases; "chat": kept on this device only. */
  kind: "page" | "database" | "row" | "table" | "skill" | "project" | "folder" | "chat";
  id: string;
  title: string;
  /** An emoji or `fluent:<name>`. */
  icon: string | null;
  /** What it was in, when that's still there: a page's parent, a row's database, a skill's project, a chat's agent (or Sawyer). */
  parent: string | null;
  parentTitle: string | null;
  /** When it was deleted, in seconds since the epoch. */
  time: number;
  /** Who deleted it: a person, an agent, or a device; empty for a chat. */
  by: string;
}

/** A place in a page's text where a search query appears. */
export interface TextMatch {
  page: string;
  before: string;
  matched: string;
  after: string;
  /** How many times the query appears in the page. */
  count: number;
}

/** A text that links to another, with the sentence around its link: the text before it, the link's own, and after. */
export interface Backlink {
  from: LinkedText;
  before: string;
  linked: string;
  after: string;
}

export interface ConflictVersion {
  /** Who wrote it, as plain text: "Anna Smith (Laptop)". */
  label: string;
  /** The same in parts, when the block says: the person, if they were signed in, and their device. */
  person: string | null;
  /** Tells people with the same name apart (see `WorkspaceInfo.personId`). */
  personId: string | null;
  device: string | null;
  /** Tells devices with the same name apart: the app install's id (`WorkspaceInfo.deviceId`). */
  deviceId: string | null;
  text: string;
}

export interface Conflict {
  versions: ConflictVersion[];
}

export interface Page {
  id: string;
  title: string;
  body: string;
  conflicts: Conflict[];
  /** An emoji, `fluent:<name>` for an icon, or `assets/<file>` for an image in the page's folder. */
  icon: string | null;
  display: PageDisplay;
  /** Set for a page that shows a database instead of text. */
  database: DatabasePageInfo | null;
  /** Set when the page is a row of a database. Only a row has properties: its cells but the title. */
  row: { database: string; name: string; properties: PageProperties } | null;
  /** Opening it moved front matter into the page's metadata, which may have changed its title. */
  metaChanged: boolean;
}

/** A row's properties: its database's columns, and their values by column id. */
export interface PageProperties {
  columns: Column[];
  values: Record<string, unknown>;
  /** The databases its relations link to, by id. */
  related: Record<string, Related>;
}

/** What a database page shows; see docsync::database_page. */
export interface DatabasePageInfo {
  /** The database; null while the user is choosing one. */
  id: string | null;
  /** False when that database was deleted (here or on another device). */
  exists: boolean;
  /** In tab order; never empty. */
  views: View[];
}

export type ViewType = "table" | "board";

/** One way of looking at a database page's rows. Syncs with the page, so everyone sees the same. */
export interface View {
  id: string;
  name: string;
  type: ViewType;
  position: number | null;
  sort: { column: string; direction: "asc" | "desc" } | null;
  /** The column a board groups its cards by. */
  groupBy: string | null;
}

/** What importing Markdown files and folders created. */
export interface ImportResult {
  /** The pages made for what was chosen; their subpages are inside them. */
  pages: string[];
  pageCount: number;
  /** Images and other files copied into the pages. */
  assetCount: number;
  /** Names of files that couldn't be imported. */
  skipped: string[];
}

/** How a page is shown; null is the default. Syncs with the page. */
export interface PageDisplay {
  /** "full": as wide as the window. */
  width: "full" | null;
  textSize: "small" | "large" | null;
  /** "on": locked from its "…" menu, so it isn't edited by accident. Agents still write to it. */
  locked: "on" | null;
}

export type PageDisplayKey = keyof PageDisplay;

export type WriteResult =
  | { status: "written"; conflicts: Conflict[] }
  | { status: "merged"; page: Page }
  | { status: "gone" };

/** What saving a text did: a page's body or a project's notes. Merged, only the text comes back. */
export type TextWrite =
  | { status: "written"; conflicts: Conflict[] }
  | { status: "merged"; page: Pick<Page, "body" | "conflicts"> }
  | { status: "gone" };

type SyncState = "localOnly" | "syncing" | "synced" | "offline" | "noAccess" | "error";

export interface SyncStatus {
  state: SyncState;
  message: string | null;
  /** Milliseconds since the Unix epoch. */
  lastSynced: number | null;
  /** Conflicts the last sync kept both versions of. */
  conflicts: number;
}

/** The GitHub account this device is signed in to. */
export interface GitHubUser {
  id: number;
  login: string;
  name: string | null;
  avatarUrl: string;
}

/** A sign-in code to enter at `verificationUri`. */
export interface DeviceCode {
  userCode: string;
  verificationUri: string;
  /** Seconds until the code expires. */
  expiresIn: number;
}

/** Where the GitHub App is installed. */
export interface GitHubAccess {
  /** On the user's own account. */
  installed: boolean;
  allRepositories: boolean;
  /** Install it, or choose its repositories. */
  manageUrl: string;
  /** Organizations it's installed on, where new workspaces can go too. */
  organizations: GitHubOrganization[];
  /** Install it on another account, such as an organization the user owns. */
  installUrl: string;
}

/** An organization the GitHub App is installed on. */
export interface GitHubOrganization {
  login: string;
  avatarUrl: string;
  allRepositories: boolean;
  manageUrl: string;
}

/** A workspace on GitHub this device could join. */
export interface RemoteWorkspace {
  /** "ada/My-Notes". */
  fullName: string;
  name: string;
  cloneUrl: string;
}

interface NewGitHubWorkspace {
  workspace: WorkspaceInfo;
  fullName: string | null;
  /** Why the repo wasn't created; the workspace is then only on this device. */
  problem: string | null;
  reachable: boolean;
  manageUrl: string | null;
}

/** What deleting the open workspace would mean. */
export interface DeletionInfo {
  name: string;
  path: string;
  remote: string | null;
  /** "owner/repo" when the remote is a GitHub repo on the user's own account that the app could delete. */
  githubRepo: string | null;
  /** Work that isn't on the remote (or no remote): deleting would lose it. */
  unsynced: boolean;
}

interface CreatedRepo {
  workspace: WorkspaceInfo;
  /** "ada/My-Notes". */
  fullName: string;
  /** False when the app can only reach chosen repositories and this isn't one yet. */
  reachable: boolean;
  manageUrl: string;
}

/** What concerns the app as a whole: the list of workspaces, making and joining them, GitHub. */
export const api = {
  /**
   * Save a file the page made (a diagram as a PNG) where the person chooses,
   * `name` suggested; false when they cancel.
   */
  saveDownload: async (name: string, data: Blob) =>
    invoke<boolean>("save_page_download", new Uint8Array(await data.arrayBuffer()), {
      headers: { name: encodeURIComponent(name) },
    }),
  /** Open every workspace on this device's list that isn't open yet; the list, in the sidebar's order. */
  openWorkspaces: () => invoke<WorkspaceEntry[]>("open_workspaces"),
  /**
   * Whether to ask before opening this folder: it holds a workspace that
   * isn't on this device's list (see `openFolder` in trust.ts).
   */
  workspaceAsksTrust: (path: string) => invoke<boolean>("workspace_asks_trust", { path }),
  /**
   * Open a workspace and add it to the list (or open it again where it was).
   * `trusted`: the person agreed to open a workspace from elsewhere; a
   * folder the person chose goes through `openFolder` (trust.ts) instead.
   */
  openWorkspace: (path: string, trusted = false) => invoke<WorkspaceInfo>("open_workspace", { path, trusted }),
  cloneWorkspace: (url: string, path: string) => invoke<WorkspaceInfo>("clone_workspace", { url, path }),
  /** A new workspace in the app's own data folder. */
  createWorkspace: (name: string) => invoke<WorkspaceInfo>("create_workspace", { name }),
  /** Join from `url`, keeping this device's copy in the app's own data folder. */
  joinWorkspace: (url: string) => invoke<WorkspaceInfo>("join_workspace", { url }),
  /** Rename this device, in every workspace on it. An empty name goes back to the computer's own. */
  setDeviceName: (name: string) => invoke<void>("set_device_name", { name }),
  /**
   * Change the profile of the person on this device, in every workspace on it.
   * A field left out stays; an empty name goes back to the one from GitHub or
   * Git, an empty colour or email removes it.
   */
  setProfile: (change: { name?: string; color?: string; email?: string }) => invoke<void>("set_profile", change),
  /** The person's picture, in every workspace on this device: a small JPEG (`squarePicture`, picture.ts), or null to take it away. */
  setProfilePicture: async (jpeg: Blob | null) =>
    invoke<void>("set_profile_picture", new Uint8Array(jpeg ? await jpeg.arrayBuffer() : new ArrayBuffer(0))),
  /** Known workspaces, in the sidebar's order, with what's open. */
  listWorkspaces: () => invoke<WorkspaceEntry[]>("list_workspaces"),
  /** Add a page to this person's favorites in a workspace, on all their devices, or take it off them. */
  setFavorite: (workspace: string, page: string, favorite: boolean) =>
    invoke<WorkspaceInfo>("set_favorite", { workspace, page, favorite }),
  /** Take a workspace off the list; its files stay where they are. */
  forgetWorkspace: (path: string) => invoke<void>("forget_workspace", { path }),
  /** The workspace listed at `from` is now in `to`: open it there. Called through `locateFolder` (trust.ts). */
  locateWorkspace: (from: string, to: string, trusted = false) =>
    invoke<WorkspaceInfo>("locate_workspace", { from, to, trusted }),
  /** Installed cloud folders and the workspaces in them. */
  cloudFolders: () => invoke<CloudFolders>("cloud_folders"),
  /** Where a new `<name>.docsync` folder in `folder` would go. */
  folderRemotePlace: (folder: string, name: string) => invoke<FolderPlace>("folder_remote_place", { folder, name }),
  /** Where a folder is: "Dropbox › Work". */
  folderPlace: (folder: string) => invoke<FolderPlace>("folder_place", { folder }),
  /** The `.docsync` folders to join at a chosen folder: itself, or those below it. */
  workspacesInFolder: (folder: string) => invoke<FoundWorkspace[]>("workspaces_in_folder", { folder }),
  /** A new workspace that syncs through `<folder>/<name>.docsync`. */
  createFolderWorkspace: (name: string, folder: string) =>
    invoke<WorkspaceInfo>("create_folder_workspace", { name, folder }),
  githubAccount: () => invoke<GitHubUser | null>("github_account"),
  /** `attempt` is any number new to this run; pass it to finish and cancel too. */
  /** "browser" when this build signs in through the browser, "code" for the device flow. */
  githubSignInMode: () => invoke<"browser" | "code">("github_sign_in_mode"),
  /** Sign in through the browser, then install the app if needed; null when cancelled. */
  githubSignInBrowser: (attempt: number) => invoke<GitHubUser | null>("github_sign_in_browser", { attempt }),
  githubWorkspaces: () => invoke<RemoteWorkspace[]>("github_workspaces"),
  /** A new workspace that syncs with a new private repo. */
  /** `owner`: an organization's login, or null for the user's own account. */
  createGitHubWorkspace: (name: string, repo: string, owner: string | null) =>
    invoke<NewGitHubWorkspace>("create_github_workspace", { name, repo, owner }),
  githubSignInStart: (attempt: number) => invoke<DeviceCode>("github_sign_in_start", { attempt }),
  /** Waits until the code is approved on GitHub; null when cancelled. */
  githubSignInFinish: (attempt: number) => invoke<GitHubUser | null>("github_sign_in_finish", { attempt }),
  githubSignInCancel: (attempt: number) => invoke<void>("github_sign_in_cancel", { attempt }),
  githubSignOut: () => invoke<void>("github_sign_out"),
  githubAccess: () => invoke<GitHubAccess>("github_access"),
  /** The first page is on screen: the first syncs may start. */
  workspaceShown: () => invoke<void>("workspace_shown"),
  /** The windows open and the workspace each shows, the first opened first (windows.rs). */
  windowList: () => invoke<ShownWindow[]>("window_list"),
  /** This window shows `workspace` from now on; false when another does already, which comes forward instead. */
  windowShow: (workspace: string) => invoke<boolean>("window_show", { workspace }),
  /** This window's page is zoomed to `level` now, kept for the next start. */
  windowZoom: (level: number) => invoke<void>("window_zoom", { level }),
  /** "Open in new window": a window of its own for `workspace`, or the one showing it, brought forward. */
  windowOpen: (workspace: string) => invoke<void>("window_open", { workspace }),
  /** A video in a page started or stopped filling the screen: Escape then belongs to "Exit Video Full Screen" (macOS). */
  videoFullscreen: (on: boolean) => invoke<void>("video_fullscreen", { on }),
};

const workspaces = new Map<string, ReturnType<typeof makeWorkspaceApi>>();

/**
 * What concerns one workspace, named by its folder (`WorkspaceInfo.path`): its
 * pages, databases, chats and sync. The same object each time for a workspace,
 * so it can be a dependency of an effect.
 */
export function workspaceApi(workspace: string) {
  let found = workspaces.get(workspace);
  if (!found) workspaces.set(workspace, (found = makeWorkspaceApi(workspace)));
  return found;
}

export type WorkspaceApi = ReturnType<typeof workspaceApi>;

/** A command of one workspace: its folder goes with the arguments. */
export type Call = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
/** Save a file in a page's or a project's `assets/`, or the workspace's own; returns the link to it. */
export type AddAsset = (file: File, to: { page?: string; project?: string }) => Promise<string>;

function makeWorkspaceApi(workspace: string) {
  const call: Call = <T>(command: string, args: Record<string, unknown> = {}) => invoke<T>(command, { workspace, ...args });
  // A file's bytes go as the body, so what else the command needs goes in headers.
  const addAsset: AddAsset = async (file, to) =>
    invoke<string>("add_page_asset", new Uint8Array(await file.arrayBuffer()), {
      headers: { workspace: encodeURIComponent(workspace), ...to, name: encodeURIComponent(file.name || "image") },
    });
  const api = {
    workspace,
    /** The workspace, read fresh: a sync may have renamed it. */
    workspaceInfo: () => call<WorkspaceInfo>("workspace_info"),
    /** Everyone with a profile here, by name, then the agents. */
    people: () => call<PersonInfo[]>("people_list"),
    /** This device belongs to person `id` from now on, someone already here: made on another of their devices. */
    joinPerson: (id: string) => call<void>("join_person", { id }),
    showWorkspaceFolder: () => call<void>("show_workspace_folder"),
    /** A new window of the device's terminal, in the workspace's folder. */
    openWorkspaceTerminal: () => call<void>("open_workspace_terminal"),
    /** Rename the workspace on every device; folders and remotes keep their names. */
    renameWorkspace: (name: string) => call<WorkspaceInfo>("rename_workspace", { name }),
    /** An emoji, `fluent:<name>`, or `assets/<file>` (from `addWorkspaceAsset`); null removes it. */
    setWorkspaceIcon: (icon: string | null) => call<WorkspaceInfo>("set_workspace_icon", { icon }),
    /** How long what its agents finished is kept, on every device. */
    setWorkspaceKeep: (keep: Keep) => call<WorkspaceInfo>("set_workspace_keep", { keep }),
    /** Close it and take it off the list; its files stay. */
    closeWorkspace: () => call<void>("close_workspace"),
    /** Move it into a new folder inside `parent`. On failure it reopens where it was. */
    moveWorkspace: (parent: string) => call<WorkspaceInfo>("move_workspace", { parent }),
    workspaceDeletionInfo: () => call<DeletionInfo>("workspace_deletion_info"),
    /** Move its folder to the Trash (and with `deleteRepo`, delete its GitHub repo first). */
    deleteWorkspace: (deleteRepo: boolean) => call<void>("delete_workspace", { deleteRepo }),
    setRemote: (url: string | null) => call<WorkspaceInfo>("set_remote", { url }),
    /** Sync through a new `.docsync` folder in `folder`, instead of where it synced. */
    syncThroughFolder: (folder: string) => call<WorkspaceInfo>("sync_through_folder", { folder }),
    /** The sync folder moved: sync with it at `folder` (the `.docsync` folder or one above it). */
    locateSyncFolder: (folder: string) => call<WorkspaceInfo>("locate_sync_folder", { folder }),
    /** Move it out of the cloud folder it's in, syncing through it instead. */
    moveOutOfCloud: () => call<WorkspaceInfo>("move_out_of_cloud"),
    /** A private repo for it, which it then syncs with instead of where it synced. */
    /** `owner`: an organization's login, or null for the user's own account. */
    githubCreateRepo: (repo: string, owner: string | null) => call<CreatedRepo>("github_create_repo", { repo, owner }),
    syncStatus: () => call<SyncStatus | null>("sync_status"),
    syncNow: () => call<void>("sync_now"),
    /** Files changed on disk in this workspace: a sync pulled changes in, or another program edited them. */
    onChanged: (handler: () => void): Promise<UnlistenFn> =>
      listen<string>("workspace-changed", (e) => e.payload === workspace && handler()),
    listPages: () => call<PageSummary[]>("list_pages"),
    readPage: (id: string) => call<Page>("read_page", { id }),
    searchText: (query: string) => call<TextMatch[]>("search_text", { query }),
    /** The pages (skills too) and projects' notes that link to `to`. */
    backlinks: (to: LinkedText) => call<Backlink[]>("backlinks", { to }),
    writePage: (id: string, base: string, body: string) => call<WriteResult>("write_page", { id, base, body }),
    /** Save a pasted or dropped file in the page's `assets/`; returns the link to it for the page's text. */
    addPageAsset: (page: string, file: File) => addAsset(file, { page }),
    /** Save an uploaded file in the workspace's own `assets/`; returns `assets/<file>`. */
    addWorkspaceAsset: (file: File) => addAsset(file, {}),
    /** Delete the files in the page's `assets/` that its text and icon no longer link to. */
    removeUnusedPageAssets: (id: string) => call<void>("remove_unused_page_assets", { id }),
    /** Copy the file at `path` in the workspace (`pages/` + `assetPath`) to `dest`. */
    savePageAsset: (path: string, dest: string) => call<void>("save_page_asset", { path, dest }),
    /** A new page under `parent`, or at the top of `folder` (without one, of the first folder). */
    createPage: (title: string, parent: string | null, folder: string | null = null) =>
      call<string>("create_page", { title, parent, folder }),
    /**
     * Put a page under `parent` (null: the top level) with these positions;
     * null removes one. With `project`, it goes to the top level as that project's skill;
     * with `library`, out of Work into Library's tree, no longer a skill. At
     * Library's top level, `folder` is the folder it goes in; without one it stays in its own.
     */
    movePage: (
      id: string,
      parent: string | null,
      positions: Record<string, number | null>,
      project?: string,
      library = false,
      folder?: string,
    ) => call<void>("move_page", { id, to: { parent, project: project ?? null, library, folder: folder ?? null }, positions }),
    importMarkdown: (sources: string[], parent: string | null) =>
      call<ImportResult>("import_markdown", { sources, parent }),
    /** A page that shows `database`, or a new database named after the page without one. */
    createDatabasePage: (title: string, parent: string | null, database: string | null = null, folder: string | null = null) =>
      call<string>("create_database_page", { title, parent, database, folder }),
    /** The folders its pages are in, in the order they show. */
    folders: {
      list: () => call<FolderInfo[]>("list_folders"),
      /** A new folder, after the others; returns its id. */
      create: (name: string) => call<string>("create_folder", { name }),
      rename: (id: string, name: string) => call<void>("rename_folder", { id, name }),
      /** An emoji or `fluent:<name>`; null removes it. */
      setIcon: (id: string, icon: string | null) => call<void>("set_folder_icon", { id, icon }),
      /** Put them in this order, by id. */
      reorder: (order: string[]) => call<void>("reorder_folders", { order }),
      /** To the Trash, with the pages in it; the last folder can't go. */
      remove: (id: string) => call<void>("delete_folder", { id }),
    },
    setPageDatabase: (id: string, database: string) => call<void>("set_page_database", { id, database }),
    /** Add or change a database page's view, or remove it with null. */
    setPageView: (id: string, viewId: string, view: View | null) => call<void>("set_page_view", { id, viewId, view }),
    /**
     * A row's properties: its database's columns, so adding or deleting
     * one does it for every row. Other pages have none.
     */
    addProperty: (id: string, name: string, type: ColumnType) => call<string>("add_page_property", { id, name, kind: type }),
    updateProperty: (id: string, key: string, change: ColumnChange) =>
      call<void>("update_page_property", {
        id,
        key,
        name: change.name ?? null,
        kind: change.type ?? null,
        position: change.position ?? null,
        options: change.options ?? null,
        database: change.database ?? null,
      }),
    deleteProperty: (id: string, key: string) => call<void>("delete_page_property", { id, key }),
    /** null empties it. A select value that isn't a choice yet becomes one. */
    setProperty: (id: string, key: string, value: CellValue | null) =>
      call<void>("set_page_property_value", { id, key, value }),
    /** Renames a page, or sets a row's title cell. */
    renamePage: (id: string, title: string) => call<void>("rename_page", { id, title }),
    /** A copy of a page, right after it, with the pages inside it and the databases only they show; returns its id. */
    duplicatePage: (id: string) => call<string>("duplicate_page", { id }),
    /** An emoji, `fluent:<name>`, or `assets/<file>` (from `addPageAsset`); null removes it. */
    setPageIcon: (id: string, icon: string | null) => call<void>("set_page_icon", { id, icon }),
    setPageDisplay: <K extends PageDisplayKey>(id: string, key: K, value: PageDisplay[K]) =>
      call<void>("set_page_display", { id, key, value }),
    /**
     * Move a page to the Trash, with the pages inside it. A database page takes its database along,
     * unless another page shows it too. A row is taken out of its database.
     */
    deletePage: (id: string) => call<void>("delete_page", { id }),
    /** What's in the Trash, the last deleted first. */
    trash: () => call<TrashItem[]>("trash_list"),
    /** Bring back an item from the Trash: a page with what was deleted with it, under its old parent if that's there. */
    restore: (key: string) => call<TrashItem>("trash_restore", { key }),
    /** Take items out of the Trash for good, on every device. */
    deleteForever: (keys: string[]) => call<void>("trash_forget", { keys }),
    resolveConflict: (id: string, index: number, keep: number) => call<Page>("resolve_conflict", { id, index, keep }),
  };
  /**
   * Chats with Sawyer or the workspace's agents, kept on this device
   * (src-tauri/src/chat.rs). Several can be answering at once.
   */
  const chatApi = {
    /**
     * Every chat, the one asked in last first, and the connected AI's name and id (null: nobody to ask): with the
     * models and efforts it offers, the models the chat offers to switch to, and what a new chat is asked with.
     */
    list: () =>
      call<{
        chats: ChatSummary[];
        ai: string | null;
        provider: string | null;
        models: AiChoosable[];
        efforts: AiChoosable[];
        favorites: string[];
        choice: AiChoice | null;
      }>("chat_list"),
    read: (chat: string) => call<ChatTurn[]>("chat_read", { chat }),
    /**
     * Ask the next question of `chat`, or the first of a new one with
     * `agent` (null: Sawyer); a new chat is named by when it started
     * (`newChatId`). `page` is the one that's open. The turn comes back at
     * the end, also when the answer failed or was stopped (`stop`): it says
     * so itself. `model`, `effort` and `fast` are the ones picked for it; without
     * them, the chat's own, or the chats' in Settings. `task`: the task
     * a new chat works on; `item`: the Inbox item of its agent
     * it's about, by id.
     */
    ask: (
      chat: string,
      agent: string | null,
      question: string,
      page: string | null,
      onProgress: (progress: ChatProgress) => void,
      model: string | null = null,
      effort: string | null = null,
      fast: boolean | null = null,
      task: string | null = null,
      item: string | null = null,
    ) => {
      const channel = new Channel<ChatProgress>();
      channel.onmessage = onProgress;
      return call<ChatTurn>("chat_ask", {
        chat,
        agent,
        task,
        item,
        question,
        page,
        model,
        effort,
        fast,
        onProgress: channel,
      });
    },
    /** A short name for `chat`, which starts with `question`, from the AI; kept with the chat. */
    name: (chat: string, question: string) => call<string>("chat_name", { chat, question }),
    /** Stop the answer being written in `chat`. */
    stop: (chat: string) => call<void>("chat_stop", { chat }),
    /** Tell the answer being written in `chat` more, to steer it; false when it was done by then. */
    steer: (chat: string, text: string) => call<boolean>("chat_steer", { chat, text }),
    /** Say whether the answer being written in `chat`, with `agent` (null: Sawyer), may do what it asked (`ChatAsking`). */
    answer: (chat: string, asking: string, reply: ChatReply, agent: string | null) =>
      call<void>("chat_answer", { chat, asking, yes: reply.yes, agent, folder: reply.folder ?? null }),
    /** Put `chat` on the task `on` of its project, or on a new task made from it when null: the task's id comes back. */
    joinTask: (chat: string, on: string | null) => call<string>("chat_join_task", { chat, on }),
    /** Say `chat`, which works on no task, is done, or with `done` false that it isn't any more. */
    setDone: (chat: string, done: boolean) => call<void>("chat_done", { chat, done }),
    /** Move a chat to the Trash; it was only ever on this device. */
    delete: (chat: string) => call<void>("chat_delete", { chat }),
  };
  return {
    ...api,
    db: databaseApi(call),
    chat: chatApi,
    projects: projectApi(call, addAsset),
    inbox: inboxApi(call),
    tasks: taskApi(call),
    ai: askApi(call),
  };
}

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogEntry {
  id: number;
  /** Milliseconds since the Unix epoch. */
  time: number;
  level: LogLevel;
  source: string;
  message: string;
}

export interface DevInfo {
  version: string;
  debugBuild: boolean;
  os: string;
  git: string | null;
  workspaces: WorkspaceInfo[];
}

export const devApi = {
  info: () => invoke<DevInfo>("dev_info"),
  entries: () => invoke<LogEntry[]>("dev_log_entries"),
  clear: () => invoke<void>("dev_log_clear"),
  add: (level: LogLevel, source: string, message: string) => invoke<void>("dev_log_add", { level, source, message }),
  /** Show the log file, which every build writes, in Finder. */
  showLogFile: () => invoke<void>("show_log_file"),
};

export type { ChatAsking, ChatProgress, ChatReply, ChatSaid, ChatStep, ChatSummary, ChatTurn };

/** Release builds download a newer version at once and install it when asked: see src-tauri/src/updater.rs. */
/** A newer version (updater.rs `AppUpdate`). */
export interface AppUpdate {
  version: string;
  /** Its release notes, in Markdown. */
  notes: string;
  status:
    | { state: "downloading"; downloaded: number; total: number | null }
    | { state: "failed"; error: string }
    | { state: "available" }
    | { state: "installing" }
    | { state: "ready" };
}

/** How "Check for Updates…" went (updater.rs `CheckReport`). */
export interface UpdateCheck {
  title: string;
  text: string;
  /** There's a newer version: open it rather than say anything. */
  available: boolean;
}

export const updates = {
  /** The newer version found, if any, and how far it is. */
  status: () => invoke<AppUpdate | null>("update_status"),
  /** Try a failed download again; `onUpdateStatus` tells how far it is. */
  download: () => invoke<void>("download_update"),
  /** Install the downloaded version; restart into it after. */
  install: () => invoke<void>("install_update"),
  /** Restart into it once installed. Save the open page first. */
  restart: () => invoke<void>("restart_to_update"),
};

/** Events sent to this window, or to every window; `listen` alone also hears those sent to another. */
const listenHere: typeof listen = (event, handler) => getCurrentWebviewWindow().listen(event, handler);

export const events = {
  /** A workspace's sync status changed. */
  onSyncStatus: (handler: (workspace: string, status: SyncStatus) => void): Promise<UnlistenFn> =>
    listen<{ workspace: string; status: SyncStatus }>("sync-status", (e) => handler(e.payload.workspace, e.payload.status)),
  /** Files changed on disk in a workspace: a sync pulled changes in, or another program edited them. */
  onWorkspaceChanged: (handler: (workspace: string) => void): Promise<UnlistenFn> =>
    listen<string>("workspace-changed", (e) => handler(e.payload)),
  /** Where the workspace is kept changed: this device followed a move, or can't yet. */
  onWorkspaceInfo: (handler: (info: WorkspaceInfo) => void): Promise<UnlistenFn> =>
    listen<WorkspaceInfo>("workspace-info", (e) => handler(e.payload)),
  /** An AI agent asked for a page to be shown (the MCP server's `show_page`). */
  onShowPage: (handler: (workspace: string, id: string) => void): Promise<UnlistenFn> =>
    listen<{ workspace: string; page: string }>("show-page", (e) => handler(e.payload.workspace, e.payload.page)),
  /** Signed out without asking, e.g. the sign-in was revoked on GitHub. */
  onAccountChanged: (handler: () => void): Promise<UnlistenFn> => listen("account-changed", () => handler()),
  /** The browser sign-in moved on to GitHub's install page. */
  onGitHubSignInStep: (handler: (step: "install") => void): Promise<UnlistenFn> =>
    listen<"install">("github-sign-in-step", (e) => handler(e.payload)),
  /** A newer version was found, or got further on its way. */
  onUpdateStatus: (handler: (update: AppUpdate | null) => void): Promise<UnlistenFn> =>
    listen<AppUpdate | null>("update-status", (e) => handler(e.payload)),
  /** A window opened or closed, or shows another workspace. */
  onWindowsChanged: (handler: (windows: ShownWindow[]) => void): Promise<UnlistenFn> =>
    listen<ShownWindow[]>("windows-changed", (e) => handler(e.payload)),
  // What the menu bar asks is for the window in front only (menu.rs), so these listen to this window.
  /** "Exit Video Full Screen" in the View menu (macOS), or Escape while a video fills the screen. */
  onExitVideoFullscreen: (handler: () => void): Promise<UnlistenFn> => listenHere("exit-video-fullscreen", () => handler()),
  /** "Settings…" in the app menu (macOS), which also takes ⌘,. */
  onOpenSettings: (handler: () => void): Promise<UnlistenFn> => listenHere("open-settings", () => handler()),
  /** "New Tab" in the File menu (⌘T). */
  onNewTab: (handler: () => void): Promise<UnlistenFn> => listenHere("new-tab", () => handler()),
  /** "Close Tab" in the File menu, which takes ⌘W before the window sees it. */
  onCloseTab: (handler: () => void): Promise<UnlistenFn> => listenHere("close-tab", () => handler()),
  /** "What's New…" in the app menu (macOS). */
  onOpenWhatsNew: (handler: () => void): Promise<UnlistenFn> => listenHere("open-whats-new", () => handler()),
  /** How "Check for Updates…" in the app menu went, for the window to say. */
  onUpdateChecked: (handler: (report: UpdateCheck) => void): Promise<UnlistenFn> =>
    listenHere<UpdateCheck>("update-checked", (e) => handler(e.payload)),
  onDevLog: (handler: (entry: LogEntry) => void): Promise<UnlistenFn> =>
    listen<LogEntry>("dev-log", (e) => handler(e.payload)),
};

/** Tauri rejects with the Rust error string. */
export function errorText(e: unknown): string {
  return typeof e === "string" ? e : e instanceof Error ? e.message : String(e);
}

/**
 * An error as the person reads it: what couldn't be done, then why ("Couldn't
 * move the page: …"). A message that says what failed already is kept as it is.
 */
export function failed(what: string, e: unknown): string {
  const why = errorText(e).trim();
  return /^(couldn't|can't|cannot)\b/i.test(why) ? why : `Couldn't ${what}: ${why}`;
}
