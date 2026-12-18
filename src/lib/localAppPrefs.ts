// Purely local UI preferences — the kind that describe how this browser
// behaves, not who the learner is.
//
// Deliberately NOT part of usePrefs / GET|PUT /v1/prefs. Those are the
// learner's real, server-synced course settings (script mode, register,
// daily goal, desired retention) and every one of them has to follow them to
// another device. "Don't ask me again before skipping" is a dismissed
// confirmation dialog: syncing it would mean a stray checkbox on a phone
// silently disarms the guard on a laptop, and it would put a UI affordance's
// state into the same table as an FSRS parameter. Kept here instead, beside
// the other local stores (cardStateStore.ts, offlineQueue.ts, storage.ts) and
// keyed per-user the same way they are, so two accounts sharing a browser
// don't inherit each other's dismissals.
import { safeStorage } from "./safeStorage";
import type { RemixContents } from "../domain/remixContents";
import type { DownloadScope } from "../domain/downloadSizes";

/**
 * One course's offline download choice on this device (ledger:
 * course-offline-download-choice). The text and audio choices are separate;
 * null is "not chosen", which keeps the old behaviour: text cached as it is
 * read, recordings streamed.
 */
export interface OfflineDownloadChoice {
  text: DownloadScope | null;
  audio: DownloadScope | null;
  /** The voices whose recordings the audio choice downloads. */
  voices: string[];
  /** What the last finished download held, so the next one can tell a new version from a moved window. */
  applied?: { version: number; textUnits: string[]; audioUnits: string[] };
}

/** Which virtual keyboard a learner sees for a given language — a UI choice, not an FSRS/grading concern, so it lives here rather than in usePrefs. */
export interface KeyboardInputMethod {
  fa: "layout" | "phonetic";
  ja: "phonetic" | "kana";
}

/**
 * How an RTL native-script text BLOCK (an exercise prompt, a revealed
 * answer, a story transcript line) lines up on the page — independent of
 * `dir`, which only controls character/word order within a line and stays
 * "rtl" regardless of this setting. Defaults to "left": a right-aligned
 * paragraph of Persian has each line's start land wherever that line
 * happens to end (varying with its length), so scanning down several lines
 * means the eye re-hunting for the next line's start every time; pinning
 * every line's start to the same left edge (while the words within each
 * line still read right-to-left) removes that hunt.
 */
export type NativeTextAlign = "left" | "center" | "right";

/** Which review palette index.css uses (issue #41): the default greens and reds, or one retuned for a kind of colorblindness. */
export type ColorVision = "default" | "red-green" | "blue-yellow";

export interface LocalAppPrefs {
  /** True once the learner has ticked "Don't ask me again" on the skip confirmation. */
  suppressSkipWarning: boolean;
  /** True once the learner has ticked "Don't ask again" on the warning that a hint halves the answer's XP. Local per device, like suppressSkipWarning. */
  suppressHintWarning: boolean;
  /** Per-language virtual keyboard mode (see components/lesson/keyboard/). fa defaults to the standard ISIRI layout, ja defaults to phonetic (romaji IME) — matching what most learners already expect from each language. */
  keyboardInputMethod: KeyboardInputMethod;
  // The six reading aids from showFurigana to showSentenceRomanization sync
  // per course through /v1/prefs/display (lib/displayPrefsSync.ts) and are kept
  // here as this device's copy. Where a note below calls one "per-device", that
  // was its reason before the sync; the defaults below still apply to a value
  // the learner never chose.
  /**
   * Japanese-only: show furigana readings over kanji. Local rather than a
   * synced user_prefs column, same reasoning as keyboardInputMethod — a
   * per-device rendering choice, not an account-level study setting like
   * scriptMode. Defaults on: furigana is a reading aid a beginner wants by
   * default and can turn off once kanji stop needing it, not something to
   * opt into.
   */
  showFurigana: boolean;
  /**
   * Whether hovering/focusing a native-script word that has a matching
   * lexeme shows its romanization in a small tooltip above it — a per-
   * device reading aid, same reasoning as showFurigana, not an account-
   * level study setting like scriptMode. Defaults on for the same reason
   * showFurigana does.
   */
  showRomanizationHints: boolean;
  /**
   * Whether hovering/focusing a native-script word that has a matching
   * lexeme shows its English translation (gloss) in the same tooltip as
   * showRomanizationHints — a per-device reading aid, same reasoning as
   * that setting, not an account-level study setting like scriptMode.
   * Defaults OFF, unlike showFurigana/showRomanizationHints: a translation
   * is a much bigger hint than a reading aid (it hands over the meaning,
   * not just how to say it), so this stays opt-in rather than on-by-default.
   */
  showTranslationHints: boolean;
  /**
   * The other direction (domain/englishHints.ts): whether hovering an English
   * word in a prompt shows the course-language word for it (its romanization
   * too when showRomanizationHints is on). Defaults OFF, like
   * showTranslationHints and for a stronger reason: on an English->Persian
   * exercise it hands over part of the answer, which is why revealing one
   * marks the exercise as hinted.
   */
  showNativeHints: boolean;
  /**
   * Whether native-script text shows its reading aids: Persian's short-vowel
   * marks and ezafe marks (domain/persian/normalize.ts's stripReadingAids),
   * which lesson content carries but ordinary Persian doesn't write. A
   * per-device reading aid like showRomanizationHints. Defaults OFF: a
   * learner should get used to reading Persian as it's really written, and
   * turn these on when they need the help.
   */
  showVowelMarks: boolean;
  /**
   * Whether a native-script sentence shows its whole romanization above it
   * (ExerciseArtifact.promptRomanization/answerRomanization, ezafe included).
   * A per-device reading aid like the others. Defaults off.
   */
  showSentenceRomanization: boolean;
  /** See NativeTextAlign's own doc. Defaults to "left". */
  nativeTextAlign: NativeTextAlign;
  /**
   * Whether the real-lesson spotlight overlay (components/tutorial/
   * RealLessonOverlay.tsx) has already been shown for each exercise kind —
   * frontend-only, unlike the onboarding tutorial's completion flag
   * (server-synced, hooks/useTutorialCompletion.ts): this one points out
   * the ACTUAL lesson screen's own controls (which the onboarding mock
   * doesn't have — a real audio button, the language settings cog, real
   * keyboards), so it's shown once per exercise kind independently of
   * whether onboarding's tutorial ran at all.
   */
  seenLessonOverlay: { wordBank: boolean; typeIn: boolean };
  /** Skill keys whose intro glossary prompt (a skill's `glossaryRef`) has been shown, so each Parsle offers it once. Local-only on every surface: a new device asks again. */
  seenIntroGlossary: Record<string, boolean>;
  /**
   * The last streak-day (`YYYY-MM-DD`, the server's StreakResponse.today —
   * the same day key the ring's XP is read under, so the two never disagree
   * around the learner's day_start_hour) the daily-XP-goal celebration was
   * shown, or null if never. Local rather than synced: it gates an animation, not a
   * fact about the learner's study — the same reasoning suppressSkipWarning
   * stays local.
   */
  lastGoalCelebrationDay: string | null;
  /** Whether the daily-XP-goal completion animation plays at all — a learner who finds it distracting can turn it off without losing the goal/progress tracking itself. Defaults on. */
  goalCelebrationEnabled: boolean;
  /**
   * Per-script font choice (domain/fonts.ts) — `family: null` means "use the
   * built-in fallback stack", same convention resolveFontStack itself uses.
   * Local, not a synced user_prefs column: which font renders best on THIS
   * device/OS is a per-device fact (a font installed on a work laptop may
   * not be on a phone), not an account-level study setting. `custom` is
   * "pro mode": hand-entered font names, persisted so they reappear as
   * regular choices next session. `latin` applies app-wide (English UI text
   * and romanized/Latin course text alike) rather than per-course, since
   * code and language coincide 1:1 today (domain/language.ts's own caveat)
   * — there is no scenario yet where two different-language courses would
   * need independent Latin choices.
   */
  fontPrefs: Record<
    "fa" | "ja" | "latin",
    { family: string | null; sizePct: number; custom: string[] }
  >;
  /** True once the learner has ticked "Don't ask me again" on the remove-custom-font confirmation (Settings -> Appearance). */
  suppressRemoveFontWarning: boolean;
  /**
   * Which flag represents the Persian course's badge (CourseSwitcher,
   * CourseCatalogList)
   */
  persianFlag: "pahlavi" | "iri";
  /**
   * Whether a native-script exercise lets the device's own keyboard (a
   * phone's OS keyboard, a Bluetooth keyboard's own popup, ...) come up
   * instead of suppressing it for the app's on-screen one. A per-device UI
   * choice, same reasoning as keyboardInputMethod, not an account-level
   * study setting. Defaults off: TypeInExercise sets `inputMode="none"` on
   * the answer input specifically so the on-screen keyboard is the only one
   * a learner sees by default — this is the opt-out for someone who'd
   * rather type on their own keyboard and skip the on-screen one entirely
   * (showing both at once would just be clutter, which is why enabling this
   * also hides the on-screen keyboard rather than showing both).
   */
  deviceInputEnabled: boolean;
  /**
   * Whether picking a word-bank tile (tapping or dragging it into the answer
   * row) reads that one word aloud. Only course-language tiles are spoken:
   * the word's own recording, in the next voice that recorded it when the
   * chosen one didn't, and nothing for a word no voice recorded
   * (domain/playback.ts). A per-device sound choice like
   * goalCelebrationEnabled. Defaults on, like other language apps, for
   * hearing each word as it goes into the sentence.
   */
  speakWordBankTiles: boolean;
  /**
   * Whether the correct answer is read aloud when an answer's review comes up
   * (components/lesson/ExerciseSessionScreen.tsx), right or wrong — only when
   * that answer is in the course's language: an English → Persian exercise
   * says the Persian, a Persian → English one stays quiet. Plays the answer's
   * recording (ExerciseArtifact.answerAudio) when there is one. Separate from
   * user_prefs.autoplay_audio, which is about prompts. Defaults on.
   */
  speakAnswers: boolean;
  /**
   * Whether resting the pointer on a course-language word in a sentence (a
   * prompt, a revealed answer, a story line) reads that word aloud — or
   * focusing or tapping it (hooks/useHoverSpeech.ts, issue #35). Not a
   * word-bank tile: picking one already reads it (speakWordBankTiles).
   * Defaults on.
   */
  speakHoveredWords: boolean;
  /**
   * Whether recordings play in a voice drawn from the course's cast instead
   * of always the preferred one (domain/recordings.ts's shuffleSeed), for
   * hearing a word from more than one speaker. Local rather than a synced
   * user_prefs column like preferred_voice: a listening-variety choice per
   * device, like speakAnswers. Defaults off.
   */
  shuffleVoices: boolean;
  /**
   * Short feedback sounds (domain/sfx.ts, issue #32): a right or wrong
   * answer, a lesson passed or not, the day's goal reached. A per-device
   * sound choice like speakWordBankTiles. Defaults on.
   */
  soundEffects: boolean;
  /**
   * The answer-review colors (theme/ColorVisionProvider.tsx, issue #41):
   * "red-green" for protanopia/deuteranopia, "blue-yellow" for tritanopia.
   * Per device like the font choices. Defaults to the regular palette.
   */
  colorVision: ColorVision;
  /**
   * Whether a streak waiting on today's lesson (StreakText's grace-day ash)
   * slowly smoulders — a drifting glow and a flickering outline — or sits
   * still — and whether one already extended today has soft flames rising
   * behind it. The name predates the flames. A per-device motion choice like goalCelebrationEnabled; the OS
   * reduced-motion setting stills it regardless. Defaults on.
   */
  smoulderingStreak: boolean;
  /**
   * The last choice of what a remix holds (domain/remixContents.ts, issue
   * #45), kept separately for the lesson remixes and the saved-words one:
   * each defaults to what it held before there was a choice, and the
   * saved-words one is the only one with flashcards.
   */
  remixContents: { lesson: RemixContents; saved: RemixContents };
  /** True once the learner has dismissed the one-time "change your username?" prompt (Friends page). Local, per user, like suppressSkipWarning. */
  usernamePromptDismissed: boolean;
  /** "Don't ask again" on the Journey Basics offer made when a first-unit Parsle is quit partway (components/basics/BasicsOffer.tsx). Local, never synced. */
  basicsOfferDismissed: boolean;
  /**
   * Whether the Stow reminder modal (components/path/StowReminderModal.tsx)
   * may come up on this device. Local, not a synced user_prefs column: the
   * server decides when a stowed Parsle is due (API_SPEC.md §2.18), this only
   * decides whether this device interrupts for it. It gates the modal and
   * nothing else — the Stow action stays available, and the modal's X (a
   * synced mute) neither reads nor changes it. Defaults on.
   */
  stowReminders: boolean;
  /**
   * Whether the story reader scrolls on its own to keep the line being read
   * aloud in the same place on screen. A per-device motion choice like
   * smoulderingStreak, for a learner who would rather scroll by hand.
   * Defaults on.
   */
  storyAutoscroll: boolean;
  /**
   * The six reading aids (lib/displayPrefsSync.ts's DISPLAY_FIELDS) sync to
   * /v1/prefs/display (API_SPEC.md §2.19); these fields keep them working
   * offline. Fields changed here and not yet sent, plus "vowelMarksOffer:<course>"
   * for an offer answer not yet sent. A pull never overwrites a pending field.
   */
  displayPrefsPending: string[];
  /** This device's reading aids, set before they synced, were uploaded once. */
  displayPrefsMigrated: boolean;
  /** Courses whose one-time "turn off vowel marks?" offer was answered (Qamooscheh-Android#180), here or on another device. */
  vowelMarksOfferAnswered: string[];
  /**
   * Course code -> what to keep downloaded on this device (lib/offlineDownload.ts).
   * Per device and never synced: how much a device can hold is the device's.
   */
  offlineDownloads: Record<string, OfflineDownloadChoice>;
  /** Courses whose download choice modals have come up on this device, so first open asks once; a dismissed modal saves no choice. */
  offlineDownloadPrompted: string[];
}

const DEFAULTS: LocalAppPrefs = {
  suppressSkipWarning: false,
  suppressHintWarning: false,
  keyboardInputMethod: { fa: "layout", ja: "phonetic" },
  showFurigana: true,
  showRomanizationHints: true,
  showTranslationHints: false,
  showNativeHints: false,
  showVowelMarks: false,
  showSentenceRomanization: false,
  nativeTextAlign: "left",
  seenLessonOverlay: { wordBank: false, typeIn: false },
  seenIntroGlossary: {},
  lastGoalCelebrationDay: null,
  goalCelebrationEnabled: true,
  fontPrefs: {
    fa: { family: null, sizePct: 100, custom: [] },
    ja: { family: null, sizePct: 100, custom: [] },
    latin: { family: null, sizePct: 100, custom: [] },
  },
  suppressRemoveFontWarning: false,
  persianFlag: "pahlavi",
  deviceInputEnabled: false,
  speakWordBankTiles: true,
  speakAnswers: true,
  speakHoveredWords: true,
  shuffleVoices: false,
  soundEffects: true,
  colorVision: "default",
  smoulderingStreak: true,
  remixContents: { lesson: "all", saved: "flashcards_and_all" },
  usernamePromptDismissed: false,
  basicsOfferDismissed: false,
  stowReminders: true,
  storyAutoscroll: true,
  displayPrefsPending: [],
  displayPrefsMigrated: false,
  vowelMarksOfferAnswered: [],
  offlineDownloads: {},
  offlineDownloadPrompted: [],
};

/** This build's default for every pref: what a reading aid the server holds as null falls back to. */
export const LOCAL_APP_PREF_DEFAULTS: Readonly<LocalAppPrefs> = DEFAULTS;

function storageKey(userId: string): string {
  return `qamooscheh.localPrefs.${userId}`;
}

function readFromStorage(userId: string): LocalAppPrefs {
  const raw = safeStorage.getItem(storageKey(userId));
  if (!raw) return { ...DEFAULTS };
  try {
    // Spread over the defaults rather than trusting the parse: a stored blob
    // written by an older build is missing whatever keys were added since.
    return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<LocalAppPrefs>) };
  } catch {
    return { ...DEFAULTS };
  }
}

/**
 * One cached object per user rather than re-parsing storage on every call.
 * `useLocalAppPref` reads an object-valued field (`keyboardInputMethod`,
 * `seenLessonOverlay`) straight through `useSyncExternalStore`, which compares
 * snapshots by reference — a fresh `JSON.parse` on every call hands it a new
 * object every time even when nothing changed, which is exactly
 * "getSnapshot should be cached" and, once React notices the mismatch on its
 * own re-check, an infinite render loop (a real crash this caused, not a
 * theoretical one). Keeping one object per user and only replacing it in
 * `saveLocalAppPrefs` gives every unrelated field the same reference across
 * calls, the same way a plain `useState` would.
 */
const cache = new Map<string, LocalAppPrefs>();

export function loadLocalAppPrefs(userId: string): LocalAppPrefs {
  let prefs = cache.get(userId);
  if (!prefs) {
    prefs = readFromStorage(userId);
    cache.set(userId, prefs);
  }
  return prefs;
}

export function saveLocalAppPrefs(
  userId: string,
  patch: Partial<LocalAppPrefs>,
): void {
  const next = { ...loadLocalAppPrefs(userId), ...patch };
  cache.set(userId, next);
  safeStorage.setItem(storageKey(userId), JSON.stringify(next));
  notifyLocalAppPrefsListeners();
}

// Every field here is read through its own useState-per-component hook
// (useShowFurigana, useShowRomanizationHints, useShowTranslationHints, ...),
// each initialized once from storage — without this, one instance's setter
// (e.g. the language-settings cog) would write localStorage correctly but
// every OTHER already-mounted instance (e.g. the lesson page underneath it)
// would keep rendering its own stale initial read until it happened to
// remount. hooks/useLocalAppPref.ts subscribes every instance to this so a
// change from any one of them is visible everywhere immediately.
const listeners = new Set<() => void>();

export function subscribeLocalAppPrefsListener(
  listener: () => void,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notifyLocalAppPrefsListeners(): void {
  listeners.forEach((listener) => listener());
}
