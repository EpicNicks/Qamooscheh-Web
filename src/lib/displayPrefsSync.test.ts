import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DisplayPrefsResponse, UpdateDisplayPrefsRequest } from "../types/api";

vi.mock("../api/displayPrefs", () => ({ getDisplayPrefs: vi.fn(), updateDisplayPrefs: vi.fn() }));

import { getDisplayPrefs, updateDisplayPrefs } from "../api/displayPrefs";
import {
  answerVowelMarksOffer,
  resetDisplayPrefsSyncForTests,
  setDisplayPref,
  syncDisplayPrefs,
  vowelMarksOfferAnswered,
} from "./displayPrefsSync";
import { loadLocalAppPrefs, saveLocalAppPrefs } from "./localAppPrefs";

const EMPTY: DisplayPrefsResponse = {
  showFurigana: null,
  showRomanizationHints: null,
  showTranslationHints: null,
  showNativeHints: null,
  showVowelMarks: null,
  showSentenceRomanization: null,
  vowelMarksOfferAnsweredAt: null,
};

/** The backend's merge (API_SPEC.md §2.19): a field not sent keeps its value; the offer time is set once. */
let server: DisplayPrefsResponse;
let offline = false;
const puts: UpdateDisplayPrefsRequest[] = [];
let user = 0;
let userId = "";

beforeEach(() => {
  resetDisplayPrefsSyncForTests();
  server = { ...EMPTY };
  offline = false;
  puts.length = 0;
  userId = `user-${++user}`;
  vi.mocked(getDisplayPrefs).mockImplementation(async () => {
    if (offline) throw new Error("offline");
    return server;
  });
  vi.mocked(updateDisplayPrefs).mockImplementation(async (request) => {
    if (offline) throw new Error("offline");
    puts.push(request);
    const { vowelMarksOfferAnswered: answered, ...fields } = request;
    server = { ...server, ...fields };
    if (answered && !server.vowelMarksOfferAnsweredAt) server.vowelMarksOfferAnsweredAt = "2026-12-14T09:00:00Z";
    return server;
  });
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

describe("display prefs sync", () => {
  it("sends a toggle on its own once the course is known, and it stops being pending", async () => {
    await syncDisplayPrefs(userId, "fa");
    setDisplayPref(userId, "showFurigana", false);
    expect(loadLocalAppPrefs(userId).showFurigana).toBe(false);
    await settle();

    expect(puts).toEqual([{ showFurigana: false }]);
    expect(loadLocalAppPrefs(userId).displayPrefsPending).toEqual([]);
  });

  it("keeps an offline toggle through the next pull and sends it first", async () => {
    await syncDisplayPrefs(userId, "fa");
    offline = true;
    setDisplayPref(userId, "showTranslationHints", true);
    await settle();
    expect(loadLocalAppPrefs(userId).displayPrefsPending).toEqual(["showTranslationHints"]);

    offline = false;
    server = { ...server, showTranslationHints: false, showNativeHints: true };
    await syncDisplayPrefs(userId, "fa");

    const prefs = loadLocalAppPrefs(userId);
    expect(prefs.showTranslationHints).toBe(true);
    expect(prefs.showNativeHints).toBe(true);
    expect(server.showTranslationHints).toBe(true);
    expect(prefs.displayPrefsPending).toEqual([]);
  });

  it("uploads choices made before the sync once, then a null is this build's default", async () => {
    saveLocalAppPrefs(userId, { showVowelMarks: true, showFurigana: false });
    server = { ...server, showFurigana: true };

    await syncDisplayPrefs(userId, "fa");

    expect(puts).toEqual([{ showVowelMarks: true }]);
    expect(loadLocalAppPrefs(userId).showFurigana).toBe(true);
    expect(loadLocalAppPrefs(userId).displayPrefsMigrated).toBe(true);

    server = { ...EMPTY };
    await syncDisplayPrefs(userId, "ja");
    expect(puts).toHaveLength(1);
    expect(loadLocalAppPrefs(userId).showVowelMarks).toBe(false);
  });

  it("knows the vowel-marks offer only from the server, and records an answer once for the account", async () => {
    offline = true;
    expect(await vowelMarksOfferAnswered(userId, "fa")).toBeNull();

    offline = false;
    expect(await vowelMarksOfferAnswered(userId, "fa")).toBe(false);

    saveLocalAppPrefs(userId, { showVowelMarks: true });
    await answerVowelMarksOffer(userId, "fa", true);

    expect(loadLocalAppPrefs(userId).showVowelMarks).toBe(false);
    expect(await vowelMarksOfferAnswered(userId, "fa")).toBe(true);
    expect(server.vowelMarksOfferAnsweredAt).not.toBeNull();
    expect(server.showVowelMarks).toBe(false);
  });

  it("treats an offer answered on another device as answered", async () => {
    server = { ...server, vowelMarksOfferAnsweredAt: "2026-12-01T00:00:00Z" };
    expect(await vowelMarksOfferAnswered(userId, "fa")).toBe(true);
    expect(loadLocalAppPrefs(userId).vowelMarksOfferAnswered).toEqual(["fa"]);
  });
});
