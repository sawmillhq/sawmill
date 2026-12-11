import { useState } from "react";
import { CircleArrowUp } from "lucide-react";
import { type AppUpdate, errorText, updates } from "./api.ts";
import { downloadShare, progressText, showUpdate, useAppUpdate, useUpdateShown } from "./appUpdates.ts";
import { log } from "./devlog.ts";
import { updateItems } from "./releaseNotes.ts";
import { ReleaseItem } from "./WhatsNew.tsx";

/**
 * A newer version: what's new in it, and updating to it. It's downloaded in
 * the background as soon as it's found, so "Update and restart" only has
 * to install it. While it downloads, the progress shows here and on the
 * sidebar's icon.
 */
export function UpdateDialog({ beforeRestart }: { beforeRestart: { current: () => Promise<void> } }) {
  const update = useAppUpdate();
  const shown = useUpdateShown();
  const [error, setError] = useState<string | null>(null);
  if (!shown || !update) return null;
  const close = () => {
    setError(null);
    showUpdate(false);
  };
  const { version, status } = update;
  const items = updateItems(version, update.notes);
  const restart = async () => {
    await beforeRestart.current();
    await updates.restart();
  };
  const install = async () => {
    setError(null);
    try {
      await updates.install();
    } catch (e) {
      // The update's status says why: failed, to download again.
      log("error", "ui", `Couldn't update: ${errorText(e)}`);
      return;
    }
    try {
      await restart();
    } catch (e) {
      log("error", "ui", `Couldn't restart to update: ${errorText(e)}`);
      setError(`Couldn't restart: ${errorText(e)}`);
    }
  };
  const retry = () => void updates.download().catch((e) => setError(errorText(e)));
  return (
    <div className="overlay" onMouseDown={close}>
      <div
        className="dialog shortcuts whats-new update-dialog"
        role="dialog"
        aria-label={`Version ${version}`}
        tabIndex={-1}
        ref={(el) => el?.focus()}
        onKeyDown={(e) => e.key === "Escape" && close()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h2>
          <span className="dialog-icon" aria-hidden>
            <CircleArrowUp size={16} />
          </span>
          {status.state === "ready" ? `Version ${version} is ready` : `Version ${version} is available`}
        </h2>
        <h3>What's new</h3>
        {items.length > 0 ? (
          <ul>
            {items.map((item) => (
              <ReleaseItem key={item} item={item} />
            ))}
          </ul>
        ) : (
          <p className="muted">This version came without release notes.</p>
        )}
        <div className="update-footer">
          <UpdateProgress status={status} />
          {status.state === "failed" && <p className="error small">{status.error}</p>}
          {error && <p className="error small">{error}</p>}
          <div className="row end">
            {status.state === "downloading" && (
              <button className="button" onClick={close}>
                Hide
              </button>
            )}
            {status.state === "failed" && (
              <>
                <button className="button" onClick={close}>
                  Later
                </button>
                <button className="button primary" onClick={retry}>
                  Try again
                </button>
              </>
            )}
            {status.state === "available" && (
              <>
                <button className="button" onClick={close}>
                  Later
                </button>
                <button className="button primary" onClick={() => void install()}>
                  Update and restart
                </button>
              </>
            )}
            {status.state === "ready" && (
              <>
                <button className="button" onClick={close}>
                  Later
                </button>
                <button className="button primary" onClick={() => void install()}>
                  Restart now
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** How far the download is, under the notes. */
function UpdateProgress({ status }: { status: AppUpdate["status"] }) {
  if (status.state === "ready") {
    return <p className="muted small">Installed. It runs from the next start.</p>;
  }
  if (status.state !== "downloading" && status.state !== "installing") return null;
  const share = downloadShare(status);
  return (
    <div className="update-progress">
      <progress value={share ?? undefined} max={1} aria-label="Download progress" />
      <span className="muted small">{progressText(status)}</span>
    </div>
  );
}
