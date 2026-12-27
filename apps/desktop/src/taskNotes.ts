// What a task's agents wrote in it: the text of its page (tasks-design.md,
// "The idea"), which only they write.
import { useEffect, useState } from "react";
import { useWorkspace } from "./workspace.ts";

/** The text of task `task`; null until it's read. Read again as `diskVersion` goes up. */
export function useTaskNotes(task: string, diskVersion: number): string | null {
  const api = useWorkspace();
  const [read, setRead] = useState<{ task: string; text: string } | null>(null);
  useEffect(() => {
    let current = true;
    const keep = (text: string) => current && setRead({ task, text });
    api.readPage(task).then((page) => keep(page.body), () => keep(""));
    return () => void (current = false);
  }, [api.workspace, task, diskVersion]);
  return read?.task === task ? read.text : null;
}
