// The window's dialogs over a workspace: search (⌘K), the keyboard
// shortcuts, Settings, What's New and the Trash. One shows at a time.
import { useEffect, useState } from "react";
import type { WorkspaceInfo } from "./api.ts";
import { Search } from "./Search.tsx";
import type { SearchAction, SearchWorkspace } from "./search.ts";
import { Settings, type SettingsSection } from "./Settings.tsx";
import { ShortcutsHelp } from "./ShortcutsHelp.tsx";
import { TrashView } from "./TrashView.tsx";
import { WhatsNew } from "./WhatsNew.tsx";
import { WorkspaceContext } from "./workspace.ts";

type Dialog = "search" | "shortcuts" | "settings" | "whatsNew" | "trash";

/** The dialog that shows, if any. `aiVersion` counts the times Settings closed: another AI may have been connected. */
export function useWindowDialogs() {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [settingsSection, setSettingsSection] = useState<SettingsSection | undefined>();
  const [aiVersion, setAiVersion] = useState(0);
  useEffect(() => {
    if (dialog === "settings") return () => setAiVersion((n) => n + 1);
  }, [dialog]);
  return {
    dialog,
    setDialog,
    settingsSection,
    aiVersion,
    openSettings: (section?: SettingsSection) => {
      setSettingsSection(section);
      setDialog("settings");
    },
  };
}

export function WindowDialogs({
  dialogs: { dialog, setDialog, settingsSection },
  workspace,
  searched,
  devPanel,
  onSearch,
  onRestored,
  onWorkspaceChange,
  onWorkspacesChange,
  onError,
}: {
  dialogs: ReturnType<typeof useWindowDialogs>;
  workspace: WorkspaceInfo;
  searched: SearchWorkspace;
  devPanel: boolean;
  onSearch: (action: SearchAction) => void;
  /** Something came back from the Trash: a chat, or a page or project. */
  onRestored: (chat: boolean) => void;
  onWorkspaceChange: (w: WorkspaceInfo) => void;
  onWorkspacesChange: Parameters<typeof Settings>[0]["onWorkspacesChange"];
  onError: (message: string | null) => void;
}) {
  const close = () => setDialog(null);
  switch (dialog) {
    case "search":
      return <Search workspace={searched} onAction={onSearch} onClose={close} />;
    case "whatsNew":
      return <WhatsNew onClose={close} />;
    case "trash":
      return <TrashView workspace={workspace.path} onRestored={(item) => onRestored(item.kind === "chat")} onError={onError} onClose={close} />;
    case "shortcuts":
      return <ShortcutsHelp devPanel={devPanel} onClose={close} />;
    case "settings":
      return (
        <WorkspaceContext.Provider value={workspace.path}>
          <Settings
            section={settingsSection}
            workspace={workspace}
            onWorkspaceChange={onWorkspaceChange}
            onWorkspacesChange={onWorkspacesChange}
            onShowShortcuts={() => setDialog("shortcuts")}
            onClose={close}
          />
        </WorkspaceContext.Provider>
      );
    default:
      return null;
  }
}
