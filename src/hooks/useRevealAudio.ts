// Reads a revealed answer (domain/answerReveals.ts) aloud — its own recorded
// variant only, through the same voice choice and playback every other
// recording uses. No recording, no sound, as everywhere (there is no
// text-to-speech).
import { useCallback } from "react";
import { useRecordings } from "./useRecordings";
import { play } from "../domain/playback";
import { revealAudio, type AnswerReveal } from "../domain/answerReveals";
import type { ExerciseArtifact } from "../types/content";

/** Plays `reveal`'s recording when it has one; a no-op otherwise. `exercise` is the answer under review (null when none is). */
export function useRevealAudio(exercise: ExerciseArtifact | null): (reveal: AnswerReveal) => void {
  const recordings = useRecordings(exercise);
  return useCallback(
    (reveal: AnswerReveal) => {
      if (!exercise) return;
      const [url, ...fallbackUrls] = recordings.phraseUrls(revealAudio(exercise, reveal.index), exercise.speaker);
      if (url) play({ url, fallbackUrls });
    },
    [exercise, recordings],
  );
}
