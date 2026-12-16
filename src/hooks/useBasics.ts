// Journey Basics: the course's lessons (basics.json) with this learner's
// progress over them, and the replay of what was finished offline.
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { getBasicsProgress } from "../api/basics";
import { getBasicsArtifact } from "../api/content";
import { useAuth } from "../auth/useAuth";
import { basicsStatuses, nextBasicsLesson, type BasicsAction } from "../domain/basics";
import {
  basicsQueueSnapshot,
  loadBasicsProgress,
  parseBasicsQueue,
  saveBasicsProgress,
  sendBasicsAction,
  subscribeBasicsQueue,
} from "../lib/basicsQueue";
import { useBootstrap } from "./useBootstrap";
import { useCourseManifest } from "./useCourseContent";

async function refresh(queryClient: QueryClient, action: BasicsAction): Promise<void> {
  if (action.action === "complete") {
    for (const key of ["activity", "streak", "bootstrap"]) void queryClient.invalidateQueries({ queryKey: [key] });
    void queryClient.invalidateQueries({ queryKey: ["league", "current"] });
  }
  await queryClient.invalidateQueries({ queryKey: ["basics", action.courseCode] });
}

export function useBasics() {
  const { userId } = useAuth();
  const queryClient = useQueryClient();
  const bootstrap = useBootstrap();
  const course = bootstrap.data?.course ?? null;
  const manifest = useCourseManifest(course);
  const basicsPath = manifest.data?.basicsPath;

  const artifact = useQuery({
    queryKey: ["content", "basics", course?.code, course?.version],
    queryFn: () => getBasicsArtifact(course!.code, course!.version, basicsPath!),
    enabled: course != null && basicsPath != null,
    staleTime: Infinity,
  });
  const progress = useQuery({
    queryKey: ["basics", course?.code, userId],
    queryFn: async () => {
      const fresh = await getBasicsProgress(course!.code);
      saveBasicsProgress(userId!, fresh);
      return fresh;
    },
    enabled: userId != null && course != null && basicsPath != null,
  });
  // Offline (or before the first answer) the list shows what it last knew.
  const known = progress.data ?? (userId && course ? loadBasicsProgress(userId, course.code) : undefined);

  const queue = useSyncExternalStore(subscribeBasicsQueue, () => basicsQueueSnapshot(userId));
  const lessons = artifact.data?.lessons;
  const courseCode = course?.code ?? null;
  const statuses = useMemo(
    () => basicsStatuses(known, parseBasicsQueue(queue).filter((action) => action.courseCode === courseCode)),
    [queue, known, courseCode],
  );

  const record = useCallback(
    async (action: BasicsAction["action"], lessonKey: string) => {
      if (!userId || !courseCode) return { outcome: "refused" as const, xp: 0 };
      const entry: BasicsAction = { action, courseCode, lessonKey, occurredAt: new Date().toISOString() };
      return sendBasicsAction(userId, entry, () => refresh(queryClient, entry));
    },
    [userId, courseCode, queryClient],
  );

  return {
    courseCode,
    /** False when this course has no Basics: no entrance is shown. */
    available: basicsPath != null,
    lessons,
    statuses,
    /** False until this learner's progress is known, from the server or this device. */
    statusesKnown: known !== undefined || progress.isError,
    next: nextBasicsLesson(lessons ?? [], statuses),
    record,
    isLoading: bootstrap.isLoading || manifest.isLoading || artifact.isLoading,
    isError: bootstrap.isError || manifest.isError || artifact.isError,
  };
}

/** Sends what is still waiting, on load and when the connection returns. Mounted once, in AppShell. */
export function useBasicsReplay() {
  const { userId, isAuthenticated } = useAuth();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!isAuthenticated || !userId) return;
    const uid = userId;
    let replaying = false;

    async function replay() {
      if (replaying) return;
      replaying = true;
      try {
        for (const action of parseBasicsQueue(basicsQueueSnapshot(uid))) {
          const { outcome } = await sendBasicsAction(uid, action, () => refresh(queryClient, action));
          if (outcome === "kept") break;
        }
      } finally {
        replaying = false;
      }
    }

    void replay();
    window.addEventListener("online", replay);
    return () => window.removeEventListener("online", replay);
  }, [userId, isAuthenticated, queryClient]);
}
