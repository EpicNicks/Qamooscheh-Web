// Basics lessons finished or skipped that the server may not have yet, kept
// per user and re-sent when the connection returns (useBasicsReplay). The
// server ignores repeats, so sending one twice does no harm. Separate from
// lib/offlineQueue.ts, which is graded sessions only.
import { ApiError } from "../api/httpClient";
import { completeBasics, skipBasics, type BasicsProgress } from "../api/basics";
import { addBasicsAction, type BasicsAction } from "../domain/basics";
import { safeStorage } from "./safeStorage";

const queueKey = (userId: string) => `qamooscheh.basicsQueue.${userId}`;
const progressKey = (userId: string, courseCode: string) => `qamooscheh.basicsProgress.${userId}.${courseCode}`;

const listeners = new Set<() => void>();

export function subscribeBasicsQueue(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The raw stored queue: a stable snapshot for useSyncExternalStore. */
export function basicsQueueSnapshot(userId: string | null): string | null {
  return userId ? safeStorage.getItem(queueKey(userId)) : null;
}

export function parseBasicsQueue(raw: string | null): BasicsAction[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as BasicsAction[]) : [];
  } catch {
    return [];
  }
}

function save(userId: string, pending: readonly BasicsAction[]): void {
  if (pending.length === 0) safeStorage.removeItem(queueKey(userId));
  else safeStorage.setItem(queueKey(userId), JSON.stringify(pending));
  listeners.forEach((listener) => listener());
}

/** A refusal the server will always repeat. Signed out, timed out and rate limited are worth another try. */
export function isFinalRefusal(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500 && ![401, 403, 408, 429].includes(error.status);
}

export interface BasicsSendResult {
  /** "kept": it couldn't get through and will be sent again. "refused": the server will never take it. */
  outcome: "sent" | "kept" | "refused";
  xp: number;
}

/**
 * Stores the action, then sends it. `landed` runs once the server has it and
 * before it leaves the queue, so a refresh there doesn't let the lesson
 * flicker back to open.
 */
export async function sendBasicsAction(userId: string, action: BasicsAction, landed?: () => Promise<unknown>): Promise<BasicsSendResult> {
  save(userId, addBasicsAction(parseBasicsQueue(basicsQueueSnapshot(userId)), action));
  // Read again when done: another lesson may have been added meanwhile.
  const drop = () =>
    save(
      userId,
      parseBasicsQueue(basicsQueueSnapshot(userId)).filter(
        (a) => !(a.action === action.action && a.courseCode === action.courseCode && a.lessonKey === action.lessonKey),
      ),
    );

  const { courseCode, lessonKey, occurredAt } = action;
  let xp = 0;
  try {
    if (action.action === "complete") xp = (await completeBasics({ courseCode, lessonKey, occurredAt }, userId)).xp;
    else await skipBasics({ courseCode, lessonKey }, userId);
  } catch (error) {
    if (!isFinalRefusal(error)) return { outcome: "kept", xp: 0 };
    drop();
    return { outcome: "refused", xp: 0 };
  }
  await landed?.().catch(() => {});
  drop();
  return { outcome: "sent", xp };
}

/** The last progress the server gave, so the list is right when the app opens offline. */
export function loadBasicsProgress(userId: string, courseCode: string): BasicsProgress | undefined {
  try {
    const parsed = JSON.parse(safeStorage.getItem(progressKey(userId, courseCode)) ?? "null") as BasicsProgress | null;
    return parsed && Array.isArray(parsed.completedKeys) && Array.isArray(parsed.skippedKeys) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function saveBasicsProgress(userId: string, progress: BasicsProgress): void {
  safeStorage.setItem(progressKey(userId, progress.courseCode), JSON.stringify(progress));
}
