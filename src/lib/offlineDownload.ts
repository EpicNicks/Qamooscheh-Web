// Downloading a course ahead of time (ledger: course-offline-download-choice).
//
// A choice puts files into Cache Storage before they are needed, in the
// background; public/sw.js answers course requests from there, so lessons
// open and recordings play offline.
//
// - Text goes into the version's own content cache (lib/contentCache.ts,
//   "content:{code}/v{version}"), the one the app already reads through.
//   Indexes and every unit's small unit JSON are always kept; a unit's lessons
//   only while the unit is in the chosen window; the theme lessons only with
//   the whole course. Reads outside the choice are not stored
//   (setContentStorePolicy), and a sync deletes what fell out of the window.
// - Recordings are content-addressed and shared between versions, so they go
//   into one cache, AUDIO_CACHE_NAME, and only missing ones are fetched. Each
//   course records which recordings its choice needs (an entry per course in
//   AUDIO_OWNERS_CACHE_NAME); a recording no course needs any more is deleted.
//   Units share recordings, which is why nothing is deleted by unit.
import { CONTENT_BASE_URL } from "../config";
import { getAudioIndex, getBasicsArtifact, getCourseManifest, getLexemeIndex, getSkillArtifact, getThemeIndex, getUnitArtifact, getVerbIndex } from "../api/content";
import { unitKeysInScope, unitWindow, type DownloadScope, type OnDevice } from "../domain/downloadSizes";
import { basicsRecordingPaths } from "../domain/basics";
import { keepsVersionFile, themeLessonPaths, unitRecordingPaths, unitSkillPaths, voiceRecordingPaths } from "../domain/offlineFiles";
import { contentCacheName, parseContentCacheName, peekContentJson, setContentStorePolicy } from "./contentCache";
import { loadLocalAppPrefs, type OfflineDownloadChoice } from "./localAppPrefs";
import type { CourseRef } from "../types/api";
import type { AudioIndexArtifact, BasicsArtifact, CourseManifest, LexemeIndex, SkillArtifact, UnitArtifact } from "../types/content";

/** The shared, content-addressed recordings (…/audio/{sha256}.{ext}). public/sw.js reads this name. */
export const AUDIO_CACHE_NAME = "audio:recordings";
/** Course code -> the recording URLs its choice needs, one JSON entry each. */
export const AUDIO_OWNERS_CACHE_NAME = "audio:owners";

const ownerKey = (courseCode: string) => `https://audio-owners.invalid/${encodeURIComponent(courseCode)}`;

/** How many files download at once. */
const PARALLEL = 4;

// --- Where things are --------------------------------------------------------

/** The version root as an absolute URL ending in "/", the form Cache Storage keys files by. */
export function versionRoot(courseCode: string, version: number): string {
  return new URL(`${CONTENT_BASE_URL}/course/${courseCode}/v${version}/`, globalThis.location?.href).href;
}

const resolve = (root: string, relativePath: string) => new URL(relativePath, root).href;

async function openCache(name: string): Promise<Cache | null> {
  if (typeof caches === "undefined") return null;
  try {
    return await caches.open(name);
  } catch {
    return null;
  }
}

async function cachedUrls(cache: Cache | null): Promise<Set<string>> {
  if (!cache) return new Set();
  try {
    return new Set((await cache.keys()).map((request) => request.url));
  } catch {
    return new Set();
  }
}

// --- What may be kept ----------------------------------------------------------

let activeUserId: string | null = null;
/** The text window of a sync in progress, by course, ahead of its being saved as `applied`. */
const pendingTextWindow = new Map<string, ReadonlySet<string> | null>();

/** The unit keys whose lessons a course's text choice keeps, or null to keep everything read (no unit-window choice). */
function textWindowOf(courseCode: string, choice: OfflineDownloadChoice | undefined): ReadonlySet<string> | null {
  if (pendingTextWindow.has(courseCode)) return pendingTextWindow.get(courseCode) ?? null;
  if (!choice || choice.text === null || choice.text === "whole" || !choice.applied) return null;
  return new Set(choice.applied.textUnits);
}

function choiceFor(courseCode: string): OfflineDownloadChoice | undefined {
  return activeUserId ? loadLocalAppPrefs(activeUserId).offlineDownloads[courseCode] : undefined;
}

/** Whether a course file just read may be stored: lib/contentCache.ts's store policy. */
export function mayStoreContent(url: string, cacheName: string): boolean {
  const parsed = parseContentCacheName(cacheName);
  if (!parsed) return true;
  const window = textWindowOf(parsed.code, choiceFor(parsed.code));
  if (window === null) return true;
  const root = versionRoot(parsed.code, parsed.version);
  const absolute = new URL(url, globalThis.location?.href).href;
  return absolute.startsWith(root) ? keepsVersionFile(absolute.slice(root.length), window) : true;
}

/** Whose choices decide what is stored (they are kept per user, like the other local prefs). Installs the store policy. */
export function setOfflineDownloadUser(userId: string | null): void {
  activeUserId = userId;
  setContentStorePolicy(mayStoreContent);
}

// --- Status, for Settings ----------------------------------------------------

export type OfflineDownloadState = "idle" | "downloading" | "done" | "failed";

export interface OfflineDownloadStatus {
  state: OfflineDownloadState;
  /** Recordings fetched so far and in all, while downloading. */
  done: number;
  total: number;
}

const IDLE: OfflineDownloadStatus = { state: "idle", done: 0, total: 0 };
const statuses = new Map<string, OfflineDownloadStatus>();
const statusListeners = new Set<() => void>();

export function offlineDownloadStatus(courseCode: string): OfflineDownloadStatus {
  return statuses.get(courseCode) ?? IDLE;
}

export function subscribeOfflineDownloadStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

function setStatus(courseCode: string, status: OfflineDownloadStatus): void {
  statuses.set(courseCode, status);
  statusListeners.forEach((listener) => listener());
}

// --- Downloading -------------------------------------------------------------

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("The download was cancelled.", "AbortError");
}

/** Runs `task` over `items`, PARALLEL at a time; resolves once all have finished, with their results in order. */
export async function mapLimit<T, R>(items: readonly T[], task: (item: T) => Promise<R>, signal?: AbortSignal): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      throwIfAborted(signal);
      const index = next++;
      results[index] = await task(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, items.length) }, worker));
  return results;
}

/** Fetches every recording in `urls` the audio cache lacks. Returns how many failed. */
export async function downloadRecordings(
  urls: readonly string[],
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {},
): Promise<number> {
  const cache = await openCache(AUDIO_CACHE_NAME);
  if (!cache) return 0;
  const have = await cachedUrls(cache);
  const missing = [...new Set(urls)].filter((url) => !have.has(url));
  let done = 0;
  let failed = 0;
  onProgress?.(0, missing.length);
  await mapLimit(
    missing,
    async (url) => {
      try {
        const response = await fetch(url, { signal });
        if (!response.ok) throw new Error(`${response.status}`);
        // The whole body first, so a dropped connection leaves no partial entry.
        const body = await response.blob();
        const headers = new Headers({ "Content-Type": response.headers.get("Content-Type") ?? body.type ?? "audio/mpeg" });
        await cache.put(url, new Response(body, { headers }));
      } catch (error) {
        if (signal?.aborted) throw error;
        failed++;
      }
      onProgress?.(++done, missing.length);
    },
    signal,
  );
  return failed;
}

/** Records which recordings a course's choice needs; null forgets the course. */
export async function setAudioOwner(courseCode: string, urls: readonly string[] | null): Promise<void> {
  const cache = await openCache(AUDIO_OWNERS_CACHE_NAME);
  if (!cache) return;
  if (urls === null) await cache.delete(ownerKey(courseCode)).catch(() => false);
  else await cache.put(ownerKey(courseCode), new Response(JSON.stringify([...new Set(urls)]), { headers: { "Content-Type": "application/json" } })).catch(() => {});
}

/**
 * Deletes every recording no course on this device needs any more. Does
 * nothing if any course's list can't be read: deleting too much would break
 * offline playback, keeping too much only costs space.
 */
export async function collectUnneededRecordings(): Promise<void> {
  const owners = await openCache(AUDIO_OWNERS_CACHE_NAME);
  const audio = await openCache(AUDIO_CACHE_NAME);
  if (!owners || !audio) return;
  const needed = new Set<string>();
  try {
    for (const request of await owners.keys()) {
      const response = await owners.match(request);
      if (!response) return;
      for (const url of (await response.json()) as string[]) needed.add(url);
    }
  } catch {
    return;
  }
  for (const url of await cachedUrls(audio)) {
    if (!needed.has(url)) await audio.delete(url).catch(() => false);
  }
}

/** Deletes a version's cached lessons that its text choice no longer keeps (`window` null: keep everything). */
export async function pruneVersionText(courseCode: string, version: number, window: ReadonlySet<string> | null): Promise<void> {
  if (window === null) return;
  const cache = await openCache(contentCacheName(courseCode, version));
  if (!cache) return;
  const root = versionRoot(courseCode, version);
  for (const url of await cachedUrls(cache)) {
    if (url.startsWith(root) && !keepsVersionFile(url.slice(root.length), window)) await cache.delete(url).catch(() => false);
  }
}

interface CourseFiles {
  manifest: CourseManifest;
  lexemes: LexemeIndex;
  audioIndex: AudioIndexArtifact | undefined;
  units: UnitArtifact[];
  basics: BasicsArtifact | undefined;
}

/** The manifest, the indexes and every unit's JSON: what any choice downloads first. */
async function fetchCourseBase(course: CourseRef, signal?: AbortSignal): Promise<CourseFiles & { themes: Awaited<ReturnType<typeof getThemeIndex>> }> {
  const { code, version } = course;
  const manifest = await getCourseManifest(code, version, course.manifestSha256);
  throwIfAborted(signal);
  const [lexemes, themes, audioIndex, basics] = await Promise.all([
    getLexemeIndex(code, version, manifest.lexemeIndexPath),
    getThemeIndex(code, version, manifest.themeIndexPath),
    manifest.audioIndexPath ? getAudioIndex(code, version, manifest.audioIndexPath) : Promise.resolve(undefined),
    manifest.basicsPath ? getBasicsArtifact(code, version, manifest.basicsPath) : Promise.resolve(undefined),
    manifest.verbIndexPath ? getVerbIndex(code, version, manifest.verbIndexPath) : Promise.resolve(undefined),
  ]);
  throwIfAborted(signal);
  const units = await mapLimit(manifest.units, (ref) => getUnitArtifact(code, version, ref.path), signal);
  return { manifest, lexemes, themes, audioIndex, units, basics };
}

const fetchSkills = (course: CourseRef, paths: readonly string[], signal?: AbortSignal): Promise<SkillArtifact[]> =>
  mapLimit(paths, (path) => getSkillArtifact(course.code, course.version, path), signal);

/** The index of the unit holding the learner's position; the first when it isn't known. */
export function currentUnitIndex(manifest: Pick<CourseManifest, "units">, unitKey: string | null | undefined): number {
  return Math.max(0, manifest.units.findIndex((unit) => unit.id === unitKey));
}

export interface SyncRequest {
  course: CourseRef;
  /** The unit holding the learner's current path position. */
  currentUnitKey: string | null;
  choice: OfflineDownloadChoice;
  signal?: AbortSignal;
}

/**
 * Brings what this device holds of a course in line with its choice: fetches
 * what the choice needs and is missing, then deletes the lessons and
 * recordings that fell out of it. Returns what it now holds, for
 * `OfflineDownloadChoice.applied`. Throws if a file couldn't be fetched (the
 * next sync tries again), or when `signal` cancels it.
 */
export async function syncOfflineDownload({ course, currentUnitKey, choice, signal }: SyncRequest): Promise<NonNullable<OfflineDownloadChoice["applied"]>> {
  const { code } = course;
  setStatus(code, { state: "downloading", done: 0, total: 0 });
  try {
    const base = await fetchCourseBase(course, signal);
    const { manifest, units } = base;
    const index = currentUnitIndex(manifest, currentUnitKey);
    const voices = choice.audio ? choice.voices : [];
    const textUnits = choice.text ? unitKeysInScope(manifest.units, index, choice.text) : [];
    const audioUnits = choice.audio && voices.length > 0 ? unitKeysInScope(manifest.units, index, choice.audio) : [];
    const textWindow = choice.text && choice.text !== "whole" ? new Set(textUnits) : null;
    if (choice.text) pendingTextWindow.set(code, textWindow);

    // Each unit's lessons, for the text window and to find the audio window's recordings.
    const skillsByUnit = new Map<string, SkillArtifact[]>();
    for (const unitKey of new Set([...textUnits, ...audioUnits])) {
      const unit = units[manifest.units.findIndex((ref) => ref.id === unitKey)];
      if (unit) skillsByUnit.set(unitKey, await fetchSkills(course, unitSkillPaths(unit), signal));
    }
    const themeSkills =
      choice.text === "whole" || choice.audio === "whole" ? await fetchSkills(course, themeLessonPaths(base.themes), signal) : [];

    let recordings: string[] = [];
    if (audioUnits.length > 0) {
      let paths: string[] | null = choice.audio === "whole" && base.audioIndex ? voiceRecordingPaths(base.audioIndex, voices) : null;
      if (paths === null) {
        const skills = audioUnits.flatMap((unitKey) => skillsByUnit.get(unitKey) ?? []);
        paths = unitRecordingPaths(choice.audio === "whole" ? [...skills, ...themeSkills] : skills, base.lexemes, voices);
        paths = [...new Set([...paths, ...basicsRecordingPaths(base.basics?.lessons ?? [], voices)])];
      }
      const root = versionRoot(code, course.version);
      recordings = paths.map((path) => resolve(root, path));
      // Recorded before downloading, so a collection running meanwhile keeps them.
      await setAudioOwner(code, recordings);
      const failed = await downloadRecordings(recordings, {
        signal,
        onProgress: (done, total) => setStatus(code, { state: "downloading", done, total }),
      });
      if (failed > 0) throw new Error(`${failed} recordings couldn't be downloaded`);
    } else {
      await setAudioOwner(code, null);
    }

    throwIfAborted(signal);
    if (choice.text) await pruneVersionText(code, course.version, textWindow);
    await collectUnneededRecordings();
    setStatus(code, { state: "done", done: recordings.length, total: recordings.length });
    return { version: course.version, textUnits, audioUnits };
  } catch (error) {
    setStatus(code, signal?.aborted ? IDLE : { state: "failed", done: 0, total: 0 });
    throw error;
  } finally {
    pendingTextWindow.delete(code);
  }
}

/** Forgets a course's choice on this device: its recordings go once no other course needs them. Its text stays until pruned with its version. */
export async function forgetOfflineDownload(courseCode: string): Promise<void> {
  await setAudioOwner(courseCode, null);
  await collectUnneededRecordings();
  setStatus(courseCode, IDLE);
}

// --- What is already here ----------------------------------------------------

/**
 * What of a course version this device already holds, for leaving it out of
 * the sizes (domain/downloadSizes.ts): read from Cache Storage, with lessons
 * fetched (cache-first) only to learn which recordings the units around the
 * current one need. Units further away are counted as not downloaded, which
 * can only overstate a size.
 */
export async function inspectOnDevice(
  course: CourseRef,
  manifest: CourseManifest,
  currentIndex: number,
  audioIndex: AudioIndexArtifact | undefined,
): Promise<OnDevice> {
  const { code, version } = course;
  const root = versionRoot(code, version);
  const content = await openCache(contentCacheName(code, version));
  const text = await cachedUrls(content);
  const audio = await cachedUrls(await openCache(AUDIO_CACHE_NAME));
  const has = (path: string) => text.has(resolve(root, path));

  const indexPaths = [manifest.lexemeIndexPath, manifest.themeIndexPath, manifest.audioIndexPath, manifest.verbIndexPath, manifest.basicsPath].filter(
    (path): path is string => !!path,
  );
  const onDevice: OnDevice = { indexes: indexPaths.every(has), unitText: new Set(), unitAudio: new Map(), voiceMissing: new Map() };

  const readCached = async <T,>(path: string): Promise<T | null> => {
    try {
      const hit = await content?.match(resolve(root, path));
      return hit ? ((await hit.json()) as T) : null;
    } catch {
      return null;
    }
  };

  const unitTextSet = onDevice.unitText as Set<string>;
  const unitsByKey = new Map<string, UnitArtifact>();
  for (const ref of manifest.units) {
    const unit = await readCached<UnitArtifact>(ref.path);
    if (!unit) continue;
    unitsByKey.set(ref.id, unit);
    if (has(ref.path) && unitSkillPaths(unit).every(has)) unitTextSet.add(ref.id);
  }
  const themes = await readCached<{ themes: { lessons: { path: string }[] }[] }>(manifest.themeIndexPath);
  onDevice.themeLessons = themes ? themeLessonPaths(themes).every(has) : false;

  const voices = audioIndex?.voices.map((voice) => voice.id) ?? [];
  for (const voice of voices) {
    const paths = audioIndex ? voiceRecordingPaths(audioIndex, [voice]) : null;
    if (paths && paths.length > 0) {
      const missing = paths.filter((path) => !audio.has(resolve(root, path))).length;
      (onDevice.voiceMissing as Map<string, number>).set(voice, missing / paths.length);
    }
  }

  const basics = manifest.basicsPath ? await readCached<BasicsArtifact>(manifest.basicsPath) : null;
  if (basics) {
    onDevice.basicsAudio = new Set(
      voices.filter((voice) => basicsRecordingPaths(basics.lessons, [voice]).every((path) => audio.has(resolve(root, path)))),
    );
  }

  if (audio.size > 0 && voices.length > 0) {
    let lexemes: LexemeIndex | undefined;
    try {
      lexemes = await getLexemeIndex(code, version, manifest.lexemeIndexPath);
    } catch {
      lexemes = undefined;
    }
    const cacheName = contentCacheName(code, version);
    // Read for sizing only (never stored): an update's lessons aren't on the device yet.
    const peek = <T,>(path: string) => peekContentJson<T>(resolve(root, path), cacheName);
    const unitAudio = onDevice.unitAudio as Map<string, Set<string>>;
    const unitMissing = new Map<string, Map<string, number>>();
    const unknown = new Set<string>();
    onDevice.unitAudioMissing = unitMissing;
    onDevice.unitAudioUnknown = unknown;
    for (const i of unitWindow(manifest.units.length, currentIndex, "window")) {
      const ref = manifest.units[i];
      let skills: SkillArtifact[];
      try {
        if (!lexemes) throw new Error("no lexemes");
        const unit = unitsByKey.get(ref.id) ?? (await peek<UnitArtifact>(ref.path));
        skills = await mapLimit(unitSkillPaths(unit), (path) => peek<SkillArtifact>(path));
      } catch {
        unknown.add(ref.id);
        continue;
      }
      for (const voice of voices) {
        const paths = unitRecordingPaths(skills, lexemes, [voice]);
        const missing = paths.filter((path) => !audio.has(resolve(root, path))).length;
        if (missing === 0) {
          unitAudio.set(voice, (unitAudio.get(voice) ?? new Set()).add(ref.id));
        } else {
          const byUnit = unitMissing.get(voice) ?? new Map<string, number>();
          byUnit.set(ref.id, missing / paths.length);
          unitMissing.set(voice, byUnit);
        }
      }
    }
  }
  return onDevice;
}

/** Whether the connection is mobile data (or the learner asked to save data), where a course update isn't downloaded without asking. Unknown counts as not. */
export function isMetered(connection: { type?: string; saveData?: boolean } | undefined = (globalThis.navigator as { connection?: { type?: string; saveData?: boolean } } | undefined)?.connection): boolean {
  return connection?.type === "cellular" || connection?.saveData === true;
}

export type { DownloadScope };
