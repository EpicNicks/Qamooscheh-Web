// The app's side of downloading a course ahead of time (ledger:
// course-offline-download-choice; lib/offlineDownload.ts does the work).
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/useAuth";
import { useBootstrap } from "./useBootstrap";
import { useAudioIndex, useCourseManifest } from "./useCourseContent";
import { useLocalAppPref } from "./useLocalAppPref";
import { usePrefs } from "./usePrefs";
import { audioDownloadSize, textDownloadSize, type DownloadScope, type DownloadSize, type OnDevice } from "../domain/downloadSizes";
import {
  currentUnitIndex,
  forgetOfflineDownload,
  inspectOnDevice,
  isMetered,
  offlineDownloadStatus,
  setOfflineDownloadUser,
  subscribeOfflineDownloadStatus,
  syncOfflineDownload,
  type OfflineDownloadStatus,
} from "../lib/offlineDownload";
import { loadLocalAppPrefs, saveLocalAppPrefs, type OfflineDownloadChoice } from "../lib/localAppPrefs";
import type { CourseRef } from "../types/api";

const NO_CHOICES: Record<string, OfflineDownloadChoice> = {};

/** This device's choice for a course (undefined: none made), and a setter that saves part of it. */
export function useOfflineDownloadChoice(courseCode: string | null | undefined) {
  const { userId } = useAuth();
  const [choices] = useLocalAppPref("offlineDownloads", NO_CHOICES);
  const choice = courseCode ? choices[courseCode] : undefined;
  const update = useCallback(
    (patch: Partial<Omit<OfflineDownloadChoice, "applied">>) => {
      if (!userId || !courseCode) return;
      const all = loadLocalAppPrefs(userId).offlineDownloads;
      const previous = all[courseCode] ?? { text: null, audio: null, voices: [] };
      const next: OfflineDownloadChoice = { ...previous, ...patch };
      saveLocalAppPrefs(userId, { offlineDownloads: { ...all, [courseCode]: next } });
      if (next.audio === null || next.voices.length === 0) void forgetOfflineDownload(courseCode);
    },
    [userId, courseCode],
  );
  return [choice, update] as const;
}

export function useOfflineDownloadStatus(courseCode: string | null | undefined): OfflineDownloadStatus {
  return useSyncExternalStore(subscribeOfflineDownloadStatus, () => offlineDownloadStatus(courseCode ?? ""));
}

/** The voices ticked before the learner changes anything: their saved ones, else their preferred voice, else the course default. */
export function useDefaultVoices(courseCode: string | null | undefined, course: CourseRef | null | undefined): string[] {
  const [choice] = useOfflineDownloadChoice(courseCode);
  const preferred = usePrefs().data?.preferredVoice ?? null;
  const voices = useAudioIndex(course).data?.voices ?? [];
  if (choice && choice.voices.length > 0) return choice.voices;
  const pick = voices.find((voice) => voice.id === preferred) ?? voices[0];
  return pick ? [pick.id] : [];
}

/**
 * Everything the choice modals need to show sizes: the manifest, audio.json,
 * the current unit and what is already on the device (re-read after each
 * download). `textSize`/`audioSize` are null when there's no honest figure.
 */
export function useDownloadSizes(course: CourseRef | null | undefined, currentUnitKey: string | null | undefined) {
  const manifest = useCourseManifest(course).data;
  const audioIndex = useAudioIndex(course).data;
  const status = useOfflineDownloadStatus(course?.code);
  const index = manifest ? currentUnitIndex(manifest, currentUnitKey) : 0;
  const onDevice = useQuery({
    queryKey: ["offlineOnDevice", course?.code, course?.version, index, audioIndex != null, status.state],
    queryFn: () => inspectOnDevice(course!, manifest!, index, audioIndex),
    enabled: course != null && manifest != null,
    staleTime: 0,
    gcTime: 0,
  }).data;

  return useMemo(() => {
    const source = manifest ? { manifest, voices: audioIndex?.voices } : null;
    const device: OnDevice = onDevice ?? {};
    return {
      ready: source != null,
      voices: audioIndex?.voices ?? [],
      textSize: (scope: DownloadScope): DownloadSize | null => (source ? textDownloadSize(source, index, scope, device) : null),
      audioSize: (scope: DownloadScope, voices: readonly string[]): DownloadSize | null =>
        source ? audioDownloadSize(source, index, scope, voices, device) : null,
    };
  }, [manifest, audioIndex, onDevice, index]);
}

function useOnline(): boolean {
  return useSyncExternalStore(
    (listener) => {
      window.addEventListener("online", listener);
      window.addEventListener("offline", listener);
      return () => {
        window.removeEventListener("online", listener);
        window.removeEventListener("offline", listener);
      };
    },
    () => navigator.onLine,
  );
}

type Connection = EventTarget & { type?: string; saveData?: boolean };
const connection = (): Connection | undefined => (navigator as Navigator & { connection?: Connection }).connection;

/** Whether the connection is mobile data, re-read when it changes (where the browser says). */
function useMetered(): boolean {
  return useSyncExternalStore(
    (listener) => {
      const target = connection();
      target?.addEventListener?.("change", listener);
      return () => target?.removeEventListener?.("change", listener);
    },
    () => isMetered(connection()),
  );
}

/** Versions the learner agreed to download over mobile data this session, or put off. */
const answeredUpdates = new Map<string, boolean>();

/**
 * Keeps the active course's downloads in line with this device's choice, in
 * the background: after a choice is made or changed, when the learner's
 * current unit moves (the window follows it) and when they move to a new
 * version. A new version downloads without asking except on mobile data,
 * where `consent` asks first; until then nothing is downloaded and the app
 * reads the course online. Mounted once, in AppShell.
 */
export function useOfflineDownloadSync() {
  const { userId } = useAuth();
  const bootstrap = useBootstrap();
  const course = bootstrap.data?.course ?? null;
  const unitKey = bootstrap.data?.position?.unitKey ?? null;
  const [choice] = useOfflineDownloadChoice(course?.code);
  const online = useOnline();
  const metered = useMetered();
  const [answers, setAnswers] = useState(0);

  useEffect(() => setOfflineDownloadUser(userId ?? null), [userId]);

  const wanted = choice && (choice.text !== null || (choice.audio !== null && choice.voices.length > 0)) ? choice : null;
  const wantedKey = wanted ? JSON.stringify([wanted.text, wanted.audio, wanted.voices]) : null;
  const updateKey = course ? `${course.code}/v${course.version}` : "";
  const isUpdate = wanted?.applied !== undefined && wanted.applied.version !== course?.version;
  // On mobile data a new version waits for a yes; put off, it waits for Wi-Fi.
  const blocked = isUpdate && metered && answeredUpdates.get(updateKey) !== true;
  const needsConsent = blocked && !answeredUpdates.has(updateKey);

  useEffect(() => {
    if (!course || !wanted || !userId || !online || blocked) return;
    const controller = new AbortController();
    syncOfflineDownload({ course, currentUnitKey: unitKey, choice: wanted, signal: controller.signal })
      .then((applied) => {
        const all = loadLocalAppPrefs(userId).offlineDownloads;
        const current = all[course.code];
        if (current) saveLocalAppPrefs(userId, { offlineDownloads: { ...all, [course.code]: { ...current, applied } } });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) console.warn("Couldn't download the course for offline use", error);
      });
    return () => controller.abort();
    // wantedKey stands in for `wanted`, whose `applied` changes when a sync saves it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course?.code, course?.version, course?.manifestSha256, unitKey, wantedKey, userId, online, blocked, answers]);

  const answer = useCallback(
    (download: boolean) => {
      answeredUpdates.set(updateKey, download);
      setAnswers((n) => n + 1);
    },
    [updateKey],
  );

  return { consent: needsConsent && online && course ? { course, unitKey, answer } : null };
}
