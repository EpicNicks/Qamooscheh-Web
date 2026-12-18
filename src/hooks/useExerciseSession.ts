// Everything a "run through a queue of exercises" screen needs that isn't the
// queue itself: the learner's render preferences, the course-wide hover-hint
// map, the skip gate and the answer-confirmation snapshot.
//
// Split out from the pages (LessonPage/StoryPage/PracticePage) rather than
// pulled inside components/lesson/ExerciseSessionScreen.tsx on purpose: these
// are queries, and the pages mount long before the first exercise renders
// (they spend that time on `loading`). Calling them here — at the top of the
// page, above its own loading/error branches, exactly where each page used to
// call them one by one — keeps prefs and lexemes being fetched in parallel
// with the session plan, so `autoplayAudio`/`keyboardMode`/the hint map are
// already resolved by the time the first exercise appears.
//
// The engine itself stays with the page: useLessonEngine and
// useSkillWalkthrough answer different questions (a planned, requeueing
// session vs. one named skill read straight through) and neither is
// substitutable for the other.
import { useMemo } from "react";
import { usePrefs } from "./usePrefs";
import { useAudioIndex, useLexemeIndex } from "./useCourseContent";
import { useShowRomanizationHints } from "./useShowRomanizationHints";
import { useShowVowelMarks } from "./useShowVowelMarks";
import { useShowNativeHints } from "./useShowNativeHints";
import { useShowSentenceRomanization } from "./useShowSentenceRomanization";
import { useShowTranslationHints } from "./useShowTranslationHints";
import { useShowFurigana } from "./useShowFurigana";
import { useSkipConfirmation, type SkipConfirmation } from "./useSkipConfirmation";
import { useAnswerConfirmation, type AnswerConfirmation } from "./useAnswerConfirmation";
import { buildLexemeHintMap, type TextDisplaySettings, type WordHint } from "../domain/romanization";
import { resolveScriptDisplay } from "../domain/annotation";
import { getLanguageInfo } from "../domain/language";
import type { KeyboardMode } from "../domain/enums";
import type { CourseRef } from "../types/api";

export interface ExerciseSession<TItem, TFeedback> {
  /** user_prefs.keyboard_mode — threaded to TypeInExercise's virtual keyboard. */
  keyboardMode: KeyboardMode | undefined;
  /** user_prefs.autoplay_audio — plays a prompt aloud the moment it's shown. */
  autoplayAudio: boolean | undefined;
  /** What the base text shows (native/both/romanized — domain/annotation.ts's resolveScriptDisplay) plus the learner's two local hint toggles, in the shape AnnotatedText reads. */
  textSettings: TextDisplaySettings;
  /** Course-wide word -> hint map, UNGATED — pass through gateLexemeHintMap with the exercise at hand before handing it to a component. */
  courseHintMap: ReadonlyMap<string, WordHint>;
  skip: SkipConfirmation;
  confirmation: AnswerConfirmation<TItem, TFeedback>;
}

/**
 * `TItem`/`TFeedback` are the engine's own instance and answer-result types —
 * this hook never inspects either, it only carries them through
 * useAnswerConfirmation so a page keeps its exact types on
 * `confirmation.answeredItem`/`confirmation.feedback`.
 */
export function useExerciseSession<TItem, TFeedback>(
  course: CourseRef | null | undefined,
  /** The Parsle this screen plays, for useSkipConfirmation. Left out where there is no single one. */
  quitSkillKey?: string | null,
): ExerciseSession<TItem, TFeedback> {
  const prefs = usePrefs();
  const lexemeIndex = useLexemeIndex(course);
  // Not read here: started now so the course's default voice is known by the
  // first prompt, rather than its recording switching voice mid-autoplay
  // (hooks/useRecordings.ts reads it from the cache).
  useAudioIndex(course);
  const romanizationHints = useShowRomanizationHints();
  const translationHints = useShowTranslationHints();
  const furigana = useShowFurigana();
  const vowelMarks = useShowVowelMarks();
  const nativeHints = useShowNativeHints();
  const sentenceRomanization = useShowSentenceRomanization();
  const courseHintMap = useMemo(() => buildLexemeHintMap(lexemeIndex.data), [lexemeIndex.data]);
  const skip = useSkipConfirmation(quitSkillKey);
  // Enter confirms the answer — unless the skip modal is up, which claims
  // Enter/Escape for itself.
  const confirmation = useAnswerConfirmation<TItem, TFeedback>(skip.isConfirming);

  const display = resolveScriptDisplay({
    scriptMode: prefs.data?.scriptMode,
    language: getLanguageInfo(course?.code)?.language,
    showFurigana: furigana.enabled,
  });

  return {
    keyboardMode: prefs.data?.keyboardMode,
    autoplayAudio: prefs.data?.autoplayAudio,
    textSettings: {
      display,
      translationEnabled: translationHints.enabled,
      romanizationEnabled: romanizationHints.enabled,
      nativeEnabled: nativeHints.enabled,
      vowelMarks: vowelMarks.enabled,
      sentenceRomanization: sentenceRomanization.enabled,
    },
    courseHintMap,
    skip,
    confirmation,
  };
}
