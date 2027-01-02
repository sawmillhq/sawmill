import { describe, expect, it } from "vitest";
import type { Place } from "./history.ts";
import {
  NO_TABS,
  type Tabs,
  closeTab,
  closeTabsShowing,
  inMode,
  isPlace,
  lastTabIn,
  moveTab,
  placeExists,
  placeOf,
  readTabs,
  savedTabs,
  selectTab,
  showIn,
  shownIn,
  stepTo,
  tabFor,
} from "./tabs.ts";

const page = (id: string): Place => ({ kind: "page", page: id });
const inbox: Place = { kind: "inbox", item: null };
const coach: Place = { kind: "project", project: "coach" };
const all = () => true;

const shown = (...places: Place[]) => places.reduce((tabs: Tabs, place) => showIn(tabs, place), NO_TABS);
const placesOf = (tabs: Tabs) => tabs.tabs.map(placeOf);

describe("showIn", () => {
  it("shows each place in the selected tab, whatever its mode", () => {
    const tabs = shown(page("a"), inbox, page("b"));
    expect(placesOf(tabs)).toEqual([page("b")]);
    expect(tabs.tabs[0].history.places).toEqual([page("a"), inbox, page("b")]);
  });

  it("opens a new tab after the selected one, which is selected, with a history of its own", () => {
    let tabs = shown(page("a"), page("b"));
    tabs = showIn(tabs, page("c"), true);
    tabs = selectTab(tabs, 0);
    tabs = showIn(tabs, coach, true);
    expect(placesOf(tabs)).toEqual([page("b"), coach, page("c")]);
    expect(tabs.at).toBe(1);
    expect(tabs.tabs[1].history.places).toEqual([coach]);
    // The same place again in a new tab is a tab too.
    expect(showIn(tabs, coach, true).tabs).toHaveLength(4);
  });

  it("keeps the conversation's place as it learns which chat it shows", () => {
    let tabs = shown(inbox, { kind: "chat" });
    tabs = showIn(tabs, { kind: "chat", chat: "c1", agent: null });
    expect(tabs.tabs[0].history.places).toEqual([inbox, { kind: "chat", chat: "c1", agent: null }]);
  });

  it("puts what's chosen in a new tab in its place, of either mode", () => {
    const blank: Place = { kind: "new", mode: "library" };
    const tabs = showIn(showIn(shown(page("a")), blank, true), { kind: "chat" });
    expect(placesOf(tabs)).toEqual([page("a"), { kind: "chat" }]);
    expect(tabs.tabs[1].history.places).toEqual([{ kind: "chat" }]);
  });
});

describe("lastTabIn", () => {
  it("finds the tab of a mode that was selected last", () => {
    let tabs = showIn(showIn(showIn(shown(page("a")), inbox, true), page("b"), true), coach, true);
    // a, inbox, b, coach: coach was selected last of Work's, b of Library's.
    expect(lastTabIn(tabs, "work", all)).toBe(3);
    expect(lastTabIn(tabs, "library", all)).toBe(2);
    tabs = selectTab(selectTab(tabs, 1), 0);
    expect(lastTabIn(tabs, "work", all)).toBe(1);
    expect(lastTabIn(tabs, "library", all)).toBe(0);
  });

  it("skips what's gone, and finds none when no tab shows the mode", () => {
    const tabs = showIn(shown(page("a")), inbox, true);
    expect(lastTabIn(tabs, "work", (place) => place !== inbox)).toBe(-1);
    expect(lastTabIn(shown(page("a")), "work", all)).toBe(-1);
  });
});

describe("placeExists", () => {
  const open = { pages: [{ id: "a" }], projects: [], chats: undefined, inbox: [] } as unknown as Parameters<typeof placeExists>[1];

  it("knows a place is gone by the workspace's lists", () => {
    expect(placeExists(page("a"), open)).toBe(true);
    expect(placeExists(page("gone"), open)).toBe(false);
    expect(placeExists(coach, open)).toBe(false);
    expect(placeExists({ kind: "inbox", item: { agent: "coach", id: "i1" } }, open)).toBe(false);
    // Not listed yet: not there either.
    expect(placeExists(page("a"), { ...open, pages: undefined })).toBe(false);
  });

  it("keeps a chat until the chats are known, and a new tab always", () => {
    expect(placeExists({ kind: "chat", chat: "c1" }, open)).toBe(true);
    expect(placeExists({ kind: "chat", chat: "c1" }, { ...open, chats: [] })).toBe(false);
    expect(placeExists({ kind: "new", mode: "work" }, open)).toBe(true);
    expect(placeExists(inbox, open)).toBe(true);
  });
});

describe("closeTabsShowing", () => {
  // a, b, a again, the Inbox; a's page is gone.
  const four = showIn(showIn(showIn(shown(page("a")), page("b"), true), page("a"), true), inbox, true);
  const gone = (place: Place) => place.kind === "page" && place.page === "a";

  it("closes every tab showing it, keeping the selected one", () => {
    const tabs = closeTabsShowing(selectTab(four, 1), gone);
    expect(placesOf(tabs)).toEqual([page("b"), inbox]);
    expect(shownIn(tabs)).toEqual(page("b"));
  });

  it("selects the tab that comes into the place of the selected one", () => {
    expect(shownIn(closeTabsShowing(selectTab(four, 2), gone))).toEqual(inbox);
    expect(shownIn(closeTabsShowing(selectTab(four, 0), gone))).toEqual(page("b"));
  });

  it("leaves a tab that only had it earlier, and none when every tab showed it", () => {
    const earlier = shown(page("a"), page("b"));
    expect(closeTabsShowing(earlier, gone)).toBe(earlier);
    expect(closeTabsShowing(shown(page("a")), gone)).toEqual(NO_TABS);
  });
});

describe("closeTab", () => {
  const three = showIn(showIn(shown(page("a")), page("b"), true), inbox, true);

  it("selects the tab after the closed one, or before it when it was the last", () => {
    expect(placesOf(closeTab(selectTab(three, 1), 1))).toEqual([page("a"), inbox]);
    expect(closeTab(selectTab(three, 1), 1).at).toBe(1);
    expect(closeTab(three, 2).at).toBe(1);
  });

  it("keeps the selected tab when another closes", () => {
    expect(shownIn(closeTab(three, 0))).toEqual(inbox);
  });

  it("closes the last tab too, which leaves none", () => {
    expect(closeTab(shown(page("a")), 0)).toEqual(NO_TABS);
    expect(shownIn(closeTab(shown(page("a")), 0))).toBeNull();
  });
});

describe("moveTab", () => {
  const three = showIn(showIn(shown(page("a")), page("b"), true), inbox, true);

  it("moves a tab, and the selected one stays selected", () => {
    const moved = moveTab(three, 2, 0);
    expect(placesOf(moved)).toEqual([inbox, page("a"), page("b")]);
    expect(shownIn(moved)).toEqual(inbox);
    expect(placesOf(moveTab(three, 0, 2))).toEqual([page("b"), inbox, page("a")]);
    expect(moveTab(three, 0, 2).at).toBe(1);
  });

  it("changes nothing for no move, or a tab that isn't there", () => {
    expect(moveTab(three, 1, 1)).toBe(three);
    expect(moveTab(three, 1, 5)).toBe(three);
  });
});

describe("tabFor", () => {
  const three = selectTab(showIn(showIn(shown(page("a")), page("b"), true), inbox, true), 0);

  it("goes to the next or previous tab, round the ends", () => {
    expect(tabFor(three, "next")).toBe(1);
    expect(tabFor(three, "previous")).toBe(2);
    expect(tabFor(selectTab(three, 2), "next")).toBe(0);
  });

  it("goes to a tab by its number, and 9 to the last", () => {
    expect(tabFor(three, 2)).toBe(1);
    expect(tabFor(three, 4)).toBe(-1);
    expect(tabFor(three, 9)).toBe(2);
    expect(tabFor(NO_TABS, "next")).toBe(-1);
  });
});

describe("stepTo", () => {
  it("moves the selected tab through its own history only", () => {
    const tabs = showIn(shown(page("a"), page("b")), page("c"), true);
    const back = stepTo(selectTab(tabs, 0), 0);
    expect(shownIn(back)).toEqual(page("a"));
    expect(back.tabs[1].history.at).toBe(0);
  });
});

describe("inMode", () => {
  it("selects the tab of the mode that was selected last", () => {
    let tabs = showIn(shown(page("a")), coach, true);
    tabs = showIn(tabs, page("b"), true);
    tabs = selectTab(tabs, 1);
    expect(shownIn(inMode(tabs, "library"))).toEqual(page("b"));
    expect(shownIn(inMode(selectTab(tabs, 0), "library"))).toEqual(page("a"));
    expect(shownIn(inMode(tabs, "work"))).toEqual(coach);
  });

  it("opens the Inbox in a new tab for Work, and selects no tab for Library, when none is of that mode", () => {
    const library = shown(page("a"));
    const work = inMode(library, "work");
    expect(placesOf(work)).toEqual([page("a"), inbox]);
    expect(work.at).toBe(1);
    const none = inMode(shown(coach), "library");
    expect(none.at).toBe(-1);
    expect(shownIn(none)).toBeNull();
  });
});

describe("kept on the device", () => {
  it("reads back what was kept, as it was", () => {
    const tabs = selectTab(showIn(shown(page("a"), inbox), page("c"), true), 0);
    const read = readTabs(savedTabs(tabs));
    expect(placesOf(read)).toEqual(placesOf(tabs));
    expect(read.at).toBe(0);
    expect(read.tabs[0].history).toEqual(tabs.tabs[0].history);
    // Each tab gets an id of its own again.
    expect(new Set(read.tabs.map((t) => t.id)).size).toBe(2);
  });

  it("starts without tabs from nothing, or from something it can't read", () => {
    expect(readTabs(null)).toEqual(NO_TABS);
    expect(readTabs("{")).toEqual(NO_TABS);
    expect(readTabs('{"tabs": [{"places": [{"kind": "spreadsheet"}], "at": 0}]}')).toEqual(NO_TABS);
  });

  it("leaves out the places it doesn't know, and keeps where it was inside what's left", () => {
    const read = readTabs(JSON.stringify({ at: 5, tabs: [{ places: [inbox, { kind: "?" }, coach], at: 9 }] }));
    expect(read.at).toBe(0);
    expect(read.tabs[0].history).toEqual({ places: [inbox, coach], at: 1 });
  });

  // Places kept before they left out their workspace said which it was,
  // and a project's page was an agent's then.
  const kept = {
    page: (space: string, id: string) => ({ kind: "page", space, page: id }),
    project: { kind: "agent", space: "/s", agent: "coach" },
    item: (space: string) => ({ kind: "inbox", item: { space, agent: "mail", id: "1" } }),
    chat: { kind: "chat", space: "/s", chat: "c1", agent: null },
  };

  it("reads back tabs kept when each place said its workspace, without it", () => {
    const saved = JSON.stringify({ at: 0, tabs: [{ places: [kept.page("/s", "a"), kept.project, kept.item("/s"), kept.chat], at: 3 }] });
    expect(readTabs(saved).tabs[0].history).toEqual({
      places: [page("a"), coach, { kind: "inbox", item: { agent: "mail", id: "1" } }, { kind: "chat", chat: "c1", agent: null }],
      at: 3,
    });
  });

  it("reads back a project's page and its skill from when they said agent, as they're written now", () => {
    const saved = JSON.stringify({ at: 0, tabs: [{ places: [{ kind: "agent", agent: "coach" }, { kind: "page", page: "plan", agent: "coach" }, { kind: "chat", chat: "c1", agent: "coach" }], at: 1 }] });
    const skill: Place = { kind: "page", page: "plan", project: "coach" };
    const read = readTabs(saved);
    // A chat's agent is who it is with: that stays.
    expect(read.tabs[0].history.places).toEqual([coach, skill, { kind: "chat", chat: "c1", agent: "coach" }]);
    // Shown again, the skill is the place it was: nothing is added to go back to.
    expect(showIn(read, skill)).toBe(read);
    expect(readTabs(savedTabs(read)).tabs[0].history).toEqual(read.tabs[0].history);
  });

  it("reads back Activity and All work, which are gone, as Done, which has what's done of what was in them", () => {
    const saved = JSON.stringify({ at: 0, tabs: [{ places: [{ kind: "activity" }, inbox, { kind: "all" }, { kind: "done" }], at: 2 }] });
    expect(readTabs(saved).tabs[0].history.places).toEqual([{ kind: "done" }, inbox, { kind: "done" }, { kind: "done" }]);
  });

  it("reads back Scheduled, which is gone, as the Inbox, which says what starts next", () => {
    const saved = JSON.stringify({ at: 0, tabs: [{ places: [{ kind: "schedules" }], at: 0 }] });
    expect(readTabs(saved).tabs[0].history.places).toEqual([{ kind: "inbox", item: null }]);
  });

  it("takes only a workspace's places from the tabs every workspace shared", () => {
    const elsewhere = kept.page("/other", "x");
    const saved = JSON.stringify({ at: 1, tabs: [{ places: [elsewhere], at: 0 }, { places: [kept.page("/s", "a"), kept.item("/other"), inbox, kept.project], at: 3 }] });
    const read = readTabs(saved, "/s");
    expect(read.tabs).toHaveLength(1);
    expect(read.tabs[0].history.places).toEqual([page("a"), inbox, coach]);
    expect(placesOf(readTabs(saved, "/other"))).toEqual([page("x"), inbox]);
  });

  it("knows a place by its fields", () => {
    expect(isPlace(page("a"))).toBe(true);
    expect(isPlace({ kind: "inbox", item: { agent: "mail", id: "1" } })).toBe(true);
    expect(isPlace(kept.item("/s"))).toBe(true);
    expect(isPlace({ kind: "chat" })).toBe(true);
    expect(isPlace({ kind: "new", mode: "work" })).toBe(true);
    expect(isPlace({ kind: "new", mode: "elsewhere" })).toBe(false);
    expect(isPlace({ kind: "page", space: "/s" })).toBe(false);
    expect(isPlace({ kind: "inbox", item: { space: "/s" } })).toBe(false);
    expect(isPlace(null)).toBe(false);
  });
});
