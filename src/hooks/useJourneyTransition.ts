import { useLayoutEffect, useRef } from "react";
import { diffPathProgress, type PathUnit } from "../domain/pathProgress";
import {
  clearPendingCompletion,
  lastShownPath,
  rememberShownPath,
  takePendingCompletion,
} from "../lib/journeyTransition";
import {
  roadJourneyAnimator,
  type JourneyAnimator,
} from "../lib/journeyAnimator";

/**
 * Plays the completion animation once when the Journey's path changes after a
 * graded pass (see lib/journeyTransition.ts). `path` must be the settled path:
 * pass an empty one while loading. A layout effect, so the new vines and
 * leaves are held back before the road first paints them grown.
 */
export function useJourneyTransition(
  path: PathUnit[],
  animator: JourneyAnimator = roadJourneyAnimator,
) {
  const playing = useRef(false);

  useLayoutEffect(() => {
    if (path.length === 0) return;
    const before = lastShownPath();
    const keys = takePendingCompletion();
    if (!keys || !before) {
      rememberShownPath(path);
      return;
    }
    if (before === path || playing.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      clearPendingCompletion();
      rememberShownPath(path);
      return;
    }
    // A finish lands as two pieces, the cursor (bootstrap) and the completed keys (their own fetch), in either
    // order. Until the pass shows as completed in the new path, keep the old baseline so the diff still sees
    // the cursor move; the pending record's timeout drops a half that never arrives.
    const transition = keys
      .filter((key) =>
        path.some((u) =>
          u.standardPositions.some((p) =>
            p.skills.some((s) => s.skillKey === key && s.completed),
          ),
        ),
      )
      .map((key) => diffPathProgress(before, path, key))
      .find((t) => t != null);
    if (!transition) return;
    rememberShownPath(path);
    clearPendingCompletion();
    playing.current = true;
    animator.hold(transition);
    void (async () => {
      try {
        // Wait a frame so the road has drawn the held state the animation grows out of.
        await new Promise((resolve) => requestAnimationFrame(resolve));
        // Every new vine at once, the side vines to newly reached stories with them (journey-transition-all-at-once).
        await animator.drawEdges(transition.edges, transition.openedStoryKeys);
        await animator.playUnlock([...transition.unlockedSkillKeys, ...transition.openedStoryKeys]);
      } finally {
        animator.release();
        playing.current = false;
      }
    })();
  }, [path, animator]);
}
