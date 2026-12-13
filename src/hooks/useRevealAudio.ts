// Reads a revealed answer (domain/answerReveals.ts) aloud — its own recorded
// variant only, through the same voice choice and playback every other
// recording uses. No recording, no sound, as everywhere (there is no
// text-to-speech).
import { useCallback, useMemo } from "react";
import { useRecordings } from "./useRecordings";
import { play } from "../domain/playback";
import { revealAudio, type AnswerReveal } from "../domain/answerReveals";
import type { ExerciseArtifact } from "../types/content";

export interface RevealAudio {
  /** Plays `reveal`'s recording when it has one; a no-op otherwise. */
  play: (reveal: AnswerReveal) => void;
  /** Whether `reveal` has a recording of its own — what decides if its accordion shows a play button. */
  has: (reveal: AnswerReveal) => boolean;
}

/** `exercise` is the answer under review (null when none is). */
export function useRevealAudio(exercise: ExerciseArtifact | null): RevealAudio {
  const recordings = useRecordings(exercise);
  const playReveal = useCallback(
    (reveal: AnswerReveal) => {
      if (!exercise) return;
      const [url, ...fallbackUrls] = recordings.phraseUrls(revealAudio(exercise, reveal.index), exercise.speaker);
      if (url) play({ url, fallbackUrls });
    },
    [exercise, recordings],
  );
  const has = useCallback((reveal: AnswerReveal) => !!exercise && revealAudio(exercise, reveal.index) !== null, [exercise]);
  return useMemo(() => ({ play: playReveal, has }), [playReveal, has]);
}
