import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUDIO_CACHE_NAME,
  collectUnneededRecordings,
  downloadRecordings,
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
