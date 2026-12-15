import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUDIO_CACHE_NAME,
  collectUnneededRecordings,
  downloadRecordings,
  inspectOnDevice,
  isMetered,
  mayStoreContent,
  pruneVersionText,
  setAudioOwner,
  setOfflineDownloadUser,
  versionRoot,
} from "./offlineDownload";
import { contentCacheName } from "./contentCache";
import { saveLocalAppPrefs } from "./localAppPrefs";

/** Cache Storage stand-in: named caches of url -> body, with keys(). */
function fakeCaches() {
  const stores = new Map<string, Map<string, string>>();
  const store = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name)!;
  };
  const cacheFor = (name: string) => {
    const entries = store(name);
    return {
      match: async (key: string | Request) => {
        const body = entries.get(typeof key === "string" ? key : key.url);
        return body === undefined ? undefined : new Response(body);
      },
      put: async (url: string, response: Response) => void entries.set(url, await response.text()),
      delete: async (url: string) => entries.delete(url),
      keys: async () => [...entries.keys()].map((url) => ({ url }) as Request),
    };
  };
  return {
    stores,
    store,
    impl: {
      open: vi.fn(async (name: string) => cacheFor(name)),
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
    },
  };
}

const ROOT = versionRoot("fa", 9);
const rec = (n: number) => new URL(`../../../audio/${String(n).padStart(64, "0")}.mp3`, ROOT).href;

describe("offline download", () => {
  let cache: ReturnType<typeof fakeCaches>;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    cache = fakeCaches();
    vi.stubGlobal("caches", cache.impl);
    fetchMock = vi.fn(async (url: string) => new Response(`audio ${url}`, { headers: { "Content-Type": "audio/mpeg" } }));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    setOfflineDownloadUser(null);
  });

  it("fetches only the recordings the cache lacks", async () => {
    cache.store(AUDIO_CACHE_NAME).set(rec(1), "already here");
    const progress: [number, number][] = [];
    const failed = await downloadRecordings([rec(1), rec(2), rec(2), rec(3)], { onProgress: (done, total) => progress.push([done, total]) });
    expect(failed).toBe(0);
    expect(fetchMock.mock.calls.map(([url]) => url).sort()).toEqual([rec(2), rec(3)]);
    expect([...cache.store(AUDIO_CACHE_NAME).keys()].sort()).toEqual([rec(1), rec(2), rec(3)]);
    expect(cache.store(AUDIO_CACHE_NAME).get(rec(1))).toBe("already here");
    expect(progress.at(-1)).toEqual([2, 2]);
  });

  it("stores nothing for a recording that failed, and says how many did", async () => {
    fetchMock.mockImplementation(async (url: string) => (url === rec(2) ? new Response("", { status: 404 }) : new Response("ok")));
    expect(await downloadRecordings([rec(1), rec(2)])).toBe(1);
    expect([...cache.store(AUDIO_CACHE_NAME).keys()]).toEqual([rec(1)]);
  });

  it("deletes only recordings no course needs, keeping ones units or courses share", async () => {
    const audio = cache.store(AUDIO_CACHE_NAME);
    for (const n of [1, 2, 3, 4]) audio.set(rec(n), "x");
    await setAudioOwner("fa", [rec(1), rec(2)]);
    await setAudioOwner("ja", [rec(2), rec(3)]);
    await collectUnneededRecordings();
    expect([...audio.keys()].sort()).toEqual([rec(1), rec(2), rec(3)]);
    await setAudioOwner("ja", null);
    await collectUnneededRecordings();
    expect([...audio.keys()].sort()).toEqual([rec(1), rec(2)]);
  });

  it("deletes the lessons of units that fell out of the window, and the theme lessons, but keeps unit JSONs and indexes", async () => {
    const text = cache.store(contentCacheName("fa", 9));
    const files = ["lexemes.json", "units/u1.json", "units/u1/skills/a.json", "units/u2.json", "units/u2/skills/b.json", "lessons/t.json"];
    for (const file of files) text.set(ROOT + file, "{}");
    await pruneVersionText("fa", 9, new Set(["u2"]));
    expect([...text.keys()].map((url) => url.slice(ROOT.length)).sort()).toEqual(["lexemes.json", "units/u1.json", "units/u2.json", "units/u2/skills/b.json"]);
    await pruneVersionText("fa", 9, null);
    expect(text.size).toBe(4);
  });

  it("stores only the chosen window's lessons once a unit-window choice is in place", () => {
    const name = contentCacheName("fa", 9);
    setOfflineDownloadUser("learner");
    saveLocalAppPrefs("learner", { offlineDownloads: {} });
    expect(mayStoreContent(`${ROOT}units/u1/skills/a.json`, name)).toBe(true);

    saveLocalAppPrefs("learner", {
      offlineDownloads: { fa: { text: "current", audio: null, voices: [], applied: { version: 9, textUnits: ["u2"], audioUnits: [] } } },
    });
    expect(mayStoreContent(`${ROOT}units/u1/skills/a.json`, name)).toBe(false);
    expect(mayStoreContent(`${ROOT}units/u2/skills/a.json`, name)).toBe(true);
    expect(mayStoreContent(`${ROOT}units/u1.json`, name)).toBe(true);
    expect(mayStoreContent(`${ROOT}lessons/t.json`, name)).toBe(false);
    expect(mayStoreContent(`${ROOT}units/u1/skills/a.json`, "grader:fa/v1")).toBe(true);

    saveLocalAppPrefs("learner", { offlineDownloads: { fa: { text: "whole", audio: null, voices: [] } } });
    expect(mayStoreContent(`${ROOT}lessons/t.json`, name)).toBe(true);
  });

  it("treats cellular and Save-Data connections as mobile data, and an unknown one as not", () => {
    expect(isMetered({ type: "cellular" })).toBe(true);
    expect(isMetered({ type: "wifi", saveData: true })).toBe(true);
    expect(isMetered({ type: "wifi" })).toBe(false);
    expect(isMetered({})).toBe(false);
    expect(isMetered(undefined)).toBe(false);
  });
});

describe("inspectOnDevice for an update", () => {
  const course = { code: "fa", version: 9, manifestSha256: "x" } as never;
  const manifest = {
    lexemeIndexPath: "lexemes.json",
    themeIndexPath: "themes.json",
    audioIndexPath: "audio.json",
    units: [{ id: "u1", path: "units/u1.json" }, { id: "u2", path: "units/u2.json" }],
  } as never;
  const audioIndex = { voices: [{ id: "v" }], phrases: [] } as never;
  const play = (...n: number[]) => ({ exercises: [{ promptAudio: { v: n.map((x) => `../../../audio/${String(x).padStart(64, "0")}.mp3`) } }] });
  let cache: ReturnType<typeof fakeCaches>;

  function serve(files: Record<string, unknown>) {
    cache = fakeCaches();
    vi.stubGlobal("caches", cache.impl);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const hit = Object.entries(files).find(([path]) => url.endsWith(path));
        return hit ? new Response(JSON.stringify(hit[1])) : new Response("", { status: 404 });
      }),
    );
    for (const n of [1, 2, 3]) cache.store(AUDIO_CACHE_NAME).set(rec(n), "x");
  }
  const unitFiles = {
    "units/u1.json": { positions: [{ skills: [{ path: "units/u1/skills/a.json" }] }] },
    "units/u2.json": { positions: [{ skills: [{ path: "units/u2/skills/b.json" }] }] },
    "lexemes.json": {},
  };
  afterEach(() => vi.unstubAllGlobals());

  it("finds every recording already on the device, without storing the lessons it read", async () => {
    serve({ ...unitFiles, "units/u1/skills/a.json": play(1, 2), "units/u2/skills/b.json": play(2, 3) });
    const onDevice = await inspectOnDevice(course, manifest, 0, audioIndex);
    expect(onDevice.unitAudio?.get("v")).toEqual(new Set(["u1", "u2"]));
    expect(onDevice.unitAudioUnknown?.size).toBe(0);
    const stored = [...cache.store(contentCacheName("fa", 9)).keys()].map((url) => url.slice(ROOT.length));
    expect(stored.some((path) => path.startsWith("units/"))).toBe(false);
  });

  it("counts only the recording that changed", async () => {
    serve({ ...unitFiles, "units/u1/skills/a.json": play(1, 2), "units/u2/skills/b.json": play(2, 9) });
    const onDevice = await inspectOnDevice(course, manifest, 0, audioIndex);
    expect(onDevice.unitAudio?.get("v")).toEqual(new Set(["u1"]));
    expect(onDevice.unitAudioMissing?.get("v")?.get("u2")).toBe(0.5);
  });

  it("marks a unit unknown when its lessons can't be fetched", async () => {
    serve({ ...unitFiles, "units/u1/skills/a.json": play(1) });
    const onDevice = await inspectOnDevice(course, manifest, 0, audioIndex);
    expect([...(onDevice.unitAudioUnknown ?? [])]).toEqual(["u2"]);
  });
});
