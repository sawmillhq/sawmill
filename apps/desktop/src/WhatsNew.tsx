import { Sparkles } from "lucide-react";
import { type Piece, releases, pieces } from "./releaseNotes.ts";

/** "What's New…": the release notes, newest first. */
export function WhatsNew({ onClose }: { onClose: () => void }) {
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div
        className="dialog shortcuts whats-new"
        role="dialog"
        aria-label="What's new"
        tabIndex={-1}
        ref={(el) => el?.focus()}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h2>
          <span className="dialog-icon" aria-hidden>
            <Sparkles size={16} />
          </span>
          What's new
        </h2>
        {releases.map((r) => (
          <section key={r.version}>
            <h3>
              Version {r.version}
              {r.date && <span className="whats-new-date"> · {r.date}</span>}
            </h3>
            <ul>
              {r.items.map((item) => (
                <ReleaseItem key={item} item={item} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

/** One line of release notes, with its **bold** and `code`. */
export function ReleaseItem({ item }: { item: string }) {
  return <li>{pieces(item).map(show)}</li>;
}

function show(piece: Piece, i: number) {
  if (piece.style === "bold") return <strong key={i}>{piece.text}</strong>;
  if (piece.style === "code") return <code key={i}>{piece.text}</code>;
  return piece.text;
}
