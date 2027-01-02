import { save } from "@tauri-apps/plugin-dialog";
import { Plus } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { PageEditor, Reader } from "@sawmill/editor";
import { type ReactNode, type Ref, useContext, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  type Conflict,
  type Page,
  type PageDisplay,
  type PageProperties as Properties,
  errorText,
  failed,
} from "./api.ts";
import { ConflictPanel } from "./ConflictPanel.tsx";
import { DatabasePageView } from "./DatabasePageView.tsx";
import { log } from "./devlog.ts";
import { PageBody } from "./PageBody.tsx";
import { PageIconControl, usePageIcon } from "./IconPicker.tsx";
import { PageProperties, type PropertyActions } from "./PageProperties.tsx";
import { PageSaver } from "./pageSaver.ts";
import { assetPath, imageUrl, isPageOpen, openPageView } from "./pageAssets.ts";
import type { Linkable } from "./pageLinks.tsx";
import { Backlinks } from "./Backlinks.tsx";
import { RowPages } from "./RowPages.tsx";
import { PagesArt } from "./Graphics.tsx";
import { WorkspaceContext, useWorkspace } from "./workspace.ts";
import { Waiting } from "./Waiting.tsx";
import { keepPlace } from "./pageScroll.ts";
import { renamedColors, renamedOptions, withChoice } from "./databases.ts";

export interface PageViewHandle {
  /** Write unsaved edits (title and body). */
  flush(): Promise<void>;
  /** Move the page to the Trash. */
  remove(): Promise<void>;
  /** Put the keyboard in its title, all of it selected. */
  rename(): void;
}

interface PageViewProps {
  id: string;
  /** Changes whenever files changed on disk. */
  diskVersion: number;
  /** Text to select and scroll to once the page loads (opened from a search). */
  reveal?: string | null;
  onOpenLink: (href: string) => void;
  onRenamed: () => void;
  /** The title as it's typed (or changed on disk), before the page list has it. */
  onTitleChange?: (title: string) => void;
  /** How the page is shown, as App has it (null until the page reports it). */
  display: PageDisplay | null;
  /** The page's display options as read from disk (on load, and when changed elsewhere). */
  onDisplay: (display: PageDisplay) => void;
  /** The page was read (or couldn't be). */
  onLoaded?: () => void;
  onDeleted: () => void;
  /** Left after it was changed here: a skill's project gets its line written again. */
  onLeftChanged?: () => void;
  /** A skill: the line the AI wrote on what its agent does, shown under the title. */
  about?: string;
  /** What a skill shows under that: its schedule. */
  top?: ReactNode;
  /** A task's page: its name is in the task's header (TaskHead.tsx), so the page shows its text only. */
  bare?: boolean;
  onError: (message: string) => void;
  /** Open another page: a database's row, from a database page. */
  onOpenPage: (id: string) => void;
  /** Open a database's row beside its database page, in the side pane; without it, rows open in place. */
  onPeekPage?: (id: string) => void;
  /** Who is reading: their own versions in a conflict block say "You". */
  reader: Reader;
  /** What "[[" links to. */
  linkable: Linkable;
  ref?: Ref<PageViewHandle>;
}

/** Loads the page, then hands over to the editor once it has the body, or to the database page. */
/** Library's main pane with no page open: one to pick, or the first to start. */
export function NoPage({ hasPages, onNew }: { hasPages: boolean; onNew: () => void }) {
  return (
    <div className="empty">
      <PagesArt />
      <h2>{hasPages ? "Pick up where you left off" : "A fresh, empty workspace"}</h2>
      <p>{hasPages ? "Choose a page on the left, or start a new one." : "Start your first page: notes, plans, anything."}</p>
      <button className="button primary" onClick={onNew}>
        <Plus size={15} aria-hidden /> New page
      </button>
    </div>
  );
}

export function PageView(props: PageViewProps) {
  const [page, setPage] = useState<Page | null>(null);
  const { id, onError, onRenamed, onLoaded } = props;
  const api = useWorkspace();
  useEffect(() => {
    let cancelled = false;
    api
      .readPage(id)
      .then((p) => {
        if (cancelled) return;
        setPage(p);
        // Front matter became the title: the sidebar should show it.
        if (p.metaChanged) onRenamed();
      })
      .catch((e) => onError(failed("open the page", e)))
      .finally(() => onLoaded?.());
    return () => {
      cancelled = true;
    };
    // Not on onRenamed: it only rereads the page list, so a new one needn't reload the page.
  }, [api, id, onError]);
  // The same object until the page is read again: the views redo their
  // setup when it changes.
  const database = useMemo(() => page?.database && { ...page, database: page.database }, [page]);
  if (!page)
    return (
      <div className="page">
        <Waiting />
      </div>
    );
  if (database) return <DatabasePageView {...props} initial={database} />;
  return <LoadedPage {...props} initial={page} />;
}

function LoadedPage({ id, initial, diskVersion, reveal, onOpenLink, onRenamed, onTitleChange, display, onDisplay, onDeleted, onLeftChanged, about, top, bare, onError, reader, linkable, ref }: PageViewProps & { initial: Page }) {
  const [title, setTitle] = useState(initial.title);
  const shown = display ?? initial.display;
  // Shown, not edited: its title, icon and text, once it's locked from its menu.
  const readOnly = shown.locked === "on";
  // The conflict blocks in the file, and how many the editor shows as blocks right now.
  const [conflicts, setConflicts] = useState<Conflict[]>(initial.conflicts);
  const [conflictsInPage, setConflictsInPage] = useState(0);
  // The file holds a conflict the editor can't show as a block (one inside
  // a code block, say): list them all above the page instead.
  const [listConflicts, setListConflicts] = useState(false);
  const [properties, setProperties] = useState<Properties | null>(initial.row?.properties ?? null);
  const pageIcon = usePageIcon(id, initial.icon, { onSaved: onRenamed, onError });
  const [notice, setNotice] = useState<string | null>(null);
  // A save problem the saver is retrying. Shown only if it lasts.
  const [problem, setProblem] = useState<string | null>(null);
  const [showProblem, setShowProblem] = useState(false);
  useEffect(() => {
    if (!problem) return setShowProblem(false);
    const timer = setTimeout(() => setShowProblem(true), 5000);
    return () => clearTimeout(timer);
  }, [problem]);
  const [busy, setBusy] = useState(false);
  const titleSaved = useRef(initial.title);
  const titleInput = useRef<HTMLInputElement>(null);
  const editorRef = useRef<PageEditor | null>(null);
  const api = useWorkspace();
  const article = useRef<HTMLElement>(null);
  // Where the page is scrolled to, noted while it shows (pageScroll.ts).
  const stopKeepingPlace = useRef<(() => void) | null>(null);
  // Before the next page replaces it: that moves the scroller.
  useLayoutEffect(() => () => stopKeepingPlace.current?.(), []);

  // Whether its text was written here, and what to do after it's left so.
  const wrote = useRef(false);
  const left = useRef(onLeftChanged);
  left.current = onLeftChanged;
  const [saver] = useState(
    () =>
      new PageSaver({
        base: initial.body,
        write: async (base, body) => {
          const result = await api.writePage(id, base, body);
          if (result.status !== "gone") wrote.current = true;
          return result;
        },
        log: (message) => log("debug", "save", `Page ${id}: ${message}`),
        onEvent: (event) => {
          switch (event.kind) {
            case "conflicts": {
              // The page was just written or loaded, so the editor shows what the file holds.
              const editor = editorRef.current;
              setConflicts(event.conflicts);
              setListConflicts(!!editor && event.conflicts.length > editor.conflicts.length);
              break;
            }
            case "gone":
              log("warn", "save", `Page ${id} was deleted on another device while open`);
              setNotice("This page was deleted on another device. Your latest edits weren't saved.");
              break;
            case "saved":
              setProblem(null);
              break;
            case "problem":
              setProblem((now) => now ?? event.message);
              break;
          }
        },
      }),
  );

  const saveTitle = async () => {
    const next = titleInput.current?.value ?? title;
    if (next === titleSaved.current) return;
    titleSaved.current = next;
    try {
      await api.renamePage(id, next);
      onRenamed();
    } catch (e) {
      onError(failed("rename the page", e));
    }
  };

  useImperativeHandle(ref, () => ({
    flush: async () => {
      await Promise.all([saver.flush(), saveTitle()]);
    },
    remove,
    rename: () => {
      titleInput.current?.focus();
      titleInput.current?.select();
    },
  }));

  useEffect(() => {
    log("info", "ui", `Opened page ${id} (${initial.body.length} chars, ${initial.conflicts.length} conflicts)`);
    onDisplay(initial.display);
  }, [id, initial]);

  // Save edits when leaving the page. Once no view shows it any more, its
  // undo history is gone, so the files it no longer links to can go too.
  const workspace = useContext(WorkspaceContext);
  useEffect(() => {
    const key = `${workspace}\n${id}`;
    const close = openPageView(key);
    return () => {
      close();
      void saver
        .flush()
        .then(() => {
          if (wrote.current) left.current?.();
          return isPageOpen(key) ? undefined : api.removeUnusedPageAssets(id);
        })
        .catch((e) => log("warn", "save", `Couldn't remove unused files of page ${id}: ${errorText(e)}`));
    };
  }, [saver]);

  // Files changed on disk: reread this page.
  const firstDiskVersion = useRef(diskVersion);
  useEffect(() => {
    if (diskVersion === firstDiskVersion.current) return;
    let cancelled = false;
    api
      .readPage(id)
      .then(async (page) => {
        if (cancelled) return;
        await saver.refresh(page);
        onDisplay(page.display);
        setProperties(page.row?.properties ?? null);
        pageIcon.reread(page.icon);
        if (document.activeElement !== titleInput.current && page.title !== titleSaved.current) {
          titleSaved.current = page.title;
          setTitle(page.title);
          onTitleChange?.(page.title);
        }
      })
      .catch(() => {}); // deleted: the page list update closes this view
    return () => {
      cancelled = true;
    };
  }, [diskVersion, id, saver]);

  // A new page starts with its title focused.
  useEffect(() => {
    if (!initial.title && !initial.body && !bare) titleInput.current?.focus();
  }, [initial]);

  const keep = async (index: number, version: number) => {
    setBusy(true);
    try {
      await saver.flush();
      await saver.loaded(await api.resolveConflict(id, index, version));
    } catch (e) {
      onError(failed("keep that version", e));
    } finally {
      setBusy(false);
    }
  };

  /** Show a property edit at once, save it, then read the properties back from disk. */
  const editProperties = async <T,>(local: ((p: Properties) => Properties) | null, save: () => Promise<T>) => {
    if (local) setProperties((p) => p && local(p));
    try {
      return await save();
    } catch (e) {
      onError(failed("save the properties", e));
      return null;
    } finally {
      await api
        .readPage(id)
        .then((page) => setProperties(page.row?.properties ?? null))
        .catch(() => {});
    }
  };

  const propertyActions: PropertyActions = {
    add: (name) => editProperties(null, () => api.addProperty(id, name, "text")),
    update: (key, change) =>
      void editProperties(
        (p) => ({ ...p, columns: p.columns.map((c) => (c.id === key ? { ...c, ...change } : c)) }),
        () => api.updateProperty(id, key, change),
      ),
    remove: (key) =>
      void editProperties(
        (p) => ({ ...p, columns: p.columns.filter((c) => c.id !== key) }),
        () => api.deleteProperty(id, key),
      ),
    set: (key, value) =>
      void editProperties(
        (p) => {
          const values = { ...p.values };
          if (value === null) delete values[key];
          else values[key] = value;
          return { ...p, values };
        },
        () => api.setProperty(id, key, value),
      ),
    changeOption: (key, option, to) =>
      void editProperties(
        (p) => {
          const value = withChoice(p.values[key], option, to);
          const values = { ...p.values };
          if (value === undefined) delete values[key];
          else values[key] = value;
          const columns = p.columns.map((c) =>
            c.id === key
              ? { ...c, options: renamedOptions(c.options, option, to), colors: renamedColors(c.colors, option, to) }
              : c,
          );
          return { ...p, columns, values };
        },
        async () => {
          if (initial.row) await api.db.changeOption(initial.row.database, key, option, to);
        },
      ),
    setOptionColor: (key, option, color) =>
      void editProperties(
        (p) => ({
          ...p,
          columns: p.columns.map((c) => {
            if (c.id !== key) return c;
            const { [option]: _, ...colors } = c.colors;
            return { ...c, colors: color === null ? colors : { ...colors, [option]: color } };
          }),
        }),
        async () => {
          if (initial.row) await api.db.setOptionColor(initial.row.database, key, option, color);
        },
      ),
    onError,
  };

  const addImage = async (file: File) => {
    try {
      return await api.addPageAsset(id, file);
    } catch (e) {
      onError(failed("add the file", e));
      throw e;
    }
  };

  // An image in the page is copied where the person chooses; one on the web opens in the browser.
  const downloadImage = async (src: string) => {
    const path = assetPath(id, src);
    try {
      if (path === null) {
        if (/^https?:/i.test(src)) await openUrl(src);
        return;
      }
      const dest = await save({ title: "Download image", defaultPath: path.split("/").pop() });
      if (dest) await api.savePageAsset(`pages/${path}`, dest);
    } catch (e) {
      onError(`Couldn't download the image: ${errorText(e)}`);
    }
  };

  // To the Trash, without asking: it can be restored from there, with what was typed last.
  const remove = async () => {
    try {
      await Promise.all([saver.flush(), saveTitle()]);
      await api.deletePage(id);
      onDeleted();
    } catch (e) {
      onError(failed("move the page to the Trash", e));
    }
  };

  return (
    <article
      ref={article}
      className={"page" + (bare ? " page-bare" : "")}
      data-width={shown.width ?? undefined}
      data-text-size={shown.textSize ?? undefined}
    >
      {notice && <div className="banner banner-warn">{notice}</div>}
      <PageIconControl page={id} icon={pageIcon.icon} onChange={pageIcon.change} readOnly={readOnly} />
      <header className="page-header">
        <input
          ref={titleInput}
          className="page-title"
          placeholder="Untitled"
          value={title}
          aria-label="Page title"
          readOnly={readOnly}
          onChange={(e) => {
            setTitle(e.target.value);
            onTitleChange?.(e.target.value);
          }}
          onBlur={() => void saveTitle()}
          onKeyDown={(e) => {
            // Enter or Esc: on to the text.
            if (e.key === "Enter" || e.key === "Escape") {
              e.preventDefault();
              void saveTitle();
              (document.querySelector(".page-editor .ProseMirror") as HTMLElement | null)?.focus();
            }
          }}
        />
        {showProblem && (
          <span className="save-problem" title={problem ?? undefined}>
            Not saved yet
          </span>
        )}
      </header>
      {about && (
        <p className="page-about muted" title="Written by the AI after a skill changes">
          {about}
        </p>
      )}
      {top}
      {properties && <PageProperties properties={properties} database={initial.row?.name ?? ""} actions={propertyActions} />}
      <ConflictPanel
        conflicts={conflicts}
        inPage={conflictsInPage}
        listed={listConflicts}
        reader={reader}
        busy={busy}
        onKeep={(i, v) => void keep(i, v)}
        onShow={() => editorRef.current?.showConflict()}
      />
      <PageBody
        place={{ page: id }}
        linkable={linkable}
        onError={onError}
        markdown={initial.body}
        reader={reader}
        onReady={(editor: PageEditor) => {
          editorRef.current = editor;
          setConflictsInPage(editor.conflicts.length);
          setListConflicts(initial.conflicts.length > editor.conflicts.length);
          // After those: a newer version that arrived meanwhile is shown now, and counts instead.
          saver.attach(editor);
          // Opened from a search: at what was found. Otherwise where it was left.
          const found = !!reveal && editor.commands.find(reveal);
          const scroller = article.current?.closest<HTMLElement>(".main-scroll, .side-page-scroll");
          if (scroller) stopKeepingPlace.current = keepPlace(scroller, `${api.workspace}\n${id}`, !found);
          if (found) editor.view.focus();
        }}
        onChange={(editor: PageEditor) => {
          saver.changed();
          setConflictsInPage(editor.conflicts.length);
        }}
        onOpenLink={onOpenLink}
        imageSrc={(src) => imageUrl(api.workspace, id, src)}
        addImage={addImage}
        downloadImage={(src) => void downloadImage(src)}
        readOnly={readOnly}
      />
      {(properties || linkable.pages.some((p) => p.id === id && p.project)) && <RowPages row={id} pages={linkable.pages} onOpenLink={onOpenLink} />}
      <Backlinks to={{ page: id }} diskVersion={diskVersion} linkable={linkable} onOpenLink={onOpenLink} />
    </article>
  );
}
