// A section at the bottom of a page ("Pages inside", "Linked from …") that
// folds by its heading. Whether it's open is kept on this device, per kind
// of section, so a section folded once stays folded on every page.
import type { ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { devicePref } from "./devicePref.ts";

const open = {
  inside: devicePref("sawmill.section.inside", (s) => (s === "closed" ? "closed" : "open"), () => {}),
  links: devicePref("sawmill.section.links", (s) => (s === "closed" ? "closed" : "open"), () => {}),
};

export function PageSection({ kind, className, label, heading, children }: {
  /** Which kind of section: each kind is folded or not on its own. */
  kind: keyof typeof open;
  className: string;
  label: string;
  heading: string;
  children: ReactNode;
}) {
  const pref = open[kind];
  const shown = pref.use() === "open";
  return (
    <section className={"backlinks " + className} aria-label={label}>
      <h2 className="backlinks-heading">
        <button type="button" aria-expanded={shown} onClick={() => pref.set(shown ? "closed" : "open")}>
          {shown ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
          {heading}
        </button>
      </h2>
      {shown && children}
    </section>
  );
}
