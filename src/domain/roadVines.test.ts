import { describe, expect, it } from "vitest";
import { roadVines, storyVines } from "./roadVines";
import { computeRoadLayout, type RoadLayoutConfig } from "./roadLayout";
import type { PathPosition, PathSkill, SkillStatus } from "./pathProgress";
import type { RoadRow } from "./roadRows";

const config: RoadLayoutConfig = {
  rowHeight: 190,
  spurRowHeight: 130,
  branchSpread: 110,
  logicalWidth: 320,
  nodeHalfWidth: 50,
  storyOffset: 110,
  storyHalfWidth: 42,
};

function skill(key: string, extra: Partial<PathSkill> = {}): PathSkill {
  return { skillKey: key, unitKey: "u", title: key, category: "standard", status: "unlocked", roadStatus: "unlocked", completed: false, stowed: false, ...extra };
}

const position = (positionIndex: number, status: SkillStatus, ...skills: PathSkill[]): PathPosition => ({ positionIndex, status, skills });

function vines(positions: PathPosition[], collapse = true) {
  const layout = computeRoadLayout(
    positions.map((p) => ({ kind: "position", count: collapse ? 1 : p.skills.length })),
    config,
  );
  return roadVines(positions, layout);
}

describe("roadVines", () => {
  it("grows from a passed lesson, leaves a seed under the current one and nothing under an unreached one", () => {
    const result = vines([
      position(0, "unlocked", skill("a", { completed: true })),
      position(1, "current", skill("b")),
      position(2, "locked", skill("c")),
      position(3, "locked", skill("d")),
    ]);
    expect(result.map((v) => [v.skillKeys, v.grown])).toEqual([
      [["a"], true],
      [["b"], false],
    ]);
  });

  it("gives a collapsed fork one vine however many of its lessons are finished", () => {
    const result = vines([
      position(0, "unlocked", skill("a", { completed: true }), skill("b"), skill("c", { completed: true })),
      position(1, "current", skill("d")),
    ]);
    expect(result.map((v) => [v.skillKeys, v.grown])).toEqual([[["a", "b", "c"], true]]);
  });

  it("leaves a seed under a lesson passed while stowed", () => {
    const result = vines([position(0, "unlocked", skill("a", { stowed: true })), position(1, "current", skill("b"))]);
    expect(result.map((v) => v.grown)).toEqual([false]);
  });

  it("runs a vine to each branch of a spread fork, with one seed per lesson", () => {
    const result = vines([position(0, "current", skill("a")), position(1, "locked", skill("b"), skill("c"))], false);
    expect(result.map((v) => v.toSkillKeys)).toEqual([["b"], ["c"]]);
    expect(result.map((v) => v.showsSeed)).toEqual([true, false]);
    expect(result[0].toX).toBeLessThan(result[1].toX);
  });

  it("grows only the finished branches out of a spread fork", () => {
    const result = vines(
      [position(0, "unlocked", skill("a", { completed: true }), skill("b")), position(1, "current", skill("c"))],
      false,
    );
    expect(result.map((v) => [v.skillKeys, v.grown])).toEqual([
      [["a"], true],
      [["b"], false],
    ]);
  });

  it("gives the last position of a unit no vine", () => {
    expect(vines([position(0, "current", skill("a"))])).toEqual([]);
  });
});

describe("storyVines", () => {
  const story = (key: string, roadStatus: SkillStatus) => skill(key, { category: "story", roadStatus });

  it("adds a spur per story, a head before the first lesson and a tail after the last", () => {
    const positions = [position(0, "unlocked", skill("a", { completed: true })), position(1, "current", skill("b"))];
    const rows: RoadRow[] = [
      { kind: "story", skill: story("early", "unlocked"), side: "left" },
      { kind: "position", positionIndex: 0 },
      { kind: "position", positionIndex: 1 },
      { kind: "story", skill: story("late", "locked"), side: "right" },
    ];
    const layout = computeRoadLayout(
      rows.map((r) => (r.kind === "position" ? { kind: "position", count: 1 } : { kind: "story", side: r.side })),
      config,
    );
    const result = storyVines(rows, positions, layout);
    expect(result.map((v) => [v.kind, v.storyKeys, v.grown])).toEqual([
      ["spur", ["early"], true],
      ["spur", ["late"], false],
      ["head", ["early"], true],
      ["tail", ["late"], false],
    ]);
    const head = result.find((v) => v.kind === "head")!;
    expect(head.toY).toBe(layout.nodes.find((n) => n.kind === "skill")!.y);
  });
});
