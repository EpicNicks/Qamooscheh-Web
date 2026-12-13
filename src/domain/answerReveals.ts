// The extra answers a learner can reveal after a check (issue #167): the
// textbook (formal) answer and the informal one after any answer, and the
// closest accepted answer after a wrong one. Each is free — revealing earns
// nothing, costs nothing and is never sent to the server (API_SPEC.md §7,
// "Closest answer" and "Answer registers").
import { revealedAnswers, shownAnswerVariant, type VariantExercise } from "./answerVariants";
import { getLanguageInfo, hasNativeScript } from "./language";
import type { AnswerVariant } from "./answerFeedback";
import type { AudioMap, ExerciseArtifact } from "../types/content";

export type AnswerRevealKind = "closest" | "textbook" | "informal";

export interface AnswerReveal {
  kind: AnswerRevealKind;
  /** The button's visible label, and the revealed text's heading. */
  label: string;
  /** Its answer-variant index (answerVariantAudio's), or null when the artifact gave the text without one. */
  index: number | null;
  text: string;
}

type RevealExercise = VariantExercise & Pick<ExerciseArtifact, "textbookAnswer" | "textbookAnswerIndex" | "informalAnswer" | "informalAnswerIndex">;
type RegisterExercise = VariantExercise & Pick<ExerciseArtifact, "answerRegisters">;

export const REVEAL_LABEL: Record<AnswerRevealKind, string> = {
  closest: "Closest answer",
  textbook: "Textbook answer",
  informal: "Informal answer",
};

/**
 * The accepted answer nearest a wrong submission: the grader's when it named
 * one, otherwise the one the client picks itself — the same closest-first
 * choice the revealed answer list makes (answerVariants.ts), which is the
 * first accepted answer when nothing was submitted.
 */
export function closestAnswer(exercise: VariantExercise, submittedText: string | undefined, fromGrader: AnswerVariant | null | undefined): AnswerVariant {
  return fromGrader ?? shownAnswerVariant(exercise, submittedText);
}

/** The id of what a reveal opens, under a per-feedback `idBase`: the closest answer's list in the feedback box, or a textbook/informal panel. */
export function revealPanelId(idBase: string, kind: AnswerRevealKind): string {
  return `${idBase}-${kind}`;
}

/** The button's accessible name: what tapping it does now. */
export function revealActionLabel(kind: AnswerRevealKind, open: boolean): string {
  return `${open ? "Hide" : "Show"} the ${REVEAL_LABEL[kind].toLowerCase()}`;
}

/**
 * What the Closest answer reveal lists: the closest answer (closestAnswer
 * above) first, then every other accepted answer, which sit behind "Also
 * accepted" — answerVariants.ts's revealedAnswers, led by the grader's pick
 * when it made one.
 */
export function closestRevealList(exercise: VariantExercise, submittedText: string | undefined, graderClosest: AnswerVariant | null | undefined): string[] {
  const all = revealedAnswers(exercise, submittedText);
  if (!graderClosest?.text) return all;
  return [graderClosest.text, ...all.filter((answer) => answer !== graderClosest.text)];
}

/**
 * The reveal buttons for one answer's review, in display order: Closest
 * (a wrong answer only), then Textbook and Informal, each only when the
 * artifact names that answer — except (ledger register-label):
 * - an answer in the learner's own language (`inCourseLanguage` false, an
 *   English translation) gets neither: its register is no news to them;
 * - after a right answer, the one that is the answer they gave is left out,
 *   since it would only show what they typed. answerRegisterLabel names it.
 */
export function answerReveals(
  exercise: RevealExercise,
  correct: boolean,
  submittedText: string | undefined,
  graderClosest: AnswerVariant | null | undefined,
  inCourseLanguage = true,
): AnswerReveal[] {
  const reveals: AnswerReveal[] = [];
  if (!correct) {
    const closest = closestAnswer(exercise, submittedText, graderClosest);
    if (closest.text) reveals.push({ kind: "closest", label: REVEAL_LABEL.closest, ...closest });
  }
  if (!inCourseLanguage) return reveals;
  const given = correct ? shownAnswerVariant(exercise, submittedText) : null;
  const isGiven = (index: number | null | undefined, text: string) => !!given && (index != null ? index === given.index : text === given.text);
  if (exercise.textbookAnswer && !isGiven(exercise.textbookAnswerIndex, exercise.textbookAnswer)) {
    reveals.push({ kind: "textbook", label: REVEAL_LABEL.textbook, index: exercise.textbookAnswerIndex ?? null, text: exercise.textbookAnswer });
  }
  if (exercise.informalAnswer && !isGiven(exercise.informalAnswerIndex, exercise.informalAnswer)) {
    reveals.push({ kind: "informal", label: REVEAL_LABEL.informal, index: exercise.informalAnswerIndex ?? null, text: exercise.informalAnswer });
  }
  return reveals;
}

/** Whether the exercise's answers are in the course's language (Persian script for fa) rather than the learner's own: false for a translation into English. */
export function answersInCourseLanguage(exercise: Pick<ExerciseArtifact, "type" | "answer">, courseCode: string | null | undefined): boolean {
  const language = getLanguageInfo(courseCode)?.language;
  return !!language && hasNativeScript(language, exercise.answer.join(" "));
}

const REGISTER_LABEL: Record<string, string> = { formal: "Textbook", informal: "Informal", literal: "Literal" };

/**
 * The register of the answer the learner gave, as the label beside their XP
 * (ledger register-label): "Textbook", "Informal" or "Literal". Null after a
 * wrong answer, for an answer in the learner's own language, and when the
 * variant they gave is unclassified.
 */
export function answerRegisterLabel(exercise: RegisterExercise, correct: boolean, submittedText: string | undefined, inCourseLanguage = true): string | null {
  if (!correct || !inCourseLanguage) return null;
  const register = exercise.answerRegisters?.[shownAnswerVariant(exercise, submittedText).index];
  return (register && REGISTER_LABEL[register]) ?? null;
}

/**
 * The recording of exactly variant `index`, or null when it has none — unlike
 * answerVariants.ts's variantAudio, never another variant's, since a revealed
 * answer read out in different words would be wrong. Variant 0 is
 * `answerAudio` (answerVariantAudio is omitted when there is one variant).
 */
export function revealAudio(exercise: Pick<ExerciseArtifact, "answerAudio" | "answerVariantAudio">, index: number | null): AudioMap | null {
  if (index === null || index < 0) return null;
  const hasTakes = (audio: AudioMap | null | undefined): audio is AudioMap => !!audio && Object.values(audio).some((takes) => takes.length > 0);
  const entry = exercise.answerVariantAudio?.[index];
  if (hasTakes(entry)) return entry;
  return index === 0 && hasTakes(exercise.answerAudio) ? exercise.answerAudio : null;
}
