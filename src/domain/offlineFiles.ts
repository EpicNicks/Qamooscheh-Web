// Which files a course download choice holds (ledger:
// course-offline-download-choice). Pure: lib/offlineDownload.ts fetches them.
// Paths here are as the artifacts give them, relative to the version root;
// recordings point up out of it at the shared /audio/ directory.
import type { AudioIndexArtifact, AudioMap, LexemeIndex, SkillArtifact, SlowAudioMap, UnitArtifact } from "../types/content";

/** The skill JSON paths a unit lists, every side version included. */
export function unitSkillPaths(unit: Pick<UnitArtifact, "positions">): string[] {
  return unit.positions.flatMap((position) => position.skills.map((ref) => ref.path));
}

function takes(map: AudioMap | null | undefined, voices: readonly string[]): string[] {
  return map ? voices.flatMap((voice) => map[voice] ?? []).filter(Boolean) : [];
}

function slow(map: SlowAudioMap | null | undefined, voices: readonly string[]): string[] {
  return map ? voices.map((voice) => map[voice]).filter((path): path is string => !!path) : [];
}

/** Every recording a lesson plays in `voices`: prompts, answers, answer variants and slow takes. */
export function skillRecordingPaths(skill: Pick<SkillArtifact, "exercises">, voices: readonly string[]): string[] {
  const paths = new Set<string>();
  for (const exercise of skill.exercises) {
    for (const path of [
      ...takes(exercise.promptAudio, voices),
      ...takes(exercise.answerAudio, voices),
      ...slow(exercise.promptSlowAudio, voices),
      ...slow(exercise.answerSlowAudio, voices),
      ...(exercise.answerVariantAudio ?? []).flatMap((variant) => takes(variant, voices)),
    ]) {
      paths.add(path);
    }
  }
  return [...paths];
}

/** The word recordings, in `voices`, of the lexemes a lesson introduces (its `newLexemes`). */
export function introducedWordRecordingPaths(
  skill: Pick<SkillArtifact, "newLexemes">,
  lexemes: LexemeIndex | undefined,
  voices: readonly string[],
): string[] {
  if (!lexemes) return [];
  return (skill.newLexemes ?? []).flatMap((tag) => {
    const entry = lexemes[tag];
    return entry ? [...takes(entry.audio, voices), ...slow(entry.slowAudio, voices)] : [];
  });
}

/** Every recording of a unit's lessons in `voices`, plus the word recordings of the lexemes they introduce: what the manifest's `audioBytes` counts. */
export function unitRecordingPaths(skills: readonly SkillArtifact[], lexemes: LexemeIndex | undefined, voices: readonly string[]): string[] {
  const paths = new Set<string>();
  for (const skill of skills) {
    for (const path of skillRecordingPaths(skill, voices)) paths.add(path);
    for (const path of introducedWordRecordingPaths(skill, lexemes, voices)) paths.add(path);
  }
  return [...paths];
}

/** Every recording in `voices` audio.json lists: a whole voice. Null for an audio.json without its `phrases`. */
export function voiceRecordingPaths(audioIndex: Pick<AudioIndexArtifact, "phrases">, voices: readonly string[]): string[] | null {
  if (!audioIndex.phrases) return null;
  const wanted = new Set(voices);
  return [...new Set(audioIndex.phrases.filter((entry) => wanted.has(entry.voice) && entry.path).map((entry) => entry.path))];
}

/** The standalone theme lessons (lessons/...) themes.json points at; journey lessons are left out, they belong to their unit. */
export function themeLessonPaths(themes: { themes: { lessons: { path: string }[] }[] } | undefined): string[] {
  if (!themes) return [];
  return [...new Set(themes.themes.flatMap((theme) => theme.lessons.map((lesson) => lesson.path)).filter((path) => path.startsWith("lessons/")))];
}

/**
 * Whether a file of a course version (its path relative to the version root)
 * may be kept in that version's cache under a text choice that holds
 * `textUnits` (null: no unit-window choice, so everything read is kept).
 * Indexes, the manifest and every unit's own small JSON are always kept, so
 * the path can draw every unit's header offline; a unit's lessons only while
 * it is in the window; the theme lessons only with the whole course.
 */
export function keepsVersionFile(relativePath: string, textUnits: ReadonlySet<string> | null): boolean {
  if (textUnits === null) return true;
  if (relativePath.startsWith("lessons/")) return false;
  const match = /^units\/([^/]+)\/skills\//.exec(relativePath);
  return match ? textUnits.has(decodeURIComponent(match[1])) : true;
}
