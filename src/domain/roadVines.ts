// Which parsley vines a unit's road grows (Qamooscheh-Android core/domain
// path/RoadVines.kt and StoryVines.kt, ported). Display only. Coordinates are
// the road layout's: x in logical units, y in px.
import type { PathPosition } from "./pathProgress";
import type { RoadLayout, RoadNode } from "./roadLayout";
import type { RoadRow } from "./roadRows";

/**
 * One leaf's vine, from its node towards a node of the next position. Ungrown,
 * it is a seed bud under the leaf. `skillKeys` are the lessons the leaf stands
 * for: one, or all of a fork collapsed into one node.
 */
export interface RoadVine {
  skillKeys: string[];
  toSkillKeys: string[];
  grown: boolean;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  /** The first vine of its leaf: the only one that shows a seed while ungrown. */
  showsSeed: boolean;
}

type SkillNode = Extract<RoadNode, { kind: "skill" }>;

/**
 * Every reached leaf with a next position gets a vine, grown once the leaf is
 * done: one of its lessons completed, or the only lesson of a position already
 * passed (not one left stowed). A fork collapsed into one node grows a single
 * vine, however many of its lessons are finished. Unreached positions get
 * none, and vines never leave the unit.
 */
export function roadVines(positions: readonly PathPosition[], layout: RoadLayout): RoadVine[] {
  const byPosition = new Map<number, SkillNode[]>();
  for (const node of layout.nodes) {
    if (node.kind !== "skill") continue;
    byPosition.set(node.positionIndex, [...(byPosition.get(node.positionIndex) ?? []), node]);
  }
  const vines: RoadVine[] = [];
  positions.forEach((position, index) => {
    const next = positions[index + 1];
    if (!next || position.status === "locked") return;
    const sources = byPosition.get(index) ?? [];
    const targets = byPosition.get(index + 1) ?? [];
    // One node standing for several lessons: a collapsed fork.
    const collapsed = sources.length === 1 && position.skills.length > 1;
    for (const source of sources) {
      const skills = collapsed ? position.skills : [position.skills[source.skillIndex]];
      const grown =
        skills.some((s) => s.completed) ||
        (position.skills.length === 1 && position.status === "unlocked" && !position.skills[0].stowed);
      targets.forEach((target, targetIndex) => {
        const into = targets.length === 1 ? next.skills : [next.skills[target.skillIndex]];
        vines.push({
          skillKeys: skills.map((s) => s.skillKey),
          toSkillKeys: into.map((s) => s.skillKey),
          grown,
          fromX: source.x,
          fromY: source.y,
          toX: target.x,
          toY: target.y,
          showsSeed: targetIndex === 0,
        });
      });
    }
  });
  return vines;
}

/**
 * `spur` runs sideways from the road to a story; `head` down to the first
 * lesson past the stories before it; `tail` down from the last lesson to the
 * stories after it.
 */
export type StoryVineKind = "spur" | "head" | "tail";

/** Grown once what it leads to is reached. `storyKeys` are the stories it serves, for animating the ones just opened. */
export interface StoryVine {
  kind: StoryVineKind;
  storyKeys: string[];
  grown: boolean;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

/** A spur per story, plus the stretch of road past either end of the lessons that roadVines (lesson to lesson) does not cover. */
export function storyVines(rows: readonly RoadRow[], positions: readonly PathPosition[], layout: RoadLayout): StoryVine[] {
  const junctions = new Map<number, RoadNode>();
  const ends = new Map<number, RoadNode>();
  for (const node of layout.nodes) {
    if (node.kind === "junction") junctions.set(node.rowIndex, node);
    if (node.kind === "story") ends.set(node.rowIndex, node);
  }
  const vines: StoryVine[] = [];
  rows.forEach((row, index) => {
    if (row.kind !== "story") return;
    const from = junctions.get(index)!;
    const to = ends.get(index)!;
    vines.push({
      kind: "spur",
      storyKeys: [row.skill.skillKey],
      grown: row.skill.roadStatus !== "locked",
      fromX: from.x,
      fromY: from.y,
      toX: to.x,
      toY: to.y,
    });
  });

  const first = rows.findIndex((r) => r.kind === "position");
  const last = rows.findLastIndex((r) => r.kind === "position");
  if (first < 0) return vines;
  const lessons = layout.nodes.filter((n) => n.kind === "skill");
  const storiesIn = (part: readonly RoadRow[]) => part.flatMap((r) => (r.kind === "story" ? [r.skill] : []));
  if (first > 0) {
    const from = junctions.get(0)!;
    vines.push({
      kind: "head",
      storyKeys: storiesIn(rows.slice(0, first)).map((s) => s.skillKey),
      grown: positions[0]?.status !== "locked",
      fromX: from.x,
      fromY: from.y,
      toX: from.x,
      toY: lessons[0].y,
    });
  }
  if (last < rows.length - 1) {
    const to = junctions.get(rows.length - 1)!;
    const stories = storiesIn(rows.slice(last + 1));
    vines.push({
      kind: "tail",
      storyKeys: stories.map((s) => s.skillKey),
      grown: stories.some((s) => s.roadStatus !== "locked"),
      fromX: to.x,
      fromY: lessons[lessons.length - 1].y,
      toX: to.x,
      toY: to.y,
    });
  }
  return vines;
}
