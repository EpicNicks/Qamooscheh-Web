import { useEffect, useRef } from "react";
import { Button } from "../common/Button";
import styles from "./VowelMarksOffer.module.css";

/** "My book" with its reading aids, and as it's usually written. */
export const VOWEL_MARKS_EXAMPLE_WITH = "کِتابِ مَن";
export const VOWEL_MARKS_EXAMPLE_WITHOUT = "کتاب من";

/**
 * The one-time offer to turn vowel marks and the ezafe off once a learner
 * reaches unit 2 (Qamooscheh-Android#180, ledger vowel-marks-offer). Escape
 * or a click outside keeps the marks, as "Keep them for now" does.
 */
export function VowelMarksOffer({ onTurnOff, onKeep }: { onTurnOff: () => void; onKeep: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>("button")?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onKeep();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onKeep]);

  return (
    <div className={styles.overlay} onClick={onKeep}>
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="vowel-marks-offer-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="vowel-marks-offer-title" className={styles.title}>
          Read Persian the way it's written
        </h2>
        <p className={styles.body}>
          Everyday Persian leaves out the short-vowel marks and the ezafe. You've seen enough words now to start reading
          without them.
        </p>
        <dl className={styles.examples}>
          <div className={styles.example}>
            <dt>With marks</dt>
            <dd className={styles.persian} dir="rtl" lang="fa">
              {VOWEL_MARKS_EXAMPLE_WITH}
            </dd>
          </div>
          <div className={styles.example}>
            <dt>As it's written</dt>
            <dd className={styles.persian} dir="rtl" lang="fa">
              {VOWEL_MARKS_EXAMPLE_WITHOUT}
            </dd>
          </div>
        </dl>
        <p className={styles.note}>
          You can change this any time in the lesson settings or in Settings ("Show vowel marks and the ezafe").
        </p>
        <div className={styles.actions}>
          <Button variant="secondary" onClick={onKeep}>
            Keep them for now
          </Button>
          <Button onClick={onTurnOff}>Turn them off</Button>
        </div>
      </div>
    </div>
  );
}
