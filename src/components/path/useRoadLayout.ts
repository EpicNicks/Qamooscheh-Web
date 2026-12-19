// A unit's road geometry, shared by SkillRoad and the Journey Basics leaf
// that sits over its first lesson.
import { useLayoutEffect, useState, type RefObject } from "react";
import { computeRoadLayout } from "../../domain/roadLayout";
import { buildRoadRows } from "../../domain/roadRows";
import type { PathUnit } from "../../domain/pathProgress";
import { usePathTheme } from "../../theme/PathThemeContext";
import { useIsMobile } from "../../hooks/useMediaQuery";

export interface RoadMetrics {
  /** The road's real width, and its lesson and story node widths, in px; 0 until measured. */
  width: number;
  nodeSize: number;
  storySize: number;
}

/** The px the parsley layer needs, measured before paint and again whenever the road resizes. */
export function useRoadMetrics(ref: RefObject<HTMLDivElement | null>, isMobile: boolean): RoadMetrics {
  const [metrics, setMetrics] = useState<RoadMetrics>({ width: 0, nodeSize: 0, storySize: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const style = getComputedStyle(el);
      const next = {
        width: el.clientWidth,
        nodeSize: parseFloat(style.getPropertyValue("--skill-node-width")) || 0,
        storySize: parseFloat(style.getPropertyValue("--story-node-width")) || 0,
      };
      setMetrics((prev) => (prev.width === next.width && prev.nodeSize === next.nodeSize && prev.storySize === next.storySize ? prev : next));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, isMobile]);
  return metrics;
}

/** A unit's road for this width: its rows, the layout config in use and where every node goes. */
export function useRoadLayout(unit: PathUnit) {
  const positions = unit.standardPositions;
  const rows = buildRoadRows(unit);
  const theme = usePathTheme();
  const isMobile = useIsMobile();
  // The phone variant when the theme supplies one; a skin that doesn't is
  // simply the same road at every width, which is a legitimate answer for a
  // skin. Picked here, not in PathThemeProvider — the provider's job is to
  // supply a theme value, and returning a different object per viewport
  // would break identity comparisons on an exported const.
  const layoutConfig = (isMobile && theme.mobileLayout) || theme.layout;

  // On a phone a forked position renders as ONE composite node
  // (SkillGroupNode): a phone can't show several lesson titles legibly side
  // by side. The geometry module needs no opinion about why: a collapsed
  // fork is arithmetically a singleton, so it is simply asked for one node at
  // that position instead of N.
  const collapseForks = isMobile;
  const layout = computeRoadLayout(
    rows.map((row) =>
      row.kind === "position"
        ? { kind: "position", count: collapseForks ? 1 : positions[row.positionIndex].skills.length }
        : { kind: "story", side: row.side },
    ),
    layoutConfig,
  );

  return { rows, layout, layoutConfig, collapseForks, isMobile };
}

