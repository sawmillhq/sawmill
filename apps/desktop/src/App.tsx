// The window: the workspace it shows (the one it was opened for, or the
// one last worked in) and the switch to another, or the welcome screen
// when there's none.
import { useCallback, useEffect, useRef, useState } from "react";
import { type WorkspaceEntry, type WorkspaceInfo, api, errorText, events } from "./api.ts";
import { showUpdate } from "./appUpdates.ts";
import { log } from "./devlog.ts";
import type { Mode } from "./modes.ts";
import { message } from "./Dialogs.tsx";
import { UpdateDialog } from "./UpdateDialog.tsx";
import { Welcome } from "./Welcome.tsx";
import { readLastWorkspace } from "./windowPlace.ts";
import { openedFor, runsSchedules, useWindows } from "./windows.ts";
import { WorkspaceView } from "./WorkspaceView.tsx";

export function App() {
  // Every workspace on this device, opened at start; null until then.
  const [workspaces, setWorkspaces] = useState<WorkspaceEntry[] | null>(null);
  // The workspace this window shows: the one it was opened for, or the one
  // last worked in (one that isn't open: the first that is).
  const [chosen, setChosen] = useState<string | null>(null);
  const windows = useWindows();

  // The mode the window shows (modes.ts), which another workspace opens in when switched to.
  const modeNow = useRef<Mode | null>(null);
  const [startMode, setStartMode] = useState<Mode | null>(null);
  // Saves the open page: before a restart into an update, or showing
  // another workspace. Set while one is open.
  const saveOpen = useRef(async () => {});
  // "Check for Updates…" in the app menu, also over the welcome screen.
  useEffect(() => {
    const unlisten = events.onUpdateChecked((report) =>
      report.available ? showUpdate() : void message(report.text, { title: report.title }),
    );
    return () => void unlisten.then((f) => f());
  }, []);

  useEffect(() => {
    const shown = api.windowList().then(openedFor, () => null);
    api.openWorkspaces().then(
      async (list) => {
        setChosen((await shown) ?? readLastWorkspace());
        setWorkspaces(list);
      },
      (e) => {
        log("error", "ui", `Couldn't open the workspaces: ${errorText(e)}`);
        setWorkspaces([]);
      },
    );
  }, []);

  const refresh = useCallback(async () => {
    const list = await api.listWorkspaces();
    setWorkspaces(list);
    return list;
  }, []);

  // A workspace just added shows in this window.
  const opened = useCallback(
    (w: WorkspaceInfo) => {
      setChosen(w.path);
      void refresh();
    },
    [refresh],
  );

  const open = workspaces?.flatMap((s) => (s.info ? [s.info] : [])) ?? [];
  const current = open.find((w) => w.path === chosen) ?? open[0];
  // Noted, so that another window asked for it comes forward rather than show it too.
  useEffect(() => {
    if (current) void api.windowShow(current.path).catch(() => {});
  }, [current?.path]);
  // Another workspace in this window, after the open page is saved; one
  // that another window shows brings that window forward instead.
  const switchTo = async (path: string) => {
    await saveOpen.current();
    if (!(await api.windowShow(path).catch(() => false))) return;
    setStartMode(modeNow.current);
    setChosen(path);
  };

  if (!workspaces) return <div className="splash" />;
  return (
    <>
      {current ? (
        <WorkspaceView
          // Each workspace starts afresh in the window, with its own tabs and lists.
          key={current.path}
          current={current}
          workspaces={workspaces}
          setWorkspaces={setWorkspaces}
          refresh={refresh}
          onAdded={opened}
          onSwitch={(path) => void switchTo(path)}
          scheduleAll={runsSchedules(windows)}
          saveOpen={saveOpen}
          startMode={startMode}
          modeNow={modeNow}
        />
      ) : (
        <Welcome onOpened={opened} />
      )}
      <UpdateDialog beforeRestart={saveOpen} />
    </>
  );
}
