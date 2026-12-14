import type { AnswerVariant, SeparatorMarks } from "../../domain/answerFeedback";
// The screen a learner is actually looking at while working through a queue
// of exercises, in both of its states:
//
//   * asking — top row, the Report control, the exercise, the skip modal if
//     it's been requested;
//   * reviewing — the same top row, this answer's feedback, and the answered
//     exercise still on screen (disabled, its submit control replaced by
//     "Continue") until the learner confirms.
//
// LessonPage, StoryPage and PracticePage all render exactly this; what differs
// between them is which engine feeds it and what surrounds it (the
// nothing-due/complete screens each page keeps to itself), not the screen. The
// genuinely per-mode pieces inside it are props: an optional chapter title,
// the per-answer XP burst, what a retype is recorded as, and
// the first-lesson tutorial spotlight (lessons only).
import { useState, type ReactNode } from "react";
import { ExerciseRenderer } from "./ExerciseRenderer";
import { SessionProgressBar } from "./SessionProgressBar";
import { AnswerFeedback } from "./AnswerFeedback";
import { describeAnswerRegister } from "../../domain/answerRegister";
import { ReportIssue } from "./ReportIssue";
import { answerRegisterLabel, answerReveals, answersInCourseLanguage, closestRevealList } from "../../domain/answerReveals";
import { useRevealAudio } from "../../hooks/useRevealAudio";
import { needsRetype, retypeMatches } from "../../domain/retype";
import { useGrader } from "../../grader/useGrader";
import { SaveWordsRow } from "../vocabulary/SaveWordsRow";
import { SkipLessonModal } from "./SkipLessonModal";
import { CloseLessonButton } from "./CloseLessonButton";
import { LanguageSettingsButton } from "./languageSettings/LanguageSettingsButton";
import { gateLexemeHintMap } from "../../domain/romanization";
import { useAnswerAudio } from "../../hooks/useAnswerAudio";
import { useExerciseReportContext } from "../../hooks/useExerciseReportContext";
import { ExerciseVoiceScope } from "../../hooks/exerciseVoiceScope";
import { NewWordsScope } from "../../hooks/newWordsScope";
import { buildNewWords } from "../../domain/newWords";
import type { ExerciseSession } from "../../hooks/useExerciseSession";
import type { ExerciseType } from "../../domain/enums";
import type { ExerciseArtifact } from "../../types/content";
import styles from "./ExerciseSessionScreen.module.css";

/** The part of an engine's queue item this screen reads — satisfied by both useLessonEngine's LessonExerciseInstance and useSkillWalkthrough's WalkthroughExerciseInstance. */
export interface ExerciseSessionItem {
  key: string;
  exercise: ExerciseArtifact;
  renderType: ExerciseType;
  /** Where the exercise came from, when the engine knows — cited by the Report control (domain/exerciseReport.ts). */
  unitKey?: string | null;
  skillKey?: string;
  ordinal?: number;
  /** The words its Parsle introduces (SkillArtifact.newLexemes) — omitted where nothing is marked new (a Repack, saved-word practice — domain/newWords.ts). */
  newLexemes?: readonly string[];
}

/** The part of an engine's answer result this screen reads — everything else on it (verdict/attempt/requeued) is the page's business. */
export interface ExerciseSessionFeedback {
  correct: boolean;
  note: string | null;
  /** What was actually graded — shown on the revealed-answer feedback as "Your answer" so a learner can see exactly what the grader received. */
  submittedText: string;
  /** The grader's separator edits when a half-space or space was off but the answer was accepted — the review marks where (domain/typedAnswerMarks.ts). */
  separators?: SeparatorMarks | null;
  /** The grader's nearest accepted answer to a wrong one, for the "Closest answer" reveal (domain/answerReveals.ts). */
  closestAnswer?: AnswerVariant | null;
  /** Why the answer's XP is below the full award (domain/xpReason.ts), shown beside the XP. */
  xpNote?: string | null;
}

interface ExerciseSessionScreenProps<TItem extends ExerciseSessionItem, TFeedback extends ExerciseSessionFeedback> {
  session: ExerciseSession<TItem, TFeedback>;
  courseCode: string | null;
  progress: { completed: number; total: number };
  /**
   * The exercise to ask next, or null once the queue has run out. Null is not
   * the end of the story: the last answer's review still renders, from the
   * confirmation's own snapshot, and only after that does the page take over
   * with its completion screen.
   */
  current: TItem | null;
  onSubmit: (submittedText: string, opts?: { usedHint?: boolean; playsUsed?: number }) => void;
  /** Shown under the top row in both states — the chapter/lesson title Story and Practice have. A lesson is planned across skills and has no single title, so it passes none. */
  title?: string | null;
  /** Per-answer XP for the review screen's burst (the grader prices it: AnswerFeedback.xp). Omitted — by Practice — renders no burst at all. */
  feedbackXp?: (feedback: TFeedback) => number;
  /** Whether an answer here earns XP, for the listening ready screen's caption. Defaults to whether `feedbackXp` is given; a lesson's practice round passes false. */
  paysXp?: boolean;
  /**
   * Records a retype that matched, for the answer under review (sent as its
   * item's `retypeText`), and returns the XP to pop for it. Omitted — by a
   * run that's never submitted — a retype is practice only, with no burst.
   */
  onRetype?: (text: string) => number;
  /**
   * The first-lesson tutorial spotlight, rendered only while asking (never
   * over a review) and handed the DOM nodes it points at. A render prop rather
   * than a `showTutorial` flag because those nodes are this component's own
   * internals: only a caller that actually wants the overlay makes this
   * component capture them, and only then does the exercise pick up the extra
   * wrapper element the overlay needs to query inside.
   */
  overlay?: (targets: { item: TItem; topRowEl: HTMLElement | null; exerciseEl: HTMLElement | null }) => ReactNode;
  /** Lessons only — lets the learner re-open the first-lesson walkthrough from the lesson-settings cog. */
  onReplayTutorial?: () => void;
  /** Shown under the title in both states, for the item asked or under review — saved-words practice names the word each exercise practises. */
  focus?: (item: TItem) => ReactNode;
}

export function ExerciseSessionScreen<TItem extends ExerciseSessionItem, TFeedback extends ExerciseSessionFeedback>({
  session,
  courseCode,
  progress,
  current,
  onSubmit,
  title,
  feedbackXp,
  paysXp = feedbackXp !== undefined,
  onRetype,
  overlay,
  onReplayTutorial,
  focus,
}: ExerciseSessionScreenProps<TItem, TFeedback>) {
  const { skip, confirmation, textSettings, courseHintMap, keyboardMode, autoplayAudio } = session;
  const grader = useGrader();
  const [topRowEl, setTopRowEl] = useState<HTMLDivElement | null>(null);
  const [exerciseEl, setExerciseEl] = useState<HTMLDivElement | null>(null);
  // Says the correct answer when its review comes up (localAppPrefs.speakAnswers).
  const answerAudio = useAnswerAudio(
    confirmation.answeredItem?.exercise ?? null,
    courseCode,
    confirmation.submissionCount,
    confirmation.answeredItem?.renderType ?? null,
    confirmation.feedback?.correct ?? false,
    confirmation.feedback?.submittedText,
    confirmation.feedback?.closestAnswer,
  );
  const reportContext = useExerciseReportContext(confirmation.answeredItem, confirmation.feedback?.submittedText ?? null);
  const revealAudio = useRevealAudio(confirmation.answeredItem?.exercise ?? null);
  // The exercise still being asked has nothing submitted to cite.
  const askingReportContext = useExerciseReportContext(current, null);

  /** Whether this exercise has any native-script text worth hovering — see gateLexemeHintMap's own conditions. */
  const hintMapFor = (exercise: ExerciseArtifact) =>
    gateLexemeHintMap(courseHintMap, {
      settings: textSettings,
      exerciseScriptMode: exercise.scriptMode,
    });

  const topRow = (ref?: (el: HTMLDivElement | null) => void) => (
    <div ref={ref} className={styles.topRow}>
      <SessionProgressBar completed={progress.completed} total={progress.total} />
      <LanguageSettingsButton courseCode={courseCode} onReplayTutorial={onReplayTutorial} />
      <CloseLessonButton isConfirming={skip.isConfirming} onClick={skip.requestSkip} />
    </div>
  );

  const skipModal = skip.isConfirming && <SkipLessonModal onCancel={skip.cancelSkip} onConfirm={skip.confirmSkip} />;

  const { answeredItem, feedback } = confirmation;
  if (answeredItem && feedback) {
    const hintMap = hintMapFor(answeredItem.exercise);
    // An English answer says nothing about its register (ledger register-label).
    const inCourseLanguage = answersInCourseLanguage(answeredItem.exercise, courseCode);
    const answerIsTokenized = answeredItem.exercise.type === "word_bank" || answeredItem.exercise.type === "match";
    // A wrong typed answer can be retyped correctly once more (issue #44). It
    // never changes the answer's grade, only earns retype XP via onRetype.
    const retyping = needsRetype(answeredItem.renderType, feedback.correct);
    return (
      <NewWordsScope.Provider value={buildNewWords(answeredItem.newLexemes, courseHintMap)}>
        <div className={styles.wrap}>
          {topRow()}
          {title && <h1 className={styles.chapterTitle}>{title}</h1>}
          {focus?.(answeredItem)}
          {/* The answer's words, hovered, are heard in the question's voice too. */}
          <ExerciseVoiceScope.Provider value={answeredItem.exercise}>
            <AnswerFeedback
              key={confirmation.submissionCount}
              correct={feedback.correct}
              answerAudio={answerAudio}
              note={feedback.note}
              xp={feedbackXp?.(feedback)}
              xpNote={feedback.xpNote}
              answer={closestRevealList(answeredItem.exercise, feedback.submittedText, feedback.closestAnswer)}
              // A type-in or word-bank answer stays visible in the (red/green)
              // exercise below, so the feedback box shows only the correct answer.
              submittedText={answeredItem.renderType === "type_in" || answeredItem.renderType === "listen_type" || answeredItem.renderType === "word_bank" ? undefined : feedback.submittedText}
              hintMap={hintMap}
              textSettings={textSettings}
              answerRomanization={{
                text: answerIsTokenized ? answeredItem.exercise.answer.join(" ") : answeredItem.exercise.answer[0],
                romanization: answeredItem.exercise.answerRomanization,
              }}
              tags={answeredItem.exercise.tags}
              registerNote={feedback.correct ? describeAnswerRegister(answeredItem.exercise, feedback.submittedText, courseHintMap) : null}
              reportContext={reportContext}
              reveals={answerReveals(answeredItem.exercise, feedback.correct, feedback.submittedText, feedback.closestAnswer, inCourseLanguage)}
              registerLabel={answerRegisterLabel(answeredItem.exercise, feedback.correct, feedback.submittedText, inCourseLanguage)}
              revealAudio={revealAudio}
            />
          </ExerciseVoiceScope.Provider>
          <SaveWordsRow tags={answeredItem.exercise.tags} />
          <ExerciseRenderer
            key={answeredItem.key}
            exercise={answeredItem.exercise}
            renderType={answeredItem.renderType}
            onSubmit={() => {}}
            // A retype takes typing, so it stays enabled — but, as while asking,
            // not under the Skip modal.
            disabled={retyping ? skip.isConfirming : true}
            courseCode={courseCode}
            keyboardMode={keyboardMode}
            autoplayAudio={autoplayAudio}
            hintMap={hintMap}
            textSettings={textSettings}
            advance={{ label: "Continue", onAdvance: confirmation.confirm }}
            reviewedAnswer={{ text: feedback.submittedText, correct: feedback.correct, separators: feedback.separators }}
            retype={
              retyping
                ? { matches: (text) => retypeMatches(grader, courseCode, answeredItem.exercise, text), onMatched: (text) => onRetype?.(text) ?? 0 }
                : undefined
            }
          />
          {skipModal}
        </div>
      </NewWordsScope.Provider>
    );
  }

  if (!current) return null;

  const exercise = (
    <NewWordsScope.Provider value={buildNewWords(current.newLexemes, courseHintMap)}>
      <ExerciseRenderer
        key={current.key}
        exercise={current.exercise}
        renderType={current.renderType}
        onSubmit={onSubmit}
        // Suspends TypeInExercise's window-level keydown handling while the
        // Skip modal is open — it has its own document-level keydown
        // listener (Escape/Tab), and both firing for the same keystroke
        // would type into the hidden answer at the same time.
        disabled={skip.isConfirming}
        courseCode={courseCode}
        keyboardMode={keyboardMode}
        autoplayAudio={autoplayAudio}
        hintMap={hintMapFor(current.exercise)}
        textSettings={textSettings}
        listenReady={{ number: progress.completed + 1, paysXp }}
      />
    </NewWordsScope.Provider>
  );

  return (
    <div className={styles.wrap}>
      {topRow(overlay ? setTopRowEl : undefined)}
      {title && <h1 className={styles.chapterTitle}>{title}</h1>}
      {focus?.(current)}
      {/* Keyed apart from the exercise beside it, which is keyed by current.key: a
          shared key among siblings leaves this behind, one more after each answer. */}
      {askingReportContext && <ReportIssue key={`report:${current.key}`} context={askingReportContext} stage="unanswered" />}
      {overlay ? <div ref={setExerciseEl}>{exercise}</div> : exercise}
      {overlay?.({ item: current, topRowEl, exerciseEl })}
      {skipModal}
    </div>
  );
}
