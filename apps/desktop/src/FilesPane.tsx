// An agent's files in the side pane, in developer mode (product-design.md,
// "Developer mode"), opened from its page. It starts as the tree of the
// agent's folder, with a search and "Expand all"; a file opens in the same
// pane, read only (FileView.tsx), and the breadcrumbs at the top lead
// back; its bar saves a copy or shows it in Finder. It can fill the window
// beside the sidebar, over the agent's page, and go back beside it. The backend
// lists the folder and reads a file (src-tauri/src/agents/files.rs), both
// again when files change on disk.
import { type ReactNode, useEffect, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { Bot, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Download, FolderOpen, Maximize2, Minimize2, Search as SearchIcon, X } from "lucide-react";
import type { AgentFileContent, AgentFileEntry } from "./agentApi.ts";
import { foldersOf, nameOf, openableFolders, sizeLabel, visibleEntries } from "./agentFiles.ts";
import { fileIcon, folderIcon } from "./fileIcons.ts";
import { failed } from "./api.ts";
import { showInFolderLabel } from "./fileManager.ts";
import { FileView } from "./FileView.tsx";
import { Resizer } from "./Resizer.tsx";
import { SIDE_PAGE_WIDTH } from "./sidebarLayout.ts";
import { typing } from "./SidePage.tsx";
import type { Slide } from "./slide.ts";
import { useSpace } from "./space.ts";
import { PaneTitleBar } from "./TitleBar.tsx";
import { Waiting } from "./Waiting.tsx";

/** A file's or folder's picture, in colour (fileIcons.ts). */
function Picture({ icon }: { icon: string }) {
  const src = pictures?.[icon];
  return src ? <img className="file-icon" src={src} alt="" aria-hidden draggable={false} /> : <span className="file-icon" />;
}

// The pictures (about 220 KB) load when the pane first opens, not with the window.
let pictures: Record<string, string> | null = null;
let loading: Promise<unknown> | null = null;

/** Whether the pictures are there; renders again once they are. */
function usePictures(): boolean {
  const [ready, setReady] = useState(!!pictures);
  useEffect(() => {
    if (ready) return;
    let current = true;
    loading ??= import("virtual:file-icons").then((m) => (pictures = m.default));
    void loading.then(() => current && setReady(true));
    return () => {
      current = false;
    };
  }, [ready]);
  return ready;
}

const FileIcon = ({ name }: { name: string }) => <Picture icon={fileIcon(name)} />;

export function FilesPane({
  agent,
  name,
  slide,
  width,
  onResize,
  diskVersion,
  onError,
  onClose,
}: {
  agent: string;
  /** The agent's name, where the breadcrumbs start. */
  name: string;
  slide: Slide<HTMLElement>;
  /** The width asked for, the side page's; the window can make it narrower. */
  width: number;
  onResize: (width: number) => void;
  diskVersion: number;
  onError: (message: string) => void;
  onClose: () => void;
}) {
  const agents = useSpace().agents;
  usePictures();
  const [entries, setEntries] = useState<AgentFileEntry[] | null>(null);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState("");
  const [file, setFile] = useState<string | null>(null);
  const [content, setContent] = useState<AgentFileContent | null>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    agents.files(agent).then(setEntries, (e) => onError(failed("list the agent's files", e)));
  }, [agents, agent, diskVersion, onError]);
  // The open file is gone after a change on disk: back to the tree.
  const shownFile = file && entries?.some((entry) => entry.path === file && !entry.folder) ? file : null;
  useEffect(() => {
    setContent(null);
    if (!shownFile) return;
    let current = true;
    agents.file(agent, shownFile).then(
      (read) => current && setContent(read),
      (e) => current && onError(failed(`read ${shownFile}`, e)),
    );
    return () => {
      current = false;
    };
  }, [agents, agent, shownFile, diskVersion, onError]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !typing()) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  /** Back to the tree, with `folder` and the folders it's in open. */
  const showFolder = (folder: string | null) => {
    setFile(null);
    if (folder) setOpen(new Set([...open, ...foldersOf(folder), folder]));
  };
  const crumbs = shownFile ? foldersOf(shownFile) : [];
  const saveCopy = async (path: string) => {
    try {
      const dest = await save({ title: "Save a copy", defaultPath: nameOf(path) });
      if (dest) await agents.saveFile(agent, path, dest);
    } catch (e) {
      onError(failed(`save a copy of ${nameOf(path)}`, e));
    }
  };
  const reveal = (path: string) => agents.revealFile(agent, path).catch((e) => onError(failed(`show ${nameOf(path)}`, e)));

  return (
    <aside
      ref={slide.ref}
      className={"pane-side side-page files-pane" + (wide ? " files-wide" : "") + (slide.closing ? " closing" : "")}
      aria-label="Files in the side pane"
      inert={slide.closing}
    >
      <div className="pane-clip">
        <div className="pane-content">
          <PaneTitleBar
            title={
              <nav className="breadcrumb" aria-label="Where the file is">
                <button className={"breadcrumb-item" + (shownFile ? "" : " current")} title={`${name}'s files`} onClick={() => showFolder(null)}>
                  <Bot size={14} aria-hidden />
                  <span className="breadcrumb-title">{name}</span>
                </button>
                {crumbs.map((folder) => (
                  <Crumb key={folder} label={nameOf(folder)} icon={<Picture icon={folderIcon(nameOf(folder), true)} />} onClick={() => showFolder(folder)} />
                ))}
                {shownFile && <Crumb label={nameOf(shownFile)} icon={<FileIcon name={shownFile} />} current />}
              </nav>
            }
          >
            {shownFile && (
              <>
                <button className="icon-button" title="Save a copy…" aria-label="Save a copy" onClick={() => void saveCopy(shownFile)}>
                  <Download size={15} />
                </button>
                <button className="icon-button" title={showInFolderLabel()} aria-label={showInFolderLabel()} onClick={() => void reveal(shownFile)}>
                  <FolderOpen size={15} />
                </button>
              </>
            )}
            <button
              className="icon-button"
              title={wide ? "Back beside the page" : "Fill the window"}
              aria-label={wide ? "Back beside the page" : "Fill the window"}
              onClick={() => setWide(!wide)}
            >
              {wide ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
            <button className="icon-button" title="Close the files (Esc)" aria-label="Close the files" onClick={onClose}>
              <X size={16} />
            </button>
          </PaneTitleBar>
          <div className="side-page-scroll files-pane-scroll">
            {!entries ? (
              <Waiting />
            ) : shownFile ? (
              <FileView path={shownFile} content={content} />
            ) : (
              <Tree entries={entries} open={open} setOpen={setOpen} query={query} setQuery={setQuery} onFile={setFile} />
            )}
          </div>
        </div>
      </div>
      {!wide && <Resizer edge="left" label="Resize the side pane" width={width} limits={SIDE_PAGE_WIDTH} onResize={onResize} />}
    </aside>
  );
}

function Crumb({ label, icon, current, onClick }: { label: string; icon: ReactNode; current?: boolean; onClick?: () => void }) {
  return (
    <>
      <ChevronRight size={13} className="breadcrumb-sep" aria-hidden />
      <button className={"breadcrumb-item" + (current ? " current" : "")} title={label} aria-current={current ? "page" : undefined} onClick={onClick}>
        {icon}
        <span className="breadcrumb-title">{label}</span>
      </button>
    </>
  );
}

function Tree({
  entries,
  open,
  setOpen,
  query,
  setQuery,
  onFile,
}: {
  entries: AgentFileEntry[];
  open: Set<string>;
  setOpen: (open: Set<string>) => void;
  query: string;
  setQuery: (query: string) => void;
  onFile: (path: string) => void;
}) {
  const openable = openableFolders(entries);
  const allOpen = openable.length > 0 && openable.every((folder) => open.has(folder));
  const searching = !!query.trim();
  const rows = visibleEntries(entries, open, query);
  return (
    <div className="files-tree">
      <div className="files-tools">
        <label className="files-search">
          <SearchIcon size={14} aria-hidden />
          <input
            className="input"
            placeholder="Search files"
            aria-label="Search files"
            value={query}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            {...{ writingsuggestions: "false" }}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.preventDefault();
                setQuery("");
              }
            }}
          />
        </label>
        <button
          className="icon-button"
          title={allOpen ? "Collapse all folders" : "Expand all folders"}
          aria-label={allOpen ? "Collapse all folders" : "Expand all folders"}
          disabled={searching || openable.length === 0}
          onClick={() => setOpen(new Set(allOpen ? [] : openable))}
        >
          {allOpen ? <ChevronsDownUp size={15} /> : <ChevronsUpDown size={15} />}
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="muted files-empty">{searching ? "No file has that in its name." : "The agent's folder is empty."}</p>
      ) : (
        <ul className="files-list" aria-label="Files">
          {rows.map((entry) => {
            const depth = entry.path.split("/").length - 1;
            const name = nameOf(entry.path);
            const expanded = searching || open.has(entry.path);
            const toggle = () => {
              const next = new Set(open);
              if (!next.delete(entry.path)) next.add(entry.path);
              setOpen(next);
            };
            return (
              <li key={entry.path}>
                <button
                  className="file-row"
                  style={{ paddingLeft: 6 + depth * 14 }}
                  aria-expanded={entry.folder && !entry.runtime ? expanded : undefined}
                  disabled={entry.runtime || (entry.folder && searching)}
                  title={entry.runtime ? "Installed packages or build output, on this device only" : entry.path}
                  onClick={() => (entry.folder ? toggle() : onFile(entry.path))}
                >
                  {entry.folder && !entry.runtime ? (
                    expanded ? (
                      <ChevronDown size={14} aria-hidden />
                    ) : (
                      <ChevronRight size={14} aria-hidden />
                    )
                  ) : (
                    <span className="file-row-chevron" />
                  )}
                  {entry.folder ? <Picture icon={folderIcon(name, expanded && !entry.runtime)} /> : <FileIcon name={name} />}
                  <span className="file-row-name">{name}</span>
                  {!entry.folder && <span className="file-row-size">{sizeLabel(entry.size)}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
