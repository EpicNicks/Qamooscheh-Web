// Types for the immutable, CDN-hosted content artifacts (Qamooscheh.Content's
// Artifacts/*.cs). Api never serves these bytes (API_SPEC.md §1) — the client
// fetches them straight from the artifact CDN using the pointers bootstrap
// hands back, and verifies only the root manifest.json against
// CourseRef.manifestSha256 (API_SPEC.md §2.1: child artifacts are reached by
// following the trusted manifest's own relative paths, not individually
// hash-verified).
import type { ExerciseScriptMode, ExerciseType, Register, SkillCategory } from "../domain/enums";

/** A pointer from a parent artifact to a child artifact's own JSON file. */
export interface ManifestRef {
  id: string;
  path: string;
}

/** One unit in the manifest: its pointer, plus its download sizes when the version was published with them. */
export interface ManifestUnitRef extends ManifestRef {
  /** The unit's text in bytes as published (uncompressed): its unit JSON plus every skill JSON it lists. Missing on a version published before sizes were. */
  bytes?: number;
  /**
   * Voice id -> bytes of the distinct recordings the unit's lessons play in
   * that voice (prompts, answers, answer variants, slow takes) plus the word
   * recordings of the lexemes it introduces. A recording two units share
   * counts in both, so a sum over units can overstate but never understate.
   */
  audioBytes?: Record<string, number>;
}

/** The manifest's sizes for what isn't one unit's (API_SPEC.md, "Download sizes in the manifest"). */
export interface ManifestSizes {
  /** lexemes.json, themes.json, audio.json and verbs.json together, which every download needs. */
  indexBytes?: number;
  /** The standalone theme lessons under lessons/. */
  themeLessonBytes?: number;
  /** Voice id -> bytes of the theme lessons' recordings. */
  themeLessonAudioBytes?: Record<string, number>;
  /** basics.json, on a course that has Journey Basics. Every download keeps it with the indexes. */
  basicsBytes?: number;
  /** Voice id -> bytes of the Journey Basics recordings. */
  basicsAudioBytes?: Record<string, number>;
}

/** course/{code}/v{version}/manifest.json */
export interface CourseManifest {
  courseCode: string;
  version: number;
  units: ManifestUnitRef[];
  /** Download sizes in bytes. Missing on a version published before them; every field inside is optional too. */
  sizes?: ManifestSizes;
  lexemeIndexPath: string;
  themeIndexPath: string;
  /** audio.json — the course's voices and recordings (AudioIndexArtifact). Missing on a manifest published before recordings were. */
  audioIndexPath?: string;
  /** verbs.json — infinitive -> VerbIndexEntry (`{}` for a course with no verbs). Missing on a manifest published before verb forms were. */
  verbIndexPath?: string;
  /** basics.json — the Journey Basics lessons (BasicsArtifact). Missing on a course without them. */
  basicsPath?: string;
}

/** A piece of script on a Basics card. `show` keeps its vowel marks and is always drawn with them. */
export interface BasicsExample {
  show: string;
  romanization?: string;
  meaning?: string;
  /** The part of `show` to pick out, exactly as it is written there. */
  highlight?: string;
  /** Missing until recorded: then there is no play button. */
  audio?: AudioMap;
}

export interface BasicsQuestion {
  prompt: string;
  show?: string;
  highlight?: string;
  audio?: AudioMap;
  options: string[];
  /** The right option, by index: checked here, never by the grader. */
  answerIndex: number;
  /** Keep the authored order (a, e, o) instead of shuffling. */
  fixedOrder: boolean;
  /** Shown once answered correctly. */
  note?: string;
}

/** basics.json's lesson. Its `drawings` are left out of this type: web has no drawing nodes (ledger `basics-drawing`). */
export interface BasicsLesson {
  /** Permanent, and what progress is stored under. */
  key: string;
  title: string;
  glossaryRef?: string;
  cards: { text: string; examples: BasicsExample[] }[];
  questions: BasicsQuestion[];
}

/** basics.json */
export interface BasicsArtifact {
  lessons: BasicsLesson[];
}

/**
 * One position in a unit's sequence. More than one `skills` entry means side
 * versions — alternate skills authored at the same point in the sequence,
 * where completing any one of them advances past it (the backend's
 * `UnitPosition`, mirroring `UnitSource.Skills`' own grouping; `skill.position`
 * has no UNIQUE constraint for exactly this reason).
 */
export interface UnitPosition {
  skills: ManifestRef[];
}

/**
 * units/{unitKey}.json
 *
 * `positions`, not a flat skill list: the publisher used to flatten side
 * versions away here, which discarded which skills shared a position. It
 * doesn't any more, because this client draws a branching path straight from
 * this artifact.
 */
export interface UnitArtifact {
  id: string;
  title: string;
  positions: UnitPosition[];
}

/** units/{unitKey}/skills/{skillKey}.json */
export interface SkillArtifact {
  id: string;
  title: string;
  category: SkillCategory;
  /**
   * The continuing narrative this skill is a chapter of (e.g. "ali-and-sara"),
   * or null when it isn't part of one. Free-form authored string. There is no
   * arc-position field — a chapter's place in its arc is the order it already
   * appears in, by unit and then by position within that unit.
   */
  arc: string | null;
  /**
   * The lesson's tags as authored; the first is its main tag (the road's tile
   * symbol is drawn from it). Optional because older artifacts may omit it.
   */
  themes?: string[];
  /**
   * A glossary path (`time/days`, the ids of domain/glossaryContent.ts joined
   * by `/`) whose page would help before this lesson, or absent. The backend
   * checks only its shape; whether the page exists is this client's to resolve.
   */
  glossaryRef?: string | null;
  /**
   * The lexeme tags this lesson uses that no earlier main-path lesson did, in
   * order of first appearance; each conjugated form is its own tag. Empty for
   * stories, conversations, songs and listening lessons. Optional because
   * artifacts published before the backend computed it omit it.
   */
  newLexemes?: string[];
  exercises: ExerciseArtifact[];
}

/**
 * The compiled form of one exercise. `tiles` is non-null/non-empty exactly
 * when the exercise is "composite" (API_SPEC.md §2.5) — carries both a
 * recall-gradable `answer` and a recognition-gradable tile set.
 */
export interface ExerciseArtifact {
  type: ExerciseType;
  scriptMode: ExerciseScriptMode;
  prompt: string;
  tiles: string[] | null;
  answer: string[];
  tags: string[];
  /** word_bank/match only: every other correct tile order, each shaped like `answer` — null or missing when there are none (domain/wordBankOrders.ts). */
  alternativeAnswers?: string[][] | null;
  /** The native-script prompt romanized whole, ezafe included ("ketāb-e man") — shown above it when the learner asks (components/lesson/SentenceRomanization.tsx). Missing or null when not authored. */
  promptRomanization?: string | null;
  /** The same for the first accepted answer (a word bank's tiles joined). */
  answerRomanization?: string | null;
  /** Authored hint text, or null when this exercise doesn't have one — not every artifact on the CDN carries this field yet, so callers should treat a missing property the same as null. */
  hint?: string | null;
  /** Recordings of the native-script prompt, by voice id (domain/recordings.ts). Missing or null when nothing is recorded. */
  promptAudio?: AudioMap | null;
  /** Recordings of the first accepted answer, the same shape. */
  answerAudio?: AudioMap | null;
  /** Dedicated slow recordings of the prompt, by voice id (ONE path per voice, only voices that have one). Missing or null when none; the slow button then slows the normal take down. */
  promptSlowAudio?: SlowAudioMap | null;
  /** The same for the first accepted answer (`answerAudio`). */
  answerSlowAudio?: SlowAudioMap | null;
  /**
   * One entry per accepted answer, null where that variant has no recording yet
   * (domain/answerVariants.ts). word_bank/match: 0 = `answer` joined, i =
   * `alternativeAnswers[i - 1]`; every other type: i = `answer[i]`. Entry 0
   * equals `answerAudio`. Missing when there is one variant or none is recorded.
   */
  answerVariantAudio?: (AudioMap | null)[] | null;
  /** How the prompt itself reads (API_SPEC.md §7, "Prompt register"). Missing or null when not classified. Nothing reads it yet. */
  promptRegister?: PromptRegisterKind | null;
  /**
   * Which words of an English prompt stand for which of `tags` (API_SPEC.md §7,
   * "Prompt hints"), in prompt order, never overlapping. Null when the prompt
   * isn't English; missing on an artifact published before the field, where
   * domain/englishHints.ts matches glosses instead.
   */
  promptHints?: PromptHint[] | null;
  /**
   * Each accepted answer variant's register (issue #167), by the same variant
   * index as `answerVariantAudio`; null where a variant is unclassified. The
   * field is missing or null when the exercise has none authored.
   */
  answerRegisters?: (AnswerRegisterKind | null)[] | null;
  /** The first `formal` variant's index and text (word_bank/match tiles joined with spaces) — the "Textbook answer" reveal (domain/answerReveals.ts). Null or missing when no variant is formal. */
  textbookAnswerIndex?: number | null;
  textbookAnswer?: string | null;
  /** The same for the first `informal` variant — the "Informal answer" reveal. */
  informalAnswerIndex?: number | null;
  informalAnswer?: string | null;
  /** Who says this line, an id from audio.json's `speakers` — whose voices to prefer. Missing or null for a line nobody in particular says. */
  speaker?: string | null;
}

/** The prompt's characters from `start` up to (not including) `end`, as UTF-16 offsets, and the lexeme tags they stand for. */
export interface PromptHint {
  start: number;
  end: number;
  tags: string[];
}

/** How an accepted answer variant reads (API_SPEC.md §7, "Answer registers"): the textbook written standard, natural everyday speech, or technically correct but unnatural. */
export type AnswerRegisterKind = "formal" | "informal" | "literal";

/** A prompt's register uses the same three values as an answer variant's. */
export type PromptRegisterKind = AnswerRegisterKind;

/**
 * Voice id -> that voice's takes of one phrase or word, first take first. Each
 * path is relative to the course version root (it points up out of it, at the
 * shared content-addressed /audio/ directory). A voice missing from the map has
 * no take of this.
 */
export type AudioMap = Record<string, string[]>;

/** Voice id -> the path of that voice's dedicated slow recording (one path, not a take list). Same path base as AudioMap. Only voices that have one are listed. */
export type SlowAudioMap = Record<string, string>;

/** audio.json: the course's voices (first is the default) and its cast. Phrases are listed there too, but every exercise and lexeme already carries its own. */
export interface AudioIndexArtifact {
  voices: AudioVoiceEntry[];
  speakers: AudioSpeakerEntry[];
  /** Every recording in the course, phrase and word takes alike: what downloading a whole voice fetches. */
  phrases?: AudioIndexEntry[];
}

/** One recording in audio.json's `phrases`. */
export interface AudioIndexEntry {
  text: string;
  /** The voice id this take is in. */
  voice: string;
  /** Relative to the version root, pointing at the shared /audio/ directory. */
  path: string;
  /** Set for a word-only take: the lexeme tag it says. */
  lexeme?: string | null;
  take?: number;
  slow?: boolean | null;
}

export interface AudioVoiceEntry {
  id: string;
  name: string;
  /** How many phrases this voice has at least one take of. */
  recordings: number;
  /** "human" or "ai". */
  kind: string;
  /** How many lexemes this voice has a word-only take of. */
  words?: number;
  /** Total bytes of this voice's recordings, every take counted: what downloading the whole voice costs. */
  bytes?: number;
}

export interface AudioSpeakerEntry {
  id: string;
  name: string;
  /** Voice ids that may play this character. Empty means any voice. */
  voices: string[];
}

/** One entry in lexemes.json, keyed by lexeme tag. */
export interface LexemeIndexEntry {
  gloss: string;
  register: Register | null;
  romanization: string | null;
  romanizationIsAuthored: boolean;
  /** Part of speech (`noun`, `verb`, …). Null where a course doesn't author it; missing on an index published before verb forms were. */
  pos?: string | null;
  /** On a `verb` lexeme only (null elsewhere): `infinitive`, `conjugated`, `modal`, `copula`, `aux` or `idiom`. */
  verbForm?: VerbForm | null;
  /** The written infinitive to look up in verbs.json — a conjugated form's, or an infinitive's own bare word. Needn't be a lexeme itself. */
  lemma?: string | null;
  /** The reading printed ABOVE this surface in "both" script display: Japanese kana furigana. No course publishes this yet, so a missing property means null, same as `ExerciseArtifact.hint` — callers fall back to `romanization` (see domain/romanization.ts's buildLexemeHintMap). */
  reading?: string | null;
  /** Other written forms of this lexeme — an attached ending's spelling after a vowel (ـم is written ‌ام after one). Missing or null when there are none. */
  forms?: string[] | null;
  /** The word said on its own, by voice id (domain/recordings.ts). Missing or null when it hasn't been recorded. */
  audio?: AudioMap | null;
  /** The word said slowly, by voice id. Missing or null when no voice has a slow take. */
  slowAudio?: SlowAudioMap | null;
  /** True when no exercise teaches the word (API_SPEC.md §2.4): search finds it, no unit lists it. Missing on an index published before 2026-12-11, meaning false. */
  auxiliary?: boolean;
  /** The word in the other register (گرون for گران), for the word-forms view. Missing or null when there are none. */
  counterparts?: LexemeCounterpart[] | null;
}

/** A lexeme's form in the other register (API_SPEC.md §2.4). */
export interface LexemeCounterpart {
  form: string;
  register: "spoken" | "written";
  romanization: string | null;
}

export type VerbForm = "infinitive" | "conjugated" | "modal" | "copula" | "aux" | "idiom";

export type VerbTense = "present" | "simplePast" | "pastContinuous" | "presentPerfect" | "subjunctive" | "imperative" | "future";
export type VerbPerson = "1s" | "2s" | "3s" | "1p" | "2p" | "3p";

/** One person of one tense. `spoken`/`negativeSpoken` are null where the course authors no spoken stems (always, for the future). */
export interface VerbCell {
  written: string;
  spoken: string | null;
  negative: string;
  negativeSpoken: string | null;
  /** Romanizations of the four forms above ("mi-konam"), shown on hover. Missing or null until the publisher emits them (API_SPEC.md §2.4). */
  writtenRomanization?: string | null;
  spokenRomanization?: string | null;
  negativeRomanization?: string | null;
  negativeSpokenRomanization?: string | null;
}

/** One entry in verbs.json, keyed by infinitive. The tables are generated by the publisher, so a client never conjugates. */
export interface VerbIndexEntry {
  infinitive: string;
  /** The preverb or non-verbal part of a compound; null for a simple verb. The stems exclude it. */
  prefix: string | null;
  presentStem: string;
  pastStem: string;
  /** Infinitive, past stem, present stem — prefix included. */
  principalParts: string[];
  /** The imperative has only `2s` and `2p`. */
  table: Partial<Record<VerbTense, Partial<Record<VerbPerson, VerbCell>>>>;
  /** The infinitive's English meaning ("to buy"); absent or null where the course authors none (API_SPEC.md §2.4). */
  gloss?: string | null;
  /** The infinitive, prefix, stems and principal parts in Latin letters, all null together where the course authors no romanized stems; absent before 2026-12-11. */
  infinitiveRomanization?: string | null;
  prefixRomanization?: string | null;
  presentStemRomanization?: string | null;
  pastStemRomanization?: string | null;
  principalPartsRomanization?: string[] | null;
}

/** verbs.json itself: infinitive -> entry. */
export type VerbIndex = Record<string, VerbIndexEntry>;

/** lexemes.json itself: a flat tag -> entry map. */
export type LexemeIndex = Record<string, LexemeIndexEntry>;

/**
 * One lesson entry inside a theme bucket (course/{code}/v{version}/themes.json).
 * `path` points straight at that lesson's own SkillArtifact — journey lessons
 * at units/{unitKey}/skills/{skillKey}.json exactly as ManifestRef.path
 * already resolves elsewhere, standalone ("theme") lessons at
 * lessons/{lessonKey}.json, uniformly, so a client never needs to know which
 * kind a given entry is before fetching it. No `commonUsageScore` (null) means
 * unscored, sorted last.
 */
export interface ThemeLessonRef {
  id: string;
  path: string;
  commonUsageScore: number | null;
}

/**
 * One theme tag and every lesson tagged with it, pre-sorted by
 * `commonUsageScore` descending (nulls last) — the "structured" browse bucket
 * as-is; "random" is the client's own shuffle of the same list. There is no
 * separate display `name` — `id` (the tag itself, e.g. "Food", "Restaurant")
 * is the only label the backend sends.
 *
 * Themes form a tree of unbounded depth via `parentId` (null = a root tag).
 * `lessons` is already rolled up by the backend: it includes every
 * descendant's lessons too (deduped, same sort), so a lesson tagged with a
 * leaf also appears in every ancestor. A node can carry direct lessons and
 * children at the same time. See domain/themeTree.ts for the tree helpers.
 */
export interface ThemeEntry {
  id: string;
  parentId: string | null;
  lessons: ThemeLessonRef[];
}

/** course/{code}/v{version}/themes.json — the theme-browsing catalog. */
export interface ThemeIndexArtifact {
  themes: ThemeEntry[];
}
