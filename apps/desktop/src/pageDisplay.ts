// How the page open in the main pane is shown (text size, width): read from
// the page as it loads, and changed from its menu in the title bar, which
// saves it in the page's workspace.
import { useCallback, useState } from "react";
import { type PageDisplay, type PageDisplayKey, failed, workspaceApi } from "./api.ts";

/**
 * For `page` (null: none open) in `workspace`: `display`, its options once it
 * has loaded; `onDisplay`, stable for the page, for its view to report
 * them; `change`, which shows a change at once and takes it back when it
 * can't be saved.
 */
export function usePageDisplay(workspace: string, page: string | null, setError: (message: string) => void) {
  const [shown, setShown] = useState<{ id: string; display: PageDisplay } | null>(null);
  const onDisplay = useCallback((d: PageDisplay) => page && setShown({ id: page, display: d }), [page]);
  const change = async <K extends PageDisplayKey>(key: K, value: PageDisplay[K]) => {
    if (!page || shown?.id !== page) return;
    const before = shown.display;
    setShown({ id: page, display: { ...before, [key]: value } });
    try {
      await workspaceApi(workspace).setPageDisplay(page, key, value);
    } catch (e) {
      setShown((now) => (now?.id === page ? { id: page, display: before } : now));
      setError(failed("change how the page is shown", e));
    }
  };
  return { display: shown && shown.id === page ? shown.display : null, onDisplay, change };
}
