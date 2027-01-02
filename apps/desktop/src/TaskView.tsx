// What Work's main pane holds under a task's top (TaskTop.tsx) when no
// conversation shows: the task's notes, which are its agent's to write,
// so they're only read here; or, for a task without a conversation on
// this device, how to start one.
import { useEffect } from "react";
import { CircleDashed, MessageSquarePlus } from "lucide-react";
import type { Reader } from "@sawmill/editor";
import { type ActivityRow, whoName } from "./activity.ts";
import type { ProjectSummary, TaskSummary } from "./api.ts";
import { imageUrl } from "./pageAssets.ts";
import { PageBody } from "./PageBody.tsx";
import type { Linkable } from "./pageLinks.tsx";
import { useTaskNotes } from "./taskNotes.ts";
import { useWorkspace } from "./workspace.ts";

interface TaskViewProps {
  /** A task of the workspace at hand. */
  task: TaskSummary;
  /** Its conversations on this device, the newest first (`taskChats`). */
  chats: ActivityRow[];
  projects: ProjectSummary[];
  /** Goes up when files changed on disk: its text is read again. */
  diskVersion: number;
  linkable: Linkable;
  reader: Reader;
  onNewChat: (start: { agent: string | null; task: string }) => void;
  onOpenLink: (href: string) => void;
  onError: (message: string) => void;
  /** It's on screen. */
  onLoaded?: () => void;
}

export function TaskView({ task, chats, projects, diskVersion, linkable, reader, onNewChat, onOpenLink, onError, onLoaded }: TaskViewProps) {
  useEffect(() => onLoaded?.(), [onLoaded]);
  const { workspace } = useWorkspace();
  const text = useTaskNotes(task.id, diskVersion);
  if (text === null) return null;
  if (text.trim()) {
    return (
      <article className="page task-notes" aria-label="Notes">
        <PageBody
          key={text}
          place={{ page: task.id }}
          linkable={linkable}
          onError={onError}
          markdown={text}
          readOnly
          reader={reader}
          onOpenLink={onOpenLink}
          imageSrc={(src) => imageUrl(workspace, task.id, src)}
        />
      </article>
    );
  }
  const who = { agent: task.project };
  return (
    <div className="empty">
      <span className="choice-icon tint-accent" aria-hidden>
        {chats.length ? <CircleDashed size={20} /> : <MessageSquarePlus size={20} />}
      </span>
      {chats.length ? (
        <>
          <h2>No notes</h2>
          <p>What its agent writes about this task shows here.</p>
        </>
      ) : (
        <>
          <h2>No conversation here yet</h2>
          <p>This task has no conversation on this device. Start one with {whoName(projects, who)} to work on it.</p>
          <button className="button primary" onClick={() => onNewChat({ agent: task.project, task: task.id })}>
            New chat
          </button>
        </>
      )}
    </div>
  );
}
