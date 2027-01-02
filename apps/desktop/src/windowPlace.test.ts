// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { keepLastProject, keepLastPage, readLastProject, readLastPage } from "./windowPlace.ts";

describe("the last open page", () => {
  beforeEach(() => localStorage.clear());

  it("is kept per workspace", () => {
    keepLastPage("/work", "a");
    keepLastPage("/home", "b");
    keepLastPage("/work", "c");
    expect(readLastPage("/work")).toBe("c");
    expect(readLastPage("/home")).toBe("b");
  });

  it("is none in a workspace that had no page open yet", () => {
    expect(readLastPage("/work")).toBeNull();
  });
});

describe("the last open project's page", () => {
  beforeEach(() => localStorage.clear());

  it("is kept per workspace until a page is opened there", () => {
    keepLastProject("/work", "email");
    keepLastProject("/home", "coach");
    expect(readLastProject("/work")).toBe("email");
    keepLastProject("/work", null);
    expect(readLastProject("/work")).toBeNull();
    expect(readLastProject("/home")).toBe("coach");
  });
});
