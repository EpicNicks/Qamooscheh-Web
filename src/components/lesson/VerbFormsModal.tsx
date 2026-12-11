import { useId, useState } from "react";
import { availableTenses } from "../../domain/verbForms";
import type { VerbIndexEntry } from "../../types/content";
import { FormsPopover } from "./FormsPopover";
import { RomanizedForm } from "./RomanizedForm";
import { VerbFormsHeading, VerbFormsTable } from "./VerbFormsTable";
import styles from "./VerbFormsModal.module.css";

/**
 * A verb's infinitive, principal parts and stems, and its conjugation table —
 * a tab per tense, persons as rows, with a negative toggle. Opened from a
 * verb's word hint (AnnotatedText.tsx) and from the vocabulary page. Every
 * form shows its romanization above it (ledger verb-parts-romanization).
 */
export function VerbFormsModal({
  entry,
  anchorEl,
  onClose,
  onPointerEnter,
  onPointerLeave,
}: {
  entry: VerbIndexEntry;
  /** The word it opened from: where it is placed, and a press on it is not "outside". */
  anchorEl: HTMLElement | null;
  onClose: () => void;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
}) {
  const tenses = availableTenses(entry);
  const [tense, setTense] = useState(tenses[0]?.tense ?? "present");
  const [negative, setNegative] = useState(false);
  const titleId = useId();
  const parts = entry.principalPartsRomanization;

  return (
    <FormsPopover
      anchorEl={anchorEl}
      onClose={onClose}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      titleId={titleId}
      layoutKey={`${tense}-${negative}`}
    >
      <VerbFormsHeading entry={entry} titleId={titleId} />
      <dl className={styles.facts}>
        <dt>Principal parts</dt>
        <dd className={[styles.persian, styles.parts].join(" ")} dir="rtl" lang="fa">
          {entry.principalParts.map((part, i) => (
            <RomanizedForm key={i} text={part} romanization={parts?.[i] ?? null} />
          ))}
        </dd>
        <dt>Past stem</dt>
        <dd className={styles.persian} dir="rtl" lang="fa">
          <RomanizedForm text={entry.pastStem} romanization={entry.pastStemRomanization ?? null} />
        </dd>
        <dt>Present stem</dt>
        <dd className={styles.persian} dir="rtl" lang="fa">
          <RomanizedForm text={entry.presentStem} romanization={entry.presentStemRomanization ?? null} />
        </dd>
        {entry.prefix && (
          <>
            <dt>Prefix</dt>
            <dd className={styles.persian} dir="rtl" lang="fa">
              <RomanizedForm text={entry.prefix} romanization={entry.prefixRomanization ?? null} />
            </dd>
          </>
        )}
      </dl>

      <div className={styles.tabs} role="group" aria-label="Tense">
        {tenses.map((t) => (
          <button key={t.tense} type="button" className={styles.tab} aria-pressed={t.tense === tense} onClick={() => setTense(t.tense)}>
            {t.label}
          </button>
        ))}
      </div>
      <label className={styles.negative}>
        <input type="checkbox" checked={negative} onChange={(event) => setNegative(event.target.checked)} />
        Negative
      </label>
      <VerbFormsTable entry={entry} tense={tense} negative={negative} />
    </FormsPopover>
  );
}
