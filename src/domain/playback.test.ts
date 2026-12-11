import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { play, SLOW_RATE, slowPlayback } from "./playback";

// Stand-ins for the two browser APIs playback drives: an <audio> element that
// a test can end or fail, and a speech engine that records what it was asked.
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

let spoken: string[];
let spokenRates: number[];
let cancels: number;

beforeEach(() => {
  FakeAudio.instances = [];
  spoken = [];
  spokenRates = [];
  cancels = 0;
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal("window", {
    speechSynthesis: {
      speak: (u: { text: string; rate: number }) => {
        spoken.push(u.text);
        spokenRates.push(u.rate);
      },
      cancel: () => cancels++,
      getVoices: () => [],
    },
  });
  vi.stubGlobal(
    "SpeechSynthesisUtterance",
    class {
      lang = "";
      rate = 1;
      voice = null;
      onend = null;
      onerror = null;
      text: string;
      constructor(text: string) {
        this.text = text;
      }
    },
  );
});

afterEach(() => vi.unstubAllGlobals());

describe("slowPlayback", () => {
  it("plays the dedicated slow take at normal speed", () => {
    expect(slowPlayback("https://cdn/a.mp3", "https://cdn/a-slow.mp3")).toEqual({ url: "https://cdn/a-slow.mp3", rate: 1 });
  });

  it("falls back to the normal take slowed down when there is no slow take", () => {
    expect(slowPlayback("https://cdn/a.mp3", null)).toEqual({ url: "https://cdn/a.mp3", rate: SLOW_RATE });
    expect(slowPlayback("https://cdn/a.mp3", undefined)).toEqual({ url: "https://cdn/a.mp3", rate: SLOW_RATE });
    expect(slowPlayback(null, null)).toEqual({ url: null, rate: SLOW_RATE });
  });
});

describe("play", () => {
  it("plays slowed at the requested rate, recording or text-to-speech (issue #36)", () => {
    play({ url: "https://cdn/a.mp3", text: "سلام", speechLang: "fa-IR", rate: SLOW_RATE });
    expect(FakeAudio.instances[0].playbackRate).toBe(SLOW_RATE);
    play({ url: null, text: "سلام", speechLang: "fa-IR", rate: SLOW_RATE });
    expect(spokenRates).toEqual([SLOW_RATE]);
    play({ url: null, text: "سلام", speechLang: "fa-IR" });
    expect(spokenRates).toEqual([SLOW_RATE, 1]);
  });

  it("plays the recording when there is one", () => {
    play({ url: "https://cdn/a.mp3", text: "سلام", speechLang: "fa-IR" });
    expect(FakeAudio.instances.map((a) => a.src)).toEqual(["https://cdn/a.mp3"]);
    expect(spoken).toEqual([]);
  });

  it("reads the text aloud when there's no recording", () => {
    play({ url: null, text: "سلام", speechLang: "fa-IR" });
    expect(spoken).toEqual(["سلام"]);
  });

  it("falls back to reading aloud when the recording fails to load", () => {
    play({ url: "https://cdn/missing.mp3", text: "سلام", speechLang: "fa-IR" });
    FakeAudio.instances[0].onerror!();
    expect(spoken).toEqual(["سلام"]);
  });

  it("tries the next voice's take when a recording fails to load, and reads aloud only after the last", () => {
    play({ url: "https://cdn/a.mp3", fallbackUrls: ["https://cdn/b.mp3", "https://cdn/c.mp3"], text: "سلام", speechLang: "fa-IR" });
    FakeAudio.instances[0].onerror!();
    expect(FakeAudio.instances.map((a) => a.src)).toEqual(["https://cdn/a.mp3", "https://cdn/b.mp3"]);
    expect(spoken).toEqual([]);
    FakeAudio.instances[1].onerror!();
    FakeAudio.instances[2].onerror!();
    expect(spoken).toEqual(["سلام"]);
  });

  it("plays only the first recording when it loads", () => {
    const onEnd = vi.fn();
    play({ url: "https://cdn/a.mp3", fallbackUrls: ["https://cdn/b.mp3"], text: "سلام", speechLang: "fa-IR" }, onEnd);
    FakeAudio.instances[0].onended!();
    expect(FakeAudio.instances).toHaveLength(1);
    expect(onEnd).toHaveBeenCalledWith(true);
  });

  it("ends at once, playing nothing, with no recording and no speech language", () => {
    const onEnd = vi.fn();
    play({ url: null, text: "سلام", speechLang: null }, onEnd);
    expect(onEnd).toHaveBeenCalledOnce();
    expect(spoken).toEqual([]);
  });

  it("stops what was playing when something else starts", () => {
    const first = vi.fn();
    play({ url: "https://cdn/prompt.mp3", text: "x", speechLang: "fa-IR" }, first);
    play({ url: "https://cdn/tile.mp3", text: "y", speechLang: "fa-IR" });
    expect(FakeAudio.instances[0].paused).toBe(true);
    expect(first).toHaveBeenCalledOnce();
  });

  it("does not cancel newer speech when a superseded handle is stopped again later", () => {
    const old = play({ url: null, text: "prompt", speechLang: "fa-IR" });
    play({ url: null, text: "tile", speechLang: "fa-IR" });
    const cancelsAfterHandOver = cancels;
    old.stop();
    expect(cancels).toBe(cancelsAfterHandOver);
  });

  it("fires onEnd exactly once however playback ends", () => {
    const onEnd = vi.fn();
    const handle = play({ url: "https://cdn/a.mp3", text: "x", speechLang: "fa-IR" }, onEnd);
    FakeAudio.instances[0].onended!();
    handle.stop();
    expect(onEnd).toHaveBeenCalledOnce();
  });
});

describe("whether a play completed (what a listening test charges for)", () => {
  it("is true when a recording runs to its end", () => {
    const ends: boolean[] = [];
    play({ url: "https://cdn/a.mp3", text: "", speechLang: null }, (completed) => ends.push(completed));
    FakeAudio.instances[0].onended?.();
    expect(ends).toEqual([true]);
  });

  it("is false when it is stopped, cut off by another play, or fails to load", () => {
    const ends: boolean[] = [];
    const first = play({ url: "https://cdn/a.mp3", text: "", speechLang: null }, (completed) => ends.push(completed));
    first.stop();
    play({ url: "https://cdn/b.mp3", text: "", speechLang: null }, (completed) => ends.push(completed));
    play({ url: "https://cdn/c.mp3", text: "", speechLang: null }, (completed) => ends.push(completed));
    FakeAudio.instances[2].onerror?.();
    expect(ends).toEqual([false, false, false]);
  });
});
