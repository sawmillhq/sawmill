// The commands for a workspace's projects and its part of the Inbox (src-tauri/src/projects.rs, inbox.rs), and what they read and write.
import { Channel } from "@tauri-apps/api/core";
import type { ChatProgress, ChatTurn } from "./chatTypes.ts";
import type { AddAsset, Call, TextWrite } from "./api.ts";

/** Whether the AI may use something on this device, and whether it asks first (src-tauri/src/ai/device.rs). */
export type Allow = "off" | "ask" | "always";

/** A folder outside the workspaces the AI may work in: it reads there freely, and changes files asking first unless `always`. */
export interface DeviceFolder {
  path: string;
  always: boolean;
}

/** What Sawyer or an agent may use on this device, besides the pages. Files in a folder of its own it always has. */
export interface DeviceAccess {
  commands: Allow;
  web: Allow;
  folders: DeviceFolder[];
}

/** A secret a project's scripts need, named in its manifest; its value is only in each device's keychain (src-tauri/src/projects/secrets.rs). */
export interface ProjectSecret {
  /** The environment variable its scripts read it from, such as MONEYBIRD_TOKEN. */
  env: string;
  /** What it is, in plain words. */
  name: string;
  /** It has a value on this device. */
  set: boolean;
}

/** A project of a workspace, as the sidebar and the chat's picker show it. */
export interface ProjectSummary {
  id: string;
  name: string;
  /** One line on what it does. */
  description: string;
  /** An emoji, `fluent:<name>`, or `assets/<file>` in the project's folder. */
  icon: string | null;
  /** When its skills start by themselves (schedules.ts). */
  schedules: Schedule[];
}

/** When a skill starts by itself, and the one device that starts it (src-tauri/src/projects/schedule.rs). */
export interface Schedule {
  /** The skill, by its page's id. */
  skill: string;
  /** "mon" to "sun", Monday first. */
  days: string[];
  /** "HH:MM", earliest first, on that device's clock. */
  times: string[];
  /** The device that runs it, by id (`WorkspaceInfo.deviceId`), and what it was called. */
  device: string;
  deviceName: string;
  /** What a start tells the agent besides doing the skill; empty for nothing. */
  prompt: string;
}

/** An item in the Inbox: what an agent has for a person, as it reported it. */
export interface InboxItem {
  id: string;
  /** The agent it belongs to, by id. */
  agent: string;
  title: string;
  /** One line for the list. */
  summary: string;
  /** Why it waits for a person; null in one with a decision that says it all, or one from before that's only to read. */
  needs: string | null;
  /** The pages it is about, by id. */
  about: string[];
  /** What it shows, as the agent wrote it (`blockOf` in inbox.ts reads one). */
  blocks: unknown[];
  /** The one thing it asks, as the agent wrote it (`decisionOf` in inbox.ts); null when it asks nothing. */
  decision: unknown;
  /** What the last update changed; null when it hasn't been updated. */
  changed: string | null;
  /** Seconds since the Unix epoch. */
  made: number;
  updated: number;
  /** The task it came from, by id; null in an item from before tasks. */
  task?: string | null;
}



/** A project as its page shows it. Its skills are pages (`PageSummary.project`). */
export interface ProjectDetails extends ProjectSummary {
  /** What people told it about its work, as Markdown. */
  notes: string;
}

/** A file or folder in a project's folder, for developer mode's Files tab (src-tauri/src/projects/files.rs). */
export interface ProjectFileEntry {
  /** From the project's folder, with `/` between the parts. Folders come before what's in them. */
  path: string;
  folder: boolean;
  /** Installed packages or build output: listed, not looked in. */
  runtime: boolean;
  /** In bytes; 0 for a folder. */
  size: number;
}

/** A file of a project's folder, as the Files tab shows it. */
export type ProjectFileContent = { kind: "text"; text: string } | { kind: "binary" } | { kind: "tooLarge"; size: number };

/** The workspace's projects (src-tauri/src/projects.rs). */
export function projectApi(call: Call, addAsset: AddAsset) {
  return {
    /** Every project, by name, for the sidebar and the chat's picker. */
    list: () => call<ProjectSummary[]>("project_list"),
    /** One project, for its page. */
    read: (id: string) => call<ProjectDetails>("project_read", { id }),
    /** Change its name or its icon (null removes it) by hand. The line on what it does is the AI's. */
    set: (id: string, field: "name" | "icon", value: string | null) => call<void>("project_set", { id, field, value }),
    /** Make a skill: an untitled page that names it, to be titled on its page; returns its id. */
    newSkill: (id: string) => call<string>("project_new_skill", { id }),
    /** Move it to the Trash, with its skills, notes, runs, Inbox items and own databases. */
    remove: (id: string) => call<void>("project_delete", { id }),
    /** Save its notes edited from `base`. */
    writeNotes: (id: string, base: string, body: string) => call<TextWrite>("project_write_notes", { id, base, body }),
    /** Have the AI write the line on what its agent does again, after its skill `skill` (or a page under it) was changed by hand. */
    summarize: (id: string, skill: string) => call<void>("project_summarize", { id, skill }),
    /** What's in its folder, for developer mode. */
    files: (id: string) => call<ProjectFileEntry[]>("project_files", { id }),
    /** One file of its folder, by its path there. */
    file: (id: string, path: string) => call<ProjectFileContent>("project_file", { id, path }),
    /** Save a copy of one file of its folder at `dest`, chosen in the save dialog. */
    saveFile: (id: string, path: string, dest: string) => call<void>("project_file_save", { id, path, dest }),
    /** Show one file of its folder in Finder (or the system's file manager). */
    revealFile: (id: string, path: string) => call<void>("project_file_reveal", { id, path }),
    /** What it may use on this device besides the pages (src-tauri/src/projects/device.rs). */
    device: (id: string) => call<DeviceAccess>("project_device", { id }),
    /** Set what it may use on this device; returns it as kept. */
    setDevice: (id: string, access: DeviceAccess) => call<DeviceAccess>("project_set_device", { id, access }),
    /** The secrets it needs, and whether each is set on this device. */
    secrets: (id: string) => call<ProjectSecret[]>("project_secrets", { id }),
    /** It needs the secret `env` from now on, called `name`; as its own add_secret tool. */
    addSecret: (id: string, env: string, name: string) => call<void>("project_add_secret", { id, env, name }),
    /** Keep `secret` as its `env` in this device's keychain, in place of what was there; it never comes back to the window. */
    setSecret: (id: string, env: string, secret: string) => call<void>("project_set_secret", { id, env, secret }),
    /** It no longer needs `env`: out of its manifest, and out of this device's keychain. */
    removeSecret: (id: string, env: string) => call<void>("project_remove_secret", { id, env }),
    /** Save an uploaded icon in the project's `assets/`; returns `assets/<file>`. */
    addAsset: (id: string, file: File) => addAsset(file, { project: id }),
    /** When its skill `skill` starts by itself, and what it's told then; no days: never. A new schedule runs on this device. */
    setSchedule: (id: string, skill: string, days: string[], times: string[], prompt = "") =>
      call<void>("project_set_schedule", { id, skill, days, times, prompt }),
    /** Run the schedule of its skill `skill` on this device from now on. */
    takeSchedule: (id: string, skill: string) => call<void>("project_take_schedule", { id, skill }),
  };
}

/** The workspace's part of the Inbox: what its agents have for a person (src-tauri/src/inbox.rs). */
export function inboxApi(call: Call) {
  return {
    /** The open items, the last updated first. */
    list: () => call<InboxItem[]>("inbox_list"),
    /** Mark an agent's item done: it leaves the Inbox, on every device. */
    done: (agent: string, id: string) => call<void>("inbox_done", { agent, id }),
    /**
     * Skip an agent's item as it was last updated at `seen`: it leaves the
     * Inbox, and the agent is told at its next run. Whether it did: not
     * when the agent changed it since, or it was gone already.
     */
    skip: (agent: string, id: string, seen: number) => call<boolean>("inbox_skip", { agent, id, seen }),
    /**
     * Answer the decisions of an agent's items, one or several at once:
     * they leave the Inbox, and the agent carries on from the answers in
     * the new chat `chat`, which shows `said` as what was asked. As a
     * chat's question, `onProgress` gets what happens and the turn comes
     * back at the end. Answers that don't reach the agent put the items
     * back.
     */
    answer: (
      chat: string,
      agent: string,
      answers: { id: string; options: string[]; other?: string }[],
      said: string,
      onProgress: (progress: ChatProgress) => void,
    ) => {
      const channel = new Channel<ChatProgress>();
      channel.onmessage = onProgress;
      return call<ChatTurn>("inbox_answer", { chat, agent, answers, said, onProgress: channel });
    },
  };
}
