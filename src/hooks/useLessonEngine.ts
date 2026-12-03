// The core "take a lesson" state machine (API_SPEC.md §2.2/§2.3/§2.5):
//   1. GET /v1/sessions/next -> which skill(s), which lexeme tags are due
//      for review vs. new.
//   2. Fetch that skill's exercises from the CDN — Api never returns
//      exercise content itself (§1). A lesson is served whole: the server
//      only counts a skill complete (and moves the cursor past it) when a
//      session covers EVERY exercise ordinal (§2.3 point 6), and the plan's
//      due/new tags are capped (SessionPlanner's maxNew), so filtering on
//      them left lessons that could never be finished. Only a multi-lesson
//      remix, which completes nothing on its own terms, still keeps just the
//      exercises whose tags intersect (reviewTags ∪ newTags).
//   3. Resolve each composite exercise's first-shown render mode from local
//      card state (domain/exerciseResolution.ts).
//   4. Run the queue: correct -> drop it; incorrect -> requeue deeper
//      (retryDepth), stop requeuing once maxRetries is hit (§2.5's
//      in-lesson retry queue).
//   5. On completion, POST /v1/sessions/submit with every attempt recorded;
//      merge the returned card states locally and refresh bootstrap/plan.
//      A network failure queues the session for a later flush instead of
//      losing it (lib/offlineQueue.ts).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useBootstrap } from "./useBootstrap";
import { useSkillArtifactsForRefs, useSkillArtifactsForLessonRefs, useThemeIndex, refKey } from "./useCourseContent";
import { getNextSession } from "../api/sessionPlan";
import { getSessionForLesson } from "../api/sessionForLesson";
import { submitSessions } from "../api/sessionSubmit";
import { applyStowCleared } from "../lib/stowageCache";
import { ApiError } from "../api/httpClient";
import { useAuth } from "../auth/useAuth";
import { loadCardStates, mergeCardStates } from "../lib/cardStateStore";
import { enqueueClaimed, releaseClaims, removeFromQueue } from "../lib/offlineQueue";
import { checkAnswer, type AnswerVariant, type AnswerVerdict, type SeparatorMarks } from "../domain/answerFeedback";
import { useGrader, useHoldGrader } from "../grader/useGrader";
import { useHoldContentCache } from "./useContentCache";
import { loadGate, pinFirst, versionMismatch } from "../domain/lessonPin";
import type { Grader } from "../grader/types";
import { resolveExerciseType } from "../domain/exerciseResolution";
import { LESSON_PASS_THRESHOLD, retryWeight } from "../domain/lessonScore";
import { clozeSourcesForTags } from "../domain/cloze";
import { composeRemix, type RemixContents } from "../domain/remixContents";
import { MAX_CREDITED_RETYPES, needsRetype } from "../domain/retype";
import type { RoughSpotsResponse, SessionPlanResponse, SkillRef, SubmittedItem, SubmittedSession, SubmittedSessionResponse } from "../types/api";
import type { ExerciseArtifact, SkillArtifact } from "../types/content";
import { isPlayable } from "../domain/recordings";
import { isKnownExerciseType, type ExerciseType, type SkillCategory } from "../domain/enums";
import { recordGradedCompletion } from "../lib/journeyTransition";

const RETRY_DEPTH = 3;
// attempt < MAX_RETRIES gates the requeue in submitAnswer below — 2 means a
// wrong answer is requeued exactly once (attempt 1 requeues, attempt 2 does
// not), i.e. the exercise is asked at most twice total.
const MAX_RETRIES = 2;
// Only applied to a multi-lesson remix (deepDiveLessonKeys.length > 1) — a
// due-tag union across several full lessons could otherwise run much longer
// than an ordinary session. A single-lesson dive (or the cursor path) is
// already naturally bounded by that one lesson's own size and stays uncapped.
// Applied after the learner's remix contents filter, never before it.
const REMIX_MAX_EXERCISES = 20;

export interface LessonExerciseInstance {
  key: string;
  /** Null for a theme lesson with no journey position (deep-dive mode only). */
  unitKey: string | null;
  skillKey: string;
  ordinal: number;
  exercise: ExerciseArtifact;
  renderType: ExerciseType;
  attempt: number;
  /** Its lesson's SkillArtifact.newLexemes. In a blended session, the source lesson's or none (domain/newWords.ts). */
  newLexemes?: readonly string[];
}

export type LessonStatus = "loading" | "choosing" | "empty" | "ready" | "submitting" | "done" | "rejected" | "error" | "unavailable" | "outdated" | "needsNewerApp" | "missingRecording";

/**
 * A submission the server answered 200 to but explicitly refused — one or
 * more sessions came back `outcome: "Rejected"` (a stale course version, a
 * skill the learner isn't provisioned for, …). A session simply missing from
 * the response isn't a rejection — see finishLesson, which requeues those
 * instead. The lesson is NOT complete when this is set, and
 * pages/LessonPage.tsx says so instead of showing the recap.
 */
export interface LessonRejection {
  /** The server's reason for the first rejected session, when it gave one. */
  reason: string | null;
  /** How many of the submitted sessions were rejected — `rejected < total` is a partial batch failure. */
  rejected: number;
  total: number;
}

/**
 * A recorded answer plus the skill the exercise actually came from. A session
 * plan's `skills` is a list, so a single lesson's items can span several
 * skills — finishLesson groups on this to submit one SubmittedSession per
 * skill instead of attributing everything to skills[0].
 */
interface RecordedItem {
  unitKey: string | null;
  skillKey: string;
  item: SubmittedItem;
}

export interface SubmitAnswerResult {
  correct: boolean;
  requeued: boolean;
  /** A short correction hint (e.g. "Close — a small typo.") when the answer was accepted imperfectly or rejected close — see domain/answerFeedback.ts. */
  note: string | null;
  /** The underlying verdict and 1-indexed attempt number. */
  verdict: AnswerVerdict;
  attempt: number;
  /** What the grader prices this answer at (hint included): the "+N XP" pop. Not what the server credits when a session rule applies, which the pages honor themselves. */
  xp: number;
  /** Why `xp` is below the full award (domain/xpReason.ts); null when there is nothing to say. */
  xpNote?: string | null;
  /** What was actually graded — surfaced on the revealed-answer feedback so a learner can see exactly what the grader received (e.g. a word-bank submission whose tile order wasn't what they intended). */
  submittedText: string;
  /** The grader's separator edits when a half-space or space was off but the answer was accepted — the review marks where (domain/typedAnswerMarks.ts). */
  separators?: SeparatorMarks | null;
  /** The grader's nearest accepted answer to a wrong one, for the "Closest answer" reveal (domain/answerReveals.ts). */
  closestAnswer?: AnswerVariant | null;
}

/**
 * @param selectedSkillKey Cursor mode only: which of the current position's
 * alternate skills (a fork's 1a/1b) to run — the one the learner tapped on
 * the path. Any one of them completes the position, so a session runs just
 * that one, whole; unset or unknown falls back to the plan's first.
 * @param deepDiveLessonKeys When set (non-empty), this is a deep-dive
 * session for one or more explicitly chosen lessons (each via GET
 * /v1/sessions/for-lesson/{lessonKey}) rather than the cursor-driven
 * "what's next" plan — the theme-browsing/"Deep Dive" counterpart
 * (API_SPEC.md §2.11). A single key is the ordinary "start this one lesson"
 * case; several is a blended "remix" session (LessonPage's
 * /lesson/deep-dive-remix route) — each lesson's plan is fetched
 * independently and merged client-side (skills/reviewTags/newTags/
 * prefetchTags unioned, courseVersion from whichever call succeeded first —
 * every call shares the same pinned version). A lesson that 404s is simply
 * dropped from the merge rather than failing the whole batch; only when
 * EVERY key fails does this surface as "unavailable"/"error", exactly
 * mirroring the single-key case's own 404 handling. Content is resolved via
 * the theme index's own path pointers instead of the unit-artifact
 * indirection the cursor path uses, since a standalone lesson has no unit
 * artifact. Submit is otherwise identical — no special-cased path: whatever
 * distinct (unitKey, skillKey) pairs actually got answered are what
 * finishLesson groups into one SubmittedSession each, regardless of how many
 * lessons that spans.
 * @param remixContents A multi-lesson remix only: which kinds of exercise it
 * holds (domain/remixContents.ts). Until it's set, a remix that has anything
 * to offer waits in status "choosing" instead of starting; a single lesson
 * ignores it.
 */
export function useLessonEngine(
  deepDiveLessonKeys?: string[],
  selectedSkillKey?: string | null,
  remixContents?: RemixContents | null,
  /** A hand-picked Repack (the builder) keeps every due exercise of its Parsles instead of the usual REMIX_MAX_EXERCISES cap. */
  uncapped = false,
  /**
   * A blended Deep Dive's source lesson's SkillArtifact.newLexemes: those are
   * the only words it marks new, wherever they come up in the blend. A
   * Repack has no source lesson and marks nothing. A single lesson ignores
   * this and marks its own.
   */
  sourceNewLexemes?: readonly string[],
  /**
   * Rough spots (API_SPEC.md §2.2a) ticked for this Repack: its exercises are
   * played alongside the chosen lessons' (or alone, with no lesson keys), and
   * make the session a remix even when only one lesson is chosen. Pass it
   * only once it has loaded, and not before the lesson keys are resolved.
   */
  roughSpots?: RoughSpotsResponse | null,
) {
  const rough = roughSpots ?? null;
  const maxExercises = uncapped ? Infinity : REMIX_MAX_EXERCISES;
  const { userId } = useAuth();
  const queryClient = useQueryClient();
  // The ARRAY'S PRESENCE selects the mode, not its length — an empty array
  // still means "deep-dive mode, keys not resolved yet" (LessonPage's remix
  // route computes its key list asynchronously, from the source lesson's own
  // themes + local FSRS state, and starts out with nothing to pass). Treating
  // an empty array as "not deep-diving" would make the engine fall back to
  // fetching the cursor-driven plan for that brief window instead of simply
  // waiting — see deepDivePlanIsLoading below for the loading-state half of
  // this.
  const isDeepDive = deepDiveLessonKeys != null;

  const bootstrap = useBootstrap();
  const liveGrader = useGrader();
  const liveCourse = bootstrap.data?.course ?? null;
  // What the lesson started with (domain/lessonPin.ts): the course (code and
  // version, which key the content queries) and the session plan, frozen when
  // the queue is seeded below, plus the grader. A deploy mid-lesson must not
  // swap any of them under an answer being checked, the content on screen or
  // the submit at the end; the next lesson picks up the new ones.
  const started = useRef<{ course: typeof liveCourse; plan: SessionPlanResponse } | null>(null);
  const course = started.current?.course ?? liveCourse;
  const pinnedGrader = useRef<Grader | null>(null);
  pinnedGrader.current = pinFirst(pinnedGrader.current, liveGrader);
  const grader = pinnedGrader.current;
  useHoldGrader(grader !== null);
  useHoldContentCache(course);
  const courseCode = course?.code ?? null;

  // Cursor-driven mode's own query — enabled only when NOT deep-diving.
  const cursorPlan = useQuery({
    queryKey: ["sessionPlan"],
    queryFn: getNextSession,
    enabled: bootstrap.isSuccess && !isDeepDive,
  });

  // Deep-dive mode's queries — one per lesson key, independently retryable
  // (a lesson outside the learner's pinned version 404s rather than being a
  // transient failure, so retrying it would just 404 again).
  const deepDiveQueries = useQueries({
    queries: (isDeepDive ? deepDiveLessonKeys! : []).map((key) => ({
      queryKey: ["sessionForLesson", key],
      queryFn: () => getSessionForLesson(key),
      enabled: bootstrap.isSuccess,
      retry: false,
    })),
  });
  const deepDiveSucceeded = deepDiveQueries
    .map((q) => q.data)
    .filter((d): d is SessionPlanResponse => d != null);
  // With Rough spots there can be no lesson plan at all (only Rough spots
  // ticked, or the chosen lessons all unavailable): the plan is then empty and
  // the rough exercises are the whole session.
  const roughOnlyPlan =
    isDeepDive &&
    rough != null &&
    deepDiveSucceeded.length === 0 &&
    !deepDiveQueries.some((q) => q.isLoading) &&
    deepDiveQueries.every((q) => q.isError);
  const deepDivePlanData: SessionPlanResponse | undefined =
    isDeepDive && deepDiveSucceeded.length > 0
      ? {
          courseVersion: deepDiveSucceeded[0].courseVersion,
          skills: deepDiveSucceeded.flatMap((p) => p.skills),
          reviewTags: [...new Set(deepDiveSucceeded.flatMap((p) => p.reviewTags))],
          newTags: [...new Set(deepDiveSucceeded.flatMap((p) => p.newTags))],
          prefetchTags: [...new Set(deepDiveSucceeded.flatMap((p) => p.prefetchTags))],
        }
      : roughOnlyPlan
        ? { courseVersion: rough!.courseVersion, skills: [], reviewTags: [], newTags: [], prefetchTags: [] }
        : undefined;
  // "Unavailable" only once every key has failed AND at least one of those
  // failures was a real 404 — otherwise a batch of transient network errors
  // would misreport as "this lesson doesn't exist" (falls through to the
  // generic "error" status instead, via deepDivePlanIsError below).
  const isLessonNotFound =
    isDeepDive &&
    deepDivePlanData == null &&
    deepDiveQueries.length > 0 &&
    deepDiveQueries.every((q) => q.isError) &&
    deepDiveQueries.some((q) => q.error instanceof ApiError && q.error.status === 404);
  // Empty key list counts as loading too (see isDeepDive's own comment) —
  // only once LessonPage has actually resolved a real (possibly single-
  // element, see its own fallback) key list do the individual queries below
  // get a chance to settle.
  const deepDivePlanIsLoading =
    isDeepDive &&
    deepDivePlanData == null &&
    (deepDiveLessonKeys!.length === 0 || deepDiveQueries.some((q) => q.isLoading));
  const deepDivePlanIsError =
    isDeepDive && deepDivePlanData == null && deepDiveQueries.length > 0 && deepDiveQueries.every((q) => q.isError);

  // Same shape as react-query's own return (only the fields this hook
  // actually reads below) — lets every existing `plan.data`/`plan.isLoading`/
  // `plan.isError` reference below stay unchanged regardless of which mode
  // is active.
  const livePlan = isDeepDive
    ? { data: deepDivePlanData, isLoading: deepDivePlanIsLoading, isError: deepDivePlanIsError }
    : cursorPlan;
  const plan = started.current
    ? { data: started.current.plan as SessionPlanResponse | undefined, isLoading: false, isError: false }
    : livePlan;

  // The learner's current cursor, reused as the practice-mode skill whenever
  // `plan.data.skills` comes back empty — which it does whenever nothing's
  // due (§2.2: the plan lists what's due, not "whatever skill you're on"), so
  // startPractice can't just drop the due-tag filter and reuse that list the
  // way it does when something IS due. Cursor-only concept — never applies
  // to a deep dive, which is always about one explicitly chosen lesson.
  const positionRef: SkillRef | null =
    !isDeepDive && bootstrap.data?.position
      ? { unitKey: bootstrap.data.position.unitKey, skillKey: bootstrap.data.position.skillKey }
      : null;

  const skillRefsToLoad = useMemo<SkillRef[]>(() => {
    const dueRefs = plan.data?.skills ?? [];
    return dueRefs.length > 0 || !positionRef ? dueRefs : [positionRef];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- positionRef is a fresh object each render; unitKey/skillKey are its only meaningful identity.
  }, [plan.data, positionRef?.unitKey, positionRef?.skillKey]);

  // Both content-resolution paths are called unconditionally (rules of
  // hooks) and the active one is picked by `isDeepDive` — cheap, since
  // useThemeIndex/useSkillArtifactsForRefs are no-ops when their inputs are
  // empty and both share react-query's cache with every other screen.
  const themeIndex = useThemeIndex(isDeepDive ? course : null);
  const cursorContent = useSkillArtifactsForRefs(isDeepDive ? null : course, isDeepDive ? [] : skillRefsToLoad);
  const deepDiveContent = useSkillArtifactsForLessonRefs(
    isDeepDive ? course : null,
    themeIndex.data,
    isDeepDive ? skillRefsToLoad : [],
  );
  // Rough spots point into journey lessons (unit + skill), which the cursor
  // path's unit-artifact lookup resolves; a themed lesson's own path isn't
  // needed for them.
  const roughRefs = useMemo<SkillRef[]>(() => {
    const byKey = new Map<string, SkillRef>();
    for (const word of rough?.words ?? []) {
      for (const { unitKey, skillKey } of word.exercises) byKey.set(refKey({ unitKey, skillKey }), { unitKey, skillKey });
    }
    return [...byKey.values()];
  }, [rough]);
  const roughContent = useSkillArtifactsForRefs(isDeepDive && rough ? course : null, roughRefs);
  const baseContent = isDeepDive
    ? {
        skills: deepDiveContent.skills,
        isLoading: deepDiveContent.isLoading || themeIndex.isLoading,
        isError: deepDiveContent.isError || themeIndex.isError,
      }
    : cursorContent;
  const skillArtifacts = useMemo<ReadonlyMap<string, SkillArtifact>>(
    () => (roughRefs.length === 0 ? baseContent.skills : new Map([...baseContent.skills, ...roughContent.skills])),
    [baseContent.skills, roughContent.skills, roughRefs.length],
  );
  const skillsLoading = baseContent.isLoading || roughContent.isLoading;
  const skillsError = baseContent.isError || roughContent.isError;

  const skillsReady =
    !!plan.data &&
    plan.data.skills.every((ref) => skillArtifacts.has(refKey(ref))) &&
    roughRefs.every((ref) => skillArtifacts.has(refKey(ref)));

  const dueTags = useMemo(() => new Set([...(plan.data?.reviewTags ?? []), ...(plan.data?.newTags ?? [])]), [plan.data]);

  /**
   * `dueTagsFilter: null` builds every exercise in these skills regardless of
   * FSRS due-ness — every session except a remix, since only a whole lesson
   * can complete its skill (see the header comment).
   */
  function buildInstances(
    skillRefs: readonly SkillRef[],
    dueTagsFilter: Set<string> | null,
    artifacts: ReadonlyMap<string, SkillArtifact> = skillArtifacts,
  ): LessonExerciseInstance[] {
    if (!userId) return [];
    const localCards = loadCardStates(userId);
    const instances: LessonExerciseInstance[] = [];

    for (const ref of skillRefs) {
      const artifact = artifacts.get(refKey(ref));
      if (!artifact) continue;
      artifact.exercises.forEach((exercise, ordinal) => {
        if (!isPlayable(exercise)) return;
        if (dueTagsFilter && !exercise.tags.some((tag) => dueTagsFilter.has(tag))) return;
        // An exercise with no tags at all has no card to resolve its render
        // mode against — without the guard, `tags[0]` is `undefined` and the
        // lookup becomes `localCards["undefined"]`, which quietly matches a
        // real stored card if one ever happened to be keyed that way. `null`
        // is the honest answer: treat it as never-seen.
        const primaryTag = exercise.tags[0];
        const primaryCardState = (primaryTag ? localCards[primaryTag] : null) ?? null;
        instances.push({
          key: `${refKey(ref)}/${ordinal}`,
          unitKey: ref.unitKey,
          skillKey: ref.skillKey,
          ordinal,
          exercise,
          renderType: resolveExerciseType(exercise, primaryCardState),
          attempt: 0,
          newLexemes: isRemix ? sourceNewLexemes : artifact.newLexemes,
        });
      });
    }
    return instances;
  }

  const isRemix = !!deepDiveLessonKeys && (deepDiveLessonKeys.length > 1 || rough != null);

  /** The skills this session actually runs — see selectedSkillKey. A deep dive already names exactly the lesson(s) it wants. */
  function lessonSkills(skills: readonly SkillRef[]): SkillRef[] {
    if (isDeepDive || skills.length <= 1) return [...skills];
    return [skills.find((ref) => ref.skillKey === selectedSkillKey) ?? skills[0]];
  }

  /**
   * The Rough spots' exercises, worst word first: exactly the ones the server
   * pointed at, not their whole lessons. One that can't be played here (no
   * recording, a type this build doesn't know) is left out.
   */
  function buildRoughInstances(): LessonExerciseInstance[] {
    if (!userId || !rough) return [];
    const localCards = loadCardStates(userId);
    const instances: LessonExerciseInstance[] = [];
    const seen = new Set<string>();
    for (const word of rough.words) {
      for (const { unitKey, skillKey, ordinal } of word.exercises) {
        const ref = { unitKey, skillKey };
        const key = `${refKey(ref)}/${ordinal}`;
        const exercise = skillArtifacts.get(refKey(ref))?.exercises[ordinal];
        if (seen.has(key) || !exercise || !isKnownExerciseType(exercise.type) || !isPlayable(exercise)) continue;
        seen.add(key);
        const primaryTag = exercise.tags[0];
        instances.push({
          key,
          unitKey,
          skillKey,
          ordinal,
          exercise,
          renderType: resolveExerciseType(exercise, (primaryTag ? localCards[primaryTag] : null) ?? null),
          attempt: 0,
          newLexemes: sourceNewLexemes,
        });
      }
    }
    return instances;
  }

  /** The chosen lessons' due exercises, before any contents filter. */
  const remixTopicBuilt = useMemo<LessonExerciseInstance[]>(() => {
    if (!isRemix || !skillsReady || !plan.data || !userId) return [];
    return buildInstances(plan.data.skills, dueTags);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skillsReady, plan.data, userId, dueTags, isRemix]);
  const remixRoughBuilt = useMemo<LessonExerciseInstance[]>(() => {
    if (!isRemix || !skillsReady || !userId) return [];
    return buildRoughInstances();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skillsReady, userId, isRemix, rough]);

  /** A remix's exercises before any contents filter — what the learner chooses from. */
  const remixBuilt = useMemo<LessonExerciseInstance[]>(() => {
    if (remixRoughBuilt.length === 0) return remixTopicBuilt;
    const roughKeys = new Set(remixRoughBuilt.map((instance) => instance.key));
    return [...remixRoughBuilt, ...remixTopicBuilt.filter((instance) => !roughKeys.has(instance.key))];
  }, [remixRoughBuilt, remixTopicBuilt]);

  const initialQueue = useMemo<LessonExerciseInstance[]>(() => {
    if (!skillsReady || !plan.data || !userId) return [];
    if (!isRemix) return buildInstances(lessonSkills(plan.data.skills), null);
    return composeRemix(remixRoughBuilt, remixTopicBuilt, remixContents ?? "all", maxExercises);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skillsReady, plan.data, userId, isRemix, selectedSkillKey, remixRoughBuilt, remixTopicBuilt, remixContents]);

  // Nothing due at all goes straight to the "empty" screen as before — there
  // is nothing to choose between.
  const awaitingRemixContents = isRemix && remixContents == null && remixBuilt.length > 0;

  /** How many exercises a remix would hold with `contents` — 0 means that choice leaves nothing. */
  function remixCount(contents: RemixContents): number {
    return composeRemix(remixRoughBuilt, remixTopicBuilt, contents, maxExercises).length;
  }

  /**
   * The words a fill-in-the-blank Repack (issue #105) can cut cards from: the
   * remix's due words, those due for review first, each with the remix's
   * exercises that use it. Which of them yield a usable blank is the page's
   * call (buildClozeDeck).
   */
  const remixClozeSources = useMemo(
    () =>
      isRemix
        ? clozeSourcesForTags(
            [...(rough?.words.map((word) => word.tag) ?? []), ...(plan.data?.reviewTags ?? []), ...(plan.data?.newTags ?? [])],
            remixBuilt.map((instance) => instance.exercise),
          )
        : [],
    [isRemix, plan.data, remixBuilt, rough],
  );

  const [queue, setQueue] = useState<LessonExerciseInstance[] | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  const [items, setItems] = useState<RecordedItem[]>([]);
  const [status, setStatus] = useState<LessonStatus>("loading");
  const [result, setResult] = useState<SubmittedSessionResponse | null>(null);
  const [rejection, setRejection] = useState<LessonRejection | null>(null);
  // First-attempt correctness only — a later successful retry doesn't add to
  // this, so the end-of-lesson fraction reflects "got it right the first
  // time" rather than "eventually got it", independent of the requeue depth.
  const [firstTryCorrect, setFirstTryCorrect] = useState(0);
  // Every exercise's credit toward the pass mark (domain/lessonScore.ts): a
  // forgiven typo is half a point, and a right retry half what it would have
  // been first time.
  const [points, setPoints] = useState(0);
  // True for a session started via startPractice() rather than seeded from
  // the real due queue — finishLesson skips POST /v1/sessions/submit
  // entirely for these, so redoing a lesson never earns FSRS credit twice
  // (or grades a review that was never actually due) but is never blocked
  // either.
  const [isPracticeMode, setIsPracticeMode] = useState(false);
  // Whether the finished run completed its lesson — every exercise answered
  // and the pass mark met (API_SPEC.md §2.3 point 6). The server's verdict
  // when it gives one, otherwise the same rule derived locally (an offline
  // queue, a replay). Null until a graded, non-remix run finishes (practice
  // rounds and remixes complete nothing).
  const [lessonCompleted, setLessonCompleted] = useState<boolean | null>(null);
  // The XP the server credited the submitted session(s) (API_SPEC.md §2.3
  // point 8), summed — null until a response carries it.
  const [sessionXp, setSessionXp] = useState<number | null>(null);
  // The answer under review, which a retype (domain/retype.ts) is recorded
  // against, and how many times each exercise (by instance key) was retyped
  // this run: the server credits two retypes per exercise
  // (MAX_CREDITED_RETYPES), so a later one is practice.
  // A round's identity, fixed the first time it finishes: submission ids per
  // skill plus occurredAt, reused if the same round is sent again so a retry
  // after a lost response is a replay, not a second submission. Reset when a
  // new round starts (restart).
  const roundIdentity = useRef<{ occurredAt: string; ids: Map<string, string> } | null>(null);
  const lastAnswer = useRef<{ instance: LessonExerciseInstance; attempt: number } | null>(null);
  const retypeCounts = useRef(new Map<string, number>());
  // The last answer's score while its submit waits for the review to close —
  // a wrong typed last answer may still be retyped, and that goes in the submit.
  const pendingFinish = useRef<number | null>(null);
  // Snapshot of plan.data.skills taken once, when the queue is first built —
  // retained even after the queue empties (unlike plan.data itself, which a
  // background refetch could change). LessonPage's deep-dive recap needs this
  // after status is "done" to resolve "Deep Dive" themes and to know
  // whether the lesson it just finished had a journey position at all.
  const [sessionSkillRefs, setSessionSkillRefs] = useState<SkillRef[]>([]);
  const [sessionSkillCategory, setSessionSkillCategory] = useState<SkillCategory | null>(null);
  // The artifacts of sessionSkillRefs, snapshotted alongside them — after a
  // pass the plan/position refetch moves on to the next lesson, so
  // skillArtifacts stops holding the one just finished and retake()/replay()
  // would otherwise build nothing.
  const [sessionArtifacts, setSessionArtifacts] = useState<ReadonlyMap<string, SkillArtifact>>(new Map());
  const shownAt = useRef<number>(performance.now());

  // The learner's cursor position captured once, the first time bootstrap
  // resolves — `undefined` means "not captured yet" (distinct from `null`,
  // "no cursor at all"). Compared against the post-submit position below to
  // detect a deep dive's fast-forward (API_SPEC.md §2.11), without needing
  // any new signal from the server.
  const startingPositionRef = useRef<{ unitKey: string; skillKey: string } | null | undefined>(undefined);
  if (startingPositionRef.current === undefined && bootstrap.isSuccess) {
    startingPositionRef.current = bootstrap.data?.position ?? null;
  }

  /**
   * Records which lessons a queue actually plays, and their artifacts. Derived
   * from the built (and possibly REMIX_MAX_EXERCISES-truncated) queue, not
   * plan.data.skills directly — a remix's merged plan can list a lesson whose
   * exercises got truncated away entirely, and that lesson was never actually
   * played.
   */
  function snapshotSession(instances: readonly LessonExerciseInstance[], artifacts: ReadonlyMap<string, SkillArtifact>) {
    const playedRefs: SkillRef[] = [];
    const seenKeys = new Set<string>();
    for (const instance of instances) {
      const key = refKey(instance);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      playedRefs.push({ unitKey: instance.unitKey, skillKey: instance.skillKey });
    }
    setSessionSkillRefs(playedRefs);
    setSessionArtifacts(
      new Map(
        playedRefs.flatMap((ref) => {
          const artifact = artifacts.get(refKey(ref));
          return artifact ? [[refKey(ref), artifact] as const] : [];
        }),
      ),
    );
    const primaryRef = playedRefs[0];
    setSessionSkillCategory(primaryRef ? (artifacts.get(refKey(primaryRef))?.category ?? null) : null);
  }

  // Seed local state once content resolves — a ref-guarded effect would be
  // the "proper" way, but a plain lazy check keeps this hook dependency-free
  // of useEffect entirely, which matters here because re-seeding on every
  // background refetch of `plan`/`skillArtifacts` would blow away in-progress
  // answers.
  const outdated =
    started.current == null &&
    (versionMismatch(plan.data?.courseVersion, liveCourse?.version) || versionMismatch(rough?.courseVersion, liveCourse?.version));
  // The stale side is usually the cached bootstrap; re-reading it once may
  // settle the mismatch without the learner doing anything.
  const refetchBootstrap = bootstrap.refetch;
  useEffect(() => {
    if (outdated) void refetchBootstrap();
  }, [outdated, refetchBootstrap]);
  // A lesson with an exercise this build can't render is declined whole, before it
  // starts: a submitted lesson needs an answer for every exercise, so skipping one
  // would break the submit.
  const needsNewerApp =
    started.current == null &&
    skillsReady &&
    !!plan.data &&
    lessonSkills(plan.data.skills).some((ref) => skillArtifacts.get(refKey(ref))?.exercises.some((exercise) => !isKnownExerciseType(exercise.type)));
  // Likewise a lesson with a listening exercise that has no recording: its text is
  // never shown in place of the audio. A repack only drops such an exercise.
  const missingRecording =
    !isRemix &&
    started.current == null &&
    skillsReady &&
    !!plan.data &&
    lessonSkills(plan.data.skills).some((ref) => skillArtifacts.get(refKey(ref))?.exercises.some((exercise) => !isPlayable(exercise)));
  if (queue === null && skillsReady && plan.data && !awaitingRemixContents && !outdated && !needsNewerApp && !missingRecording) {
    started.current = { course: liveCourse, plan: plan.data };
    setQueue(initialQueue);
    setTotalCount(initialQueue.length);
    snapshotSession(initialQueue, skillArtifacts);
    shownAt.current = performance.now();
  }

  const current = queue && queue.length > 0 ? queue[0] : null;
  // The glossary page the current exercise's lesson points at, if any (SkillArtifact.glossaryRef).
  const currentGlossaryRef = current
    ? ((sessionArtifacts.get(refKey(current)) ?? skillArtifacts.get(refKey(current)))?.glossaryRef ?? null)
    : null;

  /**
   * Restarts the latency clock. The page owning the answer-confirmation
   * screen calls this the moment the next exercise actually becomes visible,
   * so `latencyMs` measures answering time only — not the time the learner
   * spent reading the previous exercise's feedback. Stable identity so it can
   * sit in an effect's dependency list.
   */
  const markShown = useCallback(() => {
    shownAt.current = performance.now();
  }, []);

  /**
   * Redo this lesson even though nothing's due for it — every exercise, no
   * due-tag filter, no FSRS credit on completion (see finishLesson). Wired to
   * the "Nothing due right now" screen's "Practice anyway" button so a
   * learner is never simply locked out.
   *
   * Falls back to the current cursor (`positionRef`) when `plan.data.skills`
   * is empty — the normal shape of "nothing's due" — since that's exactly
   * the case this button exists for; reusing an empty list here would build
   * zero instances and silently do nothing.
   */
  function startPractice() {
    if (!plan.data) return;
    const refs = plan.data.skills.length > 0 ? lessonSkills(plan.data.skills) : positionRef ? [positionRef] : [];
    if (refs.length === 0) return;
    const built = buildInstances(refs, null);
    const instances = isRemix ? composeRemix(remixRoughBuilt, built, remixContents ?? "all", maxExercises) : built;
    if (instances.length === 0) return;
    // The nothing-due screen seeded an empty session, so this round is what
    // replay() and the recap's Next lesson have to go on.
    snapshotSession(instances, skillArtifacts);
    restart(instances, true);
  }

  /**
   * Take the same lesson again as a real, graded attempt — offered when a
   * run ended without completing it (`lessonCompleted === false`), since
   * that learner still has to finish it to move on, and a practice round
   * (no submission) never could.
   */
  function retake() {
    if (sessionSkillRefs.length === 0) return;
    restart(buildInstances(sessionSkillRefs, null, sessionArtifacts), false);
  }

  /**
   * Go through the lesson just finished again as a practice round — the same
   * skills retake() rebuilds, but with no submission (see finishLesson), so a
   * lesson already passed never earns review credit twice. Wired to the
   * passed-lesson screen's "Replay this lesson".
   */
  function replay() {
    if (sessionSkillRefs.length === 0) return;
    const built = buildInstances(sessionSkillRefs, null, sessionArtifacts);
    restart(isRemix ? composeRemix(remixRoughBuilt, built, remixContents ?? "all", maxExercises) : built, true);
  }

  function restart(instances: LessonExerciseInstance[], practice: boolean) {
    if (instances.length === 0) return;
    setIsPracticeMode(practice);
    setLessonCompleted(null);
    setSessionXp(null);
    lastAnswer.current = null;
    roundIdentity.current = null;
    retypeCounts.current = new Map();
    pendingFinish.current = null;
    setItems([]);
    setFirstTryCorrect(0);
    setPoints(0);
    setResult(null);
    setRejection(null);
    setStatus("ready");
    setQueue(instances);
    setTotalCount(instances.length);
    shownAt.current = performance.now();
  }

  /**
   * Synchronous on purpose: the page records this result for review in the
   * same handler, so the queue advancing and the review appearing land in one
   * render. Awaiting anything here would let React render the NEXT exercise
   * for a frame first, mounting it and starting its prompt's autoplay. The
   * end-of-lesson submit runs on its own (finishLesson owns its errors).
   */
  function submitAnswer(submittedText: string, opts?: { usedHint?: boolean; playsUsed?: number }): SubmitAnswerResult {
    if (!current || !queue) return { correct: false, requeued: false, note: null, verdict: "incorrect", attempt: 1, xp: 0, submittedText };

    const attempt = current.attempt + 1;
    // A listening test prices an answer at the later of the attempt and the plays used (API_SPEC.md §2.3 point 8).
    const playsUsed = current.renderType === "listen_type" ? Math.min(3, Math.max(1, opts?.playsUsed ?? 1)) : undefined;
    const feedback = checkAnswer(grader, courseCode, current.exercise, submittedText, { attempt: Math.max(attempt, playsUsed ?? 1), usedHint: opts?.usedHint });
    const correct = feedback.verdict !== "incorrect";
    const latencyMs = Math.round(performance.now() - shownAt.current);

    // Computed here rather than read back from state, which won't have
    // updated yet if this is the answer that finishes the lesson.
    const newPoints = points + retryWeight(feedback.verdict, attempt);
    setPoints(newPoints);
    if (current.attempt === 0 && correct) setFirstTryCorrect((n) => n + 1);

    const newItems = current.exercise.tags.map(
      (lexemeTag): RecordedItem => ({
        unitKey: current.unitKey,
        skillKey: current.skillKey,
        item: {
          exerciseOrdinal: current.ordinal,
          lexemeTag,
          exerciseType: current.renderType,
          scriptMode: current.exercise.scriptMode,
          submittedText,
          usedHint: opts?.usedHint ?? false,
          latencyMs,
          attempt,
          ...(playsUsed !== undefined && { playsUsed }),
        },
      }),
    );
    setItems((prev) => [...prev, ...newItems]);
    lastAnswer.current = { instance: current, attempt };

    const rest = queue.slice(1);
    let requeued = false;

    if (!correct && attempt < MAX_RETRIES) {
      const insertAt = Math.min(RETRY_DEPTH, rest.length);
      const requeuedInstance: LessonExerciseInstance = { ...current, attempt };
      rest.splice(insertAt, 0, requeuedInstance);
      requeued = true;
    }

    setQueue(rest);
    // NOT the place to restart the latency clock: the answered exercise stays
    // on screen behind its feedback until the learner hits Continue, so
    // resetting here would bill the next exercise for the feedback-reading
    // time too. The page calls markShown() when the next one is really shown.

    if (rest.length === 0) {
      const score = totalCount === 0 ? 0 : newPoints / totalCount;
      if (needsRetype(current.renderType, correct)) {
        // Submitted by settleAnswer once the review closes.
        pendingFinish.current = score;
        setStatus("submitting");
      } else {
        void finishLesson([...items, ...newItems], score);
      }
    }

    return { correct, requeued, note: feedback.note, verdict: feedback.verdict, attempt, xp: feedback.xp, xpNote: feedback.xpNote, submittedText, separators: feedback.separators, closestAnswer: feedback.closest };
  }

  /**
   * Records a retype that matched (domain/retype.ts) on the answer under
   * review, as its items' `retypeText`. Returns the XP the grader prices it at
   * (`usedHint`: the wrong attempt's), or null when it doesn't count: the
   * exercise was already retyped twice this run (the server credits no more)
   * or nothing is under review.
   */
  function recordRetype(retypeText: string, usedHint: boolean): number | null {
    const answer = lastAnswer.current;
    if (!answer) return null;
    const retypeNumber = (retypeCounts.current.get(answer.instance.key) ?? 0) + 1;
    if (retypeNumber > MAX_CREDITED_RETYPES) return null;
    retypeCounts.current.set(answer.instance.key, retypeNumber);
    const { instance, attempt } = answer;
    setItems((prev) =>
      prev.map((recorded) =>
        recorded.unitKey === instance.unitKey &&
        recorded.skillKey === instance.skillKey &&
        recorded.item.exerciseOrdinal === instance.ordinal &&
        recorded.item.attempt === attempt
          ? { ...recorded, item: { ...recorded.item, retypeText } }
          : recorded,
      ),
    );
    return checkAnswer(grader, courseCode, instance.exercise, retypeText, { attempt, usedHint, retype: true, retypeNumber }).xp;
  }

  /** Called once the review of an answer closes: submits the lesson if its last answer was waiting on a retype. */
  function settleAnswer(options?: { keepalive?: boolean }) {
    const score = pendingFinish.current;
    if (score === null) return;
    pendingFinish.current = null;
    void finishLesson(items, score, options?.keepalive);
  }

  // A waiting submit must not be lost when the review is left some other way
  // than Continue: leaving the page (Close, a nav link) submits it as it
  // unmounts, closing the tab submits it with keepalive as the page hides.
  const settleRef = useRef(settleAnswer);
  useEffect(() => {
    settleRef.current = settleAnswer;
  });
  useEffect(() => {
    const settle = settleRef;
    const onPageHide = () => settle.current({ keepalive: true });
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      settle.current();
    };
  }, []);

  async function finishLesson(finalItems: RecordedItem[], score: number, keepalive = false) {
    if (!plan.data || !course || !courseCode) return;
    setStatus("submitting");

    if (isPracticeMode) {
      // Local-only recap — no POST /v1/sessions/submit, no card-state merge,
      // no bootstrap/plan refresh: nothing due changed, so nothing to credit.
      setStatus("done");
      return;
    }

    // One session per skill the items actually came from — a plan may list
    // several skills (§2.2), and grading an item under a skill it doesn't
    // belong to would corrupt that skill's FSRS state.
    // The version the exercises on screen were loaded under, not whatever a
    // later plan refetch names.
    const courseVersion = course?.version ?? plan.data.courseVersion;
    const identity = (roundIdentity.current ??= { occurredAt: new Date().toISOString(), ids: new Map() });
    const occurredAt = identity.occurredAt;
    const bySkill = new Map<string, SubmittedSession>();
    for (const recorded of finalItems) {
      const key = `${recorded.unitKey ?? "_"}/${recorded.skillKey}`;
      let session = bySkill.get(key);
      if (!session) {
        let submissionId = identity.ids.get(key);
        if (!submissionId) {
          submissionId = crypto.randomUUID();
          identity.ids.set(key, submissionId);
        }
        session = {
          submissionId,
          unitKey: recorded.unitKey,
          skillKey: recorded.skillKey,
          courseCode,
          courseVersion,
          occurredAt,
          completed: true,
          items: [],
        };
        bySkill.set(key, session);
      }
      session.items.push(recorded.item);
    }

    const sessions = [...bySkill.values()];
    if (!isRemix) {
      const covered = sessions.some((session) => {
        const exerciseCount = (sessionArtifacts.get(refKey(session)) ?? skillArtifacts.get(refKey(session)))?.exercises.length ?? 0;
        return exerciseCount > 0 && new Set(session.items.map((item) => item.exerciseOrdinal)).size >= exerciseCount;
      });
      setLessonCompleted(covered && score >= LESSON_PASS_THRESHOLD);
    }
    if (sessions.length === 0) {
      setStatus("done");
      return;
    }

    // Write-ahead: saved (claimed by this page) before the request, so a reload
    // or tab close mid-submit leaves it for the flush instead of losing it.
    if (userId) {
      for (const session of sessions) enqueueClaimed(userId, session);
    }

    try {
      const response = await submitSessions(sessions, { keepalive, asUserId: userId ?? undefined });
      // Cards come back per session; every one of them needs merging. `result`
      // only drives the recap's "Already recorded." line, so the first
      // response stands in for the batch.
      setResult(response.sessions[0] ?? null);
      const credited = response.sessions.map((s) => s.xp).filter((xp): xp is number => xp != null);
      setSessionXp(credited.length > 0 ? credited.reduce((sum, xp) => sum + xp, 0) : null);
      // The server's verdict outranks the local one whenever it gave one —
      // only a freshly processed session carries it (a replay reports null).
      const verdicts = response.sessions.map((s) => s.lessonCompleted).filter((v): v is boolean => v != null);
      if (!isRemix && verdicts.length > 0) setLessonCompleted(verdicts.some((v) => v));
      if (userId) {
        for (const sessionResult of response.sessions) {
          // A rejected session was never graded, so it has no card state worth
          // merging (and trusting one would write FSRS state the server didn't
          // actually record).
          if (sessionResult.outcome !== "Rejected") mergeCardStates(userId, sessionResult.cards);
        }
      }
      // A pass that cleared a stowed lesson: drop it from the Stowage now, ahead of the refetch below.
      applyStowCleared(queryClient, response.sessions);
      // A graded pass (not a Repack) the server counted: the Journey animates its progress once on return.
      if (!isRemix) {
        const passed = new Set(response.sessions.filter((s) => s.lessonCompleted === true).map((s) => s.submissionId));
        recordGradedCompletion(sessions.filter((s) => passed.has(s.submissionId)).map((s) => s.skillKey));
      }
      queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      queryClient.invalidateQueries({ queryKey: ["sessionPlan"] });
      // A session moves the reviews and lapses rough spots are counted from.
      queryClient.invalidateQueries({ queryKey: ["roughSpots"] });
      // Whichever lesson(s) this session covered may now be complete, in the
      // journey or standalone — theme-browsing's grey-out relies on this
      // being fresh.
      queryClient.invalidateQueries({ queryKey: ["lessonsCompleted"] });
      // A processed session lands today in daily_activity, which is what the
      // header streak is folded from, and the header XP summed from.
      queryClient.invalidateQueries({ queryKey: ["streak"] });
      queryClient.invalidateQueries({ queryKey: ["activity"] });

      // 200 does NOT mean "every session landed": §2.3 answers per session,
      // and one can come back Rejected (stale course version, not
      // provisioned, …) while the request itself succeeded.
      const answered = new Set(response.sessions.map((s) => s.submissionId));
      const rejected = response.sessions.filter((s) => s.outcome === "Rejected");
      // Missing from the response isn't the server refusing it — it's the
      // server simply not answering for it (a partial batch failure). That's
      // a delivery problem, not a rejection: requeue it exactly like a
      // network failure would, instead of discarding it as unrecoverable.
      const missing = sessions.filter((s) => !answered.has(s.submissionId));
      if (userId) {
        // Answered (including Rejected, which the end screen reports itself)
        // is settled; the unanswered stay queued with their claim released.
        removeFromQueue(userId, [...answered]);
        if (missing.length > 0) releaseClaims(userId, missing.map((s) => s.submissionId));
      }

      if (rejected.length > 0) {
        setRejection({
          reason: rejected.find((s) => s.rejectionReason)?.rejectionReason ?? null,
          rejected: rejected.length,
          total: sessions.length,
        });
        setStatus("rejected");
        return;
      }

      // Anything missing is queued locally and will sync on the next flush —
      // same as a network failure, so it's fair to call the lesson done.
      setStatus("done");
    } catch {
      if (userId) releaseClaims(userId, sessions.map((s) => s.submissionId));
      setStatus("done"); // queued locally; will sync on next successful flush
    }
  }

  const gate = loadGate(
    started.current != null,
    bootstrap.isLoading || plan.isLoading || skillsLoading,
    bootstrap.isError || plan.isError || skillsError,
  );
  const derivedStatus: LessonStatus =
    status === "submitting" || status === "done" || status === "rejected"
      ? status
      : isLessonNotFound
        ? "unavailable"
        : outdated
          ? "outdated"
          : needsNewerApp
            ? "needsNewerApp"
            : missingRecording
            ? "missingRecording"
            : gate === "loading"
          ? "loading"
          : gate === "error"
            ? "error"
            : awaitingRemixContents && queue === null
              ? "choosing"
              : queue !== null && queue.length === 0 && totalCount === 0
                ? "empty"
                : "ready";

  // Only meaningful once the deep dive is done and AT LEAST ONE session skill
  // had a journey position — a standalone lesson can never move the cursor,
  // but a remix spanning several lessons only needs one of them to (checking
  // sessionSkillRefs[0] alone would miss it whenever the journeyed lesson
  // wasn't the first one merged in). See startingPositionRef's own comment
  // for what this compares.
  const journeyAdvanced =
    isDeepDive &&
    derivedStatus === "done" &&
    sessionSkillRefs.some((ref) => ref.unitKey != null) &&
    startingPositionRef.current !== undefined &&
    bootstrap.data?.position != null &&
    (startingPositionRef.current === null ||
      startingPositionRef.current.unitKey !== bootstrap.data.position.unitKey ||
      startingPositionRef.current.skillKey !== bootstrap.data.position.skillKey);

  return {
    status: derivedStatus,
    course,
    courseCode,
    current,
    currentGlossaryRef,
    progress: { completed: totalCount - (queue?.length ?? totalCount), total: totalCount },
    /** `correct` counts first attempts accepted at all; `score` (0..1) is the weighted one, retries included, the pass mark is measured on (domain/lessonScore.ts). */
    score: { correct: firstTryCorrect, total: totalCount, score: totalCount === 0 ? 0 : points / totalCount },
    isPracticeMode,
    /** A multi-lesson remix — the only kind that offers a contents choice (status "choosing"). */
    isRemix,
    remixCount,
    remixClozeSources,
    /** The most cards (or exercises) a Repack holds: REMIX_MAX_EXERCISES, or no limit for a hand-picked one. */
    remixMaxCards: maxExercises,
    submitAnswer,
    recordRetype,
    settleAnswer,
    startPractice,
    retake,
    replay,
    /** See the state's own comment — false means this run ended without finishing the lesson, so it didn't unlock what comes next. */
    lessonCompleted,
    /** XP the server credited this run, when its response said (API_SPEC.md §2.3 point 8). */
    sessionXp,
    markShown,
    result,
    /** Non-null exactly when `status === "rejected"` — what the server refused, and how much of the batch. */
    rejection,
    /** Snapshot of the plan's skills, retained after the queue empties — for resolving "Deep Dive" themes and whether this session came from a journeyed lesson. */
    sessionSkillRefs,
    sessionSkillCategory,
    /** True when finishing a deep-dive lesson also moved the learner's Journey cursor forward (API_SPEC.md §2.11's fast-forward). Client-derived from a before/after position diff — no dedicated backend signal exists for this. */
    journeyAdvanced,
  };
}
