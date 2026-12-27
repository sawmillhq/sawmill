// Smaller per-device settings, shown in Settings. The theme and the page
// font have their own files (theme.ts, pageFont.ts).
import { devicePref } from "./devicePref.ts";
import { type ChatPlace, chatPlaceOf } from "./panes.ts";

const onOff = (fallback: "on" | "off") => (saved: string | null) =>
  saved === "on" || saved === "off" ? saved : fallback;

/**
 * Underline misspelled words in pages. The checking is the system's own
 * (its dictionaries and languages); this only turns it on or off. Inputs that
 * say otherwise (code, names, URLs) keep their own setting.
 */
export const spellcheck = devicePref("spellcheck", onOff("on"), (value) => {
  document.documentElement.spellcheck = value === "on";
});

/**
 * Developer mode, for whoever builds the agents: each agent's files on its
 * page, and the developer panel (⌘J) in any build, not only debug ones.
 * Kept under its first name, from when it only offered the panel.
 */
export const developerMode = devicePref("devLog", onOff("off"), () => {});

/** Whether Library's list of favorites is open. */
export const favoritesOpen = devicePref("favoritesOpen", onOff("on"), () => {});

/** Whether Work's list of favorites (skills and their pages) is open. */
export const workFavoritesOpen = devicePref("workFavoritesOpen", onOff("on"), () => {});

/** Whether "Ongoing", Work's list of tasks, is open. Named from when it was "Activity". */
export const activityListOpen = devicePref("activityListOpen", onOff("on"), () => {});

/** Whether Work's list of agents is open. */
export const agentsOpen = devicePref("agentsOpen", onOff("on"), () => {});

/** Where the conversation shows: filling the main pane, beside it, or put away (panes.ts). */
export const chatPlace = devicePref<ChatPlace>("chat", chatPlaceOf, () => {});

/** Applies them all; call once at startup. */
export function setUpPreferences() {
  spellcheck.load();
}
