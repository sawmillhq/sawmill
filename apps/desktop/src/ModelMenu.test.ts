import { expect, test } from "vitest";
import { choiceLabel, isFast, listed } from "./ModelMenu.tsx";

const models = [
  { id: "claude-fable-5-2", name: "Fable 5.2", fast: true },
  { id: "claude-opus-5-5", name: "Opus 5.5", fast: true },
  { id: "claude-haiku-5-5", name: "Haiku 5.5", fast: false },
];
const efforts = [{ id: "high", name: "High", fast: false }];
const ids = (list: { id: string }[]) => list.map((m) => m.id);

test("the favorites tab lists the starred models, in the order they're offered", () => {
  expect(ids(listed(models, ["claude-haiku-5-5", "claude-opus-5-5"], "favorites", "", "Claude"))).toEqual([
    "claude-opus-5-5",
    "claude-haiku-5-5",
  ]);
  expect(ids(listed(models, [], "provider", "", "Claude"))).toHaveLength(3);
});

test("a search looks through every model, the provider's name too", () => {
  expect(ids(listed(models, [], "favorites", "claude op", "Claude"))).toEqual(["claude-opus-5-5"]);
  expect(listed(models, [], "favorites", "gpt", "Claude")).toEqual([]);
});

test("the choice reads as the model and its effort", () => {
  expect(choiceLabel(models, efforts, { model: "claude-opus-5-5", effort: "high", fast: false })).toBe("Opus 5.5 High");
  expect(choiceLabel(models, [], { model: "claude-opus-5-5", effort: "", fast: false })).toBe("Opus 5.5");
});

test("only a model that can be fast is", () => {
  expect(isFast(models, { model: "claude-opus-5-5", effort: "high", fast: true })).toBe(true);
  expect(isFast(models, { model: "claude-haiku-5-5", effort: "high", fast: true })).toBe(false);
  expect(isFast(models, { model: "claude-opus-5-5", effort: "high", fast: false })).toBe(false);
});
