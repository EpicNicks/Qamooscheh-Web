import { useId, useState } from "react";
import { XpBurst } from "./XpBurst";
import { ReportIssue } from "./ReportIssue";
import type { ExerciseReportContext } from "../../domain/exerciseReport";
import { AnnotatedText } from "./AnnotatedText";
import { SentenceRomanization } from "./SentenceRomanization";
import { PlayAudioButton } from "./PlayAudioButton";
import { AnswerReveals } from "./AnswerReveals";
import { revealPanelId, type AnswerReveal, type AnswerRevealKind } from "../../domain/answerReveals";
import type { PhraseAudio } from "../../hooks/usePhraseAudio";
import { stripReadingAids } from "../../domain/persian/normalize";
import { displayDirection } from "../../domain/annotation";
import type { AnswerRegisterNote } from "../../domain/answerRegister";
import { EMPTY_HINT_MAP, PLAIN_TEXT, type TextDisplaySettings, type WordHint } from "../../domain/romanization";
import styles from "./AnswerFeedback.module.css";

export interface AnswerFeedbackProps {
  correct: boolean;
  note: string | null;
  /** Cosmetic per-answer XP (the grader's, domain/answerFeedback.ts) — 0/omitted renders no burst. */
  xp?: number;
  /** Why `xp` is lower than a full award (domain/xpReason.ts), shown under the verdict so a reduced amount never looks arbitrary. */
  xpNote?: string | null;
  /** The accepted answer(s) — only ever read when `!correct`, for what the "Closest answer" button opens. The first is shown and the rest sit behind "Also accepted", so put the closest answer first and include every accepted one (domain/answerReveals.ts's closestRevealList). Without it the closest reveal shows its own text alone. */
  answer?: string[];
  /** What the learner actually submitted, exactly as handed to the grader — shown as "Your answer" alongside the revealed correct answer, so a mismatched word-bank tile order (say) is visible rather than just "wrong". */
  submittedText?: string;
  /** Native word -> hover hint (domain/romanization.ts), pre-gated by the caller — see ExerciseProps.hintMap's own doc. Words with no entry render plain, so an empty/omitted map is the same as plain text. */
  hintMap?: ReadonlyMap<string, WordHint>;
  /** How the base text renders, and which of a word's hints are enabled — see domain/romanization.ts's TextDisplaySettings. */
  textSettings?: TextDisplaySettings;
  /** The first accepted answer's authored romanization and the text it romanizes — used over the assembled one for the revealed line that is that answer (SentenceRomanization). */
  answerRomanization?: { text: string; romanization: string | null | undefined };
  /** The exercise's lexeme tags — how a revealed answer's word with endings attached splits (domain/attachedEndings.ts). */
  tags?: readonly string[];
  /** The register of the answer given and of accepted answers in another one (domain/answerRegister.ts) — shown on a correct answer only, since a wrong one has no answer given. Omit or null to show none. */
  registerNote?: AnswerRegisterNote | null;
  /** Cites which lesson part a report is about — omit to hide the Report control entirely. */
  reportContext?: ExerciseReportContext | null;
  /** Plays the correct answer (hooks/useAnswerAudio.ts) — omit or null to show no play button. */
  answerAudio?: PhraseAudio | null;
  /** The Closest/Textbook/Informal answer buttons under the verdict (domain/answerReveals.ts's answerReveals) — omit or empty to show none. The closest answer opens in the feedback box, in place of "Not quite."; the others below the buttons. */
  reveals?: readonly AnswerReveal[];
  /** Plays a textbook or informal reveal's own recording when it's opened (hooks/useRevealAudio.ts). Opening the closest answer plays nothing: the play button already plays it. */
  onReveal?: (reveal: AnswerReveal) => void;
}

/**
 * Instant, non-authoritative feedback after one submitted answer — see
 * domain/answerFeedback.ts's own caveat: the server's grading is what
 * actually counts. Callers should `key` this by a per-submission counter so
 * the correct-answer XP pop / wrong-answer shake (both mount-triggered CSS
 * animations) replay on every submission rather than just the first.
 */
export function AnswerFeedback({
  correct,
  note,
  xp = 0,
  xpNote,
  answer,
  submittedText,
  hintMap = EMPTY_HINT_MAP,
  textSettings = PLAIN_TEXT,
  answerRomanization,
  tags,
  registerNote,
  reportContext,
  answerAudio,
  reveals = [],
  onReveal,
}: AnswerFeedbackProps) {
  const [open, setOpen] = useState<ReadonlySet<AnswerRevealKind>>(new Set());
  const idBase = useId();
  const closestReveal = reveals.find((reveal) => reveal.kind === "closest");
  const revealed = !correct && !!closestReveal && open.has("closest");
  const revealedLines = answer && answer.length > 0 ? answer : closestReveal ? [closestReveal.text] : [];
  const toggle = (reveal: AnswerReveal) => {
    const next = new Set(open);
    if (next.has(reveal.kind)) {
      next.delete(reveal.kind);
    } else {
      next.add(reveal.kind);
      if (reveal.kind !== "closest") onReveal?.(reveal);
    }
    setOpen(next);
  };
  const revealedLine = (line: string) => (
    <li key={line} className={styles.revealedLine} dir={displayDirection(line, textSettings.display)}>
      <SentenceRomanization
        text={line}
        authored={answerRomanization?.text === line ? answerRomanization.romanization : null}
        hintMap={hintMap}
        settings={textSettings}
        tags={tags}
      />
      <span className={styles.verdict}>
        <AnnotatedText text={line} hintMap={hintMap} settings={textSettings} tags={tags} />
      </span>
    </li>
  );
  const extraReveals = (
    <AnswerReveals reveals={reveals} open={open} onToggle={toggle} idBase={idBase} hintMap={hintMap} textSettings={textSettings} tags={tags} />
  );

  if (correct) {
    return (
      <div className={styles.wrap}>
        {reportContext && <ReportIssue context={reportContext} stage="correct" />}
        <div className={styles.correct} role="status">
          <span className={styles.verdict}>Correct!</span>
          {note && <span className={styles.note}>{note}</span>}
          {registerNote?.label && <span className={styles.note}>({registerNote.label})</span>}
          {registerNote?.alternatives.map(({ answer: alternative, label }) => (
            <span key={alternative} className={styles.note} dir={displayDirection(alternative, textSettings.display)}>
              Also: {alternative} ({label})
            </span>
          ))}
          {xp > 0 && xpNote && <span className={styles.note}>{xpNote}</span>}
          <XpBurst amount={xp} />
          {answerAudio && (
            <span className={styles.play}>
              <PlayAudioButton status={answerAudio.status} onClick={answerAudio.play} onSlowClick={answerAudio.playSlow} />
            </span>
          )}
        </div>
        {extraReveals}
      </div>
    );
  }

  return (
    <div className={styles.wrap}>
      {reportContext && <ReportIssue context={reportContext} stage="incorrect" />}
      <div className={`${styles.incorrect} ${styles.shake}`} role="status">
        {revealed ? (
          <div className={styles.revealed} id={revealPanelId(idBase, "closest")}>
            {revealedLines.length > 0 && (
              // One answer up front — the caller orders the closest to what
              // was typed first — and any others behind a disclosure, so a
              // long list doesn't bury the one that matters (issue #42).
              <ul role="list" className={styles.singleAnswer}>
                {revealedLine(revealedLines[0])}
              </ul>
            )}
            {revealedLines.length > 1 && (
              <details className={styles.otherAnswers}>
                <summary>Also accepted ({revealedLines.length - 1})</summary>
                {/* Bulleted: any one of them is right, in no particular order (issue #37). */}
                <ul role="list" className={styles.answerList}>
                  {revealedLines.slice(1).map(revealedLine)}
                </ul>
              </details>
            )}
            {submittedText !== undefined && (
              <span className={styles.yourAnswer}>Your answer: {(textSettings.vowelMarks ? submittedText : submittedText && stripReadingAids(submittedText)) || "(nothing submitted)"}</span>
            )}
          </div>
        ) : (
          <>
            <span className={styles.verdict}>Not quite.</span>
            {note && <span className={styles.note}>{note}</span>}
          </>
        )}
        {answerAudio && (
          <span className={styles.play}>
            <PlayAudioButton status={answerAudio.status} onClick={answerAudio.play} onSlowClick={answerAudio.playSlow} />
          </span>
        )}
      </div>
      {extraReveals}
    </div>
  );
}
