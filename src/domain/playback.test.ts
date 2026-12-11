import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { play, SLOW_RATE, slowPlayback } from "./playback";

// A stand-in for the <audio> element playback drives, which a test can end or fail.
class FakeAudio {
  static instances: FakeAudio[] = [];
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  paused = false;
  playbackRate = 1;
  src: string;
  constructor(src: string) {
    this.src = src;
    FakeAudio.instances.push(this);
  }
  play() {
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
}

beforeEach(() => {
  FakeAudio.instances = [];
  vi.stubGlobal("Audio", FakeAudio);
});

afterEach(() => vi.unstubAllGlobals());

describe("slowPlayback", () => {
  it("plays the dedicated slow recording at normal speed when there is one", () => {
    expect(slowPlayback("https://cdn/a.mp3", "https://cdn/a-slow.mp3")).toEqual({ url: "https://cdn/a-slow.mp3", rate: 1 });
  });

  it("slows the normal recording down when there is no slow one", () => {
    expect(slowPlayback("https://cdn/a.mp3", null)).toEqual({ url: "https://cdn/a.mp3", rate: SLOW_RATE });
    expect(slowPlayback(null, undefined)).toEqual({ url: null, rate: SLOW_RATE });
  });
});

describe("play", () => {
  it("plays slowed at the requested rate (issue #36)", () => {
    play({ url: "https://cdn/a.mp3", rate: SLOW_RATE });
    expect(FakeAudio.instances[0].playbackRate).toBe(SLOW_RATE);
  });

  it("plays the recording when there is one", () => {
    play({ url: "https://cdn/a.mp3" });
    expect(FakeAudio.instances.map((a) => a.src)).toEqual(["https://cdn/a.mp3"]);
  });

  it("tries the next voice's take when a recording fails to load", () => {
    play({ url: "https://cdn/a.mp3", fallbackUrls: ["https://cdn/b.mp3", "https://cdn/c.mp3"] });
    FakeAudio.instances[0].onerror!();
    expect(FakeAudio.instances.map((a) => a.src)).toEqual(["https://cdn/a.mp3", "https://cdn/b.mp3"]);
  });

  it("plays nothing, and ends, once no take will load", () => {
    const onEnd = vi.fn();
    play({ url: "https://cdn/a.mp3", fallbackUrls: ["https://cdn/b.mp3"] }, onEnd);
    FakeAudio.instances[0].onerror!();
    FakeAudio.instances[1].onerror!();
    expect(FakeAudio.instances).toHaveLength(2);
    expect(onEnd).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("plays only the first recording when it loads", () => {
    const onEnd = vi.fn();
    play({ url: "https://cdn/a.mp3", fallbackUrls: ["https://cdn/b.mp3"] }, onEnd);
    FakeAudio.instances[0].onended!();
    expect(FakeAudio.instances).toHaveLength(1);
    expect(onEnd).toHaveBeenCalledWith(true);
  });

  it("ends at once, playing nothing, with no recording", () => {
    const onEnd = vi.fn();
    play({ url: null }, onEnd);
    expect(onEnd).toHaveBeenCalledOnce();
    expect(FakeAudio.instances).toHaveLength(0);
  });

  it("stops what was playing when something else starts", () => {
    const first = vi.fn();
    play({ url: "https://cdn/prompt.mp3" }, first);
    play({ url: "https://cdn/tile.mp3" });
    expect(FakeAudio.instances[0].paused).toBe(true);
    expect(first).toHaveBeenCalledOnce();
  });

  it("does not stop newer audio when a superseded handle is stopped again later", () => {
    const old = play({ url: "https://cdn/prompt.mp3" });
    play({ url: "https://cdn/tile.mp3" });
    old.stop();
    expect(FakeAudio.instances[1].paused).toBe(false);
  });

  it("fires onEnd exactly once however playback ends", () => {
    const onEnd = vi.fn();
    const handle = play({ url: "https://cdn/a.mp3" }, onEnd);
    FakeAudio.instances[0].onended!();
    handle.stop();
    expect(onEnd).toHaveBeenCalledOnce();
  });
});

describe("whether a play completed (what a listening test charges for)", () => {
  it("is true when a recording runs to its end", () => {
    const ends: boolean[] = [];
    play({ url: "https://cdn/a.mp3" }, (completed) => ends.push(completed));
    FakeAudio.instances[0].onended?.();
    expect(ends).toEqual([true]);
  });

  it("is false when it is stopped, cut off by another play, or fails to load", () => {
    const ends: boolean[] = [];
    const first = play({ url: "https://cdn/a.mp3" }, (completed) => ends.push(completed));
    first.stop();
    play({ url: "https://cdn/b.mp3" }, (completed) => ends.push(completed));
    play({ url: "https://cdn/c.mp3" }, (completed) => ends.push(completed));
    FakeAudio.instances[2].onerror?.();
    expect(ends).toEqual([false, false, false]);
  });
});
