// One "play this recording" call for everything that can be played. There is
// no text-to-speech: a line plays its recording in the voice chosen for it
// (domain/recordings.ts), then in each other voice that recorded it if a file
// won't load, and nothing at all when no voice recorded it (features.yaml's
// audio-recordings-voices, recording-voice-fallback).

export interface PlaybackRequest {
  /** Absolute URL of the recording, or null when there is none (then nothing plays). */
  url: string | null;
  /** Recordings to try in turn when `url` won't load (the same line in the course's other voices). */
  fallbackUrls?: readonly string[];
  /** Playback speed, 1 by default — SLOW_RATE for the slowed replay (issue #36). A recording keeps its pitch. */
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

/** Whatever is playing now. One voice at a time, app-wide: picking a word-bank tile while the prompt is still playing cuts the prompt off. */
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

function start({ url, fallbackUrls = [], rate = 1 }: PlaybackRequest, onEnd: (completed: boolean) => void): { stop: () => void } {
  let ended = false;
  const finish = (completed = false) => {
    if (ended) return;
    ended = true;
    onEnd(completed);
  };

  let stopped = false;
  let audio: HTMLAudioElement | null = null;

  const urls = [...new Set([url, ...fallbackUrls].filter((u): u is string => !!u))];
  const playFrom = (index: number) => {
    if (stopped) return;
    if (index >= urls.length) {
      // No voice's take would play: nothing does.
      audio = null;
      finish();
      return;
    }
    const current = new Audio(urls[index]);
    audio = current;
    // Pitch is preserved by default: slowed, a voice still sounds like itself.
    current.playbackRate = rate;
    current.onended = () => finish(true);
    // A file that won't load gives way to the next voice's take.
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
      finish();
    },
  };
}
