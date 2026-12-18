import { describe, expect, it } from "vitest";
import { offersBasics, addBasicsAction, finishesBasics, afterBasicsAnswer, basicsOptionOrder, basicsRecordingPaths, basicsStatuses, nextBasicsLesson, splitHighlight, type BasicsAction } from "./basics";

const act = (action: BasicsAction["action"], lessonKey: string): BasicsAction => ({ action, lessonKey, courseCode: "fa", occurredAt: "2026-12-16T00:00:00Z" });
const lessons = [{ key: "one" }, { key: "two" }, { key: "three" }];

describe("progress", () => {
  it("suggests the first lesson neither finished nor skipped", () => {
    expect(nextBasicsLesson(lessons, new Map())?.key).toBe("one");
    expect(nextBasicsLesson(lessons, basicsStatuses({ completedKeys: ["one"], skippedKeys: ["two"] }, []))?.key).toBe("three");
    expect(nextBasicsLesson(lessons, basicsStatuses({ completedKeys: ["one", "two", "three"], skippedKeys: [] }, []))).toBeNull();
  });

  it("counts what is still waiting to be sent, and lets a completion beat a skip", () => {
    const statuses = basicsStatuses({ completedKeys: ["one"], skippedKeys: ["two"] }, [act("skip", "one"), act("complete", "two"), act("skip", "three")]);
    expect(Object.fromEntries(statuses)).toEqual({ one: "completed", two: "completed", three: "skipped" });
  });

  it("keeps one waiting action per lesson and never swaps a completion for a skip", () => {
    const completed = addBasicsAction(addBasicsAction([], act("skip", "one")), act("complete", "one"));
    expect(completed).toEqual([act("complete", "one")]);
    expect(addBasicsAction(completed, act("skip", "one"))).toEqual(completed);
    expect(addBasicsAction(completed, { ...act("skip", "one"), courseCode: "ja" })).toHaveLength(2);
  });
});

describe("offer on quitting a Parsle", () => {
  const unit = (skillKey: string) => ({ standardPositions: [{ skills: [{ skillKey }] }] });
  const path = [unit("hello"), unit("food")];

  it("is made in the first unit only, to someone who hasn't touched Basics", () => {
    expect(offersBasics("hello", path, new Map())).toBe(true);
    expect(offersBasics("food", path, new Map())).toBe(false);
    expect(offersBasics("hello", path, new Map([["one", "skipped"]]))).toBe(false);
    expect(offersBasics("hello", [], new Map())).toBe(false);
  });
});

describe("questions", () => {
  it("brings a missed question back until it is right", () => {
    let queue = afterBasicsAnswer([0, 1, 2], false);
    expect(queue).toEqual([1, 2, 0]);
    queue = afterBasicsAnswer(afterBasicsAnswer(queue, true), true);
    expect(queue).toEqual([0]);
    expect(afterBasicsAnswer(queue, false)).toEqual([0]);
    expect(afterBasicsAnswer(queue, true)).toEqual([]);
  });

  it("keeps a, e, o in order but shuffles the rest", () => {
    expect(basicsOptionOrder({ options: ["a", "e", "o"], fixedOrder: true }, () => 0)).toEqual([0, 1, 2]);
    const shuffled = basicsOptionOrder({ options: ["x", "y", "z"], fixedOrder: false }, () => 0);
    expect(shuffled).not.toEqual([0, 1, 2]);
    expect([...shuffled].sort()).toEqual([0, 1, 2]);
  });
});

it("cuts out the highlighted part without changing the text", () => {
  const parts = splitHighlight("کِتابِ مَن", "بِ");
  expect(parts?.[1]).toBe("بِ");
  expect(parts?.join("")).toBe("کِتابِ مَن");
  expect(splitHighlight("سلام", undefined)).toBeNull();
  expect(splitHighlight("سلام", "x")).toBeNull();
});

it("lists each recording of the chosen voices once", () => {
  const lesson = {
    cards: [{ text: "", examples: [{ show: "ب", audio: { v1: ["x.mp3"] } }, { show: "پ" }] }],
    questions: [{ prompt: "", options: ["a", "b"], answerIndex: 0, fixedOrder: false, audio: { v1: ["x.mp3"], v2: ["y.mp3"] } }],
  };
  expect(basicsRecordingPaths([lesson], ["v1"])).toEqual(["x.mp3"]);
});

describe("finishing Basics", () => {
  const statuses = (completed: string[], skipped: string[] = []) => basicsStatuses({ completedKeys: completed, skippedKeys: skipped }, []);

  it("finishes on the completion that leaves every lesson completed", () => {
    expect(finishesBasics(lessons, statuses(["one", "two"]), "three")).toBe(true);
    expect(finishesBasics(lessons, statuses(["one"]), "three")).toBe(false);
  });

  it("doesn't count a skip as finished, but completing a skipped lesson can finish", () => {
    expect(finishesBasics(lessons, statuses(["one"], ["two"]), "three")).toBe(false);
    expect(finishesBasics(lessons, statuses(["one", "two"], ["three"]), "three")).toBe(true);
  });

  it("shows once: replaying a lesson after finishing doesn't finish again", () => {
    expect(finishesBasics(lessons, statuses(["one", "two", "three"]), "two")).toBe(false);
  });
});
