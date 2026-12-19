import { useEffect, useState } from "react";
import { useAuth } from "../../auth/useAuth";
import { useBootstrap } from "../../hooks/useBootstrap";
import { useLocalAppPref } from "../../hooks/useLocalAppPref";
import { useOfflineDownloadChoice, useOfflineDownloadSync } from "../../hooks/useOfflineDownloads";
import { loadLocalAppPrefs, saveLocalAppPrefs } from "../../lib/localAppPrefs";
import { AudioDownloadModal, ContentDownloadModal, UpdateDownloadConsent } from "./DownloadChoiceModals";

const NONE_PROMPTED: string[] = [];

/**
 * Runs the background downloads, and asks the download choices the first
 * time a course is opened on this device: the content modal, then the audio
 * one. Each comes up once per course here; a dismissed one saves nothing and
 * stays reachable from Settings → Downloads. Both block the app until
 * answered ("Not now", the X or Escape count as an answer). Also
 * asks before a new version downloads over mobile data. Not shown during a
 * lesson (`hidden`).
 */
export function OfflineDownloadPrompt({ hidden }: { hidden: boolean }) {
  const { userId } = useAuth();
  const bootstrap = useBootstrap();
  const course = bootstrap.data?.course ?? null;
  const unitKey = bootstrap.data?.position?.unitKey ?? null;
  const { consent } = useOfflineDownloadSync();
  const [choice] = useOfflineDownloadChoice(course?.code);
  const [prompted] = useLocalAppPref("offlineDownloadPrompted", NONE_PROMPTED);
  const [step, setStep] = useState<{ code: string; modal: "content" | "audio" } | null>(null);

  const firstOpen = course != null && choice === undefined && !prompted.includes(course.code);

  if (firstOpen && !hidden && step?.code !== course.code) setStep({ code: course.code, modal: "content" });

  // Marked as asked as soon as it comes up, so a reload or another tab doesn't ask again.
  const askedCode = step?.code;
  useEffect(() => {
    if (!askedCode || !userId) return;
    const asked = loadLocalAppPrefs(userId).offlineDownloadPrompted;
    if (!asked.includes(askedCode)) saveLocalAppPrefs(userId, { offlineDownloadPrompted: [...asked, askedCode] });
  }, [askedCode, userId]);

  if (hidden || !course) return null;

  if (step?.code === course.code) {
    const next = () => setStep(step.modal === "content" ? { code: course.code, modal: "audio" } : null);
    return step.modal === "content" ? (
      <ContentDownloadModal course={course} currentUnitKey={unitKey} onChosen={next} onDismiss={next} />
    ) : (
      <AudioDownloadModal course={course} currentUnitKey={unitKey} onChosen={next} onDismiss={next} />
    );
  }

  if (consent) return <UpdateDownloadConsent course={consent.course} currentUnitKey={consent.unitKey} onAnswer={consent.answer} />;
  return null;
}
