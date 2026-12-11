import styles from "./VerbFormsModal.module.css";

/**
 * A Persian form with its romanization as visible text directly above it
 * (ledger verb-forms-romanization-above). A null romanization shows none, never
 * a guessed one.
 */
export function RomanizedForm({ text, romanization }: { text: string; romanization: string | null }) {
  if (!romanization) return <span className={styles.form}>{text}</span>;
  return (
    <span className={styles.form}>
      <span className={styles.romanization} dir="ltr" lang="fa-Latn">
        {romanization}
      </span>
      <span>{text}</span>
    </span>
  );
}
