import { useState } from "react";
import { Button } from "../../components/common/Button";
import { AudioDownloadModal, ContentDownloadModal } from "../../components/offline/DownloadChoiceModals";
import type { DownloadScope } from "../../domain/downloadSizes";
import { useBootstrap } from "../../hooks/useBootstrap";
import { useAudioIndex } from "../../hooks/useCourseContent";
import { useOfflineDownloadChoice, useOfflineDownloadStatus } from "../../hooks/useOfflineDownloads";
import styles from "./SettingsPage.module.css";

const SCOPE_NAMES: Record<DownloadScope, string> = {
  window: "Current unit and next 2 units",
  current: "Current unit only",
  whole: "Whole Course",
};

/**
 * What of the active course this device keeps for offline use (ledger:
 * course-offline-download-choice): the same two modals the first open
 * asks, to change either choice. Saved on this device only, so it is one of
 * the sections the shared Save button skips.
 */
export function DownloadsSection() {
  const bootstrap = useBootstrap();
  const course = bootstrap.data?.course ?? null;
  const unitKey = bootstrap.data?.position?.unitKey ?? null;
  const [choice] = useOfflineDownloadChoice(course?.code);
  const status = useOfflineDownloadStatus(course?.code);
  const voices = useAudioIndex(course).data?.voices ?? [];
  const [open, setOpen] = useState<"content" | "audio" | null>(null);

  if (!course) return null;

  const voiceNames = (choice?.voices ?? []).map((id) => voices.find((voice) => voice.id === id)?.name ?? id).join(", ");
  const close = () => setOpen(null);

  return (
    <div className={styles.section}>
      <h2>Downloads</h2>
      <p className={styles.fieldNote}>
        Keep course content and audio on this device to do Parsles offline. Saved on this device only.
      </p>

      <div className={styles.field}>
        Course content
        <span className={styles.fieldValue}>{choice?.text ? SCOPE_NAMES[choice.text] : "Not downloaded"}</span>
        <Button type="button" variant="secondary" onClick={() => setOpen("content")}>
          Change course content download
        </Button>
      </div>

      <div className={styles.field}>
        Course audio
        <span className={styles.fieldValue}>
          {choice?.audio && choice.voices.length > 0 ? `${SCOPE_NAMES[choice.audio]} (${voiceNames})` : "Not downloaded"}
        </span>
        <Button type="button" variant="secondary" onClick={() => setOpen("audio")}>
          Change course audio download
        </Button>
      </div>

      <p className={styles.fieldNote} role="status">
        {status.state === "downloading" &&
          (status.total > 0 ? `Downloading recordings: ${status.done} of ${status.total}…` : "Downloading course content…")}
        {status.state === "done" && "Your choices are downloaded."}
        {status.state === "failed" && "The download didn't finish. It will try again when you're back online."}
      </p>

      {open === "content" && <ContentDownloadModal course={course} currentUnitKey={unitKey} onChosen={close} onDismiss={close} />}
      {open === "audio" && <AudioDownloadModal course={course} currentUnitKey={unitKey} onChosen={close} onDismiss={close} />}
    </div>
  );
}
