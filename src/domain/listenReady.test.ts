import { describe, expect, it } from "vitest";
import { listenReadyCaption, startsListenReady } from "./listenReady";

describe("listenReadyCaption", () => {
  it("mentions XP only where the answer pays it", () => {
    expect(listenReadyCaption(true)).toBe("Tap to listen. Your first play is worth the most XP.");
    expect(listenReadyCaption(false)).toBe("Tap to listen.");
  });
});

describe("startsListenReady", () => {
  it("plays on Enter or Space", () => {
    expect(startsListenReady("Enter", false)).toBe(true);
    expect(startsListenReady(" ", false)).toBe(true);
  });
  it("ignores other keys and modified presses", () => {
    expect(startsListenReady("a", false)).toBe(false);
    expect(startsListenReady("Enter", true)).toBe(false);
  });
});
