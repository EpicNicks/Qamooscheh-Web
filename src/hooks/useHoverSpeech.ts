// Playing a sentence's words as the learner hovers (or focuses, or taps)
// them, issue #35 — the course-language words, while
// localAppPrefs.speakHoveredWords is on. A word plays its own recording
// (hooks/useRecordings.ts), in the next voice that recorded it when the chosen
// one didn't; a word no voice recorded, or an English one, plays nothing
// (there is no text-to-speech). Only after the pointer rests on a word for a
// moment, so sweeping it across a sentence doesn't fire a burst of words.
import { useMemo } from "react";
import { useBootstrap } from "./useBootstrap";
import { useLocalAppPref } from "./useLocalAppPref";
import { useRecordings } from "./useRecordings";
import { getLanguageInfo, getSpeechLang } from "../domain/language";
import { play } from "../domain/playback";
import { isMainStoryAudioPlaying } from "../domain/storyAudioState";

const NO_TAGS: readonly string[] = [];

/** How long the pointer rests on a word before it's read. */
const DWELL_MS = 250;

export interface WordSpeech {
  /** The pointer or focus arrived on `word` (shown by `owner`, any object that stands for that one rendering of it): read it once it has rested there. Leaving is cancelHoverSpeech. */
  start: (word: string, owner: object) => void;
}

// One pending word app-wide: arriving on a word replaces whichever was
// waiting, wherever on the page it was. (One playing word app-wide is
// domain/playback.ts's own rule.) Its owner says whose it is, so a word
// unmounting doesn't cancel another word's wait.
let pending: { timer: ReturnType<typeof setTimeout>; owner: object } | null = null;

function clearPending() {
  if (pending) clearTimeout(pending.timer);
  pending = null;
}

/** `owner`'s word was left, or went away, before it was read: don't read it — if it's the one waiting. A word already being read finishes. */
export function cancelHoverSpeech(owner: object): void {
  if (pending?.owner === owner) clearPending();
}

/** The play-on-hover control for a sentence tagged with `tags` (how a word finds its recording), or null when words aren't to be played. */
export function useHoverSpeech(tags: readonly string[] = NO_TAGS): WordSpeech | null {
  const courseCode = useBootstrap().data?.course?.code ?? null;
  const [speakNative] = useLocalAppPref("speakHoveredWords", true);
  const recordings = useRecordings();

  return useMemo(() => {
    const courseLang = getLanguageInfo(courseCode)?.speechLang ?? null;
    if (!courseLang || !speakNative) return null;
    return {
      start(word, owner) {
        clearPending();
        const timer = setTimeout(() => {
          pending = null;
          // The story reader's narration isn't interrupted for a word.
          if (isMainStoryAudioPlaying()) return;
          if (getSpeechLang(courseCode, word) !== courseLang) return;
          const [url, ...fallbackUrls] = recordings.wordUrls(word, tags);
          if (url) play({ url, fallbackUrls });
        }, DWELL_MS);
        pending = { timer, owner };
      },
    };
  }, [courseCode, speakNative, recordings, tags]);
}
