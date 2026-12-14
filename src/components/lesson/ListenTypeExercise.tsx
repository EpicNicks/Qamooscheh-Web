import { useEffect, useState } from "react";
import { useRecordings } from "../../hooks/useRecordings";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { MAX_PLAYS, useListenPlays } from "../../hooks/useListenPlays";
import { displayDirection } from "../../domain/annotation";
import { PlayAudioButton } from "./PlayAudioButton";
import { TypeInExercise } from "./TypeInExercise";
import { ListenReady } from "./ListenReady";
import type { ExerciseProps } from "./ExerciseRenderer";
import styles from "./Exercise.module.css";
import readyStyles from "./ListenReady.module.css";

/** How long the ready button takes to shrink away before the question replaces it (ListenReady.module.css's .leaving). */
const LEAVE_MS = 220;

/**
 * Listening test (`listen_type`, API_SPEC.md §2.3 point 8): the learner hears
 * the prompt's recording, its text stays hidden until they have answered, and
 * they type what they heard. It is a type-in exercise in every other respect —
 * same field, keyboards and grader — so it wraps TypeInExercise with the
 * audio-only prompt in place of the written one.
 *
 * Three plays, each after the first paying less (the server prices the answer
 * at attempt max(attempt, playsUsed)). There are no hints, no retype, and no
 * synthetic-voice fallback: without a recording there is nothing to hear, so
 * the text is never shown in its place (a lesson holding such an exercise is
 * declined and repacks leave it out, see isPlayable). Nothing autoplays, since
 * a play the learner didn't ask for would still cost XP.
 *
 * Given `listenReady`, it opens on the ready screen (features.yaml's
 * listening-ready-screen): nothing to answer until its button is pressed, and
 * that press is the first play, at normal speed. A retried question mounts
 * afresh, plays reset, so it shows the ready screen again.
 */
export function ListenTypeExercise(props: ExerciseProps) {
  const { exercise, textSettings, reviewedAnswer, listenReady, disabled } = props;
  const recordings = useRecordings();
  const audioUrl = recordings.phraseUrl(exercise.promptAudio, exercise.speaker);
  const slowAudioUrl = recordings.slowPhraseUrl(exercise.promptAudio, exercise.promptSlowAudio, exercise.speaker);
  const answered = !!reviewedAnswer;
  const plays = useListenPlays(audioUrl, answered, slowAudioUrl);
  const direction = displayDirection(exercise.prompt, textSettings?.display ?? "native");
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  // Fixed at mount: whether this question opened on the ready screen at all.
  const [fromReady] = useState(() => !!listenReady && !answered && audioUrl !== null);
  const [phase, setPhase] = useState<"ready" | "leaving" | "asking">(fromReady ? "ready" : "asking");

  useEffect(() => {
    if (phase !== "leaving") return;
    const timer = window.setTimeout(() => setPhase("asking"), reducedMotion ? 0 : LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [phase, reducedMotion]);

  if (phase !== "asking" && listenReady) {
    return (
      <ListenReady
        number={listenReady.number}
        paysXp={listenReady.paysXp}
        leaving={phase === "leaving"}
        disabled={disabled}
        onPlay={() => {
          if (phase !== "ready") return;
          // Always normal speed. play() cuts off whatever else is playing, such as the last answer's clip.
          plays.play();
          setPhase("leaving");
        }}
      />
    );
  }

  const promptSlot = (
    <div className={styles.promptRow}>
      {answered ? (
        <p className={styles.prompt} dir={direction}>
          {exercise.prompt}
        </p>
      ) : (
        <p className={styles.prompt}>Type what you hear.</p>
      )}
      {audioUrl !== null && (
        <PlayAudioButton
          status={plays.status}
          onClick={plays.play}
          onSlowClick={plays.playSlow}
          disabled={!plays.canPlay}
        />
      )}
      {audioUrl !== null && !answered && (
        <span className={styles.note} role="status">
          {plays.completed >= MAX_PLAYS ? "No plays left" : `Plays heard: ${plays.completed} of ${MAX_PLAYS}. Each play after the first lowers the XP.`}
        </span>
      )}
      {answered && plays.completed > 1 && (
        <span className={styles.note} role="status">
          You played it more than once
        </span>
      )}
    </div>
  );

  const question = <TypeInExercise {...props} autoplayAudio={false} promptSlot={promptSlot} listenPlays={plays.playsUsed} retype={undefined} />;
  return fromReady ? <div className={readyStyles.enter}>{question}</div> : question;
}
