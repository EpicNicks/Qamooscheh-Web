import { useEffect, useRef } from "react";
import { listenReadyCaption, startsListenReady } from "../../domain/listenReady";
import styles from "./ListenReady.module.css";

interface ListenReadyProps {
  /** "Question X": questions finished so far + 1, as the progress bar counts. */
  number: number;
  /** False in a practice round or checkpoint, which pay no XP: the caption doesn't mention it. */
  paysXp: boolean;
  onPlay: () => void;
  /** Set as the press is made: the button shrinks away while the question comes in. */
  leaving: boolean;
  /** Off under a modal (the Skip one): Enter and Space are its business then. */
  disabled?: boolean;
}

/**
 * What a listening question shows before its first play (domain/listenReady.ts):
 * nothing to answer, only one big play button, which is that first play.
 */
export function ListenReady({ number, paysXp, onPlay, leaving, disabled }: ListenReadyProps) {
  const onPlayRef = useRef(onPlay);
  useEffect(() => {
    onPlayRef.current = onPlay;
  });
  useEffect(() => {
    if (disabled || leaving) return;
    const onKey = (e: KeyboardEvent) => {
      if (!startsListenReady(e.key, e.ctrlKey || e.metaKey || e.altKey || e.shiftKey)) return;
      // A focused button or field handles its own Enter/Space.
      const target = e.target as HTMLElement | null;
      if (target?.closest("button, input, textarea, select, a, [contenteditable]")) return;
      e.preventDefault();
      onPlayRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [disabled, leaving]);

  return (
    <section className={`${styles.ready} ${leaving ? styles.leaving : ""}`} aria-labelledby="listen-ready-title">
      <p className={styles.kicker}>Listening</p>
      <h2 id="listen-ready-title" className={styles.title}>
        Question {number}
      </h2>
      <div className={styles.stage}>
        <span className={styles.ring} aria-hidden="true" />
        <button type="button" className={styles.play} onClick={onPlay} disabled={disabled || leaving} aria-label={`Play question ${number}`}>
          <svg viewBox="0 0 24 24" width="72" height="72" aria-hidden="true">
            <path d="M8 5v14l11-7z" fill="currentColor" />
          </svg>
        </button>
      </div>
      <p className={styles.caption}>{listenReadyCaption(paysXp)}</p>
      <p className={styles.keyHint}>Press Enter or Space to play</p>
    </section>
  );
}
