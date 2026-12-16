import { useLayoutEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useBasics } from "../hooks/useBasics";
import { FROM_BASICS, slidePage } from "../lib/slidePage";
import { findGlossaryByRef, glossaryForCourse } from "../domain/glossaryContent";
import { CheckIcon } from "../components/common/icons";
import { Button } from "../components/common/Button";
import { Spinner } from "../components/common/Spinner";
import { ErrorBanner } from "../components/common/ErrorBanner";
import styles from "../components/basics/Basics.module.css";

/** Journey Basics: every lesson in order, none of them locked and each one skippable on the spot. */
export function BasicsPage() {
  const navigate = useNavigate();
  const { courseCode, available, lessons, statuses, next, record, isLoading, isError } = useBasics();
  const pageRef = useRef<HTMLDivElement>(null);
  const ready = !isLoading && !isError && !!lessons;

  useLayoutEffect(() => {
    if (ready) void slidePage(pageRef.current, -1, 0);
  }, [ready]);

  if (isLoading) return <Spinner label="Loading Journey Basics…" />;
  if (isError) return <ErrorBanner message="Couldn't load Journey Basics." />;
  if (!available || !lessons) return <ErrorBanner message="This course has no Journey Basics." />;

  const letters = findGlossaryByRef(glossaryForCourse(courseCode), "abjad");

  async function back() {
    await slidePage(pageRef.current, 0, -1);
    navigate("/path", { state: FROM_BASICS });
  }

  return (
    <div ref={pageRef} className={styles.page}>
      <div>
        <Button variant="ghost" onClick={() => void back()}>
          Back to the Journey →
        </Button>
      </div>
      <header>
        <h1 className={styles.heading}>Journey Basics</h1>
        <p className={styles.intro}>
          Short lessons on how the script works. Skip anything you already know.
          {letters && (
            <>
              {" "}
              In a hurry? <Link to="/glossary/abjad">See all the letters in the glossary</Link>.
            </>
          )}
        </p>
      </header>
      <ol className={styles.trail}>
        {lessons.map((lesson, index) => {
          const status = statuses.get(lesson.key);
          const isNext = next?.key === lesson.key;
          const label = status === "completed" ? "Done" : status === "skipped" ? "Skipped" : isNext ? "Up next" : null;
          return (
            <li key={lesson.key} className={[styles.row, status === "completed" && styles.completed, isNext && styles.next].filter(Boolean).join(" ")}>
              <span className={styles.bead} aria-hidden="true">
                {status === "completed" ? <CheckIcon /> : index + 1}
              </span>
              <button type="button" className={styles.lessonButton} onClick={() => navigate(`/basics/${lesson.key}`)}>
                {lesson.title}
                {label && <span className={styles.status}>{label}</span>}
              </button>
              {!status && (
                <button type="button" className={styles.skip} aria-label={`Skip ${lesson.title}`} onClick={() => void record("skip", lesson.key)}>
                  Skip
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
