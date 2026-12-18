// v1/basics — Journey Basics progress (API_SPEC.md §2.21, ledger
// `journey-basics`). Nothing here is graded or scheduled for review: the
// server records that a lesson was finished or skipped, and pays its flat XP
// once. Both writes are idempotent, so a replay is harmless.
import { apiFetch } from "./httpClient";

export interface BasicsProgress {
  courseCode: string;
  completedKeys: string[];
  skippedKeys: string[];
}

export interface CompleteBasicsResponse {
  outcome: "Recorded" | "AlreadyCompleted";
  xp: number;
}

export function getBasicsProgress(courseCode: string): Promise<BasicsProgress> {
  return apiFetch<BasicsProgress>(`/v1/basics/${encodeURIComponent(courseCode)}`);
}

export function completeBasics(body: { courseCode: string; lessonKey: string; occurredAt: string }, asUserId: string): Promise<CompleteBasicsResponse> {
  return apiFetch<CompleteBasicsResponse>("/v1/basics/complete", { method: "POST", body, asUserId });
}

export function skipBasics(body: { courseCode: string; lessonKey: string }, asUserId: string): Promise<unknown> {
  return apiFetch("/v1/basics/skip", { method: "POST", body, asUserId });
}
