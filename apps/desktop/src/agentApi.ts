// The commands for a workspace's agents and its part of the Inbox (src-tauri/src/agents.rs, inbox.rs), and what they read and write.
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

/** A credential an agent needs, named in its manifest; its secret is only in each device's keychain (src-tauri/src/agents/connections.rs). */
export interface AgentConnection {
  /** The environment variable its scripts read it from, such as MONEYBIRD_TOKEN. */
  env: string;
  /** What it is, in plain words. */
  name: string;
  /** It has a secret on this device. */
  connected: boolean;
}

/** An agent of a workspace, as the sidebar and the agent panel's picker show it. */
export interface AgentSummary {
  id: string;
  name: string;
  /** One line on what it does. */
  description: string;
  /** An emoji, `fluent:<name>`, or `assets/<file>` in the agent's folder. */
  icon: string | null;
  /** When its skills start by themselves (schedules.ts). */
  schedules: Schedule[];
  /** How long what it finished is kept before it's cleared (docsync's keep.rs). */
  keep: Keep;
}

/** How long an agent keeps what it finished: run records, closed Inbox items, finished rows of its tables, the tasks its schedules made. */
export type Keep = "7d" | "30d" | "90d" | "1y" | "always";

/** When a skill starts by itself, and the one device that starts it (src-tauri/src/agents/schedule.rs). */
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
  /** The task it came from, and its step, by id; null in an item from before tasks. */
  task?: string | null;
  step?: string | null;
}



/** An agent as its page shows it. Its skills are pages (`PageSummary.agent`). */
export interface AgentDetails extends AgentSummary {
  /** What people told it about its work, as Markdown. */
  notes: string;
}

/** A file or folder in an agent's folder, for developer mode's Files tab (src-tauri/src/agents/files.rs). */
export interface AgentFileEntry {
  /** From the agent's folder, with `/` between the parts. Folders come before what's in them. */
  path: string;
  folder: boolean;
  /** Installed packages or build output: listed, not looked in. */
  runtime: boolean;
  /** In bytes; 0 for a folder. */
  size: number;
}

/** A file of an agent's folder, as the Files tab shows it. */
export type AgentFileContent = { kind: "text"; text: string } | { kind: "binary" } | { kind: "tooLarge"; size: number };

/** The workspace's agents (src-tauri/src/agents.rs). */
export function agentApi(call: Call, addAsset: AddAsset) {
  return {
    /** Every agent, by name, for the sidebar and the chat's picker. */
    list: () => call<AgentSummary[]>("agent_list"),
    /** One agent, for its page. */
    read: (id: string) => call<AgentDetails>("agent_read", { id }),
    /** Change its name, its icon (null removes it) or its Keep time, by hand. The line on what it does is the AI's. */
    set: (id: string, field: "name" | "icon" | "keep", value: string | null) => call<void>("agent_set", { id, field, value }),
    /** Make a skill: an untitled page that names it, to be titled on its page; returns its id. */
    newSkill: (id: string) => call<string>("agent_new_skill", { id }),
    /** Move it to the Trash, with its skills, notes, runs, Inbox items and own databases. */
    remove: (id: string) => call<void>("agent_delete", { id }),
    /** Save its notes edited from `base`. */
    writeNotes: (id: string, base: string, body: string) => call<TextWrite>("agent_write_notes", { id, base, body }),
    /** Have the AI write the line on what the agent does again, after its skill `skill` (or a page under it) was changed by hand. */
    summarize: (id: string, skill: string) => call<void>("agent_summarize", { id, skill }),
    /** What's in its folder, for developer mode. */
    files: (id: string) => call<AgentFileEntry[]>("agent_files", { id }),
    /** One file of its folder, by its path there. */
    file: (id: string, path: string) => call<AgentFileContent>("agent_file", { id, path }),
    /** Save a copy of one file of its folder at `dest`, chosen in the save dialog. */
    saveFile: (id: string, path: string, dest: string) => call<void>("agent_file_save", { id, path, dest }),
    /** Show one file of its folder in Finder (or the system's file manager). */
    revealFile: (id: string, path: string) => call<void>("agent_file_reveal", { id, path }),
    /** What it may use on this device besides the pages (src-tauri/src/agents/device.rs). */
    device: (id: string) => call<DeviceAccess>("agent_device", { id }),
    /** Set what it may use on this device; returns it as kept. */
    setDevice: (id: string, access: DeviceAccess) => call<DeviceAccess>("agent_set_device", { id, access }),
    /** The credentials it needs, and whether each is connected on this device. */
    connections: (id: string) => call<AgentConnection[]>("agent_connections", { id }),
    /** It needs the credential `env` from now on, called `name`; as its own add_connection tool. */
    addConnection: (id: string, env: string, name: string) => call<void>("agent_add_connection", { id, env, name }),
    /** Keep `secret` for its connection `env` in this device's keychain; it never comes back to the window. */
    connect: (id: string, env: string, secret: string) => call<void>("agent_connect", { id, env, secret }),
    /** Forget its secret for `env` on this device. */
    disconnect: (id: string, env: string) => call<void>("agent_disconnect", { id, env }),
    /** It no longer needs `env`: out of its manifest, and out of this device's keychain. */
    removeConnection: (id: string, env: string) => call<void>("agent_remove_connection", { id, env }),
    /** Save an uploaded icon in the agent's `assets/`; returns `assets/<file>`. */
    addAsset: (id: string, file: File) => addAsset(file, { agent: id }),
    /** When its skill `skill` starts by itself, and what it's told then; no days: never. A new schedule runs on this device. */
    setSchedule: (id: string, skill: string, days: string[], times: string[], prompt = "") =>
      call<void>("agent_set_schedule", { id, skill, days, times, prompt }),
    /** Run the schedule of its skill `skill` on this device from now on. */
    takeSchedule: (id: string, skill: string) => call<void>("agent_take_schedule", { id, skill }),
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
