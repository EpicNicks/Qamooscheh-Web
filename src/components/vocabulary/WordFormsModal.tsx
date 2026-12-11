import { useId } from "react";
import { parseLexemeTag } from "../../domain/lexemeTag";
import type { LexemeIndexEntry } from "../../types/content";
import { FormsPopover } from "../lesson/FormsPopover";
import { RomanizedForm } from "../lesson/RomanizedForm";
import styles from "../lesson/VerbFormsModal.module.css";

const REGISTER_LABEL = { spoken: "Spoken", written: "Written" } as const;

/**
 * A word's forms in each register (ledger lexeme-counterparts
 * word-forms-screen), in the verb-forms view's card: the word itself, then
 * each counterpart labelled Spoken or Written, every form with its
 * romanization above it. Spelling and half-space variants aren't shown.
 */
export function WordFormsModal({
  tag,
  entry,
  anchorEl,
  onClose,
}: {
  tag: string;
  entry: LexemeIndexEntry;
  anchorEl: HTMLElement | null;
  onClose: () => void;
}) {
  const titleId = useId();
  const { surface } = parseLexemeTag(tag);
  // The word's own label: its register when it is marked, otherwise the opposite of its counterparts'.
  const counterparts = entry.counterparts ?? [];
  const ownLabel =
    entry.register === "spoken" || entry.register === "written"
      ? REGISTER_LABEL[entry.register]
      : counterparts.every((c) => c.register === "spoken")
        ? "Written"
        : counterparts.every((c) => c.register === "written")
          ? "Spoken"
          : "Word";

  return (
    <FormsPopover anchorEl={anchorEl} onClose={onClose} onPointerEnter={() => {}} onPointerLeave={() => {}} titleId={titleId}>
      <div className={styles.heading}>
        <h2 id={titleId} className={styles.title} dir="rtl" lang="fa">
          <RomanizedForm text={surface} romanization={entry.romanization} />
        </h2>
        <p className={styles.gloss} lang="en">
          {entry.gloss}
        </p>
      </div>
      <dl className={styles.wordForms}>
        <dt>{ownLabel}</dt>
        <dd className={styles.persian} dir="rtl" lang="fa">
          <RomanizedForm text={surface} romanization={entry.romanization} />
        </dd>
        {counterparts.map((c) => (
          <div key={c.form} style={{ display: "contents" }}>
            <dt>{REGISTER_LABEL[c.register]}</dt>
            <dd className={styles.persian} dir="rtl" lang="fa">
              <RomanizedForm text={c.form} romanization={c.romanization} />
            </dd>
          </div>
        ))}
      </dl>
    </FormsPopover>
  );
}
