import { describe, expect, it } from "vitest";
import { audioDownloadSize, formatDownloadSize, textDownloadSize, unitKeysInScope, unitWindow, type SizeSource } from "./downloadSizes";

const MB = 1_000_000;

const source: SizeSource = {
  manifest: {
    units: [
      { id: "u1", path: "units/u1.json", bytes: 100, audioBytes: { setareh: 1000, hooman: 2000 } },
      { id: "u2", path: "units/u2.json", bytes: 200, audioBytes: { setareh: 3000 } },
      { id: "u3", path: "units/u3.json", bytes: 300, audioBytes: { setareh: 5000, hooman: 4000 } },
      { id: "u4", path: "units/u4.json", bytes: 400, audioBytes: { setareh: 7000, hooman: 6000 } },
    ],
    sizes: { indexBytes: 10_000, themeLessonBytes: 50, themeLessonAudioBytes: { setareh: 900 } },
  },
  voices: [
    { id: "setareh", bytes: 40_000 },
    { id: "hooman", bytes: 30_000 },
  ],
};

const noSizes: SizeSource = {
  manifest: { units: source.manifest.units.map(({ id, path }) => ({ id, path })) },
  voices: [{ id: "setareh", bytes: 40_000 }, { id: "hooman" }],
};

describe("unitWindow", () => {
  it("holds the current unit and the next two, stopping at the last unit", () => {
    expect(unitWindow(4, 0, "window")).toEqual([0, 1, 2]);
    expect(unitWindow(4, 2, "window")).toEqual([2, 3]);
    expect(unitWindow(4, 3, "window")).toEqual([3]);
  });

  it("holds just the current unit, or every unit", () => {
    expect(unitWindow(4, 1, "current")).toEqual([1]);
    expect(unitWindow(4, 1, "whole")).toEqual([0, 1, 2, 3]);
  });

  it("starts at the first unit when the position is unknown, and holds nothing for an empty course", () => {
    expect(unitWindow(4, -1, "current")).toEqual([0]);
    expect(unitWindow(0, 0, "window")).toEqual([]);
    expect(unitKeysInScope(source.manifest.units, 1, "window")).toEqual(["u2", "u3", "u4"]);
  });
});

describe("Journey Basics", () => {
  const withBasics: SizeSource = {
    ...source,
    manifest: { ...source.manifest, sizes: { ...source.manifest.sizes, basicsBytes: 70, basicsAudioBytes: { setareh: 600 } } },
  };

  it("comes with the indexes, and its recordings with any unit choice", () => {
    expect(textDownloadSize(withBasics, 1, "current")).toEqual({ bytes: 10_000 + 70 + 200, approximate: false });
    expect(textDownloadSize(withBasics, 1, "current", { indexes: true })).toEqual({ bytes: 200, approximate: false });
    expect(audioDownloadSize(withBasics, 0, "current", ["setareh", "hooman"])).toEqual({ bytes: 1000 + 600 + 2000, approximate: false });
    expect(audioDownloadSize(withBasics, 0, "current", ["setareh"], { basicsAudio: new Set(["setareh"]) })).toEqual({ bytes: 1000, approximate: false });
  });

  it("is already in a whole voice's total", () => {
    expect(audioDownloadSize(withBasics, 0, "whole", ["setareh"])).toEqual({ bytes: 40_000, approximate: false });
  });
});

describe("textDownloadSize", () => {
  it("sums the indexes and the window's units", () => {
    expect(textDownloadSize(source, 0, "window")).toEqual({ bytes: 10_000 + 100 + 200 + 300, approximate: false });
    expect(textDownloadSize(source, 1, "current")).toEqual({ bytes: 10_000 + 200, approximate: false });
  });

  it("counts every unit and the theme lessons for the whole course", () => {
    expect(textDownloadSize(source, 2, "whole")).toEqual({ bytes: 10_000 + 50 + 1000, approximate: false });
  });

  it("leaves out what is already downloaded", () => {
    const onDevice = { indexes: true, unitText: new Set(["u1", "u3"]) };
    expect(textDownloadSize(source, 0, "window", onDevice)).toEqual({ bytes: 200, approximate: false });
    expect(textDownloadSize(source, 0, "whole", { ...onDevice, themeLessons: true })).toEqual({ bytes: 600, approximate: false });
    expect(textDownloadSize(source, 0, "current", onDevice)).toEqual({ bytes: 0, approximate: false });
  });

  it("has no figure for a manifest without sizes, unless nothing is missing", () => {
    expect(textDownloadSize(noSizes, 0, "window")).toBeNull();
    expect(textDownloadSize(noSizes, 0, "whole")).toBeNull();
    expect(textDownloadSize(noSizes, 0, "current", { indexes: true, unitText: new Set(["u1"]) })).toEqual({ bytes: 0, approximate: false });
  });

  it("counts theme lessons as nothing when the sizes leave them out", () => {
    const withoutThemes: SizeSource = { manifest: { units: source.manifest.units, sizes: { indexBytes: 10 } } };
    expect(textDownloadSize(withoutThemes, 0, "whole")).toEqual({ bytes: 1010, approximate: false });
  });
});

describe("audioDownloadSize", () => {
  it("sums the window's units in the ticked voices only", () => {
    expect(audioDownloadSize(source, 0, "window", ["setareh"])).toEqual({ bytes: 1000 + 3000 + 5000, approximate: false });
    expect(audioDownloadSize(source, 0, "window", ["setareh", "hooman"])).toEqual({ bytes: 9000 + 2000 + 4000, approximate: false });
    expect(audioDownloadSize(source, 1, "current", ["hooman"])).toEqual({ bytes: 0, approximate: false });
    expect(audioDownloadSize(source, 0, "window", [])).toEqual({ bytes: 0, approximate: false });
  });

  it("is the ticked voices' totals for the whole course", () => {
    expect(audioDownloadSize(source, 0, "whole", ["hooman"])).toEqual({ bytes: 30_000, approximate: false });
    expect(audioDownloadSize(source, 0, "whole", ["setareh", "hooman", "setareh"])).toEqual({ bytes: 70_000, approximate: false });
  });

  it("leaves out recordings already downloaded", () => {
    const onDevice = { unitAudio: new Map([["setareh", new Set(["u1", "u2"])]]), voiceMissing: new Map([["setareh", 0.25], ["hooman", 0]]) };
    expect(audioDownloadSize(source, 0, "window", ["setareh", "hooman"], onDevice)).toEqual({ bytes: 5000 + 2000 + 4000, approximate: false });
    expect(audioDownloadSize(source, 0, "whole", ["setareh"], onDevice)).toEqual({ bytes: 10_000, approximate: true });
    expect(audioDownloadSize(source, 0, "whole", ["hooman"], onDevice)).toEqual({ bytes: 0, approximate: false });
  });

  it("estimates a window from the voice's total without per-unit sizes, and has no figure without either", () => {
    expect(audioDownloadSize(noSizes, 0, "window", ["setareh"])).toEqual({ bytes: 30_000, approximate: true });
    expect(audioDownloadSize(noSizes, 0, "current", ["setareh"])).toEqual({ bytes: 10_000, approximate: true });
    expect(audioDownloadSize(noSizes, 0, "window", ["hooman"])).toBeNull();
    expect(audioDownloadSize(noSizes, 0, "whole", ["hooman"])).toBeNull();
    expect(audioDownloadSize({ manifest: { units: [] } }, 0, "whole", ["setareh"])).toBeNull();
  });
});

describe("formatDownloadSize", () => {
  it("reads in KB and MB, rounding an estimate", () => {
    expect(formatDownloadSize({ bytes: 850_000, approximate: false })).toBe("850 KB");
    expect(formatDownloadSize({ bytes: 12.34 * MB, approximate: false })).toBe("12.3 MB");
    expect(formatDownloadSize({ bytes: 12.6 * MB, approximate: true })).toBe("about 13 MB");
    expect(formatDownloadSize({ bytes: 250 * MB, approximate: false })).toBe("250 MB");
  });
});

describe("audioDownloadSize for an update whose lessons are not on the device", () => {
  it("counts nothing when every recording the window plays is already there", () => {
    const onDevice = { unitAudioMissing: new Map([["setareh", new Map<string, number>()]]), unitAudio: new Map([["setareh", new Set(["u1", "u2", "u3"])]]) };
    expect(audioDownloadSize(source, 0, "window", ["setareh"], onDevice)).toEqual({ bytes: 0, approximate: false });
    expect(textDownloadSize(source, 0, "window", onDevice)).toEqual({ bytes: 10_000 + 100 + 200 + 300, approximate: false });
  });

  it("counts a changed unit by the share of its recordings missing, as an estimate", () => {
    const onDevice = { unitAudio: new Map([["setareh", new Set(["u1", "u3"])]]), unitAudioMissing: new Map([["setareh", new Map([["u2", 0.5]])]]) };
    expect(audioDownloadSize(source, 0, "window", ["setareh"], onDevice)).toEqual({ bytes: 1500, approximate: true });
  });

  it("counts a unit in full when all its recordings are missing, exactly", () => {
    const onDevice = { unitAudioMissing: new Map([["setareh", new Map([["u1", 1]])]]) };
    expect(audioDownloadSize(source, 0, "current", ["setareh"], onDevice)).toEqual({ bytes: 1000, approximate: false });
  });

  it("falls back to the unit's full figure, marked approximate, when its lessons could not be read", () => {
    const onDevice = { unitAudioUnknown: new Set(["u1"]) };
    expect(audioDownloadSize(source, 0, "current", ["setareh"], onDevice)).toEqual({ bytes: 1000, approximate: true });
  });
});
