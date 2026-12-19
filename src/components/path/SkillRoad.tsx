import { useRef } from "react";
import type { computeRoadLayout, RoadNode } from "../../domain/roadLayout";
import type { RoadRow } from "../../domain/roadRows";
import { roadVines, storyVines, type RoadVine } from "../../domain/roadVines";
import type { PathSkill, PathUnit, PositionKey } from "../../domain/pathProgress";
import { usePathTheme } from "../../theme/PathThemeContext";
import { useRoadPoses } from "../../lib/journeyAnimator";
import { SkillNode } from "./SkillNode";
import { SkillGroupNode } from "./SkillGroupNode";
import { DownVine, ParsleyLeaf, SideVine } from "./parsley/Parsley";
import { NODE_HEIGHT_RATIO, VINE_END_TUCK, type LeafPose } from "./parsley/parsleyArt";
import { useRoadLayout, useRoadMetrics, type RoadMetrics } from "./useRoadLayout";
import styles from "./SkillRoad.module.css";

/**
 * `left` for a node centred at `pct`% of the container.
 *
 * The clamp is the load-bearing part, and it has to happen in CSS rather than
 * in computeRoadLayout: the layout's own clamp keeps a node's centre a fixed
 * number of LOGICAL units from the edge, but that many logical units is a
 * fraction of the logical width, and that same fraction of a container
 * narrower than the logical width is fewer REAL pixels than this offset
 * subtracts. Mixing the two on a small phone pushes `left` negative and hangs
 * the card off the edge. min()/max() resolve against the actual used width,
 * whatever it turns out to be, so this stays correct without SkillRoad ever
 * measuring the container.
 *
 * `--skill-node-width` / `--story-node-width` (defaultPathTheme.module.css)
 * are the one place a node's real px width is stated — no JS constant
 * duplicates it here, so a skin can resize the node without touching this
 * file. The parsley layer reads the same properties back (useRoadMetrics) and
 * repeats this clamp in px, so each leaf lands under its node.
 */
function nodeLeft(pct: number, widthVar: "--skill-node-width" | "--story-node-width"): string {
  return `max(0px, min(calc(100% - var(${widthVar})), calc(${pct}% - var(${widthVar}) / 2)))`;
}

type StoryRow = Extract<RoadRow, { kind: "story" }>;
type SkillRoadNode = Extract<RoadNode, { kind: "skill" }>;

/**
 * The straight, branching road of a unit's standard skills, grown in parsley
 * (Qamooscheh-Android SkillRoad.kt): a leaf per lesson, closed until reached,
 * and a vine from each finished lesson to the next. Stories and listening
 * lessons are leaves too, reached by a vine growing sideways off the road.
 *
 * Two layers over one geometry: the parsley painted underneath, and one
 * absolutely-positioned wrapper per skill holding its <SkillNode>, the tap
 * target with the title on a plate. Both come from the same
 * computeRoadLayout output. The nodes are placed by percentage `left`
 * values, which need no measuring; the parsley is placed in px from the
 * measured width with the same clamp, so the two line up at any width.
 *
 * On a wide screen a fork keeps its alternates side by side, with a vine to
 * and from each; on a phone it collapses into one leaf (SkillGroupNode),
 * which grows one vine.
 */
export function SkillRoad({ unit, nextSkipTarget }: { unit: PathUnit; nextSkipTarget: PositionKey | null }) {
  const positions = unit.standardPositions;
  const theme = usePathTheme();
  const { rows, layout, layoutConfig, collapseForks, isMobile } = useRoadLayout(unit);
  const roadRef = useRef<HTMLDivElement>(null);
  const metrics = useRoadMetrics(roadRef, isMobile);
  const poses = useRoadPoses();
  const { logicalWidth } = layoutConfig;
  const Motif = theme.motif;

  if (rows.length === 0) return null;
  const pct = (x: number) => (x / logicalWidth) * 100;
  const storyRow = (rowIndex: number) => rows[rowIndex] as StoryRow;

  // The leaf and the label on it follow the same pose: the label moves onto the leaf once it is open.
  const skillsOf = (node: SkillRoadNode): PathSkill[] => {
    const position = positions[node.positionIndex];
    return collapseForks ? position.skills : [position.skills[node.skillIndex]];
  };
  const skillLeafPose = (node: SkillRoadNode): LeafPose =>
    poses.leaf(skillsOf(node).map((s) => s.skillKey), positions[node.positionIndex].status !== "locked");
  const storyLeafPose = (skill: PathSkill): LeafPose => poses.leaf([skill.skillKey], skill.roadStatus !== "locked");

  return (
    <div ref={roadRef} className={styles.road} style={{ height: `${layout.totalHeight}px` }}>
      {/* Behind everything, and inert: decoration, never a hit target. */}
      {Motif && <Motif className={styles.motif} />}

      {metrics.width > 0 && metrics.nodeSize > 0 && (
        <ParsleyLayer
          rows={rows}
          unit={unit}
          layout={layout}
          logicalWidth={logicalWidth}
          metrics={metrics}
          skillsOf={skillsOf}
          skillLeafPose={skillLeafPose}
          storyLeafPose={storyLeafPose}
        />
      )}

      {layout.nodes.map((node) => {
        // Where a branch leaves the road: nothing to draw, the vines meet there.
        if (node.kind === "junction") return null;

        if (node.kind === "story") {
          // Never `data-current-node`: a story does not move the cursor, so
          // scroll-to-current and the jump button ignore it.
          const { skill } = storyRow(node.rowIndex);
          return (
            <div
              key={`${unit.unitKey}#story#${skill.skillKey}`}
              className={styles.nodeWrap}
              style={{ left: nodeLeft(pct(node.x), "--story-node-width"), top: `${node.y}px` }}
              data-skill-key={skill.skillKey}
            >
              <SkillNode skill={skill} layout="story" leafOpen={storyLeafPose(skill) === "open"} />
            </div>
          );
        }

        const position = positions[node.positionIndex];
        const isGroup = collapseForks && position.skills.length > 1;
        const skill = position.skills[node.skillIndex];
        const leafOpen = skillLeafPose(node) === "open";
        return (
          <div
            // Position-based, not skill-based: a group node has no single
            // skill key, and a skill-keyed list would remount the entire
            // road when the breakpoint is crossed.
            key={`${position.skills[0].unitKey}#${node.positionIndex}#${node.skillIndex}`}
            className={styles.nodeWrap}
            style={{ left: nodeLeft(pct(node.x), "--skill-node-width"), top: `${node.y}px` }}
            // From the POSITION's status, not the skill's — there's at most
            // one "current" standard position across the whole journey, and
            // a collapsed fork has no per-skill node for PathPage's
            // scroll-to-current effect to find otherwise.
            data-current-node={position.status === "current" ? "" : undefined}
            data-skill-key={skill.skillKey}
          >
            {isGroup ? (
              <SkillGroupNode position={position} nextSkipTarget={nextSkipTarget} leafOpen={leafOpen} />
            ) : (
              <SkillNode
                skill={skill}
                nextSkipTarget={nextSkipTarget}
                markCompleted={position.skills.length > 1}
                siblings={position.skills}
                leafOpen={leafOpen}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

interface ParsleyLayerProps {
  rows: RoadRow[];
  unit: PathUnit;
  layout: ReturnType<typeof computeRoadLayout>;
  logicalWidth: number;
  metrics: RoadMetrics;
  skillsOf: (node: SkillRoadNode) => PathSkill[];
  skillLeafPose: (node: SkillRoadNode) => LeafPose;
  storyLeafPose: (skill: PathSkill) => LeafPose;
}

/** The road's leaves and vines, in px, under the nodes. */
function ParsleyLayer({ rows, unit, layout, logicalWidth, metrics, skillsOf, skillLeafPose, storyLeafPose }: ParsleyLayerProps) {
  const poses = useRoadPoses();
  const positions = unit.standardPositions;
  const { width, nodeSize, storySize } = metrics;
  const nodeHeight = nodeSize * NODE_HEIGHT_RATIO;
  const storyHeight = storySize * NODE_HEIGHT_RATIO;
  const vines = roadVines(positions, layout);
  const branches = storyVines(rows, positions, layout);

  const centreX = (x: number) => (width * x) / logicalWidth;
  // Clamped against the real width like nodeLeft, so a narrow phone can't hang a leaf off the edge.
  const leftOf = (x: number, size: number) => Math.min(Math.max(0, width - size), Math.max(0, centreX(x) - size / 2));
  const startXOf = (vine: RoadVine) => leftOf(vine.fromX, nodeSize) + nodeSize / 2;
  const endXOf = (vine: RoadVine) => leftOf(vine.toX, nodeSize) + nodeSize / 2;
  const endYOf = (vine: RoadVine) => vine.toY - nodeHeight / 2 + VINE_END_TUCK;

  // Where a side vine leaves the road: on the grown vine nearest its story, which beside a fork is not the centre.
  const spurStart = (y: number, storyX: number, centre: number) => {
    let best: number | null = null;
    for (const vine of vines) {
      if (!vine.grown || y <= vine.fromY || y >= endYOf(vine)) continue;
      const x = startXOf(vine) + (endXOf(vine) - startXOf(vine)) * ((y - vine.fromY) / (endYOf(vine) - vine.fromY));
      if (best == null || Math.abs(storyX - x) < Math.abs(storyX - best)) best = x;
    }
    return best ?? centre;
  };

  return (
    <div className={styles.parsley}>
      {vines.map((vine) => {
        const pose = poses.vine(vine.skillKeys, vine.toSkillKeys, vine.grown);
        if (pose === "idle" && !vine.showsSeed) return null;
        return (
          <DownVine
            key={`vine#${vine.skillKeys.join(",")}>${vine.toSkillKeys.join(",")}`}
            pose={pose}
            x={startXOf(vine)}
            y={vine.fromY}
            length={endYOf(vine) - vine.fromY}
            endOffsetX={endXOf(vine) - startXOf(vine)}
          />
        );
      })}

      {branches.map((branch) => {
        const pose = poses.branch(branch.storyKeys, branch.grown);
        // Only the road below the last lesson leaves a seed behind: the others start at no lesson.
        if (pose === "idle" && branch.kind !== "tail") return null;
        const key = `${branch.kind}#${branch.storyKeys.join(",")}`;
        if (branch.kind === "spur") {
          // As far as the story's leaf, tucked under its near side.
          const story = leftOf(branch.toX, storySize) + storySize / 2;
          const from = spurStart(branch.fromY, story, centreX(branch.fromX));
          const reach = storySize * 0.3;
          return <SideVine key={key} pose={pose} fromX={from} toX={story > from ? story - reach : story + reach} y={branch.fromY} />;
        }
        if (branch.kind === "head") {
          return <DownVine key={key} pose={pose} x={centreX(branch.fromX)} y={branch.fromY} length={branch.toY - nodeHeight / 2 + VINE_END_TUCK - branch.fromY} />;
        }
        // From under the middle of the last lesson's leaf, like the vines between lessons.
        return <DownVine key={key} pose={pose} x={centreX(branch.fromX)} y={branch.fromY} length={Math.max(0, branch.toY - branch.fromY)} />;
      })}

      {layout.nodes.map((node) => {
        if (node.kind === "skill") {
          const skills = skillsOf(node);
          return (
            <ParsleyLeaf
              key={`leaf#${node.positionIndex}#${node.skillIndex}`}
              pose={skillLeafPose(node)}
              height={nodeHeight}
              centreX={leftOf(node.x, nodeSize) + nodeSize / 2}
              centreY={node.y}
              stowed={skills.every((s) => s.stowed)}
            />
          );
        }
        if (node.kind === "story") {
          const { skill } = rows[node.rowIndex] as StoryRow;
          return (
            <ParsleyLeaf
              key={`leaf#${skill.skillKey}`}
              pose={storyLeafPose(skill)}
              height={storyHeight}
              centreX={leftOf(node.x, storySize) + storySize / 2}
              centreY={node.y}
            />
          );
        }
        return null;
      })}
    </div>
  );
}
