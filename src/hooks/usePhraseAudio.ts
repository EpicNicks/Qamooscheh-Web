// Drives one "play this phrase" control — the play/replay button plus the
// autoplay-on-load behavior, shared by every exercise-type component via
// components/lesson/ExercisePrompt.tsx. Plays the phrase's recording, trying
// each other voice's take if one won't load; with no recording nothing plays
// (there is no text-to-speech — see domain/playback.ts).
import { useEffect, useRef, useState } from "react";
import { play as startPlayback, slowPlayback } from "../domain/playback";

export type PhraseAudioStatus = "idle" | "playing";

export interface PhraseAudio {
  status: PhraseAudioStatus;
  /** Cancels whatever's still playing (if anything) and starts this phrase again from the beginning. */
  play: () => void;
  /** The same, slowed down (issue #36). */
  playSlow: () => void;
}

export function usePhraseAudio(params: {
  /** The phrase as written — only what autoplay keys on, so a new phrase plays once. */
  text: string;
  /** The recording's URLs, best first (useRecordings' phraseUrls). Empty: there is nothing to play. */
  audioUrls: readonly string[];
  /** The dedicated slow recording of the first URL's voice, when there is one: playSlow plays it at normal speed instead of slowing the normal take down. */
  slowAudioUrl?: string | null;
  /** Fires play() once, the first time text and a recording are both available — mirrors user_prefs.autoplay_audio. */
  autoplay?: boolean;
}): PhraseAudio {
  const { text, audioUrls, slowAudioUrl, autoplay } = params;
  const [status, setStatus] = useState<PhraseAudioStatus>("idle");
  const [audioUrl = null, ...fallbackUrls] = audioUrls;

  const stopRef = useRef<() => void>(() => {});
  // Bumped on every play() — guards against a cancelled/replaced playback's
  // onEnd firing after a NEWER playback has already started, which would
  // otherwise mark this render's playback idle out from under it.
  const generationRef = useRef(0);

  function play(rate = 1, url: string | null = audioUrl, fallbacks: readonly string[] = fallbackUrls) {
    if (!url) return;
    stopRef.current();
    const generation = ++generationRef.current;
    setStatus("playing");

    function finish() {
      if (generation === generationRef.current) setStatus("idle");
    }

    stopRef.current = startPlayback({ url, fallbackUrls: fallbacks, rate }, finish).stop;
  }

  // Stop on unmount — a phrase shouldn't keep talking after its exercise has
  // already been left.
  useEffect(() => () => stopRef.current(), []);

  useEffect(() => {
    if (autoplay && audioUrl && text) play();
    // Deliberately keyed on the phrase itself, not on `play` (a new function
    // identity every render) or `autoplay` (a static per-page preference,
    // not something that should replay a phrase already in progress if it
    // somehow changed mid-exercise).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, audioUrl]);

  return {
    status,
    play: () => play(),
    playSlow: () => {
      const slow = slowPlayback(audioUrl, slowAudioUrl);
      play(slow.rate, slow.url);
    },
  };
}
