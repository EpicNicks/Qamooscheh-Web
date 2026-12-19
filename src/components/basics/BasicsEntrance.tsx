import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useNavigate } from "react-router-dom";
import type { PathUnit } from "../../domain/pathProgress";
import { useBasics } from "../../hooks/useBasics";
import { slidePage } from "../../lib/slidePage";
import { useRoadLayout, useRoadMetrics } from "../path/useRoadLayout";
import { DownVine, ParsleyLeaf, SideVine } from "../path/parsley/Parsley";
import { NODE_HEIGHT_RATIO, VINE_END_TUCK } from "../path/parsley/parsleyArt";
import { LeafLabel, TitlePlate } from "../path/parsley/TitlePlate";
import nodeStyles from "../path/SkillNode.module.css";
import styles from "./Basics.module.css";

/** Above the leaf, room for its stem; below it, a stretch of vine before the first lesson. */
const LEAF_TOP_MARGIN = 24;
const VINE_BELOW_LEAF = 20;

/**
 * The way into Journey Basics (Qamooscheh-Android#192): an open leaf at the
 * very start of the Journey, over the first lesson, where the vine forks. One
 * arm runs off the left of the screen, where the Basics screen slides in
 * from, and the other down to the first lesson. Nothing on a course without
 * Basics.
 */
export function BasicsEntrance({ pageRef, unit }: { pageRef: RefObject<HTMLElement | null>; unit: PathUnit }) {
  const navigate = useNavigate();
  const { available, lessons, statuses, next } = useBasics();
  const ref = useRef<HTMLDivElement>(null);
  const { layout, layoutConfig, isMobile } = useRoadLayout(unit);
  const { width, nodeSize } = useRoadMetrics(ref, isMobile);
  const reach = useReach(ref, width);
  if (!available || !lessons?.length) return null;

  const done = lessons.filter((lesson) => statuses.has(lesson.key)).length;
  const hint = next ? (done > 0 ? `${done} of ${lessons.length} done` : "New to the script? Start here") : "All done";

  async function open() {
    await slidePage(pageRef.current, 0, 1);
    navigate("/basics");
  }

  const leafHeight = nodeSize * NODE_HEIGHT_RATIO;
  const height = LEAF_TOP_MARGIN + leafHeight + VINE_BELOW_LEAF;
  const leafY = LEAF_TOP_MARGIN + leafHeight / 2;
  const first = unit.unavailable ? undefined : layout.nodes.find((n) => n.kind === "skill");
  // Over the first lesson, clamped like the road's nodes so the two line up on a narrow phone too.
  const logicalX = first?.x ?? layoutConfig.logicalWidth / 2;
  const turn = Math.min(Math.max(0, width - nodeSize), Math.max(0, (width * logicalX) / layoutConfig.logicalWidth - nodeSize / 2)) + nodeSize / 2;
  // Down past this item and whatever lies before the road, to just under the first lesson's stem.
  const down = first && reach.toRoad != null ? height - leafY + reach.toRoad + first.y - leafHeight / 2 + VINE_END_TUCK : height - leafY;

  return (
    <div ref={ref} className={styles.entrance} style={{ height: nodeSize > 0 ? height : undefined }}>
      {width > 0 && nodeSize > 0 && (
        <>
          <div className={styles.entranceArt}>
            {/* Both arms start under the middle of the leaf, so it sits where they part. */}
            <SideVine pose="grown" fromX={turn} toX={-reach.offscreen - 8} y={leafY} />
            <DownVine pose="grown" x={turn} y={leafY} length={Math.max(0, down)} />
            <ParsleyLeaf pose="open" height={leafHeight} centreX={turn} centreY={leafY} />
          </div>
          <div className={styles.entranceNode} style={{ left: turn - nodeSize / 2, top: LEAF_TOP_MARGIN }}>
            <button type="button" className={nodeStyles.leafNode} onClick={() => void open()} aria-label={`Journey Basics, ${hint}`}>
              <LeafLabel open>
                <TitlePlate text="Journey Basics" tone="text" subtitle={hint} check={next ? undefined : "primary"} />
              </LeafLabel>
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * How far this item's left edge is from the screen's (the side vine runs
 * that far and a little more, under the sidebar), and how far its bottom is
 * from the top of the road after it (the vine down covers that gap).
 */
function useReach(ref: RefObject<HTMLDivElement | null>, width: number) {
  const [reach, setReach] = useState<{ offscreen: number; toRoad: number | null }>({ offscreen: 0, toRoad: null });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const box = el.getBoundingClientRect();
      const road = el.nextElementSibling?.getBoundingClientRect();
      const next = { offscreen: Math.max(0, box.left), toRoad: road ? road.top - box.bottom : null };
      setReach((prev) => (prev.offscreen === next.offscreen && prev.toRoad === next.toRoad ? prev : next));
    };
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, [ref, width]);
  return reach;
}
