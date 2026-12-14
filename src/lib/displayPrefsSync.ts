// Keeps the lesson reading aids in step with /v1/prefs/display (API_SPEC.md
// §2.19, ledger display-prefs-sync). localAppPrefs stays what every component
// reads, so toggles work offline; this sends what the learner changed and pulls
// what other devices chose.
//
// - A change is marked pending and sent at once; if that fails it is sent
//   before the next pull, and a pull never overwrites a pending field.
// - A field the server holds as null was never chosen: this build's default.
// - The first pull on a device uploads, once, each reading aid set away from
//   its default before the sync existed and still null on the server.
//
// Also answers whether the one-time vowel-marks offer (Qamooscheh-Android#180)
// was answered on the account.
import { getDisplayPrefs, updateDisplayPrefs } from "../api/displayPrefs";
import type { DisplayPrefsResponse, UpdateDisplayPrefsRequest } from "../types/api";
import { LOCAL_APP_PREF_DEFAULTS, loadLocalAppPrefs, saveLocalAppPrefs, type LocalAppPrefs } from "./localAppPrefs";

export const DISPLAY_FIELDS = [
  "showFurigana",
  "showRomanizationHints",
  "showTranslationHints",
  "showNativeHints",
  "showVowelMarks",
  "showSentenceRomanization",
] as const;

export type DisplayField = (typeof DISPLAY_FIELDS)[number];

export function isDisplayField(key: string): key is DisplayField {
  return (DISPLAY_FIELDS as readonly string[]).includes(key);
}

function offerMarker(courseCode: string): string {
  return `vowelMarksOffer:${courseCode}`;
}

/** The active course, as the app shell last synced it: where a change made in between is sent. */
let activeCourse: string | null = null;

/** "userId/courseCode" to whether the server had the offer answered, for courses read from the server in this tab. */
const offerAnswered = new Map<string, boolean>();

/** One request at a time per tab, so a push and a pull never interleave. */
let queue: Promise<unknown> = Promise.resolve();
function serialized<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => undefined);
  return next;
}

/** The learner's change to a reading aid: stored at once, marked pending and sent. */
export function setDisplayPref(userId: string, field: DisplayField, value: boolean): void {
  const prefs = loadLocalAppPrefs(userId);
  if (prefs[field] === value) return;
  saveLocalAppPrefs(userId, {
    [field]: value,
    displayPrefsPending: [...new Set([...prefs.displayPrefsPending, field])],
  } as Partial<LocalAppPrefs>);
  if (activeCourse) void serialized(() => push(userId, activeCourse!));
}

/** Sends anything pending, then reads the active course's values and applies them. Quiet on failure. */
export function syncDisplayPrefs(userId: string, courseCode: string): Promise<void> {
  activeCourse = courseCode;
  return serialized(() => pull(userId, courseCode));
}

/**
 * Whether the vowel-marks offer was answered on this account for courseCode:
 * true if it was (here or anywhere), false only once the server has said it
 * wasn't, and null while that isn't known (offline).
 */
export async function vowelMarksOfferAnswered(userId: string, courseCode: string): Promise<boolean | null> {
  if (loadLocalAppPrefs(userId).vowelMarksOfferAnswered.includes(courseCode)) return true;
  const key = `${userId}/${courseCode}`;
  if (!offerAnswered.has(key)) await syncDisplayPrefs(userId, courseCode);
  if (loadLocalAppPrefs(userId).vowelMarksOfferAnswered.includes(courseCode)) return true;
  return offerAnswered.get(key) ?? null;
}

/** The offer was answered (dismissing it keeps the marks): recorded here at once, and on the server when it can be reached. */
export function answerVowelMarksOffer(userId: string, courseCode: string, turnOff: boolean): Promise<void> {
  const prefs = loadLocalAppPrefs(userId);
  const pending = new Set([...prefs.displayPrefsPending, offerMarker(courseCode)]);
  if (turnOff && prefs.showVowelMarks) pending.add("showVowelMarks");
  saveLocalAppPrefs(userId, {
    ...(turnOff ? { showVowelMarks: false } : {}),
    vowelMarksOfferAnswered: [...new Set([...prefs.vowelMarksOfferAnswered, courseCode])],
    displayPrefsPending: [...pending],
  });
  return serialized(() => push(userId, courseCode)).then(() => undefined);
}

function requestFor(fields: readonly DisplayField[], prefs: LocalAppPrefs): UpdateDisplayPrefsRequest {
  const request: UpdateDisplayPrefsRequest = {};
  for (const field of fields) request[field] = prefs[field];
  return request;
}

/** Sends what's pending for courseCode. False when there was something to send and it couldn't be. */
async function push(userId: string, courseCode: string): Promise<boolean> {
  const sentFrom = loadLocalAppPrefs(userId);
  const fields = DISPLAY_FIELDS.filter((f) => sentFrom.displayPrefsPending.includes(f));
  const marker = offerMarker(courseCode);
  const offer = sentFrom.displayPrefsPending.includes(marker);
  if (fields.length === 0 && !offer) return true;
  try {
    await updateDisplayPrefs({ ...requestFor(fields, sentFrom), ...(offer ? { vowelMarksOfferAnswered: true } : {}) });
  } catch {
    return false;
  }
  const now = loadLocalAppPrefs(userId);
  // A field changed again while this was in flight stays pending: what was sent is no longer its value.
  const sent = new Set<string>([...fields.filter((f) => now[f] === sentFrom[f]), marker]);
  saveLocalAppPrefs(userId, { displayPrefsPending: now.displayPrefsPending.filter((p) => !sent.has(p)) });
  return true;
}

async function pull(userId: string, courseCode: string): Promise<void> {
  if (!(await push(userId, courseCode))) return;
  let server: DisplayPrefsResponse;
  try {
    server = await getDisplayPrefs();
    const local = loadLocalAppPrefs(userId);
    if (!local.displayPrefsMigrated) {
      const upload = DISPLAY_FIELDS.filter((f) => server[f] == null && local[f] !== LOCAL_APP_PREF_DEFAULTS[f]);
      if (upload.length > 0) server = await updateDisplayPrefs(requestFor(upload, local));
      saveLocalAppPrefs(userId, { displayPrefsMigrated: true });
    }
  } catch {
    return;
  }
  const local = loadLocalAppPrefs(userId);
  const patch: Partial<LocalAppPrefs> = {};
  for (const field of DISPLAY_FIELDS) {
    if (local.displayPrefsPending.includes(field)) continue;
    const value = server[field] ?? LOCAL_APP_PREF_DEFAULTS[field];
    if (local[field] !== value) patch[field] = value;
  }
  if (server.vowelMarksOfferAnsweredAt != null && !local.vowelMarksOfferAnswered.includes(courseCode)) {
    patch.vowelMarksOfferAnswered = [...local.vowelMarksOfferAnswered, courseCode];
  }
  if (Object.keys(patch).length > 0) saveLocalAppPrefs(userId, patch);
  offerAnswered.set(`${userId}/${courseCode}`, server.vowelMarksOfferAnsweredAt != null);
}

/** Tests only: forget what this tab learned from the server. */
export function resetDisplayPrefsSyncForTests(): void {
  activeCourse = null;
  offerAnswered.clear();
  queue = Promise.resolve();
}
