// Which workspace a part of the window shows: the page area, the chat and the
// developer panel work on the workspace of the open page.
import { createContext, useContext } from "react";
import { type WorkspaceApi, workspaceApi } from "./api.ts";

/** The folder of the workspace below it (`WorkspaceInfo.path`). */
export const WorkspaceContext = createContext<string | null>(null);

/** The API of the workspace this part of the window shows. */
export function useWorkspace(): WorkspaceApi {
  const workspace = useContext(WorkspaceContext);
  if (!workspace) throw new Error("Not inside a workspace");
  return workspaceApi(workspace);
}
