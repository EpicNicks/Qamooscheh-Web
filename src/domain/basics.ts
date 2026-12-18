// Journey Basics rules (API_SPEC.md §2.21, ledger `journey-basics`). Pure: no
// grader and no review scheduling, since an answer is an option index.
import type { PathUnit } from "./pathProgress";
import type { BasicsLesson, BasicsQuestion } from "../types/content";

export type BasicsStatus = "completed" | "skipped";

/** One finished or skipped lesson the server may not have yet. */
export interface BasicsAction {
  action: "complete" | "skip";
  courseCode: string;
  lessonKey: string;
  occurredAt: string;
}

export interface BasicsProgressKeys {
  completedKeys: readonly string[];
  skippedKeys: readonly string[];
}

/** Each touched lesson's status, from the server's lists plus whatever is still waiting to be sent. A completion always beats a skip. */
export function basicsStatuses(progress: BasicsProgressKeys | undefined, pending: readonly BasicsAction[]): Map<string, BasicsStatus> {
  const statuses = new Map<string, BasicsStatus>();
  for (const key of progress?.skippedKeys ?? []) statuses.set(key, "skipped");
  for (const { action, lessonKey } of pending) if (action === "skip") statuses.set(lessonKey, "skipped");
  for (const key of progress?.completedKeys ?? []) statuses.set(key, "completed");
  for (const { action, lessonKey } of pending) if (action === "complete") statuses.set(lessonKey, "completed");
  return statuses;
}

/**
 * Whether quitting `quitSkillKey` partway should ask about Journey Basics:
 * only in the Journey's first unit, and only to a learner who hasn't finished
 * or skipped any of it yet.
 */
export function offersBasics(
  quitSkillKey: string,
  path: readonly { standardPositions: readonly { skills: readonly Pick<PathUnit["standardPositions"][number]["skills"][number], "skillKey">[] }[] }[],
  statuses: ReadonlyMap<string, BasicsStatus>,
): boolean {
  return statuses.size === 0 && (path[0]?.standardPositions.some(({ skills }) => skills.some((skill) => skill.skillKey === quitSkillKey)) ?? false);
}

/** The suggested lesson: the first neither completed nor skipped. Nothing is ever locked. */
export function nextBasicsLesson<T extends Pick<BasicsLesson, "key">>(lessons: readonly T[], statuses: ReadonlyMap<string, BasicsStatus>): T | null {
  return lessons.find((lesson) => !statuses.has(lesson.key)) ?? null;
}

/**
 * Whether completing `lessonKey` finishes Basics: every lesson is then
 * completed (a skip doesn't count) and this one wasn't already, so the closing
 * screen shows once, on the completion that finishes the set.
 */
export function finishesBasics(lessons: readonly Pick<BasicsLesson, "key">[], statuses: ReadonlyMap<string, BasicsStatus>, lessonKey: string): boolean {
  return statuses.get(lessonKey) !== "completed" && lessons.every((lesson) => lesson.key === lessonKey || statuses.get(lesson.key) === "completed");
}

/** Adds an action to the ones waiting, keeping one per lesson. A skip never replaces a completion. */
export function addBasicsAction(pending: readonly BasicsAction[], next: BasicsAction): BasicsAction[] {
  const same = (a: BasicsAction) => a.courseCode === next.courseCode && a.lessonKey === next.lessonKey;
  if (next.action === "skip" && pending.some((a) => same(a) && a.action === "complete")) return [...pending];
  return [...pending.filter((a) => !same(a)), next];
}

/** The questions still to answer, by index. A miss goes to the back of the line, so the lesson ends when each has been right once. */
export function afterBasicsAnswer(queue: readonly number[], correct: boolean): number[] {
  const [current, ...rest] = queue;
  return correct || current === undefined ? rest : [...rest, current];
}

/** The order to show a question's options in, as indices into `options`: authored order for `fixedOrder` (a, e, o), shuffled otherwise. */
export function basicsOptionOrder(question: Pick<BasicsQuestion, "options" | "fixedOrder">, random: () => number = Math.random): number[] {
  const order = question.options.map((_, i) => i);
  if (question.fixedOrder) return order;
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

/** `show` cut around its highlighted part: [before, highlighted, after]. Null when there is nothing to pick out. */
export function splitHighlight(show: string, highlight: string | null | undefined): [string, string, string] | null {
  if (!highlight) return null;
  const at = show.indexOf(highlight);
  return at < 0 ? null : [show.slice(0, at), highlight, show.slice(at + highlight.length)];
}

/** Every recording the lessons play in `voices`. */
export function basicsRecordingPaths(lessons: readonly Pick<BasicsLesson, "cards" | "questions">[], voices: readonly string[]): string[] {
  const maps = lessons.flatMap((lesson) => [
    ...lesson.cards.flatMap((card) => card.examples.map((example) => example.audio)),
    ...lesson.questions.map((question) => question.audio),
  ]);
  return [...new Set(maps.flatMap((map) => (map ? voices.flatMap((voice) => map[voice] ?? []) : [])).filter(Boolean))];
}
