// One "read this aloud" call for everything that can be played: a recording
// when there is one (domain/recordings.ts picks it), text-to-speech when there
// isn't, or when the recording fails to load — a course version published
// before its recordings were, or a CDN that hasn't got the file yet, still
// reads aloud rather than going quiet.
import { speak } from "./tts";

export interface PlaybackRequest {
  /** Absolute URL of the recording, or null to go straight to text-to-speech. */
  url: string | null;
  /** Recordings to try in turn when `url` won't load (the same line in the course's other voices), before text-to-speech. */
  fallbackUrls?: readonly string[];
  /** What text-to-speech reads when there's no playable recording. */
  text: string;
  /** BCP-47 tag for text-to-speech (domain/language.ts). Null means no fallback: without a recording, nothing plays. */
  speechLang: string | null;
  /** Playback speed, 1 by default — SLOW_RATE for the slowed replay (issue #36). A recording keeps its pitch; text-to-speech reads slower. */
  rate?: number;
}

/** The slowed replay's speed: slow enough to hear each word, not so slow a recording smears. */
export const SLOW_RATE = 0.7;

/**
 * What the slow button plays: the voice's dedicated slow recording at normal
 * speed (it is already slow), or, with none, the normal recording slowed down.
 */
export function slowPlayback(audioUrl: string | null | undefined, slowUrl: string | null | undefined): { url: string | null; rate: number } {
  return slowUrl ? { url: slowUrl, rate: 1 } : { url: audioUrl ?? null, rate: SLOW_RATE };
}

/** Whatever is playing now. One voice at a time, app-wide: picking a word-bank tile while the prompt is still being read cuts the prompt off, the same as speak() cancelling its own queue. */
let active: { stop: () => void } | null = null;

/**
 * Starts playback, stopping whatever was already playing, and returns a
 * `stop`. `onEnd` fires exactly once — when playback finishes, is stopped, or
 * nothing could play — so a caller never has to tell those apart to know it's
 * over. A caller that does need to (a listening test charges only for a play
 * that ran to its end) reads `completed`.
 */
export function play(request: PlaybackRequest, onEnd: (completed: boolean) => void = () => {}): { stop: () => void } {
  active?.stop();
  const handle = start(request, onEnd);
  active = handle;
  return {
    stop: () => {
      handle.stop();
      if (active === handle) active = null;
    },
  };
}

function start({ url, fallbackUrls = [], text, speechLang, rate = 1 }: PlaybackRequest, onEnd: (completed: boolean) => void): { stop: () => void } {
  let ended = false;
  const finish = (completed = false) => {
    if (ended) return;
    ended = true;
    onEnd(completed);
  };

  // Stopping is once-only and ends this playback straight away: a stale
  // handle stopped again later (an unmounting prompt, long after a tile cut
  // it off) must not reach speak()'s stop, which cancels whatever the speech
  // engine is saying now — someone else's word.
  let stopped = false;
  let speech: { stop: () => void } | null = null;
  let audio: HTMLAudioElement | null = null;
  const fallback = () => {
    if (stopped || speech) return;
    if (speechLang) speech = speak(text, speechLang, () => finish(true), rate);
    else finish();
  };

  const urls = [...new Set([url, ...fallbackUrls].filter((u): u is string => !!u))];
  const playFrom = (index: number) => {
    if (stopped) return;
    if (index >= urls.length) {
      audio = null;
      fallback();
      return;
    }
    const current = new Audio(urls[index]);
    audio = current;
    // Pitch is preserved by default: slowed, a voice still sounds like itself.
    current.playbackRate = rate;
    current.onended = () => finish(true);
    // A file that won't load gives way to the next voice's take, and the last to text-to-speech.
    let failed = false;
    const next = () => {
      if (failed || audio !== current) return;
      failed = true;
      playFrom(index + 1);
    };
    current.onerror = next;
    // Autoplay blocked, or the source failed before onerror fired.
    current.play().catch(next);
  };
  playFrom(0);

  return {
    stop: () => {
      // Already over on its own: nothing of ours is still playing.
      if (stopped || ended) {
        stopped = true;
        return;
      }
      stopped = true;
      audio?.pause();
      speech?.stop();
      finish();
    },
  };
}
