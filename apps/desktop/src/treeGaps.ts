// Where a row dragged into the gap between two rows of a tree lands, as in
// Notion's sidebar. The gap is one place, whether the pointer is at the
// bottom of the row above or the top of the one below, and it's at the
// level of the rows around it. At the end of a list (the row below is
// further out) it takes the page out of that list: one level just below
// the list's last row, and on to the level of the row below lower down.
// A page of that list put in another place in it is only reordered: it
// stays in the list, unless the pointer moves left. Moving far to the
// right goes one level in: into the list above, or under the row above.

/** A row of the tree as the sidebar shows it. */
export interface GapRow {
  id: string;
  depth: number;
  /** The page it's under; null for the top level (or a project's skills). */
  parent: string | null;
}

/**
 * What a gap means: after `after` (null: first) among the pages under
 * `parent`, at `depth`; or with `inside`, under that page (the row above),
 * last among the pages nobody arranged.
 */
export interface GapLevel {
  parent: string | null;
  after: string | null;
  depth: number;
  inside?: string;
}

/** How far right, or left, of where the drag started the pointer goes to go one level in, or out. */
const SIDEWAYS = 40;

/** Which way the pointer went from `startX` to `x`: -1 far left, 1 far right, 0 neither. */
export function sideways(x: number, startX: number): -1 | 0 | 1 {
  return x - startX >= SIDEWAYS ? 1 : x - startX <= -SIDEWAYS ? -1 : 0;
}

/**
 * The gap below the rows `above` (in display order, the one just above it
 * last) and above `below` (null at the end of the tree), for the row
 * `dragged`. `lower`: the pointer is in the lower part of the gap (the top
 * of the row below, or below the last row); `side`: it went far left or
 * right.
 */
export function gapLevel(
  above: GapRow[],
  below: GapRow | null,
  dragged: GapRow | null,
  lower: boolean,
  side: -1 | 0 | 1,
): GapLevel {
  const last = above[above.length - 1];
  if (!last) return { parent: below?.parent ?? null, after: null, depth: below?.depth ?? 0 };
  // The row below is the first one under the row above: first there.
  if (below && below.depth > last.depth) return { parent: last.id, after: null, depth: last.depth + 1 };
  // The row above, or the page it's under, at each level the gap ends a list of.
  const at = (depth: number) => {
    const row = [...above].reverse().find((r) => r.depth <= depth);
    return row?.depth === depth ? row : undefined;
  };
  const outer = below?.depth ?? 0;
  let level = lower ? outer : Math.max(outer, last.depth - 1);
  // The end of the dragged page's own list, below a page other than itself: reordered, it stays.
  const home = dragged && dragged.depth > level ? at(dragged.depth) : undefined;
  if (dragged && home && home.parent === dragged.parent && home.id !== dragged.id)
    level = side < 0 ? Math.max(outer, dragged.depth - 1) : dragged.depth;
  const depth = side > 0 ? level + 1 : level;
  if (depth > last.depth) return { parent: last.id, after: null, depth, inside: last.id };
  // After the row above, or after the page it's under at that level.
  const after = at(depth) ?? last;
  return { parent: after.parent, after: after.id, depth };
}

/** Where `after` (null: first) puts dragged row `id` among `siblings` (in order, maybe with itself), as an index among the others. */
export function indexAfter(siblings: { id: string }[], after: string | null, id: string): number {
  if (after === null) return 0;
  const at = siblings.findIndex((p) => p.id === after);
  return siblings.slice(0, at + 1).filter((p) => p.id !== id).length;
}
