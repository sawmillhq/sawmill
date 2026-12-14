import { expect, test } from "vitest";
import { whatEnds } from "./taskActions.ts";

test("marking a task done asks only when it ends something still open, and says what", () => {
  expect(whatEnds(0, 0)).toBeNull();
  expect(whatEnds(1, 0)).toBe("Its Inbox item leaves the Inbox.");
  expect(whatEnds(2, 1)).toBe("Its 2 Inbox items leave the Inbox, and the conversation at work on it is stopped.");
  expect(whatEnds(0, 3)).toBe("The 3 conversations at work on it are stopped.");
});
