import { expect, test } from "vitest";
import { variableFor } from "./SecretSettings.tsx";

test("a secret's variable follows from what it's called", () => {
  expect(variableFor("Moneybird API token")).toBe("MONEYBIRD_API_TOKEN");
  expect(variableFor("  café's key (2) ")).toBe("CAFE_S_KEY_2");
  expect(variableFor("1Password")).toBe("PASSWORD");
  expect(variableFor("…")).toBe("");
});
