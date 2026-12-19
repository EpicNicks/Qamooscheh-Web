import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { formatDownloadSize, type DownloadScope, type DownloadSize } from "../../domain/downloadSizes";
import { useDefaultVoices, useDownloadSizes, useOfflineDownloadChoice } from "../../hooks/useOfflineDownloads";
import type { CourseRef } from "../../types/api";
import { Button } from "../common/Button";
import { CloseIcon } from "../common/icons";
import styles from "./DownloadChoiceModals.module.css";

// The two download choice modals (ledger: course-offline-download-choice).
// Wording is the owner's, exact. Choosing saves at once and the download
// starts in the background (hooks/useOfflineDownloads.ts); "Not now", the X or
// Escape saves nothing. Both block the app until answered.

const WINDOW_SUBTEXT = "updates as you complete units, removing old course data from device";

const CHOICES: { scope: DownloadScope; label: string; subtext?: string }[] = [
  { scope: "window", label: "Current unit and next 2 units", subtext: WINDOW_SUBTEXT },
  { scope: "current", label: "Current unit only", subtext: WINDOW_SUBTEXT },
  { scope: "whole", label: "Whole Course" },
];

interface CardProps {
  title: string;
  titleId: string;
  onClose: () => void;
  /**
   * Centred over a backdrop that blocks the app until it is answered (the
   * first-open choices, Qamooscheh-Web#172). Otherwise a corner card that
   * leaves the app usable (the mobile-data update question).
   */
  blocking?: boolean;
  children: ReactNode;
}

const FOCUSABLE = "button:not(:disabled), input:not(:disabled), [href], [tabindex]:not([tabindex='-1'])";

/** Escape closes it. A blocking one takes focus, keeps Tab inside and makes the page underneath inert. */
function DownloadCard({ title, titleId, onClose, blocking = false, children }: CardProps) {
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!blocking) return;
    const previous = document.activeElement as HTMLElement | null;
    const card = cardRef.current;
    (card?.querySelector<HTMLElement>(`.${styles.choice}:not(:disabled)`) ?? card)?.focus();
    const root = document.getElementById("root");
    root?.setAttribute("inert", "");
    return () => {
      root?.removeAttribute("inert");
      previous?.focus?.();
    };
  }, [blocking]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const card = cardRef.current;
      if (!card) return;
      if (event.key === "Escape" && (blocking || card.contains(document.activeElement))) {
        onClose();
        return;
      }
      if (!blocking || event.key !== "Tab") return;
      const focusable = Array.from(card.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!card.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose, blocking]);

  const card = (
    <div
      ref={cardRef}
      className={blocking ? `${styles.card} ${styles.blocking}` : styles.card}
      role="dialog"
      aria-modal={blocking}
      aria-labelledby={titleId}
      tabIndex={-1}
    >
      <button type="button" className={styles.close} aria-label="Close" onClick={onClose}>
        <CloseIcon />
      </button>
      <h2 id={titleId} className={styles.title}>
        {title}
      </h2>
      {children}
    </div>
  );

  // The backdrop deliberately has no click handler: the choice is made with a button, not by a stray tap.
  return createPortal(blocking ? <div className={styles.backdrop}>{card}</div> : card, document.body);
}

/** What a choice's size reads as: blank when there's no figure, "Downloaded" when nothing is left to fetch. */
function sizeLabel(size: DownloadSize | null, ready: boolean): string {
  if (!ready) return "…";
  if (size === null) return "";
  if (size.bytes === 0 && !size.approximate) return "Downloaded";
  return formatDownloadSize(size);
}

function ChoiceList({
  chosen,
  sizeOf,
  ready,
  disabled,
  onChoose,
}: {
  chosen: DownloadScope | null | undefined;
  sizeOf: (scope: DownloadScope) => DownloadSize | null;
  ready: boolean;
  disabled?: boolean;
  onChoose: (scope: DownloadScope) => void;
}) {
  return (
    <div className={styles.choices}>
      {CHOICES.map(({ scope, label, subtext }) => (
        <button
          key={scope}
          type="button"
          className={scope === chosen ? `${styles.choice} ${styles.chosen}` : styles.choice}
          aria-pressed={scope === chosen}
          disabled={disabled}
          onClick={() => onChoose(scope)}
        >
          <span className={styles.label}>{label}</span>
          <span className={styles.size}>{sizeLabel(sizeOf(scope), ready)}</span>
          {subtext && <span className={styles.subtext}>{subtext}</span>}
        </button>
      ))}
    </div>
  );
}

interface ModalProps {
  course: CourseRef;
  currentUnitKey: string | null;
  /** After a choice is saved. */
  onChosen: () => void;
  /** "Not now" or the X: nothing is saved. */
  onDismiss: () => void;
}

export function ContentDownloadModal({ course, currentUnitKey, onChosen, onDismiss }: ModalProps) {
  const [choice, update] = useOfflineDownloadChoice(course.code);
  const sizes = useDownloadSizes(course, currentUnitKey);
  return (
    <DownloadCard title="Download Course Content?" titleId="download-content-title" onClose={onDismiss} blocking>
      <p className={styles.body}>
        Downloading course content will allow you to do lessons offline but will take up some additional storage space on your device
      </p>
      <ChoiceList
        chosen={choice?.text}
        ready={sizes.ready}
        sizeOf={sizes.textSize}
        onChoose={(scope) => {
          update({ text: scope });
          onChosen();
        }}
      />
      <div className={styles.actions}>
        <Button type="button" variant="ghost" onClick={onDismiss}>
          Not now
        </Button>
      </div>
    </DownloadCard>
  );
}

export function AudioDownloadModal({ course, currentUnitKey, onChosen, onDismiss }: ModalProps) {
  const [choice, update] = useOfflineDownloadChoice(course.code);
  const sizes = useDownloadSizes(course, currentUnitKey);
  const defaults = useDefaultVoices(course.code, course);
  const [picked, setPicked] = useState<string[] | null>(null);
  // A voice with nothing recorded has nothing to download.
  const voices = sizes.voices.filter((voice) => voice.recordings > 0 || (voice.words ?? 0) > 0 || (voice.bytes ?? 0) > 0);
  const ticked = (picked ?? defaults).filter((id) => voices.some((voice) => voice.id === id));
  const allTicked = voices.length > 0 && voices.every((voice) => ticked.includes(voice.id));

  const toggle = (id: string, on: boolean) => setPicked(on ? [...ticked, id] : ticked.filter((voice) => voice !== id));

  return (
    <DownloadCard title="Download Course Audio?" titleId="download-audio-title" onClose={onDismiss} blocking>
      <p className={styles.body}>Listening lessons require course audio</p>
      {voices.length > 0 && (
        <fieldset className={styles.voices}>
          <legend>Voices</legend>
          <label className={`${styles.voice} ${styles.selectAll}`}>
            <input
              type="checkbox"
              checked={allTicked}
              onChange={(event) => setPicked(event.target.checked ? voices.map((voice) => voice.id) : [])}
            />
            Select all
          </label>
          {voices.map((voice) => (
            <label key={voice.id} className={styles.voice}>
              <input type="checkbox" checked={ticked.includes(voice.id)} onChange={(event) => toggle(voice.id, event.target.checked)} />
              {voice.name}
            </label>
          ))}
        </fieldset>
      )}
      <ChoiceList
        chosen={choice?.audio}
        ready={sizes.ready}
        disabled={ticked.length === 0}
        sizeOf={(scope) => sizes.audioSize(scope, ticked)}
        onChoose={(scope) => {
          update({ audio: scope, voices: ticked });
          onChosen();
        }}
      />
      <div className={styles.actions}>
        <Button type="button" variant="ghost" onClick={onDismiss}>
          Not now
        </Button>
      </div>
    </DownloadCard>
  );
}

/** Asks before downloading a new version of the course over mobile data (ledger: course-download-consent). */
export function UpdateDownloadConsent({
  course,
  currentUnitKey,
  onAnswer,
}: {
  course: CourseRef;
  currentUnitKey: string | null;
  onAnswer: (download: boolean) => void;
}) {
  const [choice] = useOfflineDownloadChoice(course.code);
  const sizes = useDownloadSizes(course, currentUnitKey);
  const text = choice?.text ? sizes.textSize(choice.text) : { bytes: 0, approximate: false };
  const audio = choice?.audio ? sizes.audioSize(choice.audio, choice.voices) : { bytes: 0, approximate: false };
  const total = text && audio ? { bytes: text.bytes + audio.bytes, approximate: text.approximate || audio.approximate } : null;
  return (
    <DownloadCard title="Download the course update?" titleId="download-update-title" onClose={() => onAnswer(false)}>
      <p className={styles.body}>
        You're on mobile data. Keeping this version of the course on your device as you chose
        {total && sizes.ready ? ` needs ${formatDownloadSize(total)}.` : " needs a download."} Until then, Parsles load online.
      </p>
      <div className={styles.actions}>
        <Button type="button" variant="ghost" onClick={() => onAnswer(false)}>
          Not now
        </Button>
        <Button type="button" onClick={() => onAnswer(true)}>
          Download
        </Button>
      </div>
    </DownloadCard>
  );
}
