import { describe, expect, it } from "vitest";
import { downloadShare, progressText } from "./appUpdates.ts";

describe("an update's download", () => {
  it("counts how far it is when its size is known", () => {
    const status = { state: "downloading", downloaded: 42, total: 100 } as const;
    expect(downloadShare(status)).toBe(0.42);
    expect(progressText(status)).toBe("Downloading… 42%");
  });

  it("says how much came in when its size isn't known", () => {
    const status = { state: "downloading", downloaded: 3_250_000, total: null } as const;
    expect(downloadShare(status)).toBeNull();
    expect(progressText(status)).toBe("Downloading… 3.3 MB");
  });

  it("is full once it installs", () => {
    expect(downloadShare({ state: "installing" })).toBe(1);
    expect(progressText({ state: "installing" })).toBe("Installing…");
    expect(downloadShare({ state: "available" })).toBeNull();
  });
});
