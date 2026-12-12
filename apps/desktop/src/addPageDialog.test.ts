import { expect, test } from "vitest";
import { matchingDatabases } from "./AddPageDialog.tsx";

const db = (id: string, name: string) => ({ id, name, columns: 2, rows: 3 });

test("the databases offered are those whose name holds the query, any case", () => {
  const list = [db("a", "Email run log"), db("b", "Projects"), db("c", "")];
  expect(matchingDatabases(list, "").map((d) => d.id)).toEqual(["a", "b", "c"]);
  expect(matchingDatabases(list, "  LOG ").map((d) => d.id)).toEqual(["a"]);
  // A database without a name is listed as "Untitled", and found by it.
  expect(matchingDatabases(list, "untit").map((d) => d.id)).toEqual(["c"]);
});
