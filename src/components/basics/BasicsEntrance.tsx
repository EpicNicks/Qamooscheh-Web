import type { RefObject } from "react";
import { useNavigate } from "react-router-dom";
import { useBasics } from "../../hooks/useBasics";
import { slidePage } from "../../lib/slidePage";
import styles from "./Basics.module.css";

/**
 * The way into Journey Basics: a side node at the very start of the Journey,
 * on a vine that grows out of the road and runs off the left of the screen,
 * where the Basics screen slides in from. Nothing on a course without Basics.
 */
export function BasicsEntrance({ pageRef }: { pageRef: RefObject<HTMLElement | null> }) {
  const navigate = useNavigate();
  const { available, lessons, statuses, next } = useBasics();
  if (!available || !lessons?.length) return null;

  const done = lessons.filter((lesson) => statuses.has(lesson.key)).length;

  async function open() {
    await slidePage(pageRef.current, 0, 1);
    navigate("/basics");
  }

  return (
    <div className={styles.entrance}>
      <svg className={styles.vine} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path d="M 0,40 C 20,10 35,70 55,45 S 85,20 100,100" />
      </svg>
      <button type="button" className={styles.entranceNode} onClick={() => void open()}>
        <span className={styles.entranceGlyph} aria-hidden="true">
          ا ب
        </span>
        <span>
          <span className={styles.entranceTitle}>Journey Basics</span>
          <span className={styles.entranceHint}>{next ? (done > 0 ? `${done} of ${lessons.length} done` : "New to the script? Start here") : "All done"}</span>
        </span>
      </button>
    </div>
  );
}
