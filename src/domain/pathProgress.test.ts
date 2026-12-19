import { describe, expect, it } from "vitest";
import { computePathProgress, diffPathProgress, findLessonAfter, storyRoadStatus, positionBranches, findNextStandardTarget, findNextUnitEntryTarget, groupByArc, isFirstStandardPosition, findPathSkill } from "./pathProgress";
import type { PathUnitInput, SkillStatus } from "./pathProgress";

function standard(skillKey: string) {
  return { skillKey, title: skillKey.toUpperCase(), category: "standard" as const };
}

function story(skillKey: string, arc?: string) {
  return { skillKey, title: skillKey.toUpperCase(), category: "story" as const, arc };
}

/**
 * Two units. Unit 1 has three standard positions, the middle one a fork with
 * two alternates (b1/b2), plus a story skill; unit 2 has a single standard
 * position. Enough shape to exercise every branch of the gate.
 */
function courseFixture(): PathUnitInput[] {
  return [
    {
      unitKey: "u1",
      title: "Unit 1",
      standardPositions: [{ skills: [standard("a1")] }, { skills: [standard("b1"), standard("b2")] }, { skills: [standard("c1")] }],
      otherSkills: [story("s1")],
    },
    {
      unitKey: "u2",
      title: "Unit 2",
      standardPositions: [{ skills: [standard("d1")] }, { skills: [standard("e1")] }],
      otherSkills: [story("s2")],
    },
  ];
}

/** The status of each standard position, per unit — the thing the path screen renders. */
function statusGrid(units: ReturnType<typeof computePathProgress>): SkillStatus[][] {
  return units.map((unit) => unit.standardPositions.map((position) => position.status));
}

describe("computePathProgress", () => {
  it("marks the cursor's position current, earlier ones unlocked, later ones locked", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "a1" });
    expect(statusGrid(path)).toEqual([
      ["current", "locked", "locked"],
      ["locked", "locked"],
    ]);
  });

  it("treats a fork's alternates as one position sharing a single status", () => {
    // The cursor names b2, the *second* alternate; b1 must come out current too.
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "b2" });
    expect(statusGrid(path)).toEqual([
      ["unlocked", "current", "locked"],
      ["locked", "locked"],
    ]);

    const fork = path[0].standardPositions[1];
    expect(fork.skills.map((s) => s.skillKey)).toEqual(["b1", "b2"]);
    expect(fork.skills.map((s) => s.status)).toEqual(["current", "current"]);
    expect(fork.skills.map((s) => s.positionIndex)).toEqual([1, 1]);
    expect(fork.skills.every((s) => s.unitKey === "u1")).toBe(true);
  });

  it("names the sibling alternate current as well when the cursor sits on the first one", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "b1" });
    expect(statusGrid(path)[0]).toEqual(["unlocked", "current", "locked"]);
    expect(path[0].standardPositions[1].skills.map((s) => s.status)).toEqual(["current", "current"]);
  });

  it("unlocks every position of a preceding unit when the cursor has moved on", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u2", skillKey: "e1" });
    expect(statusGrid(path)).toEqual([
      ["unlocked", "unlocked", "unlocked"],
      ["unlocked", "current"],
    ]);
  });

  it("gates story skills by unit only, not by position within the unit", () => {
    // Cursor at the very first position of unit 1: unit 1's story is already
    // unlocked, unit 2's is not.
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "a1" });
    expect(path[0].otherSkills.map((s) => s.status)).toEqual(["unlocked"]);
    expect(path[1].otherSkills.map((s) => s.status)).toEqual(["locked"]);
    // Non-standard skills carry no position index.
    expect(path[0].otherSkills[0].positionIndex).toBeUndefined();
    expect(path[0].otherSkills[0].unitKey).toBe("u1");
  });

  it("unlocks a later unit's story once the cursor reaches that unit", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u2", skillKey: "d1" });
    expect(path[1].otherSkills.map((s) => s.status)).toEqual(["unlocked"]);
  });

  it("locks everything when there is no cursor yet", () => {
    const path = computePathProgress(courseFixture(), null);
    expect(statusGrid(path)).toEqual([
      ["locked", "locked", "locked"],
      ["locked", "locked"],
    ]);
    expect(path.flatMap((u) => u.otherSkills.map((s) => s.status))).toEqual(["locked", "locked"]);
  });

  it("locks the cursor's own unit rather than guessing when the skill key is unknown", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "nope" });
    expect(statusGrid(path)[0]).toEqual(["locked", "locked", "locked"]);
  });

  it("locks everything when the cursor's unit is not in the manifest", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "missing", skillKey: "a1" });
    expect(statusGrid(path)).toEqual([
      ["locked", "locked", "locked"],
      ["locked", "locked"],
    ]);
  });

  it("preserves unit identity and titles", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "a1" });
    expect(path.map((u) => [u.unitKey, u.title])).toEqual([
      ["u1", "Unit 1"],
      ["u2", "Unit 2"],
    ]);
    expect(path[0].standardPositions.map((p) => p.positionIndex)).toEqual([0, 1, 2]);
  });
});

describe("findNextStandardTarget", () => {
  it("returns the next position inside the same unit", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "a1" });
    expect(findNextStandardTarget(path)).toEqual({ unitKey: "u1", skillKey: "b1" });
  });

  it("uses the first alternate when the next position is a fork", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "a1" });
    // b1, not b2 — completing either advances the cursor identically.
    expect(findNextStandardTarget(path)?.skillKey).toBe("b1");
  });

  it("crosses into the next unit when the cursor is on its unit's last position", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "c1" });
    expect(findNextStandardTarget(path)).toEqual({ unitKey: "u2", skillKey: "d1" });
  });

  it("skips over a unit that has no standard positions at all", () => {
    const units = courseFixture();
    units.splice(1, 0, { unitKey: "u-interlude", title: "Interlude", standardPositions: [], otherSkills: [story("s3")] });
    const path = computePathProgress(units, { unitKey: "u1", skillKey: "c1" });
    expect(findNextStandardTarget(path)).toEqual({ unitKey: "u2", skillKey: "d1" });
  });

  it("returns null at the last standard position of the whole course", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u2", skillKey: "e1" });
    expect(findNextStandardTarget(path)).toBeNull();
  });

  it("returns null when nothing is current", () => {
    expect(findNextStandardTarget(computePathProgress(courseFixture(), null))).toBeNull();
  });
});

describe("findNextUnitEntryTarget", () => {
  it("targets the next unit's first standard position, even mid-unit", () => {
    // Cursor at a1, the FIRST position of unit 1 — findNextStandardTarget
    // would return b1 (still inside unit 1); this should skip straight to
    // unit 2's own first position regardless.
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "a1" });
    expect(findNextUnitEntryTarget(path)).toEqual({ unitKey: "u2", skillKey: "d1" });
  });

  it("returns null when the cursor's unit is the last one", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u2", skillKey: "e1" });
    expect(findNextUnitEntryTarget(path)).toBeNull();
  });

  it("skips over a unit with no standard positions at all", () => {
    const units = courseFixture();
    units.splice(1, 0, { unitKey: "u-interlude", title: "Interlude", standardPositions: [], otherSkills: [story("s3")] });
    const path = computePathProgress(units, { unitKey: "u1", skillKey: "a1" });
    expect(findNextUnitEntryTarget(path)).toEqual({ unitKey: "u2", skillKey: "d1" });
  });

  it("returns null when nothing is current", () => {
    expect(findNextUnitEntryTarget(computePathProgress(courseFixture(), null))).toBeNull();
  });
});

describe("groupByArc", () => {
  it("collects skills sharing an arc into one group, at the first member's spot", () => {
    const path = computePathProgress(
      [
        {
          unitKey: "u1",
          title: "Unit 1",
          standardPositions: [{ skills: [standard("a1")] }],
          otherSkills: [story("ch1", "moon"), story("solo"), story("ch2", "moon")],
        },
      ],
      { unitKey: "u1", skillKey: "a1" },
    );

    const groups = groupByArc(path[0].otherSkills);
    expect(groups.map((g) => g.arc)).toEqual(["moon", null]);
    expect(groups[0].skills.map((s) => s.skillKey)).toEqual(["ch1", "ch2"]);
    expect(groups[0].key).toBe("arc:moon");
    expect(groups[1].skills.map((s) => s.skillKey)).toEqual(["solo"]);
    expect(groups[1].key).toBe("u1/solo");
  });

  it("returns no groups for no skills", () => {
    expect(groupByArc([])).toEqual([]);
  });
});

describe("isFirstStandardPosition", () => {
  it("is true for the first unit's first position, including any alternate", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "a1" });
    expect(isFirstStandardPosition(path, { unitKey: "u1", skillKey: "a1" })).toBe(true);
  });

  it("is false for a later position in the first unit", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "b1" });
    expect(isFirstStandardPosition(path, { unitKey: "u1", skillKey: "b1" })).toBe(false);
    expect(isFirstStandardPosition(path, { unitKey: "u1", skillKey: "b2" })).toBe(false);
  });

  it("is false for the first position of a later unit", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u2", skillKey: "d1" });
    expect(isFirstStandardPosition(path, { unitKey: "u2", skillKey: "d1" })).toBe(false);
  });

  it("is false for an unknown skill key or an empty path", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "a1" });
    expect(isFirstStandardPosition(path, { unitKey: "u1", skillKey: "nope" })).toBe(false);
    expect(isFirstStandardPosition([], { unitKey: "u1", skillKey: "a1" })).toBe(false);
  });
});

describe("findLessonAfter", () => {
  it("returns the cursor's position once it has moved past the finished lesson", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "c1" });
    expect(findLessonAfter(path, [{ unitKey: "u1", skillKey: "b2" }])).toEqual({ unitKey: "u1", skillKey: "c1" });
  });

  it("crosses into the next unit", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u2", skillKey: "d1" });
    expect(findLessonAfter(path, [{ unitKey: "u1", skillKey: "c1" }])).toEqual({ unitKey: "u2", skillKey: "d1" });
  });

  it("uses the first alternate when the next position is a fork", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "b2" });
    expect(findLessonAfter(path, [{ unitKey: "u1", skillKey: "a1" }])).toEqual({ unitKey: "u1", skillKey: "b1" });
  });

  it("returns null while the cursor still sits on the finished lesson", () => {
    // A path not yet refreshed after the pass, or the course's last lesson.
    const path = computePathProgress(courseFixture(), { unitKey: "u2", skillKey: "e1" });
    expect(findLessonAfter(path, [{ unitKey: "u2", skillKey: "e1" }])).toBeNull();
  });

  it("treats the finished lesson's fork alternate as the same position", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "b1" });
    expect(findLessonAfter(path, [{ unitKey: "u1", skillKey: "b2" }])).toBeNull();
  });

  it("returns null with no cursor", () => {
    expect(findLessonAfter(computePathProgress(courseFixture(), null), [{ unitKey: "u1", skillKey: "a1" }])).toBeNull();
  });
});

describe("per-branch completion", () => {
  const done = (...keys: string[]) => new Set(keys);

  it("joins completed skill keys onto each alternate", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "b1" }, done("a1", "b2"));
    const fork = path[0].standardPositions[1];
    expect(fork.skills.map((s) => s.completed)).toEqual([false, true]);
    expect(path[1].otherSkills[0].completed).toBe(false);
  });

  it("marks nothing without a completed set", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "b1" });
    expect(path[0].standardPositions.flatMap((p) => p.skills).some((s) => s.completed)).toBe(false);
  });

  it("describes a fork's branches and their progress", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "b1" }, done("b2"));
    expect(positionBranches(path[0].standardPositions[1])).toMatchObject({ kind: "fork", done: 1, total: 2 });
  });

  it("has no branches at a single-lesson position", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "a1" });
    expect(positionBranches(path[0].standardPositions[0])).toBeNull();
  });

  it("offers the first unfinished alternate as the next lesson", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "b1" }, done("b1"));
    expect(findLessonAfter(path, [{ unitKey: "u1", skillKey: "a1" }])).toEqual({ unitKey: "u1", skillKey: "b2" });
  });

  it("falls back to the first alternate when every branch is finished", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "b1" }, done("b1", "b2"));
    expect(findLessonAfter(path, [{ unitKey: "u1", skillKey: "a1" }])).toEqual({ unitKey: "u1", skillKey: "b1" });
  });
});

describe("story road status", () => {
  // u1 has positions a1, b(1|2), c1 and a story anchored after the last; u2 follows.
  function withAnchors(): PathUnitInput[] {
    const [u1, u2] = courseFixture();
    return [
      { ...u1, otherSkills: [{ ...story("early"), anchorPositionIndex: -1 }, { ...story("mid"), anchorPositionIndex: 1 }, { ...story("late"), anchorPositionIndex: 2 }] },
      { ...u2, otherSkills: [{ ...story("next"), anchorPositionIndex: 1 }] },
    ];
  }
  const roadStatuses = (path: ReturnType<typeof computePathProgress>) =>
    path.map((u) => Object.fromEntries(u.otherSkills.map((s) => [s.skillKey, s.roadStatus])));

  it("opens a story once the position it follows is behind the cursor", () => {
    expect(roadStatuses(computePathProgress(withAnchors(), { unitKey: "u1", skillKey: "b1" }))).toEqual([
      { early: "unlocked", mid: "locked", late: "locked" },
      { next: "locked" },
    ]);
    expect(roadStatuses(computePathProgress(withAnchors(), { unitKey: "u1", skillKey: "c1" }))[0]).toEqual({
      early: "unlocked",
      mid: "unlocked",
      late: "locked",
    });
  });

  it("opens every story of an earlier unit and locks those of a later one", () => {
    expect(roadStatuses(computePathProgress(withAnchors(), { unitKey: "u2", skillKey: "d1" }))).toEqual([
      { early: "unlocked", mid: "unlocked", late: "unlocked" },
      { next: "locked" },
    ]);
  });

  it("keeps the library status unit-level, whatever the road says", () => {
    const path = computePathProgress(withAnchors(), { unitKey: "u1", skillKey: "a1" });
    expect(path[0].otherSkills.map((s) => s.status)).toEqual(["unlocked", "unlocked", "unlocked"]);
    expect(path[1].otherSkills.map((s) => s.status)).toEqual(["locked"]);
  });

  it("gives a standard skill the same road status as its status", () => {
    const path = computePathProgress(withAnchors(), { unitKey: "u1", skillKey: "b1" });
    expect(path[0].standardPositions.flatMap((p) => p.skills).map((s) => s.roadStatus)).toEqual(["unlocked", "current", "current", "locked"]);
  });

  it("is never current, and locks everything with no cursor", () => {
    expect(storyRoadStatus(0, 0, 0, 0)).toBe("locked");
    expect(storyRoadStatus(0, 0, 3, 2)).toBe("unlocked");
    expect(storyRoadStatus(0, 0, 3, 3)).toBe("locked");
    expect(storyRoadStatus(0, 0, -1, -1)).toBe("locked");
    expect(storyRoadStatus(0, -1, -1, -1)).toBe("locked");
  });

  it("unlocks when the anchor is completed or the story is done", () => {
    expect(storyRoadStatus(0, 0, 3, 3, true)).toBe("unlocked");
    expect(storyRoadStatus(0, 0, 3, 3, false, true)).toBe("unlocked");
    expect(storyRoadStatus(0, 0, 3, 3, false, false)).toBe("locked");
    expect(storyRoadStatus(1, 0, 3, 3, true, true)).toBe("locked");
  });
});

describe("stowed lessons", () => {
  const stowedB1 = new Set(["u1/b1"]);

  it("marks a stowed lesson behind the cursor, leaving its status unlocked", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "c1" }, new Set(["a1"]), new Set(["u1/b1"]));
    const fork = path[0].standardPositions[1];
    expect(fork.skills.map((s) => [s.skillKey, s.stowed])).toEqual([
      ["b1", true],
      ["b2", false],
    ]);
    expect(fork.status).toBe("unlocked");
    expect(statusGrid(path)).toEqual([
      ["unlocked", "unlocked", "current"],
      ["locked", "locked"],
    ]);
  });

  it("is simply done once the pass clears it from the Stowage", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "c1" }, new Set(["b1"]), new Set());
    const b1 = path[0].standardPositions[1].skills[0];
    expect(b1.stowed).toBe(false);
    expect(b1.completed).toBe(true);
  });

  it("does not draw a lesson passed elsewhere as stowed while the Stowage catches up", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "c1" }, new Set(["b1"]), stowedB1);
    expect(path[0].standardPositions[1].skills[0].stowed).toBe(false);
  });

  it("defers a unit with a live stowed lesson, and only that unit", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u2", skillKey: "d1" }, new Set(), stowedB1);
    expect(path.map((u) => u.deferred)).toEqual([true, false]);
  });

  it("is not deferred when nothing is stowed", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u2", skillKey: "d1" });
    expect(path.every((u) => !u.deferred)).toBe(true);
  });

  it("keeps the stowed last lesson on the cursor's position, still stowed", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u2", skillKey: "e1" }, new Set(), new Set(["u2/e1"]));
    const last = path[1].standardPositions[1];
    expect(last.status).toBe("current");
    expect(last.skills[0].stowed).toBe(true);
    expect(path[1].deferred).toBe(true);
  });

  it("matches a lesson key in the right unit only", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u2", skillKey: "d1" }, new Set(), new Set(["u2/b1"]));
    expect(path.every((u) => !u.deferred)).toBe(true);
  });

  it("never stows a story", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "a1" }, new Set(), new Set(["u1/s1"]));
    expect(path[0].otherSkills[0].stowed).toBe(false);
  });
});

describe("findPathSkill", () => {
  it("returns the skill with its position's alternates", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "a1" });
    const found = findPathSkill(path, "u1", "b2");
    expect(found?.skill.skillKey).toBe("b2");
    expect(found?.siblings.map((s) => s.skillKey)).toEqual(["b1", "b2"]);
  });

  it("is null for an unknown unit, an unknown lesson, or a story", () => {
    const path = computePathProgress(courseFixture(), { unitKey: "u1", skillKey: "a1" });
    expect(findPathSkill(path, "nope", "a1")).toBeNull();
    expect(findPathSkill(path, "u1", "zzz")).toBeNull();
    expect(findPathSkill(path, "u1", "s1")).toBeNull();
  });
});

describe("diffPathProgress", () => {
  const units = courseFixture();
  const at = (skillKey: string, unitKey: string, done: string[]) => computePathProgress(units, { unitKey, skillKey }, new Set(done));

  it("draws the edge out of a finished lesson and unlocks the next", () => {
    const t = diffPathProgress(at("a1", "u1", []), at("b1", "u1", ["a1"]), "a1");
    expect(t).toEqual({ completedSkillKey: "a1", edges: [{ from: "a1", to: "b1" }, { from: "a1", to: "b2" }], unlockedSkillKeys: ["b1", "b2"], openedStoryKeys: [] });
  });

  it("runs a fork's edge from the completed alternate only", () => {
    const t = diffPathProgress(at("b1", "u1", ["a1"]), at("c1", "u1", ["a1", "b2"]), "b2");
    expect(t?.edges).toEqual([{ from: "b2", to: "c1" }]);
    expect(t?.unlockedSkillKeys).toEqual(["c1"]);
  });

  it("crosses a unit boundary with an unlock and no edge", () => {
    const t = diffPathProgress(at("c1", "u1", ["a1", "b1"]), at("d1", "u2", ["a1", "b1", "c1"]), "c1");
    expect(t).toEqual({ completedSkillKey: "c1", edges: [], unlockedSkillKeys: ["d1"], openedStoryKeys: ["s1"] });
  });

  it("is null for a passed-over alternate, a replay and a story", () => {
    const before = at("c1", "u1", ["a1", "b1"]);
    expect(diffPathProgress(before, at("c1", "u1", ["a1", "b1", "b2"]), "b2")).toBeNull();
    expect(diffPathProgress(before, before, "a1")).toBeNull();
    expect(diffPathProgress(before, at("c1", "u1", ["a1", "b1", "s1"]), "s1")).toBeNull();
  });
});
