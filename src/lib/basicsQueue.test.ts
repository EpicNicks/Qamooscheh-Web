import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ completeBasics: vi.fn(), skipBasics: vi.fn() }));
vi.mock("../api/basics", () => api);

import { ApiError, SessionExpiredError } from "../api/httpClient";
import { basicsQueueSnapshot, isFinalRefusal, loadBasicsProgress, parseBasicsQueue, saveBasicsProgress, sendBasicsAction } from "./basicsQueue";
import type { BasicsAction } from "../domain/basics";

let user = "";
let n = 0;
const complete = (lessonKey: string): BasicsAction => ({ action: "complete", courseCode: "fa", lessonKey, occurredAt: "2026-12-16T00:00:00Z" });
const waiting = () => parseBasicsQueue(basicsQueueSnapshot(user)).map((a) => a.lessonKey);

beforeEach(() => {
  user = `user-${++n}`;
  api.completeBasics.mockReset().mockResolvedValue({ outcome: "Recorded", xp: 10 });
  api.skipBasics.mockReset().mockResolvedValue({ outcome: "Skipped" });
});

describe("sendBasicsAction", () => {
  it("reports the server's XP and leaves nothing waiting", async () => {
    let duringRefresh: string[] = [];
    const result = await sendBasicsAction(user, complete("one"), async () => {
      duringRefresh = waiting();
    });
    expect(result).toEqual({ outcome: "sent", xp: 10 });
    expect(duringRefresh).toEqual(["one"]); // still shown as done until the refresh is in
    expect(waiting()).toEqual([]);
    expect(api.completeBasics).toHaveBeenCalledWith({ courseCode: "fa", lessonKey: "one", occurredAt: "2026-12-16T00:00:00Z" }, user);
  });

  it("keeps it when offline, signed out or on a server error", async () => {
    for (const error of [new TypeError("offline"), new SessionExpiredError(), new ApiError(503, null)]) {
      api.completeBasics.mockRejectedValueOnce(error);
      expect((await sendBasicsAction(user, complete("one"))).outcome).toBe("kept");
      expect(waiting()).toEqual(["one"]);
    }
  });

  it("drops one the server will always refuse", async () => {
    api.completeBasics.mockRejectedValueOnce(new ApiError(404, null));
    expect((await sendBasicsAction(user, complete("gone"))).outcome).toBe("refused");
    expect(waiting()).toEqual([]);
  });

  it("doesn't lose a lesson added while another is being sent", async () => {
    api.completeBasics.mockRejectedValueOnce(new TypeError("offline"));
    await Promise.all([sendBasicsAction(user, complete("one")), sendBasicsAction(user, complete("two"))]);
    expect(waiting()).toEqual(["one"]);
  });
});

it("treats only lasting refusals as final", () => {
  expect([400, 404, 401, 429, 500].map((status) => isFinalRefusal(new ApiError(status, null)))).toEqual([true, true, false, false, false]);
});

it("remembers the last progress per course", () => {
  saveBasicsProgress(user, { courseCode: "fa", completedKeys: ["one"], skippedKeys: [] });
  expect(loadBasicsProgress(user, "fa")?.completedKeys).toEqual(["one"]);
  expect(loadBasicsProgress(user, "ja")).toBeUndefined();
});
